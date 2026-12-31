import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {testPostgres} from './testPostgres.js';
import {stageMediaBytes} from '../src/services/mediaByteStream.js';

test('real PostgreSQL binary COPY preserves exact bytes and transactional rollback',async()=>{
 const fixture=await testPostgres(),pool=new pg.Pool({connectionString:fixture.connectionString,max:1});
 const root=await mkdtemp(join(tmpdir(),'zequ-copy-test-')),file=join(root,'fixture.bin'),bytes=Buffer.from([0,1,2,255,10,13,0,44]);await writeFile(file,bytes);
 const client=await pool.connect();try{await client.query('BEGIN');await stageMediaBytes(client,file,bytes.length);const result=await client.query('SELECT bytes FROM pg_temp.zequ_upload_payload');assert.deepEqual(result.rows[0].bytes,bytes);await client.query('ROLLBACK');assert.equal((await client.query("SELECT to_regclass('pg_temp.zequ_upload_payload') AS table")).rows[0].table,null);}finally{client.release();await pool.end();await fixture.db.close();await rm(root,{recursive:true,force:true});}
});

test('streaming COPY needs no superuser or server-file permissions',async()=>{
 const fixture=await testPostgres(),pool=new pg.Pool({connectionString:fixture.connectionString,max:1}),role='zequ_copy_'+randomUUID().replace(/-/g,'');
 const root=await mkdtemp(join(tmpdir(),'zequ-copy-role-')),file=join(root,'fixture.bin'),bytes=Buffer.from([0,255,45,10]);await writeFile(file,bytes);const client=await pool.connect();
 try{await client.query('CREATE ROLE "'+role+'" NOLOGIN NOSUPERUSER');await client.query('SET ROLE "'+role+'"');await client.query('BEGIN');await stageMediaBytes(client,file,bytes.length);assert.deepEqual((await client.query('SELECT bytes FROM pg_temp.zequ_upload_payload')).rows[0].bytes,bytes);await client.query('ROLLBACK');}
 finally{await client.query('ROLLBACK').catch(()=>{});await client.query('RESET ROLE');await client.query('DROP ROLE IF EXISTS "'+role+'"');client.release();await pool.end();await fixture.db.close();await rm(root,{recursive:true,force:true});}
});
