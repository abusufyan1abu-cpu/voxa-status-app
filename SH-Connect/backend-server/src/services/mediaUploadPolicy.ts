import multer from 'multer';
import type {Request,RequestHandler} from 'express';
import {createWriteStream} from 'node:fs';
import {mkdtemp,rm,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';

export const MEDIA_PHOTO_MAX_BYTES=10_000_000;
export const MEDIA_VIDEO_MAX_BYTES=100_000_000;
export const ENCRYPTED_MEDIA_MAX_BYTES=MEDIA_VIDEO_MAX_BYTES+64;
export const MEDIA_TRANSFER_TIMEOUT_MS=600_000;
type Stage={directory:string;file:string;controller:AbortController;parsing:boolean;cleanOnComplete:boolean;cleanup?:Promise<void>;timer:ReturnType<typeof setTimeout>};
const stages=new WeakMap<Request,Stage>(),active=new Set<Stage>();let preparing=0;
export function activeTemporaryUploads(){return active.size;}
export function uploadedFileSignal(req:Request){return stages.get(req)?.controller.signal;}
export async function cleanupUploadedFile(req:Request){
  const stage=stages.get(req);if(!stage)return;
  if(stage.parsing){stage.cleanOnComplete=true;return;}
  if(!stage.cleanup)stage.cleanup=(async()=>{clearTimeout(stage.timer);try{await rm(stage.directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});active.delete(stage);stages.delete(req);}catch{stage.cleanup=undefined;console.warn('Temporary media cleanup needs retry.');}})();
  await stage.cleanup;
}
const storage:multer.StorageEngine={
  _handleFile(req,file,done){
    const stage=stages.get(req);if(!stage){done(Error('Upload is unavailable.'));return;}
    const output=createWriteStream(stage.file,{flags:'wx',mode:0o600,highWaterMark:64*1024});
    void pipeline(file.stream,output,{signal:stage.controller.signal}).then(()=>done(null,{destination:stage.directory,filename:'payload',path:stage.file,size:output.bytesWritten}),error=>done(error));
  },
  _removeFile(req,_file,done){const file=stages.get(req)?.file;if(!file){done(null);return;}void unlink(file).then(()=>done(null),error=>done((error as NodeJS.ErrnoException).code==='ENOENT'?null:error));},
};

/** One private, bounded disk file; file bytes are never accumulated in a JS Buffer. */
export function mediaUploadParser(encrypted:boolean,photoMaxBytes=MEDIA_PHOTO_MAX_BYTES):RequestHandler{
  const max=encrypted?ENCRYPTED_MEDIA_MAX_BYTES:MEDIA_VIDEO_MAX_BYTES;
  const sizeMessage=`Maximum video size is 100 MB; maximum photo size is ${photoMaxBytes/1_000_000} MB.`;
  const parse=multer({storage,limits:{fileSize:max+1,files:1,fields:encrypted?1:4,parts:encrypted?2:5,fieldSize:4096}}).single('file');
  return(req,res,next)=>{void(async()=>{
    if(!req.is('multipart/form-data')){next();return;}
    // Retain an independent hard disk budget while an aborted handler is unwinding.
    if(active.size+preparing>=2){res.status(503).json({message:'Media storage is busy. Retry shortly.'});return;}
    const length=Number(req.headers['content-length']);
    if(Number.isFinite(length)&&length>max+32*1024){res.status(413).json({message:sizeMessage});return;}
    preparing++;let directory:string;try{directory=await mkdtemp(join(tmpdir(),'zequ-media-'));}finally{preparing--;}
    if(req.aborted||res.destroyed){await rm(directory,{recursive:true,force:true});return;}
    const controller=new AbortController();
    const stage:Stage={directory,file:join(directory,'payload'),controller,parsing:true,cleanOnComplete:false,timer:setTimeout(()=>{controller.abort();req.destroy();},MEDIA_TRANSFER_TIMEOUT_MS)};
    stage.timer.unref();stages.set(req,stage);active.add(stage);
    const abort=()=>{controller.abort();stage.parsing=false;void cleanupUploadedFile(req);};
    req.once('aborted',abort);res.once('close',()=>{if(!res.writableFinished)abort();else void cleanupUploadedFile(req);});res.once('finish',()=>{void cleanupUploadedFile(req);});
    if(req.aborted||res.destroyed)controller.abort();
    parse(req,res,error=>{void(async()=>{
      stage.parsing=false;req.removeListener('aborted',abort);
      const oversized=req.file&&req.file.size>max;
      if(error||oversized||controller.signal.aborted){await cleanupUploadedFile(req);if(res.destroyed)return;const tooLarge=oversized||error instanceof multer.MulterError&&error.code==='LIMIT_FILE_SIZE';res.status(tooLarge?413:400).json({message:tooLarge?sizeMessage:'Choose one supported file and try again.'});return;}
      if(stage.cleanOnComplete){await cleanupUploadedFile(req);return;}
      next();
    })().catch(next);});
  })().catch(next);};
}
