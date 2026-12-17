import { useEffect, useState } from 'react';
import {
  Megaphone,
  MessageSquare,
  Phone,
  Plus,
  Radio,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import {
  deriveSafetyCode,
  DisappearingTtl,
  generateRandomHex,
  INITIAL_BROADCASTS,
  INITIAL_CALLS,
  INITIAL_CHAT_PREFERENCES,
  INITIAL_CHATS,
  INITIAL_CONTACTS,
  INITIAL_DEVICE_SESSIONS,
  INITIAL_NOTIFICATION_SETTINGS,
  INITIAL_PRIVACY_SETTINGS,
  INITIAL_STATUSES,
  INITIAL_USER_PROFILE,
  PreviewBroadcastList,
  PreviewBroadcastMessage,
  PreviewChat,
  PreviewChatPreferences,
  PreviewContact,
  PreviewDeviceSession,
  PreviewMessage,
  PreviewNotificationSettings,
  PreviewPasskey,
  PreviewPrivacySettings,
  PreviewStatus,
  VOXA_ASSETS,
} from './data/previewData';
import { VoxaChatsView } from './components/VoxaChatsView';
import { VoxaGroupsView } from './components/VoxaGroupsView';
import { ContactPickerMode, VoxaContactPickerView } from './components/VoxaContactPickerView';
import { VoxaChatRoom } from './components/VoxaChatRoom';
import { VoxaCallsView } from './components/VoxaCallsView';
import { VoxaStatusView } from './components/VoxaStatusView';
import { VoxaBroadcastsView } from './components/VoxaBroadcastsView';
import { SettingsSubScreen, VoxaSettingsView } from './components/VoxaSettingsView';
import { VoxaSettingsSubScreens } from './components/VoxaSettingsSubScreens';
import {
  BroadcastDetailPane,
  FingerprintLockOverlay,
  StatusViewerPane,
  VideoCallDesignPreviewModal,
  VoxaAuthFlow,
} from './components/VoxaOverlays';

type BottomTab = 'chats' | 'status' | 'broadcasts' | 'groups' | 'calls' | 'settings';

export default function App() {
  const [themePreference, setThemePreference] = useState<'system' | 'light' | 'dark'>('system');
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
  );
  const [loggedOut, setLoggedOut] = useState(false);
  const [isLocked, setIsLocked] = useState(false);

  // Separated 6-Tab Architecture: Chats | Status | Broadcasts | Groups | Calls | Settings
  const [activeTab, setActiveTab] = useState<BottomTab>('chats');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showArchivedChats, setShowArchivedChats] = useState(false);
  const [showArchivedGroups, setShowArchivedGroups] = useState(false);

  // Full-Page Registered Contact Picker (Chats, Groups, Calls) & Broadcast Trigger
  const [contactPickerMode, setContactPickerMode] = useState<ContactPickerMode | null>(null);
  const [broadcastCreateTrigger, setBroadcastCreateTrigger] = useState(0);

  // Zero-Sample-Data State
  const [localIdentityKey] = useState<string>(() => generateRandomHex(32));
  const [profile, setProfile] = useState(INITIAL_USER_PROFILE);
  const [chats, setChats] = useState<PreviewChat[]>(INITIAL_CHATS);
  const [contacts, setContacts] = useState<PreviewContact[]>(INITIAL_CONTACTS);
  const [calls, setCalls] = useState(INITIAL_CALLS);
  const [statuses, setStatuses] = useState<PreviewStatus[]>(INITIAL_STATUSES);
  const [broadcasts, setBroadcasts] = useState<PreviewBroadcastList[]>(INITIAL_BROADCASTS);
  const [sessions, setSessions] = useState<PreviewDeviceSession[]>(INITIAL_DEVICE_SESSIONS);
  const [passkeys, setPasskeys] = useState<PreviewPasskey[]>([]);
  const [privacy, setPrivacy] = useState<PreviewPrivacySettings>(INITIAL_PRIVACY_SETTINGS);
  const [notifications, setNotifications] = useState<PreviewNotificationSettings>(
    INITIAL_NOTIFICATION_SETTINGS
  );
  const [chatPrefs, setChatPrefs] = useState<PreviewChatPreferences>(INITIAL_CHAT_PREFERENCES);

  // Active Panes & Modals
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [selectedBroadcastId, setSelectedBroadcastId] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<PreviewStatus | null>(null);
  const [settingsSubScreen, setSettingsSubScreen] = useState<SettingsSubScreen>('appearance');
  const [inSettingsBroadcasts, setInSettingsBroadcasts] = useState(false);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const [callPreviewModal, setCallPreviewModal] = useState<{
    peerName?: string;
    callType?: 'audio' | 'video';
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const effectiveDark =
    themePreference === 'dark' || (themePreference === 'system' && systemDark);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', effectiveDark);
  }, [effectiveDark]);

  if (loggedOut) {
    return <VoxaAuthFlow onEnterApp={() => setLoggedOut(false)} />;
  }

  const personalChats = chats.filter((c) => c.type === 'direct');
  const groupChats = chats.filter((c) => c.type === 'group');
  const totalUnreadChats = personalChats
    .filter((c) => !c.archived)
    .reduce((sum, c) => sum + c.unreadCount, 0);
  const totalUnreadGroups = groupChats
    .filter((c) => !c.archived)
    .reduce((sum, c) => sum + c.unreadCount, 0);

  const selectedChat = chats.find((c) => c.id === selectedChatId) || null;
  const selectedBroadcast = broadcasts.find((b) => b.id === selectedBroadcastId) || null;

  const handleAddContact = (name: string, phone: string): PreviewContact => {
    const existing = contacts.find((c) => c.phone === phone);
    if (existing) return existing;
    const created: PreviewContact = {
      id: `ct_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      username: name.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'contact',
      phone,
      isRegistered: true,
      consentStatus: 'opted_in',
    };
    setContacts((prev) => [...prev, created]);
    return created;
  };

  const handleSelectChat = (chat: PreviewChat) => {
    setSelectedChatId(chat.id);
    setChats((prev) => prev.map((c) => (c.id === chat.id ? { ...c, unreadCount: 0 } : c)));
    setMobileDetailOpen(true);
  };

  const ttlToLabel = (ttl?: DisappearingTtl) =>
    ttl === '24h' ? '24h' : ttl === '7d' ? '7d' : ttl === '30d' ? '30d' : ttl === '90d' ? '90d' : null;

  const handleSendMessage = (
    chatId: string,
    body: string,
    type: PreviewMessage['type'] = 'text',
    replyTo?: PreviewMessage | null,
    options?: { isViewOnce?: boolean; attachmentName?: string; mediaPreviewUrl?: string }
  ) => {
    const targetChat = chats.find((c) => c.id === chatId);
    const ttlLabel = ttlToLabel(targetChat?.disappearingTtl);
    const previewBody = options?.isViewOnce ? `1× View-Once ${type}` : body;

    const newMsg: PreviewMessage = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      senderId: 'me',
      type,
      body,
      attachmentName:
        options?.attachmentName || (type === 'document' || type === 'image' ? body : undefined),
      mediaPreviewUrl: options?.mediaPreviewUrl,
      isViewOnce: Boolean(options?.isViewOnce),
      viewOnceOpened: false,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: 'sent',
      replyTo: replyTo ? { id: replyTo.id, body: replyTo.body } : null,
      expiresAtLabel: ttlLabel,
    };

    setChats((prev) =>
      prev.map((c) =>
        c.id === chatId
          ? {
              ...c,
              archived: chatPrefs.keepChatsArchived ? c.archived : false,
              lastMessage: previewBody,
              lastTimestamp: newMsg.timestamp,
              messages: [...c.messages, newMsg],
            }
          : c
      )
    );
  };

  const handleDeleteMessage = (chatId: string, msgId: string, scope: 'me' | 'everyone') => {
    setChats((prev) =>
      prev.map((c) => {
        if (c.id !== chatId) return c;
        const nextMessages =
          scope === 'everyone'
            ? c.messages.map((m) =>
                m.id === msgId
                  ? {
                      ...m,
                      deletedForEveryone: true,
                      body: 'This message was deleted',
                      attachmentName: undefined,
                      mediaPreviewUrl: undefined,
                    }
                  : m
              )
            : c.messages.filter((m) => m.id !== msgId);
        const last = nextMessages[nextMessages.length - 1];
        return {
          ...c,
          messages: nextMessages,
          lastMessage: last ? (last.deletedForEveryone ? 'This message was deleted' : last.body) : '',
        };
      })
    );
  };

  const handleOpenViewOnce = (chatId: string, msgId: string) => {
    setChats((prev) =>
      prev.map((c) =>
        c.id === chatId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === msgId ? { ...m, viewOnceOpened: true, mediaPreviewUrl: undefined } : m
              ),
            }
          : c
      )
    );
  };

  const handleRetryMessage = (chatId: string, msgId: string) => {
    setChats((prev) =>
      prev.map((c) =>
        c.id === chatId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === msgId ? { ...m, status: 'sent' } : m
              ),
            }
          : c
      )
    );
  };

  const handleVerifySafetySession = async (chatId: string) => {
    const peerPub = generateRandomHex(32);
    const code = await deriveSafetyCode(localIdentityKey, peerPub);
    setChats((prev) =>
      prev.map((c) =>
        c.id === chatId
          ? { ...c, e2eeVerified: true, peerIdentityPubHex: peerPub, safetyCode: code }
          : c
      )
    );
  };

  const handleStartDirectChat = (contact: PreviewContact) => {
    const existing = chats.find((c) => c.type === 'direct' && c.title === contact.name);
    if (existing) {
      setSelectedChatId(existing.id);
    } else {
      const created: PreviewChat = {
        id: `chat_${Date.now()}`,
        type: 'direct',
        title: contact.name,
        subtitle: contact.phone,
        username: contact.username,
        pinned: false,
        unreadCount: 0,
        lastMessage: '',
        lastTimestamp: 'Now',
        disappearingTtl: privacy.defaultMessageTimer,
        e2eeVerified: false,
        messages: [],
      };
      setChats((prev) => [created, ...prev]);
      setSelectedChatId(created.id);
    }
    setActiveTab('chats');
    setContactPickerMode(null);
    setMobileDetailOpen(true);
  };

  const handleCreateGroupWithContacts = (
    name: string,
    adminsOnly: boolean,
    pickedMembers: PreviewContact[]
  ) => {
    const memberTotal = Math.min(1000, 1 + pickedMembers.length);
    const created: PreviewChat = {
      id: `grp_${Date.now()}`,
      type: 'group',
      title: name,
      subtitle: `${memberTotal} / 1,000 members`,
      pinned: false,
      unreadCount: 0,
      lastMessage: 'Group created',
      lastTimestamp: 'Now',
      memberCount: memberTotal,
      members: [
        { id: 'me', name: profile.fullName, role: 'owner' },
        ...pickedMembers.map((m) => ({ id: m.id, name: m.name, role: 'member' as const })),
      ],
      adminsOnly,
      disappearingTtl: 'off',
      e2eeVerified: true,
      messages: [],
    };
    setChats((prev) => [created, ...prev]);
    setSelectedChatId(created.id);
    setActiveTab('groups');
    setContactPickerMode(null);
    setMobileDetailOpen(true);
  };

  const handleCreateBroadcast = (name: string, recipients: PreviewContact[]) => {
    const deduped = Array.from(new Map(recipients.map((r) => [r.phone, r])).values()).filter(
      (r) => r.isRegistered !== false && !r.blocked && r.consentStatus !== 'unsubscribed'
    );
    const created: PreviewBroadcastList = {
      id: `bc_${Date.now()}`,
      name,
      recipients: deduped,
      createdAt: new Date().toLocaleDateString(),
      lastMessagePreview: 'No messages sent yet',
      lastSentAt: 'New',
      messages: [],
    };
    setBroadcasts((prev) => [created, ...prev]);
    setSelectedBroadcastId(created.id);
    setMobileDetailOpen(true);
  };

  const handleSendBroadcastMessage = (
    listId: string,
    body: string,
    type: PreviewBroadcastMessage['type'],
    attachmentName?: string
  ) => {
    const list = broadcasts.find((b) => b.id === listId);
    if (!list) return;
    const eligibleRecipients = list.recipients.filter(
      (r) => r.isRegistered !== false && !r.blocked && r.consentStatus !== 'unsubscribed'
    );
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const newBcMsg: PreviewBroadcastMessage = {
      id: `bcm_${Date.now()}`,
      type,
      body,
      attachmentName,
      timestamp: nowLabel,
      deliveredCount: eligibleRecipients.length,
    };

    setBroadcasts((prev) =>
      prev.map((b) =>
        b.id === listId
          ? {
              ...b,
              lastMessagePreview: body,
              lastSentAt: nowLabel,
              messages: [...b.messages, newBcMsg],
            }
          : b
      )
    );

    setChats((prev) => {
      const updated = [...prev];
      for (const r of eligibleRecipients) {
        const idx = updated.findIndex((c) => c.type === 'direct' && c.title === r.name);
        const privateMsg: PreviewMessage = {
          id: `m_bc_${Date.now()}_${r.id}`,
          senderId: 'me',
          type: type === 'pdf' ? 'document' : type === 'photo' ? 'image' : type,
          body,
          attachmentName,
          timestamp: nowLabel,
          status: 'delivered',
        };
        if (idx >= 0) {
          updated[idx] = {
            ...updated[idx],
            lastMessage: body,
            lastTimestamp: nowLabel,
            messages: [...updated[idx].messages, privateMsg],
          };
        } else {
          updated.unshift({
            id: `chat_bc_${r.id}`,
            type: 'direct',
            title: r.name,
            subtitle: r.phone,
            username: r.username,
            pinned: false,
            unreadCount: 0,
            lastMessage: body,
            lastTimestamp: nowLabel,
            disappearingTtl: privacy.defaultMessageTimer,
            e2eeVerified: false,
            messages: [privateMsg],
          });
        }
      }
      return updated;
    });
  };

  const handleHeaderPlus = () => {
    if (activeTab === 'groups') {
      setContactPickerMode('create_group');
    } else if (activeTab === 'calls') {
      setContactPickerMode('start_call');
    } else if (activeTab === 'broadcasts' || (activeTab === 'settings' && inSettingsBroadcasts)) {
      setContactPickerMode(null);
      setBroadcastCreateTrigger((n) => n + 1);
    } else {
      setContactPickerMode('direct_chat');
    }
  };

  const pageTitleMap: Record<BottomTab, string> = {
    chats: 'Chats',
    status: 'Status',
    broadcasts: 'Broadcasts',
    groups: 'Groups',
    calls: 'Calls',
    settings: inSettingsBroadcasts ? 'Broadcasts' : 'Settings',
  };

  const isBroadcastContext =
    activeTab === 'broadcasts' || (activeTab === 'settings' && inSettingsBroadcasts);
  const showSearchInput =
    searchOpen && !contactPickerMode && (activeTab === 'chats' || activeTab === 'groups' || activeTab === 'calls');

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#F4F7FB] dark:bg-[#08101E] text-slate-900 dark:text-slate-100">
      {isLocked && <FingerprintLockOverlay onUnlock={() => setIsLocked(false)} />}

      {/* Left Mobile Column */}
      <aside
        className={`${
          mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } w-full md:w-[390px] lg:w-[420px] h-full flex-col bg-white dark:bg-[#0B121F] shrink-0`}
      >
        {contactPickerMode ? (
          <VoxaContactPickerView
            mode={contactPickerMode}
            contacts={contacts}
            onBack={() => setContactPickerMode(null)}
            onAddRegisteredContact={handleAddContact}
            onSelectDirectChat={handleStartDirectChat}
            onCreateGroupWithContacts={handleCreateGroupWithContacts}
            onStartCall={(peerName, callType) => {
              setContactPickerMode(null);
              setCallPreviewModal({ peerName, callType });
            }}
            onSwitchToGroupMode={() => setContactPickerMode('create_group')}
            onGoToBroadcastSelect={() => {
              setContactPickerMode(null);
              setActiveTab('broadcasts');
              setBroadcastCreateTrigger((n) => n + 1);
            }}
          />
        ) : (
          <>
            {/* Clean Header: VOXA Logo Left, + Button Opposite Right (No Moon Toggle, No Extra Sub-Lines) */}
            <header className="px-4 pt-4 pb-2 bg-white dark:bg-[#0B121F] shrink-0">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={VOXA_ASSETS.logo}
                    alt="VOXA"
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-xl object-cover shrink-0"
                  />
                  <span className="text-sm font-bold tracking-wider text-slate-900 dark:text-slate-100">
                    VOXA
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {(activeTab === 'chats' || activeTab === 'groups' || activeTab === 'calls') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchOpen((v) => !v);
                        if (searchOpen) setSearchQuery('');
                      }}
                      aria-label="Search"
                      className="w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      {searchOpen ? <X className="w-4.5 h-4.5" /> : <Search className="w-4.5 h-4.5" />}
                    </button>
                  )}

                  {activeTab !== 'settings' && activeTab !== 'status' && (
                    <button
                      type="button"
                      onClick={handleHeaderPlus}
                      aria-label="New action"
                      className="w-9 h-9 rounded-full bg-[#059669] text-white flex items-center justify-center hover:bg-emerald-700 transition-colors"
                    >
                      <Plus className="w-5 h-5" />
                    </button>
                  )}
                </div>
              </div>

              {activeTab !== 'status' && <h1 className="text-[22px] font-bold tracking-tight text-slate-900 dark:text-slate-100 mt-1.5">
                {pageTitleMap[activeTab]}
              </h1>}
            </header>

            {showSearchInput && (
              <div className="px-4 pb-2.5 shrink-0">
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${activeTab}...`}
                  className="w-full h-10 px-4 rounded-full bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-emerald-600/35"
                />
              </div>
            )}

            <div className="flex-1 overflow-y-auto">
              {activeTab === 'chats' && (
                <VoxaChatsView
                  chats={chats}
                  selectedChatId={selectedChatId}
                  searchQuery={searchQuery}
                  showArchived={showArchivedChats}
                  onToggleShowArchived={() => setShowArchivedChats((v) => !v)}
                  onSelectChat={handleSelectChat}
                  onNewChat={() => setContactPickerMode('direct_chat')}
                  onBatchArchive={(ids) =>
                    setChats((prev) =>
                      prev.map((c) => (ids.includes(c.id) ? { ...c, archived: true } : c))
                    )
                  }
                  onBatchDelete={(ids) => {
                    setChats((prev) => prev.filter((c) => !ids.includes(c.id)));
                    if (selectedChatId && ids.includes(selectedChatId)) setSelectedChatId(null);
                  }}
                />
              )}

              {activeTab === 'status' && (
                <VoxaStatusView
                  userName={profile.fullName}
                  userAvatar={profile.avatarUrl}
                  statuses={statuses}
                  contacts={contacts}
                  statusScope={privacy.statusScope}
                  statusExceptions={privacy.statusExceptions}
                  onUpdateStatusPrivacy={(scope, exceptions) =>
                    setPrivacy((p) => ({
                      ...p,
                      statusScope: scope,
                      statusExceptions: exceptions,
                    }))
                  }
                  onAddStatus={(st) => {
                    setStatuses((prev) => [st, ...prev]);
                    setSelectedStatus(st);
                    setMobileDetailOpen(true);
                  }}
                  selectedStatus={selectedStatus}
                  onSelectStatus={(st) => {
                    setSelectedStatus(st);
                    if (st) {
                      setStatuses((prev) =>
                        prev.map((item) => (item.id === st.id ? { ...item, viewed: true } : item))
                      );
                      setMobileDetailOpen(true);
                    }
                  }}
                />
              )}

              {activeTab === 'broadcasts' && (
                <VoxaBroadcastsView
                  lists={broadcasts}
                  contacts={contacts}
                  selectedListId={selectedBroadcastId}
                  externalCreateTrigger={broadcastCreateTrigger}
                  onSelectList={(list) => {
                    setSelectedBroadcastId(list.id);
                    setMobileDetailOpen(true);
                  }}
                  onAddContact={handleAddContact}
                  onCreateList={handleCreateBroadcast}
                />
              )}

              {activeTab === 'groups' && (
                <VoxaGroupsView
                  groups={groupChats}
                  selectedChatId={selectedChatId}
                  searchQuery={searchQuery}
                  showArchived={showArchivedGroups}
                  onToggleShowArchived={() => setShowArchivedGroups((v) => !v)}
                  onSelectChat={handleSelectChat}
                  onNewGroup={() => setContactPickerMode('create_group')}
                  onBatchArchive={(ids) =>
                    setChats((prev) =>
                      prev.map((c) => (ids.includes(c.id) ? { ...c, archived: true } : c))
                    )
                  }
                  onBatchDelete={(ids) => {
                    setChats((prev) => prev.filter((c) => !ids.includes(c.id)));
                    if (selectedChatId && ids.includes(selectedChatId)) setSelectedChatId(null);
                  }}
                />
              )}

              {activeTab === 'calls' && (
                <VoxaCallsView
                  calls={calls}
                  searchQuery={searchQuery}
                  onStartCall={(peerName, callType) =>
                    setCallPreviewModal({ peerName, callType })
                  }
                  onOpenCallPreview={() => setCallPreviewModal({ callType: 'video' })}
                  onDeleteCalls={(ids) =>
                    setCalls((prev) => prev.filter((c) => !ids.includes(c.id)))
                  }
                />
              )}

              {activeTab === 'settings' && !inSettingsBroadcasts && (
                <VoxaSettingsView
                  profile={profile}
                  broadcastCount={broadcasts.length}
                  linkedDeviceCount={sessions.length}
                  activeSubScreen={settingsSubScreen}
                  onSelectSubScreen={(sub) => {
                    setSettingsSubScreen(sub);
                    if (sub === 'broadcasts') {
                      setInSettingsBroadcasts(true);
                      if (selectedBroadcastId) setMobileDetailOpen(true);
                    } else {
                      setMobileDetailOpen(true);
                    }
                  }}
                  onLogout={() => setLoggedOut(true)}
                />
              )}

              {activeTab === 'settings' && inSettingsBroadcasts && (
                <VoxaBroadcastsView
                  lists={broadcasts}
                  contacts={contacts}
                  selectedListId={selectedBroadcastId}
                  showBackToSettings
                  externalCreateTrigger={broadcastCreateTrigger}
                  onBackToSettings={() => {
                    setInSettingsBroadcasts(false);
                    setMobileDetailOpen(false);
                  }}
                  onSelectList={(list) => {
                    setSelectedBroadcastId(list.id);
                    setSettingsSubScreen('broadcasts');
                    setMobileDetailOpen(true);
                  }}
                  onAddContact={handleAddContact}
                  onCreateList={handleCreateBroadcast}
                />
              )}
            </div>

            {/* 6-Tab Bottom Bar */}
            <nav
              aria-label="Primary VOXA Navigation"
              className="h-16 bg-white dark:bg-[#0B121F] grid grid-cols-6 items-center shrink-0"
            >
              {(
                [
                  { id: 'chats', label: 'Chats', icon: MessageSquare, badge: totalUnreadChats },
                  { id: 'status', label: 'Status', icon: Radio, badge: 0 },
                  { id: 'broadcasts', label: 'Broadcasts', icon: Megaphone, badge: 0 },
                  { id: 'groups', label: 'Groups', icon: Users, badge: totalUnreadGroups },
                  { id: 'calls', label: 'Calls', icon: Phone, badge: 0 },
                  { id: 'settings', label: 'Settings', icon: Settings, badge: 0 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      setContactPickerMode(null);
                      setMobileDetailOpen(false);
                      if (tab.id !== 'settings') setInSettingsBroadcasts(false);
                      if (tab.id !== 'status') setSelectedStatus(null);
                    }}
                    className={`relative h-full flex flex-col items-center justify-center gap-1 transition-colors ${
                      active
                        ? 'text-[#059669] dark:text-[#10B981]'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <div
                      className={`px-2.5 py-1 rounded-full transition-colors ${
                        active ? 'bg-emerald-50 dark:bg-emerald-950/60' : ''
                      }`}
                    >
                      <Icon className="w-[18px] h-[18px]" />
                    </div>
                    <span className="text-[10px] font-semibold leading-none">{tab.label}</span>
                    {tab.badge > 0 && (
                      <span className="absolute top-1.5 right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#059669] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </>
        )}
      </aside>

      {/* Right Detail Pane */}
      <main
        className={`${
          mobileDetailOpen ? 'flex' : 'hidden md:flex'
        } flex-1 h-full flex-col min-w-0`}
      >
        {activeTab === 'status' && selectedStatus ? (
          <StatusViewerPane
            status={selectedStatus}
            onClose={() => {
              setSelectedStatus(null);
              setMobileDetailOpen(false);
            }}
          />
        ) : isBroadcastContext && selectedBroadcast ? (
          <BroadcastDetailPane
            list={selectedBroadcast}
            allContacts={contacts.filter((c) => c.isRegistered !== false)}
            onSendBroadcastMessage={handleSendBroadcastMessage}
            onRenameBroadcast={(listId, nextName) =>
              setBroadcasts((prev) =>
                prev.map((b) => (b.id === listId ? { ...b, name: nextName } : b))
              )
            }
            onAddRecipients={(listId, newOnes) =>
              setBroadcasts((prev) =>
                prev.map((b) => {
                  if (b.id !== listId) return b;
                  const map = new Map(b.recipients.map((r) => [r.phone, r]));
                  for (const n of newOnes) {
                    if (n.isRegistered !== false && !n.blocked && n.consentStatus !== 'unsubscribed') {
                      map.set(n.phone, n);
                    }
                  }
                  return { ...b, recipients: Array.from(map.values()) };
                })
              )
            }
            onRemoveRecipient={(listId, contactId) =>
              setBroadcasts((prev) =>
                prev.map((b) =>
                  b.id === listId
                    ? { ...b, recipients: b.recipients.filter((r) => r.id !== contactId) }
                    : b
                )
              )
            }
            onDeleteBroadcast={(listId) => {
              setBroadcasts((prev) => prev.filter((b) => b.id !== listId));
              setSelectedBroadcastId(null);
              setMobileDetailOpen(false);
            }}
            onAddContact={handleAddContact}
            onBackMobile={() => setMobileDetailOpen(false)}
          />
        ) : activeTab === 'settings' && !inSettingsBroadcasts ? (
          <VoxaSettingsSubScreens
            subScreen={settingsSubScreen}
            profile={profile}
            themePreference={themePreference}
            privacy={privacy}
            notifications={notifications}
            chatPrefs={chatPrefs}
            sessions={sessions}
            passkeys={passkeys}
            contacts={contacts}
            chats={chats}
            onChangeThemePreference={setThemePreference}
            onNavigateSubScreen={(nextSub) => {
              setSettingsSubScreen(nextSub);
              if (nextSub === 'broadcasts') setInSettingsBroadcasts(true);
            }}
            onUpdateProfile={setProfile}
            onUpdatePrivacy={(patch) => setPrivacy((p) => ({ ...p, ...patch }))}
            onApplyDefaultTimerToExisting={(ttl) => {
              let affected = 0;
              setChats((prev) =>
                prev.map((c) => {
                  if (c.type !== 'direct') return c;
                  affected += 1;
                  return { ...c, disappearingTtl: ttl };
                })
              );
              return affected;
            }}
            onUpdateNotifications={(cat, patch) =>
              setNotifications((prev) => ({
                ...prev,
                [cat]: { ...prev[cat], ...patch },
              }))
            }
            onToggleConversationTones={() =>
              setNotifications((prev) => ({
                ...prev,
                conversationTones: !(prev.conversationTones ?? true),
              }))
            }
            onUpdateChatPrefs={(patch) => setChatPrefs((p) => ({ ...p, ...patch }))}
            onAddLinkedDevice={(deviceName, deviceType) =>
              setSessions((prev) => [
                ...prev,
                {
                  deviceId: `dev_${Date.now()}`,
                  deviceName,
                  deviceType,
                  platform:
                    deviceType === 'voxa_desktop'
                      ? 'Desktop Client'
                      : deviceType === 'android_linked'
                      ? 'Android Companion'
                      : 'Web Browser',
                  lastActiveAt: 'Active now',
                  isPrimary: false,
                  isCurrent: false,
                },
              ])
            }
            onRevokeSession={(deviceId) =>
              setSessions((prev) => prev.filter((s) => s.deviceId !== deviceId))
            }
            onLogoutAllLinked={() => setSessions((prev) => prev.filter((s) => s.isCurrent))}
            onAddPasskey={(pk) => setPasskeys((prev) => [pk, ...prev])}
            onRevokePasskey={(id) => setPasskeys((prev) => prev.filter((p) => p.id !== id))}
            onToggleBlock={(contactId) =>
              setContacts((prev) =>
                prev.map((c) => (c.id === contactId ? { ...c, blocked: !c.blocked } : c))
              )
            }
            onClearAllChats={() =>
              setChats((prev) => prev.map((c) => ({ ...c, messages: [], lastMessage: '' })))
            }
            onRestoreBackupChats={(restored) => setChats(restored)}
            onLockNow={() => setIsLocked(true)}
            onDeleteAccountConfirmed={() => {
              setChats([]);
              setContacts([]);
              setBroadcasts([]);
              setStatuses([]);
              setPasskeys([]);
              setLoggedOut(true);
            }}
            onBackMobile={() => setMobileDetailOpen(false)}
          />
        ) : selectedChat ? (
          <VoxaChatRoom
            chat={selectedChat}
            allContacts={contacts}
            fontSize={chatPrefs.fontSize}
            defaultWallpaper={chatPrefs.defaultWallpaper}
            onBackMobile={() => setMobileDetailOpen(false)}
            onSendMessage={handleSendMessage}
            onRetryMessage={handleRetryMessage}
            onDeleteMessage={handleDeleteMessage}
            onOpenViewOnce={handleOpenViewOnce}
            onTogglePin={(chatId) =>
              setChats((prev) =>
                prev.map((c) => (c.id === chatId ? { ...c, pinned: !c.pinned } : c))
              )
            }
            onSetDisappearing={(chatId, ttl) =>
              setChats((prev) =>
                prev.map((c) => (c.id === chatId ? { ...c, disappearingTtl: ttl } : c))
              )
            }
            onVerifySafetySession={handleVerifySafetySession}
            onUpdateChatSettings={(chatId, patch) =>
              setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, ...patch } : c)))
            }
            onClearChat={(chatId) =>
              setChats((prev) =>
                prev.map((c) => (c.id === chatId ? { ...c, messages: [], lastMessage: '' } : c))
              )
            }
            onBlockContact={(contactName) =>
              setContacts((prev) =>
                prev.map((c) => (c.name === contactName ? { ...c, blocked: true } : c))
              )
            }
            onAddGroupMember={(chatId, contact) =>
              setChats((prev) =>
                prev.map((c) => {
                  if (c.id !== chatId) return c;
                  const nextCount = Math.min(1000, (c.memberCount || 1) + 1);
                  return {
                    ...c,
                    memberCount: nextCount,
                    subtitle: `${nextCount} / 1,000 members`,
                    lastMessage: `${contact.name} added`,
                  };
                })
              )
            }
            onExitGroup={(chatId) => {
              setChats((prev) => prev.filter((c) => c.id !== chatId));
              setSelectedChatId(null);
              setMobileDetailOpen(false);
            }}
            onStartCall={(peerName, callType) =>
              setCallPreviewModal({ peerName, callType })
            }
          />
        ) : (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-[#F4F7FB] dark:bg-[#08101E]">
            <img
              src={VOXA_ASSETS.logo}
              alt="VOXA"
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-3xl object-cover opacity-90 mb-4"
            />
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">VOXA</h2>
          </div>
        )}
      </main>

      {callPreviewModal && (
        <VideoCallDesignPreviewModal
          initialPeerName={callPreviewModal.peerName}
          initialCallType={callPreviewModal.callType}
          onClose={() => setCallPreviewModal(null)}
        />
      )}
    </div>
  );
}
