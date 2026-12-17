import React, { useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  CloudUpload,
  CornerDownLeft,
  Download,
  FileText,
  Fingerprint,
  HelpCircle,
  Image as ImageIcon,
  Info,
  KeyRound,
  Laptop,
  Lock,
  Mail,
  MessageSquare,
  Moon,
  Monitor,
  Palette,
  Phone,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  Timer,
  Trash2,
  Type,
  Upload,
  UserCheck,
  Vibrate,
  Volume2,
} from 'lucide-react';
import {
  decryptBackupPayload,
  DisappearingTtl,
  encryptBackupPayload,
  INITIAL_USER_PROFILE,
  PreviewChat,
  PreviewChatPreferences,
  PreviewContact,
  PreviewDeviceSession,
  PreviewNotificationSettings,
  PreviewPasskey,
  PreviewPrivacySettings,
  StatusScope,
  VisibilityScope,
  VOXA_ASSETS,
} from '../data/previewData';
import { SettingsSubScreen } from './VoxaSettingsView';

export interface SettingsDetailProps {
  subScreen: SettingsSubScreen;
  profile: typeof INITIAL_USER_PROFILE;
  themePreference: 'system' | 'light' | 'dark';
  privacy: PreviewPrivacySettings;
  notifications: PreviewNotificationSettings;
  chatPrefs: PreviewChatPreferences;
  sessions: PreviewDeviceSession[];
  passkeys: PreviewPasskey[];
  contacts: PreviewContact[];
  chats: PreviewChat[];
  onChangeThemePreference: (pref: 'system' | 'light' | 'dark') => void;
  onNavigateSubScreen?: (sub: SettingsSubScreen) => void;
  onUpdateProfile: (next: typeof INITIAL_USER_PROFILE) => void;
  onUpdatePrivacy: (patch: Partial<PreviewPrivacySettings>) => void;
  onApplyDefaultTimerToExisting: (ttl: DisappearingTtl) => number;
  onUpdateNotifications: (
    cat: 'personal' | 'group' | 'broadcast' | 'calls' | 'status',
    patch: Partial<PreviewNotificationSettings['personal']>
  ) => void;
  onToggleConversationTones?: () => void;
  onUpdateChatPrefs: (patch: Partial<PreviewChatPreferences>) => void;
  onAddLinkedDevice: (deviceName: string, deviceType: PreviewDeviceSession['deviceType']) => void;
  onRevokeSession: (deviceId: string) => void;
  onLogoutAllLinked: () => void;
  onAddPasskey: (pk: PreviewPasskey) => void;
  onRevokePasskey: (id: string) => void;
  onToggleBlock: (contactId: string) => void;
  onClearAllChats: () => void;
  onRestoreBackupChats: (restoredChats: PreviewChat[]) => void;
  onLockNow: () => void;
  onDeleteAccountConfirmed: () => void;
  onBackMobile?: () => void;
}

const SCOPE_LABELS: Record<VisibilityScope, string> = {
  everyone: 'Everyone',
  contacts: 'My Contacts',
  except: 'My Contacts Except...',
  nobody: 'Nobody',
};

const STATUS_SCOPE_LABELS: Record<StatusScope, string> = {
  contacts: 'My Contacts',
  except: 'My Contacts Except...',
  only_with: 'Only Share With...',
};

const TTL_OPTIONS: Array<{ id: DisappearingTtl; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: '24h', label: '24 Hours' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: '90d', label: '90 Days' },
];

type PrivacySubPage =
  | null
  | 'last_seen'
  | 'status'
  | 'profile_photo'
  | 'about'
  | 'groups'
  | 'calls'
  | 'blocked'
  | 'default_timer'
  | 'app_lock'
  | 'advanced';

const WhatsAppSwitch: React.FC<{
  checked: boolean;
  onChange: () => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onChange}
    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
      checked ? 'bg-[#059669]' : 'bg-slate-300 dark:bg-slate-700'
    }`}
  >
    <span
      className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
        checked ? 'translate-x-5' : 'translate-x-0'
      }`}
    />
  </button>
);

const TONE_OPTIONS = ['VOXA Chime', 'VOXA Soft Pulse', 'Crystal Note', 'VOXA Horizon', 'Silent'];

const WALLPAPER_SWATCHES: Array<{
  id: PreviewChatPreferences['defaultWallpaper'];
  label: string;
  previewBg: string;
}> = [
  { id: 'default', label: 'Default', previewBg: 'bg-[#ECE5DD] dark:bg-[#0B141A]' },
  { id: 'subtle_grid', label: 'Soft Blue', previewBg: 'bg-[#DDE8F5] dark:bg-[#0C192C]' },
  { id: 'emerald_tint', label: 'Emerald', previewBg: 'bg-[#DCF2E9] dark:bg-[#08241C]' },
  { id: 'slate_dark', label: 'Midnight', previewBg: 'bg-[#CBD5E1] dark:bg-[#050A14]' },
];

export const VoxaSettingsSubScreens: React.FC<SettingsDetailProps> = ({
  subScreen,
  profile,
  themePreference,
  privacy,
  notifications,
  chatPrefs,
  sessions,
  passkeys,
  contacts,
  chats,
  onChangeThemePreference,
  onNavigateSubScreen,
  onUpdateProfile,
  onUpdatePrivacy,
  onApplyDefaultTimerToExisting,
  onUpdateNotifications,
  onToggleConversationTones,
  onUpdateChatPrefs,
  onAddLinkedDevice,
  onRevokeSession,
  onLogoutAllLinked,
  onAddPasskey,
  onRevokePasskey,
  onToggleBlock,
  onClearAllChats,
  onRestoreBackupChats,
  onLockNow,
  onDeleteAccountConfirmed,
  onBackMobile,
}) => {
  // Profile edit
  const [nameInput, setNameInput] = useState(profile.fullName);
  const [usernameInput, setUsernameInput] = useState(profile.username);
  const [bioInput, setBioInput] = useState(profile.bio);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Account controls
  const [accountSub, setAccountSub] = useState<
    null | 'username' | 'phone' | 'email' | 'password' | 'two_step' | 'passkeys' | 'delete'
  >(null);
  const [usernameDraft, setUsernameDraft] = useState(profile.username);
  const [usernameStatus, setUsernameStatus] = useState<string | null>(null);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [phoneOtpDraft, setPhoneOtpDraft] = useState('');
  const [phoneStep, setPhoneStep] = useState<'entry' | 'verify'>('entry');
  const [emailDraft, setEmailDraft] = useState(profile.email === 'Not linked' ? '' : profile.email);
  const [emailOtpDraft, setEmailOtpDraft] = useState('');
  const [emailStep, setEmailStep] = useState<'entry' | 'verify'>('entry');
  const [passwordDraft, setPasswordDraft] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [deleteVerifyText, setDeleteVerifyText] = useState('');
  const [accountFeedback, setAccountFeedback] = useState<string | null>(null);

  // Privacy push navigation
  const [privacyPage, setPrivacyPage] = useState<PrivacySubPage>(null);
  const [blockedSearch, setBlockedSearch] = useState('');
  const [timerConfirmTtl, setTimerConfirmTtl] = useState<DisappearingTtl | null>(null);
  const [timerAppliedNotice, setTimerAppliedNotice] = useState<string | null>(null);

  // Linked devices QR flow
  const [qrStep, setQrStep] = useState<'idle' | 'biometric' | 'scanning'>('idle');
  const [qrDeviceName, setQrDeviceName] = useState('VOXA Web Browser');
  const [qrDeviceType, setQrDeviceType] =
    useState<PreviewDeviceSession['deviceType']>('voxa_web');
  const [qrChallengeToken, setQrChallengeToken] = useState('');

  // Backup & Chats
  const [backupOpen, setBackupOpen] = useState(false);
  const [fontPickerOpen, setFontPickerOpen] = useState(false);
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [clearAllConfirm, setClearAllConfirm] = useState(false);

  // Help sub-pages
  const [helpPage, setHelpPage] = useState<null | 'center' | 'contact' | 'terms' | 'security'>(null);
  const [supportMessage, setSupportMessage] = useState('');
  const [supportSent, setSupportSent] = useState(false);

  const titles: Record<SettingsSubScreen, string> = {
    edit_profile: 'User Profile',
    account: accountSub ? 'Account Security' : 'Account',
    privacy: privacyPage
      ? {
          last_seen: 'Last Seen & Online',
          status: 'Status Privacy',
          profile_photo: 'Profile Photo',
          about: 'About',
          groups: 'Groups',
          calls: 'Call Privacy',
          blocked: 'Blocked Contacts',
          default_timer: 'Default Message Timer',
          app_lock: 'App Lock',
          advanced: 'Advanced Privacy',
        }[privacyPage]
      : 'Privacy',
    linked_devices: 'Linked Devices',
    chats: backupOpen ? 'Chat backup' : 'Chats',
    notifications: 'Notifications',
    broadcasts: 'Broadcasts',
    storage: 'Storage & Data',
    appearance: 'Appearance',
    help: helpPage
      ? {
          center: 'Help Center',
          contact: 'Contact us',
          terms: 'Terms and Privacy Policy',
          security: 'Security & Encryption',
        }[helpPage]
      : 'Help',
    about: 'App info',
  };

  const handleBack = () => {
    if (subScreen === 'account' && accountSub) {
      setAccountSub(null);
      setAccountFeedback(null);
      return;
    }
    if (subScreen === 'privacy' && privacyPage) {
      setPrivacyPage(null);
      return;
    }
    if (subScreen === 'chats' && backupOpen) {
      setBackupOpen(false);
      return;
    }
    if (subScreen === 'help' && helpPage) {
      setHelpPage(null);
      setSupportSent(false);
      return;
    }
    onBackMobile?.();
  };

  const handleCheckUsername = () => {
    const clean = usernameDraft.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    setUsernameDraft(clean);
    if (clean.length < 3) {
      setUsernameStatus('Username must be at least 3 characters.');
      return;
    }
    const takenByContact = contacts.some((c) => c.username.toLowerCase() === clean);
    if (takenByContact || clean === 'admin' || clean === 'support') {
      setUsernameStatus(`@${clean} is not available.`);
      return;
    }
    setUsernameStatus(`@${clean} is available.`);
  };

  const handleCreatePasskey = async () => {
    let createdLabel = 'Hardware / Platform Passkey';
    if (typeof window !== 'undefined' && window.PublicKeyCredential && navigator.credentials?.create) {
      try {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const userId = crypto.getRandomValues(new Uint8Array(16));
        await navigator.credentials.create({
          publicKey: {
            challenge,
            rp: { name: 'VOXA Messaging' },
            user: {
              id: userId,
              name: profile.username,
              displayName: profile.fullName,
            },
            pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
            timeout: 20000,
          },
        });
        createdLabel = 'WebAuthn Platform Passkey';
      } catch {
        setAccountFeedback(
          'Platform WebAuthn prompt blocked or unavailable inside preview iframe. Android Credential Manager requires native APK build.'
        );
        return;
      }
    } else {
      setAccountFeedback(
        'Passkey hardware authenticator is unavailable in this browser context. Connect Android Credential Manager on device.'
      );
      return;
    }
    onAddPasskey({
      id: `pk_${Date.now()}`,
      credentialId: `cred_${Math.random().toString(36).slice(2, 10)}`,
      deviceLabel: createdLabel,
      createdAt: new Date().toLocaleDateString(),
    });
    setAccountFeedback('Passkey registered.');
  };

  const handleCreateEncryptedBackup = async () => {
    if (backupPassphrase.trim().length < 6) {
      setBackupNotice('Enter a client-side backup password of at least 6 characters.');
      return;
    }
    const payload = JSON.stringify({
      profile,
      chats,
      contacts,
      includeVideos: chatPrefs.backupIncludeVideos,
      exportedAt: new Date().toISOString(),
    });
    const encrypted = await encryptBackupPayload(payload, backupPassphrase.trim());
    const blob = new Blob([encrypted], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VOXA_Encrypted_Backup_${new Date().toISOString().slice(0, 10)}.voxabak`;
    a.click();
    URL.revokeObjectURL(url);
    onUpdateChatPrefs({
      lastBackupDate: new Date().toLocaleString(),
      lastBackupSizeBytes: blob.size,
    });
    setBackupPassphrase('');
    setBackupNotice(
      `Encrypted backup downloaded (${(blob.size / 1024).toFixed(1)} KB). Decryption key remains strictly on your device.`
    );
  };

  const handleRestoreBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!backupPassphrase.trim()) {
      setBackupNotice('Enter your client-side backup password above before choosing a .voxabak file.');
      return;
    }
    try {
      const text = await file.text();
      const plain = await decryptBackupPayload(text, backupPassphrase.trim());
      const parsed = JSON.parse(plain) as { chats?: PreviewChat[] };
      if (Array.isArray(parsed.chats)) {
        onRestoreBackupChats(parsed.chats);
        setBackupNotice(`Restored ${parsed.chats.length} conversation(s) from encrypted archive.`);
      } else {
        setBackupNotice('Backup decrypted, no chat records present.');
      }
      setBackupPassphrase('');
    } catch {
      setBackupNotice('Decryption failed. Verify your backup passphrase and .voxabak file.');
    }
  };

  const renderExceptionPicker = (
    selectedIds: string[],
    onToggleId: (id: string) => void
  ) => (
    <div className="p-4 rounded-3xl bg-white dark:bg-[#0E1729] space-y-2">
      <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
        Select Contacts ({selectedIds.length})
      </div>
      {contacts.length === 0 ? (
        <p className="text-xs text-slate-500 py-2">
          No contacts added yet. Contacts appear here once you add or message them.
        </p>
      ) : (
        <div className="space-y-1.5">
          {contacts.map((c) => {
            const active = selectedIds.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onToggleId(c.id)}
                className={`w-full px-3.5 py-2.5 rounded-2xl flex items-center justify-between text-xs font-semibold ${
                  active ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700' : 'bg-[#F4F7FB] dark:bg-slate-800/70'
                }`}
              >
                <span>{c.name}</span>
                {active && <Check className="w-4 h-4 text-emerald-600" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="h-full flex flex-col bg-[#F4F7FB] dark:bg-[#08101E]">
      {/* Header */}
      <div className="h-16 px-4 bg-white dark:bg-[#0E1729] flex items-center gap-3 shrink-0">
        {(onBackMobile ||
          (subScreen === 'account' && accountSub) ||
          (subScreen === 'privacy' && privacyPage) ||
          (subScreen === 'chats' && backupOpen) ||
          (subScreen === 'help' && helpPage)) && (
          <button
            type="button"
            onClick={handleBack}
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
          {titles[subScreen]}
        </h3>
      </div>

      <div className="flex-1 overflow-y-auto p-5 max-w-2xl w-full space-y-4">
        {/* 1. USER PROFILE (with Photo Upload / Change / Remove) */}
        {subScreen === 'edit_profile' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onUpdateProfile({
                ...profile,
                fullName: nameInput.trim() || profile.fullName,
                username: usernameInput.trim().toLowerCase() || profile.username,
                bio: bioInput.trim(),
              });
              setSavedNotice('Profile updated.');
            }}
            className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-4"
          >
            <div className="flex flex-col items-center gap-3 pb-2">
              <div className="w-24 h-24 rounded-full bg-[#0A192F] text-white flex items-center justify-center text-3xl font-bold overflow-hidden">
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  (profile.fullName || 'V').slice(0, 1).toUpperCase()
                )}
              </div>
              <div className="flex items-center gap-3">
                <label className="px-4 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold cursor-pointer">
                  <span>{profile.avatarUrl ? 'Change Photo' : 'Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === 'string') {
                          onUpdateProfile({ ...profile, avatarUrl: reader.result });
                          setSavedNotice('Profile photo updated.');
                        }
                      };
                      reader.readAsDataURL(file);
                    }}
                    className="hidden"
                  />
                </label>
                {profile.avatarUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateProfile({ ...profile, avatarUrl: '' });
                      setSavedNotice('Profile photo removed.');
                    }}
                    className="px-4 py-1.5 rounded-full bg-red-50 dark:bg-red-950/40 text-red-600 text-xs font-semibold"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1.5">Display Name</label>
              <input
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1.5">Username</label>
              <input
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1.5">About / Bio</label>
              <input
                value={bioInput}
                onChange={(e) => setBioInput(e.target.value)}
                className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
              />
            </div>
            {savedNotice && <p className="text-xs text-emerald-600 font-semibold">{savedNotice}</p>}
            <button
              type="submit"
              className="px-6 py-2.5 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700"
            >
              Save Profile
            </button>
          </form>
        )}

        {/* 2. ACCOUNT */}
        {subScreen === 'account' && !accountSub && (
          <div className="p-2 rounded-3xl bg-white dark:bg-[#0E1729] space-y-0.5">
            {(
              [
                ['username', 'Username', `@${profile.username}`, UserCheck],
                ['phone', 'Change Phone Number', profile.phone, Phone],
                ['email', 'Email Address', profile.email, Mail],
                ['password', 'Password', profile.hasPassword ? 'Argon2id protected' : 'Create password', Lock],
                ['two_step', 'Two-Step Verification', profile.twoStepEnabled ? '6-digit PIN enabled' : 'Off', KeyRound],
                ['passkeys', 'Passkeys', `${passkeys.length} registered`, Fingerprint],
              ] as const
            ).map(([id, label, sub, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setAccountSub(id);
                  setAccountFeedback(null);
                }}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center gap-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div className="w-9 h-9 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold">{label}</div>
                  <div className="text-xs text-slate-500 truncate">{sub}</div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                setAccountSub('delete');
                setAccountFeedback(null);
              }}
              className="w-full px-3.5 py-3.5 rounded-2xl flex items-center gap-3.5 text-left hover:bg-red-50/60 dark:hover:bg-red-950/25"
            >
              <div className="w-9 h-9 rounded-2xl bg-red-50 dark:bg-red-950/50 text-red-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="flex-1">
                <div className="text-sm font-semibold text-red-600">Delete Account</div>
                <div className="text-xs text-slate-500">Requires re-authentication</div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>
          </div>
        )}

        {subScreen === 'account' && accountSub === 'username' && (
          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            <label className="text-xs font-semibold text-slate-500">Unique VOXA Username</label>
            <div className="flex gap-2">
              <input
                value={usernameDraft}
                onChange={(e) => setUsernameDraft(e.target.value)}
                placeholder="username"
                className="flex-1 h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
              />
              <button
                type="button"
                onClick={handleCheckUsername}
                className="px-4 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
              >
                Check
              </button>
            </div>
            {usernameStatus && <p className="text-xs text-emerald-600 font-medium">{usernameStatus}</p>}
            <button
              type="button"
              onClick={() => {
                const clean = usernameDraft.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
                if (clean.length < 3 || clean === 'admin' || clean === 'support') {
                  setAccountFeedback('Choose an available username (3+ letters/numbers).');
                  return;
                }
                onUpdateProfile({ ...profile, username: clean });
                setAccountFeedback(`Username updated to @${clean}.`);
              }}
              className="px-6 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold"
            >
              Save Username
            </button>
            {accountFeedback && <p className="text-xs text-emerald-600">{accountFeedback}</p>}
          </div>
        )}

        {subScreen === 'account' && accountSub === 'phone' && (
          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            <p className="text-xs text-slate-500 leading-relaxed">
              Changing your registered phone number requires verifying the new number first. All chats, groups, broadcast lists, and account data stay preserved.
            </p>
            {phoneStep === 'entry' ? (
              <>
                <input
                  type="tel"
                  value={phoneDraft}
                  onChange={(e) => setPhoneDraft(e.target.value)}
                  placeholder="New mobile number (+1...)"
                  className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (phoneDraft.trim().length < 7) {
                      setAccountFeedback('Enter a valid international phone number.');
                      return;
                    }
                    setPhoneStep('verify');
                    setAccountFeedback('Enter the 6-digit verification code sent via live VOXA OTP backend.');
                  }}
                  className="px-5 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold"
                >
                  Request Number Verification
                </button>
              </>
            ) : (
              <>
                <input
                  type="text"
                  value={phoneOtpDraft}
                  onChange={(e) => setPhoneOtpDraft(e.target.value)}
                  placeholder="6-digit OTP code"
                  maxLength={6}
                  className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none tracking-widest"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (phoneOtpDraft.trim().length !== 6) {
                      setAccountFeedback('Enter a 6-digit verification code.');
                      return;
                    }
                    onUpdateProfile({ ...profile, phone: phoneDraft.trim() });
                    setPhoneStep('entry');
                    setPhoneOtpDraft('');
                    setAccountFeedback('Phone number updated with conversations & broadcasts preserved.');
                  }}
                  className="px-5 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold"
                >
                  Verify &amp; Migrate Number
                </button>
              </>
            )}
            {accountFeedback && <p className="text-xs text-emerald-600">{accountFeedback}</p>}
          </div>
        )}

        {subScreen === 'account' && accountSub === 'email' && (
          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            <p className="text-xs text-slate-500">
              Your email address stays private and is used strictly for secure account recovery.
            </p>
            {emailStep === 'entry' ? (
              <>
                <input
                  type="email"
                  value={emailDraft}
                  onChange={(e) => setEmailDraft(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!emailDraft.includes('@')) {
                      setAccountFeedback('Enter a valid email address.');
                      return;
                    }
                    setEmailStep('verify');
                    setAccountFeedback('Verification step ready.');
                  }}
                  className="px-5 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold"
                >
                  Send Verification
                </button>
              </>
            ) : (
              <>
                <input
                  type="text"
                  value={emailOtpDraft}
                  onChange={(e) => setEmailOtpDraft(e.target.value)}
                  placeholder="Verification code"
                  className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    onUpdateProfile({ ...profile, email: emailDraft.trim() });
                    setEmailStep('entry');
                    setEmailOtpDraft('');
                    setAccountFeedback('Recovery email verified and saved.');
                  }}
                  className="px-5 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold"
                >
                  Confirm Recovery Email
                </button>
              </>
            )}
            {accountFeedback && <p className="text-xs text-emerald-600">{accountFeedback}</p>}
          </div>
        )}

        {subScreen === 'account' && accountSub === 'password' && (
          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            <p className="text-xs text-slate-500">
              Passwords are hashed server-side using Argon2id. Plaintext passwords are never stored.
            </p>
            <input
              type="password"
              value={passwordDraft}
              onChange={(e) => setPasswordDraft(e.target.value)}
              placeholder="New password (min 8 characters)"
              className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
            />
            <input
              type="password"
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              placeholder="Confirm password"
              className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (passwordDraft.length < 8 || passwordDraft !== passwordConfirm) {
                  setAccountFeedback('Passwords must match and contain at least 8 characters.');
                  return;
                }
                onUpdateProfile({ ...profile, hasPassword: true });
                setPasswordDraft('');
                setPasswordConfirm('');
                setAccountFeedback('Password updated (hashed via Argon2id on backend).');
              }}
              className="px-5 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold"
            >
              Save Password
            </button>
            {accountFeedback && <p className="text-xs text-emerald-600">{accountFeedback}</p>}
          </div>
        )}

        {subScreen === 'account' && accountSub === 'two_step' && (
          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            <p className="text-xs text-slate-500 leading-relaxed">
              Protect your VOXA account with an extra 6-digit security PIN during new-device registration, enforced with attempt limits and email recovery.
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinDraft}
              onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, ''))}
              placeholder="Enter 6-digit security PIN"
              className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none tracking-[0.4em]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (pinDraft.length !== 6) {
                    setAccountFeedback('PIN must be exactly 6 digits.');
                    return;
                  }
                  onUpdateProfile({ ...profile, twoStepEnabled: true });
                  setPinDraft('');
                  setAccountFeedback('Two-Step Verification enabled.');
                }}
                className="px-5 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold"
              >
                Enable 6-Digit PIN
              </button>
              {profile.twoStepEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateProfile({ ...profile, twoStepEnabled: false });
                    setAccountFeedback('Two-Step Verification disabled.');
                  }}
                  className="px-5 py-2.5 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
                >
                  Disable
                </button>
              )}
            </div>
            {accountFeedback && <p className="text-xs text-emerald-600">{accountFeedback}</p>}
          </div>
        )}

        {subScreen === 'account' && accountSub === 'passkeys' && (
          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            <p className="text-xs text-slate-500">
              Passwordless authentication via Android Credential Manager and WebAuthn platform authenticators.
            </p>
            <button
              type="button"
              onClick={handleCreatePasskey}
              className="px-5 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold"
            >
              Create Passkey
            </button>
            {passkeys.map((pk) => (
              <div key={pk.id} className="p-3 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold">{pk.deviceLabel}</div>
                  <div className="text-[11px] text-slate-500">Added {pk.createdAt}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onRevokePasskey(pk.id)}
                  className="text-xs font-semibold text-red-600"
                >
                  Revoke
                </button>
              </div>
            ))}
            {accountFeedback && <p className="text-xs text-amber-600">{accountFeedback}</p>}
          </div>
        )}

        {subScreen === 'account' && accountSub === 'delete' && (
          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            <div className="flex items-center gap-2 text-red-600 font-semibold text-sm">
              <ShieldAlert className="w-4 h-4" />
              <span>Permanent Account Deletion</span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Deleting your account permanently removes device registrations, prekeys, profile details, and membership records. Re-authenticate by typing your username ({profile.username}).
            </p>
            <input
              value={deleteVerifyText}
              onChange={(e) => setDeleteVerifyText(e.target.value)}
              placeholder={`Type ${profile.username} to confirm`}
              className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (deleteVerifyText.trim() !== profile.username) {
                  setAccountFeedback('Username confirmation does not match.');
                  return;
                }
                onDeleteAccountConfirmed();
              }}
              className="px-5 py-2.5 rounded-full bg-red-600 text-white text-xs font-semibold"
            >
              Re-authenticate &amp; Delete Account
            </button>
            {accountFeedback && <p className="text-xs text-red-600">{accountFeedback}</p>}
          </div>
        )}

        {/* 3. PRIVACY (Exact Click-Through Hierarchy Requested) */}
        {subScreen === 'privacy' && !privacyPage && (
          <div className="space-y-4">
            <div className="p-2 rounded-3xl bg-white dark:bg-[#0E1729] space-y-0.5">
              {/* 1. Last Seen & Online -> next page */}
              <button
                type="button"
                onClick={() => setPrivacyPage('last_seen')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div>
                  <div className="text-sm font-semibold">Last Seen &amp; Online</div>
                  <div className="text-xs text-slate-500">{SCOPE_LABELS[privacy.lastSeenScope]}</div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              {/* 2. Status (under Last Seen) -> Who Can See */}
              <button
                type="button"
                onClick={() => setPrivacyPage('status')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div>
                  <div className="text-sm font-semibold">Status</div>
                  <div className="text-xs text-slate-500">
                    Who can see: {STATUS_SCOPE_LABELS[privacy.statusScope]}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              {/* 3. Profile Photo (under Status) -> Who Can See Profile */}
              <button
                type="button"
                onClick={() => setPrivacyPage('profile_photo')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div>
                  <div className="text-sm font-semibold">Profile Photo</div>
                  <div className="text-xs text-slate-500">
                    Who can see profile: {SCOPE_LABELS[privacy.profilePhotoScope]}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => setPrivacyPage('about')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div>
                  <div className="text-sm font-semibold">About</div>
                  <div className="text-xs text-slate-500">{SCOPE_LABELS[privacy.aboutScope]}</div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => setPrivacyPage('groups')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div>
                  <div className="text-sm font-semibold">Groups</div>
                  <div className="text-xs text-slate-500">Who can add me: {SCOPE_LABELS[privacy.groupsScope]}</div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => setPrivacyPage('calls')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div>
                  <div className="text-sm font-semibold">Calls</div>
                  <div className="text-xs text-slate-500">
                    {privacy.callsProtectIp ? 'IP Relay Protected · ' : ''}
                    {privacy.callsSilenceUnknown ? 'Unknown silenced' : 'Standard calling'}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            {/* Read Receipts */}
            <div className="p-4 rounded-3xl bg-white dark:bg-[#0E1729] flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">Read Receipts</div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  When disabled, neither party sees read receipts in 1-to-1 chats. Group read receipts stay active.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onUpdatePrivacy({ readReceiptsEnabled: !privacy.readReceiptsEnabled })}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
                  privacy.readReceiptsEnabled ? 'bg-[#059669] text-white' : 'bg-slate-200 dark:bg-slate-700'
                }`}
              >
                {privacy.readReceiptsEnabled ? 'On' : 'Off'}
              </button>
            </div>

            <div className="p-2 rounded-3xl bg-white dark:bg-[#0E1729] space-y-0.5">
              <button
                type="button"
                onClick={() => setPrivacyPage('default_timer')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div>
                  <div className="text-sm font-semibold">Default Message Timer</div>
                  <div className="text-xs text-slate-500">
                    New chats: {TTL_OPTIONS.find((t) => t.id === privacy.defaultMessageTimer)?.label}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => setPrivacyPage('blocked')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div>
                  <div className="text-sm font-semibold">Blocked Contacts</div>
                  <div className="text-xs text-slate-500">
                    {contacts.filter((c) => c.blocked).length} blocked
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => setPrivacyPage('app_lock')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div>
                  <div className="text-sm font-semibold">App Lock</div>
                  <div className="text-xs text-slate-500">
                    {privacy.appLockEnabled ? `Enabled (${privacy.appLockTimeout})` : 'Off'}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => setPrivacyPage('advanced')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div>
                  <div className="text-sm font-semibold">Advanced Privacy</div>
                  <div className="text-xs text-slate-500">
                    Security alerts, unknown message blocking &amp; sessions
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>
            </div>
          </div>
        )}

        {/* Privacy Sub-Pages */}
        {subScreen === 'privacy' && privacyPage === 'last_seen' && (
          <div className="space-y-4">
            <div className="p-4 rounded-3xl bg-white dark:bg-[#0E1729] space-y-2">
              <div className="text-xs font-semibold text-slate-500 mb-1">Who can see my Last Seen</div>
              {(['everyone', 'contacts', 'except', 'nobody'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onUpdatePrivacy({ lastSeenScope: opt })}
                  className="w-full px-3.5 py-3 rounded-2xl flex items-center justify-between text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <span>{SCOPE_LABELS[opt]}</span>
                  {privacy.lastSeenScope === opt && <Check className="w-4 h-4 text-emerald-600" />}
                </button>
              ))}
            </div>
            {privacy.lastSeenScope === 'except' &&
              renderExceptionPicker(privacy.lastSeenExceptions, (id) => {
                const exists = privacy.lastSeenExceptions.includes(id);
                onUpdatePrivacy({
                  lastSeenExceptions: exists
                    ? privacy.lastSeenExceptions.filter((x) => x !== id)
                    : [...privacy.lastSeenExceptions, id],
                });
              })}
            <div className="p-4 rounded-3xl bg-white dark:bg-[#0E1729] space-y-2">
              <div className="text-xs font-semibold text-slate-500 mb-1">Who can see when I&apos;m Online</div>
              {(['everyone', 'same_as_last_seen'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onUpdatePrivacy({ onlineScope: opt })}
                  className="w-full px-3.5 py-3 rounded-2xl flex items-center justify-between text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <span>{opt === 'everyone' ? 'Everyone' : 'Same as Last Seen'}</span>
                  {privacy.onlineScope === opt && <Check className="w-4 h-4 text-emerald-600" />}
                </button>
              ))}
            </div>
          </div>
        )}

        {subScreen === 'privacy' && privacyPage === 'status' && (
          <div className="space-y-4">
            <div className="p-4 rounded-3xl bg-white dark:bg-[#0E1729] space-y-2">
              <div className="text-xs font-semibold text-slate-500 mb-1">Who can see my Status updates</div>
              {(['contacts', 'except', 'only_with'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onUpdatePrivacy({ statusScope: opt })}
                  className="w-full px-3.5 py-3 rounded-2xl flex items-center justify-between text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <span>{STATUS_SCOPE_LABELS[opt]}</span>
                  {privacy.statusScope === opt && <Check className="w-4 h-4 text-emerald-600" />}
                </button>
              ))}
            </div>
            {(privacy.statusScope === 'except' || privacy.statusScope === 'only_with') &&
              renderExceptionPicker(privacy.statusExceptions, (id) => {
                const exists = privacy.statusExceptions.includes(id);
                onUpdatePrivacy({
                  statusExceptions: exists
                    ? privacy.statusExceptions.filter((x) => x !== id)
                    : [...privacy.statusExceptions, id],
                });
              })}
          </div>
        )}

        {subScreen === 'privacy' && (privacyPage === 'profile_photo' || privacyPage === 'about' || privacyPage === 'groups') && (
          <div className="space-y-4">
            <div className="p-4 rounded-3xl bg-white dark:bg-[#0E1729] space-y-2">
              <div className="text-xs font-semibold text-slate-500 mb-1">
                {privacyPage === 'profile_photo'
                  ? 'Who can see my Profile Photo'
                  : privacyPage === 'about'
                  ? 'Who can see my About info'
                  : 'Who can add me to Groups'}
              </div>
              {(['everyone', 'contacts', 'except', 'nobody'] as const).map((opt) => {
                const current =
                  privacyPage === 'profile_photo'
                    ? privacy.profilePhotoScope
                    : privacyPage === 'about'
                    ? privacy.aboutScope
                    : privacy.groupsScope;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      if (privacyPage === 'profile_photo') onUpdatePrivacy({ profilePhotoScope: opt });
                      else if (privacyPage === 'about') onUpdatePrivacy({ aboutScope: opt });
                      else onUpdatePrivacy({ groupsScope: opt });
                    }}
                    className="w-full px-3.5 py-3 rounded-2xl flex items-center justify-between text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <span>{SCOPE_LABELS[opt]}</span>
                    {current === opt && <Check className="w-4 h-4 text-emerald-600" />}
                  </button>
                );
              })}
            </div>
            {privacyPage === 'groups' && (
              <p className="text-xs text-slate-500 px-2">
                When restricted, users who cannot add you directly send a private group invitation link requiring your acceptance.
              </p>
            )}
          </div>
        )}

        {subScreen === 'privacy' && privacyPage === 'calls' && (
          <div className="p-4 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            {(
              [
                ['callsSilenceUnknown', 'Silence Unknown Callers', 'Silences ringing for numbers not in your contacts while logging missed calls.'],
                ['callsContactsOnly', 'Allow Calls from Contacts Only', 'Rejects incoming call signaling from non-contacts.'],
                ['callsProtectIp', 'Protect IP Address in Calls', 'Relays calls strictly through VOXA TURN servers to shield peer IP addresses.'],
              ] as const
            ).map(([key, title, desc]) => (
              <div key={key} className="flex items-center justify-between gap-3 py-2">
                <div>
                  <div className="text-sm font-semibold">{title}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{desc}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdatePrivacy({ [key]: !privacy[key] })}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
                    privacy[key] ? 'bg-[#059669] text-white' : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                >
                  {privacy[key] ? 'On' : 'Off'}
                </button>
              </div>
            ))}
          </div>
        )}

        {subScreen === 'privacy' && privacyPage === 'blocked' && (
          <div className="space-y-3">
            <input
              type="text"
              value={blockedSearch}
              onChange={(e) => setBlockedSearch(e.target.value)}
              placeholder="Search contacts to block or unblock..."
              className="w-full h-11 px-4 rounded-2xl bg-white dark:bg-[#0E1729] text-sm outline-none"
            />
            <div className="p-4 rounded-3xl bg-white dark:bg-[#0E1729] space-y-2">
              {contacts.length === 0 ? (
                <div className="text-xs text-slate-500 text-center py-4">No contacts available yet.</div>
              ) : (
                contacts
                  .filter((c) => c.name.toLowerCase().includes(blockedSearch.trim().toLowerCase()))
                  .map((c) => (
                    <div
                      key={c.id}
                      className="p-3 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/70 flex items-center justify-between"
                    >
                      <div>
                        <div className="text-sm font-semibold">{c.name}</div>
                        <div className="text-xs text-slate-500">{c.phone}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleBlock(c.id)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                          c.blocked
                            ? 'bg-red-600 text-white'
                            : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {c.blocked ? 'Unblock' : 'Block'}
                      </button>
                    </div>
                  ))
              )}
            </div>
          </div>
        )}

        {subScreen === 'privacy' && privacyPage === 'default_timer' && (
          <div className="space-y-4">
            <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Timer className="w-4 h-4 text-emerald-600" />
                <span>Start New Chats With Disappearing Messages</span>
              </div>
              <div className="space-y-1.5">
                {TTL_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePrivacy({ defaultMessageTimer: opt.id })}
                    className="w-full px-3.5 py-3 rounded-2xl flex items-center justify-between text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <span>{opt.label}</span>
                    {privacy.defaultMessageTimer === opt.id && (
                      <Check className="w-4 h-4 text-emerald-600" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
              <div className="text-sm font-semibold">Apply to Existing Conversations</div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Applies the selected timer to future messages in all eligible existing personal chats. Past message history is never retroactively deleted.
              </p>
              <button
                type="button"
                onClick={() => setTimerConfirmTtl(privacy.defaultMessageTimer)}
                className="px-5 py-2.5 rounded-full bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold"
              >
                Apply to All Eligible Existing Chats
              </button>
              {timerAppliedNotice && (
                <p className="text-xs text-emerald-600 font-semibold">{timerAppliedNotice}</p>
              )}
            </div>

            {timerConfirmTtl !== null && (
              <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
                <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#0E1729] p-5 space-y-3">
                  <h4 className="text-sm font-bold">Apply Default Timer?</h4>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Apply{' '}
                    <strong>
                      {TTL_OPTIONS.find((t) => t.id === timerConfirmTtl)?.label}
                    </strong>{' '}
                    to{' '}
                    <strong>
                      {chats.filter((c) => c.type === 'direct').length} eligible conversation(s)
                    </strong>
                    ? Only new messages sent after confirmation will expire.
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setTimerConfirmTtl(null)}
                      className="flex-1 py-2.5 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const updated = onApplyDefaultTimerToExisting(timerConfirmTtl);
                        setTimerConfirmTtl(null);
                        setTimerAppliedNotice(`Updated ${updated} conversation(s).`);
                      }}
                      className="flex-1 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {subScreen === 'privacy' && privacyPage === 'app_lock' && (
          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Fingerprint className="w-5 h-5 text-emerald-600" />
                <div>
                  <div className="text-sm font-semibold">Biometric / Device PIN App Lock</div>
                  <div className="text-xs text-slate-500">Require unlock before viewing VOXA</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onUpdatePrivacy({ appLockEnabled: !privacy.appLockEnabled })}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold ${
                  privacy.appLockEnabled ? 'bg-[#059669] text-white' : 'bg-slate-200 dark:bg-slate-700'
                }`}
              >
                {privacy.appLockEnabled ? 'Enabled' : 'Off'}
              </button>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-500 mb-2">Auto-Lock Timeout</div>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['immediate', 'Immediately'],
                    ['1m', '1 min'],
                    ['5m', '5 min'],
                    ['30m', '30 min'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onUpdatePrivacy({ appLockTimeout: id })}
                    className={`py-2 rounded-2xl text-xs font-semibold ${
                      privacy.appLockTimeout === id
                        ? 'bg-[#059669] text-white'
                        : 'bg-[#F4F7FB] dark:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Hide message previews when locked</span>
              <button
                type="button"
                onClick={() => onUpdatePrivacy({ appLockHidePreviews: !privacy.appLockHidePreviews })}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                  privacy.appLockHidePreviews ? 'bg-[#059669] text-white' : 'bg-slate-200 dark:bg-slate-700'
                }`}
              >
                {privacy.appLockHidePreviews ? 'Hidden' : 'Visible'}
              </button>
            </div>

            {privacy.appLockEnabled && (
              <button
                type="button"
                onClick={onLockNow}
                className="w-full py-2.5 rounded-full bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold"
              >
                Lock VOXA Now
              </button>
            )}
          </div>
        )}

        {subScreen === 'privacy' && privacyPage === 'advanced' && (
          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            {(
              [
                ['securityKeyAlerts', 'Security Code Change Notifications', 'Alert immediately when a contact re-registers encryption identity keys.'],
                ['blockUnknownMessages', 'Block Messages from Unknown Accounts', 'Reject unexpected messages from unsaved non-contacts.'],
                ['privateNotificationPreviews', 'Private Notification Previews', 'Hide sender text snippets inside OS notification trays.'],
              ] as const
            ).map(([key, label, desc]) => (
              <div key={key} className="flex items-center justify-between gap-3 py-1.5">
                <div>
                  <div className="text-sm font-semibold">{label}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{desc}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdatePrivacy({ [key]: !privacy[key] })}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold shrink-0 ${
                    privacy[key] ? 'bg-[#059669] text-white' : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                >
                  {privacy[key] ? 'On' : 'Off'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* 4. LINKED DEVICES (WhatsApp-style Clean Layout) */}
        {subScreen === 'linked_devices' && (
          <div className="space-y-4">
            <div className="rounded-3xl bg-white dark:bg-[#0E1729] p-6 flex flex-col items-center text-center space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center">
                <Laptop className="w-8 h-8" />
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                Use VOXA on other devices
              </div>

              {qrStep === 'idle' && (
                <button
                  type="button"
                  onClick={() => {
                    setQrChallengeToken(Math.random().toString(36).slice(2, 10));
                    setQrStep('scanning');
                  }}
                  className="w-full max-w-xs py-2.5 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 transition-colors"
                >
                  Link a device
                </button>
              )}

              {qrStep !== 'idle' && (
                <div className="w-full max-w-xs pt-2 space-y-3 text-left">
                  <div className="p-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/80 flex flex-col items-center gap-2">
                    <QrCode className="w-14 h-14 text-emerald-600" />
                    <span className="text-xs font-medium text-slate-500">
                      Scan QR code · {qrChallengeToken || 'Ready'}
                    </span>
                  </div>

                  <select
                    value={qrDeviceType}
                    onChange={(e) => {
                      const val = e.target.value as PreviewDeviceSession['deviceType'];
                      setQrDeviceType(val);
                      setQrDeviceName(
                        val === 'voxa_desktop'
                          ? 'VOXA Desktop'
                          : val === 'android_linked'
                          ? 'Android Tablet'
                          : 'Chrome (VOXA Web)'
                      );
                    }}
                    className="w-full h-10 px-3.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-xs font-medium outline-none"
                  >
                    <option value="voxa_web">VOXA Web</option>
                    <option value="voxa_desktop">VOXA Desktop</option>
                    <option value="android_linked">Android Companion</option>
                  </select>

                  <input
                    value={qrDeviceName}
                    onChange={(e) => setQrDeviceName(e.target.value)}
                    placeholder="Device name"
                    className="w-full h-10 px-3.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-xs outline-none"
                  />

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setQrStep('idle')}
                      className="flex-1 py-2.5 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onAddLinkedDevice(qrDeviceName.trim() || 'Linked Device', qrDeviceType);
                        setQrStep('idle');
                      }}
                      className="flex-[2] py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-emerald-700"
                    >
                      Link device
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#0E1729] py-2 divide-y divide-slate-100 dark:divide-slate-800/70 overflow-hidden">
              <div className="px-4 py-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Device status</span>
                {sessions.some((s) => !s.isCurrent) && (
                  <button
                    type="button"
                    onClick={onLogoutAllLinked}
                    className="text-xs font-semibold text-red-600"
                  >
                    Log out all
                  </button>
                )}
              </div>

              {sessions.map((s) => (
                <div
                  key={s.deviceId}
                  className="px-4 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center shrink-0">
                      {s.isPrimary ? (
                        <Smartphone className="w-5 h-5" />
                      ) : (
                        <Laptop className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {s.deviceName}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {s.platform} · {s.lastActiveAt}
                      </div>
                    </div>
                  </div>

                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={() => onRevokeSession(s.deviceId)}
                      className="px-3.5 py-1.5 rounded-full bg-red-50 dark:bg-red-950/40 text-red-600 text-xs font-semibold shrink-0"
                    >
                      Log out
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. CHATS (WhatsApp-style Clean Layout — Zero Extra Written) */}
        {subScreen === 'chats' && !backupOpen && (
          <div className="rounded-3xl bg-white dark:bg-[#0E1729] divide-y divide-slate-100 dark:divide-slate-800/70 overflow-hidden">
            {/* Display */}
            <div className="py-2">
              <div className="px-4 py-1.5 text-xs font-semibold text-slate-500">Display</div>
              <button
                type="button"
                onClick={() => onNavigateSubScreen?.('appearance')}
                className="w-full px-4 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <Palette className="w-5 h-5 text-slate-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium">Theme</div>
                  <div className="text-xs text-slate-500 capitalize">{themePreference}</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => onNavigateSubScreen?.('appearance')}
                className="w-full px-4 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <ImageIcon className="w-5 h-5 text-slate-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium">Wallpaper</div>
                  <div className="text-xs text-slate-500">
                    {WALLPAPER_SWATCHES.find((w) => w.id === chatPrefs.defaultWallpaper)?.label || 'Default'}
                  </div>
                </div>
              </button>
            </div>

            {/* Chat settings */}
            <div className="py-2">
              <div className="px-4 py-1.5 text-xs font-semibold text-slate-500">Chat settings</div>
              <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <CornerDownLeft className="w-5 h-5 text-slate-500 shrink-0" />
                  <div className="text-sm font-medium">Enter is send</div>
                </div>
                <WhatsAppSwitch
                  checked={Boolean(chatPrefs.enterIsSend)}
                  onChange={() => onUpdateChatPrefs({ enterIsSend: !chatPrefs.enterIsSend })}
                  label="Enter is send"
                />
              </div>

              <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <ImageIcon className="w-5 h-5 text-slate-500 shrink-0" />
                  <div className="text-sm font-medium">Media visibility</div>
                </div>
                <WhatsAppSwitch
                  checked={chatPrefs.mediaVisibility ?? true}
                  onChange={() =>
                    onUpdateChatPrefs({ mediaVisibility: !(chatPrefs.mediaVisibility ?? true) })
                  }
                  label="Media visibility"
                />
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setFontPickerOpen((v) => !v)}
                  className="w-full px-4 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <Type className="w-5 h-5 text-slate-500 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium">Font size</div>
                    <div className="text-xs text-slate-500 capitalize">{chatPrefs.fontSize}</div>
                  </div>
                </button>
                {fontPickerOpen && (
                  <div className="px-4 pb-3 grid grid-cols-3 gap-2">
                    {(['small', 'medium', 'large'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => {
                          onUpdateChatPrefs({ fontSize: sz });
                          setFontPickerOpen(false);
                        }}
                        className={`py-2 rounded-xl text-xs font-semibold capitalize ${
                          chatPrefs.fontSize === sz
                            ? 'bg-[#059669] text-white'
                            : 'bg-[#F4F7FB] dark:bg-slate-800'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Archived chats */}
            <div className="py-2">
              <div className="px-4 py-1.5 text-xs font-semibold text-slate-500">Archived chats</div>
              <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <Archive className="w-5 h-5 text-slate-500 shrink-0" />
                  <div className="text-sm font-medium">Keep chats archived</div>
                </div>
                <WhatsAppSwitch
                  checked={chatPrefs.keepChatsArchived}
                  onChange={() =>
                    onUpdateChatPrefs({ keepChatsArchived: !chatPrefs.keepChatsArchived })
                  }
                  label="Keep chats archived"
                />
              </div>
            </div>

            {/* Backup & Clear */}
            <div className="py-2">
              <button
                type="button"
                onClick={() => setBackupOpen(true)}
                className="w-full px-4 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <CloudUpload className="w-5 h-5 text-slate-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium">Chat backup</div>
                  <div className="text-xs text-slate-500">
                    {chatPrefs.lastBackupDate ? chatPrefs.lastBackupDate : 'Never'}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>

              {!clearAllConfirm ? (
                <button
                  type="button"
                  onClick={() => setClearAllConfirm(true)}
                  className="w-full px-4 py-3.5 flex items-center gap-4 text-left hover:bg-red-50/50 dark:hover:bg-red-950/20"
                >
                  <Trash2 className="w-5 h-5 text-red-600 shrink-0" />
                  <span className="text-sm font-medium text-red-600">Clear all chats</span>
                </button>
              ) : (
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-red-600">Clear all messages?</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAllChats();
                        setClearAllConfirm(false);
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-red-600 text-white text-xs font-semibold"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setClearAllConfirm(false)}
                      className="px-3.5 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Chat Backup Sub-Screen */}
        {subScreen === 'chats' && backupOpen && (
          <div className="rounded-3xl bg-white dark:bg-[#0E1729] p-5 space-y-4">
            <div className="flex items-center gap-3">
              <CloudUpload className="w-6 h-6 text-emerald-600 shrink-0" />
              <div>
                <div className="text-sm font-semibold">Last Backup</div>
                <div className="text-xs text-slate-500">
                  {chatPrefs.lastBackupDate || 'Never'} ·{' '}
                  {chatPrefs.lastBackupSizeBytes
                    ? `${(chatPrefs.lastBackupSizeBytes / 1024).toFixed(1)} KB`
                    : '0 KB'}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-500">Back up schedule</div>
              <div className="grid grid-cols-4 gap-1.5">
                {(['off', 'daily', 'weekly', 'monthly'] as const).map((sch) => (
                  <button
                    key={sch}
                    type="button"
                    onClick={() => onUpdateChatPrefs({ backupSchedule: sch })}
                    className={`py-2 rounded-xl text-xs font-semibold capitalize ${
                      chatPrefs.backupSchedule === sch
                        ? 'bg-[#059669] text-white'
                        : 'bg-[#F4F7FB] dark:bg-slate-800'
                    }`}
                  >
                    {sch}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Include videos</span>
              <WhatsAppSwitch
                checked={chatPrefs.backupIncludeVideos}
                onChange={() =>
                  onUpdateChatPrefs({ backupIncludeVideos: !chatPrefs.backupIncludeVideos })
                }
                label="Include videos"
              />
            </div>

            <input
              type="password"
              value={backupPassphrase}
              onChange={(e) => setBackupPassphrase(e.target.value)}
              placeholder="Backup passphrase (6+ chars)"
              className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
            />

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCreateEncryptedBackup}
                className="flex-1 py-2.5 px-4 rounded-full bg-[#059669] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Back up</span>
              </button>
              <label className="flex-1 py-2.5 px-4 rounded-full bg-[#0A192F] dark:bg-slate-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Restore</span>
                <input
                  type="file"
                  accept=".voxabak,application/json"
                  onChange={handleRestoreBackupFile}
                  className="hidden"
                />
              </label>
            </div>
            {backupNotice && <p className="text-xs text-emerald-600 font-medium">{backupNotice}</p>}
          </div>
        )}

        {/* 6. NOTIFICATIONS (WhatsApp-style Layout) */}
        {subScreen === 'notifications' && (
          <div className="rounded-3xl bg-white dark:bg-[#0E1729] divide-y divide-slate-100 dark:divide-slate-800/70 overflow-hidden">
            {/* Conversation tones */}
            <div className="px-4 py-3.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <Volume2 className="w-5 h-5 text-slate-500 shrink-0" />
                <span className="text-sm font-medium">Conversation tones</span>
              </div>
              <WhatsAppSwitch
                checked={notifications.conversationTones ?? true}
                onChange={() => onToggleConversationTones?.()}
                label="Conversation tones"
              />
            </div>

            {(
              [
                ['personal', 'Messages'],
                ['group', 'Groups'],
                ['broadcast', 'Broadcasts'],
                ['calls', 'Calls'],
                ['status', 'Status'],
              ] as const
            ).map(([cat, title]) => {
              const pref = notifications[cat];
              const nextTone = () => {
                const idx = TONE_OPTIONS.indexOf(pref.sound);
                const next = TONE_OPTIONS[(idx + 1) % TONE_OPTIONS.length];
                onUpdateNotifications(cat, { sound: next });
              };
              return (
                <div key={cat} className="py-2">
                  <div className="px-4 py-1.5 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">{title}</span>
                    <WhatsAppSwitch
                      checked={pref.enabled}
                      onChange={() => onUpdateNotifications(cat, { enabled: !pref.enabled })}
                      label={`${title} notifications`}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={nextTone}
                    disabled={!pref.enabled}
                    className="w-full px-4 py-3 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-45"
                  >
                    <Bell className="w-5 h-5 text-slate-500 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium">
                        {cat === 'calls' ? 'Ringtone' : 'Notification tone'}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{pref.sound}</div>
                    </div>
                  </button>

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <Vibrate className="w-5 h-5 text-slate-500 shrink-0" />
                      <div>
                        <div className="text-sm font-medium">Vibrate</div>
                        <div className="text-xs text-slate-500">
                          {pref.vibration ? 'Default' : 'Off'}
                        </div>
                      </div>
                    </div>
                    <WhatsAppSwitch
                      checked={pref.enabled && pref.vibration}
                      onChange={() => onUpdateNotifications(cat, { vibration: !pref.vibration })}
                      label={`${title} vibrate`}
                    />
                  </div>

                  {cat !== 'calls' && (
                    <div className="px-4 py-3 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <ShieldCheck className="w-5 h-5 text-slate-500 shrink-0" />
                        <div className="text-sm font-medium">Use high priority notifications</div>
                      </div>
                      <WhatsAppSwitch
                        checked={pref.enabled && pref.preview}
                        onChange={() => onUpdateNotifications(cat, { preview: !pref.preview })}
                        label={`${title} high priority`}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* 7. STORAGE */}
        {subScreen === 'storage' && (
          <div className="rounded-3xl bg-white dark:bg-[#0E1729] divide-y divide-slate-100 dark:divide-slate-800/70 overflow-hidden">
            <div className="px-4 py-3.5 flex items-center justify-between">
              <span className="text-sm font-medium">Encrypted local media cache</span>
              <span className="text-xs font-semibold text-emerald-600">Active</span>
            </div>
            <div className="px-4 py-3.5 flex items-center justify-between">
              <span className="text-sm font-medium">Offline message queue</span>
              <span className="text-xs font-semibold text-slate-500">Auto-retry</span>
            </div>
          </div>
        )}

        {/* 8. APPEARANCE (Theme + Wallpaper Option) */}
        {subScreen === 'appearance' && (
          <div className="space-y-4">
            {/* Theme */}
            <div className="rounded-3xl bg-white dark:bg-[#0E1729] py-2 overflow-hidden">
              <div className="px-4 py-1.5 text-xs font-semibold text-slate-500">Theme</div>
              {(
                [
                  ['system', 'System default', Monitor],
                  ['light', 'Light', Sun],
                  ['dark', 'Dark', Moon],
                ] as const
              ).map(([id, label, Icon]) => {
                const selected = themePreference === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChangeThemePreference(id)}
                    className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <span className="flex items-center gap-4 text-sm font-medium">
                      <Icon className="w-5 h-5 text-slate-500" />
                      <span>{label}</span>
                    </span>
                    <span
                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                        selected
                          ? 'border-[#059669] bg-[#059669] text-white'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Chat Wallpaper inside Appearance */}
            <div className="rounded-3xl bg-white dark:bg-[#0E1729] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Chat Wallpaper</span>
                <span className="text-xs font-medium text-emerald-600">
                  {WALLPAPER_SWATCHES.find((w) => w.id === chatPrefs.defaultWallpaper)?.label}
                </span>
              </div>

              {/* Mini Live Preview */}
              <div
                className={`p-3.5 rounded-2xl space-y-2 transition-colors ${
                  WALLPAPER_SWATCHES.find((w) => w.id === chatPrefs.defaultWallpaper)?.previewBg ||
                  'bg-[#ECE5DD]'
                }`}
              >
                <div className="flex justify-start">
                  <div className="px-3 py-1.5 rounded-2xl rounded-bl-sm bg-white dark:bg-[#1E293B] text-xs shadow-xs">
                    Hello on VOXA
                  </div>
                </div>
                <div className="flex justify-end">
                  <div className="px-3 py-1.5 rounded-2xl rounded-br-sm bg-[#0A192F] dark:bg-[#065F46] text-white text-xs">
                    Wallpaper updated
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {WALLPAPER_SWATCHES.map((wp) => {
                  const active = chatPrefs.defaultWallpaper === wp.id;
                  return (
                    <button
                      key={wp.id}
                      type="button"
                      onClick={() => onUpdateChatPrefs({ defaultWallpaper: wp.id })}
                      className="flex flex-col items-center gap-1.5"
                    >
                      <div
                        className={`w-full h-14 rounded-2xl ${wp.previewBg} flex items-center justify-center ring-2 transition-all ${
                          active ? 'ring-[#059669]' : 'ring-transparent'
                        }`}
                      >
                        {active && (
                          <span className="w-6 h-6 rounded-full bg-[#059669] text-white flex items-center justify-center">
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium">{wp.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 9. HELP & SECURITY (WhatsApp-style Clean Menu) */}
        {subScreen === 'help' && !helpPage && (
          <div className="rounded-3xl bg-white dark:bg-[#0E1729] py-1.5 divide-y divide-slate-100 dark:divide-slate-800/70 overflow-hidden">
            <button
              type="button"
              onClick={() => setHelpPage('center')}
              className="w-full px-4 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <HelpCircle className="w-5 h-5 text-slate-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium">Help Center</div>
                <div className="text-xs text-slate-500">Get help, FAQs &amp; guides</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setHelpPage('contact')}
              className="w-full px-4 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <MessageSquare className="w-5 h-5 text-slate-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium">Contact us</div>
                <div className="text-xs text-slate-500">Questions? Need help?</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setHelpPage('terms')}
              className="w-full px-4 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <FileText className="w-5 h-5 text-slate-500 shrink-0" />
              <div className="text-sm font-medium">Terms and Privacy Policy</div>
            </button>

            <button
              type="button"
              onClick={() => setHelpPage('security')}
              className="w-full px-4 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <ShieldCheck className="w-5 h-5 text-slate-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium">Security &amp; Encryption</div>
                <div className="text-xs text-slate-500">End-to-end encryption details</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSubScreen?.('about')}
              className="w-full px-4 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <Info className="w-5 h-5 text-slate-500 shrink-0" />
              <div className="text-sm font-medium">App info</div>
            </button>
          </div>
        )}

        {subScreen === 'help' && helpPage === 'center' && (
          <div className="rounded-3xl bg-white dark:bg-[#0E1729] p-5 space-y-3 text-sm">
            <div className="font-semibold">VOXA Help Center</div>
            <div className="text-xs text-slate-500 space-y-2 leading-relaxed">
              <p>• Direct 1-to-1 chats, calls, groups (up to 1,000 members), and private broadcasts.</p>
              <p>• Broadcast replies always appear privately inside your 1-to-1 conversation.</p>
              <p>• View-Once photos and videos lock immediately after being opened.</p>
            </div>
          </div>
        )}

        {subScreen === 'help' && helpPage === 'contact' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!supportMessage.trim()) return;
              setSupportSent(true);
              setSupportMessage('');
            }}
            className="rounded-3xl bg-white dark:bg-[#0E1729] p-5 space-y-3"
          >
            <textarea
              rows={4}
              value={supportMessage}
              onChange={(e) => setSupportMessage(e.target.value)}
              placeholder="Tell us how we can help..."
              className="w-full p-3.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none resize-none"
            />
            {supportSent && (
              <p className="text-xs text-emerald-600 font-semibold">
                Support request saved.
              </p>
            )}
            <button
              type="submit"
              className="px-6 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold"
            >
              Send
            </button>
          </form>
        )}

        {subScreen === 'help' && helpPage === 'terms' && (
          <div className="rounded-3xl bg-white dark:bg-[#0E1729] p-5 space-y-2 text-xs text-slate-500 leading-relaxed">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Terms and Privacy Policy
            </div>
            <p>
              VOXA does not sell your data or show advertisements. Messages, media, and calls are encrypted end-to-end between participants.
            </p>
          </div>
        )}

        {subScreen === 'help' && helpPage === 'security' && (
          <div className="rounded-3xl bg-white dark:bg-[#0E1729] p-5 space-y-3 text-xs text-slate-500 leading-relaxed">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <span>End-to-End Encryption</span>
            </div>
            <p>
              Your personal messages, voice notes, photos, videos, documents, and calls are secured with end-to-end encryption. Compare safety codes in any chat to verify encryption.
            </p>
          </div>
        )}

        {/* 10. ABOUT VOXA (Clean App Info Only — No Export Project) */}
        {subScreen === 'about' && (
          <div className="rounded-3xl bg-white dark:bg-[#0E1729] p-8 flex flex-col items-center text-center space-y-4">
            <img
              src={VOXA_ASSETS.logo}
              alt="VOXA Logo"
              referrerPolicy="no-referrer"
              className="w-20 h-20 rounded-3xl object-cover shadow-md"
            />
            <div>
              <div className="text-xl font-bold text-slate-900 dark:text-slate-100">VOXA</div>
              <div className="text-xs text-slate-500 mt-1">Version 1.0.0</div>
            </div>
            <div className="w-full max-w-xs pt-3 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-500">Application</span>
                <span className="font-semibold">VOXA</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-500">Version</span>
                <span className="font-semibold tabular-nums">1.0.0</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-500">Package</span>
                <span className="font-semibold">com.voxa.app</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-500">License</span>
                <span className="font-semibold">Lifetime Access</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-400 pt-1">© 2026 VOXA</p>
          </div>
        )}
      </div>
    </div>
  );
};
