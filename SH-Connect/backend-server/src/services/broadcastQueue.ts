import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { Server as SocketIOServer } from 'socket.io';
import { config } from '../config/env.js';
import { pool } from '../db/pool.js';
import { sendPushNotificationToUser } from './pushService.js';

export const redisConnection = new Redis(config.redisUrl, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});

export const broadcastQueue = new Queue('voxa-broadcast-dispatch', {
  connection: redisConnection as never,
});

export function startBroadcastWorker(io: SocketIOServer): Worker {
  const worker = new Worker(
    'voxa-broadcast-dispatch',
    async (job) => {
      const { campaignId, ownerUserId, recipientUserId, messageType, ciphertextEnvelope } = job.data as {
        campaignId: string;
        ownerUserId: string;
        recipientUserId: string;
        messageType: string;
        ciphertextEnvelope: Record<string, unknown>;
      };

      try {
        const safety = await pool.query<{ blocked: boolean; consent_status: string | null }>(
          `SELECT
            EXISTS(
              SELECT 1 FROM blocked_users
              WHERE (blocker_user_id = $2 AND blocked_user_id = $1)
                 OR (blocker_user_id = $1 AND blocked_user_id = $2)
            ) AS blocked,
            (SELECT consent_status FROM recipient_consent
             WHERE sender_user_id = $1 AND recipient_user_id = $2) AS consent_status`,
          [ownerUserId, recipientUserId]
        );

        const row = safety.rows[0];
        if (row?.blocked || row?.consent_status === 'unsubscribed' || row?.consent_status === 'blocked') {
          await pool.query(
            `UPDATE broadcast_delivery_records
             SET status = 'failed', failure_reason = 'Recipient unsubscribed or blocked', updated_at = NOW()
             WHERE campaign_id = $1 AND recipient_user_id = $2`,
            [campaignId, recipientUserId]
          );
          return;
        }

        const pairKey = [ownerUserId, recipientUserId].sort().join(':');
        const convRes = await pool.query<{ id: string }>(
          `INSERT INTO conversations (type, direct_pair_key)
           VALUES ('direct', $1)
           ON CONFLICT (direct_pair_key) DO UPDATE SET updated_at = NOW()
           RETURNING id`,
          [pairKey]
        );
        const conversationId = convRes.rows[0].id;
        const clientTempId = `bc_${campaignId}_${recipientUserId}`;

        const msgRes = await pool.query<{ id: string; created_at: Date }>(
          `INSERT INTO messages (client_temp_id, conversation_id, sender_id, message_type, ciphertext_envelope)
           VALUES ($1, $2, $3, $4, $5::jsonb)
           ON CONFLICT (sender_id, client_temp_id) DO UPDATE SET ciphertext_envelope = excluded.ciphertext_envelope
           RETURNING id, created_at`,
          [clientTempId, conversationId, ownerUserId, messageType, JSON.stringify(ciphertextEnvelope)]
        );
        const messageId = msgRes.rows[0].id;

        await pool.query(
          `INSERT INTO message_delivery_receipts (message_id, recipient_user_id, status)
           VALUES ($1, $2, 'sent')
           ON CONFLICT (message_id, recipient_user_id) DO NOTHING`,
          [messageId, recipientUserId]
        );

        await pool.query(
          `UPDATE broadcast_delivery_records
           SET message_id = $1, status = 'sent', updated_at = NOW()
           WHERE campaign_id = $2 AND recipient_user_id = $3`,
          [messageId, campaignId, recipientUserId]
        );

        io.to(`user:${recipientUserId}`).emit('message:new', {
          id: messageId,
          clientTempId,
          conversationId,
          senderId: ownerUserId,
          type: messageType,
          body: '',
          ciphertextEnvelope,
          status: 'sent',
          isEdited: false,
          deletedForEveryone: false,
          createdAt: msgRes.rows[0].created_at.toISOString(),
        });

        await sendPushNotificationToUser(recipientUserId, 'VOXA', 'New encrypted message', {
          type: 'broadcast',
          conversationId,
        });
      } catch (err) {
        await pool.query(
          `UPDATE broadcast_delivery_records
           SET status = 'failed', failure_reason = $3, updated_at = NOW()
           WHERE campaign_id = $1 AND recipient_user_id = $2`,
          [campaignId, recipientUserId, (err as Error).message.slice(0, 200)]
        );
        throw err;
      }
    },
    { connection: redisConnection as never, concurrency: 20 }
  );

  return worker;
}
