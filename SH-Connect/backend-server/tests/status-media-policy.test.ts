import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkStatusMediaSize,checkedVideoDuration,inspectStatusVideo} from '../src/services/statusMediaPolicy.js';

test('Status uses exact decimal 50 MB photo, 100 MB video and 30 second boundaries',()=>{
 checkStatusMediaSize('image',50_000_000);checkStatusMediaSize('video',100_000_000);
 assert.throws(()=>checkStatusMediaSize('image',50_000_001),/50 MB/);
 assert.throws(()=>checkStatusMediaSize('video',100_000_001),/100 MB/);
 for(const bytes of [0,-1,NaN,Infinity])assert.throws(()=>checkStatusMediaSize('video',bytes));
 assert.equal(checkedVideoDuration({hasVideo:true,durations:[30,30]}),30_000);
 assert.throws(()=>checkedVideoDuration({hasVideo:true,durations:[30.001]}),/30 seconds/);
 for(const durations of [[],[0],[NaN],[Infinity],[-1]])assert.throws(()=>checkedVideoDuration({hasVideo:true,durations}));
 assert.throws(()=>checkedVideoDuration({hasVideo:false,durations:[1]}));
});
test('bounded worker reads actual MP4 tracks and rejects long, corrupt and cancelled files',async t=>{
 const source=await readFile(new URL('./fixtures/status.mp4',import.meta.url));
 const root=await mkdtemp(join(tmpdir(),'zequ-status-policy-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const short=join(root,'short.mp4');await writeFile(short,source);
 assert.ok(await inspectStatusVideo(short)>0);
 const long=Buffer.from(source),offset=long.indexOf(Buffer.from('mvhd'));assert.ok(offset>=0,'real fixture includes a movie header');
 if(long[offset+4]===0){const scale=long.readUInt32BE(offset+16);long.writeUInt32BE(31*scale,offset+20);}
 else{assert.equal(long[offset+4],1);const scale=long.readUInt32BE(offset+24);long.writeBigUInt64BE(BigInt(31*scale),offset+28);}
 const tooLong=join(root,'declared-31-seconds.mp4');await writeFile(tooLong,long);
 await assert.rejects(inspectStatusVideo(tooLong),/30 seconds/);
 const corrupt=join(root,'corrupt.mp4');await writeFile(corrupt,Buffer.from('not a media container'));
 await assert.rejects(inspectStatusVideo(corrupt),/verify Status video/);
 const controller=new AbortController();controller.abort();await assert.rejects(inspectStatusVideo(short,controller.signal),/cancelled/);
 const during=new AbortController(),pending=inspectStatusVideo(short,during.signal);during.abort();await assert.rejects(pending,/cancelled/);
 const first=inspectStatusVideo(short);await assert.rejects(inspectStatusVideo(short),/Another Status video/);await first;
});
