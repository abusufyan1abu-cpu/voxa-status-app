import { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { config } from '../config/env.js';
import { pool } from '../db/pool.js';
import { sendPushNotificationToUser } from '../services/pushService.js';

export function createSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: config.allowedOrigins,
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) {
      next(new Error('Unauthorized'));
      return;
    }
    try {
      const decoded = jwt.verify(token, config.jwtAccessSecret) as { sub: string; did: string };
      socket.data.userId = decoded.sub;
      socket.data.deviceId = decoded.did;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.data.userId as string;
    socket.join(`user:${userId}`);

    const updatePresence = () => {
      const room = io.sockets.adapter.rooms.get(`user:${userId}`);
      const online = Boolean(room && [...room].some(id => io.sockets.sockets.get(id)?.data.callsAvailable !== false));
      void pool.query(
        `UPDATE user_profiles SET online_status = $2::varchar, updated_at = NOW(),
           last_seen_at = CASE WHEN $2::varchar = 'offline' THEN NOW() ELSE last_seen_at END
         WHERE user_id = $1`,
        [userId, online ? 'online' : 'offline']
      ).catch((error: { code?: string }) => {
        if (error.code !== '57P01') {
          console.warn('VOXA could not update presence', { code: /^[A-Z0-9_]{3,24}$/.test(error.code ?? '') ? error.code : 'UNKNOWN' });
        }
      });
    };
    updatePresence();
    socket.on('presence:available', (available: unknown) => {
      if (typeof available !== 'boolean' || socket.data.callsAvailable === available) return;
      socket.data.callsAvailable = available;
      updatePresence();
    });

    socket.on(
      'message:send',
      async (
        payload: {
          clientTempId: string;
          conversationId: string;
          type: string;
          isViewOnce?: boolean;
          ciphertextEnvelope?: Record<string, unknown>;
          replyToMessageId?: string | null;
          expiresAt?: string | null;
        },
        ack?: (res: { ok: boolean; serverId?: string; status?: string; error?: string }) => void
      ) => {
        try {
          if (
            !payload?.ciphertextEnvelope ||
            typeof payload.ciphertextEnvelope.ciphertextB64 !== 'string'
          ) {
            ack?.({ ok: false, error: 'Encrypted ciphertextEnvelope required.' });
            return;
          }

          // Verify caller membership and group admin send permissions before storing/relaying
          const conv = await pool.query<{
            type: string;
            direct_pair_key: string | null;
            group_id: string | null;
            only_admins_can_send: boolean | null;
          }>(
            `SELECT c.type, c.direct_pair_key, c.group_id, g.only_admins_can_send
             FROM conversations c
             LEFT JOIN groups g ON g.id = c.group_id
             WHERE c.id = $1`,
            [payload.conversationId]
          );
          const c = conv.rows[0];
          if (!c) {
            ack?.({ ok: false, error: 'Conversation not found.' });
            return;
          }

          let recipientIds: string[] = [];
          if (c.type === 'direct' && c.direct_pair_key) {
            const participants = c.direct_pair_key.split(':');
            if (!participants.includes(userId)) {
              ack?.({ ok: false, error: 'Forbidden conversation.' });
              return;
            }
            recipientIds = participants.filter((id) => id !== userId);

            // Enforce blocked users check for 1-to-1 messages
            if (recipientIds[0]) {
              const blocked = await pool.query(
                `SELECT 1 FROM blocked_users
                 WHERE (blocker_user_id = $1 AND blocked_user_id = $2)
                    OR (blocker_user_id = $2 AND blocked_user_id = $1)`,
                [userId, recipientIds[0]]
              );
              if (blocked.rows[0]) {
                ack?.({ ok: false, error: 'Messaging blocked.' });
                return;
              }
            }
          } else if (c.type === 'group' && c.group_id) {
            const memberRow = await pool.query<{ role: string | null }>(
              `SELECT ga.role
               FROM group_members gm
               LEFT JOIN group_administrators ga ON ga.group_id = gm.group_id AND ga.user_id = gm.user_id
               WHERE gm.group_id = $1 AND gm.user_id = $2`,
              [c.group_id, userId]
            );
            if (!memberRow.rows[0]) {
              ack?.({ ok: false, error: 'Not a group member.' });
              return;
            }
            if (c.only_admins_can_send && !memberRow.rows[0].role) {
              ack?.({ ok: false, error: 'Only administrators can send messages.' });
              return;
            }
            const gm = await pool.query<{ user_id: string }>(
              `SELECT user_id FROM group_members WHERE group_id = $1 AND user_id <> $2`,
              [c.group_id, userId]
            );
            recipientIds = gm.rows.map((r) => r.user_id);
          }

          const isViewOnce = Boolean(
            payload.isViewOnce && ['image', 'video', 'voice'].includes(payload.type)
          );

          const msgRes = await pool.query<{ id: string; created_at: Date }>(
            `INSERT INTO messages (client_temp_id, conversation_id, sender_id, message_type, is_view_once, ciphertext_envelope, reply_to_message_id, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
             ON CONFLICT (sender_id, client_temp_id) DO UPDATE SET ciphertext_envelope = excluded.ciphertext_envelope
             RETURNING id, created_at`,
            [
              payload.clientTempId,
              payload.conversationId,
              userId,
              payload.type || 'text',
              isViewOnce,
              JSON.stringify(payload.ciphertextEnvelope),
              payload.replyToMessageId ?? null,
              payload.expiresAt ?? null,
            ]
          );

          const serverId = msgRes.rows[0].id;
          ack?.({ ok: true, serverId, status: 'sent' });

          for (const rid of recipientIds) {
            await pool.query(
              `INSERT INTO message_delivery_receipts (message_id, recipient_user_id, status)
               VALUES ($1, $2, 'sent') ON CONFLICT DO NOTHING`,
              [serverId, rid]
            );
            io.to(`user:${rid}`).emit('message:new', {
              id: serverId,
              clientTempId: payload.clientTempId,
              conversationId: payload.conversationId,
              senderId: userId,
              type: payload.type,
              isViewOnce,
              body: '',
              ciphertextEnvelope: payload.ciphertextEnvelope,
              expiresAt: payload.expiresAt ?? null,
              status: 'sent',
              isEdited: false,
              deletedForEveryone: false,
              createdAt: msgRes.rows[0].created_at.toISOString(),
            });
            // Privacy-preserving push alert: never leak plaintext contents to FCM
            await sendPushNotificationToUser(rid, 'VOXA', 'New encrypted message', {
              type: 'message',
              conversationId: payload.conversationId,
            });
          }
        } catch {
          ack?.({ ok: false });
        }
      }
    );

    socket.on(
      'message:delete-everyone',
      async ({ messageId, recipientIds }: { messageId: string; recipientIds?: string[] }) => {
        const resDel = await pool.query<{ conversation_id: string }>(
          `UPDATE messages
           SET deleted_for_everyone = TRUE, ciphertext_envelope = '{"deletedForEveryone":true}'::jsonb
           WHERE id = $1 AND sender_id = $2
           RETURNING conversation_id`,
          [messageId, userId]
        );
        if (resDel.rows[0] && Array.isArray(recipientIds)) {
          for (const rid of recipientIds) {
            io.to(`user:${rid}`).emit('message:deleted', {
              messageId,
              conversationId: resDel.rows[0].conversation_id,
            });
          }
        }
      }
    );

    socket.on('message:delivered', async ({ messageId }: { messageId: string }) => {
      await pool.query(
        `UPDATE message_delivery_receipts SET status = 'delivered', delivered_at = NOW(), updated_at = NOW()
         WHERE message_id = $1 AND recipient_user_id = $2`,
        [messageId, userId]
      );
    });

    socket.on('message:read', async ({ messageId }: { messageId: string }) => {
      const rr = await pool.query<{ read_receipts_enabled: boolean }>(
        `SELECT COALESCE(read_receipts_enabled, TRUE) AS read_receipts_enabled FROM user_privacy_settings WHERE user_id = $1`,
        [userId]
      );
      if (rr.rows[0] && !rr.rows[0].read_receipts_enabled) return;
      await pool.query(
        `UPDATE message_delivery_receipts SET status = 'read', read_at = NOW(), updated_at = NOW()
         WHERE message_id = $1 AND recipient_user_id = $2`,
        [messageId, userId]
      );
    });

    socket.on('call:signal', async (
      signal: { targetUserId?: string } & Record<string, unknown>,
      ack?: (result: { ok: boolean; error?: string }) => void
    ) => {
      if (!signal?.targetUserId || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(signal.targetUserId)) {
        ack?.({ ok: false, error: 'Invalid contact.' });
        return;
      }
      try {
      // Enforce blocked user and contact-only call privacy on signaling
      const blocked = await pool.query(
        `SELECT 1 FROM blocked_users
         WHERE (blocker_user_id = $1 AND blocked_user_id = $2)
            OR (blocker_user_id = $2 AND blocked_user_id = $1)`,
        [userId, signal.targetUserId]
      );
      if (blocked.rows[0]) {
        ack?.({ ok: false, error: 'Call unavailable for this contact.' });
        return;
      }

      const priv = await pool.query<{ calls_contacts_only: boolean }>(
        `SELECT calls_contacts_only FROM user_privacy_settings WHERE user_id = $1`,
        [signal.targetUserId]
      );
      if (priv.rows[0]?.calls_contacts_only) {
        const contact = await pool.query(
          `SELECT 1 FROM user_contacts WHERE owner_user_id = $1 AND contact_user_id = $2`,
          [signal.targetUserId, userId]
        );
        if (!contact.rows[0]) {
          ack?.({ ok: false, error: 'This person only accepts calls from their saved contacts.' });
          return;
        }
      }

      const room = `user:${signal.targetUserId}`;
      let destination: string | string[] = room;
      if (signal.type === 'offer') {
        destination = (await io.in(room).fetchSockets())
          .filter(device => device.data.callsAvailable !== false)
          .map(device => device.id);
        if (!destination.length) {
          ack?.({ ok: false, error: 'The other phone is offline or VOXA is closed. Ask the person to open VOXA before calling.' });
          return;
        }
      }
      io.to(destination).emit('call:signal', {
        ...signal,
        fromUserId: userId,
      });
      ack?.({ ok: true });
      } catch {
        ack?.({ ok: false, error: 'The call server is temporarily unavailable.' });
      }
    });

    socket.on('disconnect', updatePresence);
  });

  return io;
}
