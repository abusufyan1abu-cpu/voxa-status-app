import type { Response } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { sendPushNotificationToUser } from './pushService.js';

const request = z.object({
  campaignId: z.string().uuid(),
  type: z.enum(['text', 'image', 'video', 'audio', 'voice', 'document']),
  messages: z
    .array(
      z.object({
        recipientUserId: z.string().uuid(),
        conversationId: z.string().uuid(),
        clientTempId: z.string().min(1).max(100),
        ciphertextEnvelope: z
          .object({
            ciphertextB64: z.string().min(1),
          })
          .passthrough(),
      })
    )
    .min(1)
    .max(256),
});

export async function dispatchBroadcast(req: AuthenticatedRequest, res: Response) {
  const parsed = request.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ message: 'Update VOXA to send a separately encrypted message to each recipient.' });
    return;
  }
  const data = parsed.data;
  if (
    new Set(data.messages.map((m) => m.recipientUserId)).size !== data.messages.length ||
    new Set(data.messages.map((m) => m.clientTempId)).size !== data.messages.length
  ) {
    res.status(400).json({ message: 'Duplicate broadcast recipients or message IDs.' });
    return;
  }
  const owner = req.auth!.userId;
  const client = await pool.connect();
  const events: Array<{ recipient: string; message: Record<string, unknown> }> = [];
  try {
    await client.query('BEGIN');
    const list = await client.query(
      'SELECT id FROM broadcast_lists WHERE id=$1 AND owner_user_id=$2 FOR UPDATE',
      [req.params.listId, owner]
    );
    if (!list.rowCount) {
      await client.query('ROLLBACK');
      res.status(404).json({ message: 'Broadcast list not found.' });
      return;
    }
    const campaign = await client.query(
      `INSERT INTO broadcast_campaigns(id,broadcast_list_id,owner_user_id,message_type,encrypted_payload,total_eligible)
      VALUES($1,$2,$3,$4,'{"e2ee":true,"version":2}', $5) ON CONFLICT(id) DO NOTHING RETURNING id`,
      [data.campaignId, req.params.listId, owner, data.type, data.messages.length]
    );
    if (!campaign.rowCount) {
      const existing = await client.query(
        'SELECT id FROM broadcast_campaigns WHERE id=$1 AND broadcast_list_id=$2 AND owner_user_id=$3',
        [data.campaignId, req.params.listId, owner]
      );
      if (!existing.rowCount) {
        await client.query('ROLLBACK');
        res.status(409).json({ message: 'Broadcast ID already used.' });
        return;
      }
      await client.query('COMMIT');
      res.status(202).json({ campaignId: data.campaignId, alreadyAccepted: true });
      return;
    }
    for (const item of data.messages) {
      const pair = [owner, item.recipientUserId].sort().join(':');
      const eligible = await client.query(
        `SELECT 1 FROM broadcast_recipients br
        JOIN users u ON u.id=br.recipient_user_id
        JOIN conversations c ON c.id=$4 AND c.type='direct' AND c.direct_pair_key=$5
        WHERE br.broadcast_list_id=$1 AND br.recipient_user_id=$2 AND u.account_status='active'
          AND NOT EXISTS (SELECT 1 FROM blocked_users b WHERE
            (b.blocker_user_id=$2 AND b.blocked_user_id=$3) OR (b.blocker_user_id=$3 AND b.blocked_user_id=$2))
          AND NOT EXISTS (SELECT 1 FROM recipient_consent rc WHERE rc.sender_user_id=$3 AND rc.recipient_user_id=$2
            AND rc.consent_status<>'opted_in')`,
        [req.params.listId, item.recipientUserId, owner, item.conversationId, pair]
      );
      if (!eligible.rowCount) {
        await client.query(
          `INSERT INTO broadcast_delivery_records(campaign_id,recipient_user_id,status,failure_reason)
          SELECT $1,u.id,'failed','Recipient unavailable or no longer eligible' FROM users u WHERE u.id=$2`,
          [data.campaignId, item.recipientUserId]
        );
        continue;
      }
      const saved = await client.query(
        `INSERT INTO messages(client_temp_id,conversation_id,sender_id,message_type,ciphertext_envelope)
        VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(sender_id,client_temp_id)
        DO UPDATE SET client_temp_id=messages.client_temp_id
        WHERE messages.conversation_id=excluded.conversation_id
        RETURNING id,created_at,ciphertext_envelope`,
        [
          item.clientTempId,
          item.conversationId,
          owner,
          data.type,
          JSON.stringify(item.ciphertextEnvelope),
        ]
      );
      if (!saved.rowCount) throw new Error('Message ID belongs to another conversation');
      const message = saved.rows[0];
      await client.query(
        `INSERT INTO message_delivery_receipts(message_id,recipient_user_id,status)
        VALUES($1,$2,'sent') ON CONFLICT DO NOTHING`,
        [message.id, item.recipientUserId]
      );
      await client.query(
        `INSERT INTO broadcast_delivery_records(campaign_id,recipient_user_id,message_id,status)
        SELECT $1,$2,$3,r.status FROM message_delivery_receipts r WHERE r.message_id=$3 AND r.recipient_user_id=$2`,
        [data.campaignId, item.recipientUserId, message.id]
      );
      events.push({
        recipient: item.recipientUserId,
        message: {
          id: message.id,
          clientTempId: item.clientTempId,
          conversationId: item.conversationId,
          senderId: owner,
          type: data.type,
          body: '',
          ciphertextEnvelope: message.ciphertext_envelope,
          status: 'sent',
          isEdited: false,
          deletedForEveryone: false,
          createdAt: message.created_at.toISOString(),
        },
      });
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    const code = (error as { code?: string }).code;
    console.error('VOXA broadcast dispatch failed', {
      code: /^[A-Z0-9_]{3,24}$/.test(code ?? '') ? code : 'DISPATCH_ERROR',
    });
    res
      .status(503)
      .json({ message: 'Broadcast could not be accepted. Your message is saved for retry.' });
    return;
  } finally {
    client.release();
  }
  const io = req.app.get('io') as Server | undefined;
  for (const event of events) {
    io?.to('user:' + event.recipient).emit('message:new', event.message);
    void sendPushNotificationToUser(event.recipient, 'VOXA', 'New encrypted message', {
      type: 'message',
      conversationId: String(event.message.conversationId),
    }).catch(() => {});
  }
  res.status(202).json({ campaignId: data.campaignId, totalEligible: events.length });
}
