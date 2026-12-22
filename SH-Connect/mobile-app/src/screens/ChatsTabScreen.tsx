import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import {
  FlatList,
  Alert,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {BubbleInput as TextInput} from '@/components/BubbleInput';
import { Megaphone, MessageSquarePlus, MoreVertical, Pin, Search, Settings as SettingsIcon, Users, WifiOff } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/services/apiClient';
import { localDb } from '@/storage/sqlite';
import { socketService } from '@/services/socketClient';
import { BroadcastList, Conversation } from '@/types/models';
import { readBroadcastLists, writeBroadcastLists } from '@/storage/broadcastLists';
import { loadBroadcastHistory } from '@/services/broadcastService';
import {readChatLabels,type ChatLabels} from '@/services/groupChatTools';

type HomeChat = {
  key: string;
  title: string;
  lastMessageAt?: string | null;
  lastMessagePreview?: string | null;
  conversation?: Conversation;
  broadcastList?: BroadcastList;
};

interface Props {
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
  };
}

export const ChatsTabScreen: React.FC<Props> = ({ navigation }) => {
  const focused = useIsFocused();
  const { theme } = useAppTheme();
  const { user } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastList[]>([]);
  const [broadcastPreviews, setBroadcastPreviews] = useState<Record<string, {body:string;at:string}>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTop, setMenuTop] = useState(160);
  const menuButton = useRef<View>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isOnline, setIsOnline] = useState(true);
  const [labels,setLabels]=useState<ChatLabels>({});const [listFilter,setListFilter]=useState('All');

  const refreshSequence = useRef(0);
  const broadcastSequence = useRef(0);
  const loadConversations = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    const cached = await localDb.getConversations();
    if (sequence !== refreshSequence.current) return;
    setConversations(cached);
    try {
      const remote = await apiRequest<{ conversations: Conversation[] }>('/api/v1/conversations');
      await localDb.upsertConversations(remote.conversations);
      const updated = await localDb.getConversations();
      if (sequence !== refreshSequence.current) return;
      setConversations(updated.filter(conversation => conversation.type === 'direct' ||
        remote.conversations.some(current => current.id === conversation.id)).map(conversation=>({
        ...conversation,hasStatus:remote.conversations.find(c=>c.id===conversation.id)?.hasStatus,
      })));
    } catch {
      // Offline mode continues using SQLite cache
    }
  }, []);

  const loadBroadcasts = useCallback(async () => {
    const sequence = ++broadcastSequence.current;
    let lists = await readBroadcastLists(user?.id);
    if (sequence !== broadcastSequence.current) return;
    setBroadcasts(lists);
    try {
      const remote = await apiRequest<{lists:BroadcastList[]}>('/api/v1/broadcasts/lists');
      if (sequence !== broadcastSequence.current) return;
      lists = remote.lists;
      setBroadcasts(lists);
      await writeBroadcastLists(user?.id, lists).catch(() => {});
    } catch { /* Retain this account's cached lists while offline. */ }
    const previews = await Promise.all(lists.map(async list => {
      try {
        const history = await loadBroadcastHistory(list.id, user?.id);
        const latest = history.reduce<(typeof history)[number] | undefined>((last, item) =>
          !last || Date.parse(item.createdAt) > Date.parse(last.createdAt) ? item : last, undefined);
        return [list.id, latest ? { body: latest.body || (latest.type === 'text' ? 'No messages yet' : 'Attachment'), at: latest.createdAt } : null] as const;
      } catch { return [list.id, null] as const; }
    }));
    if (sequence === broadcastSequence.current) setBroadcastPreviews(Object.fromEntries(previews.filter((entry): entry is readonly [string,{body:string;at:string}] => entry[1] !== null)));
  }, [user?.id]);

  useEffect(() => {
    if (focused) { void loadConversations(); void loadBroadcasts();void readChatLabels(user?.id).then(setLabels); }
    return () => { refreshSequence.current++; broadcastSequence.current++; };
  }, [focused, loadConversations, loadBroadcasts,user?.id]);

  useEffect(() => socketService.subscribeToConnection((connected) => {
    setIsOnline(connected);
    if (connected) { void loadConversations(); void loadBroadcasts(); }
  }), [loadConversations, loadBroadcasts]);

  useEffect(() => {
    if(!focused)return;
    let timer:ReturnType<typeof setTimeout>;
    const stop=socketService.subscribeToMessages(()=>{
      clearTimeout(timer);
      timer=setTimeout(()=>void loadConversations(),250);
    });
    return ()=>{clearTimeout(timer);stop();};
  }, [focused, loadConversations]);

  const items: HomeChat[] = [
    ...conversations.map(conversation => ({key:'chat:'+conversation.id,title:conversation.title,
      lastMessageAt:conversation.lastMessageAt,lastMessagePreview:conversation.lastMessagePreview,conversation})),
    ...broadcasts.map(broadcastList => ({key:'broadcast:'+broadcastList.id,title:broadcastList.name,broadcastList,
      lastMessageAt:broadcastPreviews[broadcastList.id]?.at ?? broadcastList.updatedAt,
      lastMessagePreview:broadcastPreviews[broadcastList.id]?.body ?? broadcastList.recipientCount+' recipients'})),
  ];
  const listNames=[...new Set(Object.values(labels).flatMap(label=>label.lists??[]))];
  const filtered = items.filter(item => item.title.toLowerCase().includes(searchQuery.trim().toLowerCase())&&(listFilter==='All'||Boolean(item.conversation&&(listFilter==='Favorites'?labels[item.conversation.id]?.favorite:labels[item.conversation.id]?.lists?.includes(listFilter)))))
    .sort((a,b) => Number(b.conversation?.isPinned ?? false) - Number(a.conversation?.isPinned ?? false) ||
      (Date.parse(b.lastMessageAt ?? '') || 0) - (Date.parse(a.lastMessageAt ?? '') || 0));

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
        <Text style={[styles.pageTitle, { color: theme.colors.textPrimary }]}>Chats</Text>
        <View style={{flexDirection:'row',gap:8}}>
        <TouchableOpacity
          accessibilityLabel="Open contacts"
          onPress={() => navigation.navigate('Contacts')}
          style={[styles.plusBtn, { backgroundColor: theme.colors.surface }]}
        >
          <MessageSquarePlus size={20} color={theme.colors.textPrimary} />
        </TouchableOpacity>
        <TouchableOpacity ref={menuButton} onPress={()=>{
          menuButton.current?.measureInWindow((_x,y,_width,height)=>setMenuTop(y+height+6));
          setMenuOpen(true);
        }} accessibilityLabel="Chat menu" accessibilityRole="button"
          accessibilityState={{expanded:menuOpen}} style={[styles.plusBtn,{backgroundColor:theme.colors.surface}]}>
          <MoreVertical size={22} color={theme.colors.textPrimary}/>
        </TouchableOpacity>
        </View>
      </View>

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
          placeholder="Search chats..."
          placeholderTextColor={theme.colors.textMuted}
          style={[styles.searchInput, { color: theme.colors.textPrimary }]}
        />
      </View>

      {(Object.values(labels).some(label=>label.favorite)||listNames.length>0)&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:7,paddingHorizontal:14,paddingBottom:10}}>
        {['All','Favorites',...listNames].map(label=><Pressable key={label} accessibilityRole="button" accessibilityLabel={'Filter '+label} onPress={()=>setListFilter(label)} style={{paddingHorizontal:13,paddingVertical:8,borderRadius:20,backgroundColor:listFilter===label?theme.colors.emerald:theme.colors.surface}}><Text style={{color:listFilter===label?'#fff':theme.colors.textPrimary}}>{label}</Text></Pressable>)}
      </View>}
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.key}
        contentContainerStyle={filtered.length === 0 ? styles.emptyContainer : undefined}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
              No conversations yet
            </Text>
            <Text style={[styles.emptyDesc, { color: theme.colors.textSecondary }]}>
              Open contacts to start a chat, or use the menu for a new group or broadcast.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            accessibilityLabel={'Open '+(item.broadcastList?'broadcast ':item.conversation?.type==='group'?'group ':'chat ')+item.title}
            onLongPress={item.conversation?()=>Alert.alert(item.title,undefined,[
              {text:item.conversation!.isPinned?'Unpin chat':'Pin chat',onPress:async()=>{
                try {await localDb.togglePin(item.conversation!.id); await loadConversations();}
                catch(err){Alert.alert('Pinned chats',(err as Error).message);}
              }},{text:'Cancel',style:'cancel'},
            ]):undefined}
            onPress={() => item.broadcastList
              ? navigation.navigate('BroadcastDetail',{broadcastList:item.broadcastList})
              : navigation.navigate(item.conversation!.type==='group'?'GroupChat':'PersonalChat',{conversation:item.conversation!})}
            style={styles.row}
          >
            <View style={[styles.avatar, { backgroundColor: theme.colors.navy,
              borderColor:item.conversation?.hasStatus?theme.colors.emerald:undefined,borderWidth:item.conversation?.hasStatus?3:0 }]}>
              {item.conversation?.avatarUrl ? <Image source={{uri:item.conversation.avatarUrl}} style={{width:48,height:48,borderRadius:24}}/> :
                item.broadcastList?<Megaphone size={23} color="#FFFFFF"/>:item.conversation?.type==='group'?<Users size={23} color="#FFFFFF"/>:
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
                  {item.conversation?.isPinned && <Pin size={13} color={theme.colors.textMuted} />}
                  {(item.conversation?.unreadCount ?? 0) > 0 && (
                    <View style={[styles.unreadBadge, { backgroundColor: theme.colors.emerald }]}>
                      <Text style={styles.unreadText}>{item.conversation!.unreadCount}</Text>
                    </View>
                  )}
                </View>
              </View>
            </View>
          </TouchableOpacity>
        )}
      />
      <Modal visible={menuOpen} transparent statusBarTranslucent animationType="fade" onRequestClose={()=>setMenuOpen(false)}>
        <Pressable accessibilityLabel="Close chat menu" onPress={()=>setMenuOpen(false)} style={[styles.menuBackdrop,{paddingTop:menuTop}]}>
          <View accessibilityViewIsModal style={[styles.menu,{backgroundColor:theme.colors.surface,borderColor:theme.colors.border}]}>
            <Pressable accessibilityRole="menuitem" accessibilityLabel="New group" style={styles.menuItem}
              onPress={()=>{setMenuOpen(false);navigation.navigate('CreateGroup');}}>
              <Users size={19} color={theme.colors.emerald}/><Text style={{color:theme.colors.textPrimary}}>New group</Text>
            </Pressable>
            <Pressable accessibilityRole="menuitem" accessibilityLabel="New broadcast" style={styles.menuItem}
              onPress={()=>{setMenuOpen(false);navigation.navigate('BroadcastsList',{create:true});}}>
              <Megaphone size={19} color={theme.colors.emerald}/><Text style={{color:theme.colors.textPrimary}}>New broadcast</Text>
            </Pressable>
            <Pressable accessibilityRole="menuitem" accessibilityLabel="Settings" style={styles.menuItem}
              onPress={()=>{setMenuOpen(false);navigation.navigate('Settings');}}>
              <SettingsIcon size={19} color={theme.colors.emerald}/><Text style={{color:theme.colors.textPrimary}}>Settings</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  menuBackdrop: {flex:1,backgroundColor:'rgba(0,0,0,0.12)',alignItems:'flex-end',paddingRight:12},
  menu: {minWidth:210,paddingVertical:6,borderRadius:16,borderWidth:StyleSheet.hairlineWidth,elevation:9,shadowColor:'#000',shadowOffset:{width:0,height:4},shadowOpacity:0.15,shadowRadius:12},
  menuItem: {minHeight:52,paddingHorizontal:18,flexDirection:'row',alignItems:'center',gap:14},
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  brandText: { fontSize: 15, fontWeight: '800', letterSpacing: 0.5 },
  pageTitle: { fontSize: 26, fontWeight: '800', marginTop: 2, marginBottom: 8 },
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
