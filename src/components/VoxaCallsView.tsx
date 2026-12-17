import React, { useState } from 'react';
import {
  Check,
  CheckSquare,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { PreviewCall } from '../data/previewData';

interface Props {
  calls: PreviewCall[];
  searchQuery: string;
  onStartCall: (name: string, type: 'audio' | 'video', avatar?: string) => void;
  onOpenCallPreview: () => void;
  onDeleteCalls?: (ids: string[]) => void;
}

export const VoxaCallsView: React.FC<Props> = ({
  calls,
  searchQuery,
  onStartCall,
  onOpenCallPreview,
  onDeleteCalls,
}) => {
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const filtered = calls.filter((c) =>
    c.contactName.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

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
      setSelectedIds(new Set(filtered.map((c) => c.id)));
    }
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
                {onDeleteCalls && selectedIds.size > 0 && (
                  <button
                    type="button"
                    aria-label="Delete selected calls"
                    onClick={() => {
                      onDeleteCalls(Array.from(selectedIds));
                      setSelectMode(false);
                      setSelectedIds(new Set());
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Cancel selection"
                  onClick={() => {
                    setSelectMode(false);
                    setSelectedIds(new Set());
                  }}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
          <div className="w-14 h-14 rounded-3xl bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 flex items-center justify-center mb-4">
            <Phone className="w-6 h-6" />
          </div>
          <div className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">
            {searchQuery.trim() ? 'No matching calls' : 'No recent calls'}
          </div>
          <button
            type="button"
            onClick={onOpenCallPreview}
            aria-label="Video Call Preview"
            className="mt-5 w-12 h-12 rounded-full bg-[#EEF2F7] dark:bg-slate-800 text-emerald-600 flex items-center justify-center hover:bg-emerald-50 dark:hover:bg-slate-700 transition-colors"
          >
            <Video className="w-5 h-5" />
          </button>
        </div>
      ) : (
        <div className="px-2 py-2 space-y-1">
          {filtered.map((call) => {
            const isMissed = call.outcome === 'missed';
            const checked = selectedIds.has(call.id);
            return (
              <div
                key={call.id}
                onClick={() => {
                  if (selectMode) toggleOne(call.id);
                }}
                className={`flex items-center gap-3.5 px-3 py-3 rounded-2xl transition-colors ${
                  checked
                    ? 'bg-emerald-50 dark:bg-emerald-950/50'
                    : 'hover:bg-slate-100/75 dark:hover:bg-slate-800/45'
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
                  {call.contactName.slice(0, 1).toUpperCase()}
                </div>

                <div className="flex-1 min-w-0">
                  <div
                    className={`text-[15px] font-semibold truncate ${
                      isMissed ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {call.contactName}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {isMissed ? (
                      <PhoneMissed className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    ) : call.direction === 'incoming' ? (
                      <PhoneIncoming className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <PhoneOutgoing className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    )}
                    <span className="truncate">{call.timestamp}</span>
                    <span aria-hidden="true">·</span>
                    <span>{call.duration}</span>
                  </div>
                </div>

                {!selectMode && (
                  <button
                    type="button"
                    onClick={() => onStartCall(call.contactName, call.callType, call.avatar)}
                    aria-label={`Call ${call.contactName}`}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors shrink-0"
                  >
                    {call.callType === 'video' ? (
                      <Video className="w-5 h-5" />
                    ) : (
                      <Phone className="w-5 h-5" />
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
