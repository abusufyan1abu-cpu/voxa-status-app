-- VOXA Complete PostgreSQL Database Schema (End-to-End Encrypted Zero-Plaintext Messaging)
-- Requires PostgreSQL 15+ and pgcrypto extension

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 VARCHAR(20) UNIQUE NOT NULL,
  phone_sha256 CHAR(64) UNIQUE NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  username VARCHAR(50) UNIQUE NOT NULL,
  account_status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. User Profiles
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name VARCHAR(120) NOT NULL,
  bio VARCHAR(500) NOT NULL DEFAULT '',
  avatar_url TEXT,
  links JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(links) = 'array' AND jsonb_array_length(links) <= 5),
  online_status VARCHAR(16) NOT NULL DEFAULT 'offline',
  last_seen_at TIMESTAMPTZ,
  privacy_last_seen VARCHAR(16) NOT NULL DEFAULT 'contacts' CHECK (privacy_last_seen IN ('everyone', 'contacts', 'nobody')),
  privacy_avatar VARCHAR(16) NOT NULL DEFAULT 'everyone' CHECK (privacy_avatar IN ('everyone', 'contacts', 'nobody')),
  privacy_status VARCHAR(16) NOT NULL DEFAULT 'contacts' CHECK (privacy_status IN ('contacts', 'selected', 'except')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Verified Phone Numbers
CREATE TABLE IF NOT EXISTS verified_phone_numbers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_e164 VARCHAR(20) UNIQUE NOT NULL,
  verified_via VARCHAR(32) NOT NULL DEFAULT 'meta_whatsapp_cloud_api',
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Email Verifications
CREATE TABLE IF NOT EXISTS email_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_session_id UUID NOT NULL,
  email VARCHAR(255) NOT NULL,
  otp_hmac CHAR(64) NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_email_verifications_session ON email_verifications(verification_session_id);

-- 5. OTP Verifications (WhatsApp Cloud API)
CREATE TABLE IF NOT EXISTS otp_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_session_id UUID UNIQUE NOT NULL,
  phone_e164 VARCHAR(20) NOT NULL,
  otp_hmac CHAR(64) NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0,
  max_attempts SMALLINT NOT NULL DEFAULT 5,
  is_used BOOLEAN NOT NULL DEFAULT FALSE,
  invalidated_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  meta_message_id VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_otp_phone_active ON otp_verifications(phone_e164, is_used, expires_at);

-- 6. Devices
CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform VARCHAR(20) NOT NULL DEFAULT 'android',
  device_name VARCHAR(120),
  app_version VARCHAR(32),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Authentication Sessions
CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  refresh_token_sha256 CHAR(64) UNIQUE NOT NULL,
  revoked_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id, revoked_at);

-- 8. User Contacts
CREATE TABLE IF NOT EXISTS user_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  saved_name VARCHAR(120) NOT NULL,
  phone_sha256 CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_user_id, phone_sha256)
);

-- 9. Groups (Enforced 1,000-member maximum)
CREATE TABLE IF NOT EXISTS groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  avatar_url TEXT,
  owner_user_id UUID NOT NULL REFERENCES users(id),
  max_members INTEGER NOT NULL DEFAULT 1000 CHECK (max_members <= 1000),
  only_admins_can_send BOOLEAN NOT NULL DEFAULT FALSE,
  sender_key_epoch INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Conversations
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type VARCHAR(16) NOT NULL CHECK (type IN ('direct', 'group')),
  direct_pair_key VARCHAR(80) UNIQUE,
  group_id UUID UNIQUE REFERENCES groups(id) ON DELETE CASCADE,
  disappearing_ttl_seconds INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Group Members
CREATE TABLE IF NOT EXISTS group_members (
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id)
);

-- 12. Group Administrators
CREATE TABLE IF NOT EXISTS group_administrators (
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL DEFAULT 'admin' CHECK (role IN ('owner', 'admin')),
  assigned_by UUID REFERENCES users(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id)
);

-- Enforce 1,000-member limit at PostgreSQL trigger level as well as service layer
CREATE OR REPLACE FUNCTION enforce_group_member_limit() RETURNS TRIGGER AS $$
DECLARE
  member_total INTEGER;
  allowed_max INTEGER;
BEGIN
  SELECT COUNT(*) INTO member_total FROM group_members WHERE group_id = NEW.group_id;
  SELECT max_members INTO allowed_max FROM groups WHERE id = NEW.group_id;
  IF member_total >= COALESCE(allowed_max, 1000) THEN
    RAISE EXCEPTION 'Group member limit of % reached', COALESCE(allowed_max, 1000);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_group_member_limit ON group_members;
CREATE TRIGGER trg_group_member_limit
BEFORE INSERT ON group_members
FOR EACH ROW EXECUTE FUNCTION enforce_group_member_limit();

-- 13. Messages (Stores strictly client-side encrypted ciphertext envelopes — never plaintext)
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_temp_id VARCHAR(100) NOT NULL,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_type VARCHAR(24) NOT NULL CHECK (
    message_type IN ('text', 'image', 'video', 'audio', 'voice', 'document', 'contact', 'location')
  ),
  ciphertext_envelope JSONB NOT NULL,
  reply_to_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  forwarded_from_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ,
  is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_for_everyone BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sender_id, client_temp_id)
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_created ON messages(conversation_id, created_at DESC);

-- 14. Message Attachments (Encrypted binary blob storage keys + ciphertext integrity hash; keys stay in E2EE envelope)
CREATE TABLE IF NOT EXISTS message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT NOT NULL,
  storage_key TEXT NOT NULL,
  ciphertext_sha256 CHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Message Delivery Receipts
CREATE TABLE IF NOT EXISTS message_delivery_receipts (
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL CHECK (status IN ('pending', 'sent', 'delivered', 'read', 'failed')),
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, recipient_user_id)
);
CREATE INDEX IF NOT EXISTS idx_receipts_recipient_pending ON message_delivery_receipts(recipient_user_id, status);

-- 16. Broadcast Lists (Unlimited lists, no commercial recipient cap)
CREATE TABLE IF NOT EXISTS broadcast_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Recipient Consent
CREATE TABLE IF NOT EXISTS recipient_consent (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_status VARCHAR(20) NOT NULL DEFAULT 'opted_in' CHECK (consent_status IN ('opted_in', 'unsubscribed', 'blocked')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sender_user_id, recipient_user_id)
);

-- 18. Broadcast Recipients
CREATE TABLE IF NOT EXISTS broadcast_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_list_id UUID NOT NULL REFERENCES broadcast_lists(id) ON DELETE CASCADE,
  recipient_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  phone_e164 VARCHAR(20) NOT NULL,
  display_name VARCHAR(120) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (broadcast_list_id, phone_e164)
);

-- 19. Broadcast Campaigns (Encrypted envelope payload only)
CREATE TABLE IF NOT EXISTS broadcast_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_list_id UUID NOT NULL REFERENCES broadcast_lists(id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_type VARCHAR(24) NOT NULL,
  encrypted_payload JSONB NOT NULL,
  total_eligible INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. Broadcast Delivery Records
CREATE TABLE IF NOT EXISTS broadcast_delivery_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES broadcast_campaigns(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'delivered', 'read', 'failed')),
  failure_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (campaign_id, recipient_user_id)
);
CREATE INDEX IF NOT EXISTS idx_broadcast_delivery_campaign ON broadcast_delivery_records(campaign_id, status);

-- 21. Status Updates (24-hour TTL)
CREATE TABLE IF NOT EXISTS status_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_type VARCHAR(16) NOT NULL CHECK (media_type IN ('text', 'image', 'video')),
  text_content TEXT,
  media_url TEXT,
  background_color VARCHAR(20),
  privacy_mode VARCHAR(16) NOT NULL DEFAULT 'contacts',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);
CREATE INDEX IF NOT EXISTS idx_status_expires_at ON status_updates(expires_at);

ALTER TABLE status_updates ADD COLUMN IF NOT EXISTS audience_user_ids UUID[];
ALTER TABLE status_updates ADD COLUMN IF NOT EXISTS status_media_bytes BYTEA;
ALTER TABLE status_updates ADD COLUMN IF NOT EXISTS status_media_mime VARCHAR(32);

-- 22. Status Viewers
CREATE TABLE IF NOT EXISTS status_viewers (
  status_id UUID NOT NULL REFERENCES status_updates(id) ON DELETE CASCADE,
  viewer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (status_id, viewer_user_id)
);

-- 23. Call History
CREATE TABLE IF NOT EXISTS call_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  callee_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  call_type VARCHAR(16) NOT NULL CHECK (call_type IN ('audio', 'video')),
  outcome VARCHAR(16) NOT NULL CHECK (outcome IN ('answered', 'missed', 'rejected', 'failed')),
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

-- 24. Blocked Users
CREATE TABLE IF NOT EXISTS blocked_users (
  blocker_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_user_id, blocked_user_id)
);

-- 25. User Reports
CREATE TABLE IF NOT EXISTS user_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'action_taken', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 26. Notification Tokens (FCM Android Push Only)
CREATE TABLE IF NOT EXISTS notification_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  fcm_token TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (device_id)
);

-- 27. Security Audit Logs
CREATE TABLE IF NOT EXISTS security_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  event_type VARCHAR(64) NOT NULL,
  ip_address VARCHAR(64),
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON security_audit_logs(created_at DESC);

-- 28. Public Device Identity & Signed Prekey Bundles (Zero private keys stored on server)
CREATE TABLE IF NOT EXISTS device_identity_keys (
  device_id UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  identity_dh_pub_b64 TEXT NOT NULL,
  identity_sign_pub_b64 TEXT NOT NULL,
  signed_prekey_id INTEGER NOT NULL,
  signed_prekey_pub_b64 TEXT NOT NULL,
  signed_prekey_sig_b64 TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_device_identity_user ON device_identity_keys(user_id, updated_at DESC);

-- 29. Public One-Time Prekeys (Single-use X3DH prekeys atomically consumed on session establishment)
CREATE TABLE IF NOT EXISTS one_time_prekeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key_id INTEGER NOT NULL,
  pub_b64 TEXT NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (device_id, key_id)
);
CREATE INDEX IF NOT EXISTS idx_otk_available ON one_time_prekeys(user_id, consumed_at) WHERE consumed_at IS NULL;

-- 30. Encrypted Group Sender Keys (Distributed via 1-to-1 E2EE envelopes on membership changes)
CREATE TABLE IF NOT EXISTS encrypted_group_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  epoch INTEGER NOT NULL,
  encrypted_sender_key JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, sender_user_id, recipient_user_id, epoch)
);

-- Upgrade existing tables for Argon2id passwords, Two-Step PIN, Device Types, View-Once & Delete for Everyone
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_step_pin_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_step_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_step_attempts SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_step_locked_until TIMESTAMPTZ;

ALTER TABLE devices ADD COLUMN IF NOT EXISTS device_type VARCHAR(24) NOT NULL DEFAULT 'android_primary';
ALTER TABLE devices ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_view_once BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS view_once_opened_at TIMESTAMPTZ;

-- 31. Passkeys (Android Credential Manager / WebAuthn Public Keys)
CREATE TABLE IF NOT EXISTS user_passkeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT UNIQUE NOT NULL,
  public_key_spki_b64 TEXT NOT NULL,
  device_label VARCHAR(120) NOT NULL DEFAULT 'Android Passkey',
  sign_count BIGINT NOT NULL DEFAULT 0,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 32. Short-Lived Single-Use QR Device Linking Challenges (Never stores permanent private keys)
CREATE TABLE IF NOT EXISTS device_link_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_token_sha256 CHAR(64) UNIQUE NOT NULL,
  target_device_name VARCHAR(120) NOT NULL,
  target_device_type VARCHAR(24) NOT NULL CHECK (target_device_type IN ('android_linked', 'voxa_desktop', 'voxa_web')),
  target_ephemeral_pub_b64 TEXT NOT NULL,
  approved_by_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  linked_device_id UUID REFERENCES devices(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'consumed', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_device_link_expiry ON device_link_challenges(expires_at, status);

-- 33. Device Authorization History
CREATE TABLE IF NOT EXISTS device_authorization_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
  device_name VARCHAR(120) NOT NULL,
  device_type VARCHAR(24) NOT NULL,
  event_type VARCHAR(32) NOT NULL CHECK (event_type IN ('registered', 'qr_linked', 'unlinked', 'all_unlinked', 'passkey_added')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 34. Comprehensive User Privacy & Chat Preferences
CREATE TABLE IF NOT EXISTS user_privacy_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_seen_scope VARCHAR(20) NOT NULL DEFAULT 'contacts' CHECK (last_seen_scope IN ('everyone', 'contacts', 'except', 'nobody')),
  online_scope VARCHAR(24) NOT NULL DEFAULT 'same_as_last_seen' CHECK (online_scope IN ('everyone', 'same_as_last_seen')),
  profile_photo_scope VARCHAR(20) NOT NULL DEFAULT 'everyone' CHECK (profile_photo_scope IN ('everyone', 'contacts', 'except', 'nobody')),
  about_scope VARCHAR(20) NOT NULL DEFAULT 'everyone' CHECK (about_scope IN ('everyone', 'contacts', 'except', 'nobody')),
  status_scope VARCHAR(20) NOT NULL DEFAULT 'contacts' CHECK (status_scope IN ('contacts', 'except', 'only_with')),
  groups_scope VARCHAR(20) NOT NULL DEFAULT 'everyone' CHECK (groups_scope IN ('everyone', 'contacts', 'except', 'nobody')),
  calls_silence_unknown BOOLEAN NOT NULL DEFAULT FALSE,
  calls_contacts_only BOOLEAN NOT NULL DEFAULT FALSE,
  calls_protect_ip BOOLEAN NOT NULL DEFAULT FALSE,
  read_receipts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  default_message_timer_seconds INTEGER NOT NULL DEFAULT 0 CHECK (default_message_timer_seconds IN (0, 86400, 604800, 2592000, 7776000)),
  app_lock_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  app_lock_timeout_seconds INTEGER NOT NULL DEFAULT 0 CHECK (app_lock_timeout_seconds IN (0, 60, 300, 1800)),
  app_lock_hide_previews BOOLEAN NOT NULL DEFAULT TRUE,
  security_key_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  block_unknown_messages BOOLEAN NOT NULL DEFAULT FALSE,
  keep_chats_archived BOOLEAN NOT NULL DEFAULT TRUE,
  chat_theme VARCHAR(20) NOT NULL DEFAULT 'system',
  default_wallpaper VARCHAR(40) NOT NULL DEFAULT 'default',
  font_size VARCHAR(16) NOT NULL DEFAULT 'medium' CHECK (font_size IN ('small', 'medium', 'large')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 35. Privacy Contact Exceptions (My Contacts Except... / Only Share With...)
CREATE TABLE IF NOT EXISTS privacy_contact_exceptions (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rule_type VARCHAR(24) NOT NULL CHECK (rule_type IN ('last_seen', 'profile_photo', 'about', 'status', 'groups')),
  target_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode VARCHAR(12) NOT NULL CHECK (mode IN ('exclude', 'include')),
  PRIMARY KEY (user_id, rule_type, target_user_id)
);

-- 36. Private Group Invitations (Required when group add privacy blocks direct addition)
CREATE TABLE IF NOT EXISTS group_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  invited_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  UNIQUE (group_id, invited_user_id)
);

-- 37. Per-Conversation User Settings (Chat Lock, Mute, Archive, Custom Wallpaper, Custom Tone)
CREATE TABLE IF NOT EXISTS conversation_user_settings (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  muted_until TIMESTAMPTZ,
  custom_sound VARCHAR(64),
  vibration_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  preview_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  custom_wallpaper VARCHAR(40),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, conversation_id)
);

-- 38. Granular Notification Preferences per Category
CREATE TABLE IF NOT EXISTS user_notification_settings (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(20) NOT NULL CHECK (category IN ('personal', 'group', 'broadcast', 'calls', 'status')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sound_name VARCHAR(64) NOT NULL DEFAULT 'voxa_chime',
  vibration BOOLEAN NOT NULL DEFAULT TRUE,
  show_preview BOOLEAN NOT NULL DEFAULT TRUE,
  priority VARCHAR(16) NOT NULL DEFAULT 'high',
  missed_call_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, category)
);

-- 39. Encrypted Chat Backup Metadata (Client holds backup encryption password/key; server never receives key)
CREATE TABLE IF NOT EXISTS encrypted_backup_metadata (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_location VARCHAR(120) NOT NULL DEFAULT 'Device Local Storage',
  backup_size_bytes BIGINT NOT NULL DEFAULT 0,
  include_videos BOOLEAN NOT NULL DEFAULT FALSE,
  schedule VARCHAR(16) NOT NULL DEFAULT 'off' CHECK (schedule IN ('off', 'daily', 'weekly', 'monthly')),
  encrypted_manifest_sha256 CHAR(64) NOT NULL DEFAULT '',
  last_backup_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

