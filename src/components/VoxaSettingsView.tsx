import React from 'react';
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
} from 'lucide-react';
import { INITIAL_USER_PROFILE } from '../data/previewData';

export type SettingsSubScreen =
  | 'edit_profile'
  | 'account'
  | 'privacy'
  | 'linked_devices'
  | 'chats'
  | 'notifications'
  | 'broadcasts'
  | 'storage'
  | 'appearance'
  | 'help'
  | 'about';

interface Props {
  profile: typeof INITIAL_USER_PROFILE;
  broadcastCount: number;
  linkedDeviceCount: number;
  activeSubScreen: SettingsSubScreen | null;
  onSelectSubScreen: (sub: SettingsSubScreen) => void;
  onLogout: () => void;
}

export const VoxaSettingsView: React.FC<Props> = ({
  profile,
  broadcastCount,
  linkedDeviceCount,
  activeSubScreen,
  onSelectSubScreen,
  onLogout,
}) => {
  const menuItems: Array<{
    id: SettingsSubScreen;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'account',
      label: 'Account',
      subtitle: 'Username, phone, email, password, 2-step PIN, passkeys',
      icon: <KeyRound className="w-5 h-5 text-emerald-600" />,
    },
    {
      id: 'privacy',
      label: 'Privacy',
      subtitle: 'Last seen, status, profile photo, calls, timer, app lock',
      icon: <Lock className="w-5 h-5 text-emerald-600" />,
    },
    {
      id: 'linked_devices',
      label: 'Linked Devices',
      subtitle:
        linkedDeviceCount > 1
          ? `${linkedDeviceCount - 1} linked device${linkedDeviceCount === 2 ? '' : 's'}`
          : 'Link a device',
      icon: <Laptop className="w-5 h-5 text-emerald-600" />,
    },
    {
      id: 'chats',
      label: 'Chats',
      subtitle: 'Theme, wallpapers, chat history',
      icon: <MessageSquare className="w-5 h-5 text-emerald-600" />,
    },
    {
      id: 'notifications',
      label: 'Notifications',
      subtitle: 'Message, group & call tones',
      icon: <Bell className="w-5 h-5 text-emerald-600" />,
    },
    {
      id: 'broadcasts',
      label: 'Broadcasts',
      subtitle:
        broadcastCount > 0
          ? `${broadcastCount} broadcast list${broadcastCount === 1 ? '' : 's'}`
          : 'Private updates to contacts',
      icon: <Megaphone className="w-5 h-5 text-emerald-600" />,
    },
    {
      id: 'storage',
      label: 'Storage & Data',
      subtitle: 'Network usage, media auto-download',
      icon: <Database className="w-5 h-5 text-emerald-600" />,
    },
    {
      id: 'appearance',
      label: 'Appearance',
      subtitle: 'Theme, chat wallpaper',
      icon: <Palette className="w-5 h-5 text-emerald-600" />,
    },
    {
      id: 'help',
      label: 'Help & Support',
      subtitle: 'Help center, contact us, privacy policy',
      icon: <HelpCircle className="w-5 h-5 text-emerald-600" />,
    },
    {
      id: 'about',
      label: 'About VOXA',
      subtitle: 'Version 1.0.0',
      icon: <Info className="w-5 h-5 text-emerald-600" />,
    },
  ];

  return (
    <div className="pb-8">
      {/* 1. User Profile */}
      <div className="px-3 pt-1 pb-3">
        <button
          type="button"
          onClick={() => onSelectSubScreen('edit_profile')}
          className={`w-full p-3.5 rounded-3xl flex items-center gap-3.5 text-left transition-colors ${
            activeSubScreen === 'edit_profile'
              ? 'bg-emerald-50/90 dark:bg-emerald-950/40'
              : 'bg-[#F4F7FB] dark:bg-slate-900/70 hover:bg-slate-100 dark:hover:bg-slate-800/60'
          }`}
        >
          <div className="w-14 h-14 rounded-full bg-[#0A192F] text-white flex items-center justify-center text-xl font-bold shrink-0 overflow-hidden">
            {profile.avatarUrl ? (
              <img src={profile.avatarUrl} alt={profile.fullName} className="w-full h-full object-cover" />
            ) : (
              (profile.fullName || 'V').slice(0, 1).toUpperCase()
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {profile.fullName}
            </div>
            <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              @{profile.username}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{profile.bio}</p>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
      </div>

      {/* 2..11 Settings Menu in Requested Order */}
      <div className="px-2 space-y-0.5">
        {menuItems.map((item) => {
          const active = activeSubScreen === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSubScreen(item.id)}
              className={`w-full flex items-center gap-3.5 px-3 py-3 rounded-2xl text-left transition-colors ${
                active
                  ? 'bg-emerald-50/85 dark:bg-emerald-950/40'
                  : 'hover:bg-slate-100/75 dark:hover:bg-slate-800/45'
              }`}
            >
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center shrink-0">
                {item.icon}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">
                  {item.label}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {item.subtitle}
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          );
        })}

        {/* 12. Logout */}
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-3.5 px-3 py-3 rounded-2xl text-left hover:bg-red-50/60 dark:hover:bg-red-950/25 transition-colors"
        >
          <div className="w-10 h-10 rounded-2xl bg-red-50 dark:bg-red-950/50 flex items-center justify-center shrink-0">
            <LogOut className="w-5 h-5 text-red-600 dark:text-red-400" />
          </div>
          <div className="flex-1">
            <div className="text-[14px] font-semibold text-red-600 dark:text-red-400">Logout</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              View splash &amp; WhatsApp OTP sign in
            </div>
          </div>
        </button>
      </div>
    </div>
  );
};
