import express from 'express';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool} from '../db/pool.js';
import {safeRoute} from '../middleware/safeRoute.js';
import {sendPushNotificationToUser} from '../services/pushService.js';
import {callOfferBudget,limitResponse} from '../middleware/trafficGuard.js';
export const groupCallRouter=express.Router();
const uuid=z.string().uuid();
const LIMIT=8;
async function room(id:string,user:string,db:PoolClient|typeof pool=pool){
  if(!uuid.safeParse(id).success)return null;
  const result=await db.query(`SELECT c.*,g.name AS "groupName",g.allow_calls AS "allowCalls",
    p.state AS "participantState",c.caller_user_id=$2 AS "isHost" FROM group_calls c
    JOIN groups g ON g.id=c.group_id JOIN group_members m ON m.group_id=c.group_id AND m.user_id=$2
    LEFT JOIN group_call_participants p ON p.call_id=c.id AND p.user_id=$2 WHERE c.id=$1`,[id,user]);
  return result.rows[0]??null;
}
async function participants(id:string){
  const result=await pool.query(`SELECT p.user_id AS "userId",u.full_name AS name,u.avatar_url AS avatar,
    p.state,p.muted,p.video_enabled AS "videoEnabled",p.joined_at AS "joinedAt",p.last_seen_at AS "lastSeenAt"
    FROM group_call_participants p JOIN user_profiles u ON u.user_id=p.user_id JOIN group_calls c ON c.id=p.call_id
    JOIN group_members m ON m.group_id=c.group_id AND m.user_id=p.user_id WHERE p.call_id=$1 ORDER BY p.joined_at NULLS LAST,p.user_id`,[id]);
  return result.rows;
}
async function announce(req:express.Request,id:string,event:Record<string,unknown>){
  const recipients=await pool.query('SELECT user_id FROM group_call_participants WHERE call_id=$1',[id]);
  for(const item of recipients.rows)req.app.get('io')?.to('user:'+item.user_id).emit('group-call:event',{callId:id,...event});
}
groupCallRouter.get('/group-calls/incoming',safeRoute(async(req,res)=>{
  const result=await pool.query(`SELECT c.id AS "callId",c.group_id AS "groupId",g.name AS "groupName",c.call_type AS "callType"
    FROM group_calls c JOIN groups g ON g.id=c.group_id JOIN group_members m ON m.group_id=g.id AND m.user_id=$1
    JOIN group_call_participants p ON p.call_id=c.id AND p.user_id=$1
    WHERE c.state='active' AND g.allow_calls AND p.state='invited' AND p.last_seen_at>NOW()-INTERVAL '60 seconds' ORDER BY c.started_at DESC`,[req.auth!.userId]);
  res.json({calls:result.rows});
}));
groupCallRouter.get('/group-calls/history',safeRoute(async(req,res)=>{
  const result=await pool.query(`SELECT c.id AS "callId",c.group_id AS "groupId",g.name AS "groupName",g.avatar_url AS "groupAvatar",
    c.call_type AS "callType",c.started_at AS "startedAt",c.ended_at AS "endedAt",c.state,
    CASE WHEN c.caller_user_id=$1 THEN 'outgoing' ELSE 'incoming' END AS direction,
    CASE WHEN p.joined_at IS NOT NULL THEN 'answered' WHEN p.state='declined' THEN 'rejected' ELSE 'missed' END AS outcome,
    CASE WHEN p.joined_at IS NULL THEN 0 ELSE GREATEST(0,EXTRACT(EPOCH FROM(COALESCE(p.left_at,c.ended_at,NOW())-p.joined_at))::int) END AS "durationSeconds",
    ARRAY(SELECT user_id FROM group_call_participants x WHERE x.call_id=c.id AND x.user_id<>$1) AS "participantIds"
    FROM group_calls c JOIN groups g ON g.id=c.group_id JOIN group_call_participants p ON p.call_id=c.id AND p.user_id=$1
    WHERE NOT p.history_hidden ORDER BY c.started_at DESC LIMIT 200`,[req.auth!.userId]);res.json({calls:result.rows});
}));
groupCallRouter.delete('/group-calls/history',safeRoute(async(req,res)=>{
  await pool.query('UPDATE group_call_participants SET history_hidden=TRUE WHERE user_id=$1',[req.auth!.userId]);res.json({cleared:true});
}));
groupCallRouter.get('/groups/:id/calls/active',safeRoute(async(req,res)=>{
  if(!uuid.safeParse(req.params.id).success){res.status(400).json({message:'Invalid group.'});return;}
  const result=await pool.query(`SELECT c.id AS "callId",c.call_type AS "callType" FROM group_calls c
    JOIN group_members m ON m.group_id=c.group_id AND m.user_id=$2 WHERE c.group_id=$1 AND c.state='active'`,[req.params.id,req.auth!.userId]);
  res.json({call:result.rows[0]??null,participantLimit:LIMIT});
}));
groupCallRouter.post('/groups/:id/calls',safeRoute(async(req,res)=>{
  const parsed=z.object({callType:z.enum(['audio','video']),recipientIds:z.array(uuid).min(1).max(LIMIT-1)}).safeParse(req.body);
  if(!parsed.success||!uuid.safeParse(req.params.id).success){res.status(400).json({message:'Select 1–7 group members for this call.'});return;}
  const budget=callOfferBudget.take(req.auth!.userId);if(!budget.allowed){limitResponse(res,budget.retryAfter);return;}
  const client=await pool.connect();let callId='';let targets:string[]=[];
  try{
    await client.query('BEGIN');
    const group=await client.query(`SELECT g.* FROM groups g JOIN group_members m ON m.group_id=g.id AND m.user_id=$2 WHERE g.id=$1 FOR UPDATE OF g`,[req.params.id,req.auth!.userId]);
    if(!group.rowCount||!group.rows[0].allow_calls){await client.query('ROLLBACK');res.status(403).json({message:'Group calls are not allowed here.'});return;}
    const existing=await client.query("SELECT id FROM group_calls WHERE group_id=$1 AND state='active'",[req.params.id]);
    if(existing.rowCount){await client.query('COMMIT');res.json({callId:existing.rows[0].id,existing:true});return;}
    const eligible=await client.query(`SELECT m.user_id FROM group_members m JOIN users u ON u.id=m.user_id
      LEFT JOIN user_privacy_settings privacy ON privacy.user_id=u.id
      WHERE m.group_id=$1 AND m.user_id=ANY($2::uuid[]) AND m.user_id<>$3 AND u.account_status='active'
      AND (NOT COALESCE(privacy.calls_contacts_only,FALSE) OR EXISTS(SELECT 1 FROM user_contacts WHERE owner_user_id=m.user_id AND contact_user_id=$3))
      AND NOT EXISTS(SELECT 1 FROM blocked_users b WHERE (b.blocker_user_id=$3 AND b.blocked_user_id=m.user_id) OR(b.blocker_user_id=m.user_id AND b.blocked_user_id=$3))`,
      [req.params.id,[...new Set(parsed.data.recipientIds)],req.auth!.userId]);
    targets=eligible.rows.map(item=>item.user_id);
    if(!targets.length){await client.query('ROLLBACK');res.status(409).json({message:'No selected group members can receive this call.'});return;}
    const created=await client.query('INSERT INTO group_calls(group_id,caller_user_id,call_type) VALUES($1,$2,$3) RETURNING id',[req.params.id,req.auth!.userId,parsed.data.callType]);callId=created.rows[0].id;
    await client.query("INSERT INTO group_call_participants(call_id,user_id,state,joined_at,video_enabled) VALUES($1,$2,'joined',NOW(),$3)",[callId,req.auth!.userId,parsed.data.callType==='video']);
    for(const target of targets)await client.query("INSERT INTO group_call_participants(call_id,user_id,state) VALUES($1,$2,'invited')",[callId,target]);
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  await announce(req,callId,{type:'invite',groupId:req.params.id,callType:parsed.data.callType});
  for(const target of targets)void sendPushNotificationToUser(target,'VOXA group call','Tap to answer your group call',{type:'group-call',callId,groupId:req.params.id}).catch(()=>{});
  res.status(201).json({callId,invited:targets.length,participantLimit:LIMIT});
}));
groupCallRouter.get('/group-calls/:id',safeRoute(async(req,res)=>{
  const found=await room(req.params.id,req.auth!.userId);if(!found){res.status(403).json({message:'Group membership required.'});return;}
  res.json({call:found,participants:await participants(req.params.id),participantLimit:LIMIT});
}));
groupCallRouter.post('/group-calls/:id/join',safeRoute(async(req,res)=>{
  const client=await pool.connect();
  try{
    await client.query('BEGIN');const found=await room(req.params.id,req.auth!.userId,client);
    if(!found||found.state!=='active'||!found.allowCalls){await client.query('ROLLBACK');res.status(403).json({message:'This group call is unavailable.'});return;}
    const locked=await client.query('SELECT state FROM group_calls WHERE id=$1 FOR UPDATE',[req.params.id]);
    if(locked.rows[0]?.state!=='active'){await client.query('ROLLBACK');res.status(409).json({message:'This group call has ended.'});return;}
    const count=await client.query("SELECT COUNT(*)::int AS total FROM group_call_participants WHERE call_id=$1 AND state='joined' AND user_id<>$2",[req.params.id,req.auth!.userId]);
    if(count.rows[0].total>=LIMIT){await client.query('ROLLBACK');res.status(409).json({message:'This call already has 8 participants.'});return;}
    const blocked=await client.query(`SELECT 1 FROM group_call_participants p JOIN blocked_users b
      ON (b.blocker_user_id=$2 AND b.blocked_user_id=p.user_id) OR(b.blocker_user_id=p.user_id AND b.blocked_user_id=$2)
      WHERE p.call_id=$1 AND p.state='joined'`,[req.params.id,req.auth!.userId]);
    if(blocked.rowCount){await client.query('ROLLBACK');res.status(403).json({message:'This call is unavailable due to contact privacy.'});return;}
    await client.query(`INSERT INTO group_call_participants(call_id,user_id,state,joined_at,video_enabled) VALUES($1,$2,'joined',NOW(),$3)
      ON CONFLICT(call_id,user_id) DO UPDATE SET state='joined',joined_at=COALESCE(group_call_participants.joined_at,NOW()),left_at=NULL,last_seen_at=NOW()`,[req.params.id,req.auth!.userId,found.call_type==='video']);
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  await announce(req,req.params.id,{type:'participants'});res.json({joined:true});
}));
groupCallRouter.post('/group-calls/:id/heartbeat',safeRoute(async(req,res)=>{
  const data=z.object({muted:z.boolean(),videoEnabled:z.boolean()}).safeParse(req.body);
  const found=await room(req.params.id,req.auth!.userId);
  if(!data.success||!found||found.state!=='active'||found.participantState!=='joined'){res.status(409).json({message:'Call is no longer active.'});return;}
  await pool.query("UPDATE group_call_participants SET last_seen_at=NOW(),muted=$3,video_enabled=$4 WHERE call_id=$1 AND user_id=$2 AND state='joined'",[req.params.id,req.auth!.userId,data.data.muted,data.data.videoEnabled]);
  res.json({active:true});
}));
groupCallRouter.post('/group-calls/:id/leave',safeRoute(async(req,res)=>{
  const found=await room(req.params.id,req.auth!.userId);if(!found){res.status(403).json({message:'Group membership required.'});return;}
  await pool.query("UPDATE group_call_participants SET state=CASE WHEN state='invited' THEN 'declined' ELSE 'left' END,left_at=NOW() WHERE call_id=$1 AND user_id=$2",[req.params.id,req.auth!.userId]);
  await pool.query("UPDATE group_calls SET state='ended',ended_at=NOW() WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM group_call_participants WHERE call_id=$1 AND state='joined')",[req.params.id]);
  const current=await room(req.params.id,req.auth!.userId);
  if(current?.state==='ended'){
    const invited=await pool.query("SELECT user_id FROM group_call_participants WHERE call_id=$1 AND state='invited'",[req.params.id]);
    for(const target of invited.rows)void sendPushNotificationToUser(target.user_id,'VOXA','Group call ended',{type:'call-cancel',callId:req.params.id}).catch(()=>{});
  }
  await announce(req,req.params.id,{type:'participants'});res.json({left:true});
}));
groupCallRouter.post('/group-calls/:id/signal',safeRoute(async(req,res)=>{
  const data=z.object({targetUserId:uuid,type:z.enum(['offer','answer','ice']),sdp:z.object({type:z.enum(['offer','answer']),sdp:z.string().max(100000)}).optional(),candidate:z.record(z.string(),z.unknown()).optional()}).safeParse(req.body);
  const found=await room(req.params.id,req.auth!.userId);
  if(!data.success||!found||found.state!=='active'||found.participantState!=='joined'){res.status(403).json({message:'Join this call before signaling.'});return;}
  const peer=await room(req.params.id,data.data.targetUserId);
  if(!peer||peer.participantState!=='joined'){res.status(403).json({message:'The other participant has left.'});return;}
  if(JSON.stringify(data.data).length>110000||(data.data.type!=='ice'&&!data.data.sdp)||(data.data.type==='ice'&&!data.data.candidate)){res.status(400).json({message:'Invalid call signal.'});return;}
  const result=await pool.query('INSERT INTO group_call_signals(call_id,from_user_id,to_user_id,payload) VALUES($1,$2,$3,$4::jsonb) RETURNING id',[req.params.id,req.auth!.userId,data.data.targetUserId,JSON.stringify(data.data)]);
  req.app.get('io')?.to('user:'+data.data.targetUserId).emit('group-call:event',{type:'signal',callId:req.params.id,id:String(result.rows[0].id),fromUserId:req.auth!.userId,signal:data.data});
  res.json({accepted:true,id:String(result.rows[0].id)});
}));
groupCallRouter.get('/group-calls/:id/signals',safeRoute(async(req,res)=>{
  const found=await room(req.params.id,req.auth!.userId);
  if(!found||found.participantState!=='joined'){res.status(403).json({message:'Join this call first.'});return;}
  const after=typeof req.query.after==='string'&&/^\d{1,18}$/.test(req.query.after)?req.query.after:'0';
  const result=await pool.query(`SELECT id::text,from_user_id AS "fromUserId",payload AS signal FROM group_call_signals
    WHERE call_id=$1 AND to_user_id=$2 AND id>$3::bigint AND expires_at>NOW() ORDER BY id LIMIT 100`,[req.params.id,req.auth!.userId,after]);res.json({signals:result.rows});
}));
