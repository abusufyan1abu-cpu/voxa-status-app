import type { EncryptedMessageEnvelope } from '@/crypto/voxaE2eeProtocol';

export type VerificationStatus = 'pending' | 'verified' | 'expired';

export type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'voice'
  | 'document'
  | 'contact'
  | 'location';

export type MessageDeliveryStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface UserProfile {
  id: string;
  phoneE164: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  username: string;
  avatarUrl?: string | null;
  links?: Array<{title:string;url:string}>;
  bio: string;
  onlineStatus: 'online' | 'offline';
  lastSeenAt?: string | null;
  privacyLastSeen: 'everyone' | 'contacts' | 'nobody';
  privacyAvatar: 'everyone' | 'contacts' | 'nobody';
  privacyStatus: 'contacts' | 'selected' | 'except';
}

export interface SyncedContact {
  id: string;
  registeredUserId?: string | null;
  savedName: string;
  phoneE164: string;
  username?: string | null;
  avatarUrl?: string | null;
  bio?: string | null;
  isRegistered: boolean;
  isBlocked: boolean;
}

export interface Conversation {
  restrictedChat?:boolean;
  hasStatus?: boolean;
  id: string;
  type: 'direct' | 'group';
  title: string;
  subtitle?: string | null;
  avatarUrl?: string | null;
  peerUserId?: string | null;
  groupId?: string | null;
  lastMessagePreview?: string | null;
  lastMessageAt?: string | null;
  unreadCount: number;
  isPinned: boolean;
  isArchived: boolean;
  isMuted: boolean;
  onlyAdminsCanSend?: boolean;
  memberCount?: number;
  disappearingTtlSeconds?: number | null;
  e2eeVerified?: boolean;
}

export interface MessageAttachment {
  stickerId?: string;
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  remoteUrl?: string | null;
  localUri?: string | null;
  fileKeyB64?: string;
  ivB64?: string;
  ciphertextSha256Hex?: string;
}

export interface ChatMessage {
  isStarred?:boolean;
  id: string;
  clientTempId: string;
  conversationId: string;
  senderId: string;
  senderName?: string;
  type: MessageType;
  body: string;
  ciphertextEnvelope?: EncryptedMessageEnvelope | null;
  attachment?: MessageAttachment | null;
  replyToMessageId?: string | null;
  forwardedFromId?: string | null;
  expiresAt?: string | null;
  status: MessageDeliveryStatus;
  isEdited: boolean;
  isViewOnce?: boolean;
  viewOnceOpenedAt?: string | null;
  deletedForEveryone: boolean;
  createdAt: string;
}

export interface ConnectedDeviceSession {
  deviceId: string;
  platform: string;
  deviceName?: string | null;
  appVersion?: string | null;
  lastActiveAt: string;
  isCurrent: boolean;
}

export interface GroupMember {
  memberTag?:string;
  userId: string;
  fullName: string;
  username: string;
  avatarUrl?: string | null;
  role: 'owner' | 'admin' | 'member';
  joinedAt: string;
}

export interface BroadcastList {
  id: string;
  name: string;
  recipientCount: number;
  eligibleCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BroadcastRecipient {
  id: string;
  phoneE164: string;
  displayName: string;
  registeredUserId?: string | null;
  consentStatus: 'opted_in' | 'unsubscribed' | 'blocked' | 'unregistered';
}

export interface BroadcastCampaignReport {
  campaignId: string;
  broadcastListId: string;
  broadcastName: string;
  messagePreview: string;
  sentAt: string;
  totalEligible: number;
  pendingCount: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  deliveryPercentage: number;
}

export interface StatusItem {
  viewed?: boolean;
  id: string;
  userId: string;
  authorName: string;
  authorAvatar?: string | null;
  mediaType: 'text' | 'image' | 'video';
  textContent?: string | null;
  mediaUrl?: string | null;
  backgroundColor?: string | null;
  viewCount: number;
  createdAt: string;
  expiresAt: string;
}

export interface CallRecord {
  phoneE164?: string | null;
  id: string;
  peerUserId: string;
  peerName: string;
  peerAvatar?: string | null;
  callType: 'audio' | 'video';
  direction: 'incoming' | 'outgoing';
  outcome: 'answered' | 'missed' | 'rejected' | 'failed';
  durationSeconds: number;
  startedAt: string;
}
