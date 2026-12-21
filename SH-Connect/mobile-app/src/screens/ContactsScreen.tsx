import React, { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {BubbleInput as TextInput} from '@/components/BubbleInput';
import { Plus, RefreshCw, Search, UserPlus } from 'lucide-react-native';
import * as Contacts from 'expo-contacts';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { useAuth } from '@/context/AuthContext';
import { useAppTheme } from '@/context/ThemeContext';
import { syncDeviceContacts } from '@/services/contactsService';
import { apiRequest } from '@/services/apiClient';
import { localDb } from '@/storage/sqlite';
import { Conversation, SyncedContact } from '@/types/models';

interface Props {
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
  };
}

export const ContactsScreen: React.FC<Props> = ({ navigation }) => {
  const { user } = useAuth();
  const { theme } = useAppTheme();
  const [registered, setRegistered] = useState<SyncedContact[]>([]);
  const [unregistered, setUnregistered] = useState<SyncedContact[]>([]);
  const [permissionGranted, setPermissionGranted] = useState(true);
  const [query, setQuery] = useState('');
  const [menuOpen,setMenuOpen] = useState(false);

  const handleSync = async () => {
    try {
      const res = await syncDeviceContacts(parsePhoneNumberFromString(user?.phoneE164 ?? '')?.country ?? 'AE');
      setPermissionGranted(res.permissionGranted);
      setRegistered(res.registered);
      setUnregistered(res.unregistered);
    } catch (err) {
      Alert.alert('Contact Sync', (err as Error).message);
    }
  };

  useEffect(() => {
    handleSync();
  }, [user?.phoneE164]);

  const handleStartChat = async (contact: SyncedContact) => {
    if (!contact.registeredUserId) return;
    try {
      const res = await apiRequest<{ conversation: Conversation }>('/api/v1/conversations/direct', {
        method: 'POST',
        body: JSON.stringify({ peerUserId: contact.registeredUserId }),
      });
      await localDb.upsertConversations([res.conversation]);
      navigation.navigate('PersonalChat', { conversation: res.conversation });
    } catch (err) {
      Alert.alert('Start Chat', (err as Error).message);
    }
  };

  const contactActions = async (contact: SyncedContact) => {
    try {
      const { contacts } = await apiRequest<{contacts: SyncedContact[]}>('/api/v1/contacts');
      const saved = contacts.some(c => c.registeredUserId === contact.registeredUserId);
      Alert.alert('@' + contact.username, [
        contact.phoneE164 + ' · Number not verified',
        contact.bio,
        saved ? 'This account is in your VOXA contacts.' : 'Confirm their identity before adding them to your status audience.',
      ].filter(Boolean).join('\n'), [
        {text: 'Cancel', style: 'cancel'},
        {text: saved ? 'Remove from contacts' : 'Add to VOXA contacts', onPress: async () => {
          try {
            await apiRequest('/api/v1/contacts/confirmed', {
              method: 'POST',
              body: JSON.stringify({userId: contact.registeredUserId, phoneHash: contact.id, saved: !saved}),
            });
            Alert.alert(saved ? 'Contact removed' : 'VOXA contact added', 'Your status privacy settings apply to future posts.');
          } catch (err) { Alert.alert('VOXA contacts', (err as Error).message); }
        }},
        {text: 'Chat', onPress: () => handleStartChat(contact)},
      ]);
    } catch (err) { Alert.alert('Contact details', (err as Error).message); }
  };

  const handleInvite = async (contact: SyncedContact) => {
    await Share.share({
      message: `Join me on VOXA for personal and business messaging.`,
    });
  };

  const matches = (c: SyncedContact) =>
      c.phoneE164.includes(query.trim()) ||
      c.savedName.toLowerCase().includes(query.toLowerCase()) ||
      (c.username || '').toLowerCase().includes(query.toLowerCase());
  const filteredRegistered = registered.filter(matches);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.toolbar, { backgroundColor: theme.colors.surface, borderBottomColor: theme.colors.border }]}>
        <TouchableOpacity accessibilityLabel="Contact actions" onPress={()=>setMenuOpen(open=>!open)}
          style={[styles.refreshBtn,{backgroundColor:theme.colors.emerald}]}>
          <Plus size={21} color="#fff"/>
        </TouchableOpacity>
        <View style={[styles.searchBox, { backgroundColor: theme.colors.surfaceSecondary }]}>
          <Search size={18} color={theme.colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search contacts..."
            placeholderTextColor={theme.colors.textMuted}
            style={{ flex: 1, color: theme.colors.textPrimary }}
          />
        </View>
        <TouchableOpacity onPress={handleSync} style={[styles.refreshBtn, { backgroundColor: theme.colors.emerald }]}>
          <RefreshCw size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
      {menuOpen && <View style={{paddingHorizontal:16,backgroundColor:theme.colors.surface}}>
        {['New Contact','New Group','New Broadcast'].map(label=><TouchableOpacity key={label} style={{minHeight:46,justifyContent:'center'}}
          onPress={async()=>{
            setMenuOpen(false);
            try {
              if (label==='New Contact') { await Contacts.presentFormAsync(null); await handleSync(); }
              else navigation.navigate(label==='New Group'?'CreateGroup':'BroadcastsList',label==='New Broadcast'?{create:true}:undefined);
            } catch(err) {Alert.alert(label,(err as Error).message);}
          }}><Text style={{color:theme.colors.textPrimary,fontWeight:'600'}}>{label}</Text></TouchableOpacity>)}
      </View>}

      {!permissionGranted && (
        <View style={[styles.notice, { backgroundColor: theme.colors.surface, borderColor: theme.colors.warning }]}>
          <Text style={{ color: theme.colors.textPrimary, fontWeight: '700' }}>
            Contacts Permission Denied
          </Text>
          <Text style={{ color: theme.colors.textSecondary, marginTop: 4 }}>
            VOXA remains fully usable. Grant Android Contacts permission anytime to discover
            registered colleagues automatically.
          </Text>
        </View>
      )}

      <FlatList
        data={[
          ...filteredRegistered.map((c) => ({ ...c, section: 'registered' as const })),
          ...unregistered.filter(matches).map((c) => ({ ...c, section: 'unregistered' as const })),
        ]}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={() => (item.isRegistered ? contactActions(item) : handleInvite(item))}
            style={[styles.row, { borderBottomColor: theme.colors.border }]}
          >
            <View style={{width:44,height:44,borderRadius:22,backgroundColor:theme.colors.surfaceSecondary,marginRight:12,alignItems:'center',justifyContent:'center'}}>
              {item.avatarUrl ? <Image source={{uri:item.avatarUrl}} style={{width:44,height:44,borderRadius:22}}/> :
                <Text style={{color:theme.colors.emerald,fontSize:19,fontWeight:'700'}}>{item.savedName.slice(0,1).toUpperCase()}</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: theme.colors.textPrimary, fontSize: 16, fontWeight: '600' }}>
                {item.savedName}
              </Text>
              <Text style={{ color: theme.colors.textMuted, fontSize: 13 }}>
                {item.isRegistered ? `@${item.username} · On VOXA\n${item.phoneE164} · Unverified` : item.phoneE164}
              </Text>
            </View>
            {item.isRegistered ? (
              <Text style={{ color: theme.colors.emerald, fontWeight: '700' }}>View</Text>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <UserPlus size={16} color={theme.colors.navy} />
                <Text style={{ color: theme.colors.navy, fontWeight: '600' }}>Invite</Text>
              </View>
            )}
          </TouchableOpacity>
        )}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: { flexDirection: 'row', padding: 12, gap: 8, borderBottomWidth: 1 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 44,
    borderRadius: 10,
    gap: 8,
  },
  refreshBtn: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  notice: { margin: 14, padding: 14, borderWidth: 1, borderRadius: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1 },
});
