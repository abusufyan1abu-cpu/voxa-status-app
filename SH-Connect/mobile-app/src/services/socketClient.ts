import { io, Socket } from 'socket.io-client';
import { envConfig } from '@/config/env';
import {
  EncryptedMessageEnvelope,
  establishInitiatorSession,
  establishResponderSession,
  ratchetDecrypt,
  ratchetEncrypt,
} from '@/crypto/voxaE2eeProtocol';
import { voxaSecurityApi } from '@/services/apiClient';
import { keystore } from '@/storage/keystore';
import { localDb } from '@/storage/sqlite';
import { ChatMessage } from '@/types/models';

type SocketListeners = {
  onMessage?: (message: ChatMessage) => void;
  onDeliveryUpdate?: (update: { messageId: string; clientTempId?: string; status: ChatMessage['status'] }) => void;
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

  takeCallCandidates(callId: string, peerId: string) {
    return this.pendingIce.splice(0).filter(s => s.callId === callId && s.fromUserId === peerId);
  }

  setListeners(next: SocketListeners): void {
    this.listeners = { ...this.listeners, ...next };
  }

  async connect(): Promise<void> {
    if (!envConfig.isConfigured || this.socket?.connected) {
      return;
    }

    const token = await keystore.getAccessToken();
    const deviceId = await keystore.getDeviceId();
    if (!token) {
      return;
    }

    this.socket = io(envConfig.websocketUrl, {
      transports: ['websocket'],
      auth: { token, deviceId },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
    });

    this.socket.on('connect', async () => {
      this.listeners.onConnectionChange?.(true);
      await this.flushPendingOutbox();
    });

    this.socket.on('disconnect', () => {
      this.listeners.onConnectionChange?.(false);
    });

    this.socket.on(
      'message:new',
      async (
        rawMsg: ChatMessage & { ciphertextEnvelope?: EncryptedMessageEnvelope | null }
      ) => {
        const decryptedMsg = await this.decryptIncomingMessage(rawMsg);
        await localDb.saveMessage(decryptedMsg);
        this.listeners.onMessage?.(decryptedMsg);
        this.socket?.emit('message:delivered', {
          messageId: decryptedMsg.id,
          conversationId: decryptedMsg.conversationId,
        });
      }
    );

    this.socket.on(
      'message:status',
      (payload: { messageId: string; clientTempId?: string; status: ChatMessage['status'] }) => {
        this.listeners.onDeliveryUpdate?.(payload);
      }
    );

    this.socket.on('typing:update', (payload: { conversationId: string; userId: string; isTyping: boolean }) => {
      this.listeners.onTyping?.(payload);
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
      const identity = await keystore.getIdentityKeys();
      if (!identity) {
        return { ...msg, body: '[Encrypted message — device key missing]' };
      }

      let session = await localDb.getRatchetSession(msg.senderId);
      if (
        session &&
        session.peerIdentityDhPubB64 !== msg.ciphertextEnvelope.senderIdentityDhPubB64
      ) {
        this.listeners.onIdentityKeyChanged?.({
          peerUserId: msg.senderId,
          newIdentityPubB64: msg.ciphertextEnvelope.senderIdentityDhPubB64,
        });
        session = null;
      }

      if (!session) {
        session = establishResponderSession(
          identity,
          msg.senderId,
          'primary',
          msg.ciphertextEnvelope
        );
      }

      const aad = new TextEncoder().encode(`${msg.conversationId}:${msg.senderId}`);
      const { nextSession, plaintext } = ratchetDecrypt(session, msg.ciphertextEnvelope, aad);
      await localDb.saveRatchetSession(nextSession);

      const decoded = JSON.parse(new TextDecoder().decode(plaintext)) as {
        body: string;
        attachment?: ChatMessage['attachment'];
      };

      return {
        ...msg,
        body: decoded.body,
        attachment: decoded.attachment ?? msg.attachment,
      };
    } catch {
      return { ...msg, body: '[Unable to decrypt message envelope]' };
    }
  }

  async sendEncryptedDirectMessage(
    peerUserId: string,
    message: ChatMessage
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
        attachment: message.attachment ?? null,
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
    await localDb.enqueueOutbox(localRecord);

    if (this.socket?.connected) {
      await this.dispatchEnvelopeOverSocket(localRecord);
    }

    return localRecord;
  }

  async sendMessage(message: ChatMessage, peerUserId?: string | null): Promise<void> {
    if (peerUserId && envConfig.isConfigured) {
      try {
        await this.sendEncryptedDirectMessage(peerUserId, message);
        return;
      } catch {
        // Offline queue: keep pending in SQLite outbox until peer bundle & socket are reachable
      }
    }

    await localDb.saveMessage(message);
    await localDb.enqueueOutbox(message);

    if (!this.socket?.connected || !message.ciphertextEnvelope) {
      return;
    }
    await this.dispatchEnvelopeOverSocket(message);
  }

  private async dispatchEnvelopeOverSocket(message: ChatMessage): Promise<void> {
    if (!this.socket?.connected || !message.ciphertextEnvelope) return;

    this.socket.emit(
      'message:send',
      {
        clientTempId: message.clientTempId,
        conversationId: message.conversationId,
        type: message.type,
        ciphertextEnvelope: message.ciphertextEnvelope,
        replyToMessageId: message.replyToMessageId ?? null,
        expiresAt: message.expiresAt ?? null,
      },
      async (ack: { ok: boolean; serverId?: string; status?: ChatMessage['status'] }) => {
        if (ack?.ok) {
          await localDb.removeFromOutbox(message.clientTempId);
          await localDb.saveMessage({
            ...message,
            id: ack.serverId || message.id,
            status: ack.status || 'sent',
          });
          this.listeners.onDeliveryUpdate?.({
            messageId: ack.serverId || message.id,
            clientTempId: message.clientTempId,
            status: ack.status || 'sent',
          });
        }
      }
    );
  }

  async flushPendingOutbox(): Promise<void> {
    if (!this.socket?.connected) {
      return;
    }
    const pending = await localDb.getOutbox();
    for (const item of pending) {
      if (item.ciphertextEnvelope) {
        await this.dispatchEnvelopeOverSocket(item);
      }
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

  disconnect(): void {
    this.pendingIce = [];
    this.socket?.disconnect();
    this.socket = null;
  }
}

export const socketService = new SocketService();
