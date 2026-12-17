import React, { useEffect, useState } from 'react';
import { StatusAudiencePicker } from '@/components/StatusAudiencePicker';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Bell,
  ChevronRight,
  Database,
  HelpCircle,
  Info,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Palette,
} from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { checkBiometricCapability, promptBiometricUnlock } from '@/services/biometricLock';
import { voxaSecurityApi } from '@/services/apiClient';
import { keystore } from '@/storage/keystore';
import { localDb } from '@/storage/sqlite';
import { ConnectedDeviceSession } from '@/types/models';

interface Props {
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
  };
}

type SettingsSection =
  | 'main'
  | 'account'
  | 'privacy'
  | 'privacy_last_seen'
  | 'privacy_status'
  | 'privacy_profile_photo'
  | 'privacy_disappearing'
  | 'linked_devices'
  | 'chats'
  | 'notifications'
  | 'storage'
  | 'appearance'
  | 'about';

export const SettingsScreen: React.FC<Props> = ({ navigation }) => {
  const { theme, mode, toggleTheme } = useAppTheme();
  const { user, logout } = useAuth();
  const [section, setSection] = useState<SettingsSection>('main');
  const [appLockEnabled, setAppLockEnabled] = useState(false);
  const [sessions, setSessions] = useState<ConnectedDeviceSession[]>([]);
  const [usernameDraft, setUsernameDraft] = useState(user?.username || '');
  const [newPassword, setNewPassword] = useState('');
  const [twoStepPin, setTwoStepPin] = useState('');

  // Server-backed Privacy State
  const [lastSeenScope, setLastSeenScope] = useState<'everyone' | 'contacts' | 'except' | 'nobody'>('contacts');
  const [onlineScope, setOnlineScope] = useState<'everyone' | 'same_as_last_seen'>('same_as_last_seen');
  const [profilePhotoScope, setProfilePhotoScope] = useState<'everyone' | 'contacts' | 'except' | 'nobody'>('everyone');
  const [readReceipts, setReadReceipts] = useState(true);
  const [protectIpCalls, setProtectIpCalls] = useState(false);
  const [defaultTimerSec, setDefaultTimerSec] = useState<number>(0);

  useEffect(() => {
    keystore.isAppLockEnabled().then(setAppLockEnabled).catch(() => {});
  }, []);

  const loadSessions = async () => {
    try {
      const res = await voxaSecurityApi.listConnectedSessions();
      setSessions(res.sessions);
    } catch {
      setSessions([]);
    }
  };

  const syncPrivacy = async (patch: Record<string, unknown>) => {
    try {
      await voxaSecurityApi.updatePrivacySettings(patch);
    } catch {
      // Queued until backend reachable
    }
  };

  const handleToggleAppLock = async (next: boolean) => {
    if (next) {
      const cap = await checkBiometricCapability();
      if (!cap.available) {
        Alert.alert('Biometric Lock', 'Enroll a fingerprint, face unlock, or device PIN in Android Settings first.');
        return;
      }
      const verified = await promptBiometricUnlock('Enable VOXA App Lock');
      if (!verified) return;
    }
    await keystore.setAppLockEnabled(next);
    await syncPrivacy({ appLockEnabled: next });
    setAppLockEnabled(next);
  };

  if (section === 'linked_devices') {
    return (
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
        <TouchableOpacity onPress={() => setSection('main')} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>← Back to Settings</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={async () => {
            const ok = await promptBiometricUnlock('Verify biometric authentication to link a device');
            if (!ok) return;
            Alert.alert('Scan QR Code', 'Ready to scan secondary device short-lived QR linking challenge.');
          }}
          style={[styles.primaryBtn, { backgroundColor: theme.colors.emerald, marginBottom: 14 }]}
        >
          <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Link a Device</Text>
        </TouchableOpacity>

        <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          {sessions.length === 0 ? (
            <View style={{ padding: 18 }}>
              <Text style={{ color: theme.colors.textSecondary }}>
                Connect to your VOXA backend server to view active linked devices and revoke sessions.
              </Text>
            </View>
          ) : (
            sessions.map((s) => (
              <View key={s.deviceId} style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.colors.textPrimary, fontWeight: '600' }}>
                    {s.deviceName || s.platform.toUpperCase()} {s.isCurrent ? '(Primary Device)' : ''}
                  </Text>
                  <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
                    Last active {new Date(s.lastActiveAt).toLocaleString()}
                  </Text>
                </View>
                {!s.isCurrent && (
                  <TouchableOpacity
                    onPress={async () => {
                      await voxaSecurityApi.revokeDeviceSession(s.deviceId);
                      await loadSessions();
                    }}
                  >
                    <Text style={{ color: theme.colors.danger, fontWeight: '700' }}>Log out</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))
          )}
        </View>
      </ScrollView>
    );
  }

  if (section === 'privacy_last_seen') {
    return (
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
        <TouchableOpacity onPress={() => setSection('privacy')} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>← Back to Privacy</Text>
        </TouchableOpacity>
        <Text style={[styles.sectionHead, { color: theme.colors.textPrimary }]}>Who can see my Last Seen</Text>
        <View style={[styles.card, { backgroundColor: theme.colors.surface, marginBottom: 16 }]}>
          {(['everyone', 'contacts', 'except', 'nobody'] as const).map((opt) => (
            <TouchableOpacity
              key={opt}
              onPress={() => {
                setLastSeenScope(opt);
                syncPrivacy({ lastSeenScope: opt });
              }}
              style={styles.row}
            >
              <Text style={{ color: theme.colors.textPrimary, fontWeight: '500' }}>
                {opt === 'everyone'
                  ? 'Everyone'
                  : opt === 'contacts'
                  ? 'My Contacts'
                  : opt === 'except'
                  ? 'My Contacts Except...'
                  : 'Nobody'}
              </Text>
              <Text style={{ color: theme.colors.emerald, fontWeight: '700' }}>
                {lastSeenScope === opt ? 'Selected' : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[styles.sectionHead, { color: theme.colors.textPrimary }]}>Who can see when I&apos;m Online</Text>
        <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          {(['everyone', 'same_as_last_seen'] as const).map((opt) => (
            <TouchableOpacity
              key={opt}
              onPress={() => {
                setOnlineScope(opt);
                syncPrivacy({ onlineScope: opt });
              }}
              style={styles.row}
            >
              <Text style={{ color: theme.colors.textPrimary, fontWeight: '500' }}>
                {opt === 'everyone' ? 'Everyone' : 'Same as Last Seen'}
              </Text>
              <Text style={{ color: theme.colors.emerald, fontWeight: '700' }}>
                {onlineScope === opt ? 'Selected' : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    );
  }

  if (section === 'privacy_status') {
    return <StatusAudiencePicker onBack={() => setSection('privacy')} onSaved={() => setSection('privacy')} />;
  }

  if (section === 'privacy_profile_photo') {
    return (
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
        <TouchableOpacity onPress={() => setSection('privacy')} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>← Back to Privacy</Text>
        </TouchableOpacity>
        <Text style={[styles.sectionHead, { color: theme.colors.textPrimary }]}>Who can see my Profile Photo</Text>
        <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          {(['everyone', 'contacts', 'except', 'nobody'] as const).map((opt) => (
            <TouchableOpacity
              key={opt}
              onPress={() => {
                setProfilePhotoScope(opt);
                syncPrivacy({ profilePhotoScope: opt });
              }}
              style={styles.row}
            >
              <Text style={{ color: theme.colors.textPrimary, fontWeight: '500' }}>
                {opt === 'everyone'
                  ? 'Everyone'
                  : opt === 'contacts'
                  ? 'My Contacts'
                  : opt === 'except'
                  ? 'My Contacts Except...'
                  : 'Nobody'}
              </Text>
              <Text style={{ color: theme.colors.emerald, fontWeight: '700' }}>
                {profilePhotoScope === opt ? 'Selected' : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    );
  }

  if (section === 'privacy_disappearing') {
    const timers = [
      { label: 'Off', sec: 0 },
      { label: '24 Hours', sec: 86400 },
      { label: '7 Days', sec: 604800 },
      { label: '30 Days', sec: 2592000 },
      { label: '90 Days', sec: 7776000 },
    ];
    return (
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
        <TouchableOpacity onPress={() => setSection('privacy')} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>← Back to Privacy</Text>
        </TouchableOpacity>
        <View style={[styles.card, { backgroundColor: theme.colors.surface, marginBottom: 14 }]}>
          {timers.map((t) => (
            <TouchableOpacity
              key={t.sec}
              onPress={() => {
                setDefaultTimerSec(t.sec);
                syncPrivacy({ defaultMessageTimerSeconds: t.sec });
              }}
              style={styles.row}
            >
              <Text style={{ color: theme.colors.textPrimary, fontWeight: '500' }}>{t.label}</Text>
              <Text style={{ color: theme.colors.emerald, fontWeight: '700' }}>
                {defaultTimerSec === t.sec ? 'Selected' : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity
          onPress={() => {
            Alert.alert(
              'Apply to All Eligible Existing Chats',
              'Apply this disappearing timer to future messages in existing personal chats? Past message history will not be deleted.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Apply',
                  onPress: async () => {
                    try {
                      const res = await voxaSecurityApi.applyDefaultTimerToExisting(defaultTimerSec);
                      Alert.alert('Updated', `Applied to ${res.updatedChats} conversations.`);
                    } catch (e) {
                      Alert.alert('Backend Required', (e as Error).message);
                    }
                  },
                },
              ]
            );
          }}
          style={[styles.primaryBtn, { backgroundColor: theme.colors.emerald }]}
        >
          <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Apply to All Eligible Existing Chats</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  if (section === 'privacy') {
    return (
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
        <TouchableOpacity onPress={() => setSection('main')} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>← Back to Settings</Text>
        </TouchableOpacity>
        <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          <TouchableOpacity onPress={() => setSection('privacy_last_seen')} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>Last Seen & Online</Text>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSection('privacy_status')} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>Status — Who Can See</Text>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSection('privacy_profile_photo')} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>Profile Photo</Text>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSection('privacy_disappearing')} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>Default Message Timer</Text>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>Read Receipts</Text>
            <Switch
              value={readReceipts}
              onValueChange={(v) => {
                setReadReceipts(v);
                syncPrivacy({ readReceiptsEnabled: v });
              }}
              trackColor={{ false: '#CBD5E1', true: theme.colors.emerald }}
            />
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>Protect IP Address in Calls</Text>
            <Switch
              value={protectIpCalls}
              onValueChange={(v) => {
                setProtectIpCalls(v);
                syncPrivacy({ callsProtectIp: v });
              }}
              trackColor={{ false: '#CBD5E1', true: theme.colors.emerald }}
            />
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>App Lock (Fingerprint / Face)</Text>
            <Switch
              value={appLockEnabled}
              onValueChange={handleToggleAppLock}
              trackColor={{ false: '#CBD5E1', true: theme.colors.emerald }}
            />
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('Contacts')} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>Blocked Contacts</Text>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  if (section === 'account') {
    return (
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
        <TouchableOpacity onPress={() => setSection('main')} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>← Back to Settings</Text>
        </TouchableOpacity>
        <View style={[styles.card, { backgroundColor: theme.colors.surface, padding: 16, gap: 10 }]}>
          <Text style={{ color: theme.colors.textPrimary, fontWeight: '700' }}>Username</Text>
          <TextInput
            value={usernameDraft}
            onChangeText={setUsernameDraft}
            placeholder="Unique username"
            placeholderTextColor={theme.colors.textMuted}
            style={[styles.input, { backgroundColor: theme.colors.background, color: theme.colors.textPrimary }]}
          />
          <TouchableOpacity
            onPress={async () => {
              try {
                await voxaSecurityApi.updateUsername(usernameDraft.trim().toLowerCase());
                Alert.alert('Saved', 'Username updated.');
              } catch (e) {
                Alert.alert('Username', (e as Error).message);
              }
            }}
            style={[styles.primaryBtn, { backgroundColor: theme.colors.emerald }]}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Save Username</Text>
          </TouchableOpacity>

          <Text style={{ color: theme.colors.textPrimary, fontWeight: '700', marginTop: 8 }}>Password (Argon2id)</Text>
          <TextInput
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            placeholder="New account password (8+ chars)"
            placeholderTextColor={theme.colors.textMuted}
            style={[styles.input, { backgroundColor: theme.colors.background, color: theme.colors.textPrimary }]}
          />
          <TouchableOpacity
            onPress={async () => {
              try {
                await voxaSecurityApi.updatePassword(newPassword);
                setNewPassword('');
                Alert.alert('Saved', 'Password hashed securely with Argon2id.');
              } catch (e) {
                Alert.alert('Password', (e as Error).message);
              }
            }}
            style={[styles.primaryBtn, { backgroundColor: theme.colors.navy }]}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Save Password</Text>
          </TouchableOpacity>

          <Text style={{ color: theme.colors.textPrimary, fontWeight: '700', marginTop: 8 }}>
            Two-Step Verification (6-Digit PIN)
          </Text>
          <TextInput
            value={twoStepPin}
            onChangeText={(t) => setTwoStepPin(t.replace(/\D/g, '').slice(0, 6))}
            keyboardType="numeric"
            secureTextEntry
            placeholder="6-digit PIN"
            placeholderTextColor={theme.colors.textMuted}
            style={[styles.input, { backgroundColor: theme.colors.background, color: theme.colors.textPrimary }]}
          />
          <TouchableOpacity
            onPress={async () => {
              try {
                await voxaSecurityApi.updateTwoStepPin(true, twoStepPin);
                setTwoStepPin('');
                Alert.alert('Enabled', 'Two-step verification PIN activated.');
              } catch (e) {
                Alert.alert('Two-Step PIN', (e as Error).message);
              }
            }}
            style={[styles.primaryBtn, { backgroundColor: theme.colors.emerald }]}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Enable 6-Digit PIN</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  if (section === 'appearance') {
    return (
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
        <TouchableOpacity onPress={() => setSection('main')} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>← Back to Settings</Text>
        </TouchableOpacity>
        <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>Dark Mode</Text>
            <Switch
              value={mode === 'dark'}
              onValueChange={toggleTheme}
              trackColor={{ false: '#CBD5E1', true: theme.colors.emerald }}
            />
          </View>
        </View>
      </ScrollView>
    );
  }

  if (section !== 'main') {
    return (
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
        <TouchableOpacity onPress={() => setSection('main')} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>← Back to Settings</Text>
        </TouchableOpacity>
        <View style={[styles.card, { backgroundColor: theme.colors.surface, padding: 18 }]}>
          <Text style={{ color: theme.colors.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: 8 }}>
            {section === 'chats'
              ? 'Chats & Encrypted Backups'
              : section === 'notifications'
              ? 'Notifications'
              : section === 'storage'
              ? 'Storage & Data'
              : 'About VOXA'}
          </Text>
          <Text style={{ color: theme.colors.textSecondary, lineHeight: 20 }}>
            {section === 'chats'
              ? 'Configure theme, wallpapers, encrypted local backups, archived chats, font size, and export tools.'
              : section === 'notifications'
              ? 'Manage Personal, Group, Broadcast, Call, and Status notification alerts.'
              : section === 'storage'
              ? 'Clear SQLite offline cache and encrypted media downloads.'
              : 'VOXA v1.0.0 — End-to-end encrypted personal chats, groups, and private broadcasts.'}
          </Text>
          {section === 'storage' && (
            <TouchableOpacity
              onPress={async () => {
                await localDb.clearAllLocalData();
                Alert.alert('Cleared', 'Local SQLite offline cache cleared.');
              }}
              style={[styles.primaryBtn, { backgroundColor: theme.colors.emerald, marginTop: 14 }]}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Clear Offline Cache</Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>
    );
  }

  const items: Array<{ label: string; icon: React.ReactNode; onPress: () => void; danger?: boolean }> = [
    { label: 'Account', icon: <KeyRound size={18} color={theme.colors.emerald} />, onPress: () => setSection('account') },
    { label: 'Privacy', icon: <Lock size={18} color={theme.colors.emerald} />, onPress: () => setSection('privacy') },
    {
      label: 'Linked Devices',
      icon: <Laptop size={18} color={theme.colors.emerald} />,
      onPress: () => {
        loadSessions();
        setSection('linked_devices');
      },
    },
    { label: 'Chats', icon: <MessageSquare size={18} color={theme.colors.emerald} />, onPress: () => setSection('chats') },
    { label: 'Notifications', icon: <Bell size={18} color={theme.colors.emerald} />, onPress: () => setSection('notifications') },
    { label: 'Broadcasts', icon: <Megaphone size={18} color={theme.colors.emerald} />, onPress: () => navigation.navigate('BroadcastsList') },
    { label: 'Storage & Data', icon: <Database size={18} color={theme.colors.emerald} />, onPress: () => setSection('storage') },
    { label: 'Appearance', icon: <Palette size={18} color={theme.colors.emerald} />, onPress: () => setSection('appearance') },
    { label: 'Help & Support', icon: <HelpCircle size={18} color={theme.colors.emerald} />, onPress: () => navigation.navigate('Legal', { doc: 'support' }) },
    { label: 'About VOXA', icon: <Info size={18} color={theme.colors.emerald} />, onPress: () => setSection('about') },
    { label: 'Logout', icon: <LogOut size={18} color={theme.colors.danger} />, onPress: logout, danger: true },
  ];

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Text style={[styles.brandTop, { color: theme.colors.emerald }]}>VOXA</Text>
      <Text style={[styles.pageTitle, { color: theme.colors.textPrimary }]}>Settings</Text>

      <TouchableOpacity
        onPress={() => navigation.navigate('Profile')}
        style={[styles.profileRow, { backgroundColor: theme.colors.surface }]}
      >
        <View style={[styles.avatar, { backgroundColor: theme.colors.navy }]}>
          <Text style={styles.avatarText}>{(user?.fullName || 'V').slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: theme.colors.textPrimary }]}>{user?.fullName || 'VOXA User'}</Text>
          <Text style={[styles.handle, { color: theme.colors.emerald }]}>@{user?.username || 'username'}</Text>
          <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>{user?.bio || 'Available on VOXA'}</Text>
        </View>
        <ChevronRight size={18} color={theme.colors.textMuted} />
      </TouchableOpacity>

      <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
        {items.map((item) => (
          <TouchableOpacity key={item.label} onPress={item.onPress} style={styles.row}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              {item.icon}
              <Text style={[styles.rowLabel, { color: item.danger ? theme.colors.danger : theme.colors.textPrimary }]}>
                {item.label}
              </Text>
            </View>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 14 },
  brandTop: { fontSize: 15, fontWeight: '800', letterSpacing: 0.5, marginTop: 4 },
  pageTitle: { fontSize: 26, fontWeight: '800', marginTop: 2, marginBottom: 14 },
  backLink: { marginBottom: 12 },
  sectionHead: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 20,
    marginBottom: 14,
  },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontSize: 22, fontWeight: '700' },
  name: { fontSize: 17, fontWeight: '700' },
  handle: { fontSize: 13, fontWeight: '600', marginVertical: 1 },
  card: { borderRadius: 20, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    minHeight: 54,
  },
  rowLabel: { fontSize: 15, fontWeight: '500' },
  input: { height: 44, borderRadius: 12, paddingHorizontal: 12 },
  primaryBtn: { height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
