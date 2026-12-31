import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import type {AddressInfo} from 'node:net';
import express from 'express';
import pg from 'pg';
import jwt from 'jsonwebtoken';
import {testPostgres} from './testPostgres.js';

const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check:()=>boolean|Promise<boolean>,label:string,timeout=10000){const end=Date.now()+timeout;while(Date.now()<end){if(await check())return;await sleep(30);}throw Error(label);}

test('real PostgreSQL multi-node revocation remains fail closed through listener/database loss and recovery',async t=>{
 const native=await testPostgres();process.env.DATABASE_URL=native.connectionString;process.env.NODE_ENV='test';process.env.JWT_ACCESS_SECRET=randomUUID()+randomUUID();
 const {pool}=await import('../src/db/pool.js');
 const {applySchema}=await import('../src/db/applySchema.js');
 const {createSocketServer}=await import('../src/socket/socketServer.js');
 const {startSharedRevocation,revocationChannel}=await import('../src/socket/sharedRevocation.js');
 const {issueAccessToken,requireAuth}=await import('../src/middleware/auth.js');
 await applySchema(pool,new URL('../../database/schema.sql',import.meta.url));
 const dbUrl=new URL(native.connectionString),database=dbUrl.pathname.slice(1);assert.match(database,/^zequ_test_[a-f0-9]+$/);
 const adminUrl=new URL(native.connectionString);adminUrl.pathname='/postgres';const admin=new pg.Pool({connectionString:adminUrl.toString(),max:1});
 const nodes:Array<{server:ReturnType<typeof createServer>;io:ReturnType<typeof createSocketServer>;listener:ReturnType<typeof startSharedRevocation>;port:number}>=[];
 const clients:WebSocket[]=[];
 t.after(async()=>{await admin.query(`ALTER DATABASE "${database}" WITH ALLOW_CONNECTIONS true`).catch(()=>{});for(const s of clients)s.close();for(const n of nodes){await n.listener.close();await n.io.close();}await pool.end();await admin.end();await native.db.close();});
 const owner=randomUUID(),devices=[randomUUID(),randomUUID(),randomUUID()];
 await pool.query('INSERT INTO users(id,phone_e164,phone_sha256,username,email) VALUES($1,$2,$3,$4,$5)',[owner,'+971501234568','b'.repeat(64),'revocation_phase3','fixture@example.test']);
 for(const id of devices){await pool.query('INSERT INTO devices(id,user_id)VALUES($1,$2)',[id,owner]);await pool.query("INSERT INTO auth_sessions(user_id,device_id,refresh_token_sha256,expires_at)VALUES($1,$2,$3,NOW()+INTERVAL '1 day')",[owner,id,randomUUID().replaceAll('-','').repeat(2)]);}
 for(let index=0;index<2;index++){
  const app=express();app.get('/protected',requireAuth,(_req,res)=>res.json({allowed:true}));const server=createServer(app);
  let listener:ReturnType<typeof startSharedRevocation>|undefined;const io=createSocketServer(server,()=>listener?.isReady()===true);listener=startSharedRevocation(io);
  server.listen(0,'127.0.0.1');await once(server,'listening');nodes.push({server,io,listener,port:(server.address()as AddressInfo).port});await until(()=>listener!.isReady(),'listener readiness');
 }
 async function connect(index:number,device:string,token=issueAccessToken(owner,device)){
  const socket=new WebSocket(`ws://127.0.0.1:${nodes[index].port}/socket.io/?EIO=4&transport=websocket`);clients.push(socket);
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{socket.close();reject(Error('socket authentication timed out'));},5000);
   const fail=()=>{clearTimeout(timer);reject(Error('socket rejected'));};socket.addEventListener('error',fail,{once:true});socket.addEventListener('close',fail,{once:true});
   socket.addEventListener('message',event=>{const value=String(event.data);if(value.startsWith('0{'))socket.send('40'+JSON.stringify({token}));else if(value.startsWith('40')){clearTimeout(timer);socket.removeEventListener('close',fail);socket.removeEventListener('error',fail);resolve();}else if(value.startsWith('44')){socket.close();fail();}else if(value==='2')socket.send('3');});
  });return socket;
 }
 const first=await connect(0,devices[0]),second=await connect(1,devices[0]),other=await connect(1,devices[1]);
 await pool.query('UPDATE auth_sessions SET revoked_at=NOW() WHERE device_id=$1',[devices[0]]);
 await until(()=>first.readyState===WebSocket.CLOSED&&second.readyState===WebSocket.CLOSED,'both revoked sockets close');assert.equal(other.readyState,WebSocket.OPEN);
 for(let i=0;i<2;i++)await pool.query('SELECT pg_notify($1,$2)',[revocationChannel,JSON.stringify({userId:owner,deviceId:devices[0]})]);
 await assert.rejects(connect(0,devices[0]));assert.equal((await fetch(`http://127.0.0.1:${nodes[1].port}/protected`,{headers:{Authorization:'Bearer '+issueAccessToken(owner,devices[0])}})).status,401);
 // Only connections belonging to this randomly generated disposable database are terminated.
 await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND application_name='zequ-revocation-listener'",[database]);
 await until(()=>nodes.every(n=>!n.listener.isReady()),'listener loss becomes unavailable');await until(()=>other.readyState===WebSocket.CLOSED,'listener failure closes existing sockets');
 await until(()=>nodes.every(n=>n.listener.isReady()),'listeners reconnect');const recovered=await connect(0,devices[1]);
 await admin.query(`ALTER DATABASE "${database}" WITH ALLOW_CONNECTIONS false`);
 await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1',[database]);
 await until(()=>nodes.every(n=>!n.listener.isReady()),'database loss fails readiness');await until(()=>recovered.readyState===WebSocket.CLOSED,'database loss closes active socket');
 await assert.rejects(connect(0,devices[1]));assert.equal((await fetch(`http://127.0.0.1:${nodes[0].port}/protected`,{headers:{Authorization:'Bearer '+issueAccessToken(owner,devices[1])}})).status,401);
 await admin.query(`ALTER DATABASE "${database}" WITH ALLOW_CONNECTIONS true`);await until(()=>nodes.every(n=>n.listener.isReady()),'database recovery restores listener');
 const resumed=await connect(1,devices[1]);await pool.query("UPDATE users SET account_status='suspended' WHERE id=$1",[owner]);await until(()=>resumed.readyState===WebSocket.CLOSED,'suspension closes socket');await assert.rejects(connect(0,devices[1]));
 await pool.query("UPDATE users SET account_status='active' WHERE id=$1",[owner]);const deleting=await connect(0,devices[2]);await pool.query('DELETE FROM users WHERE id=$1',[owner]);await until(()=>deleting.readyState===WebSocket.CLOSED,'deletion closes socket');
 const expired=jwt.sign({sub:owner,did:devices[2]},process.env.JWT_ACCESS_SECRET!,{expiresIn:-1});await assert.rejects(connect(1,devices[2],expired));
 assert.ok(nodes.every(n=>n.listener.isReady()));
});
