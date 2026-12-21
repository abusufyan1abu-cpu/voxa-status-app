import React, { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {BubbleInput as TextInput} from '@/components/BubbleInput';
import { Plus, Search, Users } from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { apiRequest } from '@/services/apiClient';
import { localDb } from '@/storage/sqlite';
import { Conversation } from '@/types/models';

interface Props {
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
  };
}

export const GroupsTabScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useAppTheme();
  const [groups, setGroups] = useState<Conversation[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    async function loadGroups() {
    const cached = await localDb.getConversations();
    if (active) setGroups(cached.filter((c) => c.type === 'group'));
    try {
      const remote = await apiRequest<{ conversations: Conversation[] }>('/api/v1/conversations');
      await localDb.upsertConversations(remote.conversations);
      if (active) setGroups(remote.conversations.filter((c) => c.type === 'group'));
    } catch {
      // Uses local cache
    }
    }
    void loadGroups();
    return () => { active = false; };
  }, []));

  const filtered = groups.filter((g) =>
    g.title.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.brandText, { color: theme.colors.emerald }]}>VOXA</Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('CreateGroup')}
          style={[styles.plusBtn, { backgroundColor: theme.colors.surface }]}
        >
          <Plus size={20} color={theme.colors.textPrimary} />
        </TouchableOpacity>
      </View>
      <Text style={[styles.pageTitle, { color: theme.colors.textPrimary }]}>Groups</Text>

      <View style={[styles.searchBar, { backgroundColor: theme.colors.surface }]}>
        <Search size={16} color={theme.colors.textMuted} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search groups..."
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
            <Users size={30} color={theme.colors.emerald} />
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>No groups yet</Text>
            <Text style={[styles.emptyDesc, { color: theme.colors.textSecondary }]}>
              Tap + to create an end-to-end encrypted group (up to 1,000 members).
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={() => navigation.navigate('GroupChat', { conversation: item })}
            style={styles.row}
          >
            <View style={[styles.avatar, { backgroundColor: theme.colors.navy }]}>
              <Users size={20} color={theme.colors.emerald} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: theme.colors.textPrimary }]} numberOfLines={1}>
                {item.title}
              </Text>
              <Text style={[styles.preview, { color: theme.colors.textSecondary }]} numberOfLines={1}>
                {item.lastMessagePreview || 'Encrypted group conversation'}
              </Text>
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
  emptyState: { alignItems: 'center', gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: '700' },
  emptyDesc: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  preview: { fontSize: 13, marginTop: 2 },
});
