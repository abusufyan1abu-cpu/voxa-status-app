import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Megaphone,
  Plus,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { PreviewBroadcastList, PreviewContact } from '../data/previewData';

interface Props {
  lists: PreviewBroadcastList[];
  contacts: PreviewContact[];
  selectedListId: string | null;
  showBackToSettings?: boolean;
  externalCreateTrigger?: number;
  onBackToSettings?: () => void;
  onSelectList: (list: PreviewBroadcastList) => void;
  onAddContact: (name: string, phone: string) => PreviewContact;
  onCreateList: (name: string, recipients: PreviewContact[]) => void;
}

export const VoxaBroadcastsView: React.FC<Props> = ({
  lists,
  contacts,
  selectedListId,
  showBackToSettings = false,
  externalCreateTrigger = 0,
  onBackToSettings,
  onSelectList,
  onAddContact,
  onCreateList,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [step, setStep] = useState<'contacts' | 'name'>('contacts');

  const [broadcastName, setBroadcastName] = useState('');
  const [contactSearch, setContactSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showAddForm, setShowAddForm] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickPhone, setQuickPhone] = useState('');

  useEffect(() => {
    if (externalCreateTrigger > 0) {
      setStep('contacts');
      setSelectedIds(new Set());
      setBroadcastName('');
      setContactSearch('');
      setShowAddForm(false);
      setCreating(true);
    }
  }, [externalCreateTrigger]);

  // Show strictly mobile contacts already registered on VOXA
  const eligibleContacts = contacts.filter(
    (c) => c.isRegistered !== false && !c.blocked && c.consentStatus !== 'unsubscribed'
  );

  const filteredContacts = eligibleContacts.filter(
    (c) =>
      c.name.toLowerCase().includes(contactSearch.trim().toLowerCase()) ||
      c.phone.toLowerCase().includes(contactSearch.trim().toLowerCase())
  );

  const filteredLists = lists.filter((l) =>
    l.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  const startNewBroadcast = () => {
    setStep('contacts');
    setSelectedIds(new Set());
    setBroadcastName('');
    setContactSearch('');
    setCreating(true);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredContacts.length && filteredContacts.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredContacts.map((c) => c.id)));
    }
  };

  const handleQuickAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickName.trim() || !quickPhone.trim()) return;
    const duplicate = contacts.find((c) => c.phone === quickPhone.trim());
    if (duplicate) {
      setSelectedIds((prev) => new Set(prev).add(duplicate.id));
    } else {
      const created = onAddContact(quickName.trim(), quickPhone.trim());
      setSelectedIds((prev) => new Set(prev).add(created.id));
    }
    setQuickName('');
    setQuickPhone('');
    setShowAddForm(false);
  };

  const handleFinishCreate = () => {
    const selectedContacts = eligibleContacts.filter((c) => selectedIds.has(c.id));
    const finalName =
      broadcastName.trim() || `Broadcast (${selectedContacts.length})`;
    onCreateList(finalName, selectedContacts);
    setBroadcastName('');
    setSelectedIds(new Set());
    setContactSearch('');
    setStep('contacts');
    setCreating(false);
  };

  if (creating) {
    return (
      <div className="h-full flex flex-col bg-white dark:bg-[#0B121F]">
        <div className="px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (step === 'name') setStep('contacts');
                else setCreating(false);
              }}
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {step === 'contacts' ? 'Select Contacts' : 'Broadcast Name'}
              </div>
              <div className="text-xs text-slate-500">
                {selectedIds.size} selected · Unlimited recipients
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {step === 'contacts' && (
              <button
                type="button"
                onClick={() => setShowAddForm((v) => !v)}
                aria-label="Add registered contact"
                className="w-9 h-9 rounded-full flex items-center justify-center text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
              >
                <UserPlus className="w-4.5 h-4.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setCreating(false);
                setShowAddForm(false);
              }}
              className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {step === 'contacts' ? (
          <>
            <div className="px-4 space-y-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <div className="flex-1 h-10 px-3.5 rounded-full bg-[#F4F7FB] dark:bg-slate-800/90 flex items-center gap-2">
                  <Search className="w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                    placeholder="Search registered contacts..."
                    className="flex-1 bg-transparent text-xs outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  disabled={filteredContacts.length === 0}
                  className="px-3.5 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold disabled:opacity-40"
                >
                  Select All
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
              {showAddForm && (
                <div className="p-4 rounded-3xl bg-[#F4F7FB] dark:bg-slate-900 space-y-3 mb-2">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Add registered VOXA contact
                  </div>
                  <form onSubmit={handleQuickAddContact} className="space-y-2">
                    <input
                      type="text"
                      autoFocus
                      value={quickName}
                      onChange={(e) => setQuickName(e.target.value)}
                      placeholder="Contact name"
                      className="w-full h-10 px-3.5 rounded-2xl bg-white dark:bg-slate-800 text-xs outline-none"
                    />
                    <input
                      type="tel"
                      value={quickPhone}
                      onChange={(e) => setQuickPhone(e.target.value)}
                      placeholder="Mobile number (+1...)"
                      className="w-full h-10 px-3.5 rounded-2xl bg-white dark:bg-slate-800 text-xs outline-none"
                    />
                    <button
                      type="submit"
                      className="w-full h-9 rounded-full bg-[#059669] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Save Contact</span>
                    </button>
                  </form>
                </div>
              )}

              {filteredContacts.length === 0 ? (
                <div className="px-4 py-10 text-center text-xs text-slate-500">
                  No registered VOXA contacts found.
                </div>
              ) : (
                filteredContacts.map((c) => {
                  const selected = selectedIds.has(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        const next = new Set(selectedIds);
                        if (selected) next.delete(c.id);
                        else next.add(c.id);
                        setSelectedIds(next);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-left transition-colors ${
                        selected
                          ? 'bg-emerald-50/90 dark:bg-emerald-950/40'
                          : 'hover:bg-slate-100/75 dark:hover:bg-slate-800/45'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-full bg-[#0A192F] text-white flex items-center justify-center text-sm font-semibold shrink-0">
                        {c.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold truncate">{c.name}</div>
                        <div className="text-xs text-slate-500 truncate">{c.phone}</div>
                      </div>
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center ${
                          selected
                            ? 'bg-[#059669] text-white'
                            : 'bg-slate-200 dark:bg-slate-700'
                        }`}
                      >
                        {selected && <Check className="w-3.5 h-3.5" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="p-4 shrink-0">
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => setStep('name')}
                className="w-full h-11 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-40 transition-colors"
              >
                Next: Broadcast Name ({selectedIds.size})
              </button>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col justify-between p-4">
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                {selectedIds.size} eligible recipient{selectedIds.size === 1 ? '' : 's'} selected.
              </p>
              <input
                type="text"
                autoFocus
                value={broadcastName}
                onChange={(e) => setBroadcastName(e.target.value)}
                placeholder="Enter broadcast name (e.g. Wholesale Partners)"
                className="w-full h-12 px-4 rounded-2xl bg-[#F4F7FB] dark:bg-slate-800/90 text-sm outline-none focus:ring-2 focus:ring-emerald-600/35"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep('contacts')}
                className="flex-1 h-11 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleFinishCreate}
                className="flex-[2] h-11 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700"
              >
                Create &amp; Broadcast
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      {showBackToSettings && onBackToSettings && (
        <div className="px-4 pb-2 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onBackToSettings}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Settings</span>
          </button>

          <button
            type="button"
            onClick={startNewBroadcast}
            className="px-4 py-2 rounded-full bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Broadcast</span>
          </button>
        </div>
      )}

      <div className="px-4 pb-2 shrink-0">
        <div className="h-10 px-3.5 rounded-full bg-[#F4F7FB] dark:bg-slate-800/90 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search broadcasts..."
            className="flex-1 bg-transparent text-xs outline-none"
          />
        </div>
      </div>

      {filteredLists.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
          <div className="w-14 h-14 rounded-3xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-4">
            <Megaphone className="w-6 h-6" />
          </div>
          <div className="text-[16px] font-semibold text-slate-900 dark:text-slate-100">
            {searchQuery.trim() ? 'No matching broadcasts' : 'No broadcasts yet'}
          </div>
          {!searchQuery.trim() && (
            <button
              type="button"
              onClick={startNewBroadcast}
              className="mt-5 px-5 py-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
            >
              New Broadcast
            </button>
          )}
        </div>
      ) : (
        <div className="px-2 pb-6 space-y-1">
          {filteredLists.map((list) => {
            const active = list.id === selectedListId;
            return (
              <button
                key={list.id}
                type="button"
                onClick={() => onSelectList(list)}
                className={`w-full flex items-center gap-3.5 px-3 py-3 rounded-2xl text-left transition-colors ${
                  active
                    ? 'bg-emerald-50/85 dark:bg-emerald-950/40'
                    : 'hover:bg-slate-100/75 dark:hover:bg-slate-800/45'
                }`}
              >
                <div className="w-12 h-12 rounded-2xl bg-[#0A192F] text-emerald-400 flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5" />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {list.name}
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                      {list.lastSentAt}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {list.lastMessagePreview}
                  </p>
                  <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                    {list.recipients.length} recipient{list.recipients.length === 1 ? '' : 's'}
                  </div>
                </div>

                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
