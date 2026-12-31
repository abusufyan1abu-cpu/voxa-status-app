import type { PoolClient } from 'pg';
import { isValidPhoneNumber } from 'libphonenumber-js';
import { consumeEmailProof } from '../services/emailOtpService.js';
import crypto from 'crypto';
import express from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import {
  AuthenticatedRequest,
  disconnectAccountSockets,
  issueAccessToken,
  issueRefreshToken,
  requireAuth,
  sha256,
} from '../middleware/auth.js';
import { hashSecretArgon2id, verifySecretArgon2id } from '../services/passwordService.js';

export const settingsRouter = express.Router();

// Helper: verify user re-authentication if password or two-step PIN is configured
export async function verifySensitiveReauth(
  userId: string,
  opts: { password?: string; twoStepPin?: string },
  db: PoolClient | typeof pool = pool
): Promise<{ ok: boolean; reason?: string }> {
  const rowRes = await db.query<{
    password_hash: string | null;
    two_step_enabled: boolean;
    two_step_pin_hash: string | null;
    two_step_attempts: number;
    two_step_locked_until: Date | null;
  }>(
    `SELECT password_hash, two_step_enabled, two_step_pin_hash, two_step_attempts, two_step_locked_until
     FROM users WHERE id = $1`,
    [userId]
  );
  const u = rowRes.rows[0];
  if (!u) return { ok: false, reason: 'Account not found.' };

  if (u.password_hash) {
    if (!opts.password) return { ok: false, reason: 'Current password required.' };
    const validPw = await verifySecretArgon2id(u.password_hash, opts.password);
    if (!validPw) return { ok: false, reason: 'Incorrect password.' };
  }

  if (u.two_step_enabled && u.two_step_pin_hash) {
    if (u.two_step_locked_until && new Date(u.two_step_locked_until) > new Date()) {
      return { ok: false, reason: 'Too many failed PIN attempts. Try again later.' };
    }
    if (!opts.twoStepPin) return { ok: false, reason: '6-digit two-step security PIN required.' };
    const validPin = await verifySecretArgon2id(u.two_step_pin_hash, opts.twoStepPin);
    if (!validPin) {
      const nextAttempts = (u.two_step_attempts || 0) + 1;
      const lockUntil = nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
      await db.query(
        `UPDATE users SET two_step_attempts = $1, two_step_locked_until = $2 WHERE id = $3`,
        [nextAttempts, lockUntil, userId]
      );
      return { ok: false, reason: 'Incorrect two-step verification PIN.' };
    }
    await db.query(
      `UPDATE users SET two_step_attempts = 0, two_step_locked_until = NULL WHERE id = $1`,
      [userId]
    );
  }

  return { ok: true };
}

// ============================================================================
// 1. Secondary Device QR Link Challenge Creation & Polling (Unauthenticated endpoints)
// ============================================================================
settingsRouter.post('/devices/link-challenge', async (req, res) => {
  const schema = z.object({
    deviceName: z.string().min(2).max(120),
    deviceType: z.enum(['android_linked', 'voxa_desktop', 'voxa_web']),
    ephemeralPubB64: z.string().min(32).max(300),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid linking challenge request.' });
    return;
  }

  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + 90 * 1000); // Strictly 90-second single-use QR challenge

  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO device_link_challenges (
      challenge_token_sha256, target_device_name, target_device_type,
      target_ephemeral_pub_b64, status, expires_at
    ) VALUES ($1, $2, $3, $4, 'pending', $5) RETURNING id`,
    [
      tokenHash,
      parsed.data.deviceName,
      parsed.data.deviceType,
      parsed.data.ephemeralPubB64,
      expiresAt,
    ]
  );

  // QR contains ONLY challenge ID, ephemeral public key & single-use challenge token (never private keys/passwords)
  res.status(201).json({
    challengeId: inserted.rows[0].id,
    challengeToken: rawToken,
    expiresAt: expiresAt.toISOString(),
    qrPayload: JSON.stringify({
      v: 1,
      cid: inserted.rows[0].id,
      tok: rawToken,
      pk: parsed.data.ephemeralPubB64,
      dt: parsed.data.deviceType,
    }),
  });
});

settingsRouter.post('/devices/link-poll', async (req, res) => {
  const schema = z.object({
    challengeId: z.string().uuid(),
    challengeToken: z.string().min(20).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid poll payload.' });
    return;
  }

  const tokenHash = sha256(parsed.data.challengeToken);
  const refreshToken = issueRefreshToken();
  const session = await pool.query<{ user_id: string; device_id: string }>(
    `WITH consumed AS (
       UPDATE device_link_challenges c SET status = 'consumed'
       FROM users u, devices d
       WHERE c.id = $1 AND c.challenge_token_sha256 = $2
         AND c.status = 'approved' AND c.expires_at > NOW()
         AND u.id = c.approved_by_user_id AND u.account_status = 'active'
         AND d.id = c.linked_device_id AND d.user_id = u.id AND d.revoked_at IS NULL
       RETURNING c.approved_by_user_id, c.linked_device_id
     )
     INSERT INTO auth_sessions (user_id, device_id, refresh_token_sha256, expires_at)
     SELECT approved_by_user_id, linked_device_id, $3, NOW() + INTERVAL '30 days' FROM consumed
     RETURNING user_id, device_id`,
    [parsed.data.challengeId, tokenHash, sha256(refreshToken)]
  );
  const linked = session.rows[0];
  if (linked) {
    res.json({
      status: 'approved',
      accessToken: issueAccessToken(linked.user_id, linked.device_id),
      refreshToken,
      userId: linked.user_id,
      deviceId: linked.device_id,
    });
    return;
  }

  const rowRes = await pool.query<{
    status: string;
  }>(
    `SELECT status
     FROM device_link_challenges
     WHERE id = $1 AND challenge_token_sha256 = $2 AND expires_at > NOW()`,
    [parsed.data.challengeId, tokenHash]
  );

  const row = rowRes.rows[0];
  if (!row) {
    res.status(410).json({ status: 'expired', message: 'QR challenge expired or invalid.' });
    return;
  }

  if (row.status === 'pending') {
    res.json({ status: 'pending' });
    return;
  }

  if (row.status === 'consumed') {
    res.status(409).json({ status: 'consumed', message: 'Single-use QR challenge already consumed.' });
    return;
  }

  if (row.status === 'approved') {
    // Approval can arrive between this poll's update and status lookup.
    res.json({ status: 'pending' });
    return;
  }

  res.status(400).json({ status: row.status });
});

// All routes below require authenticated user session
settingsRouter.use(requireAuth);

// ============================================================================
// 2. Account Settings (Username, Phone, Email, Argon2id Password, 2-Step PIN, Passkeys, Delete)
// ============================================================================
settingsRouter.get('/account/username-check/:username', async (req: AuthenticatedRequest, res) => {
  const uname = String(req.params.username || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,40}$/.test(uname)) {
    res.status(400).json({ available: false, message: '3-40 lowercase letters, numbers, or _ only.' });
    return;
  }
  const existing = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE username = $1 AND id <> $2`,
    [uname, req.auth!.userId]
  );
  res.json({ available: !existing.rows[0], username: uname });
});

settingsRouter.patch('/account/username', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ username: z.string().regex(/^[a-z0-9_]{3,40}$/) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid username format.' });
    return;
  }
  const uname = parsed.data.username.toLowerCase();
  const clash = await pool.query(`SELECT 1 FROM users WHERE username = $1 AND id <> $2`, [
    uname,
    req.auth!.userId,
  ]);
  if (clash.rows[0]) {
    res.status(409).json({ message: 'Username is already taken.' });
    return;
  }
  await pool.query(`UPDATE users SET username = $1, updated_at = NOW() WHERE id = $2`, [
    uname,
    req.auth!.userId,
  ]);
  res.json({ updated: true, username: uname });
});

settingsRouter.post('/account/phone-change', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    newPhoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/).refine(n => isValidPhoneNumber(n)),
    currentPassword: z.string().optional(),
    twoStepPin: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Enter a valid international contact number.' });
    return;
  }

  const reauth = await verifySensitiveReauth(req.auth!.userId, {
    password: parsed.data.currentPassword,
    twoStepPin: parsed.data.twoStepPin,
  });
  if (!reauth.ok) {
    res.status(403).json({ message: reauth.reason });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE users SET phone_e164 = $1, phone_sha256 = $2, updated_at = NOW() WHERE id = $3`,
      [parsed.data.newPhoneE164, sha256(parsed.data.newPhoneE164), req.auth!.userId]
    );
    await client.query(
      `DELETE FROM verified_phone_numbers WHERE user_id=$1`, [req.auth!.userId]
    );
    await client.query(
      `DELETE FROM user_contacts WHERE contact_user_id=$1 AND phone_sha256<>$2`,
      [req.auth!.userId, sha256(parsed.data.newPhoneE164)]
    );
    await client.query('COMMIT');
    res.json({ updated: true, phoneE164: parsed.data.newPhoneE164, phoneVerified: false });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(409).json({ message: 'Contact number unavailable.' });
  } finally {
    client.release();
  }
});

settingsRouter.post('/account/email-change', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    verificationSessionId: z.string().uuid(),
    newEmail: z.string().trim().email().max(255),
    password: z.string().max(128).optional(),
    twoStepPin: z.string().max(6).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Valid email payload required.' });
    return;
  }
  const emailLower = parsed.data.newEmail.toLowerCase();
  const reauth = await verifySensitiveReauth(req.auth!.userId, parsed.data);
  if (!reauth.ok) {
    res.status(403).json({message: reauth.reason});
    return;
  }
  try {
    const changed = await pool.query(
      `WITH proof AS (${consumeEmailProof})
       UPDATE users SET email=$2, email_verified=TRUE, updated_at=NOW()
       WHERE id=$3 AND EXISTS(SELECT 1 FROM proof) RETURNING id`,
      [parsed.data.verificationSessionId, emailLower, req.auth!.userId]
    );
    if (!changed.rowCount) {
      res.status(403).json({message: 'Confirm the new email address first.'});
      return;
    }
    res.json({updated:true, email:emailLower});
  } catch {
    res.status(409).json({message: 'Email address unavailable.'});
  }
});

settingsRouter.put('/account/password', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().optional(),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Password must be at least 8 characters.' });
    return;
  }

  const reauth = await verifySensitiveReauth(req.auth!.userId, {
    password: parsed.data.currentPassword,
  });
  if (!reauth.ok) {
    res.status(403).json({ message: reauth.reason });
    return;
  }

  const argonHash = await hashSecretArgon2id(parsed.data.newPassword);
  await pool.query(`UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, [
    argonHash,
    req.auth!.userId,
  ]);
  res.json({ passwordConfigured: true, algorithm: 'argon2id' });
});

settingsRouter.put('/account/two-step-pin', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    enabled: z.boolean(),
    pin: z.string().regex(/^\d{6}$/).optional(),
    currentPin: z.string().optional(),
    currentPassword: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'A 6-digit numeric security PIN is required.' });
    return;
  }

  const reauth = await verifySensitiveReauth(req.auth!.userId, {
    password: parsed.data.currentPassword,
    twoStepPin: parsed.data.currentPin,
  });
  if (!reauth.ok) {
    res.status(403).json({ message: reauth.reason });
    return;
  }

  if (parsed.data.enabled) {
    if (!parsed.data.pin) {
      res.status(400).json({ message: '6-digit PIN required to enable two-step verification.' });
      return;
    }
    const pinHash = await hashSecretArgon2id(parsed.data.pin);
    await pool.query(
      `UPDATE users SET two_step_enabled = TRUE, two_step_pin_hash = $1, two_step_attempts = 0, updated_at = NOW()
       WHERE id = $2`,
      [pinHash, req.auth!.userId]
    );
  } else {
    await pool.query(
      `UPDATE users SET two_step_enabled = FALSE, two_step_pin_hash = NULL, two_step_attempts = 0, updated_at = NOW()
       WHERE id = $1`,
      [req.auth!.userId]
    );
  }

  res.json({ twoStepEnabled: parsed.data.enabled });
});

settingsRouter.get('/account/passkeys', async (req: AuthenticatedRequest, res) => {
  const rows = await pool.query(
    `SELECT id, credential_id AS "credentialId", device_label AS "deviceLabel",
            created_at AS "createdAt"
     FROM user_passkeys WHERE user_id = $1 AND revoked_at IS NULL
     ORDER BY created_at DESC`,
    [req.auth!.userId]
  );
  res.json({ passkeys: rows.rows });
});

settingsRouter.post('/account/passkeys', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    credentialId: z.string().min(12).max(512),
    publicKeySpkiB64: z.string().min(32).max(1024),
    deviceLabel: z.string().min(2).max(120),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Valid Credential Manager passkey payload required.' });
    return;
  }

  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO user_passkeys (user_id, credential_id, public_key_spki_b64, device_label)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [req.auth!.userId, parsed.data.credentialId, parsed.data.publicKeySpkiB64, parsed.data.deviceLabel]
  );
  await pool.query(
    `INSERT INTO device_authorization_history (user_id, device_id, device_name, device_type, event_type)
     VALUES ($1, $2, $3, 'android_primary', 'passkey_added')`,
    [req.auth!.userId, req.auth!.deviceId, parsed.data.deviceLabel]
  );
  res.status(201).json({ id: inserted.rows[0].id });
});

settingsRouter.delete('/account/passkeys/:passkeyId', async (req: AuthenticatedRequest, res) => {
  await pool.query(
    `UPDATE user_passkeys SET revoked_at = NOW() WHERE id = $1 AND user_id = $2`,
    [req.params.passkeyId, req.auth!.userId]
  );
  res.json({ revoked: true });
});

settingsRouter.delete('/account', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().optional(),
    twoStepPin: z.string().optional(),
    confirmDelete: z.literal(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Explicit confirmation required to delete account.' });
    return;
  }

  const reauth = await verifySensitiveReauth(req.auth!.userId, {
    password: parsed.data.currentPassword,
    twoStepPin: parsed.data.twoStepPin,
  });
  if (!reauth.ok) {
    res.status(403).json({ message: reauth.reason });
    return;
  }

  await pool.query(`DELETE FROM users WHERE id = $1`, [req.auth!.userId]);
  disconnectAccountSockets(req, req.auth!.userId, () => true);
  res.json({ deleted: true });
});

// ============================================================================
// 3. Primary Device QR Approval, Linked Device Revocation & Auth History
// ============================================================================
settingsRouter.post('/devices/link-approve', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    challengeId: z.string().uuid(),
    challengeToken: z.string().min(20).max(128),
    biometricVerifiedAtClient: z.literal(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Valid QR challenge and biometric verification required.' });
    return;
  }

  const tokenHash = sha256(parsed.data.challengeToken);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cRes = await client.query<{
      id: string;
      target_device_name: string;
      target_device_type: string;
      status: string;
      expires_at: Date;
    }>(
      `SELECT id, target_device_name, target_device_type, status, expires_at
       FROM device_link_challenges
       WHERE id = $1 AND challenge_token_sha256 = $2
       FOR UPDATE`,
      [parsed.data.challengeId, tokenHash]
    );

    const ch = cRes.rows[0];
    if (!ch || ch.status !== 'pending' || new Date(ch.expires_at) < new Date()) {
      await client.query('ROLLBACK');
      res.status(410).json({ message: 'QR linking code expired or already used.' });
      return;
    }

    const devRes = await client.query<{ id: string }>(
      `INSERT INTO devices (user_id, platform, device_name, device_type, is_primary)
       VALUES ($1, $2, $3, $4, FALSE) RETURNING id`,
      [req.auth!.userId, ch.target_device_type, ch.target_device_name, ch.target_device_type]
    );
    const linkedDeviceId = devRes.rows[0].id;

    await client.query(
      `UPDATE device_link_challenges
       SET status = 'approved', approved_by_user_id = $1, linked_device_id = $2
       WHERE id = $3`,
      [req.auth!.userId, linkedDeviceId, ch.id]
    );
    await client.query(
      `INSERT INTO device_authorization_history (user_id, device_id, device_name, device_type, event_type)
       VALUES ($1, $2, $3, $4, 'qr_linked')`,
      [req.auth!.userId, linkedDeviceId, ch.target_device_name, ch.target_device_type]
    );
    await client.query('COMMIT');

    res.json({
      approved: true,
      linkedDeviceId,
      deviceName: ch.target_device_name,
      deviceType: ch.target_device_type,
    });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ message: 'Could not approve this device. Please retry.' });
  } finally {
    client.release();
  }
});

settingsRouter.delete('/devices/linked-all', async (req: AuthenticatedRequest, res) => {
  await pool.query(
    `UPDATE auth_sessions SET revoked_at = NOW()
     WHERE user_id = $1 AND device_id <> $2 AND revoked_at IS NULL`,
    [req.auth!.userId, req.auth!.deviceId]
  );
  disconnectAccountSockets(req, req.auth!.userId, deviceId => deviceId !== req.auth!.deviceId);
  await pool.query(
    `UPDATE devices SET revoked_at = NOW()
     WHERE user_id = $1 AND id <> $2 AND is_primary = FALSE`,
    [req.auth!.userId, req.auth!.deviceId]
  );
  await pool.query(
    `INSERT INTO device_authorization_history (user_id, device_id, device_name, device_type, event_type)
     VALUES ($1, $2, 'All Linked Devices', 'android_linked', 'all_unlinked')`,
    [req.auth!.userId, req.auth!.deviceId]
  );
  res.json({ revokedAllLinked: true });
});

settingsRouter.get('/devices/authorization-history', async (req: AuthenticatedRequest, res) => {
  const rows = await pool.query(
    `SELECT id, device_name AS "deviceName", device_type AS "deviceType",
            event_type AS "eventType", created_at AS "createdAt"
     FROM device_authorization_history
     WHERE user_id = $1 ORDER BY created_at DESC LIMIT 40`,
    [req.auth!.userId]
  );
  res.json({ history: rows.rows });
});

// ============================================================================
// 4. Privacy Settings, Contact Exceptions & Default Disappearing Timer
// ============================================================================
settingsRouter.get('/privacy', async (req: AuthenticatedRequest, res) => {
  await pool.query(
    `INSERT INTO user_privacy_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING`,
    [req.auth!.userId]
  );
  const row = await pool.query(
    `SELECT last_seen_scope AS "lastSeenScope",
            online_scope AS "onlineScope",
            profile_photo_scope AS "profilePhotoScope",
            about_scope AS "aboutScope",
            status_scope AS "statusScope",
            groups_scope AS "groupsScope",
            calls_silence_unknown AS "callsSilenceUnknown",
            calls_contacts_only AS "callsContactsOnly",
            calls_protect_ip AS "callsProtectIp",
            read_receipts_enabled AS "readReceiptsEnabled",
            default_message_timer_seconds AS "defaultMessageTimerSeconds",
            app_lock_enabled AS "appLockEnabled",
            app_lock_timeout_seconds AS "appLockTimeoutSeconds",
            app_lock_hide_previews AS "appLockHidePreviews",
            security_key_alerts AS "securityKeyAlerts",
            block_unknown_messages AS "blockUnknownMessages",
            keep_chats_archived AS "keepChatsArchived",
            chat_theme AS "chatTheme",
            default_wallpaper AS "defaultWallpaper",
            font_size AS "fontSize"
     FROM user_privacy_settings WHERE user_id = $1`,
    [req.auth!.userId]
  );
  const exceptions = await pool.query(
    `SELECT rule_type AS "ruleType", target_user_id AS "targetUserId", mode
     FROM privacy_contact_exceptions WHERE user_id = $1`,
    [req.auth!.userId]
  );
  res.json({ settings: row.rows[0], exceptions: exceptions.rows });
});

settingsRouter.put('/privacy', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    lastSeenScope: z.enum(['everyone', 'contacts', 'except', 'nobody']).optional(),
    lastSeenExcludedIds: z.array(z.string().uuid()).max(5000).optional(),
    onlineScope: z.enum(['everyone', 'same_as_last_seen']).optional(),
    profilePhotoScope: z.enum(['everyone', 'contacts', 'except', 'nobody']).optional(),
    profilePhotoExcludedIds: z.array(z.string().uuid()).max(5000).optional(),
    aboutScope: z.enum(['everyone', 'contacts', 'except', 'nobody']).optional(),
    statusScope: z.enum(['contacts', 'except', 'only_with']).optional(),
    groupsScope: z.enum(['everyone', 'contacts', 'except', 'nobody']).optional(),
    callsSilenceUnknown: z.boolean().optional(),
    callsContactsOnly: z.boolean().optional(),
    callsProtectIp: z.boolean().optional(),
    readReceiptsEnabled: z.boolean().optional(),
    defaultMessageTimerSeconds: z.union([
      z.literal(0),
      z.literal(86400),
      z.literal(604800),
      z.literal(2592000),
      z.literal(7776000),
    ]).optional(),
    appLockEnabled: z.boolean().optional(),
    appLockTimeoutSeconds: z.union([z.literal(0), z.literal(60), z.literal(300), z.literal(1800)]).optional(),
    appLockHidePreviews: z.boolean().optional(),
    securityKeyAlerts: z.boolean().optional(),
    blockUnknownMessages: z.boolean().optional(),
    keepChatsArchived: z.boolean().optional(),
    chatTheme: z.string().max(20).optional(),
    defaultWallpaper: z.string().max(40).optional(),
    fontSize: z.enum(['small', 'medium', 'large']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid privacy setting values.' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO user_privacy_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING`,
      [req.auth!.userId]
    );

    const d = parsed.data;
    await client.query(
      `UPDATE user_privacy_settings SET
        last_seen_scope = COALESCE($1, last_seen_scope),
        online_scope = COALESCE($2, online_scope),
        profile_photo_scope = COALESCE($3, profile_photo_scope),
        about_scope = COALESCE($4, about_scope),
        status_scope = COALESCE($5, status_scope),
        groups_scope = COALESCE($6, groups_scope),
        calls_silence_unknown = COALESCE($7, calls_silence_unknown),
        calls_contacts_only = COALESCE($8, calls_contacts_only),
        calls_protect_ip = COALESCE($9, calls_protect_ip),
        read_receipts_enabled = COALESCE($10, read_receipts_enabled),
        default_message_timer_seconds = COALESCE($11, default_message_timer_seconds),
        app_lock_enabled = COALESCE($12, app_lock_enabled),
        app_lock_timeout_seconds = COALESCE($13, app_lock_timeout_seconds),
        app_lock_hide_previews = COALESCE($14, app_lock_hide_previews),
        security_key_alerts = COALESCE($15, security_key_alerts),
        block_unknown_messages = COALESCE($16, block_unknown_messages),
        keep_chats_archived = COALESCE($17, keep_chats_archived),
        chat_theme = COALESCE($18, chat_theme),
        default_wallpaper = COALESCE($19, default_wallpaper),
        font_size = COALESCE($20, font_size),
        updated_at = NOW()
       WHERE user_id = $21`,
      [
        d.lastSeenScope ?? null,
        d.onlineScope ?? null,
        d.profilePhotoScope ?? null,
        d.aboutScope ?? null,
        d.statusScope ?? null,
        d.groupsScope ?? null,
        d.callsSilenceUnknown ?? null,
        d.callsContactsOnly ?? null,
        d.callsProtectIp ?? null,
        d.readReceiptsEnabled ?? null,
        d.defaultMessageTimerSeconds ?? null,
        d.appLockEnabled ?? null,
        d.appLockTimeoutSeconds ?? null,
        d.appLockHidePreviews ?? null,
        d.securityKeyAlerts ?? null,
        d.blockUnknownMessages ?? null,
        d.keepChatsArchived ?? null,
        d.chatTheme ?? null,
        d.defaultWallpaper ?? null,
        d.fontSize ?? null,
        req.auth!.userId,
      ]
    );

    for (const [rule, ids] of [
      ['last_seen', d.lastSeenExcludedIds],
      ['profile_photo', d.profilePhotoExcludedIds],
    ] as const) {
      if (!ids) continue;
      await client.query('DELETE FROM privacy_contact_exceptions WHERE user_id=$1 AND rule_type=$2', [req.auth!.userId, rule]);
      await client.query(`INSERT INTO privacy_contact_exceptions (user_id,rule_type,target_user_id,mode)
        SELECT DISTINCT $1::uuid,$2::varchar,uc.contact_user_id,'exclude' FROM user_contacts uc
        WHERE uc.owner_user_id=$1 AND uc.contact_user_id=ANY($3::uuid[])`, [req.auth!.userId, rule, ids]);
    }
    await client.query('COMMIT');
    res.json({ updated: true });
  } catch {
    await client.query('ROLLBACK');
    res.status(503).json({ message: 'Could not save privacy settings. Try again.' });
  } finally {
    client.release();
  }
});

settingsRouter.put('/privacy/exceptions/:ruleType', async (req: AuthenticatedRequest, res) => {
  const ruleSchema = z.enum(['last_seen', 'profile_photo', 'about', 'status', 'groups']);
  const ruleParsed = ruleSchema.safeParse(req.params.ruleType);
  const bodySchema = z.object({
    mode: z.enum(['exclude', 'include']),
    targetUserIds: z.array(z.string().uuid()).max(5000),
  });
  const bodyParsed = bodySchema.safeParse(req.body);
  if (!ruleParsed.success || !bodyParsed.success) {
    res.status(400).json({ message: 'Invalid privacy exception list.' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM privacy_contact_exceptions WHERE user_id = $1 AND rule_type = $2`,
      [req.auth!.userId, ruleParsed.data]
    );
    for (const tid of Array.from(new Set(bodyParsed.data.targetUserIds))) {
      await client.query(
        `INSERT INTO privacy_contact_exceptions (user_id, rule_type, target_user_id, mode)
         VALUES ($1, $2, $3, $4)`,
        [req.auth!.userId, ruleParsed.data, tid, bodyParsed.data.mode]
      );
    }
    await client.query('COMMIT');
    res.json({ updated: true, count: bodyParsed.data.targetUserIds.length });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ message: 'Could not update privacy exceptions. Please retry.' });
  } finally {
    client.release();
  }
});

// Explicit confirmation endpoint to apply default disappearing timer to existing direct chats
// Does NOT delete existing messages; sets future message TTL only.
settingsRouter.post('/privacy/default-timer/apply-existing', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    timerSeconds: z.union([z.literal(0), z.literal(86400), z.literal(604800), z.literal(2592000), z.literal(7776000)]),
    confirmed: z.literal(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Explicit confirmation and valid timer required.' });
    return;
  }

  const updated = await pool.query(
    `UPDATE conversations
     SET disappearing_ttl_seconds = $1, updated_at = NOW()
     WHERE type = 'direct' AND $2::text = ANY(string_to_array(direct_pair_key, ':'))
     RETURNING id`,
    [parsed.data.timerSeconds, req.auth!.userId]
  );

  res.json({ updatedChats: updated.rowCount || 0, timerSeconds: parsed.data.timerSeconds });
});

// ============================================================================
// 5. Blocked Contacts, Group Invites, Notification Settings, Chat Settings & Backups
// ============================================================================
settingsRouter.get('/safety/blocked', async (req: AuthenticatedRequest, res) => {
  const rows = await pool.query(
    `SELECT b.blocked_user_id AS "userId", p.full_name AS "fullName", u.username,
            u.phone_e164 AS "phoneE164", b.created_at AS "blockedAt"
     FROM blocked_users b
     JOIN users u ON u.id = b.blocked_user_id
     JOIN user_profiles p ON p.user_id = u.id
     WHERE b.blocker_user_id = $1
     ORDER BY b.created_at DESC`,
    [req.auth!.userId]
  );
  res.json({ blocked: rows.rows });
});

settingsRouter.delete('/safety/block/:targetUserId', async (req: AuthenticatedRequest, res) => {
  await pool.query(
    `DELETE FROM blocked_users WHERE blocker_user_id = $1 AND blocked_user_id = $2`,
    [req.auth!.userId, req.params.targetUserId]
  );
  res.json({ unblocked: true });
});

settingsRouter.get('/notifications/settings', async (req: AuthenticatedRequest, res) => {
  const rows = await pool.query(
    `SELECT category, enabled, sound_name AS "soundName", vibration,
            show_preview AS "showPreview", priority, missed_call_alerts AS "missedCallAlerts"
     FROM user_notification_settings WHERE user_id = $1`,
    [req.auth!.userId]
  );
  res.json({ settings: rows.rows });
});

settingsRouter.put('/notifications/settings/:category', async (req: AuthenticatedRequest, res) => {
  const catParsed = z.enum(['personal', 'group', 'broadcast', 'calls', 'status']).safeParse(req.params.category);
  const bodyParsed = z
    .object({
      enabled: z.boolean().optional(),
      soundName: z.string().max(64).optional(),
      vibration: z.boolean().optional(),
      showPreview: z.boolean().optional(),
      priority: z.enum(['high', 'default', 'low']).optional(),
      missedCallAlerts: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!catParsed.success || !bodyParsed.success) {
    res.status(400).json({ message: 'Invalid notification preferences.' });
    return;
  }

  const d = bodyParsed.data;
  await pool.query(
    `INSERT INTO user_notification_settings (user_id, category, enabled, sound_name, vibration, show_preview, priority, missed_call_alerts)
     VALUES ($1, $2, COALESCE($3, TRUE), COALESCE($4, 'voxa_chime'), COALESCE($5, TRUE), COALESCE($6, TRUE), COALESCE($7, 'high'), COALESCE($8, TRUE))
     ON CONFLICT (user_id, category) DO UPDATE SET
       enabled = COALESCE($3, user_notification_settings.enabled),
       sound_name = COALESCE($4, user_notification_settings.sound_name),
       vibration = COALESCE($5, user_notification_settings.vibration),
       show_preview = COALESCE($6, user_notification_settings.show_preview),
       priority = COALESCE($7, user_notification_settings.priority),
       missed_call_alerts = COALESCE($8, user_notification_settings.missed_call_alerts),
       updated_at = NOW()`,
    [
      req.auth!.userId,
      catParsed.data,
      d.enabled ?? null,
      d.soundName ?? null,
      d.vibration ?? null,
      d.showPreview ?? null,
      d.priority ?? null,
      d.missedCallAlerts ?? null,
    ]
  );
  res.json({ updated: true });
});

settingsRouter.put('/conversations/:conversationId/settings', async (req: AuthenticatedRequest, res) => {
  const convCheck = z.string().uuid().safeParse(req.params.conversationId);
  const bodyCheck = z
    .object({
      isArchived: z.boolean().optional(),
      isLocked: z.boolean().optional(),
      mutedUntil: z.string().datetime().nullable().optional(),
      customSound: z.string().max(64).nullable().optional(),
      vibrationEnabled: z.boolean().optional(),
      previewEnabled: z.boolean().optional(),
      customWallpaper: z.string().max(40).nullable().optional(),
    })
    .safeParse(req.body);
  if (!convCheck.success || !bodyCheck.success) {
    res.status(400).json({ message: 'Invalid conversation settings.' });
    return;
  }

  const d = bodyCheck.data;
  await pool.query(
    `INSERT INTO conversation_user_settings (
      user_id, conversation_id, is_archived, is_locked, muted_until, custom_sound, vibration_enabled, preview_enabled, custom_wallpaper
    ) VALUES ($1, $2, COALESCE($3, FALSE), COALESCE($4, FALSE), $5, $6, COALESCE($7, TRUE), COALESCE($8, TRUE), $9)
    ON CONFLICT (user_id, conversation_id) DO UPDATE SET
      is_archived = COALESCE($3, conversation_user_settings.is_archived),
      is_locked = COALESCE($4, conversation_user_settings.is_locked),
      muted_until = CASE WHEN $5::timestamptz IS NOT NULL OR $10::boolean THEN $5::timestamptz ELSE conversation_user_settings.muted_until END,
      custom_sound = COALESCE($6, conversation_user_settings.custom_sound),
      vibration_enabled = COALESCE($7, conversation_user_settings.vibration_enabled),
      preview_enabled = COALESCE($8, conversation_user_settings.preview_enabled),
      custom_wallpaper = COALESCE($9, conversation_user_settings.custom_wallpaper),
      updated_at = NOW()`,
    [
      req.auth!.userId,
      convCheck.data,
      d.isArchived ?? null,
      d.isLocked ?? null,
      d.mutedUntil ?? null,
      d.customSound ?? null,
      d.vibrationEnabled ?? null,
      d.previewEnabled ?? null,
      d.customWallpaper ?? null,
      d.mutedUntil === null,
    ]
  );
  res.json({ updated: true });
});

settingsRouter.get('/backups/metadata', async (req: AuthenticatedRequest, res) => {
  const row = await pool.query(
    `SELECT storage_location AS "storageLocation", backup_size_bytes AS "backupSizeBytes",
            include_videos AS "includeVideos", schedule,
            encrypted_manifest_sha256 AS "encryptedManifestSha256",
            last_backup_at AS "lastBackupAt"
     FROM encrypted_backup_metadata WHERE user_id = $1`,
    [req.auth!.userId]
  );
  res.json({
    metadata: row.rows[0] || {
      storageLocation: 'Device Local Storage',
      backupSizeBytes: 0,
      includeVideos: false,
      schedule: 'off',
      encryptedManifestSha256: '',
      lastBackupAt: null,
    },
  });
});

settingsRouter.put('/backups/metadata', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    storageLocation: z.string().min(2).max(120).optional(),
    backupSizeBytes: z.number().int().nonnegative().optional(),
    includeVideos: z.boolean().optional(),
    schedule: z.enum(['off', 'daily', 'weekly', 'monthly']).optional(),
    encryptedManifestSha256: z.string().length(64).optional(),
    recordedNow: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid backup metadata.' });
    return;
  }

  const d = parsed.data;
  await pool.query(
    `INSERT INTO encrypted_backup_metadata (
      user_id, storage_location, backup_size_bytes, include_videos, schedule, encrypted_manifest_sha256, last_backup_at
    ) VALUES (
      $1, COALESCE($2, 'Device Local Storage'), COALESCE($3, 0), COALESCE($4, FALSE), COALESCE($5, 'off'), COALESCE($6, ''), CASE WHEN $7 THEN NOW() ELSE NULL END
    )
    ON CONFLICT (user_id) DO UPDATE SET
      storage_location = COALESCE($2, encrypted_backup_metadata.storage_location),
      backup_size_bytes = COALESCE($3, encrypted_backup_metadata.backup_size_bytes),
      include_videos = COALESCE($4, encrypted_backup_metadata.include_videos),
      schedule = COALESCE($5, encrypted_backup_metadata.schedule),
      encrypted_manifest_sha256 = COALESCE($6, encrypted_backup_metadata.encrypted_manifest_sha256),
      last_backup_at = CASE WHEN $7 THEN NOW() ELSE encrypted_backup_metadata.last_backup_at END,
      updated_at = NOW()`,
    [
      req.auth!.userId,
      d.storageLocation ?? null,
      d.backupSizeBytes ?? null,
      d.includeVideos ?? null,
      d.schedule ?? null,
      d.encryptedManifestSha256 ?? null,
      Boolean(d.recordedNow),
    ]
  );
  res.json({ updated: true });
});
