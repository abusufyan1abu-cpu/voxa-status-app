import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ProfilePrivacyEditor } from '@/components/ProfilePrivacyEditor';
import { StatusAudiencePicker } from '@/components/StatusAudiencePicker';
import {
  Alert,
  BackHandler,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { BubbleInput as TextInput } from '@/components/BubbleInput';
import {
  Bell,
  ChevronLeft,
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
  Search,
  Users,
} from 'lucide-react-native';
import { useAppTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import {
  authenticateWithBiometrics,
  checkBiometricCapability,
  promptBiometricUnlock,
} from '@/services/biometricLock';
import { apiRequest,voxaSecurityApi } from '@/services/apiClient';
import {callAudio} from '@/services/callAudio';
import { keystore } from '@/storage/keystore';
import { localDb } from '@/storage/sqlite';
import { ConnectedDeviceSession } from '@/types/models';
import { clearDownloadedMedia } from '@/services/mediaService';

interface Props {
  navigation: {
    navigate: (screen: string, params?: Record<string, unknown>) => void;
    canGoBack: () => boolean;
    goBack: () => void;
    setOptions: (options: { headerShown: boolean }) => void;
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
  | 'about'
  | 'security'
  | 'other';

export const SettingsScreen: React.FC<Props> = ({ navigation }) => {
  const { theme, mode, toggleTheme } = useAppTheme();
  const { user, logout } = useAuth();
  const [section, updateSection] = useState<SettingsSection>('main');
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsQuery, setSettingsQuery] = useState('');
  const sectionHistory = useRef<SettingsSection[]>([]);
  const setSection = (next: SettingsSection) => {
    if (next === section) return;
    sectionHistory.current.push(section);
    updateSection(next);
  };
  const goBackSection = useCallback(() => {
    updateSection(sectionHistory.current.pop() ?? 'main');
  }, []);
  const goBack = useCallback(() => {
    if (section !== 'main') goBackSection();
    else if (searchOpen) { setSearchOpen(false); setSettingsQuery(''); }
    else if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Chats');
  }, [navigation, section, searchOpen, goBackSection]);
  const [appLockEnabled, setAppLockEnabled] = useState(false);
  const [sessions, setSessions] = useState<ConnectedDeviceSession[]>([]);
  const [usernameDraft, setUsernameDraft] = useState(user?.username || '');
  const [newPassword, setNewPassword] = useState('');
  const [twoStepPin, setTwoStepPin] = useState('');

  // Server-backed Privacy State
  const [readReceipts, setReadReceipts] = useState(true);
  const [protectIpCalls, setProtectIpCalls] = useState(false);
  const [defaultTimerSec, setDefaultTimerSec] = useState<number>(0);

  useEffect(() => {
    keystore
      .isAppLockEnabled()
      .then(setAppLockEnabled)
      .catch(() => {});
  }, []);

  const loadSessions = useCallback(async () => {
    try {
      const res = await voxaSecurityApi.listConnectedSessions();
      setSessions(res.sessions);
    } catch {
      setSessions([]);
    }
  }, []);

  useLayoutEffect(() => {
    // Settings and its sections render their own visible Back control.
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  useFocusEffect(
    useCallback(() => {
      if (section === 'linked_devices') void loadSessions();
      const listener = BackHandler.addEventListener('hardwareBackPress', () => {
        goBack();
        return true;
      });
      return () => listener.remove();
    }, [loadSessions, section, goBack])
  );

  useEffect(() => {
    if (section !== 'privacy' && section !== 'privacy_disappearing') return;
    let active = true;
    voxaSecurityApi
      .getPrivacySettings()
      .then(({ settings }) => {
        if (!active) return;
        setReadReceipts(settings.readReceiptsEnabled === true);
        setProtectIpCalls(settings.callsProtectIp === true);
        setDefaultTimerSec(Number(settings.defaultMessageTimerSeconds) || 0);
      })
      .catch((error) => {
        if (active) Alert.alert('Privacy', error.message);
      });
    return () => {
      active = false;
    };
  }, [section]);

  const syncPrivacy = async (patch: Record<string, unknown>) => {
    try {
      await voxaSecurityApi.updatePrivacySettings(patch);
    } catch {
      Alert.alert('Privacy', 'Could not save this setting. Try again.');
    }
  };

  const handleToggleAppLock = async (next: boolean) => {
    if (next) {
      const cap = await checkBiometricCapability();
      if (!cap.available) {
        Alert.alert(
          'Biometric Lock',
          'Enroll a fingerprint, face unlock, or device PIN in Android Settings first.'
        );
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
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <TouchableOpacity onPress={goBackSection} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>‹ Back</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={async () => {
            const result = await authenticateWithBiometrics('Confirm to link a device');
            if (result.success) navigation.navigate('DeviceLinkScanner');
            else if (result.error && result.error !== 'Authentication canceled')
              Alert.alert('Link a Device', result.error);
          }}
          style={[styles.primaryBtn, { backgroundColor: theme.colors.emerald, marginBottom: 14 }]}
        >
          <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Link a Device</Text>
        </TouchableOpacity>

        <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          {sessions.length === 0 ? (
            <View style={{ padding: 18 }}>
              <Text style={{ color: theme.colors.textSecondary }}>
                Connect to your VOXA backend server to view active linked devices and revoke
                sessions.
              </Text>
            </View>
          ) : (
            sessions.map((s) => (
              <View key={s.deviceId} style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.colors.textPrimary, fontWeight: '600' }}>
                    {s.deviceName || s.platform.toUpperCase()}{' '}
                    {s.isCurrent ? '(Primary Device)' : ''}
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

  if (section === 'privacy_last_seen' || section === 'privacy_profile_photo') {
    return (
      <ProfilePrivacyEditor
        key={section}
        rule={section === 'privacy_last_seen' ? 'last_seen' : 'profile_photo'}
        onBack={goBackSection}
      />
    );
  }

  if (section === 'privacy_status') {
    return <StatusAudiencePicker onBack={goBackSection} onSaved={goBackSection} />;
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
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <TouchableOpacity onPress={goBackSection} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>‹ Back</Text>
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
                      const res =
                        await voxaSecurityApi.applyDefaultTimerToExisting(defaultTimerSec);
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
          <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
            Apply to All Eligible Existing Chats
          </Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  if (section === 'privacy') {
    return (
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <TouchableOpacity onPress={goBackSection} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>‹ Back</Text>
        </TouchableOpacity>
        <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          <TouchableOpacity onPress={() => setSection('privacy_last_seen')} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>
              Last Seen & Online
            </Text>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSection('privacy_status')} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>
              Status — Who Can See
            </Text>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSection('privacy_profile_photo')} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>
              Profile Photo
            </Text>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSection('privacy_disappearing')} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>
              Default Message Timer
            </Text>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>
              Read Receipts
            </Text>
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
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>
              Protect IP Address in Calls
            </Text>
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
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>
              App Lock (Fingerprint / Face)
            </Text>
            <Switch
              value={appLockEnabled}
              onValueChange={handleToggleAppLock}
              trackColor={{ false: '#CBD5E1', true: theme.colors.emerald }}
            />
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('Contacts')} style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.colors.textPrimary }]}>
              Blocked Contacts
            </Text>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  if (section === 'account') {
    return (
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <TouchableOpacity onPress={goBackSection} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>‹ Back</Text>
        </TouchableOpacity>
        <View
          style={[styles.card, { backgroundColor: theme.colors.surface, padding: 16, gap: 10 }]}
        >
          <Text style={{ color: theme.colors.textPrimary, fontWeight: '700' }}>Username</Text>
          <TextInput
            value={usernameDraft}
            onChangeText={setUsernameDraft}
            placeholder="Unique username"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              { backgroundColor: theme.colors.background, color: theme.colors.textPrimary },
            ]}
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

          <Text style={{ color: theme.colors.textPrimary, fontWeight: '700', marginTop: 8 }}>
            Password (Argon2id)
          </Text>
          <TextInput
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            placeholder="New account password (8+ chars)"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              { backgroundColor: theme.colors.background, color: theme.colors.textPrimary },
            ]}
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
            style={[
              styles.input,
              { backgroundColor: theme.colors.background, color: theme.colors.textPrimary },
            ]}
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

  if (section === 'security') {
    return (
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <TouchableOpacity onPress={goBackSection} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald }}>‹ Back</Text>
        </TouchableOpacity>
        <View
          style={[styles.card, { backgroundColor: theme.colors.surface, padding: 16, gap: 12 }]}
        >
          <Text style={{ color: theme.colors.textPrimary, fontSize: 18, fontWeight: '700' }}>
            Security
          </Text>
          <View style={styles.row}>
            <Text style={{ color: theme.colors.textPrimary, flex: 1 }}>App lock</Text>
            <Switch value={appLockEnabled} onValueChange={handleToggleAppLock} />
          </View>
          <TouchableOpacity style={styles.row} onPress={() => setSection('account')}>
            <Text style={{ color: theme.colors.emerald }}>Password and two-step PIN</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.row}
            onPress={() => {
              void loadSessions();
              setSection('linked_devices');
            }}
          >
            <Text style={{ color: theme.colors.emerald }}>Linked devices</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  if (section === 'other') {
    const options = [
      ['Appearance', () => setSection('appearance')],
      ['About VOXA', () => setSection('about')],
      ['Help and support', () => navigation.navigate('Legal', { doc: 'support' })],
    ] as const;
    return (
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <TouchableOpacity onPress={goBackSection} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald }}>‹ Back</Text>
        </TouchableOpacity>
        <View style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          {options.map(([label, action]) => (
            <TouchableOpacity key={label} onPress={action} style={styles.row}>
              <Text style={{ color: theme.colors.textPrimary }}>{label}</Text>
              <ChevronRight color={theme.colors.textMuted} size={18} />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    );
  }

  if (section === 'notifications') {
    return (
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <TouchableOpacity onPress={goBackSection} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald }}>‹ Back</Text>
        </TouchableOpacity>
        <View
          style={[styles.card, { backgroundColor: theme.colors.surface, padding: 16, gap: 12 }]}
        >
          <Text style={{ color: theme.colors.textPrimary, fontSize: 18, fontWeight: '700' }}>
            Notifications
          </Text>
          <Text style={{ color: theme.colors.textSecondary }}>
            Message and call alerts use the Android notification controls. Background delivery will
            become available after Firebase setup is completed.
          </Text>
          <TouchableOpacity style={styles.row} onPress={() => void Linking.openSettings()}>
            <Text style={{ color: theme.colors.emerald }}>Open Android notification settings</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.row} onPress={()=>callAudio?.incomingCallSettings()}>
            <Text style={{color:theme.colors.emerald}}>Incoming call screen permission</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.row} onPress={async()=>{
            try{
              const [server,phone]=await Promise.all([apiRequest<{pushConfigured:boolean}>('/health'),callAudio?.notificationStatus()]);
              Alert.alert('Notification readiness','Server: '+(server.pushConfigured?'configured':'setup pending')+'\nPhone notifications: '+(phone?.enabled?'allowed':'check Android settings')+'\nIncoming call screen: '+(phone?.fullScreenAllowed?'allowed':'check Android permission'));
            }catch(error){Alert.alert('Notification readiness',(error as Error).message);}
          }}><Text style={{color:theme.colors.emerald}}>Check notification readiness</Text></TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  if (section === 'chats') {
    return (
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <TouchableOpacity onPress={goBackSection} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald }}>‹ Back</Text>
        </TouchableOpacity>
        <View
          style={[styles.card, { backgroundColor: theme.colors.surface, padding: 16, gap: 14 }]}
        >
          <Text style={{ color: theme.colors.textPrimary, fontSize: 18, fontWeight: '700' }}>
            Chat settings
          </Text>
          <View style={styles.row}>
            <Text style={{ color: theme.colors.textPrimary, flex: 1 }}>Dark mode</Text>
            <Switch value={mode === 'dark'} onValueChange={toggleTheme} />
          </View>
          <TouchableOpacity style={styles.row} onPress={() => setSection('privacy_disappearing')}>
            <Text style={{ color: theme.colors.emerald }}>Default disappearing messages</Text>
          </TouchableOpacity>
          <Text style={{ color: theme.colors.textSecondary }}>
            Open a chat profile to change its wallpaper, lock it, or view shared media and
            documents.
          </Text>
        </View>
      </ScrollView>
    );
  }

  if (section === 'appearance') {
    return (
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <TouchableOpacity onPress={goBackSection} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>‹ Back</Text>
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
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <TouchableOpacity onPress={goBackSection} style={styles.backLink}>
          <Text style={{ color: theme.colors.emerald, fontWeight: '600' }}>‹ Back</Text>
        </TouchableOpacity>
        <View style={[styles.card, { backgroundColor: theme.colors.surface, padding: 18 }]}>
          <Text
            style={{
              color: theme.colors.textPrimary,
              fontSize: 18,
              fontWeight: '700',
              marginBottom: 8,
            }}
          >
            {section === 'storage' ? 'Storage' : 'About VOXA'}
          </Text>
          <Text style={{ color: theme.colors.textSecondary, lineHeight: 20 }}>
            {section === 'storage'
              ? 'Manage downloaded attachment files on this device.'
              : 'VOXA · Private messaging, calls and status updates.'}
          </Text>
          {section === 'storage' && (
            <TouchableOpacity
              onPress={async () => {
                Alert.alert(
                  'Clear downloaded media',
                  'Remove downloaded attachment files? Expired server files cannot be downloaded again.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Clear media cache',
                      style: 'destructive',
                      onPress: async () => {
                        try {
                          await clearDownloadedMedia();
                          Alert.alert('Cleared', 'Downloaded media cache cleared.');
                        } catch (error) {
                          Alert.alert('Storage', (error as Error).message);
                        }
                      },
                    },
                  ]
                );
              }}
              style={[styles.primaryBtn, { backgroundColor: theme.colors.emerald, marginTop: 14 }]}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Clear downloaded media</Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>
    );
  }

  const items: Array<{
    label: string;
    description: string;
    icon: React.ReactNode;
    onPress: () => void;
    danger?: boolean;
  }> = [
    {
      label: 'Account',
      description: 'Username, password and two-step PIN',
      icon: <KeyRound size={18} color={theme.colors.emerald} />,
      onPress: () => setSection('account'),
    },
    {
      label: 'Privacy',
      description: 'Last seen, profile photo and status privacy',
      icon: <Lock size={18} color={theme.colors.emerald} />,
      onPress: () => setSection('privacy'),
    },
    {
      label: 'Chats',
      description: 'Appearance, wallpapers and message timers',
      icon: <MessageSquare size={18} color={theme.colors.emerald} />,
      onPress: () => setSection('chats'),
    },
    {
      label: 'Notifications',
      description: 'Message and call alerts',
      icon: <Bell size={18} color={theme.colors.emerald} />,
      onPress: () => setSection('notifications'),
    },
    {
      label: 'Storage',
      description: 'Downloaded photos, videos and files',
      icon: <Database size={18} color={theme.colors.emerald} />,
      onPress: () => setSection('storage'),
    },
    {
      label: 'Security',
      description: 'App lock and account protection',
      icon: <Lock size={18} color={theme.colors.emerald} />,
      onPress: () => setSection('security'),
    },
    {
      label: 'Linked devices',
      description: 'Link a device or manage active sessions',
      icon: <Laptop size={18} color={theme.colors.emerald} />,
      onPress: () => setSection('linked_devices'),
    },
    {
      label: 'Groups',
      description: 'View and manage your groups',
      icon: <Users size={18} color={theme.colors.emerald} />,
      onPress: () => navigation.navigate('GroupsList'),
    },
    {
      label: 'Broadcasts',
      description: 'Lists, recipients and private updates',
      icon: <Megaphone size={18} color={theme.colors.emerald} />,
      onPress: () => navigation.navigate('BroadcastsList'),
    },
    {
      label: 'Other Settings',
      description: 'Appearance and information about VOXA',
      icon: <Palette size={18} color={theme.colors.emerald} />,
      onPress: () => setSection('other'),
    },
    {
      label: 'Help',
      description: 'Support, privacy and service information',
      icon: <HelpCircle size={18} color={theme.colors.emerald} />,
      onPress: () => navigation.navigate('Legal', {doc:'support'}),
    },
    {
      label: 'Logout',
      description: 'Sign out of this device',
      icon: <LogOut size={18} color={theme.colors.danger} />,
      onPress: logout,
      danger: true,
    },
  ];

  return (
    <ScrollView
      contentContainerStyle={[styles.container, { backgroundColor: theme.colors.surface }]}
    >
      <View style={styles.settingsHeader}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={goBack}
        style={styles.mainBack}
      >
        <ChevronLeft size={24} color={theme.colors.emerald} />
      </TouchableOpacity>
      <Text style={[styles.pageTitle, { color: theme.colors.textPrimary }]}>Settings</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Search settings" style={styles.searchButton}
        onPress={()=>{setSearchOpen(open=>!open);setSettingsQuery('');}}><Search size={22} color={theme.colors.textPrimary}/></TouchableOpacity>
      </View>
      {searchOpen&&<TextInput accessibilityLabel="Search settings field" value={settingsQuery} onChangeText={setSettingsQuery}
        placeholder="Search settings" autoFocus style={{marginBottom:12}}/>}

      <TouchableOpacity
        onPress={() => navigation.navigate('Profile')}
        accessibilityLabel="Edit profile"
        style={[styles.profileRow, { borderBottomColor: theme.colors.border }]}
      >
        <View style={[styles.avatar, { backgroundColor: theme.colors.navy }]}>
          {user?.avatarUrl ? (
            <Image
              source={{ uri: user.avatarUrl }}
              style={{ width: '100%', height: '100%', borderRadius: 100 }}
            />
          ) : (
            <Text style={styles.avatarText}>
              {(user?.fullName || 'V').slice(0, 1).toUpperCase()}
            </Text>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: theme.colors.textPrimary }]}>
            {user?.fullName || 'VOXA User'}
          </Text>
          <Text numberOfLines={2} style={[styles.handle, { color: theme.colors.textSecondary }]}>
            {user?.bio || '@'+(user?.username || 'username')}
          </Text>
        </View>
        <ChevronRight size={18} color={theme.colors.textMuted} />
      </TouchableOpacity>

      <View>
        {items.filter(item=>(item.label+' '+item.description).toLowerCase().includes(settingsQuery.trim().toLowerCase())).map((item) => (
          <TouchableOpacity key={item.label} accessibilityRole="button" accessibilityLabel={item.label} onPress={item.onPress} style={styles.settingsRow}>
            <View style={styles.settingsIcon}>{item.icon}</View>
            <View style={{flex:1,gap:5}}>
              <Text
                style={[
                  styles.rowLabel,
                  { color: item.danger ? theme.colors.danger : theme.colors.textPrimary },
                ]}
              >
                {item.label}
              </Text>
              <Text style={{fontSize:12,color:theme.colors.textSecondary}}>{item.description}</Text>
            </View>
            <ChevronRight size={18} color={theme.colors.textMuted} />
          </TouchableOpacity>
        ))}
        {!items.some(item=>(item.label+' '+item.description).toLowerCase().includes(settingsQuery.trim().toLowerCase()))&&
          <Text style={{padding:20,color:theme.colors.textSecondary}}>No matching settings.</Text>}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 14 },
  brandTop: { fontSize: 15, fontWeight: '800', letterSpacing: 0.5, marginTop: 4 },
  pageTitle: { fontSize: 23, fontWeight: '700', flex:1 },
  backLink: { minHeight: 44, justifyContent: 'center', marginBottom: 8 },
  mainBack: { minWidth: 44, minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', paddingRight: 12 },
  settingsHeader: {minHeight:52,flexDirection:'row',alignItems:'center',marginBottom:8},
  searchButton: {width:44,height:44,alignItems:'center',justifyContent:'center'},
  settingsRow: {minHeight:76,flexDirection:'row',alignItems:'center',gap:18,paddingHorizontal:10,paddingVertical:12},
  settingsIcon: {width:26,alignItems:'center'},
  sectionHead: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 10,
    paddingVertical: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 14,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
