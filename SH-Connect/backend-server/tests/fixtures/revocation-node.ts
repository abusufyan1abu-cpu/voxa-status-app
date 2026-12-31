import {createServer} from 'node:http';
import express from 'express';
const url=new URL(process.env.DATABASE_URL??'');
if(url.hostname!=='127.0.0.1'||!/^\/zequ_test_[a-f0-9]+$/.test(url.pathname)||process.env.NODE_ENV!=='test')throw Error('Disposable local fixture database required');
const {pool}=await import('../../src/db/pool.js');
const {createSocketServer}=await import('../../src/socket/socketServer.js');
const {startSharedRevocation}=await import('../../src/socket/sharedRevocation.js');
const {requireAuth}=await import('../../src/middleware/auth.js');
const app=express();app.get('/protected',requireAuth,(_req,res)=>res.json({allowed:true}));
const server=createServer(app);let listener:ReturnType<typeof startSharedRevocation>|undefined;
const io=createSocketServer(server,()=>listener?.isReady()===true);listener=startSharedRevocation(io);
server.listen(0,'127.0.0.1');
const started=Date.now();const poll=setInterval(()=>{if(listener?.isReady()&&server.listening){clearInterval(poll);process.send?.({ready:true,port:(server.address()as {port:number}).port});}else if(Date.now()-started>10000){clearInterval(poll);process.exit(1);}},20);
async function stop(){clearInterval(poll);await io.close();await listener?.close();await pool.end();process.exit(0);}
process.once('SIGTERM',()=>void stop());process.once('SIGINT',()=>void stop());
