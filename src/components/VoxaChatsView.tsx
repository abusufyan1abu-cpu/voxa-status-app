import React, { useState } from 'react';
import {
  Archive,
  Check,
  CheckSquare,
  Lock,
  MessageSquarePlus,
  Pin,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { PreviewChat } from '../data/previewData';

interface Props {
  chats: PreviewChat[];
  selectedChatId: string | null;
  searchQuery: string;
  showArchived: boolean;
  onToggleShowArchived: () => void;
  onSelectChat: (chat: PreviewChat) => void;
  onNewChat: () => void;
  onBatchArchive?: (chatIds: string[]) => void;
  onBatchDelete?: (chatIds: string[]) => void;
}

export const VoxaChatsView: React.FC<Props> = ({
  chats,
  selectedChatId,
  searchQuery,
  showArchived,
  onToggleShowArchived,
  onSelectChat,
  onNewChat,
  onBatchArchive,
  onBatchDelete,
}) => {
  const [lockedUnlocked, setLockedUnlocked] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const personalChats = chats.filter((c) => c.type === 'direct');
  const archivedCount = personalChats.filter((c) => c.archived).length;
  const lockedCount = personalChats.filter((c) => c.locked).length;

  const visible = personalChats
    .filter((c) => {
      if (showArchived) return Boolean(c.archived) && !c.locked;
      if (c.locked) return lockedUnlocked;
      return !c.archived;
    })
    .filter((c) => {
      if (!searchQuery.trim()) return true;
      if (c.locked && !lockedUnlocked) return false;
      return (
        c.title.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
        c.lastMessage.toLowerCase().includes(searchQuery.trim().toLowerCase())
      );
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === visible.length && visible.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visible.map((c) => c.id)));
    }
  };

  const exitSelect = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  return (
    <div className="h-full flex flex-col">
      {visible.length > 0 && (
        <div className="px-4 pb-2 flex items-center justify-between gap-2 shrink-0">
          {!selectMode ? (
            <button
              type="button"
              onClick={() => setSelectMode(true)}
              className="px-3 py-1.5 rounded-full bg-[#F4F7FB] dark:bg-slate-800/70 text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5 hover:text-emerald-600"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>Select</span>
            </button>
          ) : (
            <div className="w-full px-3 py-2 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="px-3 py-1 rounded-full bg-[#059669] text-white text-xs font-semibold"
                >
                  {selectedIds.size === visible.length ? 'Deselect All' : 'Select All'}
                </button>
                <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-200 tabular-nums">
                  {selectedIds.size}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {onBatchArchive && selectedIds.size > 0 && (
                  <button
                    type="button"
                    aria-label="Archive selected chats"
                    onClick={() => {
                      onBatchArchive(Array.from(selectedIds));
                      exitSelect();
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                )}
                {onBatchDelete && selectedIds.size > 0 && (
                  <button
                    type="button"
                    aria-label="Delete selected chats"
                    onClick={() => {
                      onBatchDelete(Array.from(selectedIds));
                      exitSelect();
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Exit selection"
                  onClick={exitSelect}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {(lockedCount > 0 || archivedCount > 0) && (
        <div className="px-4 pb-2 space-y-1.5 shrink-0">
          {lockedCount > 0 && (
            <button
              type="button"
              onClick={() => setLockedUnlocked((u) => !u)}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/40 flex items-center justify-between text-xs font-semibold text-emerald-800 dark:text-emerald-300"
            >
              <span className="inline-flex items-center gap-2">
                {lockedUnlocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                <span>{lockedUnlocked ? 'Hide Locked Chats' : 'Locked Chats'}</span>
              </span>
              <span className="tabular-nums">{lockedCount}</span>
            </button>
          )}
          {archivedCount > 0 && (
            <button
              type="button"
              onClick={onToggleShowArchived}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/70 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <span className="inline-flex items-center gap-2">
                <Archive className="w-4 h-4 text-emerald-600" />
                <span>{showArchived ? 'Active Chats' : 'Archived'}</span>
              </span>
              <span className="tabular-nums text-emerald-600">{archivedCount}</span>
            </button>
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
          <div className="w-14 h-14 rounded-3xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-4">
            <MessageSquarePlus className="w-6 h-6" />
          </div>
          <div className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">
            {searchQuery.trim()
              ? 'No matching conversations'
              : showArchived
              ? 'No archived chats'
              : 'No conversations yet'}
          </div>
          {!searchQuery.trim() && !showArchived && (
            <button
              type="button"
              onClick={onNewChat}
              className="mt-5 px-5 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
            >
              Start new chat
            </button>
          )}
        </div>
      ) : (
        <div className="px-2 pb-6 space-y-1">
          {visible.map((chat) => {
            const active = chat.id === selectedChatId;
            const checked = selectedIds.has(chat.id);
            return (
              <button
                key={chat.id}
                type="button"
                onClick={() => (selectMode ? toggleOne(chat.id) : onSelectChat(chat))}
                className={`w-full flex items-center gap-3.5 px-3 py-3 rounded-2xl text-left transition-colors ${
                  checked
                    ? 'bg-emerald-50 dark:bg-emerald-950/50'
                    : active
                    ? 'bg-emerald-50/90 dark:bg-emerald-950/40'
                    : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/45'
                }`}
              >
                {selectMode && (
                  <div
                    className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                      checked ? 'bg-[#059669] text-white' : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" />}
                  </div>
                )}

                <div className="w-12 h-12 rounded-full bg-[#0A192F] text-white flex items-center justify-center font-semibold text-base shrink-0">
                  {chat.title.slice(0, 1).toUpperCase()}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {chat.title}
                    </span>
                    <span
                      className={`text-[11px] tabular-nums shrink-0 ${
                        chat.unreadCount > 0 && !chat.locked
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {chat.lastTimestamp}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <p className="text-[13px] text-slate-500 dark:text-slate-400 truncate">
                      {chat.locked
                        ? 'Locked chat'
                        : chat.lastMessage || 'Tap to message'}
                    </p>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {chat.locked && <Lock className="w-3.5 h-3.5 text-emerald-600" />}
                      {chat.pinned && <Pin className="w-3.5 h-3.5 text-slate-400 rotate-45" />}
                      {chat.unreadCount > 0 && !chat.locked && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#059669] text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">
                          {chat.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
