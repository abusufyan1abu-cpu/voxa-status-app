import React, { useCallback, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { BubbleInput } from '@/components/BubbleInput';
import { useAppTheme } from '@/context/ThemeContext';
import { apiRequest } from '@/services/apiClient';
import { chooseProfilePhoto } from '@/services/profilePhoto';
import type { Conversation, GroupMember, SyncedContact } from '@/types/models';
import { SharedContent } from '@/components/SharedContent';

type GroupInfo = {
  name: string;
  description: string;
  avatar_url?: string | null;
  role: 'owner' | 'admin' | 'member';
  only_admins_can_send: boolean;
  only_admins_edit_info: boolean;
  only_admins_add_members: boolean;
  member_approval: boolean;
};
type Props = {
  route: { params: { conversation: Conversation } };
  navigation: { pop: (count?: number) => void };
};
export function GroupInfoScreen({ route, navigation }: Props) {
  const { conversation } = route.params;
  const {
    theme: { colors },
  } = useAppTheme();
  const [group, setGroup] = useState<GroupInfo>();
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [contacts, setContacts] = useState<SyncedContact[]>([]);
  const [adding, setAdding] = useState(false);
  const [shared, setShared] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const id = conversation.groupId;
  const path = '/api/v1/groups/' + id;
  const isAdmin = group?.role === 'admin' || group?.role === 'owner';

  const load = useCallback(async () => {
    const [info, list] = await Promise.all([
      apiRequest<{ group: GroupInfo }>(path),
      apiRequest<{ members: GroupMember[] }>(path + '/members'),
    ]);
    setGroup(info.group);
    setMembers(list.members);
  }, [path]);
  useFocusEffect(
    useCallback(() => {
      void load().catch((error) => Alert.alert('Group information', error.message));
    }, [load])
  );

  async function change(route: string, method = 'POST', body?: unknown) {
    if (busy) return;
    setBusy(true);
    try {
      await apiRequest(path + route, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      await load();
    } catch (err) {
      Alert.alert('Group', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!group) return;
    await change('', 'PATCH', {
      name: group.name,
      description: group.description,
      avatarUrl: group.avatar_url,
      ...(isAdmin
        ? {
            onlyAdminsCanSend: group.only_admins_can_send,
            onlyAdminsEditInfo: group.only_admins_edit_info,
            onlyAdminsAddMembers: group.only_admins_add_members,
          }
        : {}),
    });
  }
  async function openContacts() {
    try {
      const result = await apiRequest<{ contacts: SyncedContact[] }>('/api/v1/contacts');
      setContacts(
        result.contacts.filter(
          (contact) => !members.some((member) => member.userId === contact.registeredUserId)
        )
      );
      setAdding(true);
    } catch (err) {
      Alert.alert('Add members', (err as Error).message);
    }
  }
  const button = (label: string, onPress: () => void, danger = false) => (
    <Pressable
      disabled={busy}
      key={label}
      onPress={onPress}
      style={{ minHeight: 46, justifyContent: 'center' }}
    >
      <Text style={{ color: danger ? colors.danger : colors.emerald, fontWeight: '600' }}>
        {label}
      </Text>
    </Pressable>
  );
  const editable = isAdmin || !group?.only_admins_edit_info;
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 18, gap: 12, backgroundColor: colors.background }}
    >
      <View style={{ alignItems: 'center', gap: 8 }}>
        {group?.avatar_url ? (
          <Image
            source={{ uri: group.avatar_url }}
            style={{ width: 110, height: 110, borderRadius: 55 }}
          />
        ) : (
          <View
            style={{
              width: 110,
              height: 110,
              borderRadius: 55,
              backgroundColor: colors.surfaceSecondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: colors.emerald, fontSize: 35 }}>
              {(group?.name ?? conversation.title).slice(0, 1)}
            </Text>
          </View>
        )}
        {editable &&
          button('Change group photo', async () => {
            try {
              const photo = await chooseProfilePhoto();
              if (photo) setGroup((value) => value && { ...value, avatar_url: photo });
            } catch (err) {
              Alert.alert('Group photo', (err as Error).message);
            }
          })}
        <Text style={{ color: colors.textPrimary, fontSize: 23, fontWeight: '700' }}>
          {group?.name ?? conversation.title}
        </Text>
        <Text style={{ color: colors.textSecondary }}>{members.length} members</Text>
      </View>
      {group && (
        <>
          <BubbleInput
            accessibilityLabel="Group name"
            value={group.name}
            editable={editable}
            maxLength={120}
            onChangeText={(name) => setGroup({ ...group, name })}
          />
          <BubbleInput
            accessibilityLabel="Group description"
            value={group.description}
            editable={editable}
            maxLength={500}
            placeholder="Group description"
            onChangeText={(description) => setGroup({ ...group, description })}
            multiline
          />
          {isAdmin &&
            (
              [
                ['only_admins_can_send', 'Only admins can send messages'],
                ['only_admins_edit_info', 'Only admins can edit group information'],
                ['only_admins_add_members', 'Only admins can add members'],
              ] as const
            ).map(([key, label]) => (
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Text style={{ color: colors.textPrimary, flex: 1 }}>{label}</Text>
                <Switch
                  value={group[key]}
                  disabled={busy}
                  onValueChange={(value) => setGroup({ ...group, [key]: value })}
                />
              </View>
            ))}
          {editable && button(busy ? 'Saving…' : 'Save group information', () => void save())}
          {(isAdmin || !group.only_admins_add_members) &&
            button('Add members', () => void openContacts())}

        </>
      )}
      <Text style={{ color: colors.textPrimary, fontWeight: '700', fontSize: 17 }}>Members</Text>
      {button('Media, documents and links', () => setShared(true))}
      <BubbleInput value={query} onChangeText={setQuery} placeholder="Search members" />
      {members
        .filter((member) => member.fullName.toLowerCase().includes(query.toLowerCase()))
        .map((member) => (
          <View
            key={member.userId}
            style={{ paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            {member.avatarUrl ? (
              <Image
                source={{ uri: member.avatarUrl }}
                style={{ width: 40, height: 40, borderRadius: 20 }}
              />
            ) : null}
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>
                {member.fullName}
              </Text>
              <Text style={{ color: colors.textSecondary }}>
                {member.role === 'member'
                  ? '@' + member.username
                  : member.role === 'owner'
                    ? 'Owner'
                    : 'Admin'}
              </Text>
            </View>
            {isAdmin &&
              member.role !== 'owner' &&
              button('Manage', () =>
                Alert.alert(member.fullName, undefined, [
                  {
                    text: member.role === 'admin' ? 'Remove admin role' : 'Make admin',
                    onPress: () =>
                      void change(
                        '/admins/' + member.userId,
                        member.role === 'admin' ? 'DELETE' : 'POST'
                      ),
                  },
                  {
                    text: 'Remove member',
                    style: 'destructive',
                    onPress: () =>
                      Alert.alert(
                        'Remove member',
                        'Remove ' + member.fullName + ' from this group?',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Remove',
                            style: 'destructive',
                            onPress: () => void change('/members/' + member.userId, 'DELETE'),
                          },
                        ]
                      ),
                  },
                  { text: 'Cancel', style: 'cancel' },
                ])
              )}
          </View>
        ))}
      {button(
        'Exit group',
        () =>
          Alert.alert('Exit group', 'Leave this group?', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Exit',
              style: 'destructive',
              onPress: async () => {
                try {
                  await apiRequest(path + '/exit', { method: 'POST' });
                  navigation.pop(2);
                } catch (err) {
                  Alert.alert('Exit group', (err as Error).message);
                }
              },
            },
          ]),
        true
      )}
      {isAdmin &&
        button(
          'Delete group for everyone',
          () =>
            Alert.alert('Delete group', 'This removes the group for every member.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                  try {
                    await apiRequest(path, {
                      method: 'DELETE',
                      body: JSON.stringify({ confirmDelete: true }),
                    });
                    navigation.pop(2);
                  } catch (err) {
                    Alert.alert('Delete group', (err as Error).message);
                  }
                },
              },
            ]),
          true
        )}
      <Modal visible={adding} onRequestClose={() => setAdding(false)} animationType="slide">
        <ScrollView
          contentContainerStyle={{ padding: 18, gap: 8, backgroundColor: colors.background }}
        >
          {button('‹ Back', () => setAdding(false))}
          {contacts.length ? (
            contacts.map((contact) =>
              button(contact.savedName, async () => {
                await change('/invite', 'POST', { targetUserId: contact.registeredUserId });
                setAdding(false);
              })
            )
          ) : (
            <Text style={{ color: colors.textSecondary }}>
              All saved contacts are already in this group.
            </Text>
          )}
        </ScrollView>
      </Modal>
      <Modal visible={shared} onRequestClose={() => setShared(false)} animationType="slide">
        <View style={{ flex: 1, padding: 18, gap: 12, backgroundColor: colors.background }}>
          {button('‹ Back', () => setShared(false))}
          <SharedContent conversationId={conversation.id} />
        </View>
      </Modal>
    </ScrollView>
  );
}
