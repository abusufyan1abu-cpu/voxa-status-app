import React, { useEffect, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import {
  FlatList,
  Alert,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {BubbleInput as TextInput} from '@/components/BubbleInput';
import { Pin, Plus, Search, WifiOff } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { apiRequest } from '@/services/apiClient';
import { localDb } from '@/storage/sqlite';
import { socketService } from '@/services/socketClient';
import { Conversation } from '@/types/models';

interface Props {
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
  };
}

export const ChatsTabScreen: React.FC<Props> = ({ navigation }) => {
  const focused = useIsFocused();
  const { theme } = useAppTheme();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isOnline, setIsOnline] = useState(true);

  const loadConversations = async () => {
    const cached = await localDb.getConversations();
    setConversations(cached.filter((c) => c.type === 'direct'));
    try {
      const remote = await apiRequest<{ conversations: Conversation[] }>('/api/v1/conversations');
      await localDb.upsertConversations(remote.conversations);
      const updated = await localDb.getConversations();
      setConversations(updated.filter((c) => c.type === 'direct').map(conversation=>({
        ...conversation,hasStatus:remote.conversations.find(c=>c.id===conversation.id)?.hasStatus,
      })));
    } catch {
      // Offline mode continues using SQLite cache
    }
  };

  useEffect(() => {
    if (focused) void loadConversations();
  }, [focused]);

  useEffect(() => socketService.subscribeToConnection((connected) => {
    setIsOnline(connected);
    if (connected) void loadConversations();
  }), []);

  useEffect(() => {
    if(!focused)return;
    let timer:ReturnType<typeof setTimeout>;
    const stop=socketService.subscribeToMessages(()=>{
      clearTimeout(timer);
      timer=setTimeout(()=>void loadConversations(),250);
    });
    return ()=>{clearTimeout(timer);stop();};
  }, [focused]);

  const filtered = conversations
    .filter((c) => c.title.toLowerCase().includes(searchQuery.trim().toLowerCase()))
    .sort((a, b) => Number(b.isPinned) - Number(a.isPinned));

  const messageDate = (value:string) => {
    const date=new Date(value);
    const today=new Date();
    if (date.toDateString()===today.toDateString()) return date.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
    today.setDate(today.getDate()-1);
    return date.toDateString()===today.toDateString()?'Yesterday':date.toLocaleDateString();
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.brandText, { color: theme.colors.emerald }]}>VOXA</Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('Contacts')}
          style={[styles.plusBtn, { backgroundColor: theme.colors.surface }]}
        >
          <Plus size={20} color={theme.colors.textPrimary} />
        </TouchableOpacity>
      </View>
      <Text style={[styles.pageTitle, { color: theme.colors.textPrimary }]}>Chats</Text>

      {!isOnline && (
        <View style={[styles.offlineBar, { backgroundColor: theme.colors.surfaceSecondary }]}>
          <WifiOff size={14} color={theme.colors.textMuted} />
          <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
            Connecting to VOXA server...
          </Text>
        </View>
      )}

      <View style={[styles.searchBar, { backgroundColor: theme.colors.surface }]}>
        <Search size={16} color={theme.colors.textMuted} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search personal chats..."
          placeholderTextColor={theme.colors.textMuted}
          style={[styles.searchInput, { color: theme.colors.textPrimary }]}
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={filtered.length === 0 ? styles.emptyContainer : undefined}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
              No conversations yet
            </Text>
            <Text style={[styles.emptyDesc, { color: theme.colors.textSecondary }]}>
              Tap + above to view your contacts and start a private encrypted chat.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            onLongPress={()=>Alert.alert(item.title,undefined,[
              {text:item.isPinned?'Unpin chat':'Pin chat',onPress:async()=>{
                try {await localDb.togglePin(item.id); await loadConversations();}
                catch(err){Alert.alert('Pinned chats',(err as Error).message);}
              }},{text:'Cancel',style:'cancel'},
            ])}
            onPress={() =>
              navigation.navigate('PersonalChat', {
                conversation: item,
              })
            }
            style={styles.row}
          >
            <View style={[styles.avatar, { backgroundColor: theme.colors.navy,
              borderColor:item.hasStatus?theme.colors.emerald:undefined,borderWidth:item.hasStatus?3:0 }]}>
              {item.avatarUrl ? <Image source={{uri:item.avatarUrl}} style={{width:48,height:48,borderRadius:24}}/> :
                <Text style={styles.avatarInitial}>{item.title.slice(0, 1).toUpperCase()}</Text>}
            </View>
            <View style={styles.rowBody}>
              <View style={styles.rowHeader}>
                <Text style={[styles.rowTitle, { color: theme.colors.textPrimary }]} numberOfLines={1}>
                  {item.title}
                </Text>
                {item.lastMessageAt && (
                  <Text style={[styles.timestamp, { color: theme.colors.textMuted }]}>
                    {messageDate(item.lastMessageAt)}
                  </Text>
                )}
              </View>
              <View style={styles.rowFooter}>
                <Text style={[styles.preview, { color: theme.colors.textSecondary }]} numberOfLines={1}>
                  {item.lastMessagePreview || 'No messages yet'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {item.isPinned && <Pin size={13} color={theme.colors.textMuted} />}
                  {item.unreadCount > 0 && (
                    <View style={[styles.unreadBadge, { backgroundColor: theme.colors.emerald }]}>
                      <Text style={styles.unreadText}>{item.unreadCount}</Text>
                    </View>
                  )}
                </View>
              </View>
            </View>
          </TouchableOpacity>
        )}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  brandText: { fontSize: 15, fontWeight: '800', letterSpacing: 0.5 },
  pageTitle: { fontSize: 26, fontWeight: '800', paddingHorizontal: 16, marginTop: 2, marginBottom: 8 },
  plusBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  offlineBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 14,
    marginBottom: 8,
    paddingHorizontal: 14,
    height: 42,
    borderRadius: 21,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  emptyState: { alignItems: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '700', marginBottom: 6 },
  emptyDesc: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarInitial: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  rowBody: { flex: 1 },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowTitle: { fontSize: 16, fontWeight: '600', flex: 1, marginRight: 8 },
  timestamp: { fontSize: 12 },
  rowFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  preview: { fontSize: 14, flex: 1, marginRight: 8 },
  unreadBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  unreadText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
});
