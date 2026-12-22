import {safeRoute} from '../middleware/safeRoute.js';
import express from 'express';
import {z} from 'zod';
import {pool} from '../db/pool.js';
import type {AuthenticatedRequest} from '../middleware/auth.js';
import {conversationAccess} from '../services/conversationAccess.js';
export const groupToolsRouter=express.Router();
const uuid=z.string().uuid();

groupToolsRouter.get('/conversations/:id/options',safeRoute(async(req,res)=>{
  if(!uuid.safeParse(req.params.id).success){res.status(400).json({message:'Invalid chat.'});return;}
  const access=await conversationAccess(req.auth!.userId,req.params.id);
  if(!access){res.status(403).json({message:'Chat membership required.'});return;}
  const result=await pool.query(`SELECT muted_until AS "mutedUntil",save_to_photos AS "saveToPhotos",cleared_before AS "clearedBefore"
    FROM conversation_user_settings WHERE conversation_id=$1 AND user_id=$2`,[req.params.id,req.auth!.userId]);
  res.json({...{mutedUntil:null,saveToPhotos:'default',clearedBefore:null},...result.rows[0],restricted:Boolean(access.restricted_chat)});
}));
groupToolsRouter.put('/conversations/:id/options',safeRoute(async(req,res)=>{
  const data=z.object({mutedUntil:z.string().datetime().nullable().optional(),saveToPhotos:z.enum(['default','always','never']).optional()}).safeParse(req.body);
  if(!data.success||!uuid.safeParse(req.params.id).success){res.status(400).json({message:'Invalid chat options.'});return;}
  const access=await conversationAccess(req.auth!.userId,req.params.id);
  if(!access){res.status(403).json({message:'Chat membership required.'});return;}
  if(access.restricted_chat&&data.data.saveToPhotos==='always'){res.status(403).json({message:'Restricted chat prevents automatic gallery saving.'});return;}
  await pool.query(`INSERT INTO conversation_user_settings(user_id,conversation_id,muted_until,save_to_photos)
    VALUES($1,$2,$3,COALESCE($4,'default')) ON CONFLICT(user_id,conversation_id) DO UPDATE SET
    muted_until=CASE WHEN $5 THEN $3::timestamptz ELSE conversation_user_settings.muted_until END,
    save_to_photos=COALESCE($4,conversation_user_settings.save_to_photos),updated_at=NOW()`,
    [req.auth!.userId,req.params.id,data.data.mutedUntil??null,data.data.saveToPhotos??null,'mutedUntil' in data.data]);
  res.json({updated:true});
}));
groupToolsRouter.post('/conversations/:id/clear',safeRoute(async(req,res)=>{
  if(req.body?.confirmClear!==true||!uuid.safeParse(req.params.id).success){res.status(400).json({message:'Confirm clearing this chat.'});return;}
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    if(!await conversationAccess(req.auth!.userId,req.params.id,client)){await client.query('ROLLBACK');res.status(403).json({message:'Chat membership required.'});return;}
    const cleared=await client.query(`INSERT INTO conversation_user_settings(user_id,conversation_id,cleared_before)
      VALUES($1,$2,NOW()) ON CONFLICT(user_id,conversation_id) DO UPDATE SET cleared_before=NOW()
      RETURNING cleared_before AS "clearedBefore"`,[req.auth!.userId,req.params.id]);
    await client.query(`UPDATE message_delivery_receipts r SET read_at=COALESCE(read_at,NOW()) FROM messages m
      WHERE r.message_id=m.id AND r.recipient_user_id=$1 AND m.conversation_id=$2 AND m.created_at<=$3`,
      [req.auth!.userId,req.params.id,cleared.rows[0].clearedBefore]);
    await client.query('COMMIT');res.json(cleared.rows[0]);
  }catch{await client.query('ROLLBACK');res.status(503).json({message:'Chat was not cleared. Please retry.'});}finally{client.release();}
}));
groupToolsRouter.post('/groups/:id/report',safeRoute(async(req,res)=>{
  const data=z.object({reason:z.enum(['spam','scam','harassment','inappropriate','other']),detail:z.string().trim().max(2000).default('')}).safeParse(req.body);
  if(!data.success||!uuid.safeParse(req.params.id).success){res.status(400).json({message:'Choose a report reason.'});return;}
  const group=await pool.query(`SELECT g.name FROM groups g JOIN group_members m ON m.group_id=g.id WHERE g.id=$1 AND m.user_id=$2`,[req.params.id,req.auth!.userId]);
  if(!group.rowCount){res.status(403).json({message:'Only group members can report this group.'});return;}
  const report=await pool.query(`INSERT INTO group_reports(group_id,group_name,reporter_user_id,reason,detail)
    VALUES($1,$2,$3,$4,$5) RETURNING id,status`,[req.params.id,group.rows[0].name,req.auth!.userId,data.data.reason,data.data.detail]);
  res.status(201).json(report.rows[0]);
}));
groupToolsRouter.put('/groups/:id/member-tag',safeRoute(async(req,res)=>{
  const data=z.object({tag:z.string().trim().max(40)}).safeParse(req.body);
  if(!data.success||!uuid.safeParse(req.params.id).success){res.status(400).json({message:'Use a member tag up to 40 characters.'});return;}
  const result=await pool.query('UPDATE group_members SET member_tag=$3 WHERE group_id=$1 AND user_id=$2 RETURNING member_tag',[req.params.id,req.auth!.userId,data.data.tag]);
  if(!result.rowCount){res.status(403).json({message:'Group membership required.'});return;}
  res.json({tag:result.rows[0].member_tag});
}));
