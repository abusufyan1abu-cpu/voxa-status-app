import { readFile } from 'node:fs/promises';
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
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
