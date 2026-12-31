import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import {testPostgres} from './testPostgres.js';

test('email sign-up, sign-in, discovery, explicit contacts, chat and status privacy', async t => {
  const native=await testPostgres(),pg=native.db,socket=native.socket;
  const schemaFile = new URL('../../database/schema.sql', import.meta.url);
  const schema = await readFile(schemaFile, 'utf8');
  const oldEmailTable = schema.match(/CREATE TABLE IF NOT EXISTS email_verifications \([\s\S]*?\n\);/);
  assert.ok(oldEmailTable);
  // Reproduce the correction path for a hosted database that only has the OTP table.
  await pg.exec(oldEmailTable[0]);
  const preservedSession = randomUUID();
  await pg.query(
    "INSERT INTO email_verifications (verification_session_id,email,otp_hmac,expires_at) VALUES ($1,$2,$3,NOW()+INTERVAL '10 minutes')",
    [preservedSession, 'preserved@example.test', 'x'.repeat(64)]
  );

  process.env.DATABASE_URL=native.connectionString;
  process.env.JWT_ACCESS_SECRET = randomUUID()+randomUUID();
  process.env.NODE_ENV='test';
  process.env.ALLOWED_ORIGINS='https://client.example.test';
  process.env.MAILJET_API_KEY='test-key';
  process.env.MAILJET_SECRET_KEY='test-secret';
  process.env.EMAIL_FROM='sender@example.test';
  const sent = new Map<string,string>();
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url:string, options:RequestInit) => {
    if (url.startsWith('http://127.0.0.1:')) return realFetch(url,options);
    assert.equal(url, 'https://api.mailjet.com/v3.1/send');
    assert.equal(new Headers(options.headers).get('Authorization'), 'Basic ' + Buffer.from('test-key:test-secret').toString('base64'));
    const [mail] = JSON.parse(String(options.body)).Messages;
    assert.equal(mail.From.Email, process.env.EMAIL_FROM);
    sent.set(mail.To[0].Email, mail.TextPart.match(/\d{6}/)[0]);
    return Promise.resolve(Response.json({ Messages: [{ Status: 'success' }] }));
  });
  const {authRouter} = await import('../src/routes/authRoutes.js');
  const {settingsRouter} = await import('../src/routes/settingsRoutes.js');
  const {messagingRouter} = await import('../src/routes/messagingRoutes.js');
  const {statusRouter} = await import('../src/routes/statusRoutes.js');
  const {sha256} = await import('../src/middleware/auth.js');
  const {pool} = await import('../src/db/pool.js');
  // The in-memory Postgres adapter accepts one connection by default.
  pool.options.max = 1;
  const {applySchema} = await import('../src/db/applySchema.js');
  const {createSocketServer} = await import('../src/socket/socketServer.js');
  // Deployment relocates the schema and migrations away from the source tree.
  const packagedDatabase = await mkdtemp(join(tmpdir(), 'voxa-schema-'));
  t.after(() => rm(packagedDatabase, {recursive:true,force:true}));
  await cp(schemaFile, join(packagedDatabase, 'schema.sql'));
  await cp(new URL('../../database/migrations/', import.meta.url), join(packagedDatabase, 'migrations'), {recursive:true});
  await applySchema(pool, join(packagedDatabase, 'schema.sql'));
  await applySchema(pool, schemaFile);
  assert.equal((await pool.query('SELECT 1 FROM email_verifications WHERE verification_session_id = $1', [preservedSession])).rowCount, 1);
  const app = express();
  app.use(express.json());
  app.use('/auth',authRouter);
  app.use(settingsRouter,statusRouter,messagingRouter);
  const server = app.listen(0,'127.0.0.1');
  const io = createSocketServer(server);
  app.set('io',io);
  await once(server,'listening');
  t.after(async () => {await io.close(); await pool.end(); await socket.stop(); await pg.close();});
  const base = 'http://127.0.0.1:'+(server.address() as AddressInfo).port;
  async function call(path:string, value?:unknown, token?:string, expected=200, method='POST') {
    const headers = new Headers({'Content-Type':'application/json'});
    if(token) headers.set('Authorization','Bearer '+token);
    const r = await fetch(base+path,{method:value===undefined?'GET':method,headers,body:JSON.stringify(value)});
    const data=await r.json();
    assert.equal(r.status,expected,path+' / '+(data.message ?? 'unexpected response'));
    return data;
  }
  async function code(email:string) {
    const request=await call('/auth/email-otp/request',{email: email.toUpperCase()});
    assert.ok(request.sent && request.verificationSessionId && !request.otpCode);
    await call('/auth/email-otp/request',{email},undefined,429);
    const attempt={email, verificationSessionId:request.verificationSessionId,otpCode:sent.get(email)};
    await call('/auth/email-otp/verify',{...attempt,otpCode:'000000'},undefined,401);
    const proof=await call('/auth/email-otp/verify',attempt);
    await call('/auth/email-otp/verify',attempt,undefined,401);
    return proof;
  }
  async function register(username:string,phoneE164:string) {
    const email=username+'@example.test';
    const proof=await code(email);
    assert.equal(proof.existingAccount,false);
    const data={username,phoneE164,email,verificationSessionId:proof.verificationSessionId,fullName:'Test '+username};
    await call('/auth/register',{...data,email:'other@example.test'},undefined,403);
    const result=await call('/auth/register',data,undefined,201);
    assert.equal(result.user.emailVerified,true);
    await call('/auth/register',data,undefined,403);
    return result;
  }
  await call('/auth/whatsapp-otp/request',{},undefined,401);
  const a=await register('first','+971501234567');
  const b=await register('second','+12025550111');
  const c=await register('third','+447911123456');
  assert.equal((await pool.query('SELECT id FROM verified_phone_numbers')).rowCount,0);
  const login=await code(a.user.email);
  assert.equal(login.user.id,a.user.id);
  assert.equal(login.existingAccount,true);
  assert.equal((await call('/profile/me',undefined,login.accessToken)).id,a.user.id);
  const refreshPayload = {refreshToken:login.refreshToken, deviceId:login.deviceId};
  const refreshResponses = await Promise.all([1, 2].map(() => fetch(base+'/auth/refresh', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(refreshPayload),
  })));
  assert.deepEqual(refreshResponses.map(response => response.status).sort(), [200, 401]);
  const rotated = await refreshResponses.find(response => response.ok)!.json();
  assert.equal((await call('/profile/me',undefined,rotated.accessToken)).id,a.user.id);
  await call('/auth/refresh',refreshPayload,undefined,401);
  await pool.query("UPDATE users SET account_status='suspended' WHERE id=$1",[a.user.id]);
  await call('/auth/refresh',{...refreshPayload,refreshToken:rotated.refreshToken},undefined,401);
  await pool.query("UPDATE users SET account_status='active' WHERE id=$1",[a.user.id]);
  const renewed = await call('/auth/refresh',{...refreshPayload,refreshToken:rotated.refreshToken});
  assert.equal(renewed.deviceId,login.deviceId);
  await pool.query("UPDATE auth_sessions SET expires_at=NOW()-INTERVAL '1 minute' WHERE device_id=$1",[login.deviceId]);
  await call('/auth/refresh',{...refreshPayload,refreshToken:renewed.refreshToken},undefined,401);
  // Upgrade a pre-links profile table without changing existing account data.
  await pool.query('ALTER TABLE user_profiles DROP COLUMN links');
  await pool.query("DELETE FROM voxa_schema_migrations WHERE version='008_profile_links'");
  await applySchema(pool, schemaFile);
  await applySchema(pool, schemaFile);
  const originalProfile=await call('/profile/me',undefined,a.accessToken);
  assert.equal(originalProfile.fullName,a.user.fullName);
  assert.deepEqual(originalProfile.links,[]);
  const profileLinks=[{title:'My channel',url:'https://example.com/channel'}];
  assert.equal((await call('/profile/me',{links:profileLinks},a.accessToken,200,'PATCH')).linksSaved,true);
  assert.deepEqual((await call('/profile/me',undefined,a.accessToken)).links,profileLinks);
  assert.deepEqual((await call('/profile/me',undefined,b.accessToken)).links,[]);
  await call('/profile/me',{links:[{url:'javascript:alert(1)'}]},a.accessToken,400,'PATCH');
  await call('/profile/me',{links:[{url:'not a link'}]},a.accessToken,400,'PATCH');
  await call('/profile/me',{links:[{url:'https://user:secret@example.com'}]},a.accessToken,400,'PATCH');
  await call('/profile/me',{links:Array.from({length:6},()=>profileLinks[0])},a.accessToken,400,'PATCH');
  await call('/profile/me',{fullName:'Must not be partially saved',username:b.user.username},a.accessToken,409,'PATCH');
  assert.equal((await call('/profile/me',undefined,a.accessToken)).fullName,originalProfile.fullName);
  await call('/profile/me',{bio:'Updated about text'},a.accessToken,200,'PATCH');
  const withAbout=await call('/profile/me',undefined,a.accessToken);
  assert.equal(withAbout.bio,'Updated about text');
  assert.deepEqual(withAbout.links,profileLinks);
  assert.equal(withAbout.phoneE164,a.user.phoneE164);
  assert.equal(withAbout.email,a.user.email);
  await call('/profile/me',{links:[]},a.accessToken,200,'PATCH');
  assert.deepEqual((await call('/profile/me',undefined,a.accessToken)).links,[]);
  const phoneHash=sha256(b.user.phoneE164);
  const discovery={hashes:[phoneHash,sha256(a.user.phoneE164)]};
  const found=await call('/contacts/sync',discovery,a.accessToken);
  assert.equal(found.matches.length,1);
  assert.equal(found.matches[0].registeredUserId,b.user.id);
  assert.ok(!found.matches[0].email && !found.matches[0].phoneE164);
  const contacts=async()=> (await call('/contacts',undefined,a.accessToken)).contacts;
  assert.equal((await contacts()).length,0);
  const confirm={userId:b.user.id,phoneHash,saved:true};
  await call('/contacts/confirmed',{...confirm,userId:c.user.id},a.accessToken,409);
  await call('/contacts/confirmed',confirm,a.accessToken);
  assert.equal((await contacts())[0].registeredUserId,b.user.id);
  const open=await call('/conversations/direct',{peerUserId:b.user.id},a.accessToken);
  assert.equal(open.conversation.peerUserId,b.user.id);
  const presencePath = '/conversations/' + open.conversation.id + '/presence';
  const knownLastSeen = '2026-01-02T03:04:05.000Z';
  await pool.query("UPDATE user_profiles SET online_status='offline', last_seen_at=$2 WHERE user_id=$1",
    [a.user.id, knownLastSeen]);
  assert.equal((await call(presencePath,undefined,b.accessToken)).lastSeenAt, knownLastSeen);
  assert.equal((await call(presencePath,undefined,c.accessToken)).profile, null);
  const avatarUrl = 'data:image/jpeg;base64,/9j/2Q==';
  await call('/profile/me',{avatarUrl},a.accessToken,200,'PATCH');
  assert.equal((await call('/profile/me',undefined,a.accessToken)).avatarUrl, avatarUrl);
  assert.equal((await call(presencePath,undefined,b.accessToken)).profile.avatarUrl, avatarUrl);
  await call('/privacy',{lastSeenScope:'nobody', profilePhotoScope:'nobody'},a.accessToken,200,'PUT');
  assert.equal((await call(presencePath,undefined,b.accessToken)).lastSeenAt, null);
  assert.equal((await call(presencePath,undefined,b.accessToken)).profile.avatarUrl, null);
  await call('/privacy',{
    lastSeenScope:'except',lastSeenExcludedIds:[b.user.id],profilePhotoScope:'except',profilePhotoExcludedIds:[b.user.id],
  },a.accessToken,200,'PUT');
  const savedPrivacy = await call('/privacy',undefined,a.accessToken);
  assert.equal(savedPrivacy.settings.lastSeenScope, 'except');
  assert.equal(savedPrivacy.exceptions.filter(x => x.targetUserId === b.user.id).length,2);
  assert.equal((await call(presencePath,undefined,b.accessToken)).lastSeenAt, null);
  assert.equal((await call(presencePath,undefined,b.accessToken)).profile.avatarUrl, null);
  const receiverList = (await call('/conversations',undefined,b.accessToken)).conversations;
  assert.equal(receiverList[0].peerUserId,a.user.id);
  assert.equal(receiverList[0].unreadCount,0);
  const solo = await call('/groups',{name:'Solo test group',memberIds:[]},a.accessToken,201);
  const selected = await call('/groups',{name:'Group with a saved contact',memberIds:[b.user.id]},a.accessToken,201);
  assert.equal((await call('/groups/'+solo.groupId+'/members',undefined,a.accessToken)).members.length,1);
  assert.equal((await call('/groups/'+selected.groupId+'/members',undefined,a.accessToken)).members.length,2);
  assert.ok((await call('/conversations',undefined,a.accessToken)).conversations.some(g => g.groupId === solo.groupId));
  const link = await call('/devices/link-challenge',{
    deviceName:'Test scanner peer',deviceType:'android_linked',ephemeralPubB64:Buffer.alloc(32,7).toString('base64'),
  },undefined,201);
  const qr = JSON.parse(link.qrPayload);
  assert.equal(qr.v,1);
  assert.match(qr.tok,/^[A-Za-z0-9_-]{43}$/);
  const linkCode = {challengeId:qr.cid,challengeToken:qr.tok};
  assert.equal((await call('/devices/link-poll',linkCode)).status,'pending');
  const approved = await call('/devices/link-approve',{...linkCode,biometricVerifiedAtClient:true},a.accessToken);
  const linkResponses = await Promise.all([1, 2].map(() => fetch(base+'/devices/link-poll', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(linkCode),
  })));
  assert.deepEqual(linkResponses.map(response => response.status).sort(), [200, 409]);
  const linked = await linkResponses.find(response => response.ok)!.json();
  assert.equal(linked.userId,a.user.id);
  assert.equal(linked.deviceId,approved.linkedDeviceId);
  assert.equal((await pool.query('SELECT id FROM auth_sessions WHERE device_id=$1',[linked.deviceId])).rowCount,1);
  await call('/devices/link-poll',linkCode,undefined,409);

  const socketEndpoint = base + '/socket.io/?EIO=4&transport=polling';
  assert.equal((await fetch(socketEndpoint,{headers:{Origin:'https://other.example.test'}})).status,403);
  const allowedBrowser = await fetch(socketEndpoint,{headers:{Origin:'https://client.example.test'}});
  assert.equal(allowedBrowser.status,200);
  assert.match(await allowedBrowser.text(),/^0\{/);

  async function connectTestDevice(token: string) {
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/socket.io/?EIO=4&transport=websocket');
    const packets: string[] = [];
    ws.addEventListener('message', ({data}) => {
      const packet = String(data);
      if (packet.startsWith('0{')) ws.send('40' + JSON.stringify({token}));
      else if (packet === '2') ws.send('3');
      else packets.push(packet);
    });
    async function receive(prefix: string) {
      const expires = Date.now() + 5000;
      while (Date.now() < expires) {
        const index = packets.findIndex(p => p.startsWith(prefix));
        if (index >= 0) return JSON.parse(packets.splice(index, 1)[0].slice(prefix.length));
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.fail('Timed out waiting for packet type ' + prefix);
    }
    await receive('40');
    return {ws, receive};
  }
  const sender = await connectTestDevice(a.accessToken);
  const receiver = await connectTestDevice(b.accessToken);
  try {
    const readReceiverPresence = async () => (await pool.query(
      'SELECT online_status, last_seen_at FROM user_profiles WHERE user_id = $1', [b.user.id]
    )).rows[0];
    const waitForPresence = async (status: 'online' | 'offline') => {
      const until = Date.now() + 3000;
      while (Date.now() < until) {
        const presence = await readReceiverPresence();
        if (presence.online_status === status) return presence;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.fail('Receiver did not update its presence to ' + status);
    };
    await waitForPresence('online');
    // Use an opaque fixture to test transport, persistence and delivery. Encryption is performed on the phones.
    const envelope = {ciphertextB64:'dGVzdA=='};
    const message = {clientTempId:randomUUID(),conversationId:open.conversation.id,type:'text',ciphertextEnvelope:envelope};
    sender.ws.send('421' + JSON.stringify(['message:send', message]));
    const [ack] = await sender.receive('431');
    assert.equal(ack.ok, true);
    const [event, delivered] = await receiver.receive('42');
    assert.equal(event, 'message:new');
    assert.equal(delivered.id, ack.serverId);
    assert.deepEqual(delivered.ciphertextEnvelope, envelope);
    receiver.ws.send('42'+JSON.stringify(['message:delivered',{messageId:delivered.id}]));
    const [receiptEvent,receipt]=await sender.receive('42');
    assert.equal(receiptEvent,'message:status');
    assert.equal(receipt.status,'delivered');
    receiver.ws.send('42'+JSON.stringify(['message:read',{messageId:delivered.id}]));
    assert.equal((await sender.receive('42'))[1].status,'read');
    const history = await call('/conversations/' + open.conversation.id + '/messages',undefined,b.accessToken);
    assert.equal(history.messages[0].id, delivered.id);
    const bytes=Buffer.from('opaque encrypted attachment transport fixture');
    const form=new FormData();
    form.set('conversationId',open.conversation.id);
    form.set('file',new Blob([bytes],{type:'application/octet-stream'}),'encrypted.bin');
    const uploaded=await fetch(base+'/media/upload',{method:'POST',headers:{Authorization:'Bearer '+a.accessToken},body:form});
    assert.equal(uploaded.status,201);
    const asset=await uploaded.json();
    const mediaPath=asset.remoteUrl.replace(/^\/api\/v1/,'');
    assert.equal((await fetch(base+mediaPath,{headers:{Authorization:'Bearer '+c.accessToken}})).status,404);
    const once={clientTempId:randomUUID(),conversationId:open.conversation.id,type:'image',
      isViewOnce:true,mediaId:asset.storageKey,ciphertextEnvelope:envelope};
    sender.ws.send('424'+JSON.stringify(['message:send',once]));
    const [onceAck]=await sender.receive('434');
    assert.equal(onceAck.ok,true);
    const [,onceMessage]=await receiver.receive('42');
    assert.equal(onceMessage.isViewOnce,true);
    assert.equal((await fetch(base+mediaPath,{headers:{Authorization:'Bearer '+b.accessToken}})).status,403);
    const claims=await Promise.all([1,2].map(()=>fetch(base+'/messages/'+onceAck.serverId+'/view-once-open',{
      method:'POST',headers:{Authorization:'Bearer '+b.accessToken},
    })));
    assert.deepEqual(claims.map(response=>response.status).sort(),[200,410]);
    const granted=await claims.find(response=>response.status===200)!.json();
    const download=await fetch(base+mediaPath,{headers:{
      Authorization:'Bearer '+b.accessToken,'X-VOXA-View-Token':granted.downloadToken,
    }});
    assert.equal(download.status,200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()),bytes);
    assert.equal((await fetch(base+mediaPath,{headers:{
      Authorization:'Bearer '+b.accessToken,'X-VOXA-View-Token':granted.downloadToken,
    }})).status,410);
    const offer = {type:'offer',targetUserId:b.user.id,callId:randomUUID(),sdp:{type:'offer',sdp:'test-sdp'}};
    sender.ws.send('422' + JSON.stringify(['call:signal',offer]));
    assert.equal((await sender.receive('432'))[0].ok,true);
    const [callEvent, receivedOffer] = await receiver.receive('42');
    assert.equal(callEvent,'call:signal');
    assert.equal(receivedOffer.fromUserId,a.user.id);
    assert.equal(receivedOffer.callId,offer.callId);
    receiver.ws.send('42' + JSON.stringify(['presence:available',false]));
    const liveReceiver = [...io.sockets.sockets.values()].find(device => device.data.userId === b.user.id);
    const deadline = Date.now() + 2000;
    while (liveReceiver?.data.callsAvailable !== false && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(liveReceiver?.data.callsAvailable,false);
    assert.ok((await waitForPresence('offline')).last_seen_at);
    sender.ws.send('423' + JSON.stringify(['call:signal',offer]));
    assert.equal((await sender.receive('433'))[0].ok,false);
    const answer = {type:'answer',callId:offer.callId,sdp:{type:'answer',sdp:'test-answer'}};
    sender.ws.send('42101' + JSON.stringify(['call:signal',{...answer,targetUserId:b.user.id}]));
    assert.equal((await sender.receive('43101'))[0].ok,false);
    receiver.ws.send('42102' + JSON.stringify(['call:signal',{...answer,targetUserId:a.user.id}]));
    assert.equal((await receiver.receive('43102'))[0].ok,true);
    assert.equal((await sender.receive('42'))[1].type,'answer');
    receiver.ws.send('42103' + JSON.stringify(['call:signal',{type:'hangup',callId:offer.callId,targetUserId:a.user.id}]));
    assert.equal((await receiver.receive('43103'))[0].ok,true);
    assert.equal((await sender.receive('42'))[1].type,'hangup');
  } finally {
    sender.ws.close();
    receiver.ws.close();
  }
  const ids=[b.user.id];
  await call('/status/audience',{scope:'only_with',ids},a.accessToken,200,'PUT');
  await call('/status',{mediaType:'text',textContent:'Test',expectedAudience:JSON.stringify(['only_with',ids])},a.accessToken,201);
  assert.equal((await call(presencePath,undefined,b.accessToken)).status.text,'Test');
  assert.equal((await call(presencePath,undefined,c.accessToken)).status,null);
  assert.equal((await call('/status',undefined,b.accessToken)).statuses.length,1);
  assert.equal((await call('/status',undefined,c.accessToken)).statuses.length,0);
  const groupInfo=await call('/groups/'+selected.groupId,undefined,a.accessToken);
  assert.equal(groupInfo.group.role,'owner');
  const groupConversation=(await call('/conversations',undefined,a.accessToken)).conversations.find(item=>item.groupId===selected.groupId);
  assert.ok(groupConversation);
  const groupSender=await connectTestDevice(a.accessToken);
  const groupReceiver=await connectTestDevice(b.accessToken);
  const outsider=await connectTestDevice(c.accessToken);
  const groupMessage={clientTempId:randomUUID(),conversationId:groupConversation.id,type:'text',
    ciphertextEnvelope:{kind:'group',recipients:{[b.user.id]:{ciphertextB64:'Z3JvdXAgdHJhbnNwb3J0'}}}};
  try{
    groupSender.ws.send('4290'+JSON.stringify(['message:read',null]));
    assert.equal((await groupSender.receive('4390'))[0].ok,false);
    groupSender.ws.send('4291'+JSON.stringify(['message:send',groupMessage]));
    const [ack]=await groupSender.receive('4391');assert.equal(ack.ok,true);
    const [event,received]=await groupReceiver.receive('42');
    assert.equal(event,'message:new');assert.equal(received.id,ack.serverId);
    assert.deepEqual(received.ciphertextEnvelope,groupMessage.ciphertextEnvelope.recipients[b.user.id]);
    assert.equal(received.ciphertextEnvelope.recipients,undefined);
    groupReceiver.ws.send('42'+JSON.stringify(['message:delivered',{messageId:received.id}]));
    assert.equal((await groupSender.receive('42'))[1].status,'delivered');
    groupReceiver.ws.send('42'+JSON.stringify(['message:read',{messageId:received.id}]));
    assert.equal((await groupSender.receive('42'))[1].status,'read');
    assert.deepEqual((await call('/conversations/'+groupConversation.id+'/messages',undefined,b.accessToken)).messages[0].ciphertextEnvelope,
      groupMessage.ciphertextEnvelope.recipients[b.user.id]);
    outsider.ws.send('4292'+JSON.stringify(['message:send',{...groupMessage,clientTempId:randomUUID()}]));
    assert.equal((await outsider.receive('4392'))[0].ok,false);
    groupSender.ws.send('4293'+JSON.stringify(['message:send',{...groupMessage,clientTempId:randomUUID(),ciphertextEnvelope:{kind:'group',recipients:{}}}]));
    assert.equal((await groupSender.receive('4393'))[0].ok,false);
    groupSender.ws.send('4294'+JSON.stringify(['message:send',groupMessage]));
    assert.equal((await groupSender.receive('4394'))[0].serverId,ack.serverId);
    assert.equal((await pool.query('SELECT COUNT(*)::int AS total FROM messages WHERE conversation_id=$1 AND client_temp_id=$2',[groupConversation.id,groupMessage.clientTempId])).rows[0].total,1);
    await call('/groups/'+selected.groupId,{onlyAdminsCanSend:true},a.accessToken,200,'PATCH');
    groupReceiver.ws.send('4295'+JSON.stringify(['message:send',{...groupMessage,clientTempId:randomUUID(),ciphertextEnvelope:{kind:'group',recipients:{[a.user.id]:{ciphertextB64:'b3BhcXVl'}}}}]));
    const [denied]=await groupReceiver.receive('4395');assert.equal(denied.ok,false);assert.match(denied.error,/administrators/);
    const soloConversation=(await call('/conversations',undefined,a.accessToken)).conversations.find(item=>item.groupId===solo.groupId);
    groupSender.ws.send('4296'+JSON.stringify(['message:send',{clientTempId:randomUUID(),conversationId:soloConversation.id,type:'text',ciphertextEnvelope:{kind:'group',recipients:{}}}]));
    assert.equal((await groupSender.receive('4396'))[0].ok,true);
  }finally{groupSender.ws.close();groupReceiver.ws.close();outsider.ws.close();}
  await call('/groups/'+selected.groupId,{name:'Updated group',onlyAdminsCanSend:true},a.accessToken,200,'PATCH');
  assert.ok((await call('/groups/'+selected.groupId+'/events',undefined,a.accessToken)).events.some(event=>event.type==='info_updated'));
  await call('/groups/'+selected.groupId+'/events',undefined,c.accessToken,403);
  assert.equal((await call('/groups/'+selected.groupId,undefined,b.accessToken)).group.name,'Updated group');
  await call('/groups/'+selected.groupId,{name:'Forbidden change'},b.accessToken,403,'PATCH');
  // Group tools operate on the authenticated member's real records, not other members' copies.
  const chatPath='/conversations/'+groupConversation.id;
  const groupPath='/groups/'+selected.groupId;
  assert.equal((await call(chatPath+'/options',undefined,a.accessToken)).saveToPhotos,'default');
  await call(chatPath+'/options',{mutedUntil:'2099-01-01T00:00:00.000Z',saveToPhotos:'never'},a.accessToken,200,'PUT');
  assert.equal((await call(chatPath+'/options',undefined,a.accessToken)).saveToPhotos,'never');
  assert.equal((await call(chatPath+'/options',undefined,b.accessToken)).mutedUntil,null);
  await call(chatPath+'/options',{saveToPhotos:'always'},c.accessToken,403,'PUT');
  await call(groupPath,{restrictedChat:true},b.accessToken,403,'PATCH');
  await call(groupPath,{restrictedChat:true},a.accessToken,200,'PATCH');
  assert.equal((await call(chatPath+'/options',undefined,b.accessToken)).restricted,true);
  await call(chatPath+'/options',{saveToPhotos:'always'},b.accessToken,403,'PUT');
  await call(groupPath+'/member-tag',{tag:'Sales team'},b.accessToken,200,'PUT');
  assert.equal((await call(groupPath+'/members',undefined,a.accessToken)).members.find(member=>member.userId===b.user.id).memberTag,'Sales team');
  await call(groupPath+'/report',{reason:'spam',detail:'Authorized local test report'},c.accessToken,403);
  const report=await call(groupPath+'/report',{reason:'spam',detail:'Authorized local test report'},b.accessToken,201);
  assert.ok(report.id);assert.equal(report.status,'open');
  assert.equal((await pool.query('SELECT reason,detail FROM group_reports WHERE id=$1',[report.id])).rows[0].reason,'spam');
  await call(chatPath+'/clear',{},a.accessToken,400);
  await call(chatPath+'/clear',{confirmClear:true},c.accessToken,403);
  const beforeClear=(await call(chatPath+'/messages',undefined,b.accessToken)).messages.length;
  assert.ok(beforeClear>0);
  assert.ok((await call(chatPath+'/clear',{confirmClear:true},a.accessToken)).clearedBefore);
  assert.equal((await call(chatPath+'/messages',undefined,a.accessToken)).messages.length,0);
  assert.equal((await call(chatPath+'/messages',undefined,b.accessToken)).messages.length,beforeClear);
  // Real database/signaling lifecycle. Native media transport is tested separately on devices.
  await call(groupPath,{allowCalls:false},a.accessToken,200,'PATCH');
  await call(groupPath+'/calls',{callType:'audio',recipientIds:[b.user.id]},a.accessToken,403);
  await call(groupPath,{allowCalls:true},a.accessToken,200,'PATCH');
  await call(groupPath+'/calls',{callType:'audio',recipientIds:[]},a.accessToken,400);
  const room=await call(groupPath+'/calls',{callType:'video',recipientIds:[b.user.id,b.user.id]},a.accessToken,201);
  assert.equal(room.invited,1);
  const callPath='/group-calls/'+room.callId;
  assert.equal((await call(groupPath+'/calls/active',undefined,b.accessToken)).call.callId,room.callId);
  assert.ok((await call('/group-calls/incoming',undefined,b.accessToken)).calls.some(item=>item.callId===room.callId));
  await call(callPath,undefined,c.accessToken,403);
  await call(callPath+'/join',{},c.accessToken,403);
  await call(callPath+'/signal',{targetUserId:b.user.id,type:'offer',sdp:{type:'offer',sdp:'fixture-sdp'}},a.accessToken,403);
  await call(callPath+'/join',{},b.accessToken);
  assert.equal((await call(callPath,undefined,a.accessToken)).participants.filter(p=>p.state==='joined').length,2);
  await call(callPath+'/signal',{targetUserId:c.user.id,type:'offer',sdp:{type:'offer',sdp:'fixture-sdp'}},a.accessToken,403);
  const signal=await call(callPath+'/signal',{targetUserId:b.user.id,type:'offer',sdp:{type:'offer',sdp:'fixture-sdp'}},a.accessToken);
  const deliveredSignals=await call(callPath+'/signals?after=0',undefined,b.accessToken);
  assert.equal(deliveredSignals.signals.length,1);assert.equal(deliveredSignals.signals[0].id,signal.id);
  assert.equal((await call(callPath+'/signals?after=0',undefined,a.accessToken)).signals.length,0);
  await call(callPath+'/heartbeat',{muted:true,videoEnabled:false},b.accessToken);
  assert.equal((await call(callPath,undefined,a.accessToken)).participants.find(p=>p.userId===b.user.id).muted,true);
  await call(callPath+'/leave',{},b.accessToken);
  await call(callPath+'/signal',{targetUserId:b.user.id,type:'ice',candidate:{candidate:'fixture'}},a.accessToken,403);
  await call(callPath+'/leave',{},a.accessToken);
  assert.equal((await call(callPath,undefined,a.accessToken)).call.state,'ended');
  await call(callPath+'/join',{},b.accessToken,403);
  assert.ok((await call('/group-calls/history',undefined,b.accessToken)).calls.some(item=>item.callId===room.callId&&item.outcome==='answered'));
  await call('/group-calls/history',{},b.accessToken,200,'DELETE');
  assert.equal((await call('/group-calls/history',undefined,b.accessToken)).calls.length,0);
  assert.equal((await call('/group-calls/history',undefined,a.accessToken)).calls.length,1);
  await call('/groups/'+selected.groupId+'/exit',{},a.accessToken);
  assert.equal((await call('/groups/'+selected.groupId,undefined,b.accessToken)).group.role,'owner');
  await call('/groups/'+selected.groupId,{confirmDelete:true},b.accessToken,200,'DELETE');
  await call('/contacts/confirmed',{...confirm,saved:false},a.accessToken);
  assert.equal((await contacts()).length,0);
  await pool.query('INSERT INTO blocked_users(blocker_user_id,blocked_user_id) VALUES($1,$2)', [b.user.id,a.user.id]);
  assert.equal((await call('/contacts/sync',discovery,a.accessToken)).matches.length,0);
  await call('/conversations/direct',{peerUserId:b.user.id},a.accessToken,404);
  await call('/account/phone-change',{newPhoneE164:'+12025550113'},c.accessToken);
  assert.equal((await pool.query('SELECT id FROM verified_phone_numbers')).rowCount,0);
  const nextEmail='changed@example.test';
  const change={newEmail:nextEmail,verificationSessionId:(await code(nextEmail)).verificationSessionId};
  await call('/account/email-change',change,c.accessToken);
  await call('/account/email-change',change,c.accessToken,403);
  assert.equal((await code(nextEmail)).user.id,c.user.id);
  const limited='attempts@example.test';
  const challenge=await call('/auth/email-otp/request',{email:limited});
  const retry={email:limited,verificationSessionId:challenge.verificationSessionId};
  for (let i=0;i<5;i++) await call('/auth/email-otp/verify',{...retry,otpCode:'000000'},undefined,401);
  await call('/auth/email-otp/verify',{...retry,otpCode:sent.get(limited)},undefined,401);

  const owner=await register('broadcast_owner','+12025550199');
  const recipients=[];
  for(let index=0;index<10;index++){
    recipients.push(await register('broadcast_recipient_'+index,'+120255501'+String(20+index)));
  }
  // These are local transport/database regression cases. Deployed-server and Android delivery remain separate checks.
  for(const count of [2,5,10]){
    const targets=recipients.slice(0,count);
    const list=await call('/broadcasts/lists',{name:'Broadcast '+count,recipientUserIds:[...targets.map(peer=>peer.user.id),targets[0].user.id]},owner.accessToken,201);
    assert.equal(list.recipientCount,count);
    const messages=[];
    for(const target of targets){
      const direct=await call('/conversations/direct',{peerUserId:target.user.id},owner.accessToken);
      messages.push({recipientUserId:target.user.id,conversationId:direct.conversation.id,clientTempId:randomUUID(),
        ciphertextEnvelope:{ciphertextB64:Buffer.from('opaque transport fixture '+randomUUID()).toString('base64')}});
    }
    const dispatch={campaignId:randomUUID(),type:'text',messages};
    const connectedTargets=await Promise.all(targets.map(target=>connectTestDevice(target.accessToken)));
    try{
    await call('/broadcasts/lists/'+list.id+'/send',dispatch,owner.accessToken,202);
    await call('/broadcasts/lists/'+list.id+'/send',dispatch,owner.accessToken,202);
    const totals=await pool.query('SELECT COUNT(*)::int AS total FROM broadcast_delivery_records WHERE campaign_id=$1',[dispatch.campaignId]);
    assert.equal(totals.rows[0].total,count);
    for(const [index,target] of targets.entries()){
      const own=messages.find(message=>message.recipientUserId===target.user.id)!;
      const [event,received]=await connectedTargets[index].receive('42');
      assert.equal(event,'message:new');assert.equal(received.conversationId,own.conversationId);
      assert.deepEqual(received.ciphertextEnvelope,own.ciphertextEnvelope);
      connectedTargets[index].ws.send('42'+JSON.stringify(['message:delivered',{messageId:received.id}]));
      const history=await call('/conversations/'+own.conversationId+'/messages',undefined,target.accessToken);
      assert.equal(history.messages.filter((message:{clientTempId:string})=>message.clientTempId===own.clientTempId).length,1);
      assert.equal(history.messages.find((message:{clientTempId:string})=>message.clientTempId===own.clientTempId).body,'');
    }
    await call('/broadcasts/lists/'+list.id+'/send',{...dispatch,campaignId:randomUUID(),messages:[messages[0],messages[0]]},owner.accessToken,400);
    await call('/broadcasts/lists/'+list.id+'/send',{...dispatch,campaignId:randomUUID()},c.accessToken,404);
    }finally{for(const target of connectedTargets)target.ws.close();}
  }
  await call('/devices/push-token',{deviceId:owner.deviceId,fcmToken:'test-owner-device-token'},owner.accessToken,200,'PUT');
  const signedOutDevice = await connectTestDevice(owner.accessToken);
  const disconnect = new Promise<void>(resolve => signedOutDevice.ws.addEventListener('close',()=>resolve(),{once:true}));
  await call('/auth/logout',{},owner.accessToken);
  const timedOut = AbortSignal.timeout(3000);
  await Promise.race([disconnect,new Promise<never>((_, reject) =>
    timedOut.addEventListener('abort',()=>reject(timedOut.reason),{once:true}))]);
  assert.equal((await pool.query('SELECT 1 FROM notification_tokens WHERE device_id=$1',[owner.deviceId])).rowCount,0);
  await call('/auth/refresh',{refreshToken:owner.refreshToken,deviceId:owner.deviceId},undefined,401);
  await call('/conversations',undefined,owner.accessToken,401);
});
