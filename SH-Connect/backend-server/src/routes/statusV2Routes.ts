import express from 'express';
import {createHash,createPublicKey,verify} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool} from '../db/pool.js';
import {requireAuth,type AuthenticatedRequest} from '../middleware/auth.js';
import {uploadGuard,admitLargeMediaDownload} from '../middleware/trafficGuard.js';
import {readStatusAudience} from './statusRoutes.js';
import {mediaUploadParser,cleanupUploadedFile,uploadedFileSignal} from '../services/mediaUploadPolicy.js';
import {assertMediaCapacity} from '../services/mediaCapacity.js';
import {stageMediaBytes,streamMediaBytes} from '../services/mediaByteStream.js';
import {visibleProfilePhoto} from '../services/profilePhoto.js';

export const statusV2Router=express.Router();
const safe=(handler:express.RequestHandler):express.RequestHandler=>(req,res,next)=>{Promise.resolve(handler(req,res,next)).catch(next);};
const register=(method:'get'|'put'|'post'|'delete')=>(path:string,...handlers:express.RequestHandler[])=>statusV2Router[method](path,...handlers.map(safe));
const routes={get:register('get'),put:register('put'),post:register('post'),delete:register('delete')};
routes.get('/status/v2/capabilities',requireAuth,async(_req,res)=>{
 const present=await pool.query<{ready:boolean}>("SELECT to_regclass('public.status_e2ee_device_keys') IS NOT NULL AND to_regclass('public.status_updates_v2') IS NOT NULL AND to_regclass('public.status_e2ee_intents') IS NOT NULL AND to_regclass('public.status_viewers_v2') IS NOT NULL AS ready");
 const enabled=process.env.ZEQU_STATUS_E2EE_ENABLED==='true',keys=enabled||process.env.ZEQU_STATUS_E2EE_SCHEMA==='true';
 res.set('Cache-Control','private, no-store').json({version:2,keysEnabled:keys&&present.rows[0].ready,publishingEnabled:enabled&&present.rows[0].ready,legacyPublishingAllowed:process.env.ZEQU_STATUS_E2EE_REQUIRED!=='true'});
});
statusV2Router.use('/status/v2',requireAuth,(req,res,next)=>{
 if(req.method==='PUT'&&req.path==='/keys'&&process.env.ZEQU_STATUS_E2EE_SCHEMA==='true'){next();return;}
 if(process.env.ZEQU_STATUS_E2EE_ENABLED!=='true'){res.status(503).json({message:'Encrypted Status is not enabled on this server.'});return;}next();
});
const base64=(bytes:number)=>z.string().refine(text=>Buffer.from(text,'base64').length===bytes&&Buffer.from(text,'base64').toString('base64')===text,'Invalid public encoding');
const publicKey=base64(32),signature=base64(64),clientId=z.string().min(8).max(160).regex(/^[a-zA-Z0-9_:-]+$/);
const keySchema=z.object({identityDhPubB64:publicKey,identitySignPubB64:publicKey,signedPreKeyId:z.number().int().positive(),signedPreKeyPubB64:publicKey,signedPreKeySigB64:signature,oneTimePreKeys:z.array(z.object({id:z.number().int().positive().max(2147483647),pubB64:publicKey}).strict()).max(100)}).strict();
type PublicKeys=z.infer<typeof keySchema>;
const immutable=(key:PublicKeys)=>JSON.stringify([key.identityDhPubB64,key.identitySignPubB64,key.signedPreKeyId,key.signedPreKeyPubB64,key.signedPreKeySigB64]);
const envelopeSchema=z.object({version:z.literal(1),senderIdentityDhPubB64:publicKey,ephemeralPubB64:publicKey,usedOneTimePreKeyId:z.number().int().positive().nullable().optional(),dhRatchetPubB64:publicKey,n:z.literal(0),pn:z.literal(0),ivB64:base64(12),ciphertextB64:z.string().min(24).max(4096).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict();
const packetSchema=z.object({encryptedContentB64:z.string().min(24).max(20000).regex(/^[A-Za-z0-9+/]+={0,2}$/),recipients:z.array(z.object({userId:z.string().uuid(),deviceId:z.string().uuid(),envelope:envelopeSchema}).strict()).min(1).max(512)}).strict();
function canonical(value:unknown):unknown {if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]));return value;}
const fingerprint=(value:unknown)=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const visible=`s.expires_at>NOW() AND (s.user_id=$1 OR $1=ANY(s.audience_user_ids))
 AND NOT EXISTS(SELECT 1 FROM blocked_users b WHERE(b.blocker_user_id=s.user_id AND b.blocked_user_id=$1)OR(b.blocker_user_id=$1 AND b.blocked_user_id=s.user_id))
 AND EXISTS(SELECT 1 FROM users author WHERE author.id=s.user_id AND author.account_status='active')`;
const deviceVisible=`${visible} AND s.recipient_envelopes ? ($1::text||':'||$2::text)`;
const queryIntent=(client:PoolClient,user:string,device:string,id:string)=>client.query('SELECT * FROM status_e2ee_intents WHERE user_id=$1 AND device_id=$2 AND client_request_id=$3 FOR UPDATE',[user,device,id]);

routes.put('/status/v2/keys',async(req:AuthenticatedRequest,res)=>{
 const parsed=keySchema.safeParse(req.body);if(!parsed.success){res.status(400).json({message:'Only public Status keys are accepted.'});return;}
 const keys=parsed.data;if(new Set(keys.oneTimePreKeys.map(key=>key.id)).size!==keys.oneTimePreKeys.length){res.status(400).json({message:'Duplicate public key identifiers.'});return;}
 const signingKey=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(keys.identitySignPubB64,'base64')]),format:'der',type:'spki'});
 if(!verify(null,Buffer.from(keys.signedPreKeyPubB64,'base64'),signingKey,Buffer.from(keys.signedPreKeySigB64,'base64'))){res.status(400).json({message:'Invalid signed Status prekey.'});return;}
 const auth=req.auth!,client=await pool.connect();try{
  await client.query('BEGIN');await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",['status-keys:'+auth.userId+':'+auth.deviceId]);
  const owned=await client.query('SELECT id FROM devices WHERE id=$1 AND user_id=$2',[auth.deviceId,auth.userId]);if(!owned.rowCount){await client.query('ROLLBACK');res.sendStatus(403);return;}
  const current=await client.query<{public_bundle:PublicKeys}>('SELECT public_bundle FROM status_e2ee_device_keys WHERE user_id=$1 AND device_id=$2 FOR UPDATE',[auth.userId,auth.deviceId]);
  if(current.rows[0]&&immutable(current.rows[0].public_bundle)!==immutable(keys)){await client.query('ROLLBACK');res.status(409).json({message:'This device already has different Status encryption keys. Existing history was preserved.'});return;}
  await client.query('INSERT INTO status_e2ee_device_keys(user_id,device_id,public_bundle)VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[auth.userId,auth.deviceId,keys]);
  await client.query('COMMIT');res.json({registered:true});
 }catch{await client.query('ROLLBACK');res.status(503).json({message:'Encrypted Status registration is unavailable.'});}finally{client.release();}
});

const prepareSchema=z.object({clientRequestId:clientId,expectedAudience:z.string().max(4096),mediaType:z.enum(['text','image','video']),mediaSize:z.number().int().positive().max(100000000).optional(),durationMs:z.number().finite().positive().max(30000).optional()}).strict();
routes.post('/status/v2/prepare',async(req:AuthenticatedRequest,res)=>{
 const parsed=prepareSchema.safeParse(req.body);if(!parsed.success){res.status(400).json({message:'Invalid encrypted Status preparation.'});return;}
 const data=parsed.data;if(data.mediaType!=='text'&&!data.mediaSize||data.mediaType==='image'&&data.mediaSize!>50000000||data.mediaType==='video'&&!data.durationMs){res.status(400).json({message:'Confirm the final Status media size/duration.'});return;}
 const auth=req.auth!,client=await pool.connect();try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['status-intent:'+auth.userId]);
  const current=(await queryIntent(client,auth.userId,auth.deviceId,data.clientRequestId)).rows[0];
  if(current){await client.query('COMMIT');if(current.completed_at){res.status(current.published_status_id?200:410).json({publishedStatusId:current.published_status_id});return;}if(Date.parse(current.expires_at)<=Date.now()){res.status(409).json({message:'This encrypted Status draft expired. Open a new composer.'});return;}res.json({recipientBundles:current.recipient_bundles,context:{authorId:auth.userId,authorDeviceId:auth.deviceId,clientRequestId:data.clientRequestId},audienceFingerprint:current.audience_fingerprint});return;}
  const pending=await client.query<{n:number}>('SELECT count(*)::int AS n FROM status_e2ee_intents WHERE user_id=$1 AND completed_at IS NULL AND expires_at>NOW()',[auth.userId]);if(pending.rows[0].n>=10){await client.query('ROLLBACK');res.status(429).json({message:'Finish or wait for existing Status drafts before trying again.'});return;}
  const audience=await readStatusAudience(client,auth.userId);if(data.expectedAudience!==JSON.stringify([audience.scope,audience.selectedIds])||audience.scope==='only_with'&&!audience.recipientIds.length){await client.query('ROLLBACK');res.status(409).json({message:'Confirm current Status privacy before publishing.'});return;}
  const users=await client.query<{id:string}>("SELECT id FROM users WHERE id=ANY($1::uuid[]) AND account_status='active'",[[auth.userId,...audience.recipientIds]]);const ids=users.rows.map(row=>row.id);
  const registered=await client.query<{user_id:string;device_id:string;public_bundle:PublicKeys}>(`SELECT k.* FROM status_e2ee_device_keys k WHERE k.user_id=ANY($1::uuid[]) AND EXISTS(SELECT 1 FROM auth_sessions a WHERE a.user_id=k.user_id AND a.device_id=k.device_id AND a.revoked_at IS NULL AND a.expires_at>NOW()) ORDER BY k.user_id,k.device_id FOR UPDATE`,[ids]);
  const devices=await client.query<{user_id:string;device_id:string}>('SELECT DISTINCT user_id,device_id FROM auth_sessions WHERE user_id=ANY($1::uuid[]) AND revoked_at IS NULL AND expires_at>NOW()',[ids]);
  if(devices.rows.some(device=>!registered.rows.some(key=>key.user_id===device.user_id&&key.device_id===device.device_id))){await client.query('ROLLBACK');res.status(409).json({message:'A linked recipient device needs the encrypted Status update. No device was silently excluded.'});return;}
  if(registered.rows.length>512||ids.some(id=>!registered.rows.some(key=>key.user_id===id))){await client.query('ROLLBACK');res.status(409).json({message:'Some contacts need an encryption-capable update before this Status can be shared. Plaintext fallback is disabled.'});return;}
  const own=registered.rows.find(key=>key.user_id===auth.userId&&key.device_id===auth.deviceId);if(!own){await client.query('ROLLBACK');res.status(409).json({message:'Register this device\u2019s public Status keys first.'});return;}
  const bundles=[];for(const key of registered.rows){const {oneTimePreKeys,...publicFields}=key.public_bundle;const selected=oneTimePreKeys[0]??null;bundles.push({...publicFields,userId:key.user_id,deviceId:key.device_id,oneTimePreKey:selected});if(selected)await client.query('UPDATE status_e2ee_device_keys SET public_bundle=$3 WHERE user_id=$1 AND device_id=$2',[key.user_id,key.device_id,{...publicFields,oneTimePreKeys:oneTimePreKeys.slice(1)}]);}
  const stamp=fingerprint([audience.scope,audience.selectedIds,ids.slice().sort(),registered.rows.map(key=>[key.user_id,key.device_id,immutable(key.public_bundle)])]);
  await client.query('INSERT INTO status_e2ee_intents(user_id,device_id,client_request_id,audience_fingerprint,audience_user_ids,recipient_bundles,author_public_identity,media_type,media_size)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[auth.userId,auth.deviceId,data.clientRequestId,stamp,audience.recipientIds,JSON.stringify(bundles),{identityDhPubB64:own.public_bundle.identityDhPubB64,identitySignPubB64:own.public_bundle.identitySignPubB64},data.mediaType,data.mediaSize??null]);
  await client.query('COMMIT');res.json({recipientBundles:bundles,context:{authorId:auth.userId,authorDeviceId:auth.deviceId,clientRequestId:data.clientRequestId},audienceFingerprint:stamp});
 }catch{await client.query('ROLLBACK');res.status(503).json({message:'Encrypted Status preparation failed.'});}finally{client.release();}
});

routes.put('/status/v2/drafts/:clientId',async(req:AuthenticatedRequest,res)=>{
 const id=clientId.safeParse(req.params.clientId),packet=packetSchema.safeParse(req.body);if(!id.success||!packet.success){res.status(400).json({message:'Invalid encrypted Status packet.'});return;}
 const auth=req.auth!,client=await pool.connect();try{await client.query('BEGIN');const intent=(await queryIntent(client,auth.userId,auth.deviceId,id.data)).rows[0];if(!intent||intent.completed_at||Date.parse(intent.expires_at)<=Date.now()){await client.query('ROLLBACK');res.status(409).json({message:'This draft is no longer editable.'});return;}
  const expected=new Set((intent.recipient_bundles as Array<{userId:string;deviceId:string}>).map(key=>key.userId+':'+key.deviceId));const received=new Set(packet.data.recipients.map(key=>key.userId+':'+key.deviceId));
  if(received.size!==packet.data.recipients.length||received.size!==expected.size||[...received].some(key=>!expected.has(key))||packet.data.recipients.some(key=>key.envelope.senderIdentityDhPubB64!==intent.author_public_identity.identityDhPubB64)){await client.query('ROLLBACK');res.status(400).json({message:'Encrypted recipients differ from the approved audience.'});return;}
  if(intent.encrypted_packet&&fingerprint(intent.encrypted_packet)!==fingerprint(packet.data)){await client.query('ROLLBACK');res.status(409).json({message:'Retry the same encrypted draft or open a new composer.'});return;}
  await client.query('UPDATE status_e2ee_intents SET encrypted_packet=$4 WHERE user_id=$1 AND device_id=$2 AND client_request_id=$3',[auth.userId,auth.deviceId,id.data,packet.data]);await client.query('COMMIT');res.json({saved:true});
 }catch{await client.query('ROLLBACK');res.status(503).json({message:'Could not save encrypted draft.'});}finally{client.release();}
});

routes.post('/status/v2/publish',uploadGuard,mediaUploadParser(true),async(req:AuthenticatedRequest,res)=>{
 const parsed=z.object({clientRequestId:clientId}).strict().safeParse(req.body);if(!parsed.success){await cleanupUploadedFile(req);res.status(400).json({message:'Invalid encrypted publication.'});return;}
 const auth=req.auth!,client=await pool.connect();try{await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const ownerSession=await client.query('SELECT id FROM auth_sessions WHERE user_id=$1 AND device_id=$2 AND revoked_at IS NULL AND expires_at>NOW() FOR SHARE',[auth.userId,auth.deviceId]);if(!ownerSession.rowCount){await client.query('ROLLBACK');res.status(401).json({message:'This Status session ended.'});return;}
  const intent=(await queryIntent(client,auth.userId,auth.deviceId,parsed.data.clientRequestId)).rows[0];
  if(!intent){await client.query('ROLLBACK');res.sendStatus(404);return;}if(intent.completed_at){await client.query('COMMIT');res.status(intent.published_status_id?200:410).json({id:intent.published_status_id});return;}
  if(!intent.encrypted_packet||Date.parse(intent.expires_at)<=Date.now()){await client.query('ROLLBACK');res.status(409).json({message:'Prepare a current encrypted draft first.'});return;}
  const audience=await readStatusAudience(client,auth.userId);if(audience.recipientIds.slice().sort().join(',')!==[...intent.audience_user_ids].sort().join(',')){await client.query('ROLLBACK');res.status(409).json({message:'Status audience changed; open a new composer.'});return;}
  const active=await client.query<{user_id:string;device_id:string}>(`SELECT k.user_id,k.device_id FROM status_e2ee_device_keys k JOIN users u ON u.id=k.user_id WHERE k.user_id=ANY($1::uuid[]) AND u.account_status='active' AND EXISTS(SELECT 1 FROM auth_sessions a WHERE a.user_id=k.user_id AND a.device_id=k.device_id AND a.revoked_at IS NULL AND a.expires_at>NOW()) ORDER BY k.user_id,k.device_id`,[[auth.userId,...audience.recipientIds]]);
  const preparedDevices=(intent.recipient_bundles as Array<{userId:string;deviceId:string}>).map(key=>key.userId+':'+key.deviceId).sort();
  if(active.rows.map(key=>key.user_id+':'+key.device_id).sort().join(',')!==preparedDevices.join(',')){await client.query('ROLLBACK');res.status(409).json({message:'A recipient device changed. Prepare a new encrypted Status draft.'});return;}
  const file=req.file;if(intent.media_type==='text'?!!file:!file||file.size!==intent.media_size+16||file.size>(intent.media_type==='image'?50000016:100000016)){await client.query('ROLLBACK');res.status(400).json({message:'Encrypted media length does not match the prepared draft.'});return;}
  if(file){await assertMediaCapacity(client,auth.userId,file.size);await stageMediaBytes(client,file.path,file.size,uploadedFileSignal(req));}
  const packet=intent.encrypted_packet as z.infer<typeof packetSchema>,envelopes=Object.fromEntries(packet.recipients.map(recipient=>[recipient.userId+':'+recipient.deviceId,recipient.envelope]));
  const values=[auth.userId,auth.deviceId,parsed.data.clientRequestId,intent.audience_user_ids,intent.media_type,packet.encryptedContentB64,envelopes,intent.author_public_identity];
  const sql=`INSERT INTO status_updates_v2(user_id,device_id,client_request_id,audience_user_ids,media_type,encrypted_content,recipient_envelopes,author_public_identity,media_bytes) ${file?'SELECT $1,$2,$3,$4,$5,$6,$7,$8,bytes FROM pg_temp.zequ_upload_payload':'VALUES($1,$2,$3,$4,$5,$6,$7,$8,NULL)'} RETURNING id`;
  const inserted=await client.query<{id:string}>(sql,values);await client.query("UPDATE status_e2ee_intents SET published_status_id=$4,completed_at=NOW(),expires_at=NOW()+INTERVAL '24 hours' WHERE user_id=$1 AND device_id=$2 AND client_request_id=$3",[auth.userId,auth.deviceId,parsed.data.clientRequestId,inserted.rows[0].id]);await client.query('COMMIT');res.status(201).json(inserted.rows[0]);
 }catch{await client.query('ROLLBACK');if(!res.destroyed)res.status(503).json({message:'Could not publish encrypted Status.'});}finally{client.release();await cleanupUploadedFile(req);}
});

routes.get('/status/v2',async(req:AuthenticatedRequest,res)=>{
 const auth=req.auth!;const result=await pool.query(`SELECT s.id,s.user_id AS "userId",p.full_name AS "authorName",${visibleProfilePhoto} AS "authorAvatar",s.media_type AS "mediaType",s.created_at AS "createdAt",s.expires_at AS "expiresAt",s.device_id AS "authorDeviceId",s.client_request_id AS "clientRequestId",s.encrypted_content AS "encryptedContentB64",s.recipient_envelopes->($1::text||':'||$2::text) AS envelope,s.author_public_identity AS "authorPublicIdentity",CASE WHEN s.media_bytes IS NULL THEN NULL ELSE '/api/v1/status/v2/'||s.id||'/media' END AS "mediaUrl",EXISTS(SELECT 1 FROM status_viewers_v2 v WHERE v.status_id=s.id AND v.viewer_user_id=$1) AS viewed,(SELECT count(*)::int FROM status_viewers_v2 v WHERE v.status_id=s.id AND v.viewer_user_id<>s.user_id) AS "viewCount" FROM status_updates_v2 s JOIN user_profiles p ON p.user_id=s.user_id LEFT JOIN user_privacy_settings privacy ON privacy.user_id=p.user_id WHERE ${deviceVisible} ORDER BY s.created_at DESC`,[auth.userId,auth.deviceId]);res.set('Cache-Control','private, no-store').json({statuses:result.rows});
});
routes.get('/status/v2/:id/media',async(req:AuthenticatedRequest,res)=>{
 const id=z.string().uuid().safeParse(req.params.id);if(!id.success){res.sendStatus(404);return;}const auth=req.auth!;
 const result=await pool.query<{size:number}>(`SELECT octet_length(s.media_bytes) AS size FROM status_updates_v2 s WHERE s.id=$3 AND s.media_bytes IS NOT NULL AND ${deviceVisible}`,[auth.userId,auth.deviceId,id.data]);const media=result.rows[0];if(!media){res.sendStatus(404);return;}if(!admitLargeMediaDownload(req,res,media.size))return;
 let start=0,end=media.size-1;const range=req.range(media.size);if(range===-1){res.set('Content-Range',`bytes */${media.size}`).sendStatus(416);return;}if(range&&typeof range!=='number'&&range.type==='bytes'&&range.length===1){({start,end}=range[0]);res.status(206).set('Content-Range',`bytes ${start}-${end}/${media.size}`);}res.type('application/octet-stream').set('Cache-Control','private, no-store').set('Accept-Ranges','bytes');
 const client=await pool.connect();try{await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await streamMediaBytes(req,res,client,'status-v2',id.data,media.size,start,end);await client.query('COMMIT');}catch{await client.query('ROLLBACK').catch(()=>{});if(res.headersSent)res.destroy();else res.sendStatus(503);}finally{client.release();}
});
routes.post('/status/v2/:id/view',async(req:AuthenticatedRequest,res)=>{
 const id=z.string().uuid().safeParse(req.params.id);if(!id.success){res.sendStatus(404);return;}const auth=req.auth!;const result=await pool.query(`WITH allowed AS(SELECT s.id,s.user_id FROM status_updates_v2 s WHERE s.id=$3 AND ${deviceVisible}),inserted AS(INSERT INTO status_viewers_v2(status_id,viewer_user_id) SELECT id,$1 FROM allowed WHERE user_id<>$1 ON CONFLICT DO NOTHING RETURNING status_id) SELECT EXISTS(SELECT 1 FROM allowed) AS allowed,(EXISTS(SELECT 1 FROM inserted) OR EXISTS(SELECT 1 FROM status_viewers_v2 WHERE status_id=$3 AND viewer_user_id=$1)) AS recorded`,[auth.userId,auth.deviceId,id.data]);if(!result.rows[0]?.allowed){res.sendStatus(404);return;}res.json({recorded:result.rows[0].recorded});
});
routes.get('/status/v2/:id/viewers',async(req:AuthenticatedRequest,res)=>{
 const id=z.string().uuid().safeParse(req.params.id),page=z.coerce.number().int().min(0).max(200).safeParse(req.query.page??0);if(!id.success||!page.success){res.sendStatus(404);return;}const auth=req.auth!;const owned=await pool.query('SELECT id FROM status_updates_v2 WHERE id=$1 AND user_id=$2 AND expires_at>NOW()',[id.data,auth.userId]);if(!owned.rowCount){res.sendStatus(404);return;}
 const rows=await pool.query(`SELECT v.viewer_user_id AS "userId",p.full_name AS name,${visibleProfilePhoto} AS "avatarUrl",v.viewed_at AS "viewedAt" FROM status_viewers_v2 v JOIN user_profiles p ON p.user_id=v.viewer_user_id LEFT JOIN user_privacy_settings privacy ON privacy.user_id=p.user_id WHERE v.status_id=$2 AND v.viewer_user_id<>$1 ORDER BY v.viewed_at DESC,v.viewer_user_id LIMIT 50 OFFSET $3`,[auth.userId,id.data,page.data*50]);const total=await pool.query<{n:number}>('SELECT count(*)::int AS n FROM status_viewers_v2 WHERE status_id=$1 AND viewer_user_id<>$2',[id.data,auth.userId]);res.json({viewers:rows.rows,total:total.rows[0].n,page:page.data,hasMore:(page.data+1)*50<total.rows[0].n});
});
routes.delete('/status/v2/:id',async(req:AuthenticatedRequest,res)=>{const id=z.string().uuid().safeParse(req.params.id);if(!id.success){res.sendStatus(404);return;}await pool.query('DELETE FROM status_updates_v2 WHERE id=$1 AND user_id=$2',[id.data,req.auth!.userId]);res.json({deleted:true});});

statusV2Router.use(((error,req,res,next)=>{if(res.headersSent){next(error);return;}res.status(503).json({message:"Encrypted Status is temporarily unavailable."});}) as express.ErrorRequestHandler);
