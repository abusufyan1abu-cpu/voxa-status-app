import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';

export async function applySchema(pool: Pool, schemaFile: string | URL): Promise<void> {
  // PostgreSQL 15 provides gen_random_uuid() without the optional pgcrypto extension.
  const sql = (await readFile(schemaFile, 'utf8')).replace(/^CREATE EXTENSION IF NOT EXISTS pgcrypto;\r?$/m, '');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(1879829631, 2)');
    await client.query(`CREATE TABLE IF NOT EXISTS voxa_schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    const existing = await client.query(
      'SELECT version FROM voxa_schema_migrations WHERE version = $1', ['voxa-baseline-1']
    );
    if (!existing.rowCount) {
      await client.query(sql);
      await client.query('INSERT INTO voxa_schema_migrations (version) VALUES ($1)', ['voxa-baseline-1']);
    }
    const versions=['002_status_audience_and_media','003_encrypted_media','004_pending_calls','005_presence_expiry','006_group_management','007_view_once_media','008_profile_links','009_group_tools_and_calls','010_socket_revocations'];
    if(process.env.ZEQU_STATUS_E2EE_SCHEMA==='true'||process.env.ZEQU_STATUS_E2EE_ENABLED==='true')versions.push('011_status_e2ee_v2');
    for (const version of versions) {
      const applied=await client.query('SELECT 1 FROM voxa_schema_migrations WHERE version=$1',[version]);
      if (applied.rowCount) continue;
      const schemaPath = schemaFile instanceof URL ? fileURLToPath(schemaFile) : schemaFile;
      const migration=await readFile(join(dirname(schemaPath),'migrations',version+'.sql'),'utf8');
      await client.query(migration.replace(/^\s*(BEGIN|COMMIT);\s*$/gm,''));
      await client.query('INSERT INTO voxa_schema_migrations(version) VALUES($1)',[version]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
