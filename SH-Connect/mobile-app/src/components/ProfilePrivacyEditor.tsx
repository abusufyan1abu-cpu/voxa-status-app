import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useAppTheme} from '@/context/ThemeContext';
import {apiRequest, voxaSecurityApi} from '@/services/apiClient';
import type {SyncedContact} from '@/types/models';

const scopes = [
  ['everyone', 'Everyone'], ['contacts', 'My contacts'],
  ['except', 'My contacts except…'], ['nobody', 'Nobody'],
] as const;
type Scope = typeof scopes[number][0];
type Rule = 'last_seen' | 'profile_photo';

export function ProfilePrivacyEditor({rule, onBack}: {rule: Rule; onBack: () => void}) {
  const {theme:{colors}} = useAppTheme();
  const scopeKey = rule === 'last_seen' ? 'lastSeenScope' : 'profilePhotoScope';
  const exceptionsKey = rule === 'last_seen' ? 'lastSeenExcludedIds' : 'profilePhotoExcludedIds';
  const [scope, setScope] = useState<Scope>();
  const [online, setOnline] = useState('same_as_last_seen');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [contacts, setContacts] = useState<SyncedContact[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    Promise.all([voxaSecurityApi.getPrivacySettings(), apiRequest<{contacts: SyncedContact[]}>('/api/v1/contacts')])
      .then(([privacy, list]) => {
        if (!active) return;
        setScope((privacy.settings[scopeKey] as Scope) ?? 'contacts');
        setOnline(String(privacy.settings.onlineScope ?? 'same_as_last_seen'));
        setExcluded(privacy.exceptions.filter(x => x.ruleType === rule && x.mode === 'exclude').map(x => String(x.targetUserId)));
        setContacts(list.contacts);
      }).catch(err => {if (active) setError(err.message);});
    return () => {active = false;};
  }, [rule, scopeKey, retry]);

  async function save() {
    if (!scope || busy) return;
    setBusy(true);
    setError('');
    try {
      await voxaSecurityApi.updatePrivacySettings({
        [scopeKey]:scope, ...(scope === 'except' ? {[exceptionsKey]:excluded} : {}),
        ...(rule === 'last_seen' ? {onlineScope:online} : {}),
      });
      onBack();
    } catch (err) {setError((err as Error).message);}
    finally {setBusy(false);}
  }

  const row = (key: string, label: string, selected: boolean, onPress: () => void, check = false) =>
    <Pressable key={key} accessibilityRole={check ? 'checkbox' : 'radio'} accessibilityState={{checked:selected}}
      disabled={busy} onPress={onPress} style={[styles.row, {borderBottomColor:colors.border}]}>
      <Text style={{color:colors.textPrimary, flex:1}}>{label}</Text>
      <Text style={{color:selected ? colors.emerald : colors.textSecondary}}>{selected ? '✓' : '○'}</Text>
    </Pressable>;

  return <ScrollView contentContainerStyle={[styles.body,{backgroundColor:colors.background}]}>
    <Pressable onPress={onBack} disabled={busy} style={{minHeight:36,justifyContent:'center'}}>
      <Text style={{color:colors.emerald}}>‹ Back to Privacy</Text>
    </Pressable>
    <Text style={[styles.title,{color:colors.textPrimary}]}>{rule === 'last_seen' ? 'Who can see my last seen' : 'Who can see my profile photo'}</Text>
    {error ? <Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text> : null}
    {!scope && (error ? <Pressable onPress={() => setRetry(n => n+1)}><Text style={{color:colors.emerald}}>Try again</Text></Pressable>
      : <ActivityIndicator color={colors.emerald}/>)}
    {scope && <View style={{gap:8}}>
      {scopes.map(([value,label]) => row(value,label,scope===value,() => setScope(value)))}
      {scope === 'except' && (contacts.length ? contacts.map(contact => {
        const id = contact.registeredUserId!;
        return row(contact.id,contact.savedName,excluded.includes(id),
          () => setExcluded(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids,id]),true);
      }) : <Text style={{color:colors.textSecondary}}>No saved VOXA contacts to exclude.</Text>)}
      {rule === 'last_seen' && <>
        <Text style={[styles.title,{color:colors.textPrimary}]}>Who can see when I’m online</Text>
        {row('online_all','Everyone',online==='everyone',() => setOnline('everyone'))}
        {row('online_same','Same as last seen',online==='same_as_last_seen',() => setOnline('same_as_last_seen'))}
      </>}
      <Pressable disabled={busy} onPress={save} style={[styles.done,{backgroundColor:colors.emerald}]}>
        <Text style={{color:'#fff',fontWeight:'700'}}>{busy ? 'Saving…' : 'Done'}</Text>
      </Pressable>
    </View>}
  </ScrollView>;
}
const styles = StyleSheet.create({
  body:{flexGrow:1,padding:16,gap:12},
  title:{fontSize:17,fontWeight:'700',marginTop:6},
  row:{minHeight:48,flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:StyleSheet.hairlineWidth},
  done:{minHeight:48,borderRadius:12,alignItems:'center',justifyContent:'center',marginTop:12},
});
