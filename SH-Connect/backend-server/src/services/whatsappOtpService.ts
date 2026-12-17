import crypto from 'crypto';
import { config, isMetaWhatsAppConfigured } from '../config/env.js';
import { pool } from '../db/pool.js';

const OTP_EXPIRY_MINUTES = 5;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_ATTEMPTS = 5;

function hmacOtp(phoneE164: string, otpCode: string): string {
  return crypto
    .createHmac('sha256', config.otpHmacSecret)
    .update(`${phoneE164}:${otpCode}`)
    .digest('hex');
}

export async function requestWhatsAppOtp(phoneE164: string): Promise<{
  verificationSessionId: string;
  expiresInSeconds: number;
}> {
  if (!isMetaWhatsAppConfigured()) {
    const err = new Error(
      'Real WhatsApp OTP delivery is not yet configured. Set META_PHONE_NUMBER_ID, META_ACCESS_TOKEN, and META_AUTH_TEMPLATE_NAME on the backend.'
    ) as Error & { code?: string; status?: number };
    err.code = 'META_NOT_CONFIGURED';
    err.status = 503;
    throw err;
  }

  // Enforce 60-second resend cooldown
  const recent = await pool.query<{ created_at: Date }>(
    `SELECT created_at FROM otp_verifications
     WHERE phone_e164 = $1
     ORDER BY created_at DESC LIMIT 1`,
    [phoneE164]
  );
  if (recent.rows[0]) {
    const elapsedSec = (Date.now() - new Date(recent.rows[0].created_at).getTime()) / 1000;
    if (elapsedSec < RESEND_COOLDOWN_SECONDS) {
      const wait = Math.ceil(RESEND_COOLDOWN_SECONDS - elapsedSec);
      const err = new Error(`Wait ${wait} seconds before requesting another OTP.`) as Error & {
        code?: string;
        status?: number;
      };
      err.code = 'OTP_COOLDOWN';
      err.status = 429;
      throw err;
    }
  }

  // Invalidate any previously issued unused OTPs
  await pool.query(
    `UPDATE otp_verifications SET invalidated_at = NOW()
     WHERE phone_e164 = $1 AND is_used = FALSE AND invalidated_at IS NULL`,
    [phoneE164]
  );

  const otpCode = crypto.randomInt(100000, 1000000).toString();
  const otpHmac = hmacOtp(phoneE164, otpCode);
  const verificationSessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  // Send directly via Official Meta WhatsApp Business Cloud API
  const waRecipient = phoneE164.replace(/^\+/, '');
  const metaResponse = await fetch(
    `https://graph.facebook.com/v21.0/${config.meta.phoneNumberId}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.meta.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: waRecipient,
        type: 'template',
        template: {
          name: config.meta.authTemplateName,
          language: { code: 'en_US' },
          components: [
            {
              type: 'body',
              parameters: [{ type: 'text', text: otpCode }],
            },
            {
              type: 'button',
              sub_type: 'url',
              index: '0',
              parameters: [{ type: 'text', text: otpCode }],
            },
          ],
        },
      }),
    }
  );

  const metaJson = (await metaResponse.json()) as {
    messages?: Array<{ id: string }>;
    error?: { message?: string };
  };

  if (!metaResponse.ok) {
    const err = new Error(
      metaJson.error?.message || 'Meta WhatsApp Cloud API rejected OTP dispatch.'
    ) as Error & { code?: string; status?: number };
    err.code = 'META_DISPATCH_FAILED';
    err.status = 502;
    throw err;
  }

  await pool.query(
    `INSERT INTO otp_verifications (
      verification_session_id, phone_e164, otp_hmac, max_attempts, expires_at, meta_message_id
    ) VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      verificationSessionId,
      phoneE164,
      otpHmac,
      MAX_ATTEMPTS,
      expiresAt,
      metaJson.messages?.[0]?.id || null,
    ]
  );

  return {
    verificationSessionId,
    expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
  };
}

export async function verifyWhatsAppOtp(
  verificationSessionId: string,
  phoneE164: string,
  otpCode: string
): Promise<boolean> {
  const result = await pool.query<{
    id: string;
    otp_hmac: string;
    attempts: number;
    max_attempts: number;
    is_used: boolean;
    invalidated_at: Date | null;
    expires_at: Date;
  }>(
    `SELECT id, otp_hmac, attempts, max_attempts, is_used, invalidated_at, expires_at
     FROM otp_verifications
     WHERE verification_session_id = $1 AND phone_e164 = $2`,
    [verificationSessionId, phoneE164]
  );

  const row = result.rows[0];
  if (!row || row.is_used || row.invalidated_at || new Date(row.expires_at) < new Date()) {
    return false;
  }
  if (row.attempts >= row.max_attempts) {
    return false;
  }

  const expected = Buffer.from(row.otp_hmac, 'hex');
  const provided = Buffer.from(hmacOtp(phoneE164, otpCode), 'hex');
  const matches = expected.length === provided.length && crypto.timingSafeEqual(expected, provided);

  if (!matches) {
    await pool.query(`UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = $1`, [row.id]);
    return false;
  }

  await pool.query(
    `UPDATE otp_verifications SET is_used = TRUE, verified_at = NOW() WHERE id = $1`,
    [row.id]
  );
  return true;
}
