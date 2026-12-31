import test from 'node:test';import assert from 'node:assert/strict';import {testPostgres} from './testPostgres.js';
test('health verifies actual migration marker and enabled revocation triggers',async t=>{
 const native=await testPostgres();process.env.DATABASE_URL=native.connectionString;process.env.NODE_ENV='test';
 const {pool}=await import('../src/db/pool.js');const {applySchema}=await import('../src/db/applySchema.js');const {hasSessionRevocationSchema}=await import('../src/services/securityReadiness.js');
 t.after(async()=>{await pool.end();await native.db.close();});
 assert.equal(await hasSessionRevocationSchema(pool),false);
 await applySchema(pool,new URL('../../database/schema.sql',import.meta.url));assert.equal(await hasSessionRevocationSchema(pool),true);
 await pool.query('ALTER TABLE auth_sessions DISABLE TRIGGER voxa_session_revocation_notice');assert.equal(await hasSessionRevocationSchema(pool),false);
 await pool.query('ALTER TABLE auth_sessions ENABLE TRIGGER voxa_session_revocation_notice');assert.equal(await hasSessionRevocationSchema(pool),true);
 await pool.query("DELETE FROM voxa_schema_migrations WHERE version='010_socket_revocations'");assert.equal(await hasSessionRevocationSchema(pool),false);
});
