import type {RequestHandler} from 'express';
import {MEDIA_TRANSFER_TIMEOUT_MS,ENCRYPTED_MEDIA_MAX_BYTES} from '../services/mediaUploadPolicy.js';
let rejectedDrains=0;
function drainRejectedBody(req:Parameters<RequestHandler>[0],maxBytes:number){
  if(req.complete||req.destroyed)return;
  if(rejectedDrains>=2){req.destroy();return;}rejectedDrains++;
  let bytes=0,finished=false;
  const end=()=>{if(finished)return;finished=true;rejectedDrains--;clearTimeout(timer);req.removeListener('data',read);req.removeListener('end',end);req.removeListener('aborted',end);req.removeListener('close',end);};
  const read=(chunk:Buffer)=>{bytes+=chunk.length;if(bytes>maxBytes)req.destroy();};
  const timer=setTimeout(()=>req.destroy(),10000);timer.unref();
  req.on('data',read);req.once('end',end);req.once('aborted',end);req.once('close',end);req.resume();
}

export const requestDeadline:RequestHandler=(req,res,next)=>{
  const upload=req.method==='POST'&&/^\/api\/v1\/(media\/upload|status(?:\/v2\/publish)?)$/.test(req.path)&&/^multipart\/form-data(?:;|$)/i.test(req.headers['content-type']??'');
  const download=req.method==='GET'&&/^\/api\/v1\/(media\/[a-f0-9-]{36}|status\/(?:v2\/)?[a-f0-9-]{36}\/media)$/i.test(req.path);
  const timer=setTimeout(()=>{req.destroy();res.destroy();},upload||download?MEDIA_TRANSFER_TIMEOUT_MS:120_000);timer.unref();
  res.once('close',()=>clearTimeout(timer));res.once('finish',()=>{clearTimeout(timer);drainRejectedBody(req,upload?ENCRYPTED_MEDIA_MAX_BYTES+32*1024:2*1024*1024+16*1024);});next();
};
