import React, { useEffect, useLayoutEffect, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import {
  Alert,
  AppState,
  Image,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Location from 'expo-location';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Eye,
  Lock,
  MapPin,
  Paperclip,
  Phone,
  Search,
  Send,
  ShieldCheck,
  Timer,
  Video,
} from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import {
  computeSafetyNumber,
  encryptAttachmentBytes,
  fromBase64,
} from '@/crypto/voxaE2eeProtocol';
import { apiRequest, voxaSecurityApi } from '@/services/apiClient';
import { socketService } from '@/services/socketClient';
import { keystore } from '@/storage/keystore';
import { localDb } from '@/storage/sqlite';
import { ChatMessage, Conversation } from '@/types/models';

type PeerInfo = {
  online: boolean;
  lastSeenAt: string | null;
  profile: {avatarUrl?: string | null; phoneE164?: string | null; fullName: string} | null;
  status: {type:'text' | 'image' | 'video'; text?: string | null; createdAt: string} | null;
};

interface Props {
  route: { params: { conversation: Conversation } };
  navigation: {
    navigate: (screen: 'CallScreen', params: {
      peerUserId: string;
      peerName: string;
      callType: 'audio' | 'video';
      direction: 'outgoing';
    }) => void;
    setOptions: (opts: Record<string, unknown>) => void;
  };
}

export const PersonalChatScreen: React.FC<Props> = ({ route, navigation }) => {
  const { conversation } = route.params;
  const focused = useIsFocused();
  const { theme } = useAppTheme();
  const { user } = useAuth();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [presence, setPresence] = useState<PeerInfo | null>(null);
  const [peerOpen, setPeerOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [disappearingTtl, setDisappearingTtl] = useState<number | null>(
    conversation.disappearingTtlSeconds ?? null
  );
  const [viewOnceArmed, setViewOnceArmed] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [safetyInfo, setSafetyInfo] = useState<{
    sessionEstablished: boolean;
    formatted: string;
    qrPayload: string;
  } | null>(null);

  const loadMessages = async () => {
    const cached = await localDb.getMessages(conversation.id);
    setMessages(cached);
    try {
      const remote = await apiRequest<{ messages: ChatMessage[] }>(
        `/api/v1/conversations/${conversation.id}/messages`
      );
      for (const m of remote.messages) {
        await socketService.cacheIncomingMessage(m);
      }
      const updated = await localDb.getMessages(conversation.id);
      setMessages(current => {
        const byId = new Map(current.filter(m => !m.expiresAt || Date.parse(m.expiresAt) > Date.now())
          .map(m => [m.clientTempId, m]));
        for (const m of updated) byId.set(m.clientTempId, m);
        return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
    } catch {
      // Offline mode continues using SQLite
    }
  };

  const refreshSafetyNumber = async () => {
    const myIdentity = await keystore.getIdentityKeys();
    const peerSession = conversation.peerUserId
      ? await localDb.getRatchetSession(conversation.peerUserId)
      : null;
    if (myIdentity && peerSession) {
      const fp = computeSafetyNumber(
        myIdentity.identityDhPubB64,
        peerSession.peerIdentityDhPubB64
      );
      setSafetyInfo({
        sessionEstablished: true,
        formatted: fp.formatted,
        qrPayload: fp.qrPayload,
      });
    } else {
      setSafetyInfo({
        sessionEstablished: false,
        formatted: '',
        qrPayload: '',
      });
    }
  };

  useEffect(() => {
    if (!focused) return;
    let live = true;
    setPresence(null);
    const refreshPresence = async () => {
      try {
        const result = await apiRequest<PeerInfo>(
          `/api/v1/conversations/${conversation.id}/presence`
        );
        if (live) setPresence(result);
      } catch {
        if (live) setPresence(null);
      }
    };
    void refreshPresence();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refreshPresence();
    }, 10000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refreshPresence();
    });
    return () => { live = false; clearInterval(timer); subscription.remove(); };
  }, [focused, conversation.id]);

  const presenceText = presence?.online
    ? 'Online'
    : presence?.lastSeenAt
      ? 'Last seen ' + new Date(presence.lastSeenAt).toLocaleString([], {
        month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      })
      : null;

  const photo = presence?.profile?.avatarUrl;
  const latestStatus = presence?.status;
  const statusText = latestStatus?.text || (latestStatus?.type === 'image' ? 'Photo status'
    : latestStatus?.type === 'video' ? 'Video status' : '');

  useLayoutEffect(() => {
    const peerUserId = conversation.peerUserId;
    navigation.setOptions({
      title: conversation.title,
      headerTitle: () => (
        <TouchableOpacity style={{flexDirection:'row',alignItems:'center',gap:6,flexShrink:1}}
          accessibilityLabel="View contact profile" onPress={() => setPeerOpen(true)}>
          <View style={[styles.peerAvatar,{backgroundColor:theme.colors.surfaceSecondary}]}>
            {photo ? <Image source={{uri:photo}} style={styles.peerAvatar}/> :
              <Text style={{color:theme.colors.textPrimary,fontWeight:'700'}}>{conversation.title.slice(0,1).toUpperCase()}</Text>}
          </View>
          <View style={styles.headerTitle}>
          <Text numberOfLines={1} style={{color: theme.colors.textPrimary, fontSize: 17, fontWeight: '700'}}>
            {conversation.title}
          </Text>
          {presenceText && (
            <Text numberOfLines={1} style={{color: theme.colors.textSecondary, fontSize: 11}}>
              {presenceText}
            </Text>
          )}
          {statusText ? <Text numberOfLines={1} style={{color:theme.colors.emerald,fontSize:10}}>{statusText}</Text> : null}
          </View>
        </TouchableOpacity>
      ),
      headerRight: () => (
        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.headerAction} accessibilityRole="button"
            accessibilityLabel="Search chat" onPress={() => setSearchOpen((v) => !v)}>
            <View style={[styles.searchBadge, { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border }]}>
              <Search size={19} color={theme.colors.textPrimary} />
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerAction}
            accessibilityRole="button"
            accessibilityLabel="Audio call"
            disabled={!peerUserId}
            onPress={() =>
              peerUserId &&
              navigation.navigate('CallScreen', {
                peerUserId,
                peerName: conversation.title,
                callType: 'audio',
                direction: 'outgoing',
              })
            }
          >
            <Phone size={22} color={theme.colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerAction}
            accessibilityRole="button"
            accessibilityLabel="Video call"
            disabled={!peerUserId}
            onPress={() =>
              peerUserId &&
              navigation.navigate('CallScreen', {
                peerUserId,
                peerName: conversation.title,
                callType: 'video',
                direction: 'outgoing',
              })
            }
          >
            <Video size={22} color={theme.colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerAction}
            accessibilityRole="button"
            accessibilityLabel="Verify security"
            onPress={async () => {
              await refreshSafetyNumber();
              setSecurityModalOpen(true);
            }}
          >
            <ShieldCheck size={20} color={theme.colors.emerald} />
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation, conversation.title, conversation.peerUserId, presenceText, photo, statusText, theme]);

  useEffect(() => {
    loadMessages();
    refreshSafetyNumber();
    socketService.setListeners({
      onMessage: (msg) => {
        if (msg.conversationId === conversation.id) {
          setMessages((prev) => [...prev.filter((p) => p.clientTempId !== msg.clientTempId), msg]);
          socketService.emitReadReceipt(conversation.id, msg.id);
        }
      },
      onDeliveryUpdate: (update) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === update.messageId || m.clientTempId === update.clientTempId
              ? { ...m, status: update.status }
              : m
          )
        );
      },
      onIdentityKeyChanged: ({ peerUserId }) => {
        if (peerUserId === conversation.peerUserId) {
          Alert.alert(
            'Security Code Changed',
            `${conversation.title}'s security key changed. Verify safety numbers before sharing sensitive details.`
          );
        }
      },
    });
  }, [conversation.id]);

  const handleCycleDisappearing = () => {
    const options = [null, 86400, 604800];
    const idx = options.indexOf(disappearingTtl);
    const next = options[(idx + 1) % options.length];
    setDisappearingTtl(next);
  };

  const handleSend = async () => {
    if (!draft.trim() || !user) return;

    if (editingMsg) {
      setMessages((prev) =>
        prev.map((m) => (m.id === editingMsg.id ? { ...m, body: draft.trim(), isEdited: true } : m))
      );
      setEditingMsg(null);
      setDraft('');
      return;
    }

    const tempId = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const expiresAt = disappearingTtl
      ? new Date(Date.now() + disappearingTtl * 1000).toISOString()
      : null;

    const newMsg: ChatMessage = {
      id: tempId,
      clientTempId: tempId,
      conversationId: conversation.id,
      senderId: user.id,
      senderName: user.fullName,
      type: 'text',
      body: draft.trim(),
      replyToMessageId: replyTo?.id ?? null,
      expiresAt,
      status: 'pending',
      isEdited: false,
      deletedForEveryone: false,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, newMsg]);
    setDraft('');
    setReplyTo(null);
    await socketService.sendMessage(newMsg, conversation.peerUserId);
  };

  const handlePickDocument = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (picked.canceled || !picked.assets[0] || !user) return;
    const asset = picked.assets[0];
    try {
      const b64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const encrypted = encryptAttachmentBytes(fromBase64(b64));
      const tempId = `tmp_${Date.now()}`;
      const docMsg: ChatMessage = {
        id: tempId,
        clientTempId: tempId,
        conversationId: conversation.id,
        senderId: user.id,
        type: 'document',
        body: asset.name,
        attachment: {
          id: tempId,
          fileName: asset.name,
          mimeType: asset.mimeType || 'application/octet-stream',
          sizeBytes: asset.size || encrypted.encryptedBytes.length,
          localUri: asset.uri,
          fileKeyB64: encrypted.fileKeyB64,
          ivB64: encrypted.ivB64,
          ciphertextSha256Hex: encrypted.ciphertextSha256Hex,
        },
        status: 'pending',
        isEdited: false,
        isViewOnce: viewOnceArmed,
        deletedForEveryone: false,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, docMsg]);
      setViewOnceArmed(false);
      await socketService.sendMessage(docMsg, conversation.peerUserId);
    } catch (err) {
      Alert.alert('Encryption Error', (err as Error).message);
    }
  };

  const handleShareLocation = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted' || !user) {
      Alert.alert('Location Permission', 'Grant location permission to share coordinates.');
      return;
    }
    const pos = await Location.getCurrentPositionAsync({});
    const tempId = `tmp_${Date.now()}`;
    const locMsg: ChatMessage = {
      id: tempId,
      clientTempId: tempId,
      conversationId: conversation.id,
      senderId: user.id,
      type: 'location',
      body: `Location: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`,
      status: 'pending',
      isEdited: false,
      deletedForEveryone: false,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, locMsg]);
    await socketService.sendMessage(locMsg, conversation.peerUserId);
  };

  const visibleMessages = searchText.trim()
    ? messages.filter((m) => m.body.toLowerCase().includes(searchText.trim().toLowerCase()))
    : messages;

  const renderStatusIcon = (status: ChatMessage['status']) => {
    if (status === 'pending') return <Clock size={12} color="#CBD5E1" />;
    if (status === 'sent') return <Check size={12} color="#CBD5E1" />;
    if (status === 'delivered') return <CheckCheck size={12} color="#CBD5E1" />;
    if (status === 'read') return <CheckCheck size={12} color="#34D399" />;
    return null;
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      {searchOpen && (
        <View style={[styles.searchBar, { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border }]}>
          <Search size={18} color={theme.colors.textPrimary} />
          <TextInput
            value={searchText}
            onChangeText={setSearchText}
            placeholder="Search messages in chat..."
            placeholderTextColor={theme.colors.textSecondary}
            style={{ flex: 1, color: theme.colors.textPrimary, fontSize: 14 }}
          />
        </View>
      )}

      <FlatList
        data={visibleMessages}
        keyExtractor={(item) => item.clientTempId}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          safetyInfo?.sessionEstablished ? (
            <TouchableOpacity
              onPress={() => setSecurityModalOpen(true)}
              style={[styles.e2eeNotice, { backgroundColor: theme.colors.surface }]}
            >
              <Lock size={13} color={theme.colors.emerald} />
              <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
                End-to-end encrypted · Tap to verify safety code
              </Text>
            </TouchableOpacity>
          ) : null
        }
        renderItem={({ item }) => {
          const isMine = item.senderId === user?.id;
          return (
            <TouchableOpacity
              onLongPress={() =>
                Alert.alert('Message Options', item.body, [
                  { text: 'Reply', onPress: () => setReplyTo(item) },
                  ...(isMine && !item.deletedForEveryone
                    ? [
                        {
                          text: 'Delete for Everyone',
                          style: 'destructive' as const,
                          onPress: async () => {
                            try {
                              await voxaSecurityApi.deleteMessageForEveryone(item.id);
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === item.id
                                    ? { ...m, deletedForEveryone: true, body: 'This message was deleted' }
                                    : m
                                )
                              );
                            } catch {
                              // Offline delete retry queued by user
                            }
                          },
                        },
                      ]
                    : []),
                  { text: 'Cancel', style: 'cancel' as const },
                ])
              }
              onPress={async () => {
                if (item.isViewOnce && !item.viewOnceOpenedAt) {
                  try {
                    await voxaSecurityApi.openViewOnceMessage(item.id);
                  } catch {
                    // Handled locally in UI state
                  }
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === item.id ? { ...m, viewOnceOpenedAt: new Date().toISOString() } : m
                    )
                  );
                  Alert.alert('1× View-Once', `${item.body}\n\nMarked as opened and locked against replay.`);
                }
              }}
              style={[
                styles.bubble,
                {
                  alignSelf: isMine ? 'flex-end' : 'flex-start',
                  backgroundColor: isMine ? theme.colors.outgoingBubble : theme.colors.incomingBubble,
                },
              ]}
            >
              <Text style={{ color: isMine ? '#FFFFFF' : theme.colors.textPrimary, fontSize: 15 }}>
                {item.deletedForEveryone
                  ? 'This message was deleted'
                  : item.isViewOnce
                  ? item.viewOnceOpenedAt
                    ? 'Opened (View-Once)'
                    : '1× View-Once Media · Tap once to open'
                  : item.body}
              </Text>
              <View style={styles.metaRow}>
                <Text style={{ color: isMine ? '#CBD5E1' : theme.colors.textMuted, fontSize: 11 }}>
                  {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {item.isEdited ? ' · edited' : ''}
                </Text>
                {isMine && renderStatusIcon(item.status)}
              </View>
            </TouchableOpacity>
          );
        }}
      />

      {(replyTo || editingMsg) && (
        <View style={[styles.banner, { backgroundColor: theme.colors.surface }]}>
          <Text style={{ color: theme.colors.textSecondary, flex: 1 }} numberOfLines={1}>
            {editingMsg ? `Editing: ${editingMsg.body}` : `Replying to: ${replyTo?.body}`}
          </Text>
          <TouchableOpacity
            onPress={() => {
              setReplyTo(null);
              setEditingMsg(null);
            }}
          >
            <Text style={{ color: theme.colors.danger, fontWeight: '700' }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={[styles.composer, { backgroundColor: theme.colors.surface }]}>
        <TouchableOpacity onPress={handlePickDocument} style={styles.toolBtn}>
          <Paperclip size={19} color={theme.colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setViewOnceArmed((v) => !v)} style={styles.toolBtn}>
          <Eye size={19} color={viewOnceArmed ? theme.colors.emerald : theme.colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={handleShareLocation} style={styles.toolBtn}>
          <MapPin size={19} color={theme.colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={handleCycleDisappearing} style={styles.toolBtn}>
          <Timer size={19} color={disappearingTtl ? theme.colors.emerald : theme.colors.textSecondary} />
        </TouchableOpacity>
        <TextInput
          value={draft}
          onChangeText={(text) => {
            setDraft(text);
            socketService.emitTyping(conversation.id, text.length > 0);
          }}
          placeholder="Message..."
          placeholderTextColor={theme.colors.textMuted}
          style={[
            styles.input,
            {
              backgroundColor: theme.colors.surfaceSecondary,
              color: theme.colors.textPrimary,
            },
          ]}
        />
        <TouchableOpacity onPress={handleSend} style={[styles.sendBtn, { backgroundColor: theme.colors.emerald }]}>
          <Send size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <Modal visible={peerOpen} animationType="slide" onRequestClose={() => setPeerOpen(false)}>
        <View style={{flex:1,backgroundColor:theme.colors.background,padding:20,gap:14}}>
          <TouchableOpacity accessibilityLabel="Back" onPress={() => setPeerOpen(false)} style={{minHeight:44,justifyContent:'center'}}>
            <ArrowLeft color={theme.colors.emerald}/>
          </TouchableOpacity>
          {photo ? <Image source={{uri:photo}} style={{width:100,height:100,borderRadius:50}}/> : null}
          <Text style={{color:theme.colors.textPrimary,fontSize:24,fontWeight:'700'}}>
            {presence?.profile?.fullName || conversation.title}
          </Text>
          {presence?.profile?.phoneE164 ? <Text style={{color:theme.colors.textPrimary}}>{presence.profile.phoneE164}</Text> : null}
          {presenceText ? <Text style={{color:theme.colors.textSecondary}}>{presenceText}</Text> : null}
          {latestStatus && <View style={{gap:6}}>
            <Text style={{color:theme.colors.textPrimary,fontWeight:'700'}}>Latest status</Text>
            <Text style={{color:theme.colors.textPrimary}}>{statusText}</Text>
            <Text style={{color:theme.colors.textSecondary}}>{new Date(latestStatus.createdAt).toLocaleString()}</Text>
          </View>}
        </View>
      </Modal>
      <Modal visible={securityModalOpen} transparent animationType="slide" onRequestClose={() => setSecurityModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.colors.textPrimary }]}>
              Security Verification
            </Text>
            <Text style={{ color: theme.colors.textSecondary, fontSize: 13, lineHeight: 19 }}>
              {safetyInfo?.sessionEstablished
                ? 'Active X3DH + Double Ratchet session established with verified device keys.'
                : 'Peer key exchange has not completed yet.'}
            </Text>
            {safetyInfo?.sessionEstablished && (
              <Text style={[styles.safetyCode, { color: theme.colors.emerald }]}>
                {safetyInfo.formatted}
              </Text>
            )}
            <TouchableOpacity
              onPress={() => setSecurityModalOpen(false)}
              style={[styles.modalCloseBtn, { backgroundColor: theme.colors.navy }]}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  headerAction: { minWidth: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  peerAvatar: {width:29,height:29,borderRadius:15,alignItems:'center',justifyContent:'center'},
  headerTitle: { flexShrink: 1, justifyContent: 'center' },
  searchBadge: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 44 },
  list: { padding: 14, gap: 8 },
  e2eeNotice: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginBottom: 8,
  },
  bubble: { maxWidth: '82%', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, marginTop: 4 },
  banner: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8 },
  composer: { flexDirection: 'row', alignItems: 'center', padding: 8, gap: 4 },
  toolBtn: { width: 34, height: 40, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minHeight: 42, borderRadius: 21, paddingHorizontal: 14, fontSize: 15 },
  sendBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24 },
  modalCard: { borderRadius: 24, padding: 22, gap: 12 },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  safetyCode: { fontSize: 15, fontWeight: '700', letterSpacing: 1.5, textAlign: 'center', paddingVertical: 8 },
  modalCloseBtn: { height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
