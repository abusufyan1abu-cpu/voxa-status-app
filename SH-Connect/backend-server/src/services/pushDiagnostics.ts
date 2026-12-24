import admin from 'firebase-admin';
import { pool } from '../db/pool.js';
import { isPushConfigured, safePushFailureCode } from './pushService.js';

interface DiagnosticDb {
  query: (text: string) => Promise<{ rows: Array<Record<string, unknown>> }>;
}
interface ValidationResult {
  successCount: number;
  responses: Array<{ success: boolean; error?: unknown }>;
}

/** Read-only database inspection and FCM validation-only request. Never sends a notification. */
export async function checkRegisteredPush(
  db: DiagnosticDb = pool,
  configured: boolean = isPushConfigured(),
  validate: (tokens: string[]) => Promise<ValidationResult> = tokens => admin.messaging().sendEachForMulticast({
    tokens, data: { type: 'configuration-validation' }, android: { priority: 'normal' },
  }, true),
) {
  if (!configured) return { configured: false, result: 'not_configured' };
  const totals = await db.query('SELECT COUNT(DISTINCT device_id)::int AS devices FROM notification_tokens');
  const registeredDevices = Number(totals.rows[0]?.devices || 0);
  const active = await db.query(`SELECT DISTINCT n.fcm_token FROM notification_tokens n
    JOIN users u ON u.id=n.user_id AND u.account_status='active'
    WHERE EXISTS(SELECT 1 FROM auth_sessions s WHERE s.user_id=n.user_id AND s.device_id=n.device_id
      AND s.revoked_at IS NULL AND s.expires_at>NOW()) LIMIT 25`);
  const tokens = active.rows.map(row => row.fcm_token).filter((value): value is string => typeof value === 'string' && Boolean(value));
  const summary = { configured: true, registeredDevices, sampledActiveTokens: tokens.length };
  if (!tokens.length) return { ...summary, result: 'no_active_device_registration' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      validate(tokens),
      new Promise<never>((_, reject) => { timer=setTimeout(() => reject(new Error('validation_timeout')), 10000); }),
    ]);
    return { ...summary, result: result.successCount ? 'validation_accepted' : 'validation_rejected',
      accepted: result.successCount,
      failureCodes: [...new Set(result.responses.filter(response => !response.success).map(response => safePushFailureCode(response.error)))],
      validationOnly: true };
  } catch (error) {
    return { ...summary, result: 'validation_error', failureCodes: [safePushFailureCode(error)], validationOnly: true };
  } finally { if (timer) clearTimeout(timer); }
}
