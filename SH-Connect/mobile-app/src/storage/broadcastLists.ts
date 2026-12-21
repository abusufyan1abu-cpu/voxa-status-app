import AsyncStorage from '@react-native-async-storage/async-storage';
import type { BroadcastList } from '@/types/models';

const key = (ownerId: string) => 'voxa_broadcast_lists:' + ownerId;

export async function readBroadcastLists(ownerId?: string): Promise<BroadcastList[]> {
  if (!ownerId) return [];
  try {
    const value: unknown = JSON.parse((await AsyncStorage.getItem(key(ownerId))) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is BroadcastList =>
      item && typeof item.id === 'string' && typeof item.name === 'string' &&
      typeof item.recipientCount === 'number' && typeof item.eligibleCount === 'number' &&
      typeof item.createdAt === 'string' && typeof item.updatedAt === 'string') : [];
  } catch { return []; }
}

export async function writeBroadcastLists(ownerId: string | undefined, lists: BroadcastList[]): Promise<void> {
  if (ownerId) await AsyncStorage.setItem(key(ownerId), JSON.stringify(lists));
}
