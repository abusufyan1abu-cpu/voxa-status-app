import React, { useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BellOff,
  Check,
  CheckCheck,
  ChevronRight,
  Clock,
  CornerUpLeft,
  Download,
  FileText,
  Flame,
  Flag,
  Image as ImageIcon,
  Info,
  Lock,
  MapPin,
  MessageCircle,
  Mic,
  Palette,
  Paperclip,
  Phone,
  Pin,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  Timer,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  DisappearingTtl,
  PreviewChat,
  PreviewContact,
  PreviewMessage,
} from '../data/previewData';

interface Props {
  chat: PreviewChat;
  allContacts: PreviewContact[];
  fontSize?: 'small' | 'medium' | 'large';
  defaultWallpaper?: string;
  onBackMobile?: () => void;
  onSendMessage: (
    chatId: string,
    body: string,
    type?: PreviewMessage['type'],
    replyTo?: PreviewMessage | null,
    options?: { isViewOnce?: boolean; attachmentName?: string; mediaPreviewUrl?: string }
  ) => void;
  onRetryMessage: (chatId: string, msgId: string) => void;
  onDeleteMessage: (chatId: string, msgId: string, scope: 'me' | 'everyone') => void;
  onOpenViewOnce: (chatId: string, msgId: string) => void;
  onTogglePin: (chatId: string) => void;
  onSetDisappearing: (chatId: string, ttl: DisappearingTtl) => void;
  onVerifySafetySession: (chatId: string) => void;
  onUpdateChatSettings: (chatId: string, patch: Partial<PreviewChat>) => void;
  onClearChat: (chatId: string) => void;
  onBlockContact: (contactName: string) => void;
  onAddGroupMember?: (chatId: string, contact: PreviewContact) => void;
  onExitGroup?: (chatId: string) => void;
  onStartCall: (name: string, type: 'audio' | 'video', avatar?: string) => void;
}

const DeterministicQrSvg: React.FC<{ seed: string }> = ({ seed }) => {
  const size = 9;
  const cells: boolean[] = [];
  for (let i = 0; i < size * size; i++) {
    const ch = seed.charCodeAt(i % Math.max(1, seed.length)) || 73;
    cells.push(((ch + i * 17) % 3) !== 0);
  }
  return (
    <svg viewBox="0 0 90 90" className="w-28 h-28 rounded-xl bg-white p-2">
      {cells.map((filled, idx) => {
        const x = (idx % size) * 10;
        const y = Math.floor(idx / size) * 10;
        return filled ? (
          <rect key={idx} x={x} y={y} width="8.5" height="8.5" rx="1.5" fill="#0A192F" />
        ) : null;
      })}
    </svg>
  );
};

const TTL_LABELS: Record<DisappearingTtl, string> = {
  off: 'Off',
  '24h': '24 Hours',
  '7d': '7 Days',
  '30d': '30 Days',
  '90d': '90 Days',
};

export const VoxaChatRoom: React.FC<Props> = ({
  chat,
  allContacts,
  fontSize = 'medium',
  defaultWallpaper = 'default',
  onBackMobile,
  onSendMessage,
  onRetryMessage,
  onDeleteMessage,
  onOpenViewOnce,
  onTogglePin,
  onSetDisappearing,
  onVerifySafetySession,
  onUpdateChatSettings,
  onClearChat,
  onBlockContact,
  onAddGroupMember,
  onExitGroup,
  onStartCall,
}) => {
  const [draft, setDraft] = useState('');
  const [showAttachTray, setShowAttachTray] = useState(false);
  const [pendingMedia, setPendingMedia] = useState<{
    type: 'image' | 'video';
    fileName: string;
    previewUrl: string;
    caption: string;
    viewOnce: boolean;
  } | null>(null);
  const [viewOnceVoiceArmed, setViewOnceVoiceArmed] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [replyTo, setReplyTo] = useState<PreviewMessage | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PreviewMessage | null>(null);
  const [viewingOnceMsg, setViewingOnceMsg] = useState<PreviewMessage | null>(null);

  // Person / Group Info View & Inline Accordion Expansion State
  const [showInfoPanel, setShowInfoPanel] = useState(false);
  const [expandedInfoRow, setExpandedInfoRow] = useState<
    null | 'mute' | 'wallpaper' | 'disappearing' | 'media' | 'encryption' | 'export' | 'clear' | 'members'
  >(null);
  const [mediaTab, setMediaTab] = useState<'media' | 'docs' | 'links'>('media');
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSendMessage(chat.id, draft.trim(), 'text', replyTo);
    setDraft('');
    setReplyTo(null);
  };

  const handleMediaFilePicked = (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'image' | 'video',
    viewOnceDefault = false
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const resolvedType = file.type.startsWith('video/') ? 'video' : type;
    const url = URL.createObjectURL(file);
    setPendingMedia({
      type: resolvedType,
      fileName: file.name,
      previewUrl: url,
      caption: '',
      viewOnce: viewOnceDefault,
    });
    setShowAttachTray(false);
  };

  const handleDocumentPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onSendMessage(chat.id, file.name, 'document', replyTo, { attachmentName: file.name });
    setReplyTo(null);
    setShowAttachTray(false);
  };

  const handleSendPendingMedia = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingMedia) return;
    const bodyText = pendingMedia.caption.trim() || pendingMedia.fileName;
    onSendMessage(chat.id, bodyText, pendingMedia.type, replyTo, {
      isViewOnce: pendingMedia.viewOnce,
      attachmentName: pendingMedia.fileName,
      mediaPreviewUrl: pendingMedia.previewUrl,
    });
    setPendingMedia(null);
    setReplyTo(null);
  };

  const visibleMessages = searchQuery.trim()
    ? chat.messages.filter(
        (m) => !m.deletedForEveryone && m.body.toLowerCase().includes(searchQuery.trim().toLowerCase())
      )
    : chat.messages;

  const activeWallpaper = chat.customWallpaper || defaultWallpaper;
  const wallpaperBg =
    activeWallpaper === 'emerald_tint'
      ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
      : activeWallpaper === 'slate_dark'
      ? 'bg-slate-200/70 dark:bg-[#050A14]'
      : activeWallpaper === 'subtle_grid'
      ? 'bg-[#EEF3F9] dark:bg-[#091324]'
      : 'bg-[#F4F7FB] dark:bg-[#08101E]';

  const textScale =
    fontSize === 'small' ? 'text-[13px]' : fontSize === 'large' ? 'text-[16px]' : 'text-[14px]';

  const mediaMessages = chat.messages.filter(
    (m) => !m.deletedForEveryone && (m.type === 'image' || m.type === 'video') && !m.isViewOnce
  );
  const docMessages = chat.messages.filter((m) => !m.deletedForEveryone && m.type === 'document');
  const linkMessages = chat.messages.filter(
    (m) => !m.deletedForEveryone && /https?:\/\//i.test(m.body)
  );

  const triggerLocalExport = (mode: 'text' | 'without_media' | 'with_media' | 'encrypted') => {
    const lines = chat.messages.map(
      (m) =>
        `[${m.timestamp}] ${m.senderId === 'me' ? 'You' : m.senderName || chat.title}: ${
          m.deletedForEveryone ? 'This message was deleted' : m.body
        }`
    );
    const payload =
      mode === 'encrypted'
        ? JSON.stringify({ voxaEncryptedExport: true, chatTitle: chat.title, count: lines.length })
        : `VOXA Export (${mode}) — ${chat.title}\n\n${lines.join('\n')}`;
    const blob = new Blob([payload], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VOXA_${chat.title.replace(/\s+/g, '_')}_${mode}.${mode === 'encrypted' ? 'voxaenc' : 'txt'}`;
    a.click();
    URL.revokeObjectURL(url);
    setExpandedInfoRow(null);
  };

  /* WhatsApp-style Clean Inline Contact / Group Settings Screen */
  if (showInfoPanel) {
    const toggleRow = (row: NonNullable<typeof expandedInfoRow>) =>
      setExpandedInfoRow((prev) => (prev === row ? null : row));

    return (
      <div className="h-full flex flex-col bg-white dark:bg-[#0B121F]">
        <div className="h-14 px-3 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowInfoPanel(false)}
            aria-label="Back to conversation"
            className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-8 max-w-2xl w-full mx-auto space-y-5">
          {/* Profile Identity + Single Line Icon-Only Actions */}
          <div className="flex flex-col items-center text-center pt-1">
            <div className="w-20 h-20 rounded-full bg-[#0A192F] text-white flex items-center justify-center text-2xl font-bold">
              {chat.type === 'group' ? (
                <Users className="w-8 h-8 text-emerald-400" />
              ) : (
                chat.title.slice(0, 1).toUpperCase()
              )}
            </div>
            <h2 className="text-xl font-bold mt-3 text-slate-900 dark:text-slate-100">
              {chat.title}
            </h2>
            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {chat.type === 'group'
                ? `${chat.memberCount || 1} / 1,000 members`
                : chat.subtitle || `@${chat.username || chat.title.toLowerCase().replace(/\s+/g, '_')}`}
            </div>

            {/* Clean Icon-Only Inline Action Row (No redundant English word labels) */}
            <div className="flex items-center justify-center gap-3 mt-4">
              <button
                type="button"
                onClick={() => setShowInfoPanel(false)}
                aria-label="Message"
                className="w-12 h-12 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-emerald-600 flex items-center justify-center hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
              >
                <MessageCircle className="w-5 h-5" />
              </button>
              {chat.type === 'direct' && (
                <>
                  <button
                    type="button"
                    onClick={() => onStartCall(chat.title, 'audio', chat.avatar)}
                    aria-label="Audio call"
                    className="w-12 h-12 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-emerald-600 flex items-center justify-center hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                  >
                    <Phone className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartCall(chat.title, 'video', chat.avatar)}
                    aria-label="Video call"
                    className="w-12 h-12 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-emerald-600 flex items-center justify-center hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                  >
                    <Video className="w-5 h-5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowInfoPanel(false);
                  setSearchOpen(true);
                }}
                aria-label="Search chat"
                className="w-12 h-12 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-emerald-600 flex items-center justify-center hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
              >
                <Search className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Inline WhatsApp-Style Rows (Tap any row to expand setting cleanly inline) */}
          <div className="space-y-1">
            {/* Mute Notifications */}
            <div>
              <button
                type="button"
                onClick={() => toggleRow('mute')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between hover:bg-[#F4F7FB] dark:hover:bg-slate-800/60"
              >
                <span className="inline-flex items-center gap-3.5 text-sm font-medium">
                  <BellOff className="w-4.5 h-4.5 text-emerald-600" />
                  <span>Notifications</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <span>{chat.mutedUntil || 'On'}</span>
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>
              {expandedInfoRow === 'mute' && (
                <div className="px-3.5 pb-3 pt-1 space-y-2.5 bg-[#F4F7FB] dark:bg-slate-900 rounded-2xl mb-1">
                  <div className="grid grid-cols-5 gap-1.5 pt-2">
                    <button
                      type="button"
                      onClick={() => onUpdateChatSettings(chat.id, { mutedUntil: null })}
                      className={`py-2 rounded-xl text-[11px] font-semibold ${
                        !chat.mutedUntil ? 'bg-[#059669] text-white' : 'bg-white dark:bg-slate-800'
                      }`}
                    >
                      Unmute
                    </button>
                    {(['1 Hour', '8 Hours', '1 Week', 'Always'] as const).map((dur) => (
                      <button
                        key={dur}
                        type="button"
                        onClick={() => onUpdateChatSettings(chat.id, { mutedUntil: dur })}
                        className={`py-2 rounded-xl text-[11px] font-semibold ${
                          chat.mutedUntil === dur ? 'bg-[#059669] text-white' : 'bg-white dark:bg-slate-800'
                        }`}
                      >
                        {dur}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateChatSettings(chat.id, { vibrationEnabled: !(chat.vibrationEnabled ?? true) })
                      }
                      className="flex-1 py-2 rounded-xl bg-white dark:bg-slate-800 text-xs font-medium"
                    >
                      Vibrate: {chat.vibrationEnabled === false ? 'Off' : 'On'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateChatSettings(chat.id, { previewEnabled: !(chat.previewEnabled ?? true) })
                      }
                      className="flex-1 py-2 rounded-xl bg-white dark:bg-slate-800 text-xs font-medium"
                    >
                      Preview: {chat.previewEnabled === false ? 'Hidden' : 'On'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Custom Wallpaper */}
            <div>
              <button
                type="button"
                onClick={() => toggleRow('wallpaper')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between hover:bg-[#F4F7FB] dark:hover:bg-slate-800/60"
              >
                <span className="inline-flex items-center gap-3.5 text-sm font-medium">
                  <Palette className="w-4.5 h-4.5 text-emerald-600" />
                  <span>Wallpaper</span>
                </span>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>
              {expandedInfoRow === 'wallpaper' && (
                <div className="grid grid-cols-4 gap-1.5 p-2.5 bg-[#F4F7FB] dark:bg-slate-900 rounded-2xl mb-1">
                  {(
                    [
                      ['default', 'Default'],
                      ['subtle_grid', 'Soft Blue'],
                      ['emerald_tint', 'Emerald'],
                      ['slate_dark', 'Midnight'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onUpdateChatSettings(chat.id, { customWallpaper: id })}
                      className={`py-2 rounded-xl text-[11px] font-semibold ${
                        activeWallpaper === id
                          ? 'bg-[#059669] text-white'
                          : 'bg-white dark:bg-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Disappearing Messages */}
            <div>
              <button
                type="button"
                onClick={() => toggleRow('disappearing')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between hover:bg-[#F4F7FB] dark:hover:bg-slate-800/60"
              >
                <span className="inline-flex items-center gap-3.5 text-sm font-medium">
                  <Timer className="w-4.5 h-4.5 text-emerald-600" />
                  <span>Disappearing messages</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <span>{TTL_LABELS[chat.disappearingTtl || 'off']}</span>
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>
              {expandedInfoRow === 'disappearing' && (
                <div className="grid grid-cols-5 gap-1.5 p-2.5 bg-[#F4F7FB] dark:bg-slate-900 rounded-2xl mb-1">
                  {(['off', '24h', '7d', '30d', '90d'] as const).map((ttl) => (
                    <button
                      key={ttl}
                      type="button"
                      onClick={() => onSetDisappearing(chat.id, ttl)}
                      className={`py-2 rounded-xl text-[11px] font-semibold ${
                        (chat.disappearingTtl || 'off') === ttl
                          ? 'bg-[#059669] text-white'
                          : 'bg-white dark:bg-slate-800'
                      }`}
                    >
                      {TTL_LABELS[ttl]}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Media, Links & Docs */}
            <div>
              <button
                type="button"
                onClick={() => toggleRow('media')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between hover:bg-[#F4F7FB] dark:hover:bg-slate-800/60"
              >
                <span className="inline-flex items-center gap-3.5 text-sm font-medium">
                  <ImageIcon className="w-4.5 h-4.5 text-emerald-600" />
                  <span>Media, links, and docs</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500 tabular-nums">
                  <span>{mediaMessages.length + docMessages.length + linkMessages.length}</span>
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>
              {expandedInfoRow === 'media' && (
                <div className="p-3 bg-[#F4F7FB] dark:bg-slate-900 rounded-2xl mb-1 space-y-2">
                  <div className="flex gap-1.5">
                    {(
                      [
                        ['media', `Media (${mediaMessages.length})`],
                        ['docs', `Docs (${docMessages.length})`],
                        ['links', `Links (${linkMessages.length})`],
                      ] as const
                    ).map(([tabId, label]) => (
                      <button
                        key={tabId}
                        type="button"
                        onClick={() => setMediaTab(tabId)}
                        className={`flex-1 py-1.5 rounded-xl text-xs font-semibold ${
                          mediaTab === tabId ? 'bg-[#059669] text-white' : 'bg-white dark:bg-slate-800'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="text-xs text-slate-500">
                    {mediaTab === 'media' &&
                      (mediaMessages.length === 0 ? 'None' : mediaMessages.map((m) => m.body).join(', '))}
                    {mediaTab === 'docs' &&
                      (docMessages.length === 0 ? 'None' : docMessages.map((m) => m.attachmentName || m.body).join(', '))}
                    {mediaTab === 'links' &&
                      (linkMessages.length === 0 ? 'None' : linkMessages.map((m) => m.body).join(', '))}
                  </div>
                </div>
              )}
            </div>

            {/* Group Members & Admin Control */}
            {chat.type === 'group' && (
              <div>
                <button
                  type="button"
                  onClick={() => toggleRow('members')}
                  className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between hover:bg-[#F4F7FB] dark:hover:bg-slate-800/60"
                >
                  <span className="inline-flex items-center gap-3.5 text-sm font-medium">
                    <Users className="w-4.5 h-4.5 text-emerald-600" />
                    <span>Group permissions &amp; members</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>
                {expandedInfoRow === 'members' && (
                  <div className="p-3 bg-[#F4F7FB] dark:bg-slate-900 rounded-2xl mb-1 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => onUpdateChatSettings(chat.id, { adminsOnly: !chat.adminsOnly })}
                      className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-800 flex items-center justify-between text-xs font-semibold"
                    >
                      <span>Only administrators can send</span>
                      <span className="text-emerald-600">{chat.adminsOnly ? 'On' : 'Off'}</span>
                    </button>
                    {onAddGroupMember &&
                      allContacts
                        .filter((c) => c.isRegistered !== false && !c.blocked)
                        .map((c) => (
                          <div key={c.id} className="flex items-center justify-between px-2 py-1">
                            <span className="text-xs font-medium">{c.name}</span>
                            <button
                              type="button"
                              onClick={() => onAddGroupMember(chat.id, c)}
                              className="px-3 py-1 rounded-full bg-[#059669] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <UserPlus className="w-3 h-3" />
                              <span>Add</span>
                            </button>
                          </div>
                        ))}
                  </div>
                )}
              </div>
            )}

            {/* Chat Lock */}
            <button
              type="button"
              onClick={() => onUpdateChatSettings(chat.id, { locked: !chat.locked })}
              className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between hover:bg-[#F4F7FB] dark:hover:bg-slate-800/60"
            >
              <span className="inline-flex items-center gap-3.5 text-sm font-medium">
                <Lock className="w-4.5 h-4.5 text-emerald-600" />
                <span>Chat lock</span>
              </span>
              <span className="text-xs font-semibold text-emerald-600">
                {chat.locked ? 'Locked' : 'Off'}
              </span>
            </button>

            {/* Archive Chat */}
            <button
              type="button"
              onClick={() => onUpdateChatSettings(chat.id, { archived: !chat.archived })}
              className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between hover:bg-[#F4F7FB] dark:hover:bg-slate-800/60"
            >
              <span className="inline-flex items-center gap-3.5 text-sm font-medium">
                <Archive className="w-4.5 h-4.5 text-emerald-600" />
                <span>{chat.archived ? 'Unarchive chat' : 'Archive chat'}</span>
              </span>
            </button>

            {/* Encryption Verification */}
            <div>
              <button
                type="button"
                onClick={() => toggleRow('encryption')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between hover:bg-[#F4F7FB] dark:hover:bg-slate-800/60"
              >
                <span className="inline-flex items-center gap-3.5 text-sm font-medium">
                  <ShieldCheck className="w-4.5 h-4.5 text-emerald-600" />
                  <span>Encryption</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <span>{chat.e2eeVerified ? 'Verified' : 'Verify'}</span>
                  <ChevronRight className="w-4 h-4" />
                </span>
              </button>
              {expandedInfoRow === 'encryption' && (
                <div className="p-3.5 bg-[#F4F7FB] dark:bg-slate-900 rounded-2xl mb-1">
                  {chat.e2eeVerified && chat.safetyCode ? (
                    <div className="flex items-center gap-3">
                      <DeterministicQrSvg seed={chat.safetyCode} />
                      <div className="font-mono text-[11px] leading-relaxed">{chat.safetyCode}</div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onVerifySafetySession(chat.id)}
                      className="w-full py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Compute 60-Digit Safety Code</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Export Chat */}
            <div>
              <button
                type="button"
                onClick={() => toggleRow('export')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between hover:bg-[#F4F7FB] dark:hover:bg-slate-800/60"
              >
                <span className="inline-flex items-center gap-3.5 text-sm font-medium">
                  <Download className="w-4.5 h-4.5 text-emerald-600" />
                  <span>Export chat</span>
                </span>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>
              {expandedInfoRow === 'export' && (
                <div className="p-3 bg-[#F4F7FB] dark:bg-slate-900 rounded-2xl mb-1 space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" onClick={() => triggerLocalExport('text')} className="py-2 rounded-xl bg-white dark:bg-slate-800 text-xs font-semibold">
                      Text
                    </button>
                    <button type="button" onClick={() => triggerLocalExport('without_media')} className="py-2 rounded-xl bg-white dark:bg-slate-800 text-xs font-semibold">
                      Without media
                    </button>
                    <button type="button" onClick={() => triggerLocalExport('with_media')} className="py-2 rounded-xl bg-white dark:bg-slate-800 text-xs font-semibold">
                      With media
                    </button>
                    <button type="button" onClick={() => triggerLocalExport('encrypted')} className="py-2 rounded-xl bg-[#059669] text-white text-xs font-semibold">
                      Encrypted archive
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Clear Chat */}
            <div>
              <button
                type="button"
                onClick={() => toggleRow('clear')}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center justify-between text-red-600 hover:bg-red-50/60 dark:hover:bg-red-950/30"
              >
                <span className="inline-flex items-center gap-3.5 text-sm font-medium">
                  <Trash2 className="w-4.5 h-4.5" />
                  <span>Clear chat</span>
                </span>
              </button>
              {expandedInfoRow === 'clear' && (
                <div className="p-3 bg-red-50/70 dark:bg-red-950/30 rounded-2xl mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs text-red-700 dark:text-red-300">Clear all messages on this device?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearChat(chat.id);
                      setExpandedInfoRow(null);
                      setShowInfoPanel(false);
                    }}
                    className="px-4 py-1.5 rounded-full bg-red-600 text-white text-xs font-semibold"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {/* Block / Exit Group & Report */}
            {chat.type === 'direct' ? (
              <button
                type="button"
                onClick={() => onBlockContact(chat.title)}
                className="w-full px-3.5 py-3.5 rounded-2xl flex items-center gap-3.5 text-sm font-medium text-red-600 hover:bg-red-50/60 dark:hover:bg-red-950/30"
              >
                <ShieldBan className="w-4.5 h-4.5" />
                <span>Block {chat.title}</span>
              </button>
            ) : (
              onExitGroup && (
                <button
                  type="button"
                  onClick={() => onExitGroup(chat.id)}
                  className="w-full px-3.5 py-3.5 rounded-2xl flex items-center gap-3.5 text-sm font-medium text-red-600 hover:bg-red-50/60 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="w-4.5 h-4.5" />
                  <span>Exit group</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => setReportNotice(`Reported ${chat.title}`)}
              className="w-full px-3.5 py-3.5 rounded-2xl flex items-center gap-3.5 text-sm font-medium text-red-600 hover:bg-red-50/60 dark:hover:bg-red-950/30"
            >
              <Flag className="w-4.5 h-4.5" />
              <span>Report {chat.type === 'group' ? 'group' : 'contact'}</span>
            </button>
            {reportNotice && <p className="px-3.5 text-xs text-emerald-600">{reportNotice}</p>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`h-full flex flex-col ${wallpaperBg}`}>
      {/* Clean Chat Header with Icon-Only Controls */}
      <div className="h-16 px-4 bg-white dark:bg-[#0E1729] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {onBackMobile && (
            <button
              type="button"
              onClick={onBackMobile}
              aria-label="Back"
              className="md:hidden w-9 h-9 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}

          <div className="w-10 h-10 rounded-full bg-[#0A192F] text-white flex items-center justify-center font-semibold shrink-0">
            {chat.type === 'group' ? (
              <Users className="w-5 h-5 text-emerald-400" />
            ) : (
              chat.title.slice(0, 1).toUpperCase()
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowInfoPanel(true)}
            className="text-left min-w-0"
          >
            <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
              {chat.title}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
              {chat.e2eeVerified ? (
                <Lock className="w-3 h-3 text-emerald-600 shrink-0" />
              ) : (
                <ShieldAlert className="w-3 h-3 text-amber-500 shrink-0" />
              )}
              <span>{chat.type === 'group' ? `${chat.memberCount || 1} members` : 'VOXA'}</span>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {chat.type === 'direct' && (
            <>
              <button
                type="button"
                onClick={() => onStartCall(chat.title, 'video', chat.avatar)}
                aria-label="Video call"
                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Video className="w-4.5 h-4.5" />
              </button>
              <button
                type="button"
                onClick={() => onStartCall(chat.title, 'audio', chat.avatar)}
                aria-label="Audio call"
                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Phone className="w-4 h-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => !v);
              if (searchOpen) setSearchQuery('');
            }}
            aria-label="Search"
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onTogglePin(chat.id)}
            aria-label="Pin"
            className={`w-9 h-9 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 ${
              chat.pinned ? 'text-emerald-600' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Pin className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowInfoPanel(true)}
            aria-label="Chat settings"
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="px-4 py-2.5 bg-white dark:bg-[#0E1729] shrink-0">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages..."
            className="w-full h-9 px-4 rounded-full bg-slate-100 dark:bg-slate-800 text-xs outline-none"
          />
        </div>
      )}

      {chat.disappearingTtl && chat.disappearingTtl !== 'off' && (
        <div className="px-4 py-1.5 bg-emerald-50/90 dark:bg-emerald-950/50 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5 shrink-0">
          <Timer className="w-3.5 h-3.5" />
          <span>Disappearing messages: {TTL_LABELS[chat.disappearingTtl]}</span>
        </div>
      )}

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-5 space-y-2.5">
        {visibleMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <div className="px-4 py-2 rounded-full bg-white/80 dark:bg-slate-900/70 text-xs text-slate-500 dark:text-slate-400">
              {chat.e2eeVerified
                ? 'End-to-end encrypted'
                : 'No messages yet'}
            </div>
          </div>
        ) : (
          visibleMessages.map((msg) => {
            const isMe = msg.senderId === 'me';
            return (
              <div key={msg.id} className={`group flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                <div className="flex items-end gap-1 max-w-[82%] sm:max-w-[68%]">
                  {isMe && !msg.deletedForEveryone && (
                    <div className="opacity-0 group-hover:opacity-100 flex items-center transition-opacity">
                      <button
                        type="button"
                        onClick={() => setReplyTo(msg)}
                        aria-label="Reply"
                        className="p-1.5 rounded-full text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                      >
                        <CornerUpLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(msg)}
                        aria-label="Delete"
                        className="p-1.5 rounded-full text-slate-400 hover:text-red-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div
                    className={`px-4 py-2.5 rounded-3xl ${
                      msg.deletedForEveryone
                        ? 'bg-slate-200/80 dark:bg-slate-800/70 text-slate-500 italic'
                        : isMe
                        ? 'bg-[#0A192F] dark:bg-[#065F46] text-white rounded-br-md'
                        : 'bg-white dark:bg-[#132036] text-slate-900 dark:text-slate-100 rounded-bl-md'
                    }`}
                  >
                    {msg.deletedForEveryone ? (
                      <p className="text-xs">This message was deleted</p>
                    ) : (
                      <>
                        {msg.replyTo && (
                          <div
                            className={`mb-1.5 px-2.5 py-1.5 rounded-xl text-[11px] truncate ${
                              isMe
                                ? 'bg-white/10 text-slate-200'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {msg.replyTo.body}
                          </div>
                        )}

                        {msg.senderName && !isMe && (
                          <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 mb-0.5">
                            {msg.senderName}
                          </div>
                        )}

                        {msg.isViewOnce ? (
                          <button
                            type="button"
                            disabled={Boolean(msg.viewOnceOpened)}
                            onClick={() => {
                              setViewingOnceMsg(msg);
                              onOpenViewOnce(chat.id, msg.id);
                            }}
                            className={`mb-1 px-3 py-2 rounded-2xl flex items-center gap-2 text-xs font-semibold ${
                              msg.viewOnceOpened
                                ? 'bg-white/10 opacity-60 cursor-default'
                                : 'bg-emerald-600/25 hover:bg-emerald-600/35'
                            }`}
                          >
                            <span className="w-5 h-5 rounded-full border border-emerald-400 flex items-center justify-center text-[10px] font-bold">
                              1
                            </span>
                            <span>
                              {msg.viewOnceOpened
                                ? 'Opened'
                                : msg.type === 'video'
                                ? 'Video'
                                : msg.type === 'voice'
                                ? 'Voice'
                                : 'Photo'}
                            </span>
                          </button>
                        ) : (
                          <>
                            {msg.type === 'image' && msg.mediaPreviewUrl && (
                              <img
                                src={msg.mediaPreviewUrl}
                                alt={msg.attachmentName || 'Photo'}
                                className="mb-1.5 max-h-56 rounded-2xl object-cover"
                              />
                            )}
                            {msg.type === 'video' && msg.mediaPreviewUrl && (
                              <video
                                src={msg.mediaPreviewUrl}
                                controls
                                className="mb-1.5 max-h-56 rounded-2xl"
                              />
                            )}
                            {msg.type === 'document' && (
                              <div
                                className={`mb-1.5 p-2.5 rounded-2xl flex items-center gap-2.5 ${
                                  isMe ? 'bg-white/10' : 'bg-slate-50 dark:bg-slate-800/80'
                                }`}
                              >
                                <FileText className="w-4 h-4 text-emerald-500 shrink-0" />
                                <span className="text-xs font-medium truncate">
                                  {msg.attachmentName || msg.body}
                                </span>
                              </div>
                            )}

                            {msg.type === 'voice' && (
                              <div className="mb-1 flex items-center gap-2 py-0.5">
                                <div className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                                  <Mic className="w-3 h-3" />
                                </div>
                                <span className="text-xs opacity-90">{msg.body}</span>
                              </div>
                            )}

                            {msg.type !== 'voice' && (
                              <p className={`${textScale} leading-relaxed`}>{msg.body}</p>
                            )}
                          </>
                        )}
                      </>
                    )}

                    <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] opacity-75 tabular-nums">
                      {msg.expiresAtLabel && <span>{msg.expiresAtLabel} ·</span>}
                      <span>{msg.timestamp}</span>
                      {isMe && !msg.deletedForEveryone && msg.status === 'pending' && <Clock className="w-3 h-3" />}
                      {isMe && !msg.deletedForEveryone && msg.status === 'sent' && <Check className="w-3 h-3" />}
                      {isMe && !msg.deletedForEveryone && msg.status === 'delivered' && <CheckCheck className="w-3 h-3" />}
                      {isMe && !msg.deletedForEveryone && msg.status === 'read' && (
                        <CheckCheck className="w-3 h-3 text-emerald-400" />
                      )}
                      {isMe && msg.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => onRetryMessage(chat.id, msg.id)}
                          className="inline-flex items-center gap-0.5 text-amber-300 font-semibold"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {!isMe && !msg.deletedForEveryone && (
                    <button
                      type="button"
                      onClick={() => setReplyTo(msg)}
                      aria-label="Reply"
                      className="opacity-0 group-hover:opacity-100 p-1.5 rounded-full text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-opacity"
                    >
                      <CornerUpLeft className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Delete Message Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-3xl bg-white dark:bg-[#0E1729] p-5 space-y-2.5">
            <h4 className="text-sm font-bold">Delete message?</h4>
            {deleteTarget.senderId === 'me' && (
              <button
                type="button"
                onClick={() => {
                  onDeleteMessage(chat.id, deleteTarget.id, 'everyone');
                  setDeleteTarget(null);
                }}
                className="w-full py-2.5 rounded-full bg-red-600 text-white text-xs font-semibold"
              >
                Delete for everyone
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onDeleteMessage(chat.id, deleteTarget.id, 'me');
                setDeleteTarget(null);
              }}
              className="w-full py-2.5 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
            >
              Delete for me
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="w-full py-2 text-xs text-slate-500 font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* One-Time View-Once Media Viewer */}
      {viewingOnceMsg && (
        <div className="fixed inset-0 z-50 bg-[#070E1A] text-white flex flex-col justify-between p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
              <Flame className="w-4 h-4" />
              <span>View-Once</span>
            </div>
            <button
              type="button"
              onClick={() => setViewingOnceMsg(null)}
              className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="text-center max-w-md mx-auto space-y-3">
            {viewingOnceMsg.type === 'image' && viewingOnceMsg.mediaPreviewUrl ? (
              <img
                src={viewingOnceMsg.mediaPreviewUrl}
                alt="View-Once"
                className="max-h-[60vh] rounded-2xl mx-auto object-contain"
              />
            ) : viewingOnceMsg.type === 'video' && viewingOnceMsg.mediaPreviewUrl ? (
              <video
                src={viewingOnceMsg.mediaPreviewUrl}
                controls
                autoPlay
                className="max-h-[60vh] rounded-2xl mx-auto"
              />
            ) : (
              <div className="w-20 h-20 rounded-3xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center mx-auto">
                {viewingOnceMsg.type === 'voice' ? (
                  <Mic className="w-9 h-9" />
                ) : viewingOnceMsg.type === 'video' ? (
                  <Video className="w-9 h-9" />
                ) : (
                  <ImageIcon className="w-9 h-9" />
                )}
              </div>
            )}
            <div className="text-sm font-semibold">{viewingOnceMsg.body}</div>
          </div>
          <div className="text-center text-[11px] text-slate-400">Opened once</div>
        </div>
      )}

      {/* WhatsApp-style Photo / Video Preview & Circled ① View-Once Send Bar */}
      {pendingMedia && (
        <form
          onSubmit={handleSendPendingMedia}
          className="px-4 py-3 bg-white dark:bg-[#0E1729] space-y-3 shrink-0"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold truncate">{pendingMedia.fileName}</span>
            <button
              type="button"
              onClick={() => setPendingMedia(null)}
              className="p-1 text-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {pendingMedia.type === 'image' ? (
            <img
              src={pendingMedia.previewUrl}
              alt="Preview"
              className="max-h-40 rounded-2xl object-cover"
            />
          ) : (
            <video src={pendingMedia.previewUrl} controls className="max-h-40 rounded-2xl" />
          )}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={pendingMedia.caption}
              onChange={(e) =>
                setPendingMedia((p) => (p ? { ...p, caption: e.target.value } : null))
              }
              placeholder="Add a caption..."
              className="flex-1 h-10 px-4 rounded-full bg-[#F4F7FB] dark:bg-slate-800 text-xs outline-none"
            />
            <button
              type="button"
              onClick={() =>
                setPendingMedia((p) => (p ? { ...p, viewOnce: !p.viewOnce } : null))
              }
              aria-label="Send as view-once"
              title="View once"
              className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs border-2 transition-colors ${
                pendingMedia.viewOnce
                  ? 'bg-[#059669] border-[#059669] text-white'
                  : 'border-slate-300 dark:border-slate-600 text-slate-500'
              }`}
            >
              1
            </button>
            <button
              type="submit"
              aria-label="Send media"
              className="w-10 h-10 rounded-full bg-[#059669] text-white flex items-center justify-center"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* WhatsApp-Style Media File Grid / Table */}
      {showAttachTray && !pendingMedia && (
        <div className="p-4 bg-white dark:bg-[#0E1729] shrink-0">
          <div className="grid grid-cols-3 gap-3 max-w-sm mx-auto">
            <label className="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/80 cursor-pointer hover:bg-emerald-50 dark:hover:bg-emerald-950/40">
              <div className="w-11 h-11 rounded-full bg-indigo-500 text-white flex items-center justify-center">
                <ImageIcon className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-semibold">Photo</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleMediaFilePicked(e, 'image')}
                className="hidden"
              />
            </label>

            <label className="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/80 cursor-pointer hover:bg-emerald-50 dark:hover:bg-emerald-950/40">
              <div className="w-11 h-11 rounded-full bg-rose-500 text-white flex items-center justify-center">
                <Video className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-semibold">Video</span>
              <input
                type="file"
                accept="video/*"
                onChange={(e) => handleMediaFilePicked(e, 'video')}
                className="hidden"
              />
            </label>

            <label className="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/80 cursor-pointer hover:bg-emerald-50 dark:hover:bg-emerald-950/40">
              <div className="w-11 h-11 rounded-full bg-violet-500 text-white flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-semibold">Document</span>
              <input
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.txt"
                onChange={handleDocumentPicked}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setViewOnceVoiceArmed((v) => !v);
                setShowAttachTray(false);
                setRecordingVoice(true);
              }}
              className="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/80 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
            >
              <div className="w-11 h-11 rounded-full bg-amber-500 text-white flex items-center justify-center">
                <Mic className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-semibold">Audio</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSendMessage(chat.id, 'Shared Location', 'location', replyTo);
                setReplyTo(null);
                setShowAttachTray(false);
              }}
              className="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/80 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
            >
              <div className="w-11 h-11 rounded-full bg-[#059669] text-white flex items-center justify-center">
                <MapPin className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-semibold">Location</span>
            </button>

            <label className="flex flex-col items-center gap-1.5 py-2.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/80 cursor-pointer hover:bg-emerald-50 dark:hover:bg-emerald-950/40">
              <div className="w-11 h-11 rounded-full bg-[#0A192F] text-emerald-400 flex items-center justify-center font-bold text-sm">
                1×
              </div>
              <span className="text-[11px] font-semibold">View Once</span>
              <input
                type="file"
                accept="image/*,video/*"
                onChange={(e) => handleMediaFilePicked(e, 'image', true)}
                className="hidden"
              />
            </label>
          </div>
        </div>
      )}

      {/* Reply Banner */}
      {replyTo && (
        <div className="px-4 py-2 bg-white dark:bg-[#0E1729] flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="truncate text-slate-600 dark:text-slate-300">{replyTo.body}</div>
          <button type="button" onClick={() => setReplyTo(null)} className="text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Clean Composer */}
      <form
        onSubmit={handleSend}
        className="px-3 py-2.5 bg-white dark:bg-[#0E1729] flex items-center gap-2 shrink-0"
      >
        <button
          type="button"
          onClick={() => setShowAttachTray((v) => !v)}
          aria-label="Attach media file"
          className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
        >
          <Paperclip className="w-5 h-5" />
        </button>

        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            recordingVoice
              ? 'Recording voice... tap mic to send'
              : 'Message'
          }
          className="flex-1 h-11 px-4 rounded-full bg-[#F4F7FB] dark:bg-slate-800/90 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-emerald-600/35"
        />

        {draft.trim() ? (
          <button
            type="submit"
            aria-label="Send message"
            className="w-11 h-11 rounded-full bg-[#059669] text-white flex items-center justify-center hover:bg-emerald-700 transition-colors shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (recordingVoice) {
                onSendMessage(chat.id, 'Voice message (0:08)', 'voice', replyTo, {
                  isViewOnce: viewOnceVoiceArmed,
                });
                setViewOnceVoiceArmed(false);
                setReplyTo(null);
              }
              setRecordingVoice((r) => !r);
            }}
            aria-label="Voice message"
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors shrink-0 ${
              recordingVoice
                ? 'bg-red-600 text-white'
                : 'bg-[#059669] text-white hover:bg-emerald-700'
            }`}
          >
            <Mic className="w-4 h-4" />
          </button>
        )}
      </form>
    </div>
  );
};
