import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {testPostgres} from './testPostgres.js';
import {applySchema} from '../src/db/applySchema.js';
import {hasStatusEncryptionSchema} from '../src/services/securityReadiness.js';

test('Actual migration runner stages Status v2 only on explicit opt-in and preserves existing data on repeat/disable',async t=>{
 const fixture=await testPostgres(),pool=new pg.Pool({connectionString:fixture.connectionString,max:1});
 t.after(async()=>{await pool.end();await fixture.db.close();});
 delete process.env.ZEQU_STATUS_E2EE_SCHEMA;delete process.env.ZEQU_STATUS_E2EE_ENABLED;
 const schema=new URL('../../database/schema.sql',import.meta.url);await applySchema(pool,schema);
 assert.equal((await pool.query("SELECT to_regclass('public.status_updates_v2') AS name")).rows[0].name,null);
 assert.equal(await hasStatusEncryptionSchema(pool),false);
 await pool.query("INSERT INTO users(phone_e164,phone_sha256,email,username)VALUES('+971555999888',repeat('a',64),'migration-fixture@example.test','migration-fixture')");
 process.env.ZEQU_STATUS_E2EE_SCHEMA='true';await applySchema(pool,schema);await applySchema(pool,schema);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM voxa_schema_migrations WHERE version='011_status_e2ee_v2'")).rows[0].n,1);
 assert.equal(await hasStatusEncryptionSchema(pool),true);
 for(const table of ['status_updates_v2','status_e2ee_intents','status_e2ee_device_keys','status_viewers_v2'])assert.equal((await pool.query('SELECT to_regclass($1)::text AS name',['public.'+table])).rows[0].name,table);
 delete process.env.ZEQU_STATUS_E2EE_SCHEMA;await applySchema(pool,schema);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM users WHERE username='migration-fixture'")).rows[0].n,1);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM status_updates_v2')).rows[0].n,0);
});
