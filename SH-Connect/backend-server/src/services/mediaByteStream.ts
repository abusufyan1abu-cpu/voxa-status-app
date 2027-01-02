import {createReadStream} from 'node:fs';
import {open,stat} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {once} from 'node:events';
import {from as copyFrom} from 'pg-copy-streams';
import type {PoolClient} from 'pg';
import type {Request,Response} from 'express';
import {MEDIA_TRANSFER_TIMEOUT_MS} from './mediaUploadPolicy.js';

export async function fileSignature(path:string){const file=await open(path,'r');try{const bytes=Buffer.alloc(16);const read=await file.read(bytes,0,16,0);return bytes.subarray(0,read.bytesRead);}finally{await file.close();}}

/** PostgreSQL's documented binary COPY format, one bytea field, unchanged media schema. */
export async function stageMediaBytes(client:PoolClient,path:string,size:number,signal?:AbortSignal){
  if(!Number.isSafeInteger(size)||size<1||(await stat(path)).size!==size)throw Error('Upload size changed.');
  if(signal?.aborted)throw Error('Upload cancelled.');
  await client.query('CREATE TEMP TABLE zequ_upload_payload(bytes bytea NOT NULL) ON COMMIT DROP');
  const header=Buffer.alloc(25);Buffer.from('PGCOPY\n\xff\r\n\0','binary').copy(header);header.writeInt16BE(1,19);header.writeInt32BE(size,21);
  const source=Readable.from((async function*(){yield header;yield* createReadStream(path,{highWaterMark:64*1024,signal});yield Buffer.from([255,255]);})());
  const target=client.query(copyFrom('COPY pg_temp.zequ_upload_payload(bytes) FROM STDIN WITH (FORMAT binary)'));
  await pipeline(source,target,{signal});
  if(signal?.aborted)throw Error('Upload cancelled.');
}

/** Fetch bytea slices with client backpressure; never return a 100 MB row to Node. */
export async function streamMediaBytes(req:Request,res:Response,client:PoolClient,kind:'chat'|'status'|'status-v2',id:string,size:number,start=0,end=size-1){
  const column=kind==='chat'?'ciphertext':kind==='status-v2'?'media_bytes':'status_media_bytes',table=kind==='chat'?'encrypted_media':kind==='status-v2'?'status_updates_v2':'status_updates';
  const stop=new AbortController(),onClose=()=>{if(!res.writableFinished)stop.abort();};
  res.once('close',onClose);const timer=setTimeout(()=>{stop.abort();res.destroy();},MEDIA_TRANSFER_TIMEOUT_MS);timer.unref();
  try{
    res.set('Content-Length',String(end-start+1));
    for(let offset=start;offset<=end;){
      if(stop.signal.aborted||req.aborted||res.destroyed)throw Error('Download cancelled.');
      const length=Math.min(256*1024,end-offset+1);
      // Keep the established driver's bytea decoding; binary row decoding in
      // this dependency chain is incomplete. Only this bounded slice is read.
      const result=await client.query<{bytes:Buffer}>(`SELECT substring(${column} FROM $2::int FOR $3::int) AS bytes FROM ${table} WHERE id=$1`,[id,offset+1,length]);
      const bytes=result.rows[0]?.bytes;if(!bytes||bytes.length!==length)throw Error('Media became unavailable.');
      if(!res.write(bytes))await once(res,'drain',{signal:stop.signal});offset+=bytes.length;
    }
    res.end();
  }finally{clearTimeout(timer);res.removeListener('close',onClose);}
}
