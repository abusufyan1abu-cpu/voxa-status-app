import { pool } from '../db/pool.js';

let running = false;
export async function purgeExpiredData(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await pool.query('DELETE FROM encrypted_media WHERE expires_at<=NOW()');
    await pool.query('DELETE FROM pending_calls WHERE expires_at<=NOW()');
    await pool.query('DELETE FROM status_updates WHERE expires_at<=NOW()');
    await pool.query(`DELETE FROM messages m WHERE m.expires_at<=NOW()
      OR (m.created_at<NOW()-INTERVAL '7 days'
        AND EXISTS(SELECT 1 FROM message_delivery_receipts r WHERE r.message_id=m.id AND r.status IN('pending','sent')))
      OR (m.created_at<NOW()-INTERVAL '1 hour'
        AND (NOT m.is_view_once OR m.media_id IS NULL OR NOT EXISTS(
          SELECT 1 FROM message_delivery_receipts recipient WHERE recipient.message_id=m.id
            AND NOT EXISTS(SELECT 1 FROM media_open_receipts opened
              WHERE opened.message_id=m.id AND opened.recipient_user_id=recipient.recipient_user_id AND opened.used)))
        AND EXISTS(SELECT 1 FROM message_delivery_receipts r WHERE r.message_id=m.id)
        AND NOT EXISTS(SELECT 1 FROM message_delivery_receipts r WHERE r.message_id=m.id AND r.status IN('pending','sent')))`);
  } finally {
    running = false;
  }
}

export function startRetention(): () => void {
  const run = () =>
    void purgeExpiredData().catch(() => {
      console.warn('VOXA data expiry cleanup will retry');
    });
  run();
  const timer = setInterval(run, 60000);
  timer.unref();
  return () => clearInterval(timer);
}
