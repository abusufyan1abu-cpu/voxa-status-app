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

export function isPushConfigured():boolean {return fcmInitialized;}

export async function sendPushNotificationToUser(
  userId: string,
  title: string,
  body: string,
  data: Record<string, string>
): Promise<boolean> {
  if (!fcmInitialized) {
    return false;
  }

  const tokensRes = await pool.query<{ fcm_token: string }>(
    `SELECT DISTINCT n.fcm_token FROM notification_tokens n
      JOIN auth_sessions s ON s.device_id=n.device_id AND s.user_id=n.user_id
      WHERE n.user_id=$1 AND s.revoked_at IS NULL AND s.expires_at>NOW()`,
    [userId]
  );

  const tokens = tokensRes.rows.map((r) => r.fcm_token).filter(Boolean);
  if (tokens.length === 0) return false;

  const result=await admin.messaging().sendEachForMulticast({
    tokens,
    notification: { title, body },
    data,
    android: { priority: 'high',ttl:data.type==='call'?60000:86400000,
      notification:{channelId:data.type==='call'?'shc-calls':'shc-messages',sound:'default',visibility:'private',tag:data.callId??data.conversationId}},
  });
  const expired=tokens.filter((_,index)=>['messaging/registration-token-not-registered','messaging/invalid-registration-token']
    .includes(result.responses[index]?.error?.code??''));
  if(expired.length)await pool.query('DELETE FROM notification_tokens WHERE fcm_token=ANY($1::text[])',[expired]);
  return result.successCount>0;
}
