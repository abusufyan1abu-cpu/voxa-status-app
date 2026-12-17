export type VisibilityScope = 'everyone' | 'contacts' | 'except' | 'nobody';
export type StatusScope = 'contacts' | 'except' | 'only_with';
export type DisappearingTtl = 'off' | '24h' | '7d' | '30d' | '90d';

export interface PreviewContact {
  id: string;
  name: string;
  username: string;
  phone: string;
  avatar?: string;
  isRegistered?: boolean;
  blocked?: boolean;
  consentStatus?: 'opted_in' | 'unsubscribed';
}

export interface PreviewMessage {
  id: string;
  senderId: 'me' | string;
  senderName?: string;
  type: 'text' | 'image' | 'video' | 'document' | 'voice' | 'location';
  body: string;
  attachmentName?: string;
  attachmentMeta?: string;
  mediaPreviewUrl?: string;
  isViewOnce?: boolean;
  viewOnceOpened?: boolean;
  deletedForEveryone?: boolean;
  timestamp: string;
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
  replyTo?: { id: string; body: string } | null;
  expiresAtLabel?: string | null;
}

export interface PreviewChat {
  id: string;
  type: 'direct' | 'group';
  title: string;
  subtitle: string;
  username?: string;
  description?: string;
  avatar?: string;
  online?: boolean;
  pinned: boolean;
  archived?: boolean;
  locked?: boolean;
  mutedUntil?: string | null;
  customWallpaper?: string;
  customNotificationSound?: string;
  vibrationEnabled?: boolean;
  previewEnabled?: boolean;
  unreadCount: number;
  lastMessage: string;
  lastTimestamp: string;
  memberCount?: number;
  members?: Array<{ id: string; name: string; role: 'owner' | 'admin' | 'member' }>;
  adminsOnly?: boolean;
  disappearingTtl?: DisappearingTtl;
  e2eeVerified: boolean;
  peerIdentityPubHex?: string;
  safetyCode?: string;
  messages: PreviewMessage[];
}

export interface PreviewCall {
  id: string;
  contactName: string;
  avatar?: string;
  callType: 'audio' | 'video';
  direction: 'incoming' | 'outgoing';
  outcome: 'answered' | 'missed';
  timestamp: string;
  duration: string;
}

export interface PreviewStatus {
  id: string;
  authorName: string;
  avatar?: string;
  mediaType: 'photo' | 'video' | 'text';
  mediaUrl?: string;
  textContent: string;
  bgGradient?: string;
  audienceLabel?: string;
  timestamp: string;
  viewed: boolean;
  viewCount: number;
}

export interface PreviewBroadcastMessage {
  id: string;
  type: 'text' | 'photo' | 'video' | 'voice' | 'pdf' | 'document';
  body: string;
  attachmentName?: string;
  timestamp: string;
  deliveredCount: number;
}

export interface PreviewBroadcastList {
  id: string;
  name: string;
  recipients: PreviewContact[];
  createdAt: string;
  lastMessagePreview: string;
  lastSentAt: string;
  messages: PreviewBroadcastMessage[];
}

export interface PreviewDeviceSession {
  deviceId: string;
  deviceName: string;
  deviceType: 'android_primary' | 'android_linked' | 'voxa_desktop' | 'voxa_web';
  platform: string;
  lastActiveAt: string;
  isPrimary: boolean;
  isCurrent: boolean;
}

export interface PreviewPasskey {
  id: string;
  credentialId: string;
  deviceLabel: string;
  createdAt: string;
}

export interface PreviewPrivacySettings {
  lastSeenScope: VisibilityScope;
  lastSeenExceptions: string[];
  onlineScope: 'everyone' | 'same_as_last_seen';
  profilePhotoScope: VisibilityScope;
  profilePhotoExceptions: string[];
  aboutScope: VisibilityScope;
  aboutExceptions: string[];
  statusScope: StatusScope;
  statusExceptions: string[];
  groupsScope: VisibilityScope;
  groupsExceptions: string[];
  callsSilenceUnknown: boolean;
  callsContactsOnly: boolean;
  callsProtectIp: boolean;
  readReceiptsEnabled: boolean;
  defaultMessageTimer: DisappearingTtl;
  appLockEnabled: boolean;
  appLockTimeout: 'immediate' | '1m' | '5m' | '30m';
  appLockHidePreviews: boolean;
  securityKeyAlerts: boolean;
  blockUnknownMessages: boolean;
  privateNotificationPreviews: boolean;
}

export interface CategoryNotificationPrefs {
  enabled: boolean;
  sound: string;
  vibration: boolean;
  preview: boolean;
  priority?: 'high' | 'default' | 'low';
  missedCallAlerts?: boolean;
}

export interface PreviewNotificationSettings {
  conversationTones?: boolean;
  personal: CategoryNotificationPrefs;
  group: CategoryNotificationPrefs;
  broadcast: CategoryNotificationPrefs;
  calls: CategoryNotificationPrefs;
  status: CategoryNotificationPrefs;
}

export interface PreviewChatPreferences {
  chatTheme: 'system' | 'emerald' | 'midnight' | 'ocean';
  defaultWallpaper: 'default' | 'subtle_grid' | 'emerald_tint' | 'slate_dark';
  enterIsSend?: boolean;
  mediaVisibility?: boolean;
  keepChatsArchived: boolean;
  fontSize: 'small' | 'medium' | 'large';
  backupSchedule: 'off' | 'daily' | 'weekly' | 'monthly';
  backupIncludeVideos: boolean;
  backupLocation: string;
  lastBackupDate: string | null;
  lastBackupSizeBytes: number;
}

export const VOXA_ASSETS = {
  logo: '/src/assets/images/voxa_logo_1797498195446.jpg',
  callPreviewBackdrop: '/src/assets/images/status_business_photo_1797498197930.jpg',
};

export const INITIAL_USER_PROFILE = {
  fullName: 'VOXA User',
  username: 'voxa_user',
  phone: 'Not verified',
  email: 'Not linked',
  bio: 'Available on VOXA',
  avatarUrl: '' as string,
  hasPassword: false,
  twoStepEnabled: false,
};

// Zero sample data: ready for real contacts, chats, calls, statuses, and broadcasts
export const INITIAL_CONTACTS: PreviewContact[] = [];
export const INITIAL_CHATS: PreviewChat[] = [];
export const INITIAL_CALLS: PreviewCall[] = [];
export const INITIAL_STATUSES: PreviewStatus[] = [];
export const INITIAL_BROADCASTS: PreviewBroadcastList[] = [];
export const INITIAL_DEVICE_SESSIONS: PreviewDeviceSession[] = [
  {
    deviceId: 'this-primary-android',
    deviceName: 'Primary Android Device',
    deviceType: 'android_primary',
    platform: 'Android 15',
    lastActiveAt: 'Active now',
    isPrimary: true,
    isCurrent: true,
  },
];

export const INITIAL_PRIVACY_SETTINGS: PreviewPrivacySettings = {
  lastSeenScope: 'contacts',
  lastSeenExceptions: [],
  onlineScope: 'same_as_last_seen',
  profilePhotoScope: 'everyone',
  profilePhotoExceptions: [],
  aboutScope: 'everyone',
  aboutExceptions: [],
  statusScope: 'contacts',
  statusExceptions: [],
  groupsScope: 'everyone',
  groupsExceptions: [],
  callsSilenceUnknown: false,
  callsContactsOnly: false,
  callsProtectIp: false,
  readReceiptsEnabled: true,
  defaultMessageTimer: 'off',
  appLockEnabled: false,
  appLockTimeout: 'immediate',
  appLockHidePreviews: true,
  securityKeyAlerts: true,
  blockUnknownMessages: false,
  privateNotificationPreviews: true,
};

export const INITIAL_NOTIFICATION_SETTINGS: PreviewNotificationSettings = {
  conversationTones: true,
  personal: { enabled: true, sound: 'VOXA Chime', vibration: true, preview: true, priority: 'high' },
  group: { enabled: true, sound: 'VOXA Soft Pulse', vibration: true, preview: true, priority: 'high' },
  broadcast: { enabled: true, sound: 'Crystal Note', vibration: false, preview: true, priority: 'default' },
  calls: { enabled: true, sound: 'VOXA Horizon Ring', vibration: true, preview: true, missedCallAlerts: true },
  status: { enabled: true, sound: 'Silent Badge', vibration: false, preview: false },
};

export const INITIAL_CHAT_PREFERENCES: PreviewChatPreferences = {
  chatTheme: 'system',
  defaultWallpaper: 'default',
  enterIsSend: false,
  mediaVisibility: true,
  keepChatsArchived: true,
  fontSize: 'medium',
  backupSchedule: 'off',
  backupIncludeVideos: false,
  backupLocation: 'Encrypted Local Archive (.voxabak)',
  lastBackupDate: null,
  lastBackupSizeBytes: 0,
};

export async function deriveSafetyCode(localKeyHex: string, peerKeyHex: string): Promise<string> {
  const ordered = [localKeyHex, peerKeyHex].sort().join(':');
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ordered));
    const bytes = new Uint8Array(hash);
    const blocks: string[] = [];
    for (let i = 0; i < 12; i++) {
      const n = ((bytes[i * 2] << 8) | bytes[(i * 2 + 1) % bytes.length]) % 100000;
      blocks.push(n.toString().padStart(5, '0'));
    }
    return blocks.join(' ');
  }
  return '';
}

export function generateRandomHex(byteLen = 32): string {
  const bytes = new Uint8Array(byteLen);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function encryptBackupPayload(plaintextJson: string, passphrase: string): Promise<string> {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const aesKey = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, enc.encode(plaintextJson));
  const toB64 = (arr: Uint8Array) => btoa(String.fromCharCode(...arr));
  return JSON.stringify({
    voxaBackupVersion: 1,
    kdf: 'PBKDF2-SHA256-120000',
    cipher: 'AES-256-GCM',
    saltB64: toB64(salt),
    ivB64: toB64(iv),
    ciphertextB64: toB64(new Uint8Array(cipherBuf)),
    createdAt: new Date().toISOString(),
  });
}

export async function decryptBackupPayload(encryptedJson: string, passphrase: string): Promise<string> {
  const parsed = JSON.parse(encryptedJson) as {
    saltB64: string;
    ivB64: string;
    ciphertextB64: string;
  };
  const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const aesKey = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: fromB64(parsed.saltB64), iterations: 120000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(parsed.ivB64) },
    aesKey,
    fromB64(parsed.ciphertextB64)
  );
  return new TextDecoder().decode(plainBuf);
}
