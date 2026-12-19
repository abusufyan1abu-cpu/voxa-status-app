import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import rateLimit from 'express-rate-limit';
import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config/env.js';
import { pool } from '../db/pool.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { profilePhoto, visibleProfilePhoto } from '../services/profilePhoto.js';
import { statusVisible } from './statusRoutes.js';

export const messagingRouter = express.Router();
messagingRouter.use(requireAuth);

fs.mkdirSync(config.mediaStorageDir, { recursive: true });

const upload = multer({
  limits: { fileSize: 50 * 1024 * 1024 },
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, config.mediaStorageDir),
    filename: (_req, file, cb) => {
      const safeExt = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '');
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  }),
});

export async function isConversationMember(userId: string, conversationId: string): Promise<boolean> {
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
            u.username, p.full_name AS "fullName", p.bio, p.avatar_url AS "avatarUrl",
            p.online_status AS "onlineStatus", p.last_seen_at AS "lastSeenAt",
            p.privacy_last_seen AS "privacyLastSeen", p.privacy_avatar AS "privacyAvatar",
            p.privacy_status AS "privacyStatus"
     FROM users u
     JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = $1`,
    [req.auth!.userId]
  );
  res.json(result.rows[0]);
});

messagingRouter.patch('/profile/me', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120).optional(),
    username: z.string().regex(/^[a-z0-9_]{3,40}$/).optional(),
    bio: z.string().max(500).optional(),
    avatarUrl: profilePhoto.nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.issues[0].message });
    return;
  }

  if (parsed.data.username) {
    await pool.query(`UPDATE users SET username = $1, updated_at = NOW() WHERE id = $2`, [
      parsed.data.username,
      req.auth!.userId,
    ]);
  }
  await pool.query(
    `UPDATE user_profiles
     SET full_name = COALESCE($1, full_name),
         bio = COALESCE($2, bio),
         avatar_url = CASE WHEN $4 THEN $5 ELSE avatar_url END,
         updated_at = NOW()
     WHERE user_id = $3`,
    [parsed.data.fullName ?? null, parsed.data.bio ?? null, req.auth!.userId,
      parsed.data.avatarUrl !== undefined, parsed.data.avatarUrl ?? null]
  );
  res.json({ updated: true });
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
    `SELECT c.id, c.type, peer.id AS "peerUserId", 0 AS "unreadCount",
            COALESCE(g.name, p.full_name, 'Conversation') AS title,
            c.group_id AS "groupId",
            c.disappearing_ttl_seconds AS "disappearingTtlSeconds",
            g.only_admins_can_send AS "onlyAdminsCanSend",
            CASE WHEN latest.created_at IS NOT NULL THEN 'Encrypted message' END AS "lastMessagePreview",
            latest.created_at AS "lastMessageAt"
     FROM conversations c
     LEFT JOIN groups g ON g.id = c.group_id
     LEFT JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = $1
     LEFT JOIN users peer ON c.type = 'direct' AND peer.id::text = ANY(string_to_array(c.direct_pair_key, ':')) AND peer.id <> $1
     LEFT JOIN user_profiles p ON p.user_id = peer.id
     LEFT JOIN LATERAL (
       SELECT m.created_at FROM messages m
       WHERE m.conversation_id = c.id AND NOT m.deleted_for_everyone
         AND (m.expires_at IS NULL OR m.expires_at > NOW())
       ORDER BY m.created_at DESC LIMIT 1
     ) latest ON TRUE
     WHERE (c.type = 'group' AND gm.user_id = $1)
        OR (c.type = 'direct' AND $1::text = ANY(string_to_array(c.direct_pair_key, ':')))
     ORDER BY "lastMessageAt" DESC NULLS LAST`,
    [req.auth!.userId]
  );
  res.json({ conversations: rows.rows });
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
      `SELECT p.online_status, p.last_seen_at, privacy.online_scope,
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
    res.json({
      online: peer?.online_status === 'online' && (peer.last_seen_allowed || peer.online_scope === 'everyone'),
      lastSeenAt: peer?.last_seen_allowed ? peer.last_seen_at : null,
      profile: peer ? { avatarUrl: peer.avatarUrl, fullName: peer.fullName, phoneE164: peer.phoneE164 } : null,
      status: peer?.statusAt ? { type: peer.statusType, text: peer.statusText, createdAt: peer.statusAt } : null,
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
            m.message_type AS type, '' AS body, 'sent' AS status, m.ciphertext_envelope AS "ciphertextEnvelope",
            m.is_view_once AS "isViewOnce", m.view_once_opened_at AS "viewOnceOpenedAt",
            m.reply_to_message_id AS "replyToMessageId", m.expires_at AS "expiresAt",
            m.is_edited AS "isEdited", m.deleted_for_everyone AS "deletedForEveryone",
            m.created_at AS "createdAt"
     FROM messages m
     JOIN user_profiles p ON p.user_id = m.sender_id
     WHERE m.conversation_id = $1
       AND (m.expires_at IS NULL OR m.expires_at > NOW())
     ORDER BY m.created_at ASC
     LIMIT 200`,
    [convIdCheck.data]
  );
  res.json({ messages: rows.rows });
});

// View-Once (One-Time Photo / Video / Voice) atomic open
messagingRouter.post('/messages/:id/view-once-open', async (req: AuthenticatedRequest, res) => {
  const msgCheck = z.string().uuid().safeParse(req.params.id);
  if (!msgCheck.success) {
    res.status(400).json({ message: 'Invalid message ID.' });
    return;
  }
  const msgRow = await pool.query<{ conversation_id: string; is_view_once: boolean; view_once_opened_at: Date | null }>(
    `SELECT conversation_id, is_view_once, view_once_opened_at FROM messages WHERE id = $1`,
    [msgCheck.data]
  );
  const m = msgRow.rows[0];
  if (!m || !(await isConversationMember(req.auth!.userId, m.conversation_id))) {
    res.status(403).json({ message: 'Forbidden message.' });
    return;
  }
  if (!m.is_view_once) {
    res.status(400).json({ message: 'Not a view-once message.' });
    return;
  }
  if (m.view_once_opened_at) {
    res.status(410).json({ message: 'View-once media already opened and expired.' });
    return;
  }
  await pool.query(
    `UPDATE messages
     SET view_once_opened_at = NOW(), ciphertext_envelope = '{"opened":true}'::jsonb
     WHERE id = $1 AND view_once_opened_at IS NULL`,
    [msgCheck.data]
  );
  res.json({ opened: true });
});

// Delete for Everyone (Sender-only enforcement)
messagingRouter.delete('/messages/:id/for-everyone', async (req: AuthenticatedRequest, res) => {
  const msgCheck = z.string().uuid().safeParse(req.params.id);
  if (!msgCheck.success) {
    res.status(400).json({ message: 'Invalid message ID.' });
    return;
  }
  const updated = await pool.query<{ conversation_id: string }>(
    `UPDATE messages
     SET deleted_for_everyone = TRUE, ciphertext_envelope = '{"deletedForEveryone":true}'::jsonb
     WHERE id = $1 AND sender_id = $2
     RETURNING conversation_id`,
    [msgCheck.data, req.auth!.userId]
  );
  if (!updated.rows[0]) {
    res.status(403).json({ message: 'Only the sender can delete this message for everyone.' });
    return;
  }
  res.json({ deletedForEveryone: true, conversationId: updated.rows[0].conversation_id });
});

// Groups (1,000-member limit + backend admin RBAC + sender key epoch rotation)
messagingRouter.post('/groups', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(500).optional().default(''),
    onlyAdminsCanSend: z.boolean().optional().default(false),
    memberIds: z.array(z.string().uuid()).max(999).optional().default([]),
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
      `INSERT INTO groups (name, description, owner_user_id, max_members, only_admins_can_send)
       VALUES ($1, $2, $3, 1000, $4) RETURNING id`,
      [parsed.data.name, parsed.data.description, req.auth!.userId, parsed.data.onlyAdminsCanSend]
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
    `SELECT gm.user_id AS "userId", p.full_name AS "fullName", u.username, ${visibleProfilePhoto} AS "avatarUrl",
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
  await pool.query(
    `INSERT INTO group_administrators (group_id, user_id, role, assigned_by)
     VALUES ($1, $2, 'admin', $3) ON CONFLICT (group_id, user_id) DO NOTHING`,
    [req.params.groupId, req.params.userId, req.auth!.userId]
  );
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
  await pool.query(
    `DELETE FROM group_administrators WHERE group_id = $1 AND user_id = $2 AND role <> 'owner'`,
    [req.params.groupId, req.params.userId]
  );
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
    `SELECT 1 FROM group_administrators WHERE group_id = $1 AND user_id = $2`,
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
    await pool.query(
      `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [req.params.groupId, parsed.data.targetUserId]
    );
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

messagingRouter.post('/broadcasts/lists/:listId/send', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    type: z.enum(['text', 'image', 'video', 'audio', 'voice', 'document']).default('text'),
    envelopesByRecipient: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
    ciphertextPayload: z.record(z.string(), z.unknown()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || (!parsed.data.envelopesByRecipient && !parsed.data.ciphertextPayload)) {
    res.status(400).json({
      message: 'End-to-end encrypted ciphertext envelopes are required; plaintext broadcast bodies are rejected.',
    });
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

  const eligibleRes = await pool.query<{ recipient_user_id: string }>(
    `SELECT DISTINCT br.recipient_user_id
     FROM broadcast_recipients br
     JOIN users u ON u.id = br.recipient_user_id
     LEFT JOIN recipient_consent rc ON rc.sender_user_id = $2 AND rc.recipient_user_id = br.recipient_user_id
     WHERE br.broadcast_list_id = $1
       AND br.recipient_user_id IS NOT NULL
       AND u.account_status = 'active'
       AND COALESCE(rc.consent_status, 'opted_in') = 'opted_in'
       AND NOT EXISTS(
         SELECT 1 FROM blocked_users b
         WHERE (b.blocker_user_id = br.recipient_user_id AND b.blocked_user_id = $2)
            OR (b.blocker_user_id = $2 AND b.blocked_user_id = br.recipient_user_id)
       )`,
    [req.params.listId, req.auth!.userId]
  );

  const campaignRes = await pool.query<{ id: string }>(
    `INSERT INTO broadcast_campaigns (
      broadcast_list_id, owner_user_id, message_type, encrypted_payload, total_eligible
    ) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      req.params.listId,
      req.auth!.userId,
      parsed.data.type,
      JSON.stringify({ e2ee: true, version: 1 }),
      eligibleRes.rows.length,
    ]
  );
  const campaignId = campaignRes.rows[0].id;

  for (const row of eligibleRes.rows) {
    const envelope =
      parsed.data.envelopesByRecipient?.[row.recipient_user_id] || parsed.data.ciphertextPayload;

    await pool.query(
      `INSERT INTO broadcast_delivery_records (campaign_id, recipient_user_id, status)
       VALUES ($1, $2, 'pending')`,
      [campaignId, row.recipient_user_id]
    );

    const { broadcastQueue } = await import('../services/broadcastQueue.js');
    await broadcastQueue.add('dispatch-one', {
      campaignId,
      ownerUserId: req.auth!.userId,
      recipientUserId: row.recipient_user_id,
      messageType: parsed.data.type,
      ciphertextEnvelope: envelope,
    });
  }

  res.status(202).json({ campaignId, totalEligible: eligibleRes.rows.length });
});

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

  const iceServers: Array<Record<string, unknown>> = [];
  if (!protectIp) {
    iceServers.push({ urls: config.stunServerUrl || 'stun:stun.cloudflare.com:3478' });
  }
  if (config.turnServerUrl && config.turnSharedSecret) {
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    const username = `${expiry}:${req.auth!.userId}`;
    const credential = crypto
      .createHmac('sha1', config.turnSharedSecret)
      .update(username)
      .digest('base64');
    iceServers.push({ urls: config.turnServerUrl, username, credential });
  }
  res.json({ iceServers, iceTransportPolicy: protectIp ? 'relay' : 'all' });
});

messagingRouter.get('/calls/history', async (req: AuthenticatedRequest, res) => {
  const rows = await pool.query(
    `SELECT ch.id,
            CASE WHEN ch.caller_user_id = $1 THEN ch.callee_user_id ELSE ch.caller_user_id END AS "peerUserId",
            p.full_name AS "peerName", ${visibleProfilePhoto} AS "peerAvatar",
            ch.call_type AS "callType",
            CASE WHEN ch.caller_user_id = $1 THEN 'outgoing' ELSE 'incoming' END AS direction,
            ch.outcome, ch.duration_seconds AS "durationSeconds", ch.started_at AS "startedAt"
     FROM call_history ch
     JOIN user_profiles p ON p.user_id = CASE WHEN ch.caller_user_id = $1 THEN ch.callee_user_id ELSE ch.caller_user_id END
     LEFT JOIN user_privacy_settings privacy ON privacy.user_id=p.user_id
     WHERE ch.caller_user_id = $1 OR ch.callee_user_id = $1
     ORDER BY ch.started_at DESC LIMIT 100`,
    [req.auth!.userId]
  );
  res.json({ calls: rows.rows });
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
  await pool.query(
    `INSERT INTO notification_tokens (user_id, device_id, fcm_token)
     VALUES ($1, $2, $3)
     ON CONFLICT (device_id) DO UPDATE SET fcm_token = excluded.fcm_token, updated_at = NOW()`,
    [req.auth!.userId, parsed.data.deviceId, parsed.data.fcmToken]
  );
  res.json({ updated: true });
});

// Encrypted blob upload endpoint (file bytes are pre-encrypted client-side with AES-256-GCM)
messagingRouter.post('/media/upload', upload.single('file'), async (req: AuthenticatedRequest, res) => {
  if (!req.file) {
    res.status(400).json({ message: 'No encrypted blob attached.' });
    return;
  }
  const resolved = path.resolve(req.file.path);
  if (!resolved.startsWith(config.mediaStorageDir + path.sep)) {
    res.status(400).json({ message: 'Invalid storage path.' });
    return;
  }
  res.status(201).json({
    storageKey: req.file.filename,
    fileName: req.file.originalname,
    mimeType: 'application/octet-stream',
    sizeBytes: req.file.size,
  });
});
