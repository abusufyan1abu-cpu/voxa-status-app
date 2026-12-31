import { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { config } from '../config/env.js';
import { pool } from '../db/pool.js';
import { sendPushNotificationToUser } from '../services/pushService.js';
import {directCallSignal,saveCallSignal} from '../services/callState.js';
import {deleteOwnMessage} from '../services/messageDeletion.js';
import {activeSocketSession} from '../middleware/auth.js';
import {callOfferBudget,globalSocketBudget,globalSocketByteBudget,handshakeBudget,messageWork,receiptWork,socketByteBudget,socketClientAddress,socketEventBudget} from '../middleware/trafficGuard.js';

export function createSocketServer(httpServer: HttpServer, sharedAuthorizationReady = () => true): SocketIOServer {
  const allowedOrigins = new Set(config.allowedOrigins);
  for (const url of [config.apiBaseUrl, process.env.RENDER_EXTERNAL_URL]) {
    if (!url) continue;
    const origin = URL.parse(url)?.origin;
    if (origin && origin !== 'null') allowedOrigins.add(origin);
  }
  const io = new SocketIOServer(httpServer, {
    maxHttpBufferSize:8*1024*1024,
    perMessageDeflate:false,
    allowRequest: (request, callback) => {
      const origin = request.headers.origin;
      // Android clients can omit Origin. Browser clients must be on the configured allowlist.
      const allowedOrigin = origin === undefined || allowedOrigins.has(origin);
      callback(null, sharedAuthorizationReady() && allowedOrigin && handshakeBudget.take(socketClientAddress(request)).allowed);
    },
    cors: {
      origin: [...allowedOrigins],
      credentials: true,
    },
  });

  io.use(async(socket, next) => {
    if (!sharedAuthorizationReady()) {
      next(new Error('Service temporarily unavailable'));
      return;
    }
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) {
      next(new Error('Unauthorized'));
      return;
    }
    try {
      const decoded = jwt.verify(token, config.jwtAccessSecret) as { sub: string; did: string;exp:number };
      if(typeof decoded.sub!=='string'||typeof decoded.did!=='string'||typeof decoded.exp!=='number')throw new Error('Invalid account claims.');
      if(!await activeSocketSession(decoded.sub,decoded.did)||!sharedAuthorizationReady())throw new Error('Session inactive.');
      const address=socketClientAddress(socket.request);
      if(io.sockets.sockets.size>=200||(io.sockets.adapter.rooms.get('user:'+decoded.sub)?.size??0)>=12||[...io.sockets.sockets.values()].filter(peer=>peer.data.clientIp===address).length>=48){next(new Error('VOXA is busy. Please retry shortly.'));return;}
      socket.data.userId = decoded.sub;
      socket.data.clientIp=address;
      socket.data.deviceId = decoded.did;
      socket.data.expiresAt=decoded.exp*1000;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.data.userId as string;
    socket.join(`user:${userId}`);
    const expiry=setTimeout(()=>socket.conn.close(),Math.max(1,socket.data.expiresAt-Date.now()));
    const checkSession = () => activeSocketSession(userId, socket.data.deviceId)
      .then(active => {
        if (!active) socket.disconnect(true);
        else if (!sharedAuthorizationReady()) socket.conn.close();
      })
      .catch(() => socket.conn.close());
    // Check again after joining to cover a revocation committed during the handshake.
    void checkSession();
    const sessionCheck = setInterval(() => void checkSession(), 60000);
    socket.on('disconnect',()=>{clearTimeout(expiry);clearInterval(sessionCheck);});
    socket.use((packet,next)=>{
      if (!sharedAuthorizationReady()) {
        socket.conn.close();
        return;
      }
      const event=packet[0],payload=packet[1];
      if(['message:send','message:delete-everyone','message:delivered','message:read','call:signal'].includes(event)&&(!payload||typeof payload!=='object'||Array.isArray(payload))){
        const ack=packet.at(-1);if(typeof ack==='function')ack({ok:false,error:'Invalid event payload.'});return;
      }
      const ack=packet.at(-1);const cost=Math.max(1,Math.ceil(Buffer.byteLength(JSON.stringify(packet.slice(1).filter(item=>typeof item!=='function')))/65536));
      if(!globalSocketBudget.take('events').allowed||!socketEventBudget.take(userId).allowed||!globalSocketByteBudget.take('bytes',cost).allowed||!socketByteBudget.take(userId,cost).allowed){
        if(typeof ack==='function')ack({ok:false,error:'Too much traffic. Please retry shortly.'});return;
      }
      next();
    });

    const updatePresence = () => {
      const room = io.sockets.adapter.rooms.get(`user:${userId}`);
      const online = Boolean(room && [...room].some(id => io.sockets.sockets.get(id)?.data.callsAvailable !== false));
      void pool.query(
        `UPDATE user_profiles SET online_status = $2::varchar, updated_at = NOW(),
           presence_expires_at=CASE WHEN $2::varchar='online' THEN NOW()+INTERVAL '45 seconds' ELSE NOW() END,
           last_seen_at = CASE WHEN $2::varchar='online' OR online_status='online' THEN NOW() ELSE last_seen_at END
         WHERE user_id = $1`,
        [userId, online ? 'online' : 'offline']
      ).catch((error: { code?: string }) => {
        if (error.code !== '57P01') {
          console.warn('VOXA could not update presence', { code: /^[A-Z0-9_]{3,24}$/.test(error.code ?? '') ? error.code : 'UNKNOWN' });
        }
      });
    };
    updatePresence();
    socket.conn.on('packet',packet=>{
      if(packet.type==='pong')updatePresence();
    });
    socket.on('presence:available', (available: unknown) => {
      if (typeof available !== 'boolean') return;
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
          mediaId?: string;
          ciphertextEnvelope?: Record<string, unknown>;
          replyToMessageId?: string | null;
          expiresAt?: string | null;
        },
        ack?: (res: { ok: boolean; serverId?: string; status?: string; error?: string }) => void
      ) => {
        const release=messageWork.enter(userId);if(!release){ack?.({ok:false,error:'VOXA is busy. Your message can be retried.'});return;}
        try {
          if (
            !payload?.ciphertextEnvelope ||
            (typeof payload.ciphertextEnvelope.ciphertextB64 !== 'string' &&
              !(payload.ciphertextEnvelope.kind==='group' && payload.ciphertextEnvelope.recipients &&
                typeof payload.ciphertextEnvelope.recipients==='object'))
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
            disappearing_ttl_seconds:number|null;
          }>(
            `SELECT c.type, c.direct_pair_key, c.group_id, g.only_admins_can_send,c.disappearing_ttl_seconds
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
            if(payload.ciphertextEnvelope.kind==='group'){ack?.({ok:false,error:'Invalid direct message envelope.'});return;}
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
            const envelopes=payload.ciphertextEnvelope.recipients as Record<string,{ciphertextB64?:unknown}>|undefined;
            if(payload.ciphertextEnvelope.kind!=='group'||!envelopes||
              recipientIds.some(id=>typeof envelopes[id]?.ciphertextB64!=='string')){
              ack?.({ok:false,error:'Update the group member envelopes before sending.'});
              return;
            }
          }

          const isViewOnce = Boolean(
            payload.isViewOnce && ['image', 'video', 'voice'].includes(payload.type)
          );
          const requestedExpiry=payload.expiresAt?Date.parse(payload.expiresAt):Infinity;
          if(Number.isNaN(requestedExpiry)){ack?.({ok:false,error:'Invalid message expiry.'});return;}
          const policyExpiry=c.disappearing_ttl_seconds?Date.now()+c.disappearing_ttl_seconds*1000:Infinity;
          const expiry=Math.min(requestedExpiry,policyExpiry);
          const expiresAt=Number.isFinite(expiry)?new Date(expiry).toISOString():null;
          if(payload.mediaId){
            const media=await pool.query(`SELECT id FROM encrypted_media WHERE id=$1 AND owner_user_id=$2
              AND conversation_id=$3 AND expires_at>NOW()`,[payload.mediaId,userId,payload.conversationId]);
            if(!media.rowCount){ack?.({ok:false,error:'Upload the media file before sending.'});return;}
          }

          const msgRes = await pool.query<{ id: string; created_at: Date }>(
            `INSERT INTO messages (client_temp_id, conversation_id, sender_id, message_type, is_view_once, ciphertext_envelope, reply_to_message_id, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
             ON CONFLICT (sender_id, client_temp_id) DO UPDATE SET client_temp_id = messages.client_temp_id
             WHERE messages.conversation_id=excluded.conversation_id
             RETURNING id, created_at`,
            [
              payload.clientTempId,
              payload.conversationId,
              userId,
              payload.type || 'text',
              isViewOnce,
              JSON.stringify(payload.ciphertextEnvelope),
              payload.replyToMessageId ?? null,
              expiresAt,
            ]
          );

          const serverId = msgRes.rows[0].id;
          if(payload.mediaId){
            await pool.query(`UPDATE encrypted_media SET message_id=$2,view_once=view_once OR $3
              WHERE id=$1 AND (message_id IS NULL OR message_id=$2)`,[payload.mediaId,serverId,isViewOnce]);
            await pool.query('UPDATE messages SET media_id=$2 WHERE id=$1',[serverId,payload.mediaId]);
          }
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
              ciphertextEnvelope:c.type==='group'
                ?(payload.ciphertextEnvelope.recipients as Record<string,unknown>)[rid]
                :payload.ciphertextEnvelope,
              expiresAt,
              status: 'sent',
              isEdited: false,
              deletedForEveryone: false,
              createdAt: msgRes.rows[0].created_at.toISOString(),
            });
            // Privacy-preserving push alert: never leak plaintext contents to FCM
            void sendPushNotificationToUser(rid, 'VOXA', 'New encrypted message', {
              type: 'message',
              conversationId: payload.conversationId,
            }).catch(()=>{});
          }
        } catch {
          ack?.({ ok: false });
        }finally{release();}
      }
    );

    socket.on('message:delete-everyone',({messageId}:{messageId:string})=>{
      void deleteOwnMessage(io,userId,messageId).catch(()=>{});
    });

    async function reportReceipt(messageId: string, status: 'delivered' | 'read') {
      const release=receiptWork.enter(userId);if(!release)return;
      try{
      if (!/^[0-9a-f-]{36}$/i.test(messageId)) return;
      let visibleStatus=status;
      if (status === 'read') {
      const rr = await pool.query<{ read_receipts_enabled: boolean }>(
        `SELECT COALESCE(read_receipts_enabled, TRUE) AS read_receipts_enabled FROM user_privacy_settings WHERE user_id = $1`,
        [userId]
      );
      if (rr.rows[0] && !rr.rows[0].read_receipts_enabled) visibleStatus='delivered';
      }
      const changed = await pool.query(
        `UPDATE message_delivery_receipts SET
           status=CASE WHEN status='read' THEN 'read' ELSE $3 END,
           delivered_at=COALESCE(delivered_at,NOW()),
           read_at=CASE WHEN $4='read' THEN COALESCE(read_at,NOW()) ELSE read_at END,
           updated_at=NOW()
         WHERE message_id=$1 AND recipient_user_id=$2 RETURNING message_id`,
        [messageId,userId,visibleStatus,status]
      );
      if (!changed.rowCount) return;
      const result = await pool.query(
        `SELECT m.sender_id,m.client_temp_id,
          CASE WHEN BOOL_AND(r.status='read') THEN 'read'
            WHEN BOOL_AND(r.status IN ('delivered','read')) THEN 'delivered' ELSE 'sent' END AS status
         FROM messages m JOIN message_delivery_receipts r ON r.message_id=m.id
         WHERE m.id=$1 GROUP BY m.sender_id,m.client_temp_id`,[messageId]
      );
      const receipt = result.rows[0];
      if (!receipt) return;
      io.to('user:'+receipt.sender_id).emit('message:status',{
        messageId,clientTempId:receipt.client_temp_id,status:receipt.status,
      });
      await pool.query(`UPDATE broadcast_delivery_records SET status=$3,updated_at=NOW()
        WHERE message_id=$1 AND recipient_user_id=$2 AND status<>'read'`,[messageId,userId,visibleStatus]);
      }finally{release();}
    }

    socket.on('message:delivered', ({messageId}: {messageId:string}) => {
      void reportReceipt(messageId,'delivered').catch(() => {});
    });
    socket.on('message:read', ({messageId}: {messageId:string}) => {
      void reportReceipt(messageId,'read').catch(() => {});
    });

    socket.on('call:signal', async (
      input: unknown,
      ack?: (result: { ok: boolean; error?: string }) => void
    ) => {
      const parsed = directCallSignal.safeParse(input);
      if (!parsed.success || parsed.data.targetUserId === userId) {
        ack?.({ ok: false, error: 'Invalid call signal.' });
        return;
      }
      const signal = parsed.data;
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
        if(!callOfferBudget.take(userId).allowed){ack?.({ok:false,error:'Too many call attempts. Please wait before calling again.'});return;}
        await saveCallSignal(userId,signal.targetUserId,signal);
        destination = (await io.in(room).fetchSockets())
          .filter(device => device.data.callsAvailable !== false)
          .map(device => device.id);
        if (!destination.length) {
          const notified=await sendPushNotificationToUser(signal.targetUserId,'Incoming VOXA call','Tap to open your call',{
            type:'call',callId:String(signal.callId),fromUserId:userId,
          }).catch(()=>false);
          ack?.({ ok:notified, ...(!notified?{error:'The other phone cannot receive background calls yet. Notifications must be configured on both phones.'}:{}) });
          return;
        }
      } else {
        await saveCallSignal(userId,signal.targetUserId,signal);
        if(signal.type==='hangup')void sendPushNotificationToUser(signal.targetUserId,'VOXA','Call ended',{
          type:'call-cancel',callId:String(signal.callId),
        }).catch(()=>false);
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
