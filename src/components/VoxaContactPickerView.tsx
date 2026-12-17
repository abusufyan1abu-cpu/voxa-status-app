import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Megaphone,
  Phone,
  Search,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { PreviewContact } from '../data/previewData';

export type ContactPickerMode = 'direct_chat' | 'create_group' | 'start_call';

interface Props {
  mode: ContactPickerMode;
  contacts: PreviewContact[];
  onBack: () => void;
  onAddRegisteredContact: (name: string, phone: string) => PreviewContact;
  onSelectDirectChat: (contact: PreviewContact) => void;
  onCreateGroupWithContacts: (name: string, adminsOnly: boolean, members: PreviewContact[]) => void;
  onStartCall: (contactName: string, callType: 'audio' | 'video', avatar?: string) => void;
  onGoToBroadcastSelect?: () => void;
  onSwitchToGroupMode?: () => void;
}

export const VoxaContactPickerView: React.FC<Props> = ({
  mode,
  contacts,
  onBack,
  onAddRegisteredContact,
  onSelectDirectChat,
  onCreateGroupWithContacts,
  onStartCall,
  onGoToBroadcastSelect,
  onSwitchToGroupMode,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [groupStep, setGroupStep] = useState<'contacts' | 'details'>('contacts');
  const [groupName, setGroupName] = useState('');
  const [adminsOnly, setAdminsOnly] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  // Show strictly mobile contacts that are already registered on VOXA (and not blocked)
  const registeredContacts = contacts.filter(
    (c) => c.isRegistered !== false && !c.blocked
  );

  const filtered = registeredContacts.filter(
    (c) =>
      !searchQuery.trim() ||
      c.name.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
      c.phone.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
      c.username.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((c) => c.id)));
    }
  };

  const handleSaveContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newPhone.trim()) return;
    const created = onAddRegisteredContact(newName.trim(), newPhone.trim());
    setNewName('');
    setNewPhone('');
    setShowAddForm(false);
    if (mode === 'direct_chat') {
      onSelectDirectChat(created);
    } else if (mode === 'create_group') {
      setSelectedIds((prev) => new Set(prev).add(created.id));
    }
  };

  const title =
    mode === 'create_group'
      ? groupStep === 'details'
        ? 'New Group'
        : 'Add Participants'
      : mode === 'start_call'
      ? 'Select Contact'
      : 'Select Contact';

  if (mode === 'create_group' && groupStep === 'details') {
    const pickedMembers = registeredContacts.filter((c) => selectedIds.has(c.id));
    return (
      <div className="h-full flex flex-col bg-white dark:bg-[#0B121F]">
        <div className="h-14 px-4 flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setGroupStep('contacts')}
            className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">New Group</h2>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!groupName.trim()) return;
            onCreateGroupWithContacts(groupName.trim(), adminsOnly, pickedMembers);
          }}
          className="flex-1 p-5 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <input
              type="text"
              autoFocus
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Group subject"
              className="w-full h-12 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-emerald-600/35"
            />

            <label className="flex items-center justify-between px-1 py-2 text-sm font-medium cursor-pointer">
              <span>Only administrators can send messages</span>
              <input
                type="checkbox"
                checked={adminsOnly}
                onChange={(e) => setAdminsOnly(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>

            <div className="pt-2">
              <div className="text-xs font-semibold text-slate-500 mb-2 tabular-nums">
                Participants ({pickedMembers.length} / 1,000)
              </div>
              <div className="flex flex-wrap gap-2">
                {pickedMembers.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center gap-2 pr-2.5 pl-1.5 py-1 rounded-full bg-[#F4F7FB] dark:bg-slate-800 text-xs font-semibold"
                  >
                    <span className="w-6 h-6 rounded-full bg-[#0A192F] text-white flex items-center justify-center text-[11px]">
                      {m.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span>{m.name}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={!groupName.trim()}
            className="w-full h-12 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-40"
          >
            Create Group
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#0B121F]">
      {/* Clean Single Header Row */}
      <div className="h-14 px-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {mode === 'create_group' && filtered.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold"
            >
              {selectedIds.size === filtered.length ? 'Clear' : 'Select All'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            aria-label="Add registered contact"
            className="w-10 h-10 rounded-full flex items-center justify-center text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
          >
            <UserPlus className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="px-4 pb-2.5 shrink-0">
        <div className="h-10 px-3.5 rounded-full bg-[#F4F7FB] dark:bg-slate-800/90 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search registered VOXA contacts..."
            className="flex-1 bg-transparent text-xs outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-6 space-y-1">
        {/* WhatsApp-style quick shortcuts when opening New Chat */}
        {mode === 'direct_chat' && (
          <div className="pb-1 space-y-0.5">
            {onSwitchToGroupMode && (
              <button
                type="button"
                onClick={onSwitchToGroupMode}
                className="w-full px-3 py-2.5 rounded-2xl flex items-center gap-3.5 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/50"
              >
                <div className="w-11 h-11 rounded-full bg-[#059669] text-white flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <span className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                  New group
                </span>
              </button>
            )}
            {onGoToBroadcastSelect && (
              <button
                type="button"
                onClick={onGoToBroadcastSelect}
                className="w-full px-3 py-2.5 rounded-2xl flex items-center gap-3.5 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/50"
              >
                <div className="w-11 h-11 rounded-full bg-[#0A192F] text-emerald-400 flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5" />
                </div>
                <span className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                  New broadcast
                </span>
              </button>
            )}
          </div>
        )}

        {/* Add Registered Contact Form (Opens only when top Add Contact button is clicked) */}
        {showAddForm && (
          <form
            onSubmit={handleSaveContact}
            className="mx-2 my-2 p-4 rounded-3xl bg-[#F4F7FB] dark:bg-slate-900 space-y-2.5"
          >
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Add registered VOXA contact
            </div>
            <input
              type="text"
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Contact name"
              className="w-full h-10 px-3.5 rounded-2xl bg-white dark:bg-slate-800 text-xs outline-none"
            />
            <input
              type="tel"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Registered mobile number (+1...)"
              className="w-full h-10 px-3.5 rounded-2xl bg-white dark:bg-slate-800 text-xs outline-none"
            />
            <button
              type="submit"
              className="w-full h-10 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-emerald-700"
            >
              Save Contact
            </button>
          </form>
        )}

        {/* Registered Contacts Header Count */}
        <div className="px-3 pt-2 pb-1 text-xs font-semibold text-slate-500 tabular-nums">
          Contacts on VOXA ({filtered.length})
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            No registered VOXA contacts found.
          </div>
        ) : (
          filtered.map((c) => {
            const selected = selectedIds.has(c.id);
            if (mode === 'start_call') {
              return (
                <div
                  key={c.id}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-slate-100/80 dark:hover:bg-slate-800/45"
                >
                  <div className="w-11 h-11 rounded-full bg-[#0A192F] text-white flex items-center justify-center font-semibold shrink-0">
                    {c.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[15px] font-semibold truncate">{c.name}</div>
                    <div className="text-xs text-slate-500 truncate">{c.phone}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartCall(c.name, 'audio', c.avatar)}
                      aria-label={`Audio call ${c.name}`}
                      className="w-10 h-10 rounded-full flex items-center justify-center text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                    >
                      <Phone className="w-4.5 h-4.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall(c.name, 'video', c.avatar)}
                      aria-label={`Video call ${c.name}`}
                      className="w-10 h-10 rounded-full flex items-center justify-center text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                    >
                      <Video className="w-4.5 h-4.5" />
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  if (mode === 'direct_chat') {
                    onSelectDirectChat(c);
                  } else {
                    const next = new Set(selectedIds);
                    if (selected) next.delete(c.id);
                    else next.add(c.id);
                    setSelectedIds(next);
                  }
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-left transition-colors ${
                  selected
                    ? 'bg-emerald-50/90 dark:bg-emerald-950/40'
                    : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/45'
                }`}
              >
                <div className="w-11 h-11 rounded-full bg-[#0A192F] text-white flex items-center justify-center font-semibold shrink-0">
                  {c.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-semibold truncate">{c.name}</div>
                  <div className="text-xs text-slate-500 truncate">{c.phone}</div>
                </div>
                {mode === 'create_group' && (
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                      selected
                        ? 'bg-[#059669] text-white'
                        : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>

      {mode === 'create_group' && (
        <div className="p-4 shrink-0">
          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={() => setGroupStep('details')}
            className="w-full h-11 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-40"
          >
            Next ({selectedIds.size})
          </button>
        </div>
      )}
    </div>
  );
};
