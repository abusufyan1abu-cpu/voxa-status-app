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
import { isValidPhoneNumber } from 'libphonenumber-js';
import { requestEmailOtp, verifyEmailOtp, consumeEmailProof } from '../services/emailOtpService.js';
import { verifySensitiveReauth } from './settingsRoutes.js';
import { profilePhoto } from '../services/profilePhoto.js';

export const authRouter = express.Router();
const emailSchema = z.string().trim().email().max(255).toLowerCase();
const phoneNumber = z.string().regex(/^\+[1-9]\d{6,14}$/).refine(n => isValidPhoneNumber(n), 'Invalid phone number.');

authRouter.post('/email-otp/request', async (req, res) => {
  const parsed = emailSchema.safeParse(req.body?.email);
  if (!parsed.success) {
    res.status(400).json({message: 'Valid email address required.'});
    return;
  }
  try {
    const verificationSessionId = await requestEmailOtp(parsed.data);
    res.json({sent: true, verificationSessionId, expiresInSeconds: 600});
  } catch (err) {
    const error = err as Error & {status?: number; code?: string};
    if ([429, 502, 503].includes(error.status ?? 0)) {
      res.status(error.status!).json({message: error.message});
    } else {
      console.error('VOXA email OTP request failed', {
        code: /^[A-Z0-9_]{3,24}$/.test(error.code ?? '') ? error.code : 'UNKNOWN',
      });
      res.status(500).json({message: 'Could not request a sign-in code.'});
    }
  }
});

authRouter.post('/email-otp/verify', async (req, res) => {
  const parsed = z.object({
    verificationSessionId: z.string().uuid(),
    email: emailSchema,
    otpCode: z.string().regex(/^\d{6}$/),
    password: z.string().max(128).optional(),
    twoStepPin: z.string().max(6).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({message: 'Enter your six-digit email code.'});
    return;
  }
  const {email, verificationSessionId, otpCode, password, twoStepPin} = parsed.data;
  const client = await pool.connect().catch(() => null);
  if (!client) {
    res.status(503).json({message: 'Service unavailable. Please retry.'});
    return;
  }
  try {
    await client.query('BEGIN');
    const proof = await verifyEmailOtp(verificationSessionId, email, otpCode, client);
    if (!proof) {
      await client.query('COMMIT');
      res.status(401).json({code: 'INVALID_EMAIL_OTP', message: 'Code incorrect, expired, or already used.'});
      return;
    }
    const existing = await client.query(
      `SELECT u.id, u.phone_e164 AS "phoneE164", u.username, u.email, u.email_verified AS "emailVerified",
              u.account_status, p.full_name AS "fullName", p.bio, p.avatar_url AS "avatarUrl", p.links,
              p.privacy_last_seen AS "privacyLastSeen", p.privacy_avatar AS "privacyAvatar",
              p.privacy_status AS "privacyStatus"
       FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
       WHERE lower(u.email)=$1 FOR UPDATE OF u`, [email]
    );
    if (!existing.rowCount) {
      await client.query('COMMIT');
      res.json({existingAccount: false, emailVerified: true, verificationSessionId: proof});
      return;
    }
    const {account_status, ...user} = existing.rows[0];
    await client.query(consumeEmailProof, [proof, email]);
    if (existing.rowCount !== 1 || account_status !== 'active' || !user.emailVerified || !user.fullName) {
      await client.query('COMMIT');
      res.status(403).json({message: 'Account unavailable. Contact support.'});
      return;
    }
    const reauth = await verifySensitiveReauth(user.id, {password, twoStepPin}, client);
    if (!reauth.ok) {
      await client.query('COMMIT');
      res.status(403).json({code: 'EXTRA_SECURITY', message: reauth.reason + ' Request a fresh email code to retry.'});
      return;
    }

    const device = await client.query(
      `INSERT INTO devices(user_id, platform, device_name, device_type, is_primary)
       VALUES ($1, 'android', 'Android', 'android_linked', FALSE) RETURNING id`, [user.id]
    );
    const deviceId = device.rows[0].id;
    const refreshToken = issueRefreshToken();
    const accessToken = issueAccessToken(user.id, deviceId);
    await client.query(
      `INSERT INTO auth_sessions (user_id, device_id, refresh_token_sha256, expires_at)
       VALUES ($1,$2,$3,NOW()+INTERVAL '30 days')`, [user.id, deviceId, sha256(refreshToken)]
    );
    await client.query(
      `INSERT INTO device_authorization_history(user_id,device_id,device_name,device_type,event_type)
       VALUES ($1,$2,'Android','android_linked','registered')`, [user.id, deviceId]
    );
    await client.query('COMMIT');
    res.json({existingAccount:true, accessToken, refreshToken, deviceId, user:{...user, onlineStatus:'online'}});
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    const code = (error as { code?: string }).code;
    console.error('VOXA email OTP verification failed', { code: /^[A-Z0-9_]{3,24}$/.test(code ?? '') ? code : 'UNKNOWN' });
    res.status(500).json({message: 'Sign-in is temporarily unavailable. Try verifying again.'});
  } finally {
    client.release();
  }
});

authRouter.post('/register', async (req, res) => {
  const schema = z.object({
    verificationSessionId: z.string().uuid(),
    phoneE164: phoneNumber,
    email: emailSchema,
    fullName: z.string().min(2).max(120),
    username: z.string().regex(/^[a-z0-9_]{3,40}$/),
    bio: z.string().max(500).optional().default(''),
    avatarUrl: profilePhoto.optional(),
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

    const emailCheck = await client.query(
      consumeEmailProof,
      [parsed.data.verificationSessionId, parsed.data.email.toLowerCase()]
    );

    if (!emailCheck.rows[0]) {
      await client.query('ROLLBACK');
      res.status(403).json({
        code: 'VERIFICATION_INCOMPLETE',
        message: 'Your email proof expired. Request a new code.',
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
      `INSERT INTO user_profiles (user_id, full_name, bio, avatar_url) VALUES ($1, $2, $3, $4)`,
      [userId, parsed.data.fullName, parsed.data.bio, parsed.data.avatarUrl ?? null]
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
        avatarUrl: parsed.data.avatarUrl ?? null,
        links: [],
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
    res.status(500).json({ code: 'REGISTER_FAILED', message: 'Registration could not be completed.' });
  } finally {
    client.release();
  }
});

authRouter.post('/refresh', async (req, res) => {
  const schema = z.object({ refreshToken: z.string().min(32).max(256), deviceId: z.string().uuid() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ code: 'INVALID_REFRESH', message: 'Invalid refresh payload.' });
    return;
  }

  const tokenHash = sha256(parsed.data.refreshToken);
  const nextRefresh = issueRefreshToken();
  const rotated = await pool.query<{ user_id: string }>(
    `WITH rotated AS (
       UPDATE auth_sessions s
       SET refresh_token_sha256 = $3, expires_at = NOW() + INTERVAL '30 days'
       FROM users u, devices d
       WHERE s.refresh_token_sha256 = $1 AND s.device_id = $2
         AND s.revoked_at IS NULL AND s.expires_at > NOW()
         AND u.id = s.user_id AND u.account_status = 'active'
         AND d.id = s.device_id AND d.user_id = s.user_id AND d.revoked_at IS NULL
       RETURNING s.user_id, s.device_id
     )
     UPDATE devices d SET last_active_at = NOW()
     FROM rotated WHERE d.id = rotated.device_id
     RETURNING rotated.user_id`,
    [tokenHash, parsed.data.deviceId, sha256(nextRefresh)]
  );

  const row = rotated.rows[0];
  if (!row) {
    res.status(401).json({ code: 'SESSION_EXPIRED', message: 'Refresh token invalid or revoked.' });
    return;
  }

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

  disconnectAccountSockets(req, req.auth!.userId, deviceId => deviceId === paramCheck.data);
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
  const { userId, deviceId } = req.auth!;
  await pool.query(
    `WITH revoked AS (
       UPDATE auth_sessions SET revoked_at = NOW()
       WHERE user_id = $1 AND device_id = $2 AND revoked_at IS NULL
     )
     DELETE FROM notification_tokens WHERE user_id = $1 AND device_id = $2`,
    [userId, deviceId]
  );
  disconnectAccountSockets(req, userId, connectedDevice => connectedDevice === deviceId);
  res.json({ loggedOut: true });
});
