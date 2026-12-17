import express from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import {
  AuthenticatedRequest,
  issueAccessToken,
  issueRefreshToken,
  requireAuth,
  sha256,
} from '../middleware/auth.js';
import { requestWhatsAppOtp, verifyWhatsAppOtp } from '../services/whatsappOtpService.js';
import { requestEmailOtp, verifyEmailOtp } from '../services/emailOtpService.js';

export const authRouter = express.Router();

const phoneSchema = z.object({
  phoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/, 'Phone number must be valid E.164 format.'),
});

authRouter.post('/whatsapp-otp/request', async (req, res) => {
  const parsed = phoneSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_PHONE', message: parsed.error.issues[0].message });
    return;
  }

  try {
    const result = await requestWhatsAppOtp(parsed.data.phoneE164);
    res.json(result);
  } catch (err) {
    const e = err as Error & { code?: string; status?: number };
    res.status(e.status || 500).json({ code: e.code || 'OTP_ERROR', message: e.message });
  }
});

authRouter.post('/whatsapp-otp/verify', async (req, res) => {
  const schema = z.object({
    verificationSessionId: z.string().uuid(),
    phoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/),
    otpCode: z.string().regex(/^\d{6}$/),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: 'Invalid OTP payload.' });
    return;
  }

  const verified = await verifyWhatsAppOtp(
    parsed.data.verificationSessionId,
    parsed.data.phoneE164,
    parsed.data.otpCode
  );
  if (!verified) {
    res.status(401).json({ code: 'INVALID_OTP', message: 'Invalid, expired, or already used OTP.' });
    return;
  }

  const existing = await pool.query<{
    id: string;
    phone_e164: string;
    email: string;
    email_verified: boolean;
    username: string;
    full_name: string;
    bio: string;
    avatar_url: string | null;
  }>(
    `SELECT u.id, u.phone_e164, u.email, u.email_verified, u.username,
            p.full_name, p.bio, p.avatar_url
     FROM users u
     JOIN user_profiles p ON p.user_id = u.id
     WHERE u.phone_e164 = $1 AND u.account_status = 'active'`,
    [parsed.data.phoneE164]
  );

  if (existing.rows[0]) {
    const u = existing.rows[0];
    const deviceRes = await pool.query<{ id: string }>(
      `INSERT INTO devices (user_id, platform) VALUES ($1, 'android') RETURNING id`,
      [u.id]
    );
    const deviceId = deviceRes.rows[0].id;
    const accessToken = issueAccessToken(u.id, deviceId);
    const refreshToken = issueRefreshToken();
    await pool.query(
      `INSERT INTO auth_sessions (user_id, device_id, refresh_token_sha256, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '30 days')`,
      [u.id, deviceId, sha256(refreshToken)]
    );

    res.json({
      existingAccount: true,
      accessToken,
      refreshToken,
      deviceId,
      user: {
        id: u.id,
        phoneE164: u.phone_e164,
        email: u.email,
        emailVerified: u.email_verified,
        fullName: u.full_name,
        username: u.username,
        avatarUrl: u.avatar_url,
        bio: u.bio,
        onlineStatus: 'online',
        privacyLastSeen: 'contacts',
        privacyAvatar: 'everyone',
        privacyStatus: 'contacts',
      },
    });
    return;
  }

  res.json({ existingAccount: false, phoneVerified: true });
});

authRouter.post('/email-otp/request', async (req, res) => {
  const schema = z.object({
    verificationSessionId: z.string().uuid(),
    email: z.string().email(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_EMAIL', message: 'Valid email address required.' });
    return;
  }

  try {
    await requestEmailOtp(parsed.data.verificationSessionId, parsed.data.email);
    res.json({ sent: true });
  } catch (err) {
    const e = err as Error & { code?: string; status?: number };
    res.status(e.status || 500).json({ code: e.code || 'SMTP_ERROR', message: e.message });
  }
});

authRouter.post('/email-otp/verify', async (req, res) => {
  const schema = z.object({
    verificationSessionId: z.string().uuid(),
    email: z.string().email(),
    otpCode: z.string().regex(/^\d{6}$/),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_INPUT', message: '6-digit email OTP required.' });
    return;
  }

  const ok = await verifyEmailOtp(
    parsed.data.verificationSessionId,
    parsed.data.email,
    parsed.data.otpCode
  );
  if (!ok) {
    res.status(401).json({ code: 'INVALID_EMAIL_OTP', message: 'Email code invalid or expired.' });
    return;
  }
  res.json({ emailVerified: true });
});

authRouter.post('/register', async (req, res) => {
  const schema = z.object({
    verificationSessionId: z.string().uuid(),
    phoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/),
    email: z.string().email(),
    fullName: z.string().min(2).max(120),
    username: z.string().regex(/^[a-z0-9_]{3,40}$/),
    bio: z.string().max(500).optional().default(''),
    devicePlatform: z.string().optional().default('android'),
    deviceName: z.string().max(120).optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_REGISTRATION', message: parsed.error.issues[0].message });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const otpCheck = await client.query(
      `SELECT 1 FROM otp_verifications
       WHERE verification_session_id = $1 AND phone_e164 = $2 AND is_used = TRUE AND verified_at IS NOT NULL`,
      [parsed.data.verificationSessionId, parsed.data.phoneE164]
    );
    const emailCheck = await client.query(
      `SELECT 1 FROM email_verifications
       WHERE verification_session_id = $1 AND email = $2 AND verified_at IS NOT NULL`,
      [parsed.data.verificationSessionId, parsed.data.email.toLowerCase()]
    );

    if (!otpCheck.rows[0] || !emailCheck.rows[0]) {
      await client.query('ROLLBACK');
      res.status(403).json({
        code: 'VERIFICATION_INCOMPLETE',
        message: 'Both WhatsApp phone verification and email verification must be completed.',
      });
      return;
    }

    const phoneHash = sha256(parsed.data.phoneE164);
    const userInsert = await client.query<{ id: string }>(
      `INSERT INTO users (phone_e164, phone_sha256, email, email_verified, username)
       VALUES ($1, $2, $3, TRUE, $4)
       RETURNING id`,
      [parsed.data.phoneE164, phoneHash, parsed.data.email.toLowerCase(), parsed.data.username]
    );
    const userId = userInsert.rows[0].id;

    await client.query(
      `INSERT INTO user_profiles (user_id, full_name, bio) VALUES ($1, $2, $3)`,
      [userId, parsed.data.fullName, parsed.data.bio]
    );
    await client.query(
      `INSERT INTO verified_phone_numbers (user_id, phone_e164) VALUES ($1, $2)`,
      [userId, parsed.data.phoneE164]
    );

    const deviceInsert = await client.query<{ id: string }>(
      `INSERT INTO devices (user_id, platform, device_name, device_type, is_primary)
       VALUES ($1, $2, $3, 'android_primary', TRUE) RETURNING id`,
      [userId, parsed.data.devicePlatform, parsed.data.deviceName ?? 'Primary Android Device']
    );
    const deviceId = deviceInsert.rows[0].id;
    const accessToken = issueAccessToken(userId, deviceId);
    const refreshToken = issueRefreshToken();

    await client.query(
      `INSERT INTO auth_sessions (user_id, device_id, refresh_token_sha256, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '30 days')`,
      [userId, deviceId, sha256(refreshToken)]
    );
    await client.query(
      `INSERT INTO user_privacy_settings (user_id) VALUES ($1) ON CONFLICT DO NOTHING`,
      [userId]
    );
    await client.query(
      `INSERT INTO device_authorization_history (user_id, device_id, device_name, device_type, event_type)
       VALUES ($1, $2, $3, 'android_primary', 'registered')`,
      [userId, deviceId, parsed.data.deviceName ?? 'Primary Android Device']
    );

    await client.query('COMMIT');

    res.status(201).json({
      accessToken,
      refreshToken,
      deviceId,
      user: {
        id: userId,
        phoneE164: parsed.data.phoneE164,
        email: parsed.data.email.toLowerCase(),
        emailVerified: true,
        fullName: parsed.data.fullName,
        username: parsed.data.username,
        bio: parsed.data.bio,
        onlineStatus: 'online',
        privacyLastSeen: 'contacts',
        privacyAvatar: 'everyone',
        privacyStatus: 'contacts',
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    const pgErr = err as { code?: string; message?: string };
    if (pgErr.code === '23505') {
      res.status(409).json({
        code: 'DUPLICATE_ACCOUNT',
        message: 'Phone number, email, or username is already registered.',
      });
      return;
    }
    res.status(500).json({ code: 'REGISTER_FAILED', message: pgErr.message || 'Registration error.' });
  } finally {
    client.release();
  }
});

authRouter.post('/refresh', async (req, res) => {
  const schema = z.object({ refreshToken: z.string().min(32), deviceId: z.string().uuid() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_REFRESH', message: 'Invalid refresh payload.' });
    return;
  }

  const tokenHash = sha256(parsed.data.refreshToken);
  const sess = await pool.query<{ id: string; user_id: string; expires_at: Date; revoked_at: Date | null }>(
    `SELECT id, user_id, expires_at, revoked_at FROM auth_sessions
     WHERE refresh_token_sha256 = $1 AND device_id = $2`,
    [tokenHash, parsed.data.deviceId]
  );

  const row = sess.rows[0];
  if (!row || row.revoked_at || new Date(row.expires_at) < new Date()) {
    res.status(401).json({ code: 'SESSION_EXPIRED', message: 'Refresh token invalid or revoked.' });
    return;
  }

  const nextRefresh = issueRefreshToken();
  await pool.query(
    `UPDATE auth_sessions SET refresh_token_sha256 = $1, expires_at = NOW() + INTERVAL '30 days' WHERE id = $2`,
    [sha256(nextRefresh), row.id]
  );
  await pool.query(`UPDATE devices SET last_active_at = NOW() WHERE id = $1`, [parsed.data.deviceId]);

  res.json({
    accessToken: issueAccessToken(row.user_id, parsed.data.deviceId),
    refreshToken: nextRefresh,
    userId: row.user_id,
    deviceId: parsed.data.deviceId,
  });
});

// Connected Devices & Remote Session Logout (Strict user_id ownership enforcement)
authRouter.get('/sessions', requireAuth, async (req: AuthenticatedRequest, res) => {
  const rows = await pool.query<{
    deviceId: string;
    platform: string;
    deviceName: string | null;
    deviceType: string;
    isPrimary: boolean;
    appVersion: string | null;
    lastActiveAt: Date;
  }>(
    `SELECT d.id AS "deviceId", d.platform, d.device_name AS "deviceName",
            COALESCE(d.device_type, 'android_primary') AS "deviceType",
            COALESCE(d.is_primary, FALSE) AS "isPrimary",
            d.app_version AS "appVersion", d.last_active_at AS "lastActiveAt"
     FROM devices d
     JOIN auth_sessions s ON s.device_id = d.id
     WHERE s.user_id = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
     ORDER BY d.is_primary DESC, d.last_active_at DESC`,
    [req.auth!.userId]
  );

  res.json({
    sessions: rows.rows.map((r) => ({
      ...r,
      lastActiveAt: r.lastActiveAt.toISOString(),
      isCurrent: r.deviceId === req.auth!.deviceId,
    })),
  });
});

authRouter.delete('/sessions/:deviceId', requireAuth, async (req: AuthenticatedRequest, res) => {
  const paramCheck = z.string().uuid().safeParse(req.params.deviceId);
  if (!paramCheck.success) {
    res.status(400).json({ message: 'Invalid deviceId.' });
    return;
  }

  const revoked = await pool.query(
    `UPDATE auth_sessions SET revoked_at = NOW()
     WHERE user_id = $1 AND device_id = $2 AND revoked_at IS NULL
     RETURNING id`,
    [req.auth!.userId, paramCheck.data]
  );

  if (!revoked.rows[0]) {
    res.status(404).json({ message: 'Active session not found for this account.' });
    return;
  }

  await pool.query(
    `DELETE FROM notification_tokens WHERE user_id = $1 AND device_id = $2`,
    [req.auth!.userId, paramCheck.data]
  );
  await pool.query(
    `UPDATE devices SET revoked_at = NOW() WHERE id = $1 AND user_id = $2`,
    [paramCheck.data, req.auth!.userId]
  );
  await pool.query(
    `INSERT INTO device_authorization_history (user_id, device_id, device_name, device_type, event_type)
     SELECT user_id, id, COALESCE(device_name, 'Linked Device'), COALESCE(device_type, 'android_linked'), 'unlinked'
     FROM devices WHERE id = $1 AND user_id = $2`,
    [paramCheck.data, req.auth!.userId]
  );
  res.json({ revoked: true });
});

authRouter.post('/logout', requireAuth, async (req: AuthenticatedRequest, res) => {
  await pool.query(
    `UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND device_id = $2`,
    [req.auth!.userId, req.auth!.deviceId]
  );
  res.json({ loggedOut: true });
});
