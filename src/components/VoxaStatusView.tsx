import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Eye,
  Palette,
  Plus,
  Radio,
  Send,
  Type,
  Users,
  Video,
} from 'lucide-react';
import { PreviewContact, PreviewStatus, StatusScope } from '../data/previewData';

interface Props {
  userName: string;
  userAvatar?: string;
  statuses: PreviewStatus[];
  contacts: PreviewContact[];
  statusScope: StatusScope;
  statusExceptions: string[];
  onUpdateStatusPrivacy: (scope: StatusScope, exceptions: string[]) => void;
  onAddStatus: (next: PreviewStatus) => void;
  selectedStatus: PreviewStatus | null;
  onSelectStatus: (status: PreviewStatus | null) => void;
}

const STATUS_GRADIENTS = [
  'linear-gradient(135deg, #0A192F 0%, #059669 100%)',
  'linear-gradient(135deg, #1E293B 0%, #0F766E 100%)',
  'linear-gradient(135deg, #312E81 0%, #1D4ED8 100%)',
  'linear-gradient(135deg, #4C1D95 0%, #BE185D 100%)',
  'linear-gradient(135deg, #7C2D12 0%, #D97706 100%)',
];

export const VoxaStatusView: React.FC<Props> = ({
  userName,
  userAvatar,
  statuses,
  contacts,
  statusScope,
  statusExceptions,
  onUpdateStatusPrivacy,
  onAddStatus,
  selectedStatus,
  onSelectStatus,
}) => {
  const [composerOpen, setComposerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [mediaType, setMediaType] = useState<'text' | 'photo' | 'video'>('text');
  const [textContent, setTextContent] = useState('');
  const [mediaUrl, setMediaUrl] = useState<string | undefined>(undefined);
  const [bgIndex, setBgIndex] = useState(0);
  const photoInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const [draftAudience, setDraftAudience] = useState<{ scope: StatusScope; ids: string[] }>({ scope: statusScope, ids: statusExceptions });

  const registeredContacts = contacts.filter((c) => c.isRegistered !== false && !c.blocked);
  const recent = statuses.filter((s) => !s.viewed);
  const viewed = statuses.filter((s) => s.viewed);

  const audienceLabel =
    statusScope === 'contacts'
      ? 'My Contacts'
      : statusScope === 'except'
      ? statusExceptions.length > 0
        ? `My contacts except ${statusExceptions.length}`
        : 'My Contacts'
      : statusExceptions.length > 0
      ? `Only ${statusExceptions.length} selected`
      : 'No contacts selected';

  const openPrivacy = () => {
    setDraftAudience({ scope: statusScope, ids: [...statusExceptions] });
    setPrivacyOpen(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, type: 'photo' | 'video') => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith(type === 'photo' ? 'image/' : 'video/')) return;
    const url = URL.createObjectURL(file);
    setMediaType(type);
    setMediaUrl(url);
    setMenuOpen(false);
    setComposerOpen(true);
    setTextContent('');
  };

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!textContent.trim() && !mediaUrl) || (statusScope === 'only_with' && !statusExceptions.length)) return;
    onAddStatus({
      id: `st_${Date.now()}`,
      authorName: userName || 'My Status',
      avatar: userAvatar,
      mediaType,
      mediaUrl,
      textContent: textContent.trim() || (mediaType === 'photo' ? 'Photo update' : 'Video update'),
      bgGradient: STATUS_GRADIENTS[bgIndex],
      audienceLabel,
      timestamp: 'Just now',
      viewed: false,
      viewCount: 0,
    });
    setTextContent('');
    setMediaUrl(undefined);
    setMediaType('text');
    setComposerOpen(false);
  };

  const toggleExceptionContact = (contactId: string) => {
    setDraftAudience(({ scope, ids }) => ({ scope, ids: ids.includes(contactId)
      ? ids.filter((id) => id !== contactId)
      : [...ids, contactId] }));
  };

  // Status Audience / Share With Screen (My Contacts / Except / Only Share With)
  if (privacyOpen) {
    return (
      <div className="h-full flex flex-col bg-white dark:bg-[#0B121F]">
        <div className="h-14 px-3 flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setPrivacyOpen(false)}
            aria-label="Back"
            className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Status privacy
          </h2>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-4">
          <div className="text-xs font-semibold text-slate-500">Who can see my status updates</div>

          <div className="rounded-3xl bg-[#F4F7FB] dark:bg-slate-900/70 divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
            {(
              [
                ['contacts', 'My contacts'],
                ['except', 'My contacts except...'],
                ['only_with', 'Only share with...'],
              ] as const
            ).map(([scopeId, label]) => {
              const selected = draftAudience.scope === scopeId;
              return (
                <button
                  key={scopeId}
                  type="button"
                  onClick={() => setDraftAudience({ scope: scopeId, ids: scopeId === statusScope ? [...statusExceptions] : [] })}
                  className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-slate-100/70 dark:hover:bg-slate-800/50"
                >
                  <span className="text-sm font-medium">{label}</span>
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

          {(draftAudience.scope === 'except' || draftAudience.scope === 'only_with') && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-500">
                {draftAudience.scope === 'except'
                  ? `Hide status from (${draftAudience.ids.length})`
                  : `Share status with (${draftAudience.ids.length})`}
              </div>

              {registeredContacts.length === 0 ? (
                <div className="p-6 rounded-2xl bg-[#F4F7FB] dark:bg-slate-900/60 text-center text-xs text-slate-500">
                  No registered VOXA contacts yet.
                </div>
              ) : (
                <div className="space-y-1">
                  {registeredContacts.map((c) => {
                    const checked = draftAudience.ids.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleExceptionContact(c.id)}
                        className={`w-full px-3 py-2.5 rounded-2xl flex items-center gap-3 text-left ${
                          checked
                            ? 'bg-emerald-50 dark:bg-emerald-950/40'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-full bg-[#0A192F] text-white flex items-center justify-center text-sm font-semibold shrink-0">
                          {c.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold truncate">{c.name}</div>
                          <div className="text-xs text-slate-500 truncate">{c.phone}</div>
                        </div>
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-[#059669] text-white'
                              : 'bg-slate-200 dark:bg-slate-700'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onUpdateStatusPrivacy(draftAudience.scope, draftAudience.ids);
              setPrivacyOpen(false);
            }}
            disabled={draftAudience.scope === 'only_with' && !draftAudience.ids.length}
            className="w-full h-11 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-40"
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  // Full WhatsApp-style Status Creator View
  if (composerOpen) {
    return (
      <div
        className="h-full flex flex-col justify-between text-white relative overflow-hidden"
        style={{ background: mediaType === 'text' ? STATUS_GRADIENTS[bgIndex] : '#070E1A' }}
      >
        <div className="px-4 pt-3 flex items-center justify-between gap-2 relative z-10">
          <button
            type="button"
            onClick={() => {
              setComposerOpen(false);
              if (mediaUrl) URL.revokeObjectURL(mediaUrl);
              setMediaUrl(undefined);
              setTextContent('');
            }}
            aria-label="Back"
            className="w-10 h-10 rounded-full bg-black/30 flex items-center justify-center hover:bg-black/50"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {mediaType === 'text' && (
            <button
              type="button"
              onClick={() => setBgIndex((i) => (i + 1) % STATUS_GRADIENTS.length)}
              aria-label="Switch background color"
              className="w-10 h-10 rounded-full bg-black/30 flex items-center justify-center hover:bg-black/50"
            >
              <Palette className="w-5 h-5" />
            </button>
          )}
        </div>

        <form onSubmit={handlePublish} className="flex-1 flex flex-col justify-between p-5 relative z-10">
          <div className="flex-1 flex flex-col items-center justify-center">
            {mediaType === 'photo' && mediaUrl && (
              <img
                src={mediaUrl}
                alt="Status preview"
                className="max-h-64 rounded-2xl object-contain mb-3"
              />
            )}
            {mediaType === 'video' && mediaUrl && (
              <video
                src={mediaUrl}
                controls
                className="max-h-64 rounded-2xl mb-3"
              />
            )}
            {(mediaType === 'text' || mediaUrl) && (
              <textarea
                autoFocus
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                rows={mediaUrl ? 2 : 4}
                placeholder={mediaUrl ? 'Add a caption...' : 'Type a status...'}
                className={`w-full bg-transparent text-center outline-none resize-none placeholder:text-white/55 ${
                  mediaUrl ? 'text-base font-medium' : 'text-2xl font-bold leading-snug'
                }`}
              />
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-3">
            <button
              type="button"
              onClick={openPrivacy}
              className="px-3.5 py-2 rounded-full bg-black/35 hover:bg-black/50 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Users className="w-3.5 h-3.5 text-emerald-400" />
              <span>Share with · {audienceLabel}</span>
            </button>
            <button
              type="submit"
              disabled={(!textContent.trim() && !mediaUrl) || (statusScope === 'only_with' && !statusExceptions.length)}
              aria-label="Publish status"
              className="w-12 h-12 rounded-full bg-[#059669] text-white flex items-center justify-center shadow-lg hover:bg-emerald-700 disabled:opacity-40 shrink-0"
            >
              <Send className="w-5 h-5" />
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col relative">
      <div className="pl-4 pr-18 py-3 flex items-center gap-3 shrink-0">
        <div className="flex items-center gap-3.5 text-left flex-1 min-w-0">
          <div className="w-12 h-12 rounded-full bg-[#0A192F] text-white flex items-center justify-center font-semibold text-base shrink-0 overflow-hidden">
            {userAvatar ? (
              <img src={userAvatar} alt={userName} className="w-full h-full object-cover" />
            ) : (
              (userName || 'V').slice(0, 1).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-[20px] font-bold text-slate-900 dark:text-slate-100">Status</h1>
          </div>
        </div>

      </div>

      <div className="flex-1 overflow-y-auto flex flex-col">
        {statuses.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
            <div className="w-14 h-14 rounded-3xl bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 flex items-center justify-center mb-4">
              <Radio className="w-6 h-6" />
            </div>
            <div className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">
              No status updates yet
            </div>
          </div>
        ) : (
          <div className="px-2 pb-20 space-y-4">
            {recent.length > 0 && (
              <div>
                <div className="px-3 py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Recent
                </div>
                {recent.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onSelectStatus(st)}
                    className={`w-full flex items-center gap-3.5 px-3 py-3 rounded-2xl text-left transition-colors ${
                      selectedStatus?.id === st.id
                        ? 'bg-emerald-50/75 dark:bg-emerald-950/35'
                        : 'hover:bg-slate-100/75 dark:hover:bg-slate-800/45'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-full bg-[#0A192F] text-white flex items-center justify-center font-semibold ring-2 ring-emerald-500 shrink-0">
                      {st.authorName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {st.authorName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {st.timestamp}
                        {st.audienceLabel ? ` · ${st.audienceLabel}` : ''}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {viewed.length > 0 && (
              <div>
                <div className="px-3 py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Viewed
                </div>
                {viewed.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onSelectStatus(st)}
                    className="w-full flex items-center gap-3.5 px-3 py-3 rounded-2xl text-left hover:bg-slate-100/75 dark:hover:bg-slate-800/45 transition-colors"
                  >
                    <div className="w-11 h-11 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center font-semibold shrink-0">
                      {st.authorName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {st.authorName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                        <span>{st.timestamp}</span>
                        <span aria-hidden="true">·</span>
                        <Eye className="w-3 h-3" />
                        <span className="tabular-nums">{st.viewCount}</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Backdrop to close dropdown menu */}
      {menuOpen && (
        <div
          onClick={() => setMenuOpen(false)}
          className="absolute inset-0 z-10 bg-black/15"
        />
      )}

      <div className="absolute top-4 right-4 z-20 flex flex-col-reverse items-end gap-2.5"
        onKeyDown={(event) => { if (event.key === 'Escape') setMenuOpen(false); }}>
        {menuOpen && (
          <div className="w-44 p-1.5 rounded-2xl bg-white dark:bg-[#0E1729] shadow-xl border border-slate-100 dark:border-slate-800 space-y-1">
            <button
              type="button"
              onClick={() => {
                setMediaType('text');
                setMediaUrl(undefined);
                setTextContent('');
                setMenuOpen(false);
                setComposerOpen(true);
              }}
              className="w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-left text-sm font-medium text-slate-900 dark:text-slate-100 hover:bg-[#F4F7FB] dark:hover:bg-slate-800"
            >
              <span className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-emerald-600 flex items-center justify-center shrink-0">
                <Type className="w-4 h-4" />
              </span>
              <span>Text</span>
            </button>

            <button type="button" onClick={() => photoInput.current?.click()}
              className="w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-left text-sm font-medium text-slate-900 dark:text-slate-100 hover:bg-[#F4F7FB] dark:hover:bg-slate-800">
              <span className="w-8 h-8 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Camera className="w-4 h-4" />
              </span>
              <span>Photo</span>
            </button>
            <input ref={photoInput} type="file" accept="image/*" onChange={(e) => handleFileChange(e, 'photo')} className="hidden" />

            <button type="button" onClick={() => videoInput.current?.click()}
              className="w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-left text-sm font-medium text-slate-900 dark:text-slate-100 hover:bg-[#F4F7FB] dark:hover:bg-slate-800">
              <span className="w-8 h-8 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Video className="w-4 h-4" />
              </span>
              <span>Video</span>
            </button>
            <input ref={videoInput} type="file" accept="video/*" onChange={(e) => handleFileChange(e, 'video')} className="hidden" />
          </div>
        )}

        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Add status"
          aria-expanded={menuOpen}
          className="w-10 h-10 rounded-full bg-[#059669] text-white flex items-center justify-center hover:bg-emerald-700 transition-colors"
        >
          <Plus
            className={`w-6 h-6 transition-transform duration-200 ${
              menuOpen ? 'rotate-45' : 'rotate-0'
            }`}
          />
        </button>
      </div>
    </div>
  );
};
