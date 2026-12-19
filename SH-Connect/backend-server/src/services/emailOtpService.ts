import type { PoolClient } from 'pg';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { config, isEmailConfigured } from '../config/env.js';
import { pool } from '../db/pool.js';

function hmacEmailOtp(email: string, code: string): string {
  return crypto
    .createHmac('sha256', config.otpHmacSecret)
    .update(`${email.toLowerCase()}:${code}`)
    .digest('hex');
}

export async function requestEmailOtp(email: string) {
  if (!isEmailConfigured()) {
    throw Object.assign(new Error('Email delivery is not configured yet.'), {status: 503});
  }

  const session = crypto.randomUUID();
  const code = crypto.randomInt(100000, 1000000).toString();
  const normalized = email.trim().toLowerCase();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const storage = await client.query<{ ready: boolean }>(
      "SELECT to_regclass('email_verifications') IS NOT NULL AS ready"
    );
    if (!storage.rows[0].ready) {
      // Older hosted databases may predate email-only sign-in.
      await client.query('SELECT pg_advisory_xact_lock(1879829631, 1)');
      await client.query(`CREATE TABLE IF NOT EXISTS email_verifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        verification_session_id UUID NOT NULL,
        email VARCHAR(255) NOT NULL,
        otp_hmac CHAR(64) NOT NULL,
        attempts SMALLINT NOT NULL DEFAULT 0,
        expires_at TIMESTAMPTZ NOT NULL,
        verified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_email_verifications_session
        ON email_verifications(verification_session_id)`);
    }
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [normalized]);
    const recent = await client.query(
      `SELECT 1 FROM email_verifications WHERE email=$1 AND created_at > NOW() - INTERVAL '60 seconds'`,
      [normalized]
    );
    if (recent.rowCount) throw Object.assign(new Error('Wait a minute before requesting another code.'), {status: 429});
    await client.query(
      `DELETE FROM email_verifications WHERE email=$1 AND (verified_at IS NULL OR expires_at <= NOW())`,
      [normalized]
    );
    await client.query(
      `INSERT INTO email_verifications (verification_session_id, email, otp_hmac, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes')`,
      [session, normalized, hmacEmailOtp(normalized, code)]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const subject = 'Your VOXA sign-in code';
  const text = `Your VOXA verification code is ${code}. It expires in 10 minutes. Never share it with anyone.`;
  try {
    if (config.mailjetApiKey) {
      const authorization = Buffer.from(config.mailjetApiKey + ':' + config.mailjetSecretKey).toString('base64');
      const response = await fetch('https://api.mailjet.com/v3.1/send', {
        method: 'POST',
        headers: { Authorization: 'Basic ' + authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          Messages: [{
            From: { Email: config.emailFrom, Name: 'VOXA' },
            To: [{ Email: normalized }],
            Subject: subject,
            TextPart: text,
          }],
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        console.warn('VOXA Mailjet declined delivery', { status: response.status });
        throw new Error('Delivery failed');
      }
      const result = await response.json() as { Messages?: Array<{ Status: string }> };
      if (result.Messages?.[0]?.Status !== 'success') throw new Error('Delivery failed');
    } else if (config.brevoApiKey) {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': config.brevoApiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({sender: {name: 'VOXA', email: config.emailFrom}, to: [{email: normalized}], subject, textContent: text}),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error('Delivery failed');
    } else {
      const transport = nodemailer.createTransport({
        host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465,
        requireTLS: true, connectionTimeout: 12000, socketTimeout: 15000,
        auth: {user: config.smtp.user, pass: config.smtp.pass},
      });
      await transport.sendMail({from: config.smtp.from, to: normalized, subject, text});
    }
  } catch {
    await pool.query('DELETE FROM email_verifications WHERE verification_session_id=$1', [session]);
    throw Object.assign(new Error('Could not send your email code. Please try later.'), {status: 502});
  }
  return session;
}

// Exchange the challenge for a new, short-lived proof known only to the person who entered the code.
export async function verifyEmailOtp(session: string, email: string, code: string, db: PoolClient) {
  const proof = crypto.randomUUID();
  const result = await db.query(
    `UPDATE email_verifications SET attempts=attempts+1,
        verified_at=CASE WHEN otp_hmac=$3 THEN NOW() END,
        verification_session_id=CASE WHEN otp_hmac=$3 THEN $4::uuid ELSE verification_session_id END,
        expires_at=CASE WHEN otp_hmac=$3 THEN NOW()+INTERVAL '15 minutes' ELSE expires_at END
      WHERE verification_session_id=$1 AND email=$2 AND verified_at IS NULL
        AND attempts<5 AND expires_at>NOW() RETURNING verified_at`,
    [session, email, hmacEmailOtp(email, code), proof]
  );
  return result.rows[0]?.verified_at ? proof : null;
}

export const consumeEmailProof = `DELETE FROM email_verifications
  WHERE verification_session_id=$1 AND email=$2 AND verified_at IS NOT NULL
    AND expires_at>NOW() RETURNING id`;
