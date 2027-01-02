import {statusV2Summaries} from '../services/statusV2Summary.js';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import express from 'express';
import { z } from 'zod';
import { config,isEmailConfigured } from '../config/env.js';
import { pool } from '../db/pool.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { profilePhoto, visibleProfilePhoto } from '../services/profilePhoto.js';
import { statusVisible } from './statusRoutes.js';
import { dispatchBroadcast } from '../services/broadcastDispatch.js';
import {groupManagementRouter} from './groupManagementRoutes.js';
import {deleteOwnMessage} from '../services/messageDeletion.js';
import {groupToolsRouter} from './groupToolsRoutes.js';
import {groupCallRouter} from './groupCallRoutes.js';
import {broadcastGuard,uploadGuard,admitLargeMediaDownload} from '../middleware/trafficGuard.js';
import {mediaUploadParser,cleanupUploadedFile,uploadedFileSignal} from '../services/mediaUploadPolicy.js';
import {stageMediaBytes,streamMediaBytes} from '../services/mediaByteStream.js';
import {assertMediaCapacity} from '../services/mediaCapacity.js';
import { callIceConfiguration } from '../services/turnService.js';

export const messagingRouter = express.Router();
messagingRouter.use(requireAuth);
messagingRouter.use(groupToolsRouter);
messagingRouter.use(groupCallRouter);
messagingRouter.use('/groups',groupManagementRouter);

messagingRouter.get('/messages/pending',async(req:AuthenticatedRequest,res)=>{
  const cursor=z.object({afterAt:z.string().datetime().optional(),afterId:z.string().uuid().optional()}).safeParse(req.query);
  if(!cursor.success){res.status(400).json({message:'Invalid inbox cursor.'});return;}
  const messages=await pool.query(`SELECT m.id,m.client_temp_id AS "clientTempId",m.conversation_id AS "conversationId",
    m.sender_id AS "senderId",p.full_name AS "senderName",m.message_type AS type,'' AS body,
    CASE WHEN m.ciphertext_envelope->>'kind'='group'
      THEN m.ciphertext_envelope->'recipients'->$1::uuid::text ELSE m.ciphertext_envelope END AS "ciphertextEnvelope",
    m.is_view_once AS "isViewOnce",COALESCE(opened.opened_at,m.view_once_opened_at) AS "viewOnceOpenedAt",
    m.is_edited AS "isEdited",m.deleted_for_everyone AS "deletedForEveryone",m.expires_at AS "expiresAt",
    m.created_at AS "createdAt",to_char(m.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt",
    'delivered' AS status
    FROM messages m JOIN message_delivery_receipts receipt ON receipt.message_id=m.id AND receipt.recipient_user_id=$1
    JOIN conversations c ON c.id=m.conversation_id JOIN user_profiles p ON p.user_id=m.sender_id
    LEFT JOIN media_open_receipts opened ON opened.message_id=m.id AND opened.recipient_user_id=$1
    WHERE receipt.status IN('pending','sent') AND (m.expires_at IS NULL OR m.expires_at>NOW())
      AND m.created_at>COALESCE((SELECT cleared_before FROM conversation_user_settings WHERE conversation_id=m.conversation_id AND user_id=$1),'epoch')
      AND (m.created_at,m.id)>($2::timestamptz,$3::uuid)
      AND ((c.type='direct' AND $1::uuid::text=ANY(string_to_array(c.direct_pair_key,':')))
        OR(c.type='group' AND EXISTS(SELECT 1 FROM group_members member WHERE member.group_id=c.group_id AND member.user_id=$1)))
      AND NOT EXISTS(SELECT 1 FROM blocked_users b WHERE
        (b.blocker_user_id=$1 AND b.blocked_user_id=m.sender_id) OR
        (b.blocker_user_id=m.sender_id AND b.blocked_user_id=$1))
    ORDER BY m.created_at,m.id LIMIT 200`,[
    req.auth!.userId,cursor.data.afterAt??'1970-01-01T00:00:00.000Z',cursor.data.afterId??'00000000-0000-0000-0000-000000000000',
  ]);
  const last=messages.rows.at(-1);
  res.json({messages:messages.rows,nextCursor:messages.rowCount===200?{afterAt:last.cursorAt,afterId:last.id}:null});
});

async function isConversationMember(userId: string, conversationId: string): Promise<boolean> {
  const conv = await pool.query<{ type: string; direct_pair_key: string | null; group_id: string | null }>(
    `SELECT type, direct_pair_key, group_id FROM conversations WHERE id = $1`,
    [conversationId]
  );
  const c = conv.rows[0];
  if (!c) return false;
  if (c.type === 'direct' && c.direct_pair_key) {
    return c.direct_pair_key.split(':').includes(userId);
  }
  if (c.type === 'group' && c.group_id) {
    const gm = await pool.query(
      `SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2`,
      [c.group_id, userId]
    );
    return Boolean(gm.rows[0]);
  }
  return false;
}

// E2EE Public Prekey Bundle Upload & Fetch (Zero private keys on server)
messagingRouter.put('/keys/bundle', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    identityDhPubB64: z.string().min(32).max(200),
    identitySignPubB64: z.string().min(32).max(200),
    signedPreKeyId: z.number().int().positive(),
    signedPreKeyPubB64: z.string().min(32).max(200),
    signedPreKeySigB64: z.string().min(64).max(300),
    oneTimePreKeys: z
      .array(z.object({ id: z.number().int().positive(), pubB64: z.string().min(32).max(200) }))
      .max(100),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid prekey bundle payload.' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO device_identity_keys (
        device_id, user_id, identity_dh_pub_b64, identity_sign_pub_b64,
        signed_prekey_id, signed_prekey_pub_b64, signed_prekey_sig_b64, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
      ON CONFLICT (device_id) DO UPDATE SET
        identity_dh_pub_b64 = excluded.identity_dh_pub_b64,
        identity_sign_pub_b64 = excluded.identity_sign_pub_b64,
        signed_prekey_id = excluded.signed_prekey_id,
        signed_prekey_pub_b64 = excluded.signed_prekey_pub_b64,
        signed_prekey_sig_b64 = excluded.signed_prekey_sig_b64,
        updated_at = NOW()`,
      [
        req.auth!.deviceId,
        req.auth!.userId,
        parsed.data.identityDhPubB64,
        parsed.data.identitySignPubB64,
        parsed.data.signedPreKeyId,
        parsed.data.signedPreKeyPubB64,
        parsed.data.signedPreKeySigB64,
      ]
    );

    for (const otk of parsed.data.oneTimePreKeys) {
      await client.query(
        `INSERT INTO one_time_prekeys (device_id, user_id, key_id, pub_b64)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (device_id, key_id) DO NOTHING`,
        [req.auth!.deviceId, req.auth!.userId, otk.id, otk.pubB64]
      );
    }
    await client.query('COMMIT');
    res.json({ uploaded: true });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ message: (err as Error).message });
  } finally {
    client.release();
  }
});

messagingRouter.get('/keys/bundle/:userId', async (req: AuthenticatedRequest, res) => {
  const targetCheck = z.string().uuid().safeParse(req.params.userId);
  if (!targetCheck.success) {
    res.status(400).json({ message: 'Invalid userId.' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const idRes = await client.query<{
      device_id: string;
      user_id: string;
      identity_dh_pub_b64: string;
      identity_sign_pub_b64: string;
      signed_prekey_id: number;
      signed_prekey_pub_b64: string;
      signed_prekey_sig_b64: string;
    }>(
      `SELECT device_id, user_id, identity_dh_pub_b64, identity_sign_pub_b64,
              signed_prekey_id, signed_prekey_pub_b64, signed_prekey_sig_b64
       FROM device_identity_keys
       WHERE user_id = $1
       ORDER BY updated_at DESC
       LIMIT 1`,
      [targetCheck.data]
    );

    const row = idRes.rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      res.status(404).json({ message: 'Peer E2EE prekey bundle not published yet.' });
      return;
    }

    // Atomically consume one unused one-time prekey if available
    const otkRes = await client.query<{ key_id: number; pub_b64: string }>(
      `UPDATE one_time_prekeys
       SET consumed_at = NOW()
       WHERE id = (
         SELECT id FROM one_time_prekeys
         WHERE device_id = $1 AND consumed_at IS NULL
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING key_id, pub_b64`,
      [row.device_id]
    );

    await client.query('COMMIT');

    res.json({
      bundle: {
        userId: row.user_id,
        deviceId: row.device_id,
        identityDhPubB64: row.identity_dh_pub_b64,
        identitySignPubB64: row.identity_sign_pub_b64,
        signedPreKeyId: row.signed_prekey_id,
        signedPreKeyPubB64: row.signed_prekey_pub_b64,
        signedPreKeySigB64: row.signed_prekey_sig_b64,
        oneTimePreKey: otkRes.rows[0]
          ? { id: otkRes.rows[0].key_id, pubB64: otkRes.rows[0].pub_b64 }
          : null,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ message: (err as Error).message });
  } finally {
    client.release();
  }
});

// Profile read & update (never exposes email publicly to other users)
messagingRouter.get('/profile/me', async (req: AuthenticatedRequest, res) => {
  const result = await pool.query(
    `SELECT u.id, u.phone_e164 AS "phoneE164", u.email, u.email_verified AS "emailVerified",
            u.username, u.created_at AS "createdAt",u.two_step_enabled AS "twoStepEnabled", p.full_name AS "fullName", p.bio, p.avatar_url AS "avatarUrl", p.links,
            p.online_status AS "onlineStatus", p.last_seen_at AS "lastSeenAt",
            p.privacy_last_seen AS "privacyLastSeen", p.privacy_avatar AS "privacyAvatar",
            p.privacy_status AS "privacyStatus"
     FROM users u
     JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = $1`,
    [req.auth!.userId]
  );
  res.json({...result.rows[0],clientFeatures:{statusViewerList:1,accountMetadata:1,supportMessages:isEmailConfigured()?1:0}});
});

messagingRouter.patch('/profile/me', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120).optional(),
    username: z.string().regex(/^[a-z0-9_]{3,40}$/).optional(),
    bio: z.string().max(500).optional(),
    avatarUrl: profilePhoto.nullable().optional(),
    links: z.array(z.object({
      title: z.string().trim().max(60).default(''),
      url: z.string().trim().max(2048).url().refine(value => {
        try {
          const url = new URL(value);
          return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
        } catch { return false; }
      }, 'Use a valid http or https website link.'),
    })).max(5).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0].message });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (parsed.data.username) {
      await client.query(`UPDATE users SET username = $1, updated_at = NOW() WHERE id = $2`, [
      parsed.data.username,
      req.auth!.userId,
      ]);
    }
    await client.query(
    `UPDATE user_profiles
     SET full_name = COALESCE($1, full_name),
         bio = COALESCE($2, bio),
         avatar_url = CASE WHEN $4 THEN $5 ELSE avatar_url END,
         links = COALESCE($6::jsonb, links),
         updated_at = NOW()
     WHERE user_id = $3`,
    [parsed.data.fullName ?? null, parsed.data.bio ?? null, req.auth!.userId,
      parsed.data.avatarUrl !== undefined, parsed.data.avatarUrl ?? null,
      parsed.data.links === undefined ? null : JSON.stringify(parsed.data.links)]
    );
    await client.query('COMMIT');
    res.json({ updated: true, linksSaved: parsed.data.links !== undefined });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status((error as {code?:string}).code === '23505' ? 409 : 503).json({message:
      (error as {code?:string}).code === '23505' ? 'This username is already in use.' : 'Could not save your profile. Try again.'});
  } finally { client.release(); }
});

// Discovery never grants status access. Save an account explicitly after checking its identity.
const visibleContact = `u.account_status='active' AND u.id<>$1 AND NOT EXISTS (
  SELECT 1 FROM blocked_users b WHERE
    (b.blocker_user_id=$1 AND b.blocked_user_id=u.id) OR
    (b.blocker_user_id=u.id AND b.blocked_user_id=$1))`;
const contactFields = `u.id AS "registeredUserId", u.username, false AS "isBlocked",
  ${visibleProfilePhoto} AS "avatarUrl",
  CASE WHEN COALESCE(privacy.about_scope,'everyone')='everyone'
    OR (privacy.about_scope='contacts' AND known.contact_user_id IS NOT NULL) THEN p.bio END AS bio`;
const contactJoins = `JOIN user_profiles p ON p.user_id=u.id
  LEFT JOIN user_privacy_settings privacy ON privacy.user_id=u.id
  LEFT JOIN user_contacts known ON known.owner_user_id=u.id AND known.contact_user_id=$1`;

messagingRouter.get('/contacts', async (req: AuthenticatedRequest, res) => {
  try {
    const rows = await pool.query(
      `SELECT uc.id, uc.saved_name AS "savedName", u.phone_e164 AS "phoneE164",
        true AS "isRegistered", ${contactFields}
       FROM user_contacts uc JOIN users u ON u.id=uc.contact_user_id AND uc.phone_sha256=u.phone_sha256
       ${contactJoins} WHERE uc.owner_user_id=$1 AND ${visibleContact}
       ORDER BY uc.saved_name`, [req.auth!.userId]
    );
    res.json({contacts: rows.rows});
  } catch {
    res.status(503).json({message:'Unable to load contacts.'});
  }
});

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const syncLimit = rateLimit({
  windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req: AuthenticatedRequest) => req.auth!.userId,
  message: {message:'Contact sync limit reached. Please retry later.'},
});
messagingRouter.post('/contacts/sync', syncLimit, async (req: AuthenticatedRequest, res) => {
  const parsed = z.object({hashes:z.array(hash).max(5000)}).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({message:'Invalid contact hash batch.'});
    return;
  }
  try {
    const matches = await pool.query(
      `SELECT u.phone_sha256 AS "phoneHash", ${contactFields}
       FROM users u ${contactJoins}
       WHERE u.phone_sha256 = ANY($2::char(64)[]) AND ${visibleContact}`,
      [req.auth!.userId, parsed.data.hashes]
    );
    res.json({matches:matches.rows});
  } catch {
    res.status(503).json({message:'Contact sync unavailable.'});
  }
});

messagingRouter.post('/contacts/confirmed', async (req: AuthenticatedRequest, res) => {
  const parsed = z.object({userId:z.string().uuid(), phoneHash:hash, saved:z.boolean()}).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({message:'Invalid contact.'});
    return;
  }
  const {userId, phoneHash, saved} = parsed.data;
  try {
    const result = await pool.query(saved ?
      `INSERT INTO user_contacts(owner_user_id,contact_user_id,saved_name,phone_sha256)
       SELECT $1,u.id,'@'||u.username,u.phone_sha256 FROM users u
       WHERE u.id=$2 AND u.phone_sha256=$3 AND ${visibleContact}
       ON CONFLICT(owner_user_id,phone_sha256) DO UPDATE SET contact_user_id=EXCLUDED.contact_user_id,
         saved_name=EXCLUDED.saved_name RETURNING id` :
      `DELETE FROM user_contacts WHERE owner_user_id=$1 AND contact_user_id=$2 AND phone_sha256=$3 RETURNING id`,
      [req.auth!.userId,userId,phoneHash]
    );
    if (!result.rowCount) {
      res.status(409).json({message:'Contact changed. Refresh your contacts and try again.'});
      return;
    }
    res.json({saved});
  } catch {
    res.status(503).json({message:'Unable to update this contact.'});
  }
});

messagingRouter.post('/contacts/save-peer',async(req:AuthenticatedRequest,res)=>{
  const parsed=z.object({conversationId:z.string().uuid(),peerUserId:z.string().uuid()}).safeParse(req.body);
  if(!parsed.success){res.status(400).json({message:'Choose the contact from an existing chat.'});return;}
  const pair=[req.auth!.userId,parsed.data.peerUserId].sort().join(':');
  const saved=await pool.query(`INSERT INTO user_contacts(owner_user_id,contact_user_id,saved_name,phone_sha256)
    SELECT $1,u.id,p.full_name,u.phone_sha256 FROM conversations c
      JOIN users u ON u.id=$2 JOIN user_profiles p ON p.user_id=u.id
    WHERE c.id=$3 AND c.type='direct' AND c.direct_pair_key=$4
      AND u.account_status='active' AND NOT EXISTS(SELECT 1 FROM blocked_users b WHERE
        (b.blocker_user_id=$1 AND b.blocked_user_id=u.id) OR(b.blocker_user_id=u.id AND b.blocked_user_id=$1))
    ON CONFLICT(owner_user_id,phone_sha256) DO UPDATE SET contact_user_id=excluded.contact_user_id
    RETURNING id`,[req.auth!.userId,parsed.data.peerUserId,parsed.data.conversationId,pair]);
  if(!saved.rowCount){res.status(403).json({message:'This contact cannot be saved from this chat.'});return;}
  res.json({saved:true});
});

// Direct conversations & E2EE message history
messagingRouter.post('/conversations/direct', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ peerUserId: z.string().uuid() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid peerUserId.' });
    return;
  }

  const peer = await pool.query(
    `SELECT p.full_name, ${contactFields} FROM users u ${contactJoins}
     WHERE u.id=$2 AND ${visibleContact}`, [req.auth!.userId, parsed.data.peerUserId]
  );
  if (!peer.rowCount) {
    res.status(404).json({message: 'Contact unavailable.'});
    return;
  }

  const pairKey = [req.auth!.userId, parsed.data.peerUserId].sort().join(':');
  const conv = await pool.query<{ id: string }>(
    `INSERT INTO conversations (type, direct_pair_key)
     VALUES ('direct', $1)
     ON CONFLICT (direct_pair_key) DO UPDATE SET updated_at = NOW()
     RETURNING id`,
    [pairKey]
  );



  res.json({
    conversation: {
      id: conv.rows[0].id,
      type: 'direct',
      title: peer.rows[0]?.full_name || 'VOXA User',
      avatarUrl: peer.rows[0]?.avatarUrl || null,
      peerUserId: parsed.data.peerUserId,
      unreadCount: 0,
      isPinned: false,
      isArchived: false,
      isMuted: false,
    },
  });
});

messagingRouter.get('/conversations', async (req: AuthenticatedRequest, res) => {
  const rows = await pool.query(
    `SELECT c.id, c.type, peer.id AS "peerUserId",
            (SELECT COUNT(*)::int FROM messages unread JOIN message_delivery_receipts receipt ON receipt.message_id=unread.id
             WHERE unread.conversation_id=c.id AND receipt.recipient_user_id=$1 AND receipt.read_at IS NULL
               AND NOT unread.deleted_for_everyone AND(unread.expires_at IS NULL OR unread.expires_at>NOW())) AS "unreadCount",
            COALESCE(g.avatar_url,${visibleProfilePhoto}) AS "avatarUrl",
            EXISTS(SELECT 1 FROM status_updates s LEFT JOIN user_privacy_settings ups ON ups.user_id=s.user_id
              WHERE s.user_id=peer.id AND ${statusVisible}) AS "hasStatus",
            COALESCE(g.name, p.full_name, 'Conversation') AS title,
            c.group_id AS "groupId",
            c.disappearing_ttl_seconds AS "disappearingTtlSeconds",
            g.only_admins_can_send AS "onlyAdminsCanSend",
            g.restricted_chat AS "restrictedChat",
            CASE WHEN latest.created_at IS NOT NULL THEN 'Encrypted message' END AS "lastMessagePreview",
            latest.created_at AS "lastMessageAt"
     FROM conversations c
     LEFT JOIN groups g ON g.id = c.group_id
     LEFT JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = $1
     LEFT JOIN users peer ON c.type = 'direct' AND peer.id::text = ANY(string_to_array(c.direct_pair_key, ':')) AND peer.id <> $1
     LEFT JOIN user_profiles p ON p.user_id = peer.id
     LEFT JOIN user_privacy_settings privacy ON privacy.user_id=p.user_id
     LEFT JOIN LATERAL (
       SELECT m.created_at FROM messages m
       WHERE m.conversation_id = c.id AND NOT m.deleted_for_everyone
         AND m.created_at>COALESCE((SELECT cleared_before FROM conversation_user_settings WHERE conversation_id=c.id AND user_id=$1),'epoch')
         AND (m.expires_at IS NULL OR m.expires_at > NOW())
       ORDER BY m.created_at DESC LIMIT 1
     ) latest ON TRUE
     WHERE (c.type = 'group' AND gm.user_id = $1)
        OR (c.type = 'direct' AND $1::text = ANY(string_to_array(c.direct_pair_key, ':')))
     ORDER BY "lastMessageAt" DESC NULLS LAST`,
    [req.auth!.userId]
  );
  const encryptedStatus=await statusV2Summaries(req.auth!.userId,req.auth!.deviceId,rows.rows.map(row=>row.peerUserId).filter(Boolean));
  res.json({ conversations: rows.rows.map(row=>({...row,hasStatus:row.hasStatus||encryptedStatus.has(row.peerUserId)})) });
});

// Presence and latest visible status for a participant in a direct chat.
messagingRouter.get('/conversations/:id/presence', async (req: AuthenticatedRequest, res) => {
  const conversation = z.string().uuid().safeParse(req.params.id);
  if (!conversation.success) {
    res.status(400).json({ message: 'Invalid conversation ID.' });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT u.id AS "userId",p.online_status, p.last_seen_at,p.presence_expires_at, privacy.online_scope,
         ${visibleProfilePhoto} AS "avatarUrl", p.full_name AS "fullName",
         CASE WHEN EXISTS (SELECT 1 FROM user_contacts uc WHERE uc.owner_user_id=$1 AND uc.contact_user_id=u.id)
           THEN u.phone_e164 END AS "phoneE164",
         latest.media_type AS "statusType", latest.text_content AS "statusText", latest.created_at AS "statusAt",
         CASE COALESCE(privacy.last_seen_scope, p.privacy_last_seen)
           WHEN 'everyone' THEN TRUE
           WHEN 'contacts' THEN known.contact_user_id IS NOT NULL
           WHEN 'except' THEN known.contact_user_id IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM privacy_contact_exceptions exception
             WHERE exception.user_id = u.id AND exception.target_user_id = $1
               AND exception.rule_type = 'last_seen' AND exception.mode = 'exclude'
           )
           ELSE FALSE
         END AS last_seen_allowed
       FROM conversations c
       JOIN users u ON u.id::text = ANY(string_to_array(c.direct_pair_key, ':'))
       ${contactJoins}
       LEFT JOIN LATERAL (
         SELECT s.media_type, s.text_content, s.created_at FROM status_updates s
         LEFT JOIN user_privacy_settings ups ON ups.user_id=s.user_id
         WHERE s.user_id=u.id AND ${statusVisible}
         ORDER BY s.created_at DESC LIMIT 1
       ) latest ON TRUE
       WHERE c.id = $2 AND c.type = 'direct'
         AND $1::uuid::text = ANY(string_to_array(c.direct_pair_key, ':'))
         AND ${visibleContact}
       LIMIT 1`,
      [req.auth!.userId, conversation.data]
    );
    const peer = result.rows[0];
    const encryptedStatus=peer?(await statusV2Summaries(req.auth!.userId,req.auth!.deviceId,[peer.userId])).get(peer.userId):undefined;
    const useEncrypted=encryptedStatus&&(!peer.statusAt||Date.parse(encryptedStatus.createdAt)>Date.parse(peer.statusAt));
    res.json({
      online: peer?.online_status === 'online' && Date.parse(peer.presence_expires_at)>Date.now()
        && (peer.last_seen_allowed || peer.online_scope === 'everyone'),
      lastSeenAt: peer?.last_seen_allowed ? peer.last_seen_at : null,
      profile: peer ? { avatarUrl: peer.avatarUrl, fullName: peer.fullName, phoneE164: peer.phoneE164 } : null,
      status: useEncrypted ? {id:encryptedStatus.id,type:encryptedStatus.mediaType,text:"Encrypted Status",createdAt:encryptedStatus.createdAt,encryptionVersion:2} : peer?.statusAt ? { type: peer.statusType, text: peer.statusText, createdAt: peer.statusAt } : null,
    });
  } catch {
    res.status(503).json({ message: 'Presence unavailable.' });
  }
});

// IDOR-protected encrypted message history fetch
messagingRouter.get('/conversations/:id/messages', async (req: AuthenticatedRequest, res) => {
  const convIdCheck = z.string().uuid().safeParse(req.params.id);
  if (!convIdCheck.success) {
    res.status(400).json({ message: 'Invalid conversation ID.' });
    return;
  }

  const allowed = await isConversationMember(req.auth!.userId, convIdCheck.data);
  if (!allowed) {
    res.status(403).json({ message: 'You are not a participant in this conversation.' });
    return;
  }

  const rows = await pool.query(
    `SELECT m.id, m.client_temp_id AS "clientTempId", m.conversation_id AS "conversationId",
            m.sender_id AS "senderId", p.full_name AS "senderName",
            m.message_type AS type, '' AS body,
            COALESCE((SELECT CASE WHEN BOOL_AND(r.status='read') THEN 'read'
              WHEN BOOL_AND(r.status IN('delivered','read')) THEN 'delivered' ELSE 'sent' END
              FROM message_delivery_receipts r WHERE r.message_id=m.id),'sent') AS status,
            CASE WHEN m.ciphertext_envelope->>'kind'='group' AND m.sender_id<>$2::uuid
              THEN m.ciphertext_envelope->'recipients'->$2::uuid::text ELSE m.ciphertext_envelope END AS "ciphertextEnvelope",
            m.is_view_once AS "isViewOnce", COALESCE(opened.opened_at,m.view_once_opened_at) AS "viewOnceOpenedAt",
            m.reply_to_message_id AS "replyToMessageId", m.expires_at AS "expiresAt",
            m.is_edited AS "isEdited", m.deleted_for_everyone AS "deletedForEveryone",
            m.created_at AS "createdAt"
     FROM messages m
     JOIN user_profiles p ON p.user_id = m.sender_id
     LEFT JOIN media_open_receipts opened ON opened.message_id=m.id AND opened.recipient_user_id=$2
     WHERE m.conversation_id = $1
       AND m.created_at>COALESCE((SELECT cleared_before FROM conversation_user_settings WHERE conversation_id=$1 AND user_id=$2),'epoch')
       AND (m.expires_at IS NULL OR m.expires_at > NOW())
     ORDER BY m.created_at DESC
     LIMIT 200`,
    [convIdCheck.data,req.auth!.userId]
  );
  res.json({ messages: rows.rows.reverse() });
});

messagingRouter.put('/conversations/:id/timer',async(req:AuthenticatedRequest,res)=>{
  const parsed=z.object({seconds:z.union([z.literal(0),z.literal(86400),z.literal(604800),z.literal(2592000)])}).safeParse(req.body);
  const id=z.string().uuid().safeParse(req.params.id);
  if(!parsed.success||!id.success){res.status(400).json({message:'Choose a supported disappearing message timer.'});return;}
  if(!await isConversationMember(req.auth!.userId,id.data)){res.sendStatus(403);return;}
  const group=await pool.query(`SELECT g.only_admins_edit_info,ga.role FROM conversations c
    JOIN groups g ON g.id=c.group_id LEFT JOIN group_administrators ga ON ga.group_id=g.id AND ga.user_id=$2
    WHERE c.id=$1`,[id.data,req.auth!.userId]);
  if(group.rows[0]?.only_admins_edit_info&&!group.rows[0]?.role){res.status(403).json({message:'Only group administrators can change this timer.'});return;}
  await pool.query('UPDATE conversations SET disappearing_ttl_seconds=$2,updated_at=NOW() WHERE id=$1',[id.data,parsed.data.seconds]);
  res.json({seconds:parsed.data.seconds});
});

// A recipient claims a single, short-lived download without publishing file keys to the server.
messagingRouter.post('/messages/:id/view-once-open',async(req:AuthenticatedRequest,res)=>{
  const id=z.string().uuid().safeParse(req.params.id);
  if(!id.success){res.sendStatus(404);return;}
  const message=await pool.query('SELECT conversation_id FROM messages WHERE id=$1',[id.data]);
  if(!message.rowCount||!await isConversationMember(req.auth!.userId,message.rows[0].conversation_id)){
    res.status(403).json({message:'This media is not available to this account.'});return;
  }
  const token=crypto.randomBytes(32).toString('hex');
  try{
    const opened=await pool.query(`INSERT INTO media_open_receipts(message_id,recipient_user_id,token_hash,expires_at)
      SELECT m.id,$2,$3,NOW()+INTERVAL '60 seconds' FROM messages m
      JOIN encrypted_media media ON media.id=m.media_id AND media.message_id=m.id
      WHERE m.id=$1 AND m.is_view_once AND NOT m.deleted_for_everyone AND m.sender_id<>$2
        AND media.expires_at>NOW() AND media.view_once
        AND(m.expires_at IS NULL OR m.expires_at>NOW())
      ON CONFLICT DO NOTHING RETURNING message_id`,[id.data,req.auth!.userId,crypto.createHash('sha256').update(token).digest('hex')]);
    if(!opened.rowCount){res.status(410).json({message:'View Once media has already been opened or has expired.'});return;}
    res.json({opened:true,downloadToken:token});
  }catch{res.status(503).json({message:'Could not open this media.'});}
});

// Delete for Everyone (Sender-only enforcement)
messagingRouter.delete('/messages/:id/for-everyone',async(req:AuthenticatedRequest,res)=>{
  try{
    const removed=await deleteOwnMessage(req.app.get('io'),req.auth!.userId,req.params.id);
    if(!removed){res.status(403).json({message:'Only the sender can delete this message for everyone.'});return;}
    res.json({deletedForEveryone:true});
  }catch{res.status(503).json({message:'Could not delete this message. Please retry.'});}
});

// Groups (1,000-member limit + backend admin RBAC + sender key epoch rotation)
messagingRouter.post('/groups', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(500).optional().default(''),
    onlyAdminsCanSend: z.boolean().optional().default(false),
    memberIds: z.array(z.string().uuid()).max(999).optional().default([]),
    avatarUrl:profilePhoto.optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0].message });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const gRes = await client.query<{ id: string }>(
      `INSERT INTO groups (name, description, owner_user_id, max_members, only_admins_can_send,avatar_url)
       VALUES ($1, $2, $3, 1000, $4,$5) RETURNING id`,
      [parsed.data.name, parsed.data.description, req.auth!.userId, parsed.data.onlyAdminsCanSend,parsed.data.avatarUrl??null]
    );
    const groupId = gRes.rows[0].id;

    await client.query(`INSERT INTO conversations (type, group_id) VALUES ('group', $1)`, [groupId]);
    await client.query(`INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)`, [
      groupId,
      req.auth!.userId,
    ]);
    await client.query(
      `INSERT INTO group_administrators (group_id, user_id, role, assigned_by)
       VALUES ($1, $2, 'owner', $2)`,
      [groupId, req.auth!.userId]
    );
    await client.query("INSERT INTO group_events(group_id,actor_user_id,event_type) VALUES($1,$2,'group_created')",[groupId,req.auth!.userId]);

    if (parsed.data.memberIds.length) await client.query(
      `WITH eligible AS (
        SELECT u.id, CASE COALESCE(privacy.groups_scope, 'everyone')
          WHEN 'everyone' THEN TRUE
          WHEN 'contacts' THEN known.contact_user_id IS NOT NULL
          WHEN 'except' THEN known.contact_user_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM privacy_contact_exceptions x WHERE x.user_id=u.id AND x.target_user_id=$1
              AND x.rule_type='groups' AND x.mode='exclude')
          ELSE FALSE END AS direct
        FROM users u ${contactJoins}
        WHERE u.id=ANY($2::uuid[]) AND ${visibleContact}
          AND EXISTS (SELECT 1 FROM user_contacts saved WHERE saved.owner_user_id=$1 AND saved.contact_user_id=u.id)
      ), added AS (
        INSERT INTO group_members (group_id,user_id)
        SELECT $3,id FROM eligible WHERE direct ON CONFLICT DO NOTHING
      )
      INSERT INTO group_invitations (group_id,invited_user_id,invited_by_user_id,status)
      SELECT $3,id,$1,'pending' FROM eligible WHERE NOT direct ON CONFLICT DO NOTHING`,
      [req.auth!.userId, parsed.data.memberIds, groupId]
    );
    await client.query('COMMIT');
    res.status(201).json({ groupId });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(400).json({ message: (err as Error).message });
  } finally {
    client.release();
  }
});

messagingRouter.get('/groups/:groupId/members', async (req: AuthenticatedRequest, res) => {
  const memberCheck = await pool.query(
    `SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2`,
    [req.params.groupId, req.auth!.userId]
  );
  if (!memberCheck.rows[0]) {
    res.status(403).json({ message: 'Only group members can inspect member list.' });
    return;
  }

  const members = await pool.query(
    `SELECT gm.user_id AS "userId", p.full_name AS "fullName", u.username, gm.member_tag AS "memberTag", ${visibleProfilePhoto} AS "avatarUrl",
            COALESCE(ga.role, 'member') AS role, gm.joined_at AS "joinedAt"
     FROM group_members gm
     JOIN users u ON u.id = gm.user_id
     JOIN user_profiles p ON p.user_id = u.id
     LEFT JOIN user_privacy_settings privacy ON privacy.user_id=u.id
     LEFT JOIN group_administrators ga ON ga.group_id = gm.group_id AND ga.user_id = gm.user_id
     WHERE gm.group_id = $2`,
    [req.auth!.userId, req.params.groupId]
  );
  res.json({ members: members.rows });
});

messagingRouter.post('/groups/:groupId/admins/:userId', async (req: AuthenticatedRequest, res) => {
  const adminCheck = await pool.query(
    `SELECT 1 FROM group_administrators WHERE group_id = $1 AND user_id = $2`,
    [req.params.groupId, req.auth!.userId]
  );
  if (!adminCheck.rows[0]) {
    res.status(403).json({ message: 'Only group administrators can promote members.' });
    return;
  }
  const promoted=await pool.query(
    `INSERT INTO group_administrators (group_id, user_id, role, assigned_by)
     SELECT $1,$2,'admin',$3 WHERE EXISTS(SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2)
     ON CONFLICT (group_id, user_id) DO NOTHING RETURNING user_id`,
    [req.params.groupId, req.params.userId, req.auth!.userId]
  );
  if(promoted.rowCount)await pool.query("INSERT INTO group_events(group_id,actor_user_id,target_user_id,event_type) VALUES($1,$2,$3,'admin_promoted')",[req.params.groupId,req.auth!.userId,req.params.userId]);
  res.json({ promoted: true });
});

messagingRouter.delete('/groups/:groupId/admins/:userId', async (req: AuthenticatedRequest, res) => {
  const adminCheck = await pool.query(
    `SELECT 1 FROM group_administrators WHERE group_id = $1 AND user_id = $2`,
    [req.params.groupId, req.auth!.userId]
  );
  if (!adminCheck.rows[0]) {
    res.status(403).json({ message: 'Only group administrators can demote admins.' });
    return;
  }
  const demoted=await pool.query(
    `DELETE FROM group_administrators WHERE group_id = $1 AND user_id = $2 AND role <> 'owner' RETURNING user_id`,
    [req.params.groupId, req.params.userId]
  );
  if(demoted.rowCount)await pool.query("INSERT INTO group_events(group_id,actor_user_id,target_user_id,event_type) VALUES($1,$2,$3,'admin_removed')",[req.params.groupId,req.auth!.userId,req.params.userId]);
  res.json({ demoted: true });
});

messagingRouter.post('/groups/:groupId/leave', async (req: AuthenticatedRequest, res) => {
  await pool.query(`DELETE FROM group_members WHERE group_id = $1 AND user_id = $2`, [
    req.params.groupId,
    req.auth!.userId,
  ]);
  await pool.query(
    `UPDATE groups SET sender_key_epoch = sender_key_epoch + 1, updated_at = NOW() WHERE id = $1`,
    [req.params.groupId]
  );
  res.json({ left: true, rotatedSenderKeyEpoch: true });
});

// Group Privacy-Respecting Member Add / Private Invitation
messagingRouter.post('/groups/:groupId/invite', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ targetUserId: z.string().uuid() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Valid targetUserId required.' });
    return;
  }

  const adminCheck = await pool.query(
    `SELECT 1 FROM groups g JOIN group_members gm ON gm.group_id=g.id AND gm.user_id=$2
      LEFT JOIN group_administrators ga ON ga.group_id=g.id AND ga.user_id=$2
      WHERE g.id=$1 AND (ga.user_id IS NOT NULL OR NOT g.only_admins_add_members)`,
    [req.params.groupId, req.auth!.userId]
  );
  if (!adminCheck.rows[0]) {
    res.status(403).json({ message: 'Only administrators can add or invite members.' });
    return;
  }

  // Enforce blocked list
  const blocked = await pool.query(
    `SELECT 1 FROM blocked_users
     WHERE (blocker_user_id = $1 AND blocked_user_id = $2)
        OR (blocker_user_id = $2 AND blocked_user_id = $1)`,
    [req.auth!.userId, parsed.data.targetUserId]
  );
  if (blocked.rows[0]) {
    res.status(403).json({ message: 'Cannot add or invite blocked user.' });
    return;
  }

  const privRow = await pool.query<{ groups_scope: string }>(
    `SELECT COALESCE(groups_scope, 'everyone') AS groups_scope
     FROM user_privacy_settings WHERE user_id = $1`,
    [parsed.data.targetUserId]
  );
  const scope = privRow.rows[0]?.groups_scope || 'everyone';

  const isContact = await pool.query(
    `SELECT 1 FROM user_contacts WHERE owner_user_id = $1 AND contact_user_id = $2`,
    [parsed.data.targetUserId, req.auth!.userId]
  );
  const isExcluded = await pool.query(
    `SELECT 1 FROM privacy_contact_exceptions
     WHERE user_id = $1 AND rule_type = 'groups' AND target_user_id = $2 AND mode = 'exclude'`,
    [parsed.data.targetUserId, req.auth!.userId]
  );

  const canDirectAdd =
    scope === 'everyone' ||
    (scope === 'contacts' && Boolean(isContact.rows[0])) ||
    (scope === 'except' && Boolean(isContact.rows[0]) && !isExcluded.rows[0]);

  if (canDirectAdd) {
    const added=await pool.query(
      `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING user_id`,
      [req.params.groupId, parsed.data.targetUserId]
    );
    if(added.rowCount)await pool.query("INSERT INTO group_events(group_id,actor_user_id,target_user_id,event_type) VALUES($1,$2,$3,'member_added')",[req.params.groupId,req.auth!.userId,parsed.data.targetUserId]);
    res.json({ addedDirectly: true, invitationSent: false });
    return;
  }

  await pool.query(
    `INSERT INTO group_invitations (group_id, invited_user_id, invited_by_user_id, status)
     VALUES ($1, $2, $3, 'pending')
     ON CONFLICT (group_id, invited_user_id) DO UPDATE SET status = 'pending', expires_at = NOW() + INTERVAL '7 days'`,
    [req.params.groupId, parsed.data.targetUserId, req.auth!.userId]
  );
  res.status(202).json({ addedDirectly: false, invitationSent: true });
});

messagingRouter.post('/groups/invitations/:inviteId/respond', async (req: AuthenticatedRequest, res) => {
  const parsed = z.object({ action: z.enum(['accept', 'decline']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Action must be accept or decline.' });
    return;
  }
  const invRes = await pool.query<{ group_id: string }>(
    `UPDATE group_invitations SET status = $1
     WHERE id = $2 AND invited_user_id = $3 AND status = 'pending' AND expires_at > NOW()
     RETURNING group_id`,
    [parsed.data.action === 'accept' ? 'accepted' : 'declined', req.params.inviteId, req.auth!.userId]
  );
  if (!invRes.rows[0]) {
    res.status(404).json({ message: 'Group invitation not found or expired.' });
    return;
  }
  if (parsed.data.action === 'accept') {
    await pool.query(
      `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [invRes.rows[0].group_id, req.auth!.userId]
    );
  }
  res.json({ status: parsed.data.action });
});

// Broadcast Lists, Management (Settings > Broadcasts), Contact Sync & E2EE Dispatch
messagingRouter.get('/broadcasts/lists', async (req: AuthenticatedRequest, res) => {
  const rows = await pool.query(
    `SELECT bl.id, bl.name, bl.created_at AS "createdAt", bl.updated_at AS "updatedAt",
            COUNT(br.id)::int AS "recipientCount",
            COUNT(br.recipient_user_id)::int AS "eligibleCount"
     FROM broadcast_lists bl
     LEFT JOIN broadcast_recipients br ON br.broadcast_list_id = bl.id
     WHERE bl.owner_user_id = $1
     GROUP BY bl.id
     ORDER BY bl.updated_at DESC`,
    [req.auth!.userId]
  );
  res.json({ lists: rows.rows });
});

messagingRouter.post('/broadcasts/lists', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    name: z.string().min(1).max(120),
    recipientUserIds: z.array(z.string().uuid()).optional().default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Broadcast list name required.' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query<{ id: string; name: string; createdAt: Date; updatedAt: Date }>(
      `INSERT INTO broadcast_lists (owner_user_id, name)
       VALUES ($1, $2)
       RETURNING id, name, created_at AS "createdAt", updated_at AS "updatedAt"`,
      [req.auth!.userId, parsed.data.name]
    );
    const list = inserted.rows[0];

    const uniqueRecipientIds = Array.from(new Set(parsed.data.recipientUserIds)).filter(
      (id) => id !== req.auth!.userId
    );
    let eligibleCount = 0;

    for (const rid of uniqueRecipientIds) {
      const userRes = await client.query<{ id: string; phone_e164: string; full_name: string }>(
        `SELECT u.id, u.phone_e164, p.full_name
         FROM users u
         JOIN user_profiles p ON p.user_id = u.id
         LEFT JOIN recipient_consent rc ON rc.sender_user_id = $2 AND rc.recipient_user_id = u.id
         WHERE u.id = $1
           AND u.account_status = 'active'
           AND COALESCE(rc.consent_status, 'opted_in') = 'opted_in'
           AND NOT EXISTS(
             SELECT 1 FROM blocked_users b
             WHERE (b.blocker_user_id = $1 AND b.blocked_user_id = $2)
                OR (b.blocker_user_id = $2 AND b.blocked_user_id = $1)
           )`,
        [rid, req.auth!.userId]
      );
      if (userRes.rows[0]) {
        const u = userRes.rows[0];
        await client.query(
          `INSERT INTO broadcast_recipients (broadcast_list_id, recipient_user_id, phone_e164, display_name)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (broadcast_list_id, phone_e164) DO NOTHING`,
          [list.id, u.id, u.phone_e164, u.full_name]
        );
        eligibleCount += 1;
      }
    }

    await client.query('COMMIT');
    res.status(201).json({
      id: list.id,
      name: list.name,
      recipientCount: eligibleCount,
      eligibleCount,
      createdAt: list.createdAt.toISOString(),
      updatedAt: list.updatedAt.toISOString(),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ message: (err as Error).message });
  } finally {
    client.release();
  }
});

messagingRouter.patch('/broadcasts/lists/:listId', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ name: z.string().min(1).max(120) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Valid broadcast name required.' });
    return;
  }
  const updated = await pool.query(
    `UPDATE broadcast_lists SET name = $1, updated_at = NOW()
     WHERE id = $2 AND owner_user_id = $3 RETURNING id`,
    [parsed.data.name, req.params.listId, req.auth!.userId]
  );
  if (!updated.rows[0]) {
    res.status(404).json({ message: 'Broadcast list not found.' });
    return;
  }
  res.json({ updated: true });
});

messagingRouter.delete('/broadcasts/lists/:listId', async (req: AuthenticatedRequest, res) => {
  await pool.query(`DELETE FROM broadcast_lists WHERE id = $1 AND owner_user_id = $2`, [
    req.params.listId,
    req.auth!.userId,
  ]);
  res.json({ deleted: true });
});

messagingRouter.get('/broadcasts/lists/:listId/recipients', async (req: AuthenticatedRequest, res) => {
  const ownerCheck = await pool.query(
    `SELECT 1 FROM broadcast_lists WHERE id = $1 AND owner_user_id = $2`,
    [req.params.listId, req.auth!.userId]
  );
  if (!ownerCheck.rows[0]) {
    res.status(404).json({ message: 'Broadcast list not found.' });
    return;
  }

  const rows = await pool.query(
    `SELECT br.id, br.phone_e164 AS "phoneE164", br.display_name AS "displayName",
            br.recipient_user_id AS "registeredUserId",
            CASE
              WHEN br.recipient_user_id IS NULL THEN 'unregistered'
              ELSE COALESCE(rc.consent_status, 'opted_in')
            END AS "consentStatus"
     FROM broadcast_recipients br
     LEFT JOIN recipient_consent rc ON rc.sender_user_id = $2 AND rc.recipient_user_id = br.recipient_user_id
     WHERE br.broadcast_list_id = $1
     ORDER BY br.display_name ASC`,
    [req.params.listId, req.auth!.userId]
  );
  res.json({ recipients: rows.rows });
});

messagingRouter.post('/broadcasts/lists/:listId/recipients', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ recipientUserIds: z.array(z.string().uuid()).min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'recipientUserIds required.' });
    return;
  }

  const ownerCheck = await pool.query(
    `SELECT 1 FROM broadcast_lists WHERE id = $1 AND owner_user_id = $2`,
    [req.params.listId, req.auth!.userId]
  );
  if (!ownerCheck.rows[0]) {
    res.status(404).json({ message: 'Broadcast list not found.' });
    return;
  }

  let added = 0;
  for (const rid of Array.from(new Set(parsed.data.recipientUserIds))) {
    if (rid === req.auth!.userId) continue;
    const uRes = await pool.query<{ id: string; phone_e164: string; full_name: string }>(
      `SELECT u.id, u.phone_e164, p.full_name
       FROM users u
       JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN recipient_consent rc ON rc.sender_user_id = $2 AND rc.recipient_user_id = u.id
       WHERE u.id = $1 AND u.account_status = 'active'
         AND COALESCE(rc.consent_status, 'opted_in') = 'opted_in'
         AND NOT EXISTS(
           SELECT 1 FROM blocked_users b
           WHERE (b.blocker_user_id = $1 AND b.blocked_user_id = $2)
              OR (b.blocker_user_id = $2 AND b.blocked_user_id = $1)
         )`,
      [rid, req.auth!.userId]
    );
    if (uRes.rows[0]) {
      await pool.query(
        `INSERT INTO broadcast_recipients (broadcast_list_id, recipient_user_id, phone_e164, display_name)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (broadcast_list_id, phone_e164) DO NOTHING`,
        [req.params.listId, uRes.rows[0].id, uRes.rows[0].phone_e164, uRes.rows[0].full_name]
      );
      added += 1;
    }
  }
  res.json({ added });
});

messagingRouter.delete('/broadcasts/lists/:listId/recipients/:recipientId', async (req: AuthenticatedRequest, res) => {
  await pool.query(
    `DELETE FROM broadcast_recipients br
     USING broadcast_lists bl
     WHERE br.id = $1 AND br.broadcast_list_id = bl.id AND bl.id = $2 AND bl.owner_user_id = $3`,
    [req.params.recipientId, req.params.listId, req.auth!.userId]
  );
  res.json({ removed: true });
});

messagingRouter.post('/broadcasts/lists/:listId/import', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    contacts: z.array(z.object({ displayName: z.string(), phoneE164: z.string() })).max(50000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid contact import list.' });
    return;
  }

  const ownerCheck = await pool.query(
    `SELECT 1 FROM broadcast_lists WHERE id = $1 AND owner_user_id = $2`,
    [req.params.listId, req.auth!.userId]
  );
  if (!ownerCheck.rows[0]) {
    res.status(404).json({ message: 'Broadcast list not found.' });
    return;
  }

  let registeredMatches = 0;
  for (const item of parsed.data.contacts) {
    const userMatch = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE phone_e164 = $1 AND account_status = 'active'`,
      [item.phoneE164]
    );
    const registeredUserId = userMatch.rows[0]?.id || null;
    if (registeredUserId) registeredMatches += 1;

    await pool.query(
      `INSERT INTO broadcast_recipients (broadcast_list_id, recipient_user_id, phone_e164, display_name)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (broadcast_list_id, phone_e164) DO NOTHING`,
      [req.params.listId, registeredUserId, item.phoneE164, item.displayName]
    );
  }

  res.json({ added: parsed.data.contacts.length, registeredMatches });
});

messagingRouter.post('/broadcasts/lists/:listId/send',broadcastGuard, dispatchBroadcast);

messagingRouter.get('/broadcasts/lists/:listId/reports', async (req: AuthenticatedRequest, res) => {
  const reports = await pool.query(
    `SELECT bc.id AS "campaignId", bc.broadcast_list_id AS "broadcastListId",
            bl.name AS "broadcastName", 'Encrypted broadcast' AS "messagePreview",
            bc.created_at AS "sentAt", bc.total_eligible AS "totalEligible",
            COUNT(*) FILTER (WHERE bdr.status = 'pending')::int AS "pendingCount",
            COUNT(*) FILTER (WHERE bdr.status = 'sent')::int AS "sentCount",
            COUNT(*) FILTER (WHERE bdr.status = 'delivered')::int AS "deliveredCount",
            COUNT(*) FILTER (WHERE bdr.status = 'read')::int AS "readCount",
            COUNT(*) FILTER (WHERE bdr.status = 'failed')::int AS "failedCount"
     FROM broadcast_campaigns bc
     JOIN broadcast_lists bl ON bl.id = bc.broadcast_list_id
     LEFT JOIN broadcast_delivery_records bdr ON bdr.campaign_id = bc.id
     WHERE bc.broadcast_list_id = $1 AND bc.owner_user_id = $2
     GROUP BY bc.id, bl.name
     ORDER BY bc.created_at DESC`,
    [req.params.listId, req.auth!.userId]
  );

  const enriched = reports.rows.map((r) => {
    const deliveredTotal = r.deliveredCount + r.readCount;
    const deliveryPercentage =
      r.totalEligible > 0 ? Math.round((deliveredTotal / r.totalEligible) * 100) : 0;
    return { ...r, deliveryPercentage };
  });

  res.json({ reports: enriched });
});

// WebRTC ICE Credentials & Call History (Honors Protect IP Address in Calls via TURN relay)
messagingRouter.get('/calls/ice-credentials', async (req: AuthenticatedRequest, res) => {
  const priv = await pool.query<{ calls_protect_ip: boolean }>(
    `SELECT calls_protect_ip FROM user_privacy_settings WHERE user_id = $1`,
    [req.auth!.userId]
  );
  const protectIp = Boolean(priv.rows[0]?.calls_protect_ip);

  res.set('Cache-Control', 'no-store');
  try {
    res.json(await callIceConfiguration(req.auth!.userId, protectIp));
  } catch {
    res.status(503).json({ code: 'TURN_UNAVAILABLE', message: 'Call relay is temporarily unavailable. Please retry.' });
  }
});

messagingRouter.get('/calls/history', async (req: AuthenticatedRequest, res) => {
  const rows = await pool.query(
    `SELECT ch.id,
            CASE WHEN ch.caller_user_id = $1 THEN ch.callee_user_id ELSE ch.caller_user_id END AS "peerUserId",
            p.full_name AS "peerName", ${visibleProfilePhoto} AS "peerAvatar",
            CASE WHEN EXISTS(SELECT 1 FROM user_contacts known WHERE known.owner_user_id=$1 AND known.contact_user_id=u.id)
              THEN u.phone_e164 END AS "phoneE164",
            ch.call_type AS "callType",
            CASE WHEN ch.caller_user_id = $1 THEN 'outgoing' ELSE 'incoming' END AS direction,
            ch.outcome, ch.duration_seconds AS "durationSeconds", ch.started_at AS "startedAt"
     FROM call_history ch
     JOIN user_profiles p ON p.user_id = CASE WHEN ch.caller_user_id = $1 THEN ch.callee_user_id ELSE ch.caller_user_id END
     JOIN users u ON u.id=p.user_id
     LEFT JOIN user_privacy_settings privacy ON privacy.user_id=p.user_id
     WHERE (ch.caller_user_id = $1 OR ch.callee_user_id = $1) AND NOT ($1=ANY(ch.hidden_for))
     ORDER BY ch.started_at DESC LIMIT 100`,
    [req.auth!.userId]
  );
  res.json({ calls: rows.rows });
});

messagingRouter.delete('/calls/history',async(req:AuthenticatedRequest,res)=>{
  await pool.query(`UPDATE call_history SET hidden_for=array_append(hidden_for,$1::uuid)
    WHERE (caller_user_id=$1 OR callee_user_id=$1) AND NOT($1=ANY(hidden_for))`,[req.auth!.userId]);
  res.json({cleared:true});
});

messagingRouter.get('/calls/incoming',async(req:AuthenticatedRequest,res)=>{
  const calls=await pool.query(`SELECT pc.offer,pc.caller_ice FROM pending_calls pc
    WHERE pc.callee_user_id=$1 AND pc.expires_at>NOW() AND NOT EXISTS(
      SELECT 1 FROM blocked_users b WHERE
       (b.blocker_user_id=$1 AND b.blocked_user_id=pc.caller_user_id) OR
       (b.blocker_user_id=pc.caller_user_id AND b.blocked_user_id=$1))
    ORDER BY pc.expires_at DESC LIMIT 1`,[req.auth!.userId]);
  res.json({calls:calls.rows});
});

// Safety: Block & Report
messagingRouter.post('/safety/block', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ targetUserId: z.string().uuid() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid targetUserId.' });
    return;
  }
  await pool.query(
    `INSERT INTO blocked_users (blocker_user_id, blocked_user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [req.auth!.userId, parsed.data.targetUserId]
  );
  res.json({ blocked: true });
});

messagingRouter.post('/safety/report', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ targetUserId: z.string().uuid(), reason: z.string().min(3).max(500) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Valid reason required.' });
    return;
  }
  await pool.query(
    `INSERT INTO user_reports (reporter_user_id, reported_user_id, reason) VALUES ($1, $2, $3)`,
    [req.auth!.userId, parsed.data.targetUserId, parsed.data.reason]
  );
  res.status(201).json({ reported: true });
});

// Push notification token registration
messagingRouter.put('/devices/push-token', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ deviceId: z.string().uuid(), fcmToken: z.string().min(10) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid FCM token payload.' });
    return;
  }
  if(parsed.data.deviceId!==req.auth!.deviceId){res.status(403).json({message:'This token belongs to another device.'});return;}
  await pool.query(
    `INSERT INTO notification_tokens (user_id, device_id, fcm_token)
     VALUES ($1, $2, $3)
     ON CONFLICT (device_id) DO UPDATE SET fcm_token = excluded.fcm_token, updated_at = NOW()`,
    [req.auth!.userId, parsed.data.deviceId, parsed.data.fcmToken]
  );
  res.json({ updated: true });
});

// Media stays encrypted in temporary storage. Only conversation members can retrieve it.
messagingRouter.post('/media/upload',uploadGuard,mediaUploadParser(true),async(req:AuthenticatedRequest,res)=>{
  const conversation=z.string().uuid().safeParse(req.body?.conversationId);
  if (!conversation.success || !req.file?.path || req.file.size<16 || !await isConversationMember(req.auth!.userId,conversation.data)) {
    res.status(403).json({message:'Select a conversation you belong to.'});
    return;
  }
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await assertMediaCapacity(client,req.auth!.userId,req.file.size);
    await stageMediaBytes(client,req.file.path,req.file.size,uploadedFileSignal(req));
    const saved=await client.query('INSERT INTO encrypted_media(owner_user_id,conversation_id,ciphertext) SELECT $1,$2,bytes FROM pg_temp.zequ_upload_payload RETURNING id',
      [req.auth!.userId,conversation.data]);
    await client.query('COMMIT');
    res.status(201).json({storageKey:saved.rows[0].id,remoteUrl:'/api/v1/media/'+saved.rows[0].id,sizeBytes:req.file.size});
  } catch {await client.query('ROLLBACK').catch(()=>{});if(!res.destroyed)res.status(503).json({message:'Temporary media storage is busy or full. Please retry later.'});}finally{client.release();await cleanupUploadedFile(req);}
});

messagingRouter.get('/media/:id',async(req:AuthenticatedRequest,res)=>{
  const id=z.string().uuid().safeParse(req.params.id);
  if (!id.success) {res.sendStatus(404); return;}
  const media=await pool.query('SELECT conversation_id,octet_length(ciphertext) AS size,view_once,message_id,owner_user_id FROM encrypted_media WHERE id=$1 AND expires_at>NOW()',[id.data]);
  const row=media.rows[0];
  if (!row || !await isConversationMember(req.auth!.userId,row.conversation_id)) {res.sendStatus(404); return;}
  if(!admitLargeMediaDownload(req,res,row.size))return;
  if(row.view_once&&row.owner_user_id!==req.auth!.userId){
    const token=req.header('x-voxa-view-token');
    if(!token||!/^[a-f0-9]{64}$/.test(token)){res.status(403).json({message:'Open this View Once message from its chat.'});return;}
    const access=await pool.query(`UPDATE media_open_receipts SET used=TRUE WHERE message_id=$1 AND recipient_user_id=$2
      AND token_hash=$3 AND NOT used AND expires_at>NOW() RETURNING message_id`,
      [row.message_id,req.auth!.userId,crypto.createHash('sha256').update(token).digest('hex')]);
    if(!access.rowCount){res.status(410).json({message:'View Once media is no longer available.'});return;}
  }
  const client=await pool.connect();try{await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');res.set('Cache-Control','private, no-store').type('application/octet-stream');await streamMediaBytes(req,res,client,'chat',id.data,row.size);await client.query('COMMIT');}catch{await client.query('ROLLBACK').catch(()=>{});if(res.headersSent)res.destroy();else if(!res.destroyed)res.status(503).json({message:'Media is temporarily unavailable. Retry shortly.'});}finally{client.release();}
});
