import * as SQLite from 'expo-sqlite';
import type { GroupSenderKeyState, RatchetSessionState } from '@/crypto/voxaE2eeProtocol';
import { ChatMessage, Conversation, SyncedContact } from '@/types/models';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('voxa_local.db');
  }
  return dbPromise;
}

export async function initializeLocalDatabase(): Promise<void> {
  const db = await getDb();
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS local_conversations (
      id TEXT PRIMARY KEY NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT,
      avatar_url TEXT,
      peer_user_id TEXT,
      group_id TEXT,
      last_message_preview TEXT,
      last_message_at TEXT,
      unread_count INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      is_muted INTEGER NOT NULL DEFAULT 0,
      only_admins_can_send INTEGER NOT NULL DEFAULT 0,
      member_count INTEGER DEFAULT 0,
      disappearing_ttl_seconds INTEGER,
      e2ee_verified INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS local_messages (
      id TEXT PRIMARY KEY NOT NULL,
      client_temp_id TEXT UNIQUE NOT NULL,
      conversation_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      sender_name TEXT,
      type TEXT NOT NULL,
      body TEXT NOT NULL,
      ciphertext_envelope_json TEXT,
      attachment_json TEXT,
      reply_to_message_id TEXT,
      forwarded_from_id TEXT,
      expires_at TEXT,
      status TEXT NOT NULL,
      is_edited INTEGER NOT NULL DEFAULT 0,
      deleted_for_everyone INTEGER NOT NULL DEFAULT 0,
      is_view_once INTEGER NOT NULL DEFAULT 0,
      view_once_opened_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_local_messages_conv_time
      ON local_messages (conversation_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS pending_outbox (
      client_temp_id TEXT PRIMARY KEY NOT NULL,
      conversation_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_chat_clears(conversation_id TEXT PRIMARY KEY NOT NULL,cleared_at TEXT NOT NULL);

    CREATE TABLE IF NOT EXISTS local_contacts (
      id TEXT PRIMARY KEY NOT NULL,
      registered_user_id TEXT,
      saved_name TEXT NOT NULL,
      phone_e164 TEXT UNIQUE NOT NULL,
      username TEXT,
      avatar_url TEXT,
      bio TEXT,
      is_registered INTEGER NOT NULL DEFAULT 0,
      is_blocked INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS e2ee_sessions (
      peer_user_id TEXT PRIMARY KEY NOT NULL,
      session_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS group_sender_keys (
      group_id TEXT NOT NULL,
      sender_user_id TEXT NOT NULL,
      key_state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (group_id, sender_user_id)
    );
  `);
  const columns=await db.getAllAsync<{name:string}>('PRAGMA table_info(local_messages)');
  if(!columns.some(column=>column.name==='is_view_once'))await db.execAsync('ALTER TABLE local_messages ADD COLUMN is_view_once INTEGER NOT NULL DEFAULT 0');
  if(!columns.some(column=>column.name==='view_once_opened_at'))await db.execAsync('ALTER TABLE local_messages ADD COLUMN view_once_opened_at TEXT');
  if(!columns.some(column=>column.name==='is_starred'))await db.execAsync('ALTER TABLE local_messages ADD COLUMN is_starred INTEGER NOT NULL DEFAULT 0');
}

export const localDb = {
  async isMessageCleared(conversationId:string,createdAt:string):Promise<boolean>{
    const db=await getDb();
    return Boolean(await db.getFirstAsync('SELECT 1 FROM local_chat_clears WHERE conversation_id=? AND julianday(?)<=julianday(cleared_at)',[conversationId,createdAt]));
  },
  async clearChat(conversationId:string,before:string,removeAll=false):Promise<void>{
    if(!Number.isFinite(Date.parse(before)))throw new Error('Invalid clear time.');
    const db=await getDb();
    await db.withTransactionAsync(async()=>{
      await db.runAsync('INSERT INTO local_chat_clears(conversation_id,cleared_at) VALUES(?,?) ON CONFLICT(conversation_id) DO UPDATE SET cleared_at=MAX(cleared_at,excluded.cleared_at)',[conversationId,before]);
      await db.runAsync('DELETE FROM local_messages WHERE conversation_id=? AND (?=1 OR julianday(created_at)<=julianday(?))',[conversationId,removeAll?1:0,before]);
      await db.runAsync('DELETE FROM pending_outbox WHERE conversation_id=? AND julianday(created_at)<=julianday(?)',[conversationId,before]);
      await db.runAsync('UPDATE local_conversations SET last_message_preview=NULL,last_message_at=NULL,unread_count=0 WHERE id=?',[conversationId]);
    });
  },
  async toggleStar(messageId:string):Promise<void>{
    const db=await getDb();
    await db.runAsync('UPDATE local_messages SET is_starred=1-is_starred WHERE id=? AND is_view_once=0 AND deleted_for_everyone=0',[messageId]);
  },
  async upsertConversations(items: Conversation[]): Promise<void> {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      for (const c of items) {
        await db.runAsync(
          `INSERT INTO local_conversations (
            id, type, title, subtitle, avatar_url, peer_user_id, group_id,
            last_message_preview, last_message_at, unread_count,
            is_pinned, is_archived, is_muted, only_admins_can_send, member_count,
            disappearing_ttl_seconds, e2ee_verified
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            subtitle = excluded.subtitle,
            avatar_url = excluded.avatar_url,
            peer_user_id = COALESCE(excluded.peer_user_id, local_conversations.peer_user_id),
            last_message_preview = excluded.last_message_preview,
            last_message_at = excluded.last_message_at,
            unread_count = excluded.unread_count,
            is_archived = excluded.is_archived,
            is_muted = excluded.is_muted,
            only_admins_can_send = excluded.only_admins_can_send,
            member_count = excluded.member_count,
            disappearing_ttl_seconds = COALESCE(excluded.disappearing_ttl_seconds, local_conversations.disappearing_ttl_seconds),
            e2ee_verified = MAX(local_conversations.e2ee_verified, excluded.e2ee_verified)`,
          [
            c.id,
            c.type,
            c.title,
            c.subtitle ?? null,
            c.avatarUrl ?? null,
            c.peerUserId ?? null,
            c.groupId ?? null,
            c.lastMessagePreview ?? null,
            c.lastMessageAt ?? null,
            c.unreadCount ?? 0,
            c.isPinned ? 1 : 0,
            c.isArchived ? 1 : 0,
            c.isMuted ? 1 : 0,
            c.onlyAdminsCanSend ? 1 : 0,
            c.memberCount ?? 0,
            c.disappearingTtlSeconds ?? null,
            c.e2eeVerified ? 1 : 0,
          ]
        );
      }
    });
  },

  async getConversations(): Promise<Conversation[]> {
    const db = await getDb();
    const rows = await db.getAllAsync<Record<string, unknown>>(
      `SELECT c.*, m.body AS local_preview_body, m.type AS local_preview_type,
              m.created_at AS local_preview_at
       FROM local_conversations c
       LEFT JOIN local_messages m ON m.id = (
         SELECT latest.id FROM local_messages latest
         WHERE latest.conversation_id = c.id AND latest.deleted_for_everyone = 0
           AND (latest.expires_at IS NULL OR latest.expires_at > ?)
         ORDER BY latest.created_at DESC, latest.id DESC LIMIT 1
       )
       WHERE c.is_archived = 0
       ORDER BY c.is_pinned DESC, MAX(COALESCE(m.created_at, ''), COALESCE(c.last_message_at, '')) DESC`,
      [new Date().toISOString()]
    );
    return rows.map((r) => {
      const useLocalPreview = Boolean(r.local_preview_at &&
        (!r.last_message_at || Date.parse(String(r.local_preview_at)) >= Date.parse(String(r.last_message_at))));
      const mediaPreview: Record<string, string> = {
        image: 'Photo', video: 'Video', voice: 'Voice message', document: 'Document',
        file: 'File', location: 'Location', sticker: 'Sticker', contact: 'Contact',
      };
      const localPreview = r.local_preview_type === 'text'
        ? String(r.local_preview_body ?? '').replace(/\s+/g, ' ').trim()
        : mediaPreview[String(r.local_preview_type)];
      return ({
      id: String(r.id),
      type: (r.type as 'direct' | 'group') || 'direct',
      title: String(r.title),
      subtitle: r.subtitle ? String(r.subtitle) : null,
      avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
      peerUserId: r.peer_user_id ? String(r.peer_user_id) : null,
      groupId: r.group_id ? String(r.group_id) : null,
      lastMessagePreview: (useLocalPreview && localPreview) || (r.last_message_preview ? String(r.last_message_preview) : null),
      lastMessageAt: useLocalPreview ? String(r.local_preview_at) : (r.last_message_at ? String(r.last_message_at) : null),
      unreadCount: Number(r.unread_count || 0),
      isPinned: Boolean(r.is_pinned),
      isArchived: Boolean(r.is_archived),
      isMuted: Boolean(r.is_muted),
      onlyAdminsCanSend: Boolean(r.only_admins_can_send),
      memberCount: Number(r.member_count || 0),
      disappearingTtlSeconds: r.disappearing_ttl_seconds ? Number(r.disappearing_ttl_seconds) : null,
      e2eeVerified: Boolean(r.e2ee_verified),
      });
    });
  },

  async saveMessage(msg: ChatMessage): Promise<void> {
    if(await this.isMessageCleared(msg.conversationId,msg.createdAt))return;
    const db = await getDb();
    await db.runAsync(
      `INSERT INTO local_messages (
        id, client_temp_id, conversation_id, sender_id, sender_name,
        type, body, ciphertext_envelope_json, attachment_json,
        reply_to_message_id, forwarded_from_id, expires_at,
        status, is_edited, deleted_for_everyone, created_at,is_view_once,view_once_opened_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,?,?)
      ON CONFLICT(client_temp_id) DO UPDATE SET
        id = excluded.id,
        status = CASE
          WHEN local_messages.status = 'read' THEN 'read'
          WHEN local_messages.status = 'delivered' AND excluded.status IN ('pending','sent') THEN 'delivered'
          WHEN local_messages.status = 'sent' AND excluded.status = 'pending' THEN 'sent'
          ELSE excluded.status END,
        body = CASE WHEN local_messages.deleted_for_everyone=1 OR excluded.deleted_for_everyone=1
          THEN 'This message was deleted' ELSE excluded.body END,
        attachment_json = CASE WHEN local_messages.deleted_for_everyone=1 OR excluded.deleted_for_everyone=1
          THEN NULL ELSE excluded.attachment_json END,
        is_view_once=MAX(local_messages.is_view_once,excluded.is_view_once),
        view_once_opened_at=COALESCE(local_messages.view_once_opened_at,excluded.view_once_opened_at),
        ciphertext_envelope_json = CASE WHEN local_messages.deleted_for_everyone=1 OR excluded.deleted_for_everyone=1
          THEN NULL ELSE excluded.ciphertext_envelope_json END,
        is_edited = excluded.is_edited,
        deleted_for_everyone = MAX(local_messages.deleted_for_everyone,excluded.deleted_for_everyone)`,
      [
        msg.id,
        msg.clientTempId,
        msg.conversationId,
        msg.senderId,
        msg.senderName ?? null,
        msg.type,
        msg.body,
        msg.ciphertextEnvelope ? JSON.stringify(msg.ciphertextEnvelope) : null,
        msg.attachment ? JSON.stringify(msg.attachment) : null,
        msg.replyToMessageId ?? null,
        msg.forwardedFromId ?? null,
        msg.expiresAt ?? null,
        msg.status,
        msg.isEdited ? 1 : 0,
        msg.deletedForEveryone ? 1 : 0,
        msg.createdAt,
        msg.isViewOnce?1:0,
        msg.viewOnceOpenedAt??null,
      ]
    );
  },

  async getMessages(conversationId: string, clientTempId?: string): Promise<ChatMessage[]> {
    const db = await getDb();
    const nowIso = new Date().toISOString();
    await db.runAsync(
      `DELETE FROM local_messages WHERE expires_at IS NOT NULL AND expires_at <= ?`,
      [nowIso]
    );
    const rows = await db.getAllAsync<Record<string, unknown>>(
      `SELECT * FROM local_messages WHERE conversation_id = ?
         AND (? IS NULL OR client_temp_id = ?) ORDER BY created_at ASC`,
      [conversationId, clientTempId ?? null, clientTempId ?? null]
    );
    return rows.map((r) => ({
      id: String(r.id),
      clientTempId: String(r.client_temp_id),
      conversationId: String(r.conversation_id),
      senderId: String(r.sender_id),
      senderName: r.sender_name ? String(r.sender_name) : undefined,
      type: r.type as ChatMessage['type'],
      body: String(r.body),
      ciphertextEnvelope: r.ciphertext_envelope_json
        ? JSON.parse(String(r.ciphertext_envelope_json))
        : null,
      attachment: r.attachment_json ? JSON.parse(String(r.attachment_json)) : null,
      replyToMessageId: r.reply_to_message_id ? String(r.reply_to_message_id) : null,
      forwardedFromId: r.forwarded_from_id ? String(r.forwarded_from_id) : null,
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      status: r.status as ChatMessage['status'],
      isEdited: Boolean(r.is_edited),
      deletedForEveryone: Boolean(r.deleted_for_everyone),
      isViewOnce:Boolean(r.is_view_once),
      isStarred:Boolean(r.is_starred),
      viewOnceOpenedAt:r.view_once_opened_at?String(r.view_once_opened_at):null,
      createdAt: String(r.created_at),
    }));
  },

  async markViewOnceOpened(messageId:string):Promise<void>{
    const db=await getDb();
    await db.runAsync(`UPDATE local_messages SET is_view_once=1,view_once_opened_at=?,
      body='Opened (View Once)',attachment_json=NULL,ciphertext_envelope_json=NULL WHERE id=?`,[new Date().toISOString(),messageId]);
  },

  async markMessageDeleted(messageId:string):Promise<ChatMessage|null>{
    const db=await getDb();
    const row=await db.getFirstAsync<{conversation_id:string;client_temp_id:string}>(
      'SELECT conversation_id,client_temp_id FROM local_messages WHERE id=?',[messageId]);
    if(!row)return null;
    await db.runAsync(`UPDATE local_messages SET deleted_for_everyone=1,body='This message was deleted',
      attachment_json=NULL,ciphertext_envelope_json=NULL WHERE id=?`,[messageId]);
    return (await this.getMessages(row.conversation_id,row.client_temp_id))[0]??null;
  },

  async updateMessageStatus(messageId: string, status: ChatMessage['status']): Promise<void> {
    const db = await getDb();
    await db.runAsync(`UPDATE local_messages SET status = CASE
      WHEN status='read' THEN 'read'
      WHEN status='delivered' AND ? IN ('sent','pending','failed') THEN 'delivered'
      WHEN status='sent' AND ? IN ('pending','failed') THEN 'sent'
      ELSE ? END WHERE id=?`, [status,status,status,messageId]);
  },

  async togglePin(conversationId: string): Promise<void> {
    const db = await getDb();
    await db.withExclusiveTransactionAsync(async transaction => {
      const current = await transaction.getFirstAsync<{is_pinned:number}>('SELECT is_pinned FROM local_conversations WHERE id=?',[conversationId]);
      const count = await transaction.getFirstAsync<{total:number}>('SELECT COUNT(*) AS total FROM local_conversations WHERE is_pinned=1');
      if (!current?.is_pinned && Number(count?.total) >= 3) throw new Error('You can pin up to 3 chats.');
      await transaction.runAsync('UPDATE local_conversations SET is_pinned=? WHERE id=?',[current?.is_pinned ? 0 : 1,conversationId]);
    });
  },

  async getRatchetSession(peerUserId: string): Promise<RatchetSessionState | null> {
    const db = await getDb();
    const row = await db.getFirstAsync<{ session_json: string }>(
      `SELECT session_json FROM e2ee_sessions WHERE peer_user_id = ?`,
      [peerUserId]
    );
    return row ? (JSON.parse(row.session_json) as RatchetSessionState) : null;
  },

  async saveRatchetSession(session: RatchetSessionState): Promise<void> {
    const db = await getDb();
    await db.runAsync(
      `INSERT INTO e2ee_sessions (peer_user_id, session_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(peer_user_id) DO UPDATE SET
         session_json = excluded.session_json,
         updated_at = excluded.updated_at`,
      [session.peerUserId, JSON.stringify(session), new Date().toISOString()]
    );
  },

  async getGroupSenderKey(groupId: string, senderUserId: string): Promise<GroupSenderKeyState | null> {
    const db = await getDb();
    const row = await db.getFirstAsync<{ key_state_json: string }>(
      `SELECT key_state_json FROM group_sender_keys WHERE group_id = ? AND sender_user_id = ?`,
      [groupId, senderUserId]
    );
    return row ? (JSON.parse(row.key_state_json) as GroupSenderKeyState) : null;
  },

  async saveGroupSenderKey(
    groupId: string,
    senderUserId: string,
    state: GroupSenderKeyState
  ): Promise<void> {
    const db = await getDb();
    await db.runAsync(
      `INSERT INTO group_sender_keys (group_id, sender_user_id, key_state_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(group_id, sender_user_id) DO UPDATE SET
         key_state_json = excluded.key_state_json,
         updated_at = excluded.updated_at`,
      [groupId, senderUserId, JSON.stringify(state), new Date().toISOString()]
    );
  },

  async enqueueOutbox(msg: ChatMessage & { peerUserId?: string | null }): Promise<void> {
    const db = await getDb();
    await db.runAsync(
      `INSERT INTO pending_outbox (client_temp_id, conversation_id, payload_json, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(client_temp_id) DO UPDATE SET payload_json = excluded.payload_json`,
      [msg.clientTempId, msg.conversationId, JSON.stringify(msg), msg.createdAt]
    );
  },

  async getOutbox(): Promise<Array<ChatMessage & { peerUserId?: string | null }>> {
    const db = await getDb();
    const rows = await db.getAllAsync<{ payload_json: string }>(
      `SELECT payload_json FROM pending_outbox ORDER BY created_at ASC`
    );
    return rows.map((r) => JSON.parse(r.payload_json) as ChatMessage & { peerUserId?: string | null });
  },

  async removeFromOutbox(clientTempId: string): Promise<void> {
    const db = await getDb();
    await db.runAsync(`DELETE FROM pending_outbox WHERE client_temp_id = ?`, [clientTempId]);
  },

  async replaceContacts(contacts: SyncedContact[]): Promise<void> {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync(`DELETE FROM local_contacts`);
      for (const c of contacts) {
        await db.runAsync(
          `INSERT INTO local_contacts (
            id, registered_user_id, saved_name, phone_e164, username, avatar_url, bio, is_registered, is_blocked
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            c.id,
            c.registeredUserId ?? null,
            c.savedName,
            c.phoneE164,
            c.username ?? null,
            c.avatarUrl ?? null,
            c.bio ?? null,
            c.isRegistered ? 1 : 0,
            c.isBlocked ? 1 : 0,
          ]
        );
      }
    });
  },

  async clearAllLocalData(): Promise<void> {
    const db = await getDb();
    await db.execAsync(`
      DELETE FROM local_messages;
      DELETE FROM pending_outbox;
      DELETE FROM local_conversations;
      DELETE FROM local_contacts;
      DELETE FROM e2ee_sessions;
      DELETE FROM group_sender_keys;
      DELETE FROM local_chat_clears;
    `);
  },
};
