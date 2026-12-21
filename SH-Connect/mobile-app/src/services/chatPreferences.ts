import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { keystore } from '@/storage/keystore';

export type ChatPreferences = {
  locked: boolean;
  wallpaper?: string;
  pattern: 'plain' | 'mint' | 'dusk' | 'paper';
};
async function key(conversationId: string) {
  return 'chat-preferences:' + (await keystore.getUserId()) + ':' + conversationId;
}
export async function loadChatPreferences(conversationId: string): Promise<ChatPreferences> {
  return {
    locked: false,
    pattern: 'plain',
    ...JSON.parse((await AsyncStorage.getItem(await key(conversationId))) ?? '{}'),
  };
}
export async function saveChatPreferences(conversationId: string, patch: Partial<ChatPreferences>) {
  const preferences = { ...(await loadChatPreferences(conversationId)), ...patch };
  await AsyncStorage.setItem(await key(conversationId), JSON.stringify(preferences));
  return preferences;
}
export async function chooseChatWallpaper(conversationId: string): Promise<string | undefined> {
  if (!/^[0-9a-f-]{36}$/i.test(conversationId)) throw new Error('Invalid conversation.');
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.8,
  });
  if (result.canceled || !result.assets[0]) return;
  const uri =
    FileSystem.documentDirectory + 'wallpaper-' + conversationId + '-' + Date.now() + '.jpg';
  await FileSystem.copyAsync({ from: result.assets[0].uri, to: uri });
  await saveChatPreferences(conversationId, { wallpaper: uri });
  return uri;
}
