import React, { useEffect, useState } from 'react';
import { FlatList, Linking, Pressable, Text, View } from 'react-native';
import { localDb } from '@/storage/sqlite';
import { useAppTheme } from '@/context/ThemeContext';
import type { ChatMessage } from '@/types/models';
import { ChatMedia } from './ChatMedia';

export function SharedContent({ conversationId, embedded = false }: { conversationId: string; embedded?:boolean }) {
  const {
    theme: { colors },
  } = useAppTheme();
  const [tab, setTab] = useState<'Media' | 'Documents' | 'Links'>('Media');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  useEffect(() => {
    void localDb.getMessages(conversationId).then(setMessages);
  }, [conversationId]);
  const available = messages.filter(
    (message) => !message.deletedForEveryone && !message.isViewOnce
  );
  const filtered = available.filter((message) =>
    tab === 'Links'
      ? /https?:\/\/\S+/i.test(message.body)
      : tab === 'Documents'
        ? message.type === 'document'
        : ['image', 'video', 'voice', 'audio'].includes(message.type)
  );
  return (
    <View style={{ flex: 1, gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['Media', 'Documents', 'Links'] as const).map((label) => (
          <Pressable
            key={label}
            onPress={() => setTab(label)}
            style={{
              flex: 1,
              alignItems: 'center',
              padding: 10,
              borderRadius: 20,
              backgroundColor: tab === label ? colors.emerald : colors.surfaceSecondary,
            }}
          >
            <Text style={{ color: tab === label ? '#fff' : colors.textPrimary }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {embedded ? <View style={{gap:12,paddingBottom:20}}>
        {!filtered.length&&<Text style={{color:colors.textSecondary}}>No shared {tab.toLowerCase()} in this conversation.</Text>}
        {filtered.map(item=><View key={item.clientTempId} style={{backgroundColor:colors.surface,padding:12,borderRadius:14}}>
          {tab==='Links'?(item.body.match(/https?:\/\/[^\s<>"']+/gi)??[]).map(url=><Pressable key={url} onPress={()=>void Linking.openURL(url)}>
            <Text style={{color:colors.emerald,paddingVertical:5}}>{url}</Text>
          </Pressable>):<ChatMedia message={item}/>}
          <Text style={{color:colors.textMuted,fontSize:11,marginTop:5}}>{new Date(item.createdAt).toLocaleString()}</Text>
        </View>)}
      </View> : <FlatList
        data={filtered}
        keyExtractor={(item) => item.clientTempId}
        contentContainerStyle={{ gap: 12, paddingBottom: 20 }}
        ListEmptyComponent={<Text style={{ color: colors.textSecondary }}>No shared {tab.toLowerCase()} in this conversation.</Text>}
        renderItem={({ item }) => (
          <View style={{ backgroundColor: colors.surface, padding: 12, borderRadius: 14 }}>
            {tab === 'Links' ? (
              (item.body.match(/https?:\/\/[^\s<>"']+/gi) ?? []).map((url) => (
                <Pressable key={url} onPress={() => void Linking.openURL(url)}>
                  <Text style={{ color: colors.emerald, paddingVertical: 5 }}>{url}</Text>
                </Pressable>
              ))
            ) : (
              <ChatMedia message={item} />
            )}
            <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 5 }}>
              {new Date(item.createdAt).toLocaleString()}
            </Text>
          </View>
        )}
      />}
    </View>
  );
}
