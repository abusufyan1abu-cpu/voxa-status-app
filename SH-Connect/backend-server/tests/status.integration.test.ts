import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import {testPostgres} from './testPostgres.js';

test('status text, photo and video enforce the publication audience and media access', async t => {
  const native=await testPostgres(),pg=native.db,socket=native.socket;
  const schema = await readFile(new URL('../../database/schema.sql',import.meta.url),'utf8');
  await pg.exec(schema.replace(/^ALTER TABLE status_updates ADD COLUMN IF NOT EXISTS .*;$/gm,''));
  const migration = await readFile(new URL('../../database/migrations/002_status_audience_and_media.sql',import.meta.url),'utf8');
  await pg.exec(migration);
  await pg.exec(migration);
  await pg.exec(await readFile(new URL('../../database/migrations/003_encrypted_media.sql',import.meta.url),'utf8'));

  const ids = [randomUUID(),randomUUID(),randomUUID(),randomUUID()];
  const devices=new Map(ids.map(id=>[id,randomUUID()]));
  const [owner,selected,other,stranger] = ids;
  for (const [index,id] of ids.entries()) {
    await pg.query('INSERT INTO users(id,phone_e164,phone_sha256,email,username) VALUES ($1,$2,$3,$4,$5)',
      [id,`+97155500000${index}`,String(index).repeat(64),`test${index}@example.test`,`tester${index}`]);
    await pg.query('INSERT INTO user_profiles(user_id,full_name) VALUES ($1,$2)',[id,`Tester ${index}`]);
    await pg.query('INSERT INTO devices(id,user_id) VALUES($1,$2)',[devices.get(id),id]);
    await pg.query("INSERT INTO auth_sessions(user_id,device_id,refresh_token_sha256,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '1 day')",[id,devices.get(id),randomUUID().replace(/-/g,'').repeat(2)]);
    if (index===1 || index===2) await pg.query(
      'INSERT INTO user_contacts(owner_user_id,contact_user_id,saved_name,phone_sha256) VALUES ($1,$2,$3,$4)',
      [owner,id,`Contact ${index}`,String(index).repeat(64)]);
  }

  process.env.DATABASE_URL = native.connectionString;
  process.env.JWT_ACCESS_SECRET = randomUUID()+randomUUID();
  process.env.NODE_ENV='test';
  const { statusRouter } = await import('../src/routes/statusRoutes.js');
  const { issueAccessToken } = await import('../src/middleware/auth.js');
  const { pool } = await import('../src/db/pool.js');
  pool.options.max=2;
  const app = express();
  app.use(express.json());
  app.use('/api/v1',statusRouter);
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => { server.close(); await pool.end(); await socket.stop(); await pg.close(); });
  const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/status`;
  const tokens = new Map(ids.map(id=>[id,issueAccessToken(id,devices.get(id)!)]));

  const expected=(scope:string,ids:string[])=>JSON.stringify([scope,ids]);
  async function request(viewer:string | undefined, path='', options:RequestInit={}) {
    const headers=new Headers(options.headers);
    if(viewer) headers.set('Authorization',`Bearer ${tokens.get(viewer)}`);
    if(typeof options.body==='string') headers.set('Content-Type','application/json');
    return fetch(url+path,{...options,headers});
  }
  const json = (method:string,value:unknown) => ({method,body:JSON.stringify(value)});
  async function getId(response:Response) {
    assert.equal(response.status,201,await response.clone().text());
    return (await response.json()).id as string;
  }
  async function listing(viewer:string) {
    const res=await request(viewer);
    assert.equal(res.status,200);
    return new Set((await res.json()).statuses.map((item:{id:string})=>item.id));
  }

  assert.equal((await request(owner,'/audience',json('PUT',{scope:'only_with',ids:[stranger]}))).status,400);
  assert.equal((await request(owner,'/audience',json('PUT',{scope:'only_with',ids:[selected]}))).status,200);
  const prefs=await (await request(owner,'/audience')).json();
  assert.deepEqual(prefs.ids,[selected]);
  assert.equal((await request(owner,'',json('POST',{mediaType:'text',textContent:'Wrong audience',expectedAudience:expected('contacts',[])}))).status,409);
  const selectedStatus=await getId(await request(owner,'',json('POST',{mediaType:'text',textContent:'Selected contacts',expectedAudience:expected('only_with',[selected])})));

  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=','base64');
  const video=await readFile(new URL('./fixtures/status.mp4',import.meta.url));
  async function upload(type:'image'|'video',bytes:Uint8Array<ArrayBufferLike>,audience:string) {
    const form=new FormData();
    form.append('mediaType',type);
    form.append('expectedAudience',audience);
    form.append('textContent','Actual Android caption');
    form.append('clientRequestId','streq_'+randomUUID());
    form.append('file',new Blob([Uint8Array.from(bytes)],{type:type==='image'?'image/png':'video/mp4'}),type==='image'?'photo.png':'video.mp4');
    return getId(await request(owner,'',{method:'POST',body:form}));
  }
  const photo=await upload('image',png,expected('only_with',[selected]));
  const selectedClip=await upload('video',video,expected('only_with',[selected]));
  // Regression: a Status photo over the old 10 MB cap is accepted without changing chat-photo policy.
  const largerPhoto=new Uint8Array(11_000_000);largerPhoto.set(png);
  const largePhotoId=await upload('image',largerPhoto,expected('only_with',[selected]));
  assert.equal((await request(owner,'/'+largePhotoId,{method:'DELETE'})).status,200);
  // Caller-supplied duration cannot override the actual MP4 container/track duration.
  const long=Buffer.from(video),movie=long.indexOf(Buffer.from('mvhd'));assert.ok(movie>=0);
  assert.equal(long[movie+4],0);long.writeUInt32BE(31*long.readUInt32BE(movie+16),movie+20);
  const rejectedForm=new FormData();rejectedForm.append('mediaType','video');rejectedForm.append('expectedAudience',expected('only_with',[selected]));rejectedForm.append('durationMs','1000');rejectedForm.append('file',new Blob([long]),'too-long.mp4');
  const rejected=await request(owner,'',{method:'POST',body:rejectedForm});assert.equal(rejected.status,400);assert.match((await rejected.json()).message,/30 seconds/);
  assert.equal((await request(owner,'/audience',json('PUT',{scope:'except',ids:[selected]}))).status,200);
  const clip=await upload('video',video,expected('except',[selected]));

  assert.deepEqual(await listing(selected),new Set([selectedStatus,photo,selectedClip]));
  assert.deepEqual(await listing(other),new Set([clip]));
  assert.deepEqual(await listing(stranger),new Set());
  assert.deepEqual(await listing(owner),new Set([selectedStatus,photo,selectedClip,clip]));
  assert.equal((await request(undefined,`/${photo}/media`)).status,401);
  assert.equal((await request(other,`/${photo}/media`)).status,404);
  assert.equal((await request(other,`/${selectedClip}/media`)).status,404);
  assert.equal((await request(selected,`/${clip}/media`)).status,404);
  const servedPhoto=await request(selected,`/${photo}/media`);
  assert.deepEqual(Buffer.from(await servedPhoto.arrayBuffer()),png);
  const servedSelectedClip=await request(selected,`/${selectedClip}/media`);
  assert.deepEqual(Buffer.from(await servedSelectedClip.arrayBuffer()),video);
  const servedClip=await request(other,`/${clip}/media`,{headers:{Range:'bytes=0-15'}});
  assert.equal(servedClip.status,206);
  assert.deepEqual(Buffer.from(await servedClip.arrayBuffer()),video.subarray(0,16));


  assert.equal((await request(undefined,`/${selectedStatus}/viewers`)).status,401);
  assert.equal((await request(selected,`/${selectedStatus}/viewers`)).status,404,'A recipient cannot list another author’s viewers');
  assert.equal((await request(other,`/${selectedStatus}/view`,{method:'POST'})).status,404,'Outside audience cannot record a view');
  assert.deepEqual(await (await request(owner,`/${selectedStatus}/view`,{method:'POST'})).json(),{recorded:false},'Own opens do not inflate views');
  for(let repeat=0;repeat<2;repeat++)assert.deepEqual(await (await request(selected,`/${selectedStatus}/view`,{method:'POST'})).json(),{recorded:true},'Reopening is idempotent and still acknowledged');
  const viewers=await (await request(owner,`/${selectedStatus}/viewers`)).json();
  assert.equal(viewers.total,1);assert.equal(viewers.viewers.length,1);assert.equal(viewers.viewers[0].userId,selected);assert.equal(viewers.hasMore,false);assert.ok(Number.isFinite(Date.parse(viewers.viewers[0].viewedAt)));
  assert.equal('email' in viewers.viewers[0],false);assert.equal('phoneE164' in viewers.viewers[0],false);
  const ownerFeed=await (await request(owner)).json();assert.equal(ownerFeed.statuses.find((x:{id:string})=>x.id===selectedStatus).viewCount,1);
  await pg.query(`INSERT INTO user_privacy_settings(user_id,profile_photo_scope) VALUES($1,'nobody') ON CONFLICT(user_id) DO UPDATE SET profile_photo_scope='nobody'`,[selected]);
  await pg.query(`UPDATE user_profiles SET avatar_url='private-fixture-photo' WHERE user_id=$1`,[selected]);
  const privatePhoto=await (await request(owner,`/${selectedStatus}/viewers`)).json();assert.equal(privatePhoto.viewers[0].avatarUrl,null);
  await pg.query(`INSERT INTO blocked_users(blocker_user_id,blocked_user_id) VALUES($1,$2)`,[owner,selected]);
  assert.equal((await request(selected,`/${selectedStatus}/view`,{method:'POST'})).status,404);
  await pg.query('DELETE FROM blocked_users WHERE blocker_user_id=$1 AND blocked_user_id=$2',[owner,selected]);
  await pg.query(`UPDATE status_updates SET expires_at=NOW()-INTERVAL '1 second' WHERE id=$1`,[selectedStatus]);
  assert.equal((await request(owner,`/${selectedStatus}/viewers`)).status,404);assert.equal((await request(selected,`/${selectedStatus}/view`,{method:'POST'})).status,404);
  await pg.query('UPDATE status_updates SET expires_at=NOW()-interval \'1 second\' WHERE id=$1',[photo]);
  assert.equal((await request(selected,`/${photo}/media`)).status,404);
  // Three-account regression: both saved contacts' new updates must be visible back to the owner.
  // Keep publication-time audience privacy; do not broaden access based on a viewer's address book.
  const brothersStatuses:string[]=[];
  for(const [index,author] of [selected,other].entries()){
    await pg.query('INSERT INTO user_contacts(owner_user_id,contact_user_id,saved_name,phone_sha256) VALUES($1,$2,$3,$4)',[author,owner,'Saved family contact',String(index+5).repeat(64)]);
    assert.equal((await request(author,'/audience',json('PUT',{scope:'contacts',ids:[]}))).status,200);
    const resolvedAudience=await (await request(author,'/audience')).json();
    assert.ok(resolvedAudience.contacts.some((contact:{id:string})=>contact.id===owner));
    brothersStatuses.push(await getId(await request(author,'',json('POST',{mediaType:'text',textContent:'Family fixture '+index,expectedAudience:expected('contacts',[])}))));
  }
  const familyFeed=await listing(owner);
  for(const id of brothersStatuses)assert.ok(familyFeed.has(id),'A saved eligible author\u2019s active Status must appear in the recipient feed');
  const outsiderFeed=await listing(stranger);
  for(const id of brothersStatuses)assert.equal(outsiderFeed.has(id),false,'Unrelated viewers must not gain access through the refresh fix');
});
