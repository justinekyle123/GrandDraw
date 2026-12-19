import {useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent} from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {Participant, RaffleGroup} from '../types/raffle';
import {
  buildParticipantsFromEntries,
  downloadCsvFile,
  parseParticipantsText,
  SAMPLE_CSV_CONTENT,
} from '../utils/csv';

type EntryTab = 'single' | 'bulk' | 'csv';

interface ParticipantPanelProps {
  participants: Participant[];
  groups: RaffleGroup[];
  drawnParticipantIds: Set<string>;
  excludePastWinners: boolean;
  onToggleExcludePastWinners: () => void;
  onAddParticipants: (newParticipants: Participant[]) => void;
  onRemoveParticipant: (id: string) => void;
  onChangeParticipantGroup: (participantId: string, groupId: string) => void;
  onCreateGroup: (name: string) => RaffleGroup | null;
  onRenameGroup: (groupId: string, name: string) => boolean;
  onDeleteGroup: (groupId: string) => void;
  onResolveOrCreateGroupByName: (name: string) => string;
  onDeduplicateParticipants: () => number;
  onClearAllParticipants: () => void;
  isDrawRunning: boolean;
}

export function ParticipantPanel({
  participants,
  groups,
  drawnParticipantIds,
  excludePastWinners,
  onToggleExcludePastWinners,
  onAddParticipants,
  onRemoveParticipant,
  onChangeParticipantGroup,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onResolveOrCreateGroupByName,
  onDeduplicateParticipants,
  onClearAllParticipants,
  isDrawRunning,
}: ParticipantPanelProps) {
  const [entryTab, setEntryTab] = useState<EntryTab>('single');
  const [singleName, setSingleName] = useState('');
  const [singleDetail, setSingleDetail] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [targetGroupId, setTargetGroupId] = useState<string>(() => groups[0]?.id ?? '');
  const [filterGroupId, setFilterGroupId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const [showGroupManager, setShowGroupManager] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');

  const [feedback, setFeedback] = useState<{type: 'success' | 'error'; message: string} | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!groups.some((g) => g.id === targetGroupId) && groups[0]) {
      setTargetGroupId(groups[0].id);
    }
    if (filterGroupId !== 'ALL' && !groups.some((g) => g.id === filterGroupId)) {
      setFilterGroupId('ALL');
    }
  }, [groups, targetGroupId, filterGroupId]);

  const groupNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      map.set(g.id, g.name);
    }
    return map;
  }, [groups]);

  const groupMemberCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const g of groups) counts[g.id] = 0;
    for (const p of participants) {
      counts[p.groupId] = (counts[p.groupId] ?? 0) + 1;
    }
    return counts;
  }, [groups, participants]);

  const showFeedback = (type: 'success' | 'error', message: string) => {
    setFeedback({type, message});
    window.setTimeout(() => {
      setFeedback((current) => (current?.message === message ? null : current));
    }, 4500);
  };

  const handleCreateGroupSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    const created = onCreateGroup(trimmed);
    if (!created) {
      showFeedback('error', `Group "${trimmed}" already exists.`);
      return;
    }
    setNewGroupName('');
    setTargetGroupId(created.id);
    showFeedback('success', `Created group "${created.name}".`);
  };

  const handleSaveGroupRename = (groupId: string) => {
    const trimmed = editingGroupName.trim();
    if (!trimmed) {
      setEditingGroupId(null);
      return;
    }
    const ok = onRenameGroup(groupId, trimmed);
    if (!ok) {
      showFeedback('error', `Another group already uses the name "${trimmed}".`);
      return;
    }
    setEditingGroupId(null);
    showFeedback('success', `Renamed group to "${trimmed}".`);
  };

  const activeTargetGroupId = targetGroupId || groups[0]?.id || '';

  const handleSingleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = singleName.trim();
    if (!trimmedName || !activeTargetGroupId) return;

    const added = buildParticipantsFromEntries(
      [{name: trimmedName, detail: singleDetail.trim() || undefined}],
      'manual',
      participants.length,
      activeTargetGroupId,
    );
    onAddParticipants(added);
    setSingleName('');
    setSingleDetail('');
    const grpLabel = groupNameMap.get(activeTargetGroupId) ?? 'pool';
    showFeedback('success', `Added ${trimmedName} to ${grpLabel}.`);
  };

  const bulkParsed = useMemo(() => parseParticipantsText(bulkText), [bulkText]);

  const handleBulkSubmit = () => {
    if (bulkParsed.entries.length === 0 || !activeTargetGroupId) return;
    const added = buildParticipantsFromEntries(
      bulkParsed.entries,
      'manual',
      participants.length,
      activeTargetGroupId,
      onResolveOrCreateGroupByName,
    );
    onAddParticipants(added);
    setBulkText('');
    showFeedback(
      'success',
      `Added ${added.length} ${added.length === 1 ? 'participant' : 'participants'}.`,
    );
  };

  const processCsvText = (text: string, sourceLabel: string) => {
    const result = parseParticipantsText(text);
    if (result.entries.length === 0) {
      showFeedback(
        'error',
        `No valid participant names found in ${sourceLabel}. Check that the first column or a "Name" column is populated.`,
      );
      return;
    }

    const added = buildParticipantsFromEntries(
      result.entries,
      'csv',
      participants.length,
      activeTargetGroupId,
      onResolveOrCreateGroupByName,
    );
    onAddParticipants(added);
    showFeedback(
      'success',
      `Imported ${added.length} ${added.length === 1 ? 'participant' : 'participants'} from ${sourceLabel}.`,
    );
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      processCsvText(text, file.name);
    } catch {
      showFeedback('error', `Could not read ${file.name}.`);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isDrawRunning) return;
    const file = e.dataTransfer.files?.[0];
    void handleFileSelected(file);
  };

  const handleLoadSample = () => {
    processCsvText(SAMPLE_CSV_CONTENT, 'sample guest list');
  };

  const handleDeduplicate = () => {
    const removed = onDeduplicateParticipants();
    if (removed > 0) {
      showFeedback(
        'success',
        `Removed ${removed} duplicate ${removed === 1 ? 'entry' : 'entries'}.`,
      );
    } else {
      showFeedback('success', 'No duplicate participant names found.');
    }
  };

  const filteredParticipants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return participants.filter((p) => {
      if (filterGroupId !== 'ALL' && p.groupId !== filterGroupId) {
        return false;
      }
      if (!q) return true;
      const gName = groupNameMap.get(p.groupId)?.toLowerCase() ?? '';
      return (
        p.name.toLowerCase().includes(q) ||
        (p.detail?.toLowerCase().includes(q) ?? false) ||
        p.ticketNumber.toLowerCase().includes(q) ||
        gName.includes(q)
      );
    });
  }, [participants, filterGroupId, searchQuery, groupNameMap]);

  const duplicateCount = useMemo(() => {
    const seen = new Set<string>();
    let dupes = 0;
    for (const p of participants) {
      const key = p.name.trim().toLowerCase();
      if (seen.has(key)) dupes++;
      else seen.add(key);
    }
    return dupes;
  }, [participants]);

  return (
    <div className="flex h-full flex-col rounded-xl border border-slate-200 bg-white">
      {/* Entry Controls Header */}
      <div className="border-b border-slate-200 p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900">Participants</h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {participants.length}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowGroupManager((v) => !v)}
            className="text-xs font-semibold text-rose-600 transition-colors hover:text-rose-700 whitespace-nowrap"
          >
            {showGroupManager ? 'Done' : `Manage Groups (${groups.length})`}
          </button>
        </div>

        {/* Inline Group Manager */}
        {showGroupManager && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-[#F8F9FB] p-3 space-y-3">
            <form onSubmit={handleCreateGroupSubmit} className="flex gap-2">
              <label htmlFor="new-group-name" className="sr-only">
                New group name
              </label>
              <input
                id="new-group-name"
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                disabled={isDrawRunning}
                placeholder="New group (e.g. Members, VIP)"
                className="h-9 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newGroupName.trim() || isDrawRunning}
                className="inline-flex h-9 items-center gap-1 rounded-md bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>

            <ul className="divide-y divide-slate-200">
              {groups.map((group) => {
                const isEditing = editingGroupId === group.id;
                const count = groupMemberCounts[group.id] ?? 0;
                return (
                  <li key={group.id} className="flex items-center justify-between gap-2 py-2">
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-1.5">
                        <input
                          type="text"
                          value={editingGroupName}
                          onChange={(e) => setEditingGroupName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveGroupRename(group.id);
                            } else if (e.key === 'Escape') {
                              setEditingGroupId(null);
                            }
                          }}
                          autoFocus
                          className="h-8 min-w-0 flex-1 rounded-md border border-slate-900 bg-white px-2.5 text-xs text-slate-900 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveGroupRename(group.id)}
                          className="inline-flex h-8 items-center rounded-md bg-slate-900 px-2.5 text-xs font-semibold text-white"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingGroupId(null)}
                          className="inline-flex h-8 items-center px-1.5 text-xs text-slate-500 hover:text-slate-900"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 flex-1 flex items-center gap-2 text-xs">
                          <span className="truncate font-medium text-slate-800">{group.name}</span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                            {count}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={isDrawRunning}
                            onClick={() => {
                              setEditingGroupId(group.id);
                              setEditingGroupName(group.name);
                            }}
                            aria-label={`Rename ${group.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-40"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={isDrawRunning || groups.length <= 1}
                            onClick={() => onDeleteGroup(group.id)}
                            title={
                              groups.length <= 1
                                ? 'At least one group is required'
                                : `Delete ${group.name}`
                            }
                            aria-label={`Delete ${group.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Segmented Control for Entry Method */}
        <div
          role="tablist"
          aria-label="Participant entry method"
          className="mt-4 grid grid-cols-3 gap-1 rounded-lg bg-[#F4F5F8] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={entryTab === 'single'}
            onClick={() => setEntryTab('single')}
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              entryTab === 'single'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Single</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={entryTab === 'bulk'}
            onClick={() => setEntryTab('bulk')}
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              entryTab === 'bulk'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Paste List</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={entryTab === 'csv'}
            onClick={() => setEntryTab('csv')}
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              entryTab === 'csv'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>CSV Import</span>
          </button>
        </div>

        {/* Target Group Selector for new entries */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <label htmlFor="target-group-select" className="text-xs text-slate-500 whitespace-nowrap">
            Assign to group
          </label>
          <select
            id="target-group-select"
            value={activeTargetGroupId}
            onChange={(e) => setTargetGroupId(e.target.value)}
            disabled={isDrawRunning}
            className="h-8 min-w-0 max-w-[190px] flex-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-slate-900 focus:outline-none disabled:opacity-60"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        {/* Tab 1: Single Manual Entry */}
        {entryTab === 'single' && (
          <form onSubmit={handleSingleSubmit} className="mt-3 space-y-2.5">
            <div>
              <label htmlFor="participant-name" className="sr-only">
                Participant Name
              </label>
              <input
                id="participant-name"
                type="text"
                value={singleName}
                onChange={(e) => setSingleName(e.target.value)}
                disabled={isDrawRunning}
                placeholder="Full name (required)"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
              />
            </div>
            <div className="flex gap-2">
              <label htmlFor="participant-detail" className="sr-only">
                Email, Ticket, or Company (optional)
              </label>
              <input
                id="participant-detail"
                type="text"
                value={singleDetail}
                onChange={(e) => setSingleDetail(e.target.value)}
                disabled={isDrawRunning}
                placeholder="Email, team, or note (optional)"
                className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!singleName.trim() || isDrawRunning}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 whitespace-nowrap shrink-0"
              >
                Add
              </button>
            </div>
          </form>
        )}

        {/* Tab 2: Bulk Paste */}
        {entryTab === 'bulk' && (
          <div className="mt-3 space-y-2.5">
            <label htmlFor="bulk-paste-input" className="block text-xs text-slate-500">
              One participant per line (supports <code className="text-slate-700">Name</code> or{' '}
              <code className="text-slate-700">Name, Email</code>)
            </label>
            <textarea
              id="bulk-paste-input"
              rows={4}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              disabled={isDrawRunning}
              placeholder={'Maya Lin, maya@northstar.io\nJordan Alvarez\nPriya Patel'}
              className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500 tabular-nums">
                {bulkParsed.entries.length} valid{' '}
                {bulkParsed.entries.length === 1 ? 'entry' : 'entries'} detected
              </span>
              <button
                type="button"
                onClick={handleBulkSubmit}
                disabled={bulkParsed.entries.length === 0 || isDrawRunning}
                className="inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 whitespace-nowrap shrink-0"
              >
                Add All
              </button>
            </div>
          </div>
        )}

        {/* Tab 3: CSV Import */}
        {entryTab === 'csv' && (
          <div className="mt-3 space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!isDrawRunning) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-5 text-center transition-colors ${
                isDragging
                  ? 'border-rose-500 bg-rose-50'
                  : 'border-slate-300 bg-[#F8F9FB] hover:border-slate-400'
              }`}
            >
              <Upload className="h-5 w-5 text-rose-600" />
              <p className="mt-2 text-xs font-medium text-slate-800">
                Drop a CSV or TXT file here
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Auto-maps Name, Email, and optional Group column
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                disabled={isDrawRunning}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  void handleFileSelected(file);
                  e.target.value = '';
                }}
                className="sr-only"
              />
              <button
                type="button"
                disabled={isDrawRunning}
                onClick={() => fileInputRef.current?.click()}
                className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Choose CSV File</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                disabled={isDrawRunning}
                onClick={handleLoadSample}
                className="font-semibold text-rose-600 transition-colors hover:text-rose-700 disabled:opacity-50"
              >
                Load 12 sample guests
              </button>
              <button
                type="button"
                onClick={() => downloadCsvFile('sample-participants.csv', SAMPLE_CSV_CONTENT)}
                className="inline-flex items-center gap-1 text-slate-500 transition-colors hover:text-slate-900"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Sample CSV</span>
              </button>
            </div>
          </div>
        )}

        {/* Action Feedback Notice */}
        {feedback && (
          <div
            role="status"
            className={`mt-3 flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {feedback.type === 'success' && <Check className="h-3.5 w-3.5 shrink-0" />}
              <span>{feedback.message}</span>
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Dismiss notice"
              className="text-current opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Roster Toolbar & Filters */}
      <div className="border-b border-slate-200 px-5 py-3 space-y-3">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search participants..."
              aria-label="Search participants"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <select
            value={filterGroupId}
            onChange={(e) => setFilterGroupId(e.target.value)}
            aria-label="Filter roster by group"
            className="h-9 max-w-[140px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            <option value="ALL">All Groups</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="flex cursor-pointer items-center gap-2 text-slate-600 select-none">
            <input
              type="checkbox"
              checked={excludePastWinners}
              onChange={onToggleExcludePastWinners}
              disabled={isDrawRunning}
              className="h-4 w-4 rounded border-slate-300 accent-rose-600"
            />
            <span>Exclude past winners</span>
          </label>

          <div className="flex items-center gap-3">
            {duplicateCount > 0 && (
              <button
                type="button"
                disabled={isDrawRunning}
                onClick={handleDeduplicate}
                className="font-semibold text-rose-600 hover:text-rose-700 disabled:opacity-50"
              >
                Deduplicate ({duplicateCount})
              </button>
            )}

            {participants.length > 0 && !confirmClear && (
              <button
                type="button"
                disabled={isDrawRunning}
                onClick={() => setConfirmClear(true)}
                className="text-slate-500 transition-colors hover:text-rose-600 disabled:opacity-50"
              >
                Clear list
              </button>
            )}

            {confirmClear && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearAllParticipants();
                    setConfirmClear(false);
                  }}
                  className="font-semibold text-rose-600 hover:text-rose-700"
                >
                  Confirm clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-slate-500 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Participant List */}
      <div className="stage-scroll flex-1 overflow-y-auto px-3 py-2 max-h-[340px] lg:max-h-[400px]">
        {participants.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center px-4">
            <p className="text-sm font-semibold text-slate-800">No participants yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Add guests manually above, paste a list, or import a CSV file.
            </p>
            <button
              type="button"
              disabled={isDrawRunning}
              onClick={handleLoadSample}
              className="mt-4 inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
            >
              Load 12 Sample Guests
            </button>
          </div>
        ) : filteredParticipants.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            No participants match the current filter.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filteredParticipants.map((p) => {
              const hasWon = drawnParticipantIds.has(p.id);
              const isExcluded = hasWon && excludePastWinners;
              const groupLabel = groupNameMap.get(p.groupId) ?? 'General';
              return (
                <li
                  key={p.id}
                  className={`flex items-center justify-between gap-2 px-2 py-2.5 transition-colors hover:bg-slate-50 ${
                    isExcluded ? 'opacity-50' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2.5">
                      <span className="w-14 shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                        {p.ticketNumber}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-900">{p.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="text-slate-700">{groupLabel}</span>
                          {p.detail && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[140px]">{p.detail}</span>
                            </>
                          )}
                          {hasWon && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-emerald-700">Winner</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <select
                      aria-label={`Group for ${p.name}`}
                      value={p.groupId}
                      disabled={isDrawRunning}
                      onChange={(e) => onChangeParticipantGroup(p.id, e.target.value)}
                      className="h-7 max-w-[104px] truncate rounded border border-slate-200 bg-white px-1.5 text-[11px] text-slate-700 focus:border-slate-900 focus:outline-none disabled:opacity-40"
                    >
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={isDrawRunning}
                      onClick={() => onRemoveParticipant(p.id)}
                      aria-label={`Remove ${p.name}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
