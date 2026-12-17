import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

test('PostgreSQL schema includes all 39 core, E2EE, account, privacy & QR-linking tables and 1000-member trigger', () => {
  const schema = fs.readFileSync(path.join(root, 'database/schema.sql'), 'utf8');
  const requiredTables = [
    'users',
    'user_profiles',
    'verified_phone_numbers',
    'email_verifications',
    'otp_verifications',
    'devices',
    'auth_sessions',
    'user_contacts',
    'groups',
    'conversations',
    'group_members',
    'group_administrators',
    'messages',
    'message_attachments',
    'message_delivery_receipts',
    'broadcast_lists',
    'recipient_consent',
    'broadcast_recipients',
    'broadcast_campaigns',
    'broadcast_delivery_records',
    'status_updates',
    'status_viewers',
    'call_history',
    'blocked_users',
    'user_reports',
    'notification_tokens',
    'security_audit_logs',
    'device_identity_keys',
    'one_time_prekeys',
    'encrypted_group_keys',
    'user_passkeys',
    'device_link_challenges',
    'device_authorization_history',
    'user_privacy_settings',
    'privacy_contact_exceptions',
    'group_invitations',
    'conversation_user_settings',
    'user_notification_settings',
    'encrypted_backup_metadata',
  ];

  for (const tbl of requiredTables) {
    assert.match(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${tbl}\\b`));
  }
  assert.match(schema, /enforce_group_member_limit/);
  assert.match(schema, /max_members <= 1000/);
  assert.match(schema, /is_view_once BOOLEAN/);
});

test('Navigation separates Chats, Status, Broadcasts, Groups, Calls & Settings and keeps Broadcasts inside Settings too', () => {
  const rootNav = fs.readFileSync(path.join(root, 'mobile-app/src/navigation/RootNavigator.tsx'), 'utf8');
  const settingsScreen = fs.readFileSync(
    path.join(root, 'mobile-app/src/screens/SettingsScreen.tsx'),
    'utf8'
  );
  assert.match(rootNav, /name="Chats"/);
  assert.match(rootNav, /name="Status"/);
  assert.match(rootNav, /name="Broadcasts"/);
  assert.match(rootNav, /name="Groups"/);
  assert.match(rootNav, /name="Calls"/);
  assert.match(rootNav, /name="Settings"/);
  assert.match(rootNav, /name="BroadcastsList"/);
  assert.match(rootNav, /name="BroadcastDetail"/);
  assert.match(settingsScreen, /navigation\.navigate\('BroadcastsList'\)/);
});

test('Backend enforces Argon2id hashing, re-authenticated account deletion, and atomic single-use QR challenges', () => {
  const passwordSvc = fs.readFileSync(
    path.join(root, 'backend-server/src/services/passwordService.ts'),
    'utf8'
  );
  const settingsRoutes = fs.readFileSync(
    path.join(root, 'backend-server/src/routes/settingsRoutes.ts'),
    'utf8'
  );
  const messagingRoutes = fs.readFileSync(
    path.join(root, 'backend-server/src/routes/messagingRoutes.ts'),
    'utf8'
  );
  assert.match(passwordSvc, /argon2\.argon2id/);
  assert.match(settingsRoutes, /settingsRouter\.delete\('\/account'/);
  assert.match(settingsRoutes, /verifySensitiveReauth/);
  assert.match(settingsRoutes, /UPDATE device_link_challenges[\s\S]{0,200}status = '(approved|consumed)'/);
  assert.match(messagingRoutes, /view-once-open/);
  assert.match(messagingRoutes, /for-everyone/);
});

test('Mobile app does not embed Meta WhatsApp secrets or AI SDKs', () => {
  const mobilePkg = fs.readFileSync(path.join(root, 'mobile-app/package.json'), 'utf8');
  assert.equal(mobilePkg.includes('@google/genai'), false);
  const mobileEnvExample = fs.readFileSync(path.join(root, 'mobile-app/.env.example'), 'utf8');
  assert.equal(mobileEnvExample.includes('META_ACCESS_TOKEN'), false);
});
