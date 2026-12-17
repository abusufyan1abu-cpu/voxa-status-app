import React, { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Send, Shield, Users } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import {
  createGroupSenderKey,
  encryptWithGroupSenderKey,
} from '@/crypto/voxaE2eeProtocol';
import { apiRequest } from '@/services/apiClient';
import { socketService } from '@/services/socketClient';
import { localDb } from '@/storage/sqlite';
import { ChatMessage, Conversation, GroupMember } from '@/types/models';

interface Props {
  route: { params: { conversation: Conversation } };
  navigation: {
    setOptions: (opts: Record<string, unknown>) => void;
    goBack: () => void;
  };
}

export const GroupChatScreen: React.FC<Props> = ({ route, navigation }) => {
  const { conversation } = route.params;
  const { theme } = useAppTheme();
  const { user } = useAuth();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [showMembers, setShowMembers] = useState(false);
  const [draft, setDraft] = useState('');

  const myMember = members.find((m) => m.userId === user?.id);
  const isAdmin = myMember?.role === 'owner' || myMember?.role === 'admin';
  const sendBlockedByAdminPolicy = Boolean(conversation.onlyAdminsCanSend && !isAdmin);

  useEffect(() => {
    navigation.setOptions({
      title: `${conversation.title} (${members.length || conversation.memberCount || 0}/1000)`,
      headerRight: () => (
        <TouchableOpacity onPress={() => setShowMembers((v) => !v)} style={{ marginRight: 8 }}>
          <Users size={20} color="#FFFFFF" />
        </TouchableOpacity>
      ),
    });
  }, [conversation.title, members.length]);

  useEffect(() => {
    (async () => {
      try {
        const [msgsRes, memRes] = await Promise.all([
          apiRequest<{ messages: ChatMessage[] }>(`/api/v1/conversations/${conversation.id}/messages`),
          apiRequest<{ members: GroupMember[] }>(`/api/v1/groups/${conversation.groupId}/members`),
        ]);
        setMessages(msgsRes.messages);
        setMembers(memRes.members);
      } catch {
        // Offline / unconfigured backend
      }
    })();
  }, [conversation.id, conversation.groupId]);

  const handleToggleAdmin = async (member: GroupMember) => {
    if (!isAdmin || member.role === 'owner') return;
    try {
      await apiRequest(`/api/v1/groups/${conversation.groupId}/admins/${member.userId}`, {
        method: member.role === 'admin' ? 'DELETE' : 'POST',
      });
      setMembers((prev) =>
        prev.map((m) =>
          m.userId === member.userId ? { ...m, role: m.role === 'admin' ? 'member' : 'admin' } : m
        )
      );
    } catch (err) {
      Alert.alert('Permission Error', (err as Error).message);
    }
  };

  const handleLeaveGroup = async () => {
    try {
      await apiRequest(`/api/v1/groups/${conversation.groupId}/leave`, { method: 'POST' });
      navigation.goBack();
    } catch (err) {
      Alert.alert('Leave Group', (err as Error).message);
    }
  };

  const handleSend = async () => {
    if (!draft.trim() || !user || sendBlockedByAdminPolicy) return;
    const groupId = conversation.groupId || conversation.id;
    let senderKey = await localDb.getGroupSenderKey(groupId, user.id);
    if (!senderKey) {
      senderKey = createGroupSenderKey(1);
    }
    const aad = new TextEncoder().encode(`${groupId}:${user.id}`);
    const { nextSenderKey, payload } = encryptWithGroupSenderKey(
      senderKey,
      new TextEncoder().encode(JSON.stringify({ body: draft.trim() })),
      aad
    );
    await localDb.saveGroupSenderKey(groupId, user.id, nextSenderKey);

    const tempId = `tmp_${Date.now()}`;
    const msg: ChatMessage = {
      id: tempId,
      clientTempId: tempId,
      conversationId: conversation.id,
      senderId: user.id,
      senderName: user.fullName,
      type: 'text',
      body: draft.trim(),
      ciphertextEnvelope: {
        version: 1,
        senderIdentityDhPubB64: `group-key-${payload.keyId}`,
        dhRatchetPubB64: `iter-${payload.iteration}`,
        n: payload.iteration,
        pn: 0,
        ivB64: payload.ivB64,
        ciphertextB64: payload.ciphertextB64,
      },
      status: 'pending',
      isEdited: false,
      deletedForEveryone: false,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, msg]);
    setDraft('');
    await socketService.sendMessage(msg);
  };

  if (showMembers) {
    return (
      <View style={[styles.container, { backgroundColor: theme.colors.background, padding: 14 }]}>
        <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
          Group Members ({members.length} / 1,000 max)
        </Text>
        <FlatList
          data={members}
          keyExtractor={(m) => m.userId}
          renderItem={({ item }) => (
            <View style={[styles.memberRow, { backgroundColor: theme.colors.surface }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.textPrimary, fontWeight: '600' }}>{item.fullName}</Text>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
                  @{item.username} · {item.role}
                </Text>
              </View>
              {isAdmin && item.role !== 'owner' && (
                <TouchableOpacity
                  onPress={() => handleToggleAdmin(item)}
                  style={[styles.adminChip, { borderColor: theme.colors.emerald }]}
                >
                  <Shield size={14} color={theme.colors.emerald} />
                  <Text style={{ color: theme.colors.emerald, fontSize: 12, fontWeight: '600' }}>
                    {item.role === 'admin' ? 'Remove Admin' : 'Make Admin'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        />
        <TouchableOpacity
          onPress={handleLeaveGroup}
          style={[styles.leaveBtn, { backgroundColor: theme.colors.danger }]}
        >
          <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Leave Group</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <FlatList
        data={messages}
        keyExtractor={(m) => m.clientTempId}
        contentContainerStyle={{ padding: 14, gap: 8 }}
        renderItem={({ item }) => {
          const isMine = item.senderId === user?.id;
          return (
            <View
              style={[
                styles.bubble,
                {
                  alignSelf: isMine ? 'flex-end' : 'flex-start',
                  backgroundColor: isMine ? theme.colors.outgoingBubble : theme.colors.incomingBubble,
                },
              ]}
            >
              {!isMine && (
                <Text style={{ color: theme.colors.emerald, fontSize: 11, fontWeight: '700', marginBottom: 2 }}>
                  {item.senderName}
                </Text>
              )}
              <Text style={{ color: isMine ? '#FFFFFF' : theme.colors.textPrimary }}>{item.body}</Text>
            </View>
          );
        }}
      />

      {sendBlockedByAdminPolicy ? (
        <View style={[styles.restrictedBar, { backgroundColor: theme.colors.surface }]}>
          <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>
            Only group administrators can send messages in this group.
          </Text>
        </View>
      ) : (
        <View style={[styles.composer, { backgroundColor: theme.colors.surface }]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Message group..."
            placeholderTextColor={theme.colors.textMuted}
            style={[styles.input, { backgroundColor: theme.colors.surfaceSecondary, color: theme.colors.textPrimary }]}
          />
          <TouchableOpacity onPress={handleSend} style={[styles.sendBtn, { backgroundColor: theme.colors.emerald }]}>
            <Send size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  memberRow: { flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: 14, marginBottom: 8 },
  adminChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  leaveBtn: { height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  bubble: { maxWidth: '82%', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18 },
  restrictedBar: { padding: 14, alignItems: 'center' },
  composer: { flexDirection: 'row', alignItems: 'center', padding: 8, gap: 8 },
  input: { flex: 1, height: 42, borderRadius: 21, paddingHorizontal: 14 },
  sendBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});
