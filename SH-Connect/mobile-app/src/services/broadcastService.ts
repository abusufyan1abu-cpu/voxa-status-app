import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { apiRequest } from './apiClient';
import { socketService } from './socketClient';
import { uploadMedia } from './mediaService';
import { localDb } from '@/storage/sqlite';
import { keystore } from '@/storage/keystore';
import type { BroadcastRecipient, ChatMessage, Conversation } from '@/types/models';

export type BroadcastDispatch = {
  campaignId: string;
  body: string;
  createdAt: string;
  type: ChatMessage['type'];
  state: 'preparing' | 'pending' | 'accepted' | 'failed';
  messages: Array<{
    recipientUserId: string;
    conversationId: string;
    clientTempId: string;
    ciphertextEnvelope: ChatMessage['ciphertextEnvelope'];
  }>;
  failures: string[];
  batches?:Array<{campaignId:string;recipientIds:string[];accepted:boolean}>;
  targetIds?:string[];
  asset?: { uri: string; name: string; mimeType: string; size?: number };
};

export async function loadBroadcastHistory(listId: string, ownerId?: string): Promise<BroadcastDispatch[]> {
  const owner = ownerId ?? await keystore.getUserId();
  return JSON.parse((await AsyncStorage.getItem('broadcast:' + owner + ':' + listId)) ?? '[]');
}

async function persist(listId: string, dispatch: BroadcastDispatch) {
  const owner = await keystore.getUserId();
  const history = await loadBroadcastHistory(listId);
  const next = [...history.filter((item) => item.campaignId !== dispatch.campaignId), dispatch];
  await AsyncStorage.setItem('broadcast:' + owner + ':' + listId, JSON.stringify(next));
}

export async function sendBroadcast(
  listId: string,
  body: string,
  retry?: BroadcastDispatch,
  asset?: BroadcastDispatch['asset']
) {
  const senderId = await keystore.getUserId();
  if (!senderId) throw new Error('Sign in to send this broadcast.');
  const dispatch: BroadcastDispatch = retry ?? {
    campaignId: Crypto.randomUUID(),
    body,
    createdAt: new Date().toISOString(),
    type: asset?.mimeType.startsWith('image/')
      ? 'image'
      : asset?.mimeType.startsWith('video/')
        ? 'video'
        : asset?.mimeType.startsWith('audio/')
          ? 'voice'
          : asset
            ? 'document'
            : 'text',
    asset,
    state: 'preparing',
    messages: [],
    failures: [],
  };
  await persist(listId, dispatch);
  try {
    const { recipients } = await apiRequest<{ recipients: BroadcastRecipient[] }>(
      '/api/v1/broadcasts/lists/' + listId + '/recipients'
    );
    dispatch.failures = [];
    dispatch.targetIds??=recipients.filter(recipient=>recipient.registeredUserId&&recipient.consentStatus==='opted_in')
      .map(recipient=>recipient.registeredUserId!);
    for (const recipient of recipients) {
      const peerId = recipient.registeredUserId;
      if (
        !peerId ||
        !dispatch.targetIds.includes(peerId) ||
        recipient.consentStatus !== 'opted_in' ||
        dispatch.messages.some((m) => m.recipientUserId === peerId)
      )
        continue;
      try {
        const { conversation } = await apiRequest<{ conversation: Conversation }>(
          '/api/v1/conversations/direct',
          {
            method: 'POST',
            body: JSON.stringify({ peerUserId: peerId }),
          }
        );
        await localDb.upsertConversations([conversation]);
        const id = 'bc_' + dispatch.campaignId + '_' + peerId;
        const attachment = dispatch.asset
          ? await uploadMedia(conversation.id, dispatch.asset)
          : undefined;
        const encrypted = await socketService.sendEncryptedDirectMessage(
          peerId,
          {
            id,
            clientTempId: id,
            conversationId: conversation.id,
            senderId,
            type: dispatch.type,
            body: dispatch.body,
            attachment,
            createdAt: dispatch.createdAt,
            status: 'pending',
            isEdited: false,
            deletedForEveryone: false,
          },
          false
        );
        dispatch.messages.push({
          recipientUserId: peerId,
          conversationId: conversation.id,
          clientTempId: id,
          ciphertextEnvelope: encrypted.ciphertextEnvelope,
        });
        await persist(listId, dispatch);
      } catch {
        if (!dispatch.failures.includes(recipient.displayName))
          dispatch.failures.push(recipient.displayName);
      }
    }
    if (!dispatch.messages.length)
      throw new Error(
        'No recipients are ready. Ask your contacts to sign in to VOXA once, then retry.'
      );
    dispatch.state = 'pending';
    await persist(listId, dispatch);
    dispatch.batches??=[];
    const assigned=new Set(dispatch.batches.flatMap(batch=>batch.recipientIds));
    let pending:string[]=[];
    let bytes=0;
    const addBatch=()=>{
      if(!pending.length)return;
      dispatch.batches!.push({campaignId:dispatch.batches!.length?Crypto.randomUUID():dispatch.campaignId,
        recipientIds:pending,accepted:false});
      pending=[];bytes=0;
    };
    for(const message of dispatch.messages){
      if(assigned.has(message.recipientUserId))continue;
      const size=new TextEncoder().encode(JSON.stringify(message)).length;
      if(pending.length>=256||bytes+size>512*1024)addBatch();
      pending.push(message.recipientUserId);bytes+=size;
    }
    addBatch();
    await persist(listId,dispatch);
    for(const batch of dispatch.batches){
      if(batch.accepted)continue;
      const ids=new Set(batch.recipientIds);
      await apiRequest('/api/v1/broadcasts/lists/' + listId + '/send',{
        method:'POST',body:JSON.stringify({campaignId:batch.campaignId,type:dispatch.type,
          messages:dispatch.messages.filter(message=>ids.has(message.recipientUserId))}),
      });
      batch.accepted=true;
      await persist(listId,dispatch);
    }
    dispatch.state = 'accepted';
  } catch (error) {
    dispatch.state = 'failed';
    await persist(listId, dispatch);
    throw error;
  }
  await persist(listId, dispatch);
  return dispatch;
}
