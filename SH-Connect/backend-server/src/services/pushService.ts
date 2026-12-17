import fs from 'fs';
import admin from 'firebase-admin';
import { config } from '../config/env.js';
import { pool } from '../db/pool.js';

let fcmInitialized = false;

export function initFirebasePushOnly(): void {
  if (fcmInitialized || !config.firebaseServiceAccountPath) {
    return;
  }
  if (!fs.existsSync(config.firebaseServiceAccountPath)) {
    return;
  }
  const raw = JSON.parse(fs.readFileSync(config.firebaseServiceAccountPath, 'utf8'));
  admin.initializeApp({
    credential: admin.credential.cert(raw),
  });
  fcmInitialized = true;
}

export async function sendPushNotificationToUser(
  userId: string,
  title: string,
  body: string,
  data: Record<string, string>
): Promise<void> {
  if (!fcmInitialized) {
    return;
  }

  const tokensRes = await pool.query<{ fcm_token: string }>(
    `SELECT fcm_token FROM notification_tokens WHERE user_id = $1`,
    [userId]
  );

  const tokens = tokensRes.rows.map((r) => r.fcm_token).filter(Boolean);
  if (tokens.length === 0) return;

  await admin.messaging().sendEachForMulticast({
    tokens,
    notification: { title, body },
    data,
    android: { priority: 'high' },
  });
}
