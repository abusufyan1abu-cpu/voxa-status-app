import test from 'node:test';
import assert from 'node:assert/strict';
import type {Request,Response} from 'express';
import {requestDeadline} from '../src/middleware/requestDeadline.js';
import {MEDIA_TRANSFER_TIMEOUT_MS} from '../src/services/mediaUploadPolicy.js';

test('actual deadline middleware gives encrypted Status transfers the existing bounded media budget',t=>{
 const timer=t.mock.method(globalThis,'setTimeout',()=>({unref(){}}));
 const status='11111111-1111-4111-8111-111111111111';
 for(const [method,path,contentType,expected] of [
  ['POST','/api/v1/status/v2/publish','multipart/form-data; boundary=fixture',MEDIA_TRANSFER_TIMEOUT_MS],
  ['GET',`/api/v1/status/v2/${status}/media`,'',MEDIA_TRANSFER_TIMEOUT_MS],
  ['POST','/api/v1/status','multipart/form-data; boundary=fixture',MEDIA_TRANSFER_TIMEOUT_MS],
  ['GET',`/api/v1/status/${status}/media`,'',MEDIA_TRANSFER_TIMEOUT_MS],
  ['POST','/api/v1/media/upload','multipart/form-data; boundary=fixture',MEDIA_TRANSFER_TIMEOUT_MS],
  ['POST','/api/v1/status/v2/publish','application/json',120000],
  ['POST','/api/v1/status/v2/prepare','application/json',120000],
  ['GET','/api/v1/status/v2/capabilities','',120000],
 ] as const){
  let continued=false;
  requestDeadline({method,path,complete:true,headers:{'content-type':contentType}} as Request,{once(){return this;}} as unknown as Response,()=>{continued=true;});
  assert.equal(continued,true);assert.equal(timer.mock.calls.at(-1)!.arguments[1],expected,path);
 }
});
