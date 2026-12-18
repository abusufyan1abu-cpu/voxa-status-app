import * as Contacts from 'expo-contacts';
import * as Crypto from 'expo-crypto';
import { CountryCode } from 'libphonenumber-js';
import { apiRequest, normalizePhoneE164 } from './apiClient';
import { localDb } from '@/storage/sqlite';
import { SyncedContact } from '@/types/models';

export interface ContactSyncResult {
  permissionGranted: boolean;
  registered: SyncedContact[];
  unregistered: SyncedContact[];
}

export async function syncDeviceContacts(defaultCountry: CountryCode): Promise<ContactSyncResult> {
  const { status } = await Contacts.requestPermissionsAsync();
  if (status !== 'granted') {
    return {
      permissionGranted: false,
      registered: [],
      unregistered: [],
    };
  }

  const { data } = await Contacts.getContactsAsync({
    fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers],
  });

  const phoneEntries: Array<{
    savedName: string;
    phoneE164: string;
    phoneHash: string;
  }> = [];
  const seen = new Set<string>();

  for (const contact of data) {
    const savedName = contact.name || 'Unnamed Contact';
    for (const phoneObj of contact.phoneNumbers || []) {
      const normalized = normalizePhoneE164(phoneObj.number || '', defaultCountry);
      if (!normalized || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      const phoneHash = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        normalized
      );
      phoneEntries.push({ savedName, phoneE164: normalized, phoneHash });
    }
  }

  // Keep address book names and raw numbers on the device.
  type Match = {
    phoneHash: string;
    registeredUserId: string;
    username: string;
    avatarUrl?: string | null;
    bio?: string | null;
    isBlocked: boolean;
  };
  const matchByHash = new Map<string, Match>();
  for (let offset = 0; offset < phoneEntries.length; offset += 5000) {
    const response = await apiRequest<{ matches: Match[] }>('/api/v1/contacts/sync', {
      method: 'POST',
      body: JSON.stringify({ hashes: phoneEntries.slice(offset, offset + 5000).map(p => p.phoneHash) }),
    });
    for (const match of response.matches) matchByHash.set(match.phoneHash, match);
  }
  const allSynced: SyncedContact[] = phoneEntries.map((entry) => {
    const match = matchByHash.get(entry.phoneHash);
    return {
      id: entry.phoneHash,
      registeredUserId: match?.registeredUserId ?? null,
      savedName: entry.savedName,
      phoneE164: entry.phoneE164,
      username: match?.username ?? null,
      avatarUrl: match?.avatarUrl ?? null,
      bio: match?.bio ?? null,
      isRegistered: Boolean(match),
      isBlocked: Boolean(match?.isBlocked),
    };
  });

  await localDb.replaceContacts(allSynced);

  return {
    permissionGranted: true,
    registered: allSynced.filter((c) => c.isRegistered),
    unregistered: allSynced.filter((c) => !c.isRegistered),
  };
}
