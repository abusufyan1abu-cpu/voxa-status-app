import { io, Socket } from 'socket.io-client';
import { envConfig } from '@/config/env';
import {
  EncryptedMessageEnvelope,
  establishInitiatorSession,
  establishResponderSession,
  ratchetDecrypt,
  ratchetEncrypt,
} from '@/crypto/voxaE2eeProtocol';
import { apiRequest, refreshAccessToken, voxaSecurityApi } from '@/services/apiClient';
import { keystore } from '@/storage/keystore';
import { localDb } from '@/storage/sqlite';
import { ChatMessage } from '@/types/models';
import {remoteAttachment} from './attachmentMetadata';

type SocketListeners = {
  onMessage?: (message: ChatMessage) => void;
  onDeliveryUpdate?: (update: {
    messageId: string;
    clientTempId?: string;
    status: ChatMessage['status'];
  }) => void;
  onTyping?: (event: { conversationId: string; userId: string; isTyping: boolean }) => void;
  onIncomingCall?: (signal: Record<string, unknown>) => void;
  onCallSignal?: (signal: Record<string, unknown>) => void;
  onConnectionChange?: (connected: boolean) => void;
  onIdentityKeyChanged?: (info: { peerUserId: string; newIdentityPubB64: string }) => void;
};

class SocketService {
  private socket: Socket | null = null;
  private listeners: SocketListeners = {};
  private pendingIce: Record<string, unknown>[] = [];
  private connectionSubscribers = new Set<(connected: boolean) => void>();
  private messageSubscribers = new Set<(message: ChatMessage) => void>();
  private deliverySubscribers = new Set<NonNullable<SocketListeners['onDeliveryUpdate']>>();
  private outboxInFlight = new Set<string>();
  private flushing = false;
  private retryTimer?: ReturnType<typeof setInterval>;
  private callsAvailable = false;
  private syncingInbox=false;
  private presenceTimer?: ReturnType<typeof setInterval>;
  private groupCallSubscribers=new Set<(event:Record<string,unknown>)=>void>();
  subscribeToGroupCalls(listener:(event:Record<string,unknown>)=>void){this.groupCallSubscribers.add(listener);return()=>{this.groupCallSubscribers.delete(listener);};}

  setCallsAvailable(available: boolean): void {
    this.callsAvailable = available;
    if (this.socket?.connected) this.socket.emit('presence:available', available);
    else if (available) void this.connect().catch(() => {});
  }

  subscribeToConnection(listener: (connected: boolean) => void): () => void {
    this.connectionSubscribers.add(listener);
    listener(Boolean(this.socket?.connected));
    return () => {
      this.connectionSubscribers.delete(listener);
    };
  }

  subscribeToMessages(listener: (message: ChatMessage) => void): () => void {
    this.messageSubscribers.add(listener);
    return () => {
      this.messageSubscribers.delete(listener);
    };
  }

  subscribeToReceipts(listener: NonNullable<SocketListeners['onDeliveryUpdate']>): () => void {
    this.deliverySubscribers.add(listener);
    return () => {
      this.deliverySubscribers.delete(listener);
    };
  }

  private reportConnection(connected: boolean): void {
    this.listeners.onConnectionChange?.(connected);
    this.connectionSubscribers.forEach((listener) => listener(connected));
  }

  takeCallCandidates(callId: string, peerId: string) {
    return this.pendingIce.splice(0).filter((s) => s.callId === callId && s.fromUserId === peerId);
  }

  restoreCallCandidates(signals: Record<string, unknown>[]): void {
    this.pendingIce.push(...signals.slice(-64));
  }

  setListeners(next: SocketListeners): void {
    this.listeners = { ...this.listeners, ...next };
  }

  async connect(): Promise<void> {
    if (!envConfig.isConfigured || this.socket?.active) {
      return;
    }
    if (this.socket) {
      this.socket.connect();
      return;
    }

    let token = await keystore.getAccessToken();
    const deviceId = await keystore.getDeviceId();
    if (!token || this.socket) {
      return;
    }

    this.socket = io(envConfig.websocketUrl, {
      transports: ['polling', 'websocket'],
      auth: { token, deviceId },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
    });

    this.socket.on('connect', async () => {
      this.socket?.emit('presence:available', this.callsAvailable);
      this.reportConnection(true);
      await this.syncPendingInbox().catch(()=>{});
      clearInterval(this.presenceTimer);
      this.presenceTimer = setInterval(() => {
        if (this.callsAvailable) this.socket?.emit('presence:available', true);
      }, 20000);
      clearInterval(this.retryTimer);
      this.retryTimer = setInterval(() => void this.flushPendingOutbox().catch(() => {}), 10000);
      await this.flushPendingOutbox().catch(() => {});
    });

    this.socket.on('disconnect', () => {
      clearInterval(this.presenceTimer);
      clearInterval(this.retryTimer);
      this.reportConnection(false);
    });
    const connectingSocket = this.socket;
    connectingSocket.on('connect_error', async (error) => {
      this.reportConnection(false);
      if (error.message !== 'Invalid token' || !this.callsAvailable) return;
      try {
        const currentToken = await keystore.getAccessToken();
        const accessToken =
          currentToken && currentToken !== token ? currentToken : await refreshAccessToken();
        if (this.socket !== connectingSocket || !accessToken || accessToken === token) return;
        token = accessToken;
        connectingSocket.auth = { token, deviceId };
        connectingSocket.connect();
      } catch {
        // A new foreground visit will retry after connectivity returns.
      }
    });

    this.socket.on('group-call:event',(event:Record<string,unknown>)=>this.groupCallSubscribers.forEach(listener=>listener(event)));
    this.socket.on(
      'message:new',
      async (rawMsg: ChatMessage & { ciphertextEnvelope?: EncryptedMessageEnvelope | null }) => {
        const decryptedMsg = await this.cacheIncomingMessage({ ...rawMsg, status: 'delivered' });
        if(decryptedMsg){this.listeners.onMessage?.(decryptedMsg);
        this.messageSubscribers.forEach((listener) => listener(decryptedMsg));}
        this.socket?.emit('message:delivered', {
          messageId: rawMsg.id,
          conversationId: rawMsg.conversationId,
        });
      }
    );

    this.socket.on(
      'message:status',
      async (payload: {
        messageId: string;
        clientTempId?: string;
        status: ChatMessage['status'];
      }) => {
        await localDb.updateMessageStatus(payload.messageId, payload.status);
        this.listeners.onDeliveryUpdate?.(payload);
        this.deliverySubscribers.forEach((listener) => listener(payload));
      }
    );

    this.socket.on(
      'typing:update',
      (payload: { conversationId: string; userId: string; isTyping: boolean }) => {
        this.listeners.onTyping?.(payload);
      }
    );

    this.socket.on('message:deleted',async({messageId}:{messageId:string})=>{
      const message=await localDb.markMessageDeleted(messageId);
      if(!message)return;
      this.listeners.onMessage?.(message);
      this.messageSubscribers.forEach(listener=>listener(message));
    });

    this.socket.on('call:signal', (payload: Record<string, unknown>) => {
      if (payload.type === 'offer') this.listeners.onIncomingCall?.(payload);
      if (payload.type === 'ice-candidate') {
        this.pendingIce.push(payload);
        if (this.pendingIce.length > 64) this.pendingIce.shift();
      }
      this.listeners.onCallSignal?.(payload);
    });
  }

  private async decryptIncomingMessage(msg: ChatMessage): Promise<ChatMessage> {
    if (!msg.ciphertextEnvelope) {
      return msg;
    }
    try {
      if ('recipients' in msg.ciphertextEnvelope) {
        const owner = await keystore.getUserId();
        const recipients = msg.ciphertextEnvelope.recipients as Record<
          string,
          EncryptedMessageEnvelope
        >;
        const selected = owner && recipients[owner];
        if (!selected) return { ...msg, body: '[Message was sent before this device joined]' };
        msg = { ...msg, ciphertextEnvelope: selected };
      }
      const identity = await keystore.getIdentityKeys();
      if (!identity) {
        return { ...msg, body: '[Encrypted message — device key missing]' };
      }

      let session = await localDb.getRatchetSession(msg.senderId);
      if (
        session &&
        session.peerIdentityDhPubB64 !== msg.ciphertextEnvelope!.senderIdentityDhPubB64
      ) {
        this.listeners.onIdentityKeyChanged?.({
          peerUserId: msg.senderId,
          newIdentityPubB64: msg.ciphertextEnvelope!.senderIdentityDhPubB64,
        });
        session = null;
      }

      if (!session) {
        session = establishResponderSession(
          identity,
          msg.senderId,
          'primary',
          msg.ciphertextEnvelope!
        );
      }

      const aad = new TextEncoder().encode(`${msg.conversationId}:${msg.senderId}`);
      const { nextSession, plaintext } = ratchetDecrypt(session, msg.ciphertextEnvelope!, aad);
      await localDb.saveRatchetSession(nextSession);

      const decoded = JSON.parse(new TextDecoder().decode(plaintext)) as {
        body: string;
        attachment?: ChatMessage['attachment'];
      };

      return {
        ...msg,
        body: decoded.body,
        attachment: remoteAttachment(decoded.attachment ?? msg.attachment),
      };
    } catch {
      return { ...msg, body: '[Unable to decrypt message envelope]' };
    }
  }

  private incomingWork: Promise<unknown> = Promise.resolve();

  async syncPendingInbox():Promise<void>{
    if(this.syncingInbox)return;
    this.syncingInbox=true;
    try{
      let cursor:{afterAt:string;afterId:string}|null=null;
      do{
        const query=cursor?'?afterAt='+encodeURIComponent(cursor.afterAt)+'&afterId='+encodeURIComponent(cursor.afterId):'';
        const page: {messages:ChatMessage[];nextCursor:{afterAt:string;afterId:string}|null}=await apiRequest('/api/v1/messages/pending'+query);
        for(const message of page.messages){
          const decoded=await this.cacheIncomingMessage(message);
          this.socket?.emit('message:delivered',{messageId:message.id});
          if(decoded){this.listeners.onMessage?.(decoded);
          this.messageSubscribers.forEach(listener=>listener(decoded));}
        }
        cursor=page.nextCursor;
      }while(cursor&&this.socket?.connected);
    }finally{this.syncingInbox=false;}
  }

  cacheIncomingMessage(message: ChatMessage): Promise<ChatMessage|null> {
    message={...message,attachment:remoteAttachment(message.attachment)};
    const work = this.incomingWork.then(async () => {
      if(await localDb.isMessageCleared(message.conversationId,message.createdAt))return null;
      const [cached] = await localDb.getMessages(message.conversationId, message.clientTempId);
      if(message.deletedForEveryone||cached?.deletedForEveryone){
        const deleted={...cached,...message,body:'This message was deleted',deletedForEveryone:true,
          ciphertextEnvelope:null,attachment:null};
        await localDb.saveMessage(deleted);
        return deleted;
      }
      if(message.isViewOnce&&message.viewOnceOpenedAt){
        const opened={...message,body:'Opened (View Once)',attachment:null,ciphertextEnvelope:null};
        await localDb.saveMessage(opened);
        return opened;
      }
      if (cached?.viewOnceOpenedAt) return cached;
      if (
        cached?.ciphertextEnvelope &&
        !cached.body.startsWith('[Unable to decrypt') &&
        !cached.body.startsWith('[Encrypted message')
      ) {
        const rank = { pending: 0, failed: 0, sent: 1, delivered: 2, read: 3 };
        const status =
          rank[message.status ?? 'sent'] > rank[cached.status] ? message.status : cached.status;
        const reconciled = { ...cached, id: message.id, status: status ?? cached.status };
        if(message.senderId!==await keystore.getUserId())reconciled.attachment=remoteAttachment(reconciled.attachment);
        await localDb.saveMessage(reconciled);
        return reconciled;
      }
      const decoded = await this.decryptIncomingMessage({
        ...message,
        body: message.body ?? '',
        status: message.status ?? 'delivered',
      });
      await localDb.saveMessage(decoded);
      void import('./groupChatTools').then(({saveReceivedMedia})=>saveReceivedMedia(decoded)).catch(()=>{});
      if (message.senderId !== (await keystore.getUserId()))
        this.socket?.emit('message:delivered', { messageId: decoded.id });
      return decoded;
    });
    this.incomingWork = work.catch(() => {});
    return work;
  }

  private encryptionWork: Promise<unknown> = Promise.resolve();

  sendEncryptedDirectMessage(
    peerUserId: string,
    message: ChatMessage,
    queue = true
  ): Promise<ChatMessage> {
    const work = this.encryptionWork.then(() =>
      this.prepareEncryptedDirectMessage(peerUserId, message, queue)
    );
    this.encryptionWork = work.catch(() => {});
    return work;
  }

  private async prepareEncryptedDirectMessage(
    peerUserId: string,
    message: ChatMessage,
    queue = true
  ): Promise<ChatMessage> {
    const identity = await keystore.getIdentityKeys();
    if (!identity) {
      throw new Error('Local E2EE identity keys not initialized.');
    }

    let session = await localDb.getRatchetSession(peerUserId);
    let handshake: { ephemeralPubB64: string; usedOneTimePreKeyId: number | null } | undefined;

    if (!session) {
      const { bundle } = await voxaSecurityApi.fetchPeerPreKeyBundle(peerUserId);
      const init = establishInitiatorSession(identity, bundle);
      session = init.session;
      handshake = {
        ephemeralPubB64: init.ephemeralPubB64,
        usedOneTimePreKeyId: init.usedOneTimePreKeyId,
      };
    }

    const aad = new TextEncoder().encode(`${message.conversationId}:${message.senderId}`);
    const payloadBytes = new TextEncoder().encode(
      JSON.stringify({
        body: message.body,
        attachment: message.attachment ? { ...message.attachment, localUri: undefined } : null,
      })
    );

    const { nextSession, envelope } = ratchetEncrypt(
      session,
      identity.identityDhPubB64,
      payloadBytes,
      aad,
      handshake
    );
    await localDb.saveRatchetSession(nextSession);

    const localRecord: ChatMessage = { ...message, ciphertextEnvelope: envelope };
    await localDb.saveMessage(localRecord);
    if (queue) await localDb.enqueueOutbox(localRecord);

    return localRecord;
  }

  async prepareGroupMessage(message: ChatMessage, groupId: string): Promise<ChatMessage> {
    const { members } = await apiRequest<{ members: Array<{ userId: string }> }>(
      '/api/v1/groups/' + groupId + '/members'
    );
    const recipients: Record<string, EncryptedMessageEnvelope> = {};
    for (const member of members) {
      if (member.userId === message.senderId) continue;
      const encrypted = await this.sendEncryptedDirectMessage(member.userId, message, false);
      if (encrypted.ciphertextEnvelope) recipients[member.userId] = encrypted.ciphertextEnvelope;
    }
    // Each member receives a separate envelope using the existing device session.
    const groupEnvelope = { kind: 'group', recipients } as unknown as EncryptedMessageEnvelope;
    const result = { ...message, ciphertextEnvelope: groupEnvelope };
    await localDb.saveMessage(result);
    await localDb.enqueueOutbox(result);
    return result;
  }

  async sendMessage(message: ChatMessage, peerUserId?: string | null): Promise<void> {
    await localDb.saveMessage(message);
    await localDb.enqueueOutbox({ ...message, peerUserId });
    await this.flushPendingOutbox();
  }

  private async dispatchEnvelopeOverSocket(message: ChatMessage): Promise<void> {
    if (
      !this.socket?.connected ||
      !message.ciphertextEnvelope ||
      this.outboxInFlight.has(message.clientTempId)
    )
      return;
    this.outboxInFlight.add(message.clientTempId);

    this.socket.timeout(15000).emit(
      'message:send',
      {
        clientTempId: message.clientTempId,
        conversationId: message.conversationId,
        type: message.type,
        isViewOnce: message.isViewOnce ?? false,
        mediaId: message.attachment?.remoteUrl ? message.attachment.id : undefined,
        ciphertextEnvelope: message.ciphertextEnvelope,
        replyToMessageId: message.replyToMessageId ?? null,
        expiresAt: message.expiresAt ?? null,
      },
      async (
        error: Error | null,
        ack: { ok: boolean; serverId?: string; status?: ChatMessage['status']; error?:string }
      ) => {
        try {
          if (error || !ack) return; // Keep network timeouts queued for reconnect.
          if (!ack.ok) {
            await localDb.updateMessageStatus(message.id, 'failed');
            await localDb.removeFromOutbox(message.clientTempId);
            const update = {messageId:message.id,clientTempId:message.clientTempId,status:'failed' as const};
            this.listeners.onDeliveryUpdate?.(update);
            this.deliverySubscribers.forEach(listener=>listener(update));
            return;
          }
          await localDb.saveMessage({
            ...message,
            id: ack.serverId || message.id,
            status: ack.status || 'sent',
          });
          await localDb.removeFromOutbox(message.clientTempId);
          this.listeners.onDeliveryUpdate?.({
            messageId: ack.serverId || message.id,
            clientTempId: message.clientTempId,
            status: ack.status || 'sent',
          });
          this.deliverySubscribers.forEach((listener) =>
            listener({
              messageId: ack.serverId || message.id,
              clientTempId: message.clientTempId,
              status: ack.status || 'sent',
            })
          );
        } catch {
          // The server deduplicates retries by the original client message ID.
        } finally {
          this.outboxInFlight.delete(message.clientTempId);
        }
      }
    );
  }

  async flushPendingOutbox(): Promise<void> {
    if (!this.socket?.connected || this.flushing) return;
    this.flushing = true;
    try {
      const pending = await localDb.getOutbox();
      const conversations = await localDb.getConversations();
      for (const item of pending) {
        if(await localDb.isMessageCleared(item.conversationId,item.createdAt)){await localDb.removeFromOutbox(item.clientTempId);continue;}
        if (!this.socket?.connected) break;
        if (item.expiresAt && Date.parse(item.expiresAt) <= Date.now()) {
          await localDb.removeFromOutbox(item.clientTempId);
          continue;
        }
        if (item.ciphertextEnvelope) {
          await this.dispatchEnvelopeOverSocket(item);
          continue;
        }
        const peerId =
          item.peerUserId ?? conversations.find((c) => c.id === item.conversationId)?.peerUserId;
        const group = conversations.find((c) => c.id === item.conversationId);
        if (!peerId && group?.groupId) {
          try {
            const encrypted = await this.prepareGroupMessage(item, group.groupId);
            await this.dispatchEnvelopeOverSocket(encrypted);
          } catch {}
          continue;
        }
        if (!peerId) continue;
        try {
          const encrypted = await this.sendEncryptedDirectMessage(peerId, item);
          await this.dispatchEnvelopeOverSocket(encrypted);
        } catch {
          // Wait for the peer to publish its device keys before retrying.
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  emitTyping(conversationId: string, isTyping: boolean): void {
    this.socket?.emit('typing:update', { conversationId, isTyping });
  }

  emitReadReceipt(conversationId: string, messageId: string): void {
    this.socket?.emit('message:read', { conversationId, messageId });
  }

  emitCallSignal(payload: Record<string, unknown>): void {
    this.socket?.emit('call:signal', payload);
  }

  async sendCallOffer(payload: Record<string, unknown>): Promise<void> {
    if (!this.socket?.connected)
      throw new Error('VOXA is reconnecting. Try calling again in a moment.');
    const reply: { ok?: boolean; error?: string } = await this.socket
      .timeout(12000)
      .emitWithAck('call:signal', payload)
      .catch(() => {
        throw new Error('The call request timed out. Please try again.');
      });
    if (!reply?.ok) throw new Error(reply?.error ?? 'The call request was not accepted.');
  }

  disconnect(): void {
    clearInterval(this.presenceTimer);
    clearInterval(this.retryTimer);
    this.pendingIce = [];
    this.socket?.disconnect();
    this.socket = null;
  }
}

export const socketService = new SocketService();
