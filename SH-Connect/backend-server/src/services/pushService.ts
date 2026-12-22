import fs from 'fs';
import admin from 'firebase-admin';
import { config } from '../config/env.js';
import { pool } from '../db/pool.js';
import {BoundedTaskQueue} from './boundedTaskQueue.js';
const pushes=new BoundedTaskQueue(8,2048);
const coalesced=new Map<string,Promise<boolean>>();

let fcmInitialized = false;

export function initFirebasePushOnly(): void {
  if (fcmInitialized)return;
  const json=process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const hasFile=Boolean(config.firebaseServiceAccountPath&&fs.existsSync(config.firebaseServiceAccountPath));
  if(!json&&!hasFile&&!process.env.GOOGLE_APPLICATION_CREDENTIALS)return;
  try{
    const credential=json||hasFile
      ?admin.credential.cert(JSON.parse(json||fs.readFileSync(config.firebaseServiceAccountPath,'utf8')))
      :admin.credential.applicationDefault();
    admin.initializeApp({credential,...(process.env.FIREBASE_PROJECT_ID?{projectId:process.env.FIREBASE_PROJECT_ID}:{})});
    fcmInitialized=true;
  }catch{console.warn('VOXA push credentials could not be initialized. Messaging remains available.');}
}

export function isPushConfigured():boolean {return fcmInitialized;}
export async function messageNotificationsAllowed(userId:string,conversationId:string):Promise<boolean>{
  const result=await pool.query('SELECT muted_until FROM conversation_user_settings WHERE user_id=$1 AND conversation_id=$2 AND muted_until>NOW()',[userId,conversationId]);
  return !result.rowCount;
}

export function sendPushNotificationToUser(userId:string,title:string,body:string,data:Record<string,string>):Promise<boolean>{
  if(!fcmInitialized)return Promise.resolve(false);
  const key=data.type==='message'?userId+':'+data.conversationId:undefined;
  if(key&&coalesced.has(key))return coalesced.get(key)!;
  const call=data.type==='call'||data.type==='group-call';
  const payload=call?{...data,expiresAt:String(Date.now()+60000)}:data;
  const pending=pushes.run(()=>deliverPush(userId,title,body,payload),call||data.type==='call-cancel').then(result=>result===true).finally(()=>{if(key)coalesced.delete(key);});
  if(key)coalesced.set(key,pending);return pending;
}
async function deliverPush(
  userId: string,
  title: string,
  body: string,
  data: Record<string, string>
): Promise<boolean> {
  if (!fcmInitialized) {
    return false;
  }
  if((data.type==='call'||data.type==='group-call')&&Number(data.expiresAt)<=Date.now())return false;
  if(data.type==='message'&&data.conversationId&&!await messageNotificationsAllowed(userId,data.conversationId))return false;

  const tokensRes = await pool.query<{ fcm_token: string }>(
    `SELECT DISTINCT n.fcm_token FROM notification_tokens n
      JOIN auth_sessions s ON s.device_id=n.device_id AND s.user_id=n.user_id
      WHERE n.user_id=$1 AND s.revoked_at IS NULL AND s.expires_at>NOW()`,
    [userId]
  );

  const tokens = tokensRes.rows.map((r) => r.fcm_token).filter(Boolean);
  if (tokens.length === 0) return false;

  const isCall=data.type==='call'||data.type==='group-call'||data.type==='call-cancel';
  const result=await admin.messaging().sendEachForMulticast({
    tokens,
    ...(isCall?{}:{notification: { title, body }}),
    data,
    android: { priority: 'high',ttl:isCall?60000:86400000,
      ...(isCall?{}:{notification:{channelId:'shc-messages',sound:'default',visibility:'private' as const,tag:data.conversationId}})},
  });
  const expired=tokens.filter((_,index)=>['messaging/registration-token-not-registered','messaging/invalid-registration-token']
    .includes(result.responses[index]?.error?.code??''));
  if(expired.length)await pool.query('DELETE FROM notification_tokens WHERE fcm_token=ANY($1::text[])',[expired]);
  return result.successCount>0;
}
