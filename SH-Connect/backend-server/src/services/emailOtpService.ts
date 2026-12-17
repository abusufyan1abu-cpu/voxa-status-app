import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { config, isSmtpConfigured } from '../config/env.js';
import { pool } from '../db/pool.js';

function hmacEmailOtp(email: string, code: string): string {
  return crypto
    .createHmac('sha256', config.otpHmacSecret)
    .update(`${email.toLowerCase()}:${code}`)
    .digest('hex');
}

export async function requestEmailOtp(
  verificationSessionId: string,
  email: string
): Promise<void> {
  if (!isSmtpConfigured()) {
    const err = new Error(
      'SMTP email service is not yet configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS on the backend.'
    ) as Error & { code?: string; status?: number };
    err.code = 'SMTP_NOT_CONFIGURED';
    err.status = 503;
    throw err;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const code = crypto.randomInt(100000, 1000000).toString();
  const otpHmac = hmacEmailOtp(normalizedEmail, code);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  const transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.pass,
    },
  });

  await transporter.sendMail({
    from: config.smtp.from,
    to: normalizedEmail,
    subject: 'VOXA Email Verification Code',
    text: `Your VOXA verification code is ${code}. It expires in 10 minutes.`,
  });

  await pool.query(
    `INSERT INTO email_verifications (verification_session_id, email, otp_hmac, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [verificationSessionId, normalizedEmail, otpHmac, expiresAt]
  );
}

export async function verifyEmailOtp(
  verificationSessionId: string,
  email: string,
  otpCode: string
): Promise<boolean> {
  const normalizedEmail = email.trim().toLowerCase();
  const res = await pool.query<{
    id: string;
    otp_hmac: string;
    attempts: number;
    expires_at: Date;
    verified_at: Date | null;
  }>(
    `SELECT id, otp_hmac, attempts, expires_at, verified_at
     FROM email_verifications
     WHERE verification_session_id = $1 AND email = $2
     ORDER BY created_at DESC LIMIT 1`,
    [verificationSessionId, normalizedEmail]
  );

  const row = res.rows[0];
  if (!row || row.verified_at || row.attempts >= 5 || new Date(row.expires_at) < new Date()) {
    return false;
  }

  const expected = Buffer.from(row.otp_hmac, 'hex');
  const provided = Buffer.from(hmacEmailOtp(normalizedEmail, otpCode), 'hex');
  const ok = expected.length === provided.length && crypto.timingSafeEqual(expected, provided);

  if (!ok) {
    await pool.query(`UPDATE email_verifications SET attempts = attempts + 1 WHERE id = $1`, [row.id]);
    return false;
  }

  await pool.query(`UPDATE email_verifications SET verified_at = NOW() WHERE id = $1`, [row.id]);
  return true;
}
