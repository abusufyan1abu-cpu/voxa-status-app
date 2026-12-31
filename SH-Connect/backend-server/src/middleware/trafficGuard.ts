import type {RequestHandler,Response} from 'express';
import type {IncomingMessage} from 'node:http';
import {isIP} from 'node:net';
import type {AuthenticatedRequest} from './auth.js';

type Entry={tokens:number;updated:number};
/** A bounded, refillable bucket. Refusing new keys at capacity avoids an attacker growing the map indefinitely. */
export class TokenBucket{
  private entries=new Map<string,Entry>();private swept=0;
  constructor(readonly capacity:number,readonly refillPerSecond:number,readonly maxKeys=10000,private clock=Date.now){}
  take(key:string,cost=1):{allowed:boolean;retryAfter:number}{
    const now=this.clock();
    if(now-this.swept>30000){for(const [id,entry]of this.entries)if(now-entry.updated>900000)this.entries.delete(id);this.swept=now;}
    if(!Number.isFinite(cost)||cost<=0||cost>this.capacity)return{allowed:false,retryAfter:60};
    let entry=this.entries.get(key);
    if(!entry){if(this.entries.size>=this.maxKeys)return{allowed:false,retryAfter:60};entry={tokens:this.capacity,updated:now};this.entries.set(key,entry);}
    entry.tokens=Math.min(this.capacity,entry.tokens+Math.max(0,now-entry.updated)*this.refillPerSecond/1000);entry.updated=now;
    if(entry.tokens<cost)return{allowed:false,retryAfter:Math.max(1,Math.ceil((cost-entry.tokens)/this.refillPerSecond))};
    entry.tokens-=cost;return{allowed:true,retryAfter:0};
  }
  get size(){return this.entries.size;}
}
export class WorkSlots{
  private active=0;private keys=new Map<string,number>();
  constructor(readonly limit:number,readonly perKey=limit){}
  enter(key:string):(()=>void)|null{
    const count=this.keys.get(key)??0;if(this.active>=this.limit||count>=this.perKey)return null;
    this.active++;this.keys.set(key,count+1);let released=false;
    return()=>{if(released)return;released=true;this.active--;const left=(this.keys.get(key)??1)-1;if(left)this.keys.set(key,left);else this.keys.delete(key);};
  }
  get count(){return this.active;}
}
const networkKey=(value:string)=>value.startsWith('::ffff:')?value.slice(7):value.slice(0,64);
export function socketClientAddress(req:IncomingMessage){
  // Render is the trusted last hop. Do not accept a caller's forwarded IP on a direct local server.
  const forwarded=process.env.RENDER==='true'?req.headers['x-forwarded-for']:undefined;
  const last=typeof forwarded==='string'?forwarded.split(',').at(-1)?.trim():undefined;
  return networkKey(last&&isIP(last)?last:req.socket.remoteAddress??'unknown');
}
export function limitResponse(res:Response,retryAfter:number,busy=false){
  res.setHeader('Retry-After',String(retryAfter));
  res.status(busy?503:429).json({code:busy?'SERVER_BUSY':'RATE_LIMITED',message:busy?'VOXA is busy. Please retry shortly.':'Too many requests. Please wait before trying again.',retryAfterSeconds:retryAfter});
}
export function ingressGuard(bucket=new TokenBucket(180,8),slots=new WorkSlots(16)):RequestHandler{
  return(req,res,next)=>{
    const result=bucket.take(networkKey(req.ip??req.socket.remoteAddress??'unknown'));
    if(!result.allowed){limitResponse(res,result.retryAfter);return;}
    const release=slots.enter('http');if(!release){limitResponse(res,2,true);return;}
    res.once('finish',release);res.once('close',release);next();
  };
}
const accounts=new TokenBucket(160,8);
const checked=new WeakSet<object>();
export function authenticatedTraffic(req:AuthenticatedRequest,res:Response){
  if(checked.has(req))return true;
  const result=accounts.take(req.auth!.userId);
  if(!result.allowed){limitResponse(res,result.retryAfter);return false;}
  checked.add(req);return true;
}
const uploads=new WorkSlots(1,1),downloads=new WorkSlots(2,1),broadcasts=new WorkSlots(2,1),batchBudget=new TokenBucket(1024,8);
export const uploadGuard:RequestHandler=(req:AuthenticatedRequest,res,next)=>{
  const release=uploads.enter(req.auth?.userId??req.ip??'unknown');
  if(!release){limitResponse(res,3,true);return;}
  res.once('finish',release);res.once('close',release);next();
};
export function admitLargeMediaDownload(req:AuthenticatedRequest,res:Response,size:number){
  // Preserve existing concurrent photo/thumbnail preloads; reserve long transfers only.
  if(size<=20*1024*1024)return true;
  const release=downloads.enter(req.auth?.userId??req.ip??'unknown');if(!release){limitResponse(res,3,true);return false;}
  res.once('finish',release);res.once('close',release);return true;
}
export const broadcastGuard:RequestHandler=(req:AuthenticatedRequest,res,next)=>{
  const count=Array.isArray(req.body?.messages)?req.body.messages.length:1;
  const result=batchBudget.take(req.auth!.userId,Math.max(1,count));
  if(!result.allowed){limitResponse(res,result.retryAfter);return;}
  const release=broadcasts.enter(req.auth!.userId);if(!release){limitResponse(res,3,true);return;}
  res.once('finish',release);res.once('close',release);next();
};
export const handshakeBudget=new TokenBucket(24,0.5);
export const socketEventBudget=new TokenBucket(1200,60);
export const socketByteBudget=new TokenBucket(256,16);
export const globalSocketBudget=new TokenBucket(500,100,1);
export const globalSocketByteBudget=new TokenBucket(512,64,1);
export const messageWork=new WorkSlots(4,2);
export const receiptWork=new WorkSlots(32,8);
export const callOfferBudget=new TokenBucket(6,0.1);
