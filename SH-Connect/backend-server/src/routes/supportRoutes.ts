import {createHash} from 'node:crypto';
import express from 'express';
import {z} from 'zod';
import {requireAuth,type AuthenticatedRequest} from '../middleware/auth.js';
import {TokenBucket} from '../middleware/trafficGuard.js';
import {pool} from '../db/pool.js';
import {deliverSupportMessage} from '../services/supportDelivery.js';
const budget=new TokenBucket(3,1/600,10000);
const requestSchema=z.object({requestId:z.string().uuid(),topic:z.enum(['Bug Report','Feature Idea','Account Help','Privacy']),message:z.string().trim().min(1).max(4000)}).strict();
export function createSupportRouter(deliver=deliverSupportMessage){
 const router=express.Router();
 const work=new Map<string,{at:number;fingerprint:string;promise:Promise<void>}>();
 router.post('/support/requests',requireAuth,async(req:AuthenticatedRequest,res)=>{
  const parsed=requestSchema.safeParse(req.body);if(!parsed.success){res.status(400).json({message:'Choose a topic and write up to 4000 characters.'});return;}
  const owner=req.auth!.userId,key=owner+':'+parsed.data.requestId,fingerprint=createHash('sha256').update(parsed.data.topic+'\n'+parsed.data.message).digest('hex');
  const existing=work.get(key);if(existing&&Date.now()-existing.at<600000){if(existing.fingerprint!==fingerprint){res.status(409).json({message:'Use a new request ID for edited feedback.'});return;}try{await existing.promise;res.json({accepted:true,requestId:parsed.data.requestId});}catch{res.status(503).json({message:'Support delivery is unavailable. Please retry.'});}return;}
  const allowance=budget.take(owner);if(!allowance.allowed){res.set('Retry-After',String(allowance.retryAfter));res.status(429).json({message:'Please wait before sending another support request.'});return;}
  for(const [id,entry]of work)if(Date.now()-entry.at>=600000)work.delete(id);
  if(work.size>=2000){res.status(503).json({message:'Support is busy. Please retry later.'});return;}
  const promise=(async()=>{
   const row=await pool.query('SELECT email,email_verified FROM users WHERE id=$1',[owner]);
   if(!row.rows[0]?.email||!row.rows[0]?.email_verified)throw Object.assign(Error('A verified account email is required.'),{status:403});
   await deliver({id:parsed.data.requestId,topic:parsed.data.topic,message:parsed.data.message,verifiedEmail:row.rows[0].email});
  })();work.set(key,{at:Date.now(),fingerprint,promise});
  try{await promise;res.json({accepted:true,requestId:parsed.data.requestId});}
  catch(e){work.delete(key);res.status((e as {status?:number}).status===403?403:503).json({message:'Support delivery was not confirmed. Your text is kept so you can retry.'});}
 });return router;
}
