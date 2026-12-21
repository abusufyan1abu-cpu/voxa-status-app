import React, { useEffect, useState } from 'react';
import { Alert, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {BubbleInput as TextInput} from '@/components/BubbleInput';
import { useAppTheme } from '@/context/ThemeContext';
import { apiRequest } from '@/services/apiClient';
import type { Conversation, SyncedContact } from '@/types/models';
import { localDb } from '@/storage/sqlite';
import {chooseProfilePhoto} from '@/services/profilePhoto';

export function SelectGroupContactsScreen({navigation}: {
  navigation:{navigate:(screen:'CreateGroupDetails', params:{memberIds:string[]})=>void};
}) {
  const {theme:{colors}} = useAppTheme();
  const [contacts, setContacts] = useState<SyncedContact[]>([]);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('Loading contacts…');

  useEffect(() => {
    let active = true;
    apiRequest<{contacts:SyncedContact[]}>('/api/v1/contacts').then(result => {
      if (active) {
        setContacts(result.contacts);
        setNotice(result.contacts.length ? '' : 'No saved VOXA contacts. You can continue and add people later.');
      }
    }).catch(error => {if (active) setNotice(error.message);});
    return () => {active = false;};
  }, []);

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.container,{backgroundColor:colors.background}]}>
    <TextInput value={search} onChangeText={setSearch} placeholder="Search contacts"
      placeholderTextColor={colors.textMuted} style={[styles.input,{color:colors.textPrimary,borderColor:colors.border}]}/>
    {notice ? <Text style={{color:colors.textSecondary}}>{notice}</Text> : null}
    {contacts.filter(c => c.savedName.toLowerCase().includes(search.trim().toLowerCase())).map(contact => {
      const id = contact.registeredUserId!;
      const checked = memberIds.includes(id);
      return <TouchableOpacity key={contact.id} accessibilityRole="checkbox" accessibilityState={{checked}}
        onPress={() => setMemberIds(current => checked ? current.filter(value => value !== id)
          : current.length < 999 ? [...current,id] : current)}
        style={[styles.toggleRow,{borderColor:colors.border,marginBottom:0}]}>
        <Text style={{color:colors.textPrimary,flex:1}}>{contact.savedName}</Text>
        <Text style={{color:colors.emerald}}>{checked?'✓':'○'}</Text>
      </TouchableOpacity>;
    })}
    <TouchableOpacity onPress={() => navigation.navigate('CreateGroupDetails',{memberIds})}
      style={[styles.button,{backgroundColor:colors.emerald,marginTop:16}]}>
      <Text style={styles.buttonText}>{memberIds.length ? 'Next ('+memberIds.length+')' : 'Continue without contacts'}</Text>
    </TouchableOpacity>
  </ScrollView>;
}

interface Props {
  route: {params:{memberIds:string[]}};
  navigation: {
    pop: (count?: number) => void;
  };
}

export const CreateGroupScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useAppTheme();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [onlyAdminsCanSend, setOnlyAdminsCanSend] = useState(false);
  const [creating, setCreating] = useState(false);
  const [avatarUrl,setAvatarUrl]=useState<string>();

  const handleCreateGroup = async () => {
    if (creating) return;
    if (!name.trim()) {
      Alert.alert('Group Name Required', 'Enter a group name.');
      return;
    }
    setCreating(true);
    try {
      await apiRequest('/api/v1/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          onlyAdminsCanSend,
          memberIds: route.params.memberIds,
          avatarUrl,
        }),
      });
      // Refresh the real group conversation so it is available on returning to Chats.
      try {
        const { conversations } = await apiRequest<{conversations:Conversation[]}>('/api/v1/conversations');
        await localDb.upsertConversations(conversations);
      } catch { /* Creation succeeded; the next online refresh will load the conversation. */ }
      navigation.pop(2);
    } catch (err) {
      Alert.alert('Create Group', (err as Error).message);
    } finally { setCreating(false); }
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
      <Text style={[styles.title, { color: theme.colors.textPrimary }]}>New group</Text>
        <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
          {route.params.memberIds.length ? route.params.memberIds.length + ' selected' : 'Only you for now'}
        </Text>
        <TouchableOpacity disabled={creating} style={{alignItems:'center',paddingVertical:12}} onPress={async()=>{
          try{const photo=await chooseProfilePhoto();if(photo)setAvatarUrl(photo);}
          catch(error){Alert.alert('Group photo',(error as Error).message);}
        }}>
          {avatarUrl?<Image source={{uri:avatarUrl}} style={{width:85,height:85,borderRadius:43}}/>:
            <Text style={{color:theme.colors.emerald,fontWeight:'700'}}>Add group photo</Text>}
        </TouchableOpacity>

        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Group name"
          maxLength={120}
          placeholderTextColor={theme.colors.textMuted}
          style={[
            styles.input,
            {
              borderColor: theme.colors.border,
              color: theme.colors.textPrimary,
              backgroundColor: theme.colors.surfaceSecondary,
            },
          ]}
        />

        <TextInput
          value={description}
          onChangeText={setDescription}
          placeholder="Group description (optional)"
          maxLength={500}
          placeholderTextColor={theme.colors.textMuted}
          multiline
          style={[
            styles.textarea,
            {
              borderColor: theme.colors.border,
              color: theme.colors.textPrimary,
              backgroundColor: theme.colors.surfaceSecondary,
            },
          ]}
        />

        <TouchableOpacity
          onPress={() => setOnlyAdminsCanSend((v) => !v)}
          style={[styles.toggleRow, { borderColor: theme.colors.border }]}
        >
          <Text style={{ color: theme.colors.textPrimary, fontWeight: '600' }}>
            Only administrators can send messages
          </Text>
          <Text style={{ color: theme.colors.emerald, fontWeight: '700' }}>
            {onlyAdminsCanSend ? 'ON' : 'OFF'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleCreateGroup}
          disabled={creating}
          style={[styles.button, { backgroundColor: theme.colors.emerald }]}
        >
          <Text style={styles.buttonText}>{creating ? 'Creating…' : 'Create Group'}</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 16 },
  card: { padding: 18, borderRadius: 14, borderWidth: 1 },
  title: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  subtitle: { fontSize: 13, lineHeight: 19, marginBottom: 16 },
  input: { height: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, marginBottom: 12 },
  textarea: { minHeight: 84, borderWidth: 1, borderRadius: 10, padding: 14, marginBottom: 12, textAlignVertical: 'top' },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    marginBottom: 16,
  },
  button: { height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
