import {Worker} from 'node:worker_threads';

export const STATUS_PHOTO_MAX_BYTES=50_000_000;
export const STATUS_VIDEO_MAX_BYTES=100_000_000;
export const STATUS_VIDEO_MAX_DURATION_MS=30_000;
export class StatusMediaError extends Error{
 constructor(message:string,readonly status:number){super(message);}
}
export function checkStatusMediaSize(kind:'image'|'video',bytes:number):void{
 const maximum=kind==='image'?STATUS_PHOTO_MAX_BYTES:STATUS_VIDEO_MAX_BYTES;
 if(!Number.isSafeInteger(bytes)||bytes<=0)throw new StatusMediaError('Selected status file is empty or invalid.',400);
 if(bytes>maximum)throw new StatusMediaError(kind==='image'?'Maximum Status photo size is 50 MB.':'Maximum Status video size is 100 MB.',413);
}
export function checkedVideoDuration(value:unknown):number{
 if(!value||typeof value!=='object')throw new StatusMediaError('Could not verify Status video duration. Choose another MP4.',400);
 const record=value as {hasVideo?:unknown;durations?:unknown};
 if(record.hasVideo!==true||!Array.isArray(record.durations)||!record.durations.length||record.durations.length>18||record.durations.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<=0))throw new StatusMediaError('Could not verify Status video duration. Choose another MP4.',400);
 const duration=Math.max(...record.durations)*1000;
 if(duration>STATUS_VIDEO_MAX_DURATION_MS)throw new StatusMediaError('Maximum Status video duration is 30 seconds. Trim the video before sending.',400);
 return duration;
}
let probing=false;
/** Actual local MP4 metadata, isolated from the API event loop and bounded in time/memory. */
export async function inspectStatusVideo(file:string,signal?:AbortSignal):Promise<number>{
 if(signal?.aborted)throw new StatusMediaError('Status upload was cancelled.',400);
 if(probing)throw new StatusMediaError('Another Status video is being checked. Retry shortly.',503);
 probing=true;
 const workerUrl=new URL(import.meta.url.endsWith('.ts')?'../../dist/services/statusMediaProbeWorker.js':'./statusMediaProbeWorker.js',import.meta.url);
 let worker:Worker|undefined;
 try{
  worker=new Worker(workerUrl,{workerData:{file},resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:16,stackSizeMb:4}});
  return await new Promise<number>((resolve,reject)=>{
   let settled=false;
   const finish=(error?:Error,result?:number)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);if(error)reject(error);else resolve(result!);};
   const abort=()=>finish(new StatusMediaError('Status upload was cancelled.',400));
   const timer=setTimeout(()=>finish(new StatusMediaError('Status video check timed out. Try a simpler MP4.',400)),10_000);
   worker!.once('message',value=>{try{finish(undefined,checkedVideoDuration(value));}catch(error){finish(error as Error);}});
   worker!.once('error',()=>finish(new StatusMediaError('Could not verify Status video duration. Choose another MP4.',400)));
   worker!.once('exit',()=>{if(!settled)finish(new StatusMediaError('Could not verify Status video duration. Choose another MP4.',400));});
   signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  });
 }finally{try{await worker?.terminate();}finally{probing=false;}}
}
