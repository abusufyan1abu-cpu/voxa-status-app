import React, { useEffect, useState } from 'react';
import { Alert, FlatList, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BubbleInput as TextInput } from '@/components/BubbleInput';
import {
  BroadcastDispatch,
  loadBroadcastHistory,
  sendBroadcast,
} from '@/services/broadcastService';
import * as DocumentPicker from 'expo-document-picker';
import { Info, Paperclip, Send, Trash2 } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { readBroadcastLists, writeBroadcastLists } from '@/storage/broadcastLists';
import { apiRequest } from '@/services/apiClient';
import { BroadcastList, BroadcastRecipient } from '@/types/models';

interface Props {
  route: { params: { broadcastList: BroadcastList } };
  navigation: {
    setOptions: (opts: Record<string, unknown>) => void;
    goBack: () => void;
  };
}

export const BroadcastDetailScreen: React.FC<Props> = ({ route, navigation }) => {
  const { broadcastList } = route.params;
  const { theme } = useAppTheme();
  const { user } = useAuth();

  const [name, setName] = useState(broadcastList.name);
  const [recipients, setRecipients] = useState<BroadcastRecipient[]>([]);
  const [messages, setMessages] = useState<BroadcastDispatch[]>([]);
  const [sending, setSending] = useState(false);
  const [reports, setReports] = useState<
    Record<
      string,
      {
        sentCount: number;
        deliveredCount: number;
        readCount: number;
        failedCount: number;
        totalEligible: number;
      }
    >
  >({});
  const [draft, setDraft] = useState('');
  const [infoOpen, setInfoOpen] = useState(false);
  const [renameInput, setRenameInput] = useState(broadcastList.name);

  const loadRecipients = async () => {
    try {
      const res = await apiRequest<{ recipients: BroadcastRecipient[] }>(
        `/api/v1/broadcasts/lists/${broadcastList.id}/recipients`
      );
      setRecipients(res.recipients);
    } catch {
      // Backend offline
    }
  };

  useEffect(() => {
    void loadRecipients();
    void loadBroadcastHistory(broadcastList.id).then(setMessages);
    const refresh = () =>
      apiRequest<{
        reports: Array<{
          campaignId: string;
          sentCount: number;
          deliveredCount: number;
          readCount: number;
          failedCount: number;
          totalEligible: number;
        }>;
      }>('/api/v1/broadcasts/lists/' + broadcastList.id + '/reports')
        .then((result) =>
          setReports(
            Object.fromEntries(result.reports.map((report) => [report.campaignId, report]))
          )
        )
        .catch(() => {});
    void refresh();
    const interval = setInterval(() => void refresh(), 10000);
    return () => clearInterval(interval);
  }, [broadcastList.id]);

  useEffect(() => {
    navigation.setOptions({
      headerTitle: () => (
        <TouchableOpacity onPress={() => setInfoOpen(true)}>
          <Text style={{ color: theme.colors.textPrimary, fontSize: 16, fontWeight: '700' }}>
            {name}
          </Text>
          <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
            {recipients.length || broadcastList.eligibleCount} recipients
          </Text>
        </TouchableOpacity>
      ),
      headerRight: () => (
        <TouchableOpacity onPress={() => setInfoOpen(true)} style={{ marginRight: 6 }}>
          <Info size={20} color={theme.colors.textPrimary} />
        </TouchableOpacity>
      ),
    });
  }, [name, recipients.length, theme]);

  const handleSend = async (retry?: BroadcastDispatch) => {
    if (sending || (!retry && !draft.trim())) return;
    setSending(true);
    try {
      await sendBroadcast(broadcastList.id, retry?.body ?? draft.trim(), retry);
      if (!retry) setDraft('');
    } catch (err) {
      Alert.alert('Broadcast dispatch', (err as Error).message);
    } finally {
      setMessages(await loadBroadcastHistory(broadcastList.id));
      setSending(false);
    }
  };

  const handlePickDocument = async () => {
    if (sending) return;
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setSending(true);
    try {
      await sendBroadcast(broadcastList.id, draft.trim() || asset.name, undefined, {
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType ?? 'application/octet-stream',
        size: asset.size,
      });
      setDraft('');
    } catch (error) {
      Alert.alert('Broadcast attachment', (error as Error).message);
    } finally {
      setMessages(await loadBroadcastHistory(broadcastList.id));
      setSending(false);
    }
  };

  const deliveryLabel=(message:BroadcastDispatch)=>{
    const ids=message.batches?.map(batch=>batch.campaignId)??[message.campaignId];
    const available=ids.map(id=>reports[id]).filter(Boolean);
    if(!available.length)return message.state==='accepted'?'Accepted by server':message.state;
    const totals=available.reduce((sum,report)=>({
      sent:sum.sent+report.sentCount,delivered:sum.delivered+report.deliveredCount,
      read:sum.read+report.readCount,failed:sum.failed+report.failedCount,
    }),{sent:0,delivered:0,read:0,failed:0});
    return 'Sent '+totals.sent+' · Delivered '+totals.delivered+' · Read '+totals.read+' · Failed '+totals.failed;
  };

  const handleSaveName = async () => {
    if (!renameInput.trim()) return;
    try {
      await apiRequest(`/api/v1/broadcasts/lists/${broadcastList.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: renameInput.trim() }),
      });
      setName(renameInput.trim());
      await readBroadcastLists(user?.id).then(lists => writeBroadcastLists(user?.id, lists.map(list =>
        list.id===broadcastList.id?{...list,name:renameInput.trim(),updatedAt:new Date().toISOString()}:list))).catch(()=>{});
    } catch (err) {
      Alert.alert('Rename Failed', (err as Error).message);
    }
  };

  const handleRemoveRecipient = async (recipientId: string) => {
    try {
      await apiRequest(`/api/v1/broadcasts/lists/${broadcastList.id}/recipients/${recipientId}`, {
        method: 'DELETE',
      });
      await loadRecipients();
    } catch (err) {
      Alert.alert('Remove Failed', (err as Error).message);
    }
  };

  const handleDeleteBroadcast = async () => {
    try {
      await apiRequest(`/api/v1/broadcasts/lists/${broadcastList.id}`, { method: 'DELETE' });
      await readBroadcastLists(user?.id).then(lists => writeBroadcastLists(user?.id, lists.filter(list => list.id!==broadcastList.id))).catch(()=>{});
      setInfoOpen(false);
      navigation.goBack();
    } catch (err) {
      Alert.alert('Delete Failed', (err as Error).message);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <FlatList
        data={messages}
        keyExtractor={(m) => m.campaignId}
        contentContainerStyle={{ padding: 14, gap: 8, flexGrow: 1 }}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={{ color: theme.colors.textSecondary, textAlign: 'center' }}>
              Messages sent here deliver privately to each recipient&apos;s 1-to-1 chat. Replies
              appear in individual chats.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.bubble, { backgroundColor: theme.colors.outgoingBubble }]}>
            <Text style={{ color: '#FFFFFF', fontSize: 15 }}>{item.body}</Text>
            <Text style={{ color: '#CBD5E1', fontSize: 11, marginTop: 4, textAlign: 'right' }}>
              {new Date(item.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>
            <Text style={{ color: '#CBD5E1', fontSize: 11, marginTop: 4 }}>
              {deliveryLabel(item)}
            </Text>
            {item.failures.length > 0 && (
              <Text style={{ color: '#FDE68A', fontSize: 11 }}>
                Unavailable contacts · {item.failures.join(', ')}
              </Text>
            )}
            {(item.state !== 'accepted'||item.failures.length>0) && (
              <TouchableOpacity
                disabled={sending}
                onPress={() => void handleSend(item)}
                style={{ paddingVertical: 8 }}
              >
                <Text style={{ color: '#fff', fontWeight: '700' }}>Retry</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      />

      <View style={[styles.composer, { backgroundColor: theme.colors.surface }]}>
        <TouchableOpacity onPress={handlePickDocument} style={styles.toolBtn}>
          <Paperclip size={19} color={theme.colors.textSecondary} />
        </TouchableOpacity>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Message broadcast..."
          placeholderTextColor={theme.colors.textMuted}
          style={[
            styles.input,
            { backgroundColor: theme.colors.surfaceSecondary, color: theme.colors.textPrimary },
          ]}
        />
        <TouchableOpacity
          disabled={sending || !draft.trim()}
          onPress={() => void handleSend()}
          style={[styles.sendBtn, { backgroundColor: theme.colors.emerald }]}
        >
          <Send size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <Modal visible={infoOpen} animationType="slide" onRequestClose={() => setInfoOpen(false)}>
        <View style={[styles.modalContainer, { backgroundColor: theme.colors.background }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.colors.textPrimary }]}>
              Broadcast Information
            </Text>
            <TouchableOpacity onPress={() => setInfoOpen(false)}>
              <Text style={{ color: theme.colors.emerald, fontWeight: '700' }}>Done</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.renameRow}>
            <TextInput
              value={renameInput}
              onChangeText={setRenameInput}
              style={[
                styles.input,
                { flex: 1, backgroundColor: theme.colors.surface, color: theme.colors.textPrimary },
              ]}
            />
            <TouchableOpacity
              onPress={handleSaveName}
              style={[styles.saveBtn, { backgroundColor: theme.colors.emerald }]}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Save</Text>
            </TouchableOpacity>
          </View>

          <Text style={{ color: theme.colors.textSecondary, marginVertical: 10 }}>
            Recipients ({recipients.length || broadcastList.eligibleCount})
          </Text>

          <FlatList
            data={recipients}
            keyExtractor={(r) => r.id}
            renderItem={({ item }) => (
              <View style={[styles.recipientRow, { backgroundColor: theme.colors.surface }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.colors.textPrimary, fontWeight: '600' }}>
                    {item.displayName}
                  </Text>
                  <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
                    {item.phoneE164}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => handleRemoveRecipient(item.id)}>
                  <Trash2 size={18} color={theme.colors.danger} />
                </TouchableOpacity>
              </View>
            )}
          />

          <TouchableOpacity
            onPress={handleDeleteBroadcast}
            style={[styles.deleteBtn, { backgroundColor: theme.colors.danger }]}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Delete Broadcast</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  emptyBox: { flex: 1, justifyContent: 'center', padding: 28 },
  bubble: {
    alignSelf: 'flex-end',
    maxWidth: '82%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
  },
  composer: { flexDirection: 'row', alignItems: 'center', padding: 8, gap: 6 },
  toolBtn: { width: 38, height: 42, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, height: 44, borderRadius: 22, paddingHorizontal: 14 },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalContainer: { flex: 1, padding: 18 },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: { fontSize: 20, fontWeight: '700' },
  renameRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  saveBtn: { height: 44, paddingHorizontal: 16, borderRadius: 14, justifyContent: 'center' },
  recipientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    marginBottom: 8,
  },
  deleteBtn: {
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
});
