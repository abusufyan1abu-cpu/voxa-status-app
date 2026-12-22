import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import {
  Alert,
  ActivityIndicator,
  AppState,
  Image,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { BubbleInput as TextInput } from '@/components/BubbleInput';
import { Audio } from 'expo-av';
import * as ImagePicker from 'expo-image-picker';
import { ChatMedia } from '@/components/ChatMedia';
import { uploadMedia } from '@/services/mediaService';
import { SharedContent } from '@/components/SharedContent';
import { StickerArt, stickerPack } from '@/components/StickerArt';
import { ChatWallpaper } from '@/components/ChatWallpaper';
import {LocationPicker,type SharedPoint} from '@/components/LocationPicker';
import {LocationPreview} from '@/components/LocationPreview';
import {
  chooseChatWallpaper,
  loadChatPreferences,
  saveChatPreferences,
  type ChatPreferences,
} from '@/services/chatPreferences';
import { promptBiometricUnlock } from '@/services/biometricLock';
import {getChatOptions} from '@/services/groupChatTools';
import {secureContent} from '@/services/callAudio';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Contacts from 'expo-contacts';
import {
  ArrowLeft,
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  Eye,
  Lock,
  MapPin,
  Plus,
  Camera,
  Mic,
  Square,
  Smile,
  MoreVertical,
  Paperclip,
  Phone,
  Search,
  Send,
  ShieldCheck,
  Star,
  Timer,
  Video,
} from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { computeSafetyNumber, encryptAttachmentBytes, fromBase64 } from '@/crypto/voxaE2eeProtocol';
import { apiRequest, voxaSecurityApi } from '@/services/apiClient';
import { socketService } from '@/services/socketClient';
import { keystore } from '@/storage/keystore';
import { localDb } from '@/storage/sqlite';
import { BroadcastList, ChatMessage, Conversation, SyncedContact } from '@/types/models';

type PeerInfo = {
  online: boolean;
  lastSeenAt: string | null;
  profile: { avatarUrl?: string | null; phoneE164?: string | null; fullName: string } | null;
  status: { type: 'text' | 'image' | 'video'; text?: string | null; createdAt: string } | null;
};

function messageLabel(message: ChatMessage): string {
  if (message.type !== 'contact' && message.type !== 'location') return message.body;
  try {
    const body = JSON.parse(message.body);
    if (
      message.type === 'contact' &&
      typeof body.name === 'string' &&
      typeof body.phone === 'string'
    )
      return body.name + '\n' + body.phone;
    if (typeof body.latitude === 'number' && typeof body.longitude === 'number')
      return body.latitude.toFixed(5) + ', ' + body.longitude.toFixed(5);
  } catch {}
  return message.body;
}

interface Props {
  route: { params: { conversation: Conversation; action?:'search' } };
  navigation: {
    navigate: {
      (screen: 'GroupInfo', params: { conversation: Conversation }): void;
      (screen: 'BroadcastsList', params?: { create?: boolean }): void;
      (
        screen: 'CallScreen',
        params: {
          peerUserId: string;
          peerName: string;
          callType: 'audio' | 'video';
          direction: 'outgoing';
        }
      ): void;
    };
    setOptions: (opts: Record<string, unknown>) => void;
    setParams?: (params:{action:undefined})=>void;
  };
}

export const PersonalChatScreen: React.FC<Props> = ({ route, navigation }) => {
  const { conversation } = route.params;
  const focused = useIsFocused();
  const { theme } = useAppTheme();
  const { user } = useAuth();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const nearBottom = useRef(true);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [callMenuOpen, setCallMenuOpen] = useState(false);
  const [stickersOpen, setStickersOpen] = useState(false);
  const [peerSaved, setPeerSaved] = useState(true);
  const [unknownMenuOpen, setUnknownMenuOpen] = useState(false);
  const [lists, setLists] = useState<BroadcastList[] | null>(null);
  const [sharingContacts, setSharingContacts] = useState<SyncedContact[] | null>(null);
  useEffect(() => {
    if (!focused || conversation.type !== 'direct') return;
    void apiRequest<{ contacts: SyncedContact[] }>('/api/v1/contacts')
      .then((result) =>
        setPeerSaved(
          result.contacts.some((contact) => contact.registeredUserId === conversation.peerUserId)
        )
      )
      .catch(() => {});
  }, [focused, conversation.id]);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [retryViewOnce, setRetryViewOnce] = useState(false);
  const [uploadRetry, setUploadRetry] = useState<{
    uri: string;
    name: string;
    mimeType: string;
    size?: number;
  } | null>(null);
  const scrollToBottom = () =>
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', scrollToBottom);
    return () => sub.remove();
  }, []);
  useEffect(
    () => () => {
      void recording?.stopAndUnloadAsync().catch(() => {});
    },
    [recording]
  );
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [groupCanSend, setGroupCanSend] = useState(conversation.type!=='group'||!conversation.onlyAdminsCanSend);
  const [groupHeader,setGroupHeader] = useState({name:conversation.title,avatar:conversation.avatarUrl});
  const [restricted,setRestricted]=useState(Boolean(conversation.restrictedChat));
  useEffect(()=>{
    if(!focused)return;
    if(route.params.action==='search') {setSearchOpen(true);navigation.setParams?.({action:undefined});}
    if(conversation.type!=='group'||!conversation.groupId)return;
    let active=true;
    void apiRequest<{group:{name:string;avatar_url?:string|null;only_admins_can_send:boolean;restricted_chat:boolean;role:string}}>('/api/v1/groups/'+conversation.groupId)
      .then(({group})=>{if(active){setRestricted(Boolean(group.restricted_chat));setGroupCanSend(!group.only_admins_can_send||['admin','owner'].includes(group.role));setGroupHeader({name:group.name,avatar:group.avatar_url});}}).catch(()=>{});
    return()=>{active=false;};
  },[focused,conversation.type,conversation.groupId,route.params.action,navigation]);
  useEffect(()=>{secureContent('restricted-chat:'+conversation.id,focused&&restricted);return()=>secureContent('restricted-chat:'+conversation.id,false);},[conversation.id,focused,restricted]);
  const [presence, setPresence] = useState<PeerInfo | null>(null);
  const [peerOpen, setPeerOpen] = useState(false);
  const [sharedOpen, setSharedOpen] = useState(false);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [locationOpen,setLocationOpen]=useState(false);
  const [preferences, setPreferences] = useState<ChatPreferences>({
    locked: false,
    pattern: 'plain',
  });
  const [chatUnlocked, setChatUnlocked] = useState(false);
  const [chatPreferencesReady, setChatPreferencesReady] = useState(false);
  const unlocking = useRef(false);
  const unlockChat = async () => {
    if (unlocking.current) return;
    unlocking.current = true;
    try {
      setChatUnlocked(await promptBiometricUnlock('Unlock this VOXA chat'));
    } finally {
      unlocking.current = false;
    }
  };
  useEffect(() => {
    if (!focused) {
      setChatUnlocked(false);
      return;
    }
    let active = true;
    loadChatPreferences(conversation.id)
      .then(async (value) => {
        if (!active) return;
        setPreferences(value);
        setChatPreferencesReady(true);
        if (!value.locked) setChatUnlocked(true);
        else await unlockChat();
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [conversation.id, focused]);
  useEffect(() => {
    if (!preferences.locked) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') setChatUnlocked(false);
    });
    return () => subscription.remove();
  }, [preferences.locked]);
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
    const options=await getChatOptions(conversation.id).catch(()=>null);
    if(options?.clearedBefore)await localDb.clearChat(conversation.id,options.clearedBefore);
    const cached = await localDb.getMessages(conversation.id);
    setMessages(cached);
    try {
      const remote = await apiRequest<{ messages: ChatMessage[] }>(
        `/api/v1/conversations/${conversation.id}/messages`
      );
      for (const message of remote.messages) {
        await socketService.cacheIncomingMessage(message);
        if (message.senderId !== user?.id && focused && AppState.currentState === 'active') {
          socketService.emitReadReceipt(conversation.id, message.id);
        }
      }
      const updated = await localDb.getMessages(conversation.id);
      setMessages((current) => {
        const byId = new Map(
          current
            .filter((m) => (!m.expiresAt || Date.parse(m.expiresAt) > Date.now())&&(!options?.clearedBefore||Date.parse(m.createdAt)>Date.parse(options.clearedBefore)))
            .map((m) => [m.clientTempId, m])
        );
        for (const m of updated) byId.set(m.clientTempId, m);
        return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
    } catch {
      // Offline mode continues using SQLite
    }
  };

  const refreshSafetyNumber = async () => {
    if (conversation.type === 'group') return;
    const myIdentity = await keystore.getIdentityKeys();
    const peerSession = conversation.peerUserId
      ? await localDb.getRatchetSession(conversation.peerUserId)
      : null;
    if (myIdentity && peerSession) {
      const fp = computeSafetyNumber(myIdentity.identityDhPubB64, peerSession.peerIdentityDhPubB64);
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
    if (!focused || conversation.type === 'group') return;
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
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPresence();
    });
    return () => {
      live = false;
      clearInterval(timer);
      subscription.remove();
    };
  }, [focused, conversation.id]);

  const presenceText = presence?.online
    ? 'Online'
    : presence?.lastSeenAt
      ? 'Last seen ' +
        new Date(presence.lastSeenAt).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : null;

  const photo = conversation.type==='group' ? groupHeader.avatar : presence?.profile?.avatarUrl;
  const headerName = conversation.type==='group'?groupHeader.name:conversation.title;
  const latestStatus = presence?.status;
  const statusText =
    latestStatus?.text ||
    (latestStatus?.type === 'image'
      ? 'Photo status'
      : latestStatus?.type === 'video'
        ? 'Video status'
        : '');

  useLayoutEffect(() => {
    const peerUserId = conversation.peerUserId;
    navigation.setOptions({
      title: headerName,
      headerTitle: () => (
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}
          accessibilityLabel={conversation.type==='group'?'View group information':'View contact profile'}
          onPress={() =>
            conversation.type === 'group'
              ? navigation.navigate('GroupInfo', { conversation })
              : setPeerOpen(true)
          }
        >
          <View style={[styles.peerAvatar, { backgroundColor: theme.colors.surfaceSecondary }]}>
            {photo ? (
              <Image source={{ uri: photo }} style={styles.peerAvatar} />
            ) : (
              <Text style={{ color: theme.colors.textPrimary, fontWeight: '700' }}>
                {conversation.title.slice(0, 1).toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.headerTitle}>
            <Text
              numberOfLines={1}
              style={{ color: theme.colors.textPrimary, fontSize: 17, fontWeight: '700' }}
            >
              {headerName}
            </Text>
            {presenceText && (
              <Text numberOfLines={1} style={{ color: theme.colors.textSecondary, fontSize: 11 }}>
                {presenceText}
              </Text>
            )}
            {statusText ? (
              <Text numberOfLines={1} style={{ color: theme.colors.emerald, fontSize: 10 }}>
                {statusText}
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>
      ),
      headerRight: () => (
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.headerAction}
            accessibilityRole="button"
            accessibilityLabel="Search chat"
            onPress={() => setSearchOpen((v) => !v)}
          >
            <View
              style={[
                styles.searchBadge,
                {
                  backgroundColor: theme.colors.surfaceSecondary,
                  borderColor: theme.colors.border,
                },
              ]}
            >
              <Search size={19} color={theme.colors.textPrimary} />
            </View>
          </TouchableOpacity>
          {conversation.type!=='group'&&<TouchableOpacity
            style={styles.headerAction}
            accessibilityLabel="Call contact"
            disabled={!peerUserId}
            onPress={() => setCallMenuOpen(true)}
          >
            <Phone size={22} color={theme.colors.textPrimary} />
          </TouchableOpacity>}
          {conversation.type==='group'&&<TouchableOpacity style={styles.headerAction} accessibilityLabel="Group call options" onPress={()=>navigation.navigate('GroupInfo',{conversation})}><Phone size={22} color={theme.colors.textPrimary}/></TouchableOpacity>}
          {conversation.type!=='group'&&<TouchableOpacity
            style={styles.headerAction}
            accessibilityRole="button"
            accessibilityLabel="Verify security"
            onPress={async () => {
              await refreshSafetyNumber();
              setSecurityModalOpen(true);
            }}
          >
            <ShieldCheck size={20} color={theme.colors.emerald} />
          </TouchableOpacity>}
          {!peerSaved && (
            <TouchableOpacity
              accessibilityLabel="Unknown contact options"
              style={styles.headerAction}
              onPress={() => setUnknownMenuOpen(true)}
            >
              <MoreVertical size={21} color={theme.colors.textPrimary} />
            </TouchableOpacity>
          )}
        </View>
      ),
    });
  }, [
    navigation,
    conversation.title,
    headerName,
    conversation.peerUserId,
    presenceText,
    photo,
    statusText,
    theme,
    peerSaved,
  ]);

  useEffect(() => {
    if (!focused || !chatUnlocked) return;
    void loadMessages();
    void refreshSafetyNumber();
    const stopMessages = socketService.subscribeToMessages((msg) => {
      if (msg.conversationId !== conversation.id) return;
      setMessages((previous) => [
        ...previous.filter((item) => item.clientTempId !== msg.clientTempId),
        msg,
      ].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)));
      if (AppState.currentState === 'active')
        socketService.emitReadReceipt(conversation.id, msg.id);
    });
    const stopReceipts = socketService.subscribeToReceipts((update) => {
      setMessages((previous) =>
        previous.map((message) => {
          if (message.id !== update.messageId && message.clientTempId !== update.clientTempId)
            return message;
          const rank = { pending: 0, failed: 0, sent: 1, delivered: 2, read: 3 };
          return rank[update.status] >= rank[message.status]
            ? { ...message, status: update.status }
            : message;
        })
      );
    });
    return () => {
      stopMessages();
      stopReceipts();
    };
  }, [conversation.id, focused, chatUnlocked]);

  const handleCycleDisappearing = async () => {
    const options = [null, 86400, 604800, 2592000];
    const idx = options.indexOf(disappearingTtl);
    const next = options[(idx + 1) % options.length];
    try {
      await apiRequest('/api/v1/conversations/' + conversation.id + '/timer', {
        method: 'PUT',
        body: JSON.stringify({ seconds: next ?? 0 }),
      });
      setDisappearingTtl(next);
    } catch (err) {
      Alert.alert('Disappearing messages', (err as Error).message);
    }
  };

  const handleSend = async () => {
    if (!draft.trim() || !user || !groupCanSend) return;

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
    scrollToBottom();
  };

  const sendSticker = async (sticker: (typeof stickerPack)[number]) => {
    if (!user || !groupCanSend) return;
    const id = 'sticker_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    const message: ChatMessage = {
      id,
      clientTempId: id,
      conversationId: conversation.id,
      senderId: user.id,
      type: 'image',
      body: 'Sticker · ' + sticker.label,
      status: 'pending',
      isEdited: false,
      deletedForEveryone: false,
      createdAt: new Date().toISOString(),
      attachment: {
        id: sticker.id,
        fileName: sticker.label,
        mimeType: 'application/vnd.voxa.sticker',
        sizeBytes: 0,
        stickerId: sticker.id,
      },
    };
    await socketService.sendMessage(message, conversation.peerUserId);
    setMessages((previous) => [...previous, message]);
    setStickersOpen(false);
    scrollToBottom();
  };

  const sendAsset = async (
    asset: { uri: string; name: string; mimeType: string; size?: number },
    viewOnce = false
  ) => {
    if (!user || uploading || !groupCanSend) return;
    setUploading(true);
    setUploadRetry(asset);
    setRetryViewOnce(viewOnce);
    try {
      const attachment = await uploadMedia(conversation.id, asset);
      const id = 'media_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      const type = asset.mimeType.startsWith('image/')
        ? 'image'
        : asset.mimeType.startsWith('video/')
          ? 'video'
          : asset.mimeType.startsWith('audio/')
            ? 'voice'
            : 'document';
      const message: ChatMessage = {
        id,
        clientTempId: id,
        conversationId: conversation.id,
        senderId: user.id,
        type,
        body: asset.name,
        attachment,
        isViewOnce: viewOnce,
        createdAt: new Date().toISOString(),
        status: 'pending',
        isEdited: false,
        deletedForEveryone: false,
      };
      await socketService.sendMessage(message, conversation.peerUserId);
      setMessages((previous) => [...previous, message]);
      scrollToBottom();
      setUploadRetry(null);
    } catch (err) {
      Alert.alert('Attachment failed', (err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const handlePickDocument = async () => {
    setAttachmentsOpen(false);
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      await sendAsset({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType ?? 'application/octet-stream',
        size: asset.size,
      });
    }
  };

  const pickMedia = async (camera = false) => {
    setAttachmentsOpen(false);
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        throw new Error('Allow camera access in Android settings to take a photo.');
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images', 'videos'],
        quality: 0.8,
      };
      const result = camera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        const media = {
          uri: asset.uri,
          name: asset.fileName ?? (asset.type === 'video' ? 'video.mp4' : 'photo.jpg'),
          mimeType: asset.mimeType ?? (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'),
          size: asset.fileSize,
        };
        Alert.alert('Send media', 'Choose normal delivery or one-time viewing.', [
          { text: 'Normal', onPress: () => void sendAsset(media) },
          { text: 'View Once', onPress: () => void sendAsset(media, true) },
          { text: 'Cancel', style: 'cancel' },
        ]);
      }
    } catch (err) {
      Alert.alert('Photos and videos', (err as Error).message);
    }
  };

  const toggleRecording = async () => {
    try {
      if (recording) {
        await recording.stopAndUnloadAsync();
        const uri = recording.getURI();
        setRecording(null);
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
        if (uri) await sendAsset({ uri, name: 'Voice message.m4a', mimeType: 'audio/mp4' });
        return;
      }
      if (!(await Audio.requestPermissionsAsync()).granted)
        throw new Error('Allow microphone access to record a voice message.');
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const result = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      setRecording(result.recording);
    } catch (err) {
      Alert.alert('Voice message', (err as Error).message);
    }
  };

  const handleShareLocation = async (point:SharedPoint) => {
    if(!user||!groupCanSend)return;
    const tempId = `tmp_${Date.now()}`;
    const locMsg: ChatMessage = {
      id: tempId,
      clientTempId: tempId,
      conversationId: conversation.id,
      senderId: user.id,
      type: 'location',
      body: JSON.stringify(point),
      status: 'pending',
      isEdited: false,
      deletedForEveryone: false,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, locMsg]);
    await socketService.sendMessage(locMsg, conversation.peerUserId);
    setLocationOpen(false);
    scrollToBottom();
  };

  const visibleMessages = searchText.trim()
    ? messages.filter((m) => m.body.toLowerCase().includes(searchText.trim().toLowerCase()))
    : messages;

  const renderStatusIcon = (status: ChatMessage['status']) => {
    if (status === 'failed') return <AlertCircle size={13} color="#FFD3D3" />;
    if (status === 'pending') return <Clock size={12} color="#CBD5E1" />;
    if (status === 'sent') return <Check size={12} color="#CBD5E1" />;
    if (status === 'delivered') return <CheckCheck size={12} color="#CBD5E1" />;
    if (status === 'read') return <CheckCheck size={12} color="#34D399" />;
    return null;
  };

  if (!chatPreferencesReady)
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.background,
        }}
      >
        <ActivityIndicator color={theme.colors.emerald} />
      </View>
    );
  if (!chatUnlocked)
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.background,
          gap: 16,
        }}
      >
        <Lock size={32} color={theme.colors.emerald} />
        <Text style={{ color: theme.colors.textPrimary, fontSize: 18 }}>Locked chat</Text>
        <TouchableOpacity onPress={() => void unlockChat()} style={{ padding: 14 }}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '700' }}>Unlock chat</Text>
        </TouchableOpacity>
      </View>
    );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.container, { backgroundColor: theme.colors.background }]}
    >
      <ChatWallpaper preferences={preferences} />
      {searchOpen && (
        <View
          style={[
            styles.searchBar,
            { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border },
          ]}
        >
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
        ref={listRef}
        onContentSizeChange={() => {
          if (nearBottom.current) scrollToBottom();
        }}
        onScroll={({ nativeEvent: { layoutMeasurement, contentOffset, contentSize } }) => {
          nearBottom.current =
            layoutMeasurement.height + contentOffset.y >= contentSize.height - 90;
        }}
        keyboardShouldPersistTaps="handled"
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
                  ...(!item.deletedForEveryone&&!item.isViewOnce?[{text:item.isStarred?'Unstar message':'Star message',onPress:async()=>{await localDb.toggleStar(item.id);await loadMessages();}}]:[]),
                  ...(isMine && !item.deletedForEveryone
                    ? [
                        {
                          text: 'Delete for Everyone',
                          style: 'destructive' as const,
                          onPress: async () => {
                            try {
                              await voxaSecurityApi.deleteMessageForEveryone(item.id);
                              await localDb.markMessageDeleted(item.id);
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === item.id
                                    ? {
                                        ...m,
                                        deletedForEveryone: true,
                                        body: 'This message was deleted',
                                      }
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
                if (item.type === 'contact' && !item.deletedForEveryone) {
                  try {
                    const contact = JSON.parse(item.body);
                    if (typeof contact.name !== 'string' || typeof contact.phone !== 'string')
                      return;
                    await Contacts.presentFormAsync(null, {
                      name: contact.name.slice(0, 120),
                      contactType: Contacts.ContactTypes.Person,
                      phoneNumbers: [{ label: 'mobile', number: contact.phone.slice(0, 40) }],
                    });
                  } catch (error) {
                    Alert.alert('Contact', (error as Error).message);
                  }
                  return;
                }
              }}
              style={[
                styles.bubble,
                {
                  alignSelf: isMine ? 'flex-end' : 'flex-start',
                  backgroundColor: isMine
                    ? theme.colors.outgoingBubble
                    : theme.colors.incomingBubble,
                },
              ]}
            >
              {!item.deletedForEveryone && <ChatMedia message={item} />}
              {item.type==='location'&&!item.deletedForEveryone&&<LocationPreview body={item.body}/>}

              <Text style={{ color: isMine ? '#FFFFFF' : theme.colors.textPrimary, fontSize: 15 }}>
                {item.deletedForEveryone
                  ? 'This message was deleted'
                  : item.isViewOnce
                    ? ''
                    : messageLabel(item)}
              </Text>
              {isMine && item.status==='failed' && <TouchableOpacity accessibilityLabel="Retry message" style={{minHeight:36,justifyContent:'center'}} onPress={async()=>{
                if(!groupCanSend){Alert.alert('Message not sent','Only group administrators can send messages.');return;}
                try{
                  const [saved]=await localDb.getMessages(conversation.id,item.clientTempId);
                  if(!saved){await loadMessages();return;}
                  if(['sent','delivered','read'].includes(saved.status)){await loadMessages();return;}
                  const retry={...saved,status:'pending' as const,ciphertextEnvelope:conversation.type==='group'?null:saved.ciphertextEnvelope};
                  setMessages(previous=>previous.map(message=>message.clientTempId===item.clientTempId?retry:message));
                  await socketService.sendMessage(retry,conversation.peerUserId);
                }catch(err){Alert.alert('Retry failed',(err as Error).message);}
              }}><Text style={{color:'#FFD3D3',fontSize:12,fontWeight:'700'}}>Not sent · Tap to retry</Text></TouchableOpacity>}
              <View style={styles.metaRow}>
                <Text style={{ color: isMine ? '#CBD5E1' : theme.colors.textMuted, fontSize: 11 }}>
                  {new Date(item.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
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

      {uploading && (
        <Text style={{ color: theme.colors.emerald, padding: 10 }}>
          Uploading encrypted attachment…
        </Text>
      )}
      {!uploading && uploadRetry && (
        <TouchableOpacity onPress={() => void sendAsset(uploadRetry, retryViewOnce)}>
          <Text style={{ color: theme.colors.danger, padding: 10 }}>
            Attachment failed · Tap to retry
          </Text>
        </TouchableOpacity>
      )}
      {!groupCanSend ? <Text style={{padding:18,textAlign:'center',color:theme.colors.textSecondary}}>Only group administrators can send messages.</Text> : <View style={[styles.composer, { backgroundColor: theme.colors.surface }]}>
        <TouchableOpacity
          accessibilityLabel="Add attachment"
          onPress={() => setAttachmentsOpen(true)}
          style={styles.toolBtn}
        >
          <Plus size={23} color={theme.colors.textPrimary} />
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityLabel="Stickers"
          onPress={() => {
            Keyboard.dismiss();
            setStickersOpen((open) => !open);
          }}
          style={styles.toolBtn}
        >
          <Smile size={22} color={theme.colors.textPrimary} />
        </TouchableOpacity>
        <TextInput
          value={draft}
          multiline
          maxLength={10000}
          placeholder="Message…"
          placeholderTextColor={theme.colors.textMuted}
          onChangeText={(text) => {
            setDraft(text);
            socketService.emitTyping(conversation.id, text.length > 0);
          }}
          style={[
            styles.input,
            {
              height: undefined,
              minHeight: 44,
              maxHeight: 120,
              paddingVertical: 10,
              backgroundColor: theme.colors.surfaceSecondary,
              color: theme.colors.textPrimary,
            },
          ]}
        />
        <TouchableOpacity
          accessibilityLabel="Take photo"
          onPress={() => void pickMedia(true)}
          style={styles.toolBtn}
        >
          <Camera size={22} color={theme.colors.textPrimary} />
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityLabel={recording ? 'Stop recording and send' : 'Record voice message'}
          disabled={uploading}
          onPress={() => void toggleRecording()}
          style={styles.toolBtn}
        >
          {recording ? (
            <Square size={20} color={theme.colors.danger} />
          ) : (
            <Mic size={22} color={theme.colors.textPrimary} />
          )}
        </TouchableOpacity>
        {draft.trim() ? (
          <TouchableOpacity
            accessibilityLabel="Send message"
            onPress={handleSend}
            style={[styles.sendBtn, { backgroundColor: theme.colors.emerald }]}
          >
            <Send size={18} color="#fff" />
          </TouchableOpacity>
        ) : null}
      </View>}
      {stickersOpen && groupCanSend && (
        <View
          style={{
            backgroundColor: theme.colors.surface,
            padding: 12,
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-around',
          }}
        >
          {stickerPack.map((sticker) => (
            <TouchableOpacity
              key={sticker.id}
              accessibilityLabel={'Send ' + sticker.label + ' sticker'}
              onPress={() =>
                void sendSticker(sticker).catch((error) => Alert.alert('Sticker', error.message))
              }
            >
              <StickerArt id={sticker.id} size={96} />
            </TouchableOpacity>
          ))}
        </View>
      )}
      <Modal
        visible={callMenuOpen || attachmentsOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setAttachmentsOpen(false);
          setCallMenuOpen(false);
        }}
      >
        <View style={{ flex: 1, backgroundColor: '#0006', justifyContent: 'flex-end' }}>
          <View
            style={{
              backgroundColor: theme.colors.surface,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              padding: 20,
            }}
          >
            {(callMenuOpen
              ? ['Audio Call', 'Video Call']
              : ['Document', 'Location', 'Contact', 'Photos and Videos']
            ).map((label) => (
              <TouchableOpacity
                key={label}
                style={{ minHeight: 52, justifyContent: 'center' }}
                onPress={() => {
                  if (callMenuOpen) {
                    setCallMenuOpen(false);
                    if (conversation.peerUserId)
                      navigation.navigate('CallScreen', {
                        peerUserId: conversation.peerUserId,
                        peerName: conversation.title,
                        callType: label === 'Audio Call' ? 'audio' : 'video',
                        direction: 'outgoing',
                      });
                  } else if (label === 'Document') void handlePickDocument();
                  else if (label === 'Location') {
                    setAttachmentsOpen(false);
                    setLocationOpen(true);
                  } else if (label === 'Contact') {
                    setAttachmentsOpen(false);
                    void apiRequest<{ contacts: SyncedContact[] }>('/api/v1/contacts')
                      .then((result) => setSharingContacts(result.contacts))
                      .catch((error) => Alert.alert('Share contact', error.message));
                  } else void pickMedia();
                }}
              >
                <Text style={{ color: theme.colors.textPrimary, fontSize: 16 }}>{label}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={{ minHeight: 48, justifyContent: 'center' }}
              onPress={() => {
                setCallMenuOpen(false);
                setAttachmentsOpen(false);
              }}
            >
              <Text style={{ color: theme.colors.emerald, fontWeight: '700' }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={unknownMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setUnknownMenuOpen(false)}
      >
        <View
          style={{ flex: 1, backgroundColor: '#0006', justifyContent: 'flex-end', padding: 16 }}
        >
          <View
            style={{
              backgroundColor: theme.colors.surface,
              borderRadius: 18,
              padding: 16,
              gap: 12,
            }}
          >
            <TouchableOpacity
              style={{ minHeight: 44, justifyContent: 'center' }}
              onPress={async () => {
                try {
                  await apiRequest('/api/v1/contacts/save-peer', {
                    method: 'POST',
                    body: JSON.stringify({
                      conversationId: conversation.id,
                      peerUserId: conversation.peerUserId,
                    }),
                  });
                  setPeerSaved(true);
                  setUnknownMenuOpen(false);
                  const result = await apiRequest<PeerInfo>(
                    '/api/v1/conversations/' + conversation.id + '/presence'
                  );
                  if (result.profile?.phoneE164)
                    await Contacts.presentFormAsync(null, {
                      name: result.profile.fullName,
                      contactType: Contacts.ContactTypes.Person,
                      phoneNumbers: [{ number: result.profile.phoneE164, label: 'mobile' }],
                    });
                } catch (error) {
                  Alert.alert('Save contact', (error as Error).message);
                }
              }}
            >
              <Text style={{ color: theme.colors.textPrimary }}>Add to Contacts</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ minHeight: 44, justifyContent: 'center' }}
              onPress={async () => {
                try {
                  const result = await apiRequest<{ lists: BroadcastList[] }>(
                    '/api/v1/broadcasts/lists'
                  );
                  setUnknownMenuOpen(false);
                  setLists(result.lists);
                } catch (error) {
                  Alert.alert('Contact lists', (error as Error).message);
                }
              }}
            >
              <Text style={{ color: theme.colors.textPrimary }}>Add to List</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setUnknownMenuOpen(false)}>
              <Text style={{ color: theme.colors.emerald }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={lists !== null || sharingContacts !== null}
        animationType="slide"
        onRequestClose={() => {
          setLists(null);
          setSharingContacts(null);
        }}
      >
        <ScrollView
          contentContainerStyle={{ padding: 18, gap: 12, backgroundColor: theme.colors.background }}
        >
          <TouchableOpacity
            style={{ minHeight: 44, justifyContent: 'center' }}
            onPress={() => {
              setLists(null);
              setSharingContacts(null);
            }}
          >
            <Text style={{ color: theme.colors.emerald }}>‹ Back</Text>
          </TouchableOpacity>
          {lists?.map((list) => (
            <TouchableOpacity
              key={list.id}
              style={{ padding: 14, backgroundColor: theme.colors.surface, borderRadius: 14 }}
              onPress={async () => {
                try {
                  await apiRequest('/api/v1/broadcasts/lists/' + list.id + '/recipients', {
                    method: 'POST',
                    body: JSON.stringify({ recipientUserIds: [conversation.peerUserId] }),
                  });
                  setLists(null);
                } catch (error) {
                  Alert.alert('Add to list', (error as Error).message);
                }
              }}
            >
              <Text style={{ color: theme.colors.textPrimary }}>{list.name}</Text>
            </TouchableOpacity>
          ))}
          {lists?.length === 0 && (
            <TouchableOpacity
              onPress={() => {
                setLists(null);
                navigation.navigate('BroadcastsList', { create: true });
              }}
            >
              <Text style={{ color: theme.colors.emerald }}>Create a broadcast list</Text>
            </TouchableOpacity>
          )}
          {sharingContacts?.map((contact) => (
            <TouchableOpacity
              key={contact.id}
              style={{ padding: 14, backgroundColor: theme.colors.surface, borderRadius: 14 }}
              onPress={async () => {
                if (!user || !groupCanSend) return;
                const id = 'contact_' + Date.now();
                const message: ChatMessage = {
                  id,
                  clientTempId: id,
                  conversationId: conversation.id,
                  senderId: user.id,
                  type: 'contact',
                  body: JSON.stringify({ name: contact.savedName, phone: contact.phoneE164 }),
                  createdAt: new Date().toISOString(),
                  status: 'pending',
                  isEdited: false,
                  deletedForEveryone: false,
                };
                await socketService.sendMessage(message, conversation.peerUserId);
                setMessages((previous) => [...previous, message]);
                setSharingContacts(null);
                scrollToBottom();
              }}
            >
              <Text style={{ color: theme.colors.textPrimary }}>{contact.savedName}</Text>
              <Text style={{ color: theme.colors.textSecondary }}>{contact.phoneE164}</Text>
            </TouchableOpacity>
          ))}
          {sharingContacts?.length === 0 && (
            <Text style={{ color: theme.colors.textSecondary }}>
              No saved VOXA contacts to share.
            </Text>
          )}
        </ScrollView>
      </Modal>

      <Modal visible={locationOpen} animationType="slide" onRequestClose={()=>{setLocationOpen(false);setAttachmentsOpen(true);}}>
        <LocationPicker onBack={()=>{setLocationOpen(false);setAttachmentsOpen(true);}} onSend={handleShareLocation}/>
      </Modal>
      <Modal visible={peerOpen} animationType="slide" onRequestClose={() => setPeerOpen(false)}>
        <View style={{ flex: 1, backgroundColor: theme.colors.background, padding: 20, gap: 14 }}>
          <TouchableOpacity
            accessibilityLabel="Back"
            onPress={() => setPeerOpen(false)}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <ArrowLeft color={theme.colors.emerald} />
          </TouchableOpacity>
          {photo ? (
            <Image source={{ uri: photo }} style={{ width: 100, height: 100, borderRadius: 50 }} />
          ) : null}
          <Text style={{ color: theme.colors.textPrimary, fontSize: 24, fontWeight: '700' }}>
            {presence?.profile?.fullName || conversation.title}
          </Text>
          {presence?.profile?.phoneE164 ? (
            <Text style={{ color: theme.colors.textPrimary }}>{presence.profile.phoneE164}</Text>
          ) : null}
          {presenceText ? (
            <Text style={{ color: theme.colors.textSecondary }}>{presenceText}</Text>
          ) : null}
          <TouchableOpacity
            onPress={() => {
              setPeerOpen(false);
              setSharedOpen(true);
            }}
            style={{ paddingVertical: 12 }}
          >
            <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>
              Shared media, documents and links
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              setPeerOpen(false);
              setWallpaperOpen(true);
            }}
            style={{ paddingVertical: 12 }}
          >
            <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>Chat wallpaper</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={async () => {
              if (!(await promptBiometricUnlock('Confirm chat lock change'))) return;
              setPreferences(
                await saveChatPreferences(conversation.id, { locked: !preferences.locked })
              );
            }}
            style={{ paddingVertical: 12 }}
          >
            <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>
              {preferences.locked ? 'Turn off chat lock' : 'Lock this chat'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={handleCycleDisappearing} style={{ paddingVertical: 12 }}>
            <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>
              Disappearing messages · {disappearingTtl ? disappearingTtl / 86400 + ' days' : 'Off'}
            </Text>
          </TouchableOpacity>
          {latestStatus && (
            <View style={{ gap: 6 }}>
              <Text style={{ color: theme.colors.textPrimary, fontWeight: '700' }}>
                Latest status
              </Text>
              <Text style={{ color: theme.colors.textPrimary }}>{statusText}</Text>
              <Text style={{ color: theme.colors.textSecondary }}>
                {new Date(latestStatus.createdAt).toLocaleString()}
              </Text>
            </View>
          )}
        </View>
      </Modal>
      <Modal
        visible={sharedOpen}
        animationType="slide"
        onRequestClose={() => {
          setSharedOpen(false);
          setPeerOpen(true);
        }}
      >
        <View style={{ flex: 1, padding: 16, backgroundColor: theme.colors.background, gap: 12 }}>
          <TouchableOpacity
            onPress={() => {
              setSharedOpen(false);
              setPeerOpen(true);
            }}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <Text style={{ color: theme.colors.emerald }}>‹ Back</Text>
          </TouchableOpacity>
          <SharedContent conversationId={conversation.id} />
        </View>
      </Modal>
      <Modal
        visible={wallpaperOpen}
        animationType="slide"
        onRequestClose={() => {
          setWallpaperOpen(false);
          setPeerOpen(true);
        }}
      >
        <View style={{ flex: 1, padding: 18, gap: 12, backgroundColor: theme.colors.background }}>
          <TouchableOpacity
            onPress={() => {
              setWallpaperOpen(false);
              setPeerOpen(true);
            }}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <Text style={{ color: theme.colors.emerald }}>‹ Back</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={async () => {
              try {
                const wallpaper = await chooseChatWallpaper(conversation.id);
                if (wallpaper) {
                  setPreferences(await loadChatPreferences(conversation.id));
                  setWallpaperOpen(false);
                }
              } catch (err) {
                Alert.alert('Wallpaper', (err as Error).message);
              }
            }}
            style={{ paddingVertical: 12 }}
          >
            <Text style={{ color: theme.colors.emerald }}>Choose from gallery</Text>
          </TouchableOpacity>
          {(['plain', 'mint', 'dusk', 'paper'] as const).map((pattern) => (
            <TouchableOpacity
              key={pattern}
              style={{ paddingVertical: 14 }}
              onPress={async () => {
                setPreferences(
                  await saveChatPreferences(conversation.id, { pattern, wallpaper: undefined })
                );
                setWallpaperOpen(false);
              }}
            >
              <Text style={{ color: theme.colors.textPrimary }}>
                {pattern === 'plain'
                  ? 'Reset wallpaper'
                  : pattern.charAt(0).toUpperCase() + pattern.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </Modal>
      <Modal
        visible={securityModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSecurityModalOpen(false)}
      >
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
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  headerAction: { minWidth: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  peerAvatar: {
    width: 29,
    height: 29,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { flexShrink: 1, justifyContent: 'center' },
  searchBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    height: 44,
  },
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
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    marginTop: 4,
  },
  banner: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8 },
  composer: { flexDirection: 'row', alignItems: 'center', padding: 8, gap: 4 },
  toolBtn: { width: 34, height: 40, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minHeight: 42, borderRadius: 21, paddingHorizontal: 14, fontSize: 15 },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: { borderRadius: 24, padding: 22, gap: 12 },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  safetyCode: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 1.5,
    textAlign: 'center',
    paddingVertical: 8,
  },
  modalCloseBtn: { height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
