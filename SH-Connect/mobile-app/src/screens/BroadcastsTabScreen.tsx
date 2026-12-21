import React, { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {BubbleInput as TextInput} from '@/components/BubbleInput';
import { Check, Megaphone, Plus, Search } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { readBroadcastLists, writeBroadcastLists } from '@/storage/broadcastLists';
import { apiRequest } from '@/services/apiClient';
import { BroadcastList, SyncedContact } from '@/types/models';

interface Props {
  route?:{params?:{create?:boolean}};
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
    setParams?:(params:{create:boolean})=>void;
  };
}

export const BroadcastsTabScreen: React.FC<Props> = ({ navigation,route }) => {
  const { theme } = useAppTheme();
  const { user } = useAuth();
  const [lists, setLists] = useState<BroadcastList[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createStep, setCreateStep] = useState<'contacts' | 'name'>('contacts');
  const [contacts, setContacts] = useState<SyncedContact[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [broadcastName, setBroadcastName] = useState('');

  const loadLists = async () => {
    try {
      const res = await apiRequest<{ lists: BroadcastList[] }>('/api/v1/broadcasts/lists');
      setLists(res.lists);
      await writeBroadcastLists(user?.id, res.lists).catch(() => {});
    } catch {
      // Backend offline
    }
  };

  useEffect(() => {
    void readBroadcastLists(user?.id).then(setLists).then(loadLists);
  }, [user?.id]);

  const openCreator = async () => {
    setCreateStep('contacts');
    setSelectedIds(new Set());
    setBroadcastName('');
    setCreateOpen(true);
    try {
      const res = await apiRequest<{ contacts: SyncedContact[] }>('/api/v1/contacts');
      setContacts(res.contacts.filter((c) => c.isRegistered && !c.isBlocked));
    } catch {
      setContacts([]);
    }
  };

  useEffect(()=>{
    if(route?.params?.create){
      void openCreator();
      navigation.setParams?.({create:false});
    }
  },[route?.params?.create]);

  const eligibleContacts = contacts.filter((c) =>
    c.savedName.toLowerCase().includes(contactSearch.trim().toLowerCase())
  );

  const toggleSelectAll = () => {
    if (selectedIds.size === eligibleContacts.length && eligibleContacts.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(eligibleContacts.map((c) => c.id)));
    }
  };

  const handleCreateBroadcast = async () => {
    const finalName = broadcastName.trim() || `Broadcast (${selectedIds.size})`;
    try {
      const created = await apiRequest<BroadcastList>('/api/v1/broadcasts/lists', {
        method: 'POST',
        body: JSON.stringify({
          name: finalName,
          recipientUserIds: Array.from(selectedIds)
            .map((id) => contacts.find((c) => c.id === id)?.registeredUserId)
            .filter(Boolean),
        }),
      });
      await writeBroadcastLists(user?.id, [created, ...lists.filter(list => list.id !== created.id)]).catch(() => {});
      setCreateOpen(false);
      setBroadcastName('');
      setSelectedIds(new Set());
      await loadLists();
      navigation.navigate('BroadcastDetail', { broadcastList: created });
    } catch (err) {
      Alert.alert('Create Broadcast', (err as Error).message);
    }
  };

  const filteredLists = lists.filter((l) =>
    l.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={styles.topRow}>
        <View style={[styles.searchBox, { backgroundColor: theme.colors.surface }]}>
          <Search size={17} color={theme.colors.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search broadcasts..."
            placeholderTextColor={theme.colors.textMuted}
            style={{ flex: 1, color: theme.colors.textPrimary, fontSize: 14 }}
          />
        </View>
        <TouchableOpacity
          onPress={openCreator}
          style={[styles.newBtn, { backgroundColor: theme.colors.emerald }]}
        >
          <Plus size={18} color="#FFFFFF" />
          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>New Broadcast</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={filteredLists}
        keyExtractor={(item) => item.id}
        contentContainerStyle={filteredLists.length === 0 ? styles.emptyContainer : { paddingHorizontal: 14 }}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Megaphone size={34} color={theme.colors.navy} />
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
              Create your first broadcast
            </Text>
            <Text style={[styles.emptyDesc, { color: theme.colors.textSecondary }]}>
              Select eligible contacts first, then name and send private 1-to-1 encrypted updates.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={() => navigation.navigate('BroadcastDetail', { broadcastList: item })}
            style={[styles.listCard, { backgroundColor: theme.colors.surface }]}
          >
            <Text style={[styles.listName, { color: theme.colors.textPrimary }]}>{item.name}</Text>
            <Text style={[styles.listMeta, { color: theme.colors.textMuted }]}>
              {item.eligibleCount} recipients
            </Text>
          </TouchableOpacity>
        )}
      />

      <Modal visible={createOpen} animationType="slide"
        onRequestClose={() => createStep === 'name' ? setCreateStep('contacts') : setCreateOpen(false)}>
        <View style={[styles.modalContainer, { backgroundColor: theme.colors.background }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: theme.colors.textPrimary }]}>
              {createStep === 'contacts' ? 'Select Contacts' : 'Name Broadcast'}
            </Text>
            <TouchableOpacity onPress={() => createStep === 'name' ? setCreateStep('contacts') : setCreateOpen(false)}>
              <Text style={{ color: theme.colors.textMuted, fontWeight: '600' }}>Back</Text>
            </TouchableOpacity>
          </View>

          {createStep === 'contacts' ? (
            <>
              <View style={styles.searchSelectRow}>
                <TextInput
                  value={contactSearch}
                  onChangeText={setContactSearch}
                  placeholder="Search registered contacts..."
                  placeholderTextColor={theme.colors.textMuted}
                  style={[styles.input, { flex: 1, marginBottom: 0, backgroundColor: theme.colors.surface, color: theme.colors.textPrimary }]}
                />
                <TouchableOpacity onPress={toggleSelectAll} style={[styles.selectAllBtn, { backgroundColor: theme.colors.surface }]}>
                  <Text style={{ color: theme.colors.emerald, fontWeight: '700', fontSize: 12 }}>Select All</Text>
                </TouchableOpacity>
              </View>

              <FlatList
                data={eligibleContacts}
                keyExtractor={(c) => c.id}
                ListEmptyComponent={
                  <Text style={{ color: theme.colors.textSecondary, textAlign: 'center', marginTop: 32 }}>
                    No registered contacts synced yet.
                  </Text>
                }
                renderItem={({ item }) => {
                  const selected = selectedIds.has(item.id);
                  return (
                    <TouchableOpacity
                      onPress={() => {
                        const next = new Set(selectedIds);
                        if (selected) next.delete(item.id);
                        else next.add(item.id);
                        setSelectedIds(next);
                      }}
                      style={[styles.contactRow, { backgroundColor: theme.colors.surface }]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: theme.colors.textPrimary, fontWeight: '600' }}>{item.savedName}</Text>
                        <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>{item.phoneE164}</Text>
                      </View>
                      {selected && <Check size={18} color={theme.colors.emerald} />}
                    </TouchableOpacity>
                  );
                }}
              />

              <TouchableOpacity
                disabled={selectedIds.size === 0}
                onPress={() => setCreateStep('name')}
                style={[styles.createSubmitBtn, { backgroundColor: selectedIds.size > 0 ? theme.colors.emerald : theme.colors.textMuted }]}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
                  Next: Name Broadcast ({selectedIds.size})
                </Text>
              </TouchableOpacity>
            </>
          ) : (
            <View style={{ flex: 1, justifyContent: 'space-between' }}>
              <View>
                <Text style={{ color: theme.colors.textSecondary, marginBottom: 10 }}>
                  {selectedIds.size} eligible recipients selected
                </Text>
                <TextInput
                  value={broadcastName}
                  onChangeText={setBroadcastName}
                  placeholder="Enter broadcast name..."
                  placeholderTextColor={theme.colors.textMuted}
                  autoFocus
                  style={[styles.input, { backgroundColor: theme.colors.surface, color: theme.colors.textPrimary }]}
                />
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  onPress={() => setCreateStep('contacts')}
                  style={[styles.createSubmitBtn, { flex: 1, backgroundColor: theme.colors.surface }]}
                >
                  <Text style={{ color: theme.colors.textPrimary, fontWeight: '600' }}>Back</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleCreateBroadcast}
                  style={[styles.createSubmitBtn, { flex: 2, backgroundColor: theme.colors.emerald }]}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Create & Open Broadcast</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  topRow: { flexDirection: 'row', padding: 14, gap: 10, alignItems: 'center' },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, borderRadius: 14, paddingHorizontal: 12 },
  newBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, borderRadius: 14, paddingHorizontal: 14 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  emptyState: { alignItems: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '700', marginTop: 10, marginBottom: 6 },
  emptyDesc: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  listCard: { padding: 16, borderRadius: 16, marginBottom: 10 },
  listName: { fontSize: 16, fontWeight: '700' },
  listMeta: { fontSize: 13, marginTop: 4 },
  modalContainer: { flex: 1, padding: 16 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontSize: 20, fontWeight: '700' },
  input: { height: 46, borderRadius: 14, paddingHorizontal: 14, marginBottom: 12 },
  searchSelectRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  selectAllBtn: { justifyContent: 'center', paddingHorizontal: 14, borderRadius: 14 },
  contactRow: { flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: 14, marginBottom: 8 },
  createSubmitBtn: { height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
});
