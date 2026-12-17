import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CameraOff,
  Check,
  Edit3,
  Eye,
  FileText,
  Fingerprint,
  Info,
  Lock,
  Maximize2,
  Megaphone,
  Mic,
  MicOff,
  Minimize2,
  Paperclip,
  Phone,
  PhoneOff,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  UserPlus,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import {
  PreviewBroadcastList,
  PreviewBroadcastMessage,
  PreviewContact,
  PreviewStatus,
  VOXA_ASSETS,
} from '../data/previewData';

/* 1. Broadcast Conversation + Tappable Broadcast Information Management */
export const BroadcastDetailPane: React.FC<{
  list: PreviewBroadcastList;
  allContacts: PreviewContact[];
  onSendBroadcastMessage: (
    listId: string,
    body: string,
    type: PreviewBroadcastMessage['type'],
    attachmentName?: string
  ) => void;
  onRenameBroadcast: (listId: string, nextName: string) => void;
  onAddRecipients: (listId: string, recipients: PreviewContact[]) => void;
  onRemoveRecipient: (listId: string, contactId: string) => void;
  onDeleteBroadcast: (listId: string) => void;
  onAddContact: (name: string, phone: string) => PreviewContact;
  onBackMobile?: () => void;
}> = ({
  list,
  allContacts,
  onSendBroadcastMessage,
  onRenameBroadcast,
  onAddRecipients,
  onRemoveRecipient,
  onDeleteBroadcast,
  onAddContact,
  onBackMobile,
}) => {
  const [draft, setDraft] = useState('');
  const [attachOpen, setAttachOpen] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(list.name);
  const [addingContacts, setAddingContacts] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickPhone, setQuickPhone] = useState('');

  useEffect(() => {
    setNameInput(list.name);
    setInfoOpen(false);
    setEditingName(false);
    setAddingContacts(false);
  }, [list.id, list.name]);

  const existingIds = new Set(list.recipients.map((r) => r.id));
  const addableContacts = allContacts.filter(
    (c) => !existingIds.has(c.id) && !c.blocked && c.consentStatus !== 'unsubscribed'
  );

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSendBroadcastMessage(list.id, draft.trim(), 'text');
    setDraft('');
  };

  if (infoOpen) {
    return (
      <div className="h-full flex flex-col bg-[#F4F7FB] dark:bg-[#08101E]">
        <div className="h-16 px-4 bg-white dark:bg-[#0E1729] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setInfoOpen(false)}
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h3 className="text-base font-bold">Broadcast Information</h3>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 max-w-2xl w-full space-y-4">
          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-[#0A192F] text-emerald-400 flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5" />
                </div>
                {!editingName ? (
                  <div className="min-w-0">
                    <div className="text-base font-bold truncate">{list.name}</div>
                    <div className="text-xs text-slate-500">
                      {list.recipients.length} recipient{list.recipients.length === 1 ? '' : 's'}
                    </div>
                  </div>
                ) : (
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    className="h-10 px-3.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
                  />
                )}
              </div>

              {!editingName ? (
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  className="px-3.5 py-2 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Name</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (nameInput.trim()) onRenameBroadcast(list.id, nameInput.trim());
                    setEditingName(false);
                  }}
                  className="px-4 py-2 rounded-full bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              )}
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-white dark:bg-[#0E1729] space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold">
                Recipients ({list.recipients.length})
              </div>
              <button
                type="button"
                onClick={() => setAddingContacts((v) => !v)}
                className="px-3.5 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Contacts</span>
              </button>
            </div>

            {addingContacts && (
              <div className="p-3.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-900 space-y-2.5">
                {addableContacts.length > 0 && (
                  <div className="space-y-1.5">
                    {addableContacts.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-white dark:bg-slate-800"
                      >
                        <div>
                          <div className="text-xs font-semibold">{c.name}</div>
                          <div className="text-[11px] text-slate-500">{c.phone}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onAddRecipients(list.id, [c])}
                          className="px-3 py-1 rounded-full bg-[#059669] text-white text-xs font-semibold"
                        >
                          Add
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!quickName.trim() || !quickPhone.trim()) return;
                    const created = onAddContact(quickName.trim(), quickPhone.trim());
                    onAddRecipients(list.id, [created]);
                    setQuickName('');
                    setQuickPhone('');
                  }}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="text"
                    value={quickName}
                    onChange={(e) => setQuickName(e.target.value)}
                    placeholder="Contact name"
                    className="flex-1 h-9 px-3 rounded-xl bg-white dark:bg-slate-800 text-xs outline-none"
                  />
                  <input
                    type="tel"
                    value={quickPhone}
                    onChange={(e) => setQuickPhone(e.target.value)}
                    placeholder="Phone (+1...)"
                    className="flex-1 h-9 px-3 rounded-xl bg-white dark:bg-slate-800 text-xs outline-none"
                  />
                  <button
                    type="submit"
                    className="px-3.5 h-9 rounded-full bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </form>
              </div>
            )}

            {list.recipients.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No recipients in this broadcast list.</p>
            ) : (
              <div className="space-y-1.5">
                {list.recipients.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between p-3 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/70"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-[#0A192F] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                        {r.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{r.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">{r.phone}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveRecipient(list.id, r.id)}
                      className="px-3 py-1 rounded-full text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onDeleteBroadcast(list.id)}
            className="w-full py-3 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-red-100 dark:hover:bg-red-950/60"
          >
            <Trash2 className="w-4 h-4" />
            <span>Delete Broadcast</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[#F4F7FB] dark:bg-[#08101E]">
      {/* Normal Messaging Screen Header — Tapping Broadcast Name opens Broadcast Information */}
      <div className="h-16 px-4 bg-white dark:bg-[#0E1729] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {onBackMobile && (
            <button
              type="button"
              onClick={onBackMobile}
              className="md:hidden w-9 h-9 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="w-10 h-10 rounded-2xl bg-[#0A192F] text-emerald-400 flex items-center justify-center shrink-0">
            <Megaphone className="w-5 h-5" />
          </div>
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="text-left min-w-0"
          >
            <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
              {list.name}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
              {list.recipients.length} recipient{list.recipients.length === 1 ? '' : 's'} · Tap for info
            </div>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setInfoOpen(true)}
          aria-label="Broadcast information"
          className="w-9 h-9 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Info className="w-4 h-4" />
        </button>
      </div>

      {/* Broadcast Messages Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-5 space-y-2.5">
        {list.messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <div className="px-4 py-2.5 rounded-2xl bg-white/90 dark:bg-slate-900/80 text-xs text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
              <Lock className="w-3.5 h-3.5 text-emerald-600 inline mr-1.5" />
              Messages deliver individually into each recipient&apos;s private 1-to-1 chat.
              Recipients cannot see other members, and replies appear in private chats.
            </div>
          </div>
        ) : (
          list.messages.map((m) => (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[78%] sm:max-w-[66%] px-4 py-2.5 rounded-3xl rounded-br-md bg-[#0A192F] dark:bg-[#065F46] text-white">
                {m.attachmentName && (
                  <div className="mb-1.5 p-2.5 rounded-2xl bg-white/10 flex items-center gap-2 text-xs">
                    <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="truncate">{m.attachmentName}</span>
                  </div>
                )}
                <p className="text-[14px] leading-relaxed">{m.body}</p>
                <div className="text-[10px] opacity-75 text-right mt-1 tabular-nums">
                  Delivered to {m.deliveredCount} · {m.timestamp}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {attachOpen && (
        <div className="px-4 py-3 bg-white dark:bg-[#0E1729] flex flex-wrap gap-2 shrink-0">
          {(
            [
              ['Photo', 'photo', 'Photo_Attachment.jpg'],
              ['Video', 'video', 'Video_Update.mp4'],
              ['PDF', 'pdf', 'Price_Sheet.pdf'],
              ['Document', 'document', 'Catalog.xlsx'],
            ] as const
          ).map(([label, type, fileName]) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                onSendBroadcastMessage(list.id, `${label}: ${fileName}`, type, fileName);
                setAttachOpen(false);
              }}
              className="px-3.5 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="px-3 py-2.5 bg-white dark:bg-[#0E1729] flex items-center gap-2 shrink-0"
      >
        <button
          type="button"
          onClick={() => setAttachOpen((v) => !v)}
          aria-label="Attach photo, video, PDF or document"
          className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
        >
          <Paperclip className="w-5 h-5" />
        </button>

        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            recordingVoice
              ? 'Recording voice message... tap mic to send'
              : `Broadcast to ${list.recipients.length} recipients...`
          }
          className="flex-1 h-11 px-4 rounded-full bg-[#F4F7FB] dark:bg-slate-800/90 text-sm outline-none focus:ring-2 focus:ring-emerald-600/35"
        />

        {draft.trim() ? (
          <button
            type="submit"
            aria-label="Send broadcast"
            className="w-11 h-11 rounded-full bg-[#059669] text-white flex items-center justify-center hover:bg-emerald-700 shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (recordingVoice) {
                onSendBroadcastMessage(list.id, 'Voice broadcast (0:11)', 'voice');
              }
              setRecordingVoice((r) => !r);
            }}
            aria-label="Voice message"
            className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
              recordingVoice ? 'bg-red-600 text-white' : 'bg-[#059669] text-white hover:bg-emerald-700'
            }`}
          >
            <Mic className="w-4 h-4" />
          </button>
        )}
      </form>
    </div>
  );
};

/* 3. Status Viewer Pane */
export const StatusViewerPane: React.FC<{
  status: PreviewStatus;
  onClose: () => void;
}> = ({ status, onClose }) => {
  return (
    <div
      className="h-full flex flex-col justify-between p-6 text-white relative overflow-hidden"
      style={{ background: status.bgGradient || '#0A192F' }}
    >
      <div className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center font-semibold">
            {status.authorName.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <div className="text-sm font-semibold">{status.authorName}</div>
            <div className="text-xs text-slate-300">{status.timestamp}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-black/40 flex items-center justify-center hover:bg-black/60"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="relative z-10 max-w-md mx-auto text-center space-y-4">
        {status.mediaType === 'photo' && status.mediaUrl && (
          <img
            src={status.mediaUrl}
            alt="Status update"
            className="max-h-[55vh] rounded-3xl mx-auto object-contain"
          />
        )}
        {status.mediaType === 'video' && status.mediaUrl && (
          <video
            src={status.mediaUrl}
            controls
            autoPlay
            className="max-h-[55vh] rounded-3xl mx-auto"
          />
        )}
        {status.textContent && (
          <p className="text-xl font-semibold leading-snug">{status.textContent}</p>
        )}
        <div className="mt-4 inline-flex items-center gap-1.5 text-xs text-slate-200">
          <Eye className="w-4 h-4 text-emerald-400" />
          <span className="tabular-nums">
            {status.viewCount} views · 24h{status.audienceLabel ? ` · ${status.audienceLabel}` : ''}
          </span>
        </div>
      </div>

      <div className="relative z-10 text-center text-xs text-slate-300">
        {status.mediaType.toUpperCase()} STATUS
      </div>
    </div>
  );
};

/* 4. Isolated Non-Production Interactive Video Call UI Design Preview */
export const VideoCallDesignPreviewModal: React.FC<{
  initialPeerName?: string;
  initialCallType?: 'audio' | 'video';
  onClose: () => void;
}> = ({ initialPeerName = 'Call UI Design Preview', initialCallType = 'video', onClose }) => {
  type CallState = 'incoming' | 'outgoing' | 'connecting' | 'active' | 'ended';
  const [callState, setCallState] = useState<CallState>('active');
  const [muted, setMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(initialCallType === 'video');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [speaker, setSpeaker] = useState(true);
  const [pipMode, setPipMode] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const selfVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (callState !== 'active') return;
    const timer = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [callState]);

  useEffect(() => {
    let active = true;
    const stopStream = () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };

    if (cameraEnabled && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode }, audio: false })
        .then((stream) => {
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;
          if (selfVideoRef.current) {
            selfVideoRef.current.srcObject = stream;
          }
        })
        .catch(() => {
          // Fallback silently to avatar preview when camera permissions are unavailable
        });
    } else {
      stopStream();
    }

    return () => {
      active = false;
      stopStream();
    };
  }, [cameraEnabled, facingMode]);

  const mins = String(Math.floor(elapsedSeconds / 60)).padStart(2, '0');
  const secs = String(elapsedSeconds % 60).padStart(2, '0');

  if (pipMode) {
    return (
      <div className="fixed bottom-20 right-5 z-50 w-44 h-64 rounded-3xl overflow-hidden bg-[#0A192F] text-white shadow-2xl border border-white/15 flex flex-col justify-between p-3">
        <img
          src={VOXA_ASSETS.callPreviewBackdrop}
          alt="Call Preview"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-80"
        />
        <div className="relative z-10 flex items-center justify-between text-[11px] font-semibold">
          <span className="tabular-nums">
            {mins}:{secs}
          </span>
          <button
            type="button"
            onClick={() => setPipMode(false)}
            className="w-7 h-7 rounded-full bg-black/50 flex items-center justify-center"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="relative z-10 flex justify-center">
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-red-600 flex items-center justify-center"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#070E1A] text-white flex flex-col justify-between overflow-hidden">
      {/* Full-Screen Remote Video Frame */}
      {initialCallType === 'video' && callState !== 'ended' && (
        <img
          src={VOXA_ASSETS.callPreviewBackdrop}
          alt="Remote video preview"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-75"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/25 to-black/85" />

      {/* Top Bar */}
      <div className="relative z-10 px-5 pt-5 flex items-start justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
            Call UI Design Preview (Non-Production)
          </div>
          <h2 className="text-xl font-bold mt-1">{initialPeerName}</h2>
          <div className="text-xs text-slate-300 mt-0.5 tabular-nums">
            {callState === 'active'
              ? `${mins}:${secs}`
              : callState === 'incoming'
              ? 'Incoming encrypted video call'
              : callState === 'outgoing'
              ? 'Calling...'
              : callState === 'connecting'
              ? 'Connecting ICE / WebRTC...'
              : 'Call ended'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPipMode(true)}
          aria-label="Picture-in-Picture"
          className="w-10 h-10 rounded-full bg-white/15 backdrop-blur-md flex items-center justify-center hover:bg-white/25"
        >
          <Minimize2 className="w-4 h-4" />
        </button>
      </div>

      {/* State Switcher & Floating Self-Camera Preview */}
      <div className="relative z-10 px-5 flex items-end justify-between gap-4">
        <div className="flex flex-wrap gap-1.5 max-w-xs">
          {(['incoming', 'outgoing', 'connecting', 'active', 'ended'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setCallState(st)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-semibold capitalize transition-colors ${
                callState === st
                  ? 'bg-emerald-600 text-white'
                  : 'bg-black/45 text-slate-200 hover:bg-black/65'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        {/* Floating Self Camera Preview */}
        <div className="w-28 h-40 rounded-3xl overflow-hidden bg-[#0A192F] border border-white/20 shadow-xl flex items-center justify-center shrink-0 relative">
          {cameraEnabled ? (
            <video
              ref={selfVideoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center text-slate-400 text-[11px] gap-1">
              <CameraOff className="w-5 h-5" />
              <span>Camera off</span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Floating Call Controls */}
      <div className="relative z-10 pb-8 pt-4 px-5 flex items-center justify-center gap-3.5">
        {callState === 'incoming' ? (
          <>
            <button
              type="button"
              onClick={onClose}
              className="px-6 h-14 rounded-full bg-red-600 flex items-center justify-center gap-2 font-semibold text-sm"
            >
              <PhoneOff className="w-5 h-5" />
              <span>Decline</span>
            </button>
            <button
              type="button"
              onClick={() => setCallState('active')}
              className="px-6 h-14 rounded-full bg-emerald-600 flex items-center justify-center gap-2 font-semibold text-sm"
            >
              <Phone className="w-5 h-5" />
              <span>Accept</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label="Mute microphone"
              className={`w-13 h-13 rounded-full flex items-center justify-center ${
                muted ? 'bg-white text-[#0A192F]' : 'bg-white/15 backdrop-blur-md text-white'
              }`}
            >
              <MicOff className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setCameraEnabled((c) => !c)}
              aria-label="Toggle camera"
              className={`w-13 h-13 rounded-full flex items-center justify-center ${
                !cameraEnabled ? 'bg-white text-[#0A192F]' : 'bg-white/15 backdrop-blur-md text-white'
              }`}
            >
              {cameraEnabled ? <Video className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => setFacingMode((f) => (f === 'user' ? 'environment' : 'user'))}
              aria-label="Switch camera"
              className="w-13 h-13 rounded-full bg-white/15 backdrop-blur-md text-white flex items-center justify-center"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setSpeaker((s) => !s)}
              aria-label="Toggle speaker"
              className={`w-13 h-13 rounded-full flex items-center justify-center ${
                speaker ? 'bg-emerald-600 text-white' : 'bg-white/15 backdrop-blur-md text-white'
              }`}
            >
              <Volume2 className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="End call"
              className="w-14 h-14 rounded-full bg-red-600 flex items-center justify-center hover:bg-red-700"
            >
              <PhoneOff className="w-5 h-5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
};

/* 5. Fingerprint / Biometric App Lock Overlay */
export const FingerprintLockOverlay: React.FC<{ onUnlock: () => void }> = ({ onUnlock }) => {
  return (
    <div className="fixed inset-0 z-50 bg-[#0A192F] text-white flex flex-col items-center justify-center p-6 text-center">
      <div className="w-20 h-20 rounded-3xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center mb-5">
        <Fingerprint className="w-10 h-10" />
      </div>
      <h2 className="text-xl font-bold">VOXA Locked</h2>
      <p className="text-xs text-slate-300 mt-1.5 max-w-xs">
        Verify with fingerprint or device security to access your messages.
      </p>
      <button
        type="button"
        onClick={onUnlock}
        className="mt-6 px-6 py-3 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700"
      >
        Unlock VOXA
      </button>
    </div>
  );
};

/* 6. Auth / Splash / Registration Flow */
export const VoxaAuthFlow: React.FC<{
  onEnterApp: () => void;
}> = ({ onEnterApp }) => {
  const [phase, setPhase] = useState<'splash' | 'register'>('splash');
  const [countryDial, setCountryDial] = useState('+1');
  const [phone, setPhone] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);

  if (phase === 'splash') {
    return (
      <div className="min-h-screen bg-[#0A192F] text-white flex flex-col items-center justify-center p-6 text-center">
        <img
          src={VOXA_ASSETS.logo}
          alt="VOXA Logo"
          referrerPolicy="no-referrer"
          className="w-24 h-24 rounded-3xl object-cover shadow-2xl"
        />
        <h1 className="text-3xl font-bold tracking-tight mt-6">VOXA</h1>
        <p className="text-sm text-slate-300 mt-2">Private Business &amp; Personal Messaging</p>
        <div className="mt-8 flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onEnterApp}
            className="px-6 py-3 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 transition-colors"
          >
            Open VOXA
          </button>
          <button
            type="button"
            onClick={() => setPhase('register')}
            className="px-6 py-3 rounded-full bg-white/10 text-white text-sm font-semibold hover:bg-white/20 transition-colors"
          >
            WhatsApp OTP Registration
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#08101E] flex items-center justify-center p-5">
      <div className="w-full max-w-md bg-white dark:bg-[#0E1729] rounded-3xl p-6 space-y-5 shadow-sm">
        <div className="flex items-center gap-3">
          <img
            src={VOXA_ASSETS.logo}
            alt="VOXA"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-2xl object-cover"
          />
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Register on VOXA
            </h2>
            <p className="text-xs text-slate-500">WhatsApp Cloud API OTP Verification</p>
          </div>
        </div>

        {otpError && (
          <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200 flex gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{otpError}</span>
          </div>
        )}

        <div className="space-y-3">
          <select
            value={countryDial}
            onChange={(e) => setCountryDial(e.target.value)}
            className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
          >
            <option value="+1">United States (+1)</option>
            <option value="+44">United Kingdom (+44)</option>
            <option value="+971">United Arab Emirates (+971)</option>
            <option value="+91">India (+91)</option>
            <option value="+92">Pakistan (+92)</option>
          </select>

          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Mobile phone number"
            className="w-full h-11 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none"
          />

          <button
            type="button"
            onClick={() =>
              setOtpError(
                'Connect your VOXA backend server with Meta WhatsApp Cloud API credentials to send live 6-digit OTP verification codes.'
              )
            }
            className="w-full h-11 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700"
          >
            Send WhatsApp OTP
          </button>
        </div>

        <div className="pt-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setPhase('splash')}
            className="text-xs font-semibold text-slate-500 hover:text-slate-700"
          >
            ← Back
          </button>
          <button
            type="button"
            onClick={onEnterApp}
            className="text-xs font-semibold text-emerald-600 hover:underline"
          >
            Continue to VOXA →
          </button>
        </div>
      </div>
    </div>
  );
};
