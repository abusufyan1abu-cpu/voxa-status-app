import { Pool } from 'pg';
import { config } from '../config/env.js';

export const pool = new Pool({
  connectionString: config.databaseUrl || undefined,
  max: 25,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
