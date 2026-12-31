import 'express-async-errors';
import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,randomFillSync,createHash} from 'node:crypto';
import {once} from 'node:events';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import type {AddressInfo} from 'node:net';
import express from 'express';
import {testPostgres} from './testPostgres.js';
import {activeTemporaryUploads,ENCRYPTED_MEDIA_MAX_BYTES,MEDIA_VIDEO_MAX_BYTES} from '../src/services/mediaUploadPolicy.js';
import {requestDeadline} from '../src/middleware/requestDeadline.js';

async function eventually(check:()=>boolean,description:string){for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setTimeout(r,30));}assert.fail(description);}
async function fixtureFile(path:string,size:number,initial:Buffer){
 const output=createWriteStream(path,{highWaterMark:64*1024}),hash=createHash('sha256');
 const write=async(bytes:Buffer)=>{hash.update(bytes);if(!output.write(bytes))await once(output,'drain');};
 await write(initial);let left=size-initial.length;
 while(left){const bytes=randomFillSync(Buffer.allocUnsafe(Math.min(left,64*1024)));await write(bytes);left-=bytes.length;}output.end();await once(output,'finish');return hash.digest('hex');
}
function postFile(base:string,route:string,token:string|undefined,file:string,size:number,fields:Record<string,string>,extraByte=false){
 return new Promise<{status:number;body:any}>((resolve,reject)=>{
  const boundary='zequ-test-'+randomUUID();let prefix='';for(const[key,value]of Object.entries(fields))prefix+=`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`;
  prefix+=`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="fixture.bin"\r\nContent-Type: application/octet-stream\r\n\r\n`;
  const first=Buffer.from(prefix),last=Buffer.from(`\r\n--${boundary}--\r\n`);let answered=false;
  const req=http.request(base+route,{method:'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'multipart/form-data; boundary='+boundary,'Content-Length':first.length+size+(extraByte?1:0)+last.length}},res=>{answered=true;const chunks:Buffer[]=[];res.on('data',b=>chunks.push(b));res.on('end',()=>{try{resolve({status:res.statusCode!,body:JSON.parse(Buffer.concat(chunks).toString()||'{}')});}catch(error){reject(error);}});res.on('error',reject);});
  const fail=(error:Error)=>{if(!answered)reject(Object.assign(error,{operation:route,fixtureSize:size,extraByte}));};req.on('error',fail);
  void pipeline(Readable.from((async function*(){yield first;yield*createReadStream(file,{highWaterMark:64*1024});if(extraByte)yield Buffer.from([1]);yield last;})()),req).catch(fail);
 });
}
async function download(base:string,route:string,token:string,range?:string){
 return new Promise<{status:number;bytes:number;sha256:string}>( (resolve,reject)=>{const req=http.get(base+route,{headers:{Authorization:'Bearer '+token,...(range?{Range:range}:{})}},res=>{const hash=createHash('sha256');let size=0;res.on('data',chunk=>{size+=chunk.length;hash.update(chunk);});res.on('end',()=>resolve({status:res.statusCode!,bytes:size,sha256:hash.digest('hex')}));res.on('error',reject);});req.on('error',reject);});
}

test('100 MB authenticated uploads/downloads stream through real PostgreSQL with bounded Node memory and unchanged access rules',{timeout:120000},async t=>{
 const native=await testPostgres();process.env.DATABASE_URL=native.connectionString;process.env.NODE_ENV='test';process.env.JWT_ACCESS_SECRET=randomUUID()+randomUUID();
 const {pool}=await import('../src/db/pool.js'),{applySchema}=await import('../src/db/applySchema.js');await applySchema(pool,new URL('../../database/schema.sql',import.meta.url));
 const {issueAccessToken}=await import('../src/middleware/auth.js'),{statusRouter}=await import('../src/routes/statusRoutes.js'),{messagingRouter}=await import('../src/routes/messagingRoutes.js');
 const ids=[randomUUID(),randomUUID(),randomUUID()],tokens:string[]=[];
 for(const[index,id]of ids.entries()){const device=randomUUID();await pool.query('INSERT INTO users(id,phone_e164,phone_sha256,email,username) VALUES($1,$2,$3,$4,$5)',[id,'+1999555000'+index,String(index).repeat(64),`fixture${index}@example.invalid`,'fixture'+index]);await pool.query('INSERT INTO user_profiles(user_id,full_name) VALUES($1,$2)',[id,'Fixture '+index]);await pool.query('INSERT INTO devices(id,user_id) VALUES($1,$2)',[device,id]);await pool.query("INSERT INTO auth_sessions(user_id,device_id,refresh_token_sha256,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '1 day')",[id,device,randomUUID().replace(/-/g,'').repeat(2)]);tokens.push(issueAccessToken(id,device));}
 await pool.query('INSERT INTO user_contacts(owner_user_id,contact_user_id,saved_name,phone_sha256) VALUES($1,$2,$3,$4)',[ids[0],ids[1],'Fixture Friend','1'.repeat(64)]);
 const conversation=(await pool.query("INSERT INTO conversations(type,direct_pair_key) VALUES('direct',$1) RETURNING id",[[ids[0],ids[1]].sort().join(':')])).rows[0].id;
 const app=express();app.use(requestDeadline);app.use(express.json());app.use('/api/v1',statusRouter,messagingRouter);app.use((_error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{if(!res.headersSent)res.status(503).json({message:'Test operation failed.'});else res.destroy();});
 const server=app.listen(0,'127.0.0.1');server.requestTimeout=600000;await once(server,'listening');const base=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
 const root=await mkdtemp(join(tmpdir(),'zequ-large-test-'));t.after(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await pool.end();await native.db.close();await rm(root,{recursive:true,force:true});});
 const original=await readFile(new URL('./fixtures/status.mp4',import.meta.url)),free=Buffer.alloc(8);free.writeUInt32BE(MEDIA_VIDEO_MAX_BYTES-original.length,0);free.write('free',4);
 const video=join(root,'video.mp4'),encrypted=join(root,'opaque.bin');
 const videoHash=await fixtureFile(video,MEDIA_VIDEO_MAX_BYTES,Buffer.concat([original,free]));const encryptedHash=await fixtureFile(encrypted,ENCRYPTED_MEDIA_MAX_BYTES,Buffer.from('opaque fixture bytes'));
 const rssStart=process.memoryUsage().rss;let rssPeak=rssStart;const memory=setInterval(()=>{rssPeak=Math.max(rssPeak,process.memoryUsage().rss);},10);t.after(()=>clearInterval(memory));
 t.diagnostic('Checking exact ciphertext upload boundary');
 let result=await postFile(base,'/api/v1/media/upload',tokens[0],encrypted,ENCRYPTED_MEDIA_MAX_BYTES,{conversationId:conversation});assert.equal(result.status,201,JSON.stringify(result.body));assert.equal(result.body.sizeBytes,ENCRYPTED_MEDIA_MAX_BYTES);const key=result.body.storageKey;
 let received=await download(base,'/api/v1/media/'+key,tokens[1]);assert.equal(received.status,200);assert.equal(received.bytes,ENCRYPTED_MEDIA_MAX_BYTES);assert.equal(received.sha256,encryptedHash);
 await new Promise<void>((resolve,reject)=>{const req=http.get(base+'/api/v1/media/'+key,{headers:{Authorization:'Bearer '+tokens[1]}},res=>{res.once('data',()=>{res.destroy();resolve();});res.on('error',()=>{});});req.on('error',reject);});
 await eventually(()=>pool.idleCount===pool.totalCount,'Download cancellation must release its database transaction/connection');
 const unauthorized=await fetch(base+'/api/v1/media/'+key,{headers:{Authorization:'Bearer '+tokens[2]}});assert.equal(unauthorized.status,404);
 const absent=await fetch(base+'/api/v1/media/'+key);assert.equal(absent.status,401);
 t.diagnostic('Checking exact 100 MB Status upload and authorized byte/range downloads');
 result=await postFile(base,'/api/v1/status',tokens[0],video,MEDIA_VIDEO_MAX_BYTES,{mediaType:'video',textContent:'Fixture caption',expectedAudience:JSON.stringify(['contacts',[]]),clientRequestId:'streq_'+randomUUID()});assert.equal(result.status,201,JSON.stringify(result.body));const statusId=result.body.id;
 received=await download(base,`/api/v1/status/${statusId}/media`,tokens[1]);assert.equal(received.status,200);assert.equal(received.bytes,MEDIA_VIDEO_MAX_BYTES);assert.equal(received.sha256,videoHash);
 const first=original.subarray(0,16);received=await download(base,`/api/v1/status/${statusId}/media`,tokens[1],'bytes=0-15');assert.equal(received.status,206);assert.equal(received.bytes,16);assert.equal(received.sha256,createHash('sha256').update(first).digest('hex'));
 const denied=await fetch(base+`/api/v1/status/${statusId}/media`,{headers:{Authorization:'Bearer '+tokens[2]}});assert.equal(denied.status,404);
 t.diagnostic('Checking oversize rejection and abort/retry admission cleanup');
 result=await postFile(base,'/api/v1/media/upload',tokens[0],encrypted,ENCRYPTED_MEDIA_MAX_BYTES,{conversationId:conversation},true);assert.equal(result.status,413);
 const photo=join(root,'photo.png'),png=Buffer.from('89504e470d0a1a0a','hex');await fixtureFile(photo,50_000_001,png);result=await postFile(base,'/api/v1/status',tokens[0],photo,50_000_001,{mediaType:'image',textContent:'',expectedAudience:JSON.stringify(['contacts',[]]),clientRequestId:'streq_'+randomUUID()});assert.equal(result.status,413);
 const exactPhoto=join(root,'photo-exact.png'),photoHash=await fixtureFile(exactPhoto,50_000_000,png);result=await postFile(base,'/api/v1/status',tokens[0],exactPhoto,50_000_000,{mediaType:'image',textContent:'',expectedAudience:JSON.stringify(['contacts',[]]),clientRequestId:'streq_'+randomUUID()});assert.equal(result.status,201,'Exact 50 MB Status photo remains supported');const photoResult=await download(base,`/api/v1/status/${result.body.id}/media`,tokens[1]);assert.equal(photoResult.bytes,50_000_000);assert.equal(photoResult.sha256,photoHash);
 await eventually(()=>activeTemporaryUploads()===0,'Every completed/rejected request must remove its private temp file');
 const boundary='abort-'+randomUUID(),hold=http.request(base+'/api/v1/media/upload',{method:'POST',headers:{Authorization:'Bearer '+tokens[0],'Content-Type':'multipart/form-data; boundary='+boundary}});hold.on('error',()=>{});hold.write(`--${boundary}\r\nContent-Disposition: form-data; name="conversationId"\r\n\r\n${conversation}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="held.bin"\r\nContent-Type: application/octet-stream\r\n\r\n`);hold.write(Buffer.alloc(128*1024));
 await eventually(()=>activeTemporaryUploads()===1,'The controlled partial upload must be admitted');result=await postFile(base,'/api/v1/media/upload',tokens[1],photo,50_000_001,{conversationId:conversation});assert.equal(result.status,503);hold.destroy();await eventually(()=>activeTemporaryUploads()===0,'Cancelling midway must release file/disk admission');
 const small=join(root,'small.bin');await fixtureFile(small,1024,Buffer.from('retry fixture'));result=await postFile(base,'/api/v1/media/upload',tokens[0],small,1024,{conversationId:conversation});assert.equal(result.status,201,'Upload after cancellation must succeed');
 result=await postFile(base,'/api/v1/media/upload',tokens[0],encrypted,ENCRYPTED_MEDIA_MAX_BYTES,{conversationId:conversation});assert.equal(result.status,503,'Existing per-user storage budget remains enforced for a third 100 MB file');
 await eventually(()=>activeTemporaryUploads()===0,'Quota rejection must clean the completed upload file');
 assert.equal((await pool.query('SELECT COUNT(*)::int AS count FROM encrypted_media')).rows[0].count,2,'Oversize, foreign and aborted attempts must not insert rows');
 clearInterval(memory);rssPeak=Math.max(rssPeak,process.memoryUsage().rss);const delta=rssPeak-rssStart;t.diagnostic(JSON.stringify({plaintextLimit:MEDIA_VIDEO_MAX_BYTES,encryptedLimit:ENCRYPTED_MEDIA_MAX_BYTES,encryptedRoundtripBytes:ENCRYPTED_MEDIA_MAX_BYTES,statusRoundtripBytes:MEDIA_VIDEO_MAX_BYTES,baselineRss:rssStart,peakRss:rssPeak,additionalRss:delta,tempUploadsRemaining:activeTemporaryUploads()}));assert.ok(delta<80*1024*1024,'Streaming server/test HTTP adapters must not accumulate an entire 100 MB file in Node memory');
});
