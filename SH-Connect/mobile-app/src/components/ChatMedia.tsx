import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Modal, Pressable, Text, View, Image } from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import { callAudio,secureContent } from '@/services/callAudio';
import { retrieveMedia, retrieveViewOnce } from '@/services/mediaService';
import { voxaSecurityApi } from '@/services/apiClient';
import { localDb } from '@/storage/sqlite';
import type { ChatMessage } from '@/types/models';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { StickerArt } from './StickerArt';

export function ChatMedia({ message }: { message: ChatMessage }) {
  const {
    theme: { colors },
  } = useAppTheme();
  const { user } = useAuth();
  const [uri, setUri] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [consumed, setConsumed] = useState(Boolean(message.viewOnceOpenedAt));
  const onceFile = useRef('');
  const attachment = message.attachment;

  useEffect(() => {
    let active = true;
    setError('');
    if (!attachment || message.isViewOnce || attachment.stickerId) return;
    retrieveMedia(attachment)
      .then((result) => {
        if (active) setUri(result);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [attachment?.id, attempt, message.isViewOnce]);

  const close = () => {
    setOpen(false);
    if (message.isViewOnce) {
      secureContent('view-once:'+message.id,false);
      if (onceFile.current)
        void FileSystem.deleteAsync(onceFile.current, { idempotent: true }).catch(() => {});
      onceFile.current = '';
      setUri('');
    }
  };
  useEffect(() => {
    if (!message.isViewOnce) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') close();
    });
    return () => {
      subscription.remove();
      secureContent('view-once:'+message.id,false);
      if (onceFile.current)
        void FileSystem.deleteAsync(onceFile.current, { idempotent: true }).catch(() => {});
    };
  }, [message.id, message.isViewOnce]);

  async function openMedia() {
    if (!attachment || busy) return;
    if (message.isViewOnce) {
      if (consumed || message.senderId === user?.id) return;
      setBusy(true);
      try {
        const claim = await voxaSecurityApi.openViewOnceMessage(message.id);
        setConsumed(true);
        await localDb.markViewOnceOpened(message.id);
        const result = await retrieveViewOnce(message.id, attachment, claim.downloadToken);
        onceFile.current = result;
        secureContent('view-once:'+message.id,true);
        setUri(result);
        setOpen(true);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (
      attachment.mimeType.startsWith('image/') ||
      attachment.mimeType.startsWith('video/') ||
      attachment.mimeType.startsWith('audio/')
    ) {
      setOpen(true);
      return;
    }
    try {
      if (!callAudio) throw new Error('Install the updated VOXA build to open documents.');
      await callAudio.openDocument(await FileSystem.getContentUriAsync(uri), attachment.mimeType);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (attachment?.stickerId) return <StickerArt id={attachment.stickerId} />;
  if (!attachment)
    return message.isViewOnce ? (
      <Text style={{ color: colors.textSecondary }}>Opened · View Once</Text>
    ) : null;
  const image = attachment.mimeType.startsWith('image/');
  const video = attachment.mimeType.startsWith('video/');
  const audio = attachment.mimeType.startsWith('audio/');
  return (
    <View>
      {error ? (
        <Pressable
          onPress={() => (message.isViewOnce ? void openMedia() : setAttempt((value) => value + 1))}
        >
          <Text style={{ color: colors.danger }}>
            {error}
            {!consumed ? ' · Retry' : ''}
          </Text>
        </Pressable>
      ) : null}
      {message.isViewOnce ? (
        <Pressable
          disabled={busy || consumed || message.senderId === user?.id}
          onPress={() => void openMedia()}
          style={{ minWidth: 170, padding: 12 }}
        >
          <Text style={{ color: colors.emerald, fontWeight: '700' }}>
            {consumed
              ? 'Opened · View Once'
              : message.senderId === user?.id
                ? 'View Once sent'
                : '① Open View Once media'}
          </Text>
          {busy && <ActivityIndicator color={colors.emerald} />}
        </Pressable>
      ) : !uri ? (
        <ActivityIndicator color={colors.emerald} />
      ) : (
        <Pressable
          onPress={() => void openMedia()}
          accessibilityLabel={'Open ' + attachment.fileName}
        >
          {image ? (
            <Image
              source={{ uri }}
              resizeMode="cover"
              style={{ width: 225, height: 190, borderRadius: 12 }}
            />
          ) : video ? (
            <View>
              <Video
                source={{ uri }}
                resizeMode={ResizeMode.COVER}
                shouldPlay={false}
                style={{ width: 225, height: 160, borderRadius: 12 }}
              />
              <Text style={{ color: colors.emerald, fontWeight: '700', padding: 6 }}>
                ▶ Play video
              </Text>
            </View>
          ) : (
            <View style={{ minWidth: 190, padding: 12 }}>
              <Text style={{ color: colors.emerald, fontWeight: '700' }}>
                {audio ? '▶ Play audio' : 'Open document'}
              </Text>
              <Text style={{ color: colors.textSecondary }}>{attachment.fileName}</Text>
            </View>
          )}
        </Pressable>
      )}
      <Modal visible={open} animationType="fade" onRequestClose={close}>
        <View style={{ flex: 1, backgroundColor: colors.background, padding: 16, gap: 12 }}>
          <Pressable onPress={close} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ color: colors.emerald }}>‹ Back</Text>
          </Pressable>
          {image ? (
            <Image source={{ uri }} style={{ flex: 1 }} resizeMode="contain" />
          ) : video || audio ? (
            <Video
              source={{ uri }}
              style={{ flex: 1 }}
              useNativeControls
              resizeMode={ResizeMode.CONTAIN}
              shouldPlay
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
}
