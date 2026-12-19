import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { apiRequest } from '@/services/apiClient';

export type StatusAudience = {
  scope: 'contacts' | 'except' | 'only_with';
  ids: string[];
  contacts: { id: string; name: string }[];
};

const options = [
  ['contacts', 'My contacts'],
  ['except', 'My contacts except…'],
  ['only_with', 'Only share with…'],
] as const;

export function statusAudienceLabel(audience: StatusAudience) {
  if (audience.scope === 'except') return `My contacts except ${audience.ids.length}`;
  if (audience.scope === 'only_with') return `Only ${audience.ids.length} selected`;
  return 'My contacts';
}

export const loadStatusAudience = () => apiRequest<StatusAudience>('/api/v1/status/audience');

export function StatusAudiencePicker({ onBack, onSaved }: { onBack: () => void; onSaved: (audience: StatusAudience) => void }) {
  const { theme } = useAppTheme();
  const [audience, setAudience] = useState<StatusAudience | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [remembered, setRemembered] = useState<Partial<Record<StatusAudience['scope'], string[]>>>({});

  useEffect(() => {
    let current = true;
    setError('');
    loadStatusAudience().then(result => { if (current) setAudience(result); })
      .catch((err: Error) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [retry]);

  async function save() {
    if (!audience || busy || (audience.scope === 'only_with' && !audience.ids.length)) return;
    setBusy(true);
    setError('');
    try {
      onSaved(await apiRequest<StatusAudience>('/api/v1/status/audience', {
        method: 'PUT', body: JSON.stringify({ scope: audience.scope, ids: audience.ids }),
      }));
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  const fg = theme.colors.textPrimary;
  const accent = theme.colors.emerald;
  return <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
    <View style={styles.header}>
      <Pressable onPress={onBack} disabled={busy} accessibilityLabel="Back"><Text style={{ color: accent }}>‹ Back</Text></Pressable>
      <Text style={[styles.heading, {color: fg}]}>Status privacy</Text>
    </View>
    <ScrollView contentContainerStyle={styles.body}>
      {error ? <Text accessibilityRole="alert" style={{ color: theme.colors.danger }}>{error}</Text> : null}
      {!audience && (error ? <Pressable onPress={() => setRetry(n => n + 1)}><Text style={{ color: accent }}>Try again</Text></Pressable> : <ActivityIndicator color={accent} />)}
      {audience && <>
        <Text style={{color: fg}}>Who can see my status updates</Text>
        {options.map(([scope, label]) => <Pressable key={scope} style={styles.row} disabled={busy}
          accessibilityRole="radio" accessibilityState={{checked:audience.scope===scope}}
          onPress={() => {
            if (audience.scope === scope) return;
            setRemembered(previous => ({...previous,[audience.scope]:audience.ids}));
            setAudience({...audience,scope,ids:remembered[scope] ?? []});
          }}>
          <Text style={{color: fg}}>{label}</Text><Text style={{color:accent}}>{audience.scope===scope?'✓':''}</Text>
        </Pressable>)}
        {audience.scope !== 'contacts' && (audience.contacts.length ? [...audience.contacts].sort((a,b)=>a.name.localeCompare(b.name)).map(contact => {
          const checked = audience.ids.includes(contact.id);
          return <Pressable key={contact.id} style={styles.row} disabled={busy} accessibilityRole="checkbox" accessibilityState={{checked}}
            onPress={() => setAudience(current => current && ({ ...current, ids: current.ids.includes(contact.id)
              ? current.ids.filter(id => id !== contact.id) : [...current.ids, contact.id] }))}>
            <Text style={{color:fg}}>{contact.name}</Text><Text style={{color:accent}}>{checked?'✓':'○'}</Text>
          </Pressable>;
        }) : <Text style={{color:fg}}>No registered contacts available.</Text>)}
        {audience.scope === 'only_with' && !audience.ids.length &&
          <Text style={{color:theme.colors.textSecondary}}>Select at least one saved VOXA contact.</Text>}
        <Pressable style={[styles.done, { backgroundColor:accent, opacity:audience.scope==='only_with' && !audience.ids.length ? 0.5 : 1 }]} onPress={save}
          disabled={busy || (audience.scope==='only_with' && !audience.ids.length)}>
          <Text style={styles.doneText}>{busy?'Saving…':'Done'}</Text>
        </Pressable>
      </>}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  container:{ flex:1 },
  header:{ minHeight:54, paddingHorizontal:16, flexDirection:'row', alignItems:'center', gap:16 },
  heading:{ fontSize:19, fontWeight:'700' },
  body:{ padding:16, gap:8 },
  row:{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', minHeight:46 },
  done:{ marginTop:12, borderRadius:10, padding:13, alignItems:'center' },
  doneText:{ color:'#fff', fontWeight:'700' },
});
