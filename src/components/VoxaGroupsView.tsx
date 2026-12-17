import React, { useState } from 'react';
import {
  Archive,
  Check,
  CheckSquare,
  Lock,
  Pin,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { PreviewChat } from '../data/previewData';

interface Props {
  groups: PreviewChat[];
  selectedChatId: string | null;
  searchQuery: string;
  showArchived: boolean;
  onToggleShowArchived: () => void;
  onSelectChat: (chat: PreviewChat) => void;
  onNewGroup: () => void;
  onBatchArchive?: (chatIds: string[]) => void;
  onBatchDelete?: (chatIds: string[]) => void;
}

export const VoxaGroupsView: React.FC<Props> = ({
  groups,
  selectedChatId,
  searchQuery,
  showArchived,
  onToggleShowArchived,
  onSelectChat,
  onNewGroup,
  onBatchArchive,
  onBatchDelete,
}) => {
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const archivedCount = groups.filter((g) => g.archived).length;
  const filtered = groups
    .filter((g) => (showArchived ? Boolean(g.archived) : !g.archived))
    .filter(
      (g) =>
        g.title.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
        g.lastMessage.toLowerCase().includes(searchQuery.trim().toLowerCase())
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((g) => g.id)));
    }
  };

  const exitSelect = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  return (
    <div className="h-full flex flex-col">
      {filtered.length > 0 && (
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
                  {selectedIds.size === filtered.length ? 'Deselect All' : 'Select All'}
                </button>
                <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-200 tabular-nums">
                  {selectedIds.size}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {onBatchArchive && selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onBatchArchive(Array.from(selectedIds));
                      exitSelect();
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-emerald-700 dark:text-emerald-300"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                )}
                {onBatchDelete && selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onBatchDelete(Array.from(selectedIds));
                      exitSelect();
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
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

      {archivedCount > 0 && (
        <div className="px-4 pb-2 shrink-0">
          <button
            type="button"
            onClick={onToggleShowArchived}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/70 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <span className="inline-flex items-center gap-2">
              <Archive className="w-4 h-4 text-emerald-600" />
              <span>{showArchived ? 'Active Groups' : 'Archived Groups'}</span>
            </span>
            <span className="tabular-nums text-emerald-600">{archivedCount}</span>
          </button>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
          <div className="w-14 h-14 rounded-3xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-4">
            <Users className="w-6 h-6" />
          </div>
          <div className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">
            {searchQuery.trim() ? 'No matching groups' : showArchived ? 'No archived groups' : 'No group chats yet'}
          </div>
          {!searchQuery.trim() && !showArchived && (
            <button
              type="button"
              onClick={onNewGroup}
              className="mt-5 px-5 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Create Group</span>
            </button>
          )}
        </div>
      ) : (
        <div className="px-2 pb-6 space-y-1">
          {filtered.map((group) => {
            const active = group.id === selectedChatId;
            const checked = selectedIds.has(group.id);
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => (selectMode ? toggleOne(group.id) : onSelectChat(group))}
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

                <div className="w-12 h-12 rounded-full bg-[#0A192F] text-emerald-400 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {group.title}
                    </span>
                    <span className="text-[11px] tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                      {group.lastTimestamp}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <p className="text-[13px] text-slate-500 dark:text-slate-400 truncate">
                      {group.locked
                        ? 'Locked group'
                        : group.lastMessage || `${group.memberCount || 1} members`}
                    </p>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {group.locked && <Lock className="w-3.5 h-3.5 text-emerald-600" />}
                      {group.pinned && <Pin className="w-3.5 h-3.5 text-slate-400 rotate-45" />}
                      {group.unreadCount > 0 && !group.locked && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#059669] text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">
                          {group.unreadCount}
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
