import 'express-async-errors';
import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import type {AddressInfo} from 'node:net';
import express from 'express';
import {ingressGuard,socketClientAddress,TokenBucket,WorkSlots} from '../src/middleware/trafficGuard.js';
import {BoundedTaskQueue} from '../src/services/boundedTaskQueue.js';
import {createAppCheckMonitor} from '../src/middleware/appCheckMonitor.js';

test('token bucket limits bursts, refills, bounds key memory and ignores clock rollback',()=>{
  let clock=100000;const bucket=new TokenBucket(4,1,2,()=>clock);
  assert.equal(bucket.take('one',4).allowed,true);
  assert.deepEqual(bucket.take('one'),{allowed:false,retryAfter:1});
  clock+=1000;assert.equal(bucket.take('one').allowed,true);
  clock-=2000;assert.equal(bucket.take('one').allowed,false);
  assert.equal(bucket.take('two').allowed,true);assert.equal(bucket.take('third').allowed,false);assert.equal(bucket.size,2);
  clock+=901000;assert.equal(bucket.take('third').allowed,true);assert.ok(bucket.size<=2);
});
test('work admission bounds concurrency and releases once',()=>{
  const slots=new WorkSlots(2,1);const a=slots.enter('a')!;
  assert.equal(slots.enter('a'),null);const b=slots.enter('b')!;assert.equal(slots.enter('c'),null);
  a();a();assert.equal(slots.count,1);const c=slots.enter('c')!;b();c();assert.equal(slots.count,0);
});
test('real local HTTP burst is limited even with forged forwarding headers',async t=>{
  const app=express();app.set('trust proxy',false);app.use(ingressGuard(new TokenBucket(4,0.001),new WorkSlots(20)));
  app.get('/test',(_req,res)=>res.json({accepted:true}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  const results=await Promise.all(Array.from({length:20},(_,i)=>fetch(base+'/test',{headers:{'X-Forwarded-For':'198.51.100.'+i}})));
  assert.equal(results.filter(r=>r.status===200).length,4);assert.equal(results.filter(r=>r.status===429).length,16);
  assert.ok(results.find(r=>r.status===429)!.headers.get('retry-after'));
});
test('socket peer address trusts only the platform last hop',()=>{
  const previous=process.env.RENDER;
  const req={headers:{'x-forwarded-for':'192.0.2.1, 198.51.100.5'},socket:{remoteAddress:'127.0.0.1'}} as never;
  try{delete process.env.RENDER;assert.equal(socketClientAddress(req),'127.0.0.1');process.env.RENDER='true';assert.equal(socketClientAddress(req),'198.51.100.5');}
  finally{if(previous===undefined)delete process.env.RENDER;else process.env.RENDER=previous;}
});
test('asynchronous request failures reach the safe error handler',async t=>{
  const app=express();app.get('/test',async()=>{throw new Error('Internal diagnostic must stay private.');});
  app.use((_error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(503).json({message:'Retry later.'}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const result=await fetch('http://127.0.0.1:'+(server.address() as AddressInfo).port+'/test');
  assert.equal(result.status,503);assert.deepEqual(await result.json(),{message:'Retry later.'});
});
test('notification queue has finite capacity, reserves priority order and drains',async()=>{
  const queue=new BoundedTaskQueue(1,3);let release!:()=>void;const order:string[]=[];
  const a=queue.run(async()=>{await new Promise<void>(resolve=>release=resolve);order.push('active');return true;});
  await Promise.resolve();const b=queue.run(async()=>{order.push('normal');return true;});
  const c=queue.run(async()=>{order.push('call');return true;},true);
  assert.equal(await queue.run(async()=>true),null);assert.equal(queue.size,3);release();
  assert.deepEqual(await Promise.all([a,b,c]),[true,true,true]);assert.deepEqual(order,['active','call','normal']);
});

test('App Check monitoring verifies the expected app and does not block older clients',async t=>{
  const observations: string[] = [];
  const app = express();
  app.use(createAppCheckMonitor(new Set(['zevq-android']), async token => {
    if (token === 'rejected') throw new Error('Synthetic invalid token');
    const appId = token === 'accepted' ? 'zevq-android' : 'different-app';
    return { appId, token: { app_id: appId, aud: [], exp: 1, iat: 0, iss: 'test', sub: appId, jti: 'test' } };
  }, state => observations.push(state)));
  app.get('/', (_req, res) => res.sendStatus(204));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const endpoint = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  for (const token of ['', 'accepted', 'rejected', 'different']) {
    const response = await fetch(endpoint, { headers: token ? { 'X-Firebase-AppCheck': token } : undefined });
    assert.equal(response.status, 204);
  }
  assert.deepEqual(observations, ['missing', 'verified', 'rejected', 'rejected']);
});
