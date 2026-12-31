import { Client } from 'pg';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { config } from '../config/env.js';
import { disconnectUserSockets } from '../middleware/auth.js';

export const revocationChannel = 'voxa_socket_revocations';
const revocation = z.object({ userId: z.string().uuid(), deviceId: z.string().uuid().optional() });

export function handleSharedRevocation(io: Server, payload: string): void {
  try {
    const event = revocation.safeParse(JSON.parse(payload));
    if (!event.success) return;
    const { userId, deviceId } = event.data;
    disconnectUserSockets(io, userId, current => !deviceId || current === deviceId);
  } catch {
    // Ignore notifications outside the application's typed event contract.
  }
}

// One direct PostgreSQL connection per process. A transaction-mode pooler
// cannot keep a LISTEN subscription attached to the application connection.
export function startSharedRevocation(io: Server) {
  let client: Client | undefined;
  let retry: NodeJS.Timeout | undefined;
  let heartbeat: NodeJS.Timeout | undefined;
  let stopped = false;
  let ready = false;

  const connect = async () => {
    if (stopped) return;
    const connection = new Client({
      connectionString: config.databaseUrl,
      connectionTimeoutMillis: 5000,
      query_timeout: 4000,
      keepAlive: true,
      application_name: 'zequ-revocation-listener',
    });
    client = connection;
    const disconnected = () => {
      if (client !== connection) return;
      client = undefined;
      ready = false;
      clearInterval(heartbeat);
      for (const socket of io.sockets.sockets.values()) socket.conn.close();
      void connection.end().catch(() => {});
      if (!stopped) {
        console.warn('Shared socket authorization listener unavailable; retrying.');
        retry = setTimeout(() => void connect(), 3000);
        retry.unref();
      }
    };
    connection.on('error', disconnected);
    connection.on('end', disconnected);
    connection.on('notification', notification => {
      if (notification.channel === revocationChannel && notification.payload) {
        handleSharedRevocation(io, notification.payload);
      }
    });
    try {
      await connection.connect();
      await connection.query(`LISTEN ${revocationChannel}`);
      const triggers = await connection.query(`
        SELECT 1 FROM pg_trigger
        WHERE NOT tgisinternal AND tgenabled IN ('O','A')
          AND ((tgrelid='auth_sessions'::regclass AND tgname='voxa_session_revocation_notice')
            OR (tgrelid='users'::regclass AND tgname='voxa_account_revocation_notice'))`);
      if (triggers.rowCount !== 2) throw new Error('Shared session revocation requires migration 010.');
      if (client === connection && !stopped) {
        ready = true;
        heartbeat = setInterval(() => void connection.query('SELECT 1').catch(disconnected), 5000);
        heartbeat.unref();
      }
    } catch {
      disconnected();
    }
  };
  void connect();

  return {
    isReady: () => ready,
    async close() {
      stopped = true;
      ready = false;
      clearTimeout(retry);
      clearInterval(heartbeat);
      const connection = client;
      client = undefined;
      await connection?.end().catch(() => {});
    },
  };
}
