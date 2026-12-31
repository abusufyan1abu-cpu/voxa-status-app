import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import {once} from 'node:events';
import {basename} from 'node:path';
import type {AddressInfo} from 'node:net';
import express from 'express';
import {mediaUploadParser,activeTemporaryUploads} from '../src/services/mediaUploadPolicy.js';
import {requestDeadline} from '../src/middleware/requestDeadline.js';

test('real disk multipart parser preserves valid forms and cleans malformed, duplicate and header-only aborted uploads',async t=>{
 const app=express();app.use(requestDeadline);app.post('/file',mediaUploadParser(true),(req,res)=>{assert.equal(basename(req.file!.path),'payload');assert.equal(req.file!.buffer,undefined);res.json({size:req.file!.size});});
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}/file`;
 const form=(second=false,field='conversationId',value='fixture')=>{const body=new FormData();body.append(field,value);body.append('file',new Blob(['fixture bytes']),'../../not-a-real-target.bin');if(second)body.append('file',new Blob(['second']),'second.bin');return body;};
 assert.equal((await fetch(url,{method:'POST',body:form()})).status,200);assert.equal((await fetch(url,{method:'POST',body:form(true)})).status,400);assert.equal((await fetch(url,{method:'POST',body:form(false,'conversationId','x'.repeat(4097))})).status,400);
 assert.equal((await fetch(url,{method:'POST',headers:{'Content-Type':'multipart/form-data; boundary=missing'},body:'invalid body'})).status,400);
 for(let i=0;i<100&&activeTemporaryUploads();i++)await new Promise(r=>setTimeout(r,20));assert.equal(activeTemporaryUploads(),0);
 const aborted=http.request(url,{method:'POST',headers:{'Content-Type':'multipart/form-data; boundary=abort'}});aborted.on('error',()=>{});aborted.write('--abort\r\n');
 for(let i=0;i<100&&!activeTemporaryUploads();i++)await new Promise(r=>setTimeout(r,20));assert.equal(activeTemporaryUploads(),1);aborted.destroy();
 for(let i=0;i<100&&activeTemporaryUploads();i++)await new Promise(r=>setTimeout(r,20));assert.equal(activeTemporaryUploads(),0,'No file headers are required for abort cleanup');
});
