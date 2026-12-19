import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ConfettiCanvas} from './components/ConfettiCanvas';
import {DrawStage} from './components/DrawStage';
import {ParticipantPanel} from './components/ParticipantPanel';
import {WinnersLog} from './components/WinnersLog';
import type {Participant, RaffleGroup, RaffleSettings, WinnerRecord} from './types/raffle';
import {soundEngine} from './utils/sound';

const STORAGE_KEY = 'granddraw-raffle-state-v1';

interface StoredState {
  groups: RaffleGroup[];
  participants: Participant[];
  winners: WinnerRecord[];
  settings: RaffleSettings;
}

const DEFAULT_GROUPS: RaffleGroup[] = [
  {id: 'grp-members', name: 'Members'},
  {id: 'grp-visitors', name: 'Invites/Visitor'},
];

const DEFAULT_SETTINGS: RaffleSettings = {
  excludePastWinners: true,
  soundEnabled: true,
  prizeTitle: 'Grand Prize Draw',
  selectedDrawGroupId: 'ALL',
  dualGroupIds: ['grp-members', 'grp-visitors'],
};

function resolveDefaultDualPair(
  groups: RaffleGroup[],
  candidate?: [string, string],
): [string, string] {
  const validIds = new Set(groups.map((g) => g.id));
  if (
    Array.isArray(candidate) &&
    candidate.length === 2 &&
    validIds.has(candidate[0]) &&
    validIds.has(candidate[1]) &&
    candidate[0] !== candidate[1]
  ) {
    return [candidate[0], candidate[1]];
  }
  const membersGrp = groups.find((g) => /member/i.test(g.name));
  const inviteGrp = groups.find((g) => /invite|visitor|guest/i.test(g.name) && g.id !== membersGrp?.id);
  const first = membersGrp?.id ?? groups[0]?.id ?? '';
  const second = inviteGrp?.id ?? groups.find((g) => g.id !== first)?.id ?? first;
  return [first, second];
}

function loadInitialState(): StoredState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        groups: DEFAULT_GROUPS,
        participants: [],
        winners: [],
        settings: DEFAULT_SETTINGS,
      };
    }

    const parsed = JSON.parse(raw) as Partial<StoredState>;
    const groups =
      Array.isArray(parsed.groups) && parsed.groups.length > 0
        ? parsed.groups.filter((g) => g && typeof g.id === 'string' && typeof g.name === 'string')
        : DEFAULT_GROUPS;

    const validGroupIds = new Set(groups.map((g) => g.id));
    const fallbackGroupId = groups[0].id;

    const participants = Array.isArray(parsed.participants)
      ? parsed.participants.map((p) => ({
          ...p,
          groupId: p.groupId && validGroupIds.has(p.groupId) ? p.groupId : fallbackGroupId,
        }))
      : [];

    const winners = Array.isArray(parsed.winners)
      ? parsed.winners.map((w) => ({
          ...w,
          groupName: w.groupName || 'General',
        }))
      : [];

    const selectedDrawGroupId =
      parsed.settings?.selectedDrawGroupId &&
      (parsed.settings.selectedDrawGroupId === 'ALL' ||
        (parsed.settings.selectedDrawGroupId === 'DUAL' && groups.length >= 2) ||
        validGroupIds.has(parsed.settings.selectedDrawGroupId))
        ? parsed.settings.selectedDrawGroupId
        : 'ALL';

    const dualGroupIds = resolveDefaultDualPair(groups, parsed.settings?.dualGroupIds);

    return {
      groups,
      participants,
      winners,
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
        selectedDrawGroupId,
        dualGroupIds,
      },
    };
  } catch {
    return {
      groups: DEFAULT_GROUPS,
      participants: [],
      winners: [],
      settings: DEFAULT_SETTINGS,
    };
  }
}

export default function App() {
  const initial = useMemo(() => loadInitialState(), []);
  const [groups, setGroups] = useState<RaffleGroup[]>(initial.groups);
  const [participants, setParticipants] = useState<Participant[]>(initial.participants);
  const [winners, setWinners] = useState<WinnerRecord[]>(initial.winners);
  const [settings, setSettings] = useState<RaffleSettings>(initial.settings);

  const [confettiBurstKey, setConfettiBurstKey] = useState(0);
  const [isPresenterMode, setIsPresenterMode] = useState(false);
  const [isDrawRunning, setIsDrawRunning] = useState(false);

  const groupsRef = useRef<RaffleGroup[]>(groups);
  groupsRef.current = groups;

  const stageSectionRef = useRef<HTMLDivElement | null>(null);
  const participantsSectionRef = useRef<HTMLDivElement | null>(null);
  const winnersSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    soundEngine.setEnabled(settings.soundEnabled);
  }, [settings.soundEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({groups, participants, winners, settings}),
      );
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [groups, participants, winners, settings]);

  useEffect(() => {
    if (!isPresenterMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPresenterMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPresenterMode]);

  const groupNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      map.set(g.id, g.name);
    }
    return map;
  }, [groups]);

  const drawnParticipantIds = useMemo(
    () => new Set(winners.map((w) => w.participantId)),
    [winners],
  );

  const allEligibleParticipants = useMemo(() => {
    if (!settings.excludePastWinners) return participants;
    return participants.filter((p) => !drawnParticipantIds.has(p.id));
  }, [participants, drawnParticipantIds, settings.excludePastWinners]);

  const groupEligibleCounts = useMemo(() => {
    const counts: Record<string, number> = {ALL: allEligibleParticipants.length};
    for (const g of groups) counts[g.id] = 0;
    for (const p of allEligibleParticipants) {
      counts[p.groupId] = (counts[p.groupId] ?? 0) + 1;
    }
    return counts;
  }, [allEligibleParticipants, groups]);

  const stageEligibleParticipants = useMemo(() => {
    if (settings.selectedDrawGroupId === 'ALL') return allEligibleParticipants;
    if (settings.selectedDrawGroupId === 'DUAL') {
      const pair = new Set(settings.dualGroupIds);
      return allEligibleParticipants.filter((p) => pair.has(p.groupId));
    }
    return allEligibleParticipants.filter((p) => p.groupId === settings.selectedDrawGroupId);
  }, [allEligibleParticipants, settings.selectedDrawGroupId, settings.dualGroupIds]);

  const stageTotalParticipants = useMemo(() => {
    if (settings.selectedDrawGroupId === 'ALL') return participants.length;
    if (settings.selectedDrawGroupId === 'DUAL') {
      const pair = new Set(settings.dualGroupIds);
      return participants.filter((p) => pair.has(p.groupId)).length;
    }
    return participants.filter((p) => p.groupId === settings.selectedDrawGroupId).length;
  }, [participants, settings.selectedDrawGroupId, settings.dualGroupIds]);

  const handleCreateGroup = useCallback((rawName: string): RaffleGroup | null => {
    const name = rawName.trim();
    if (!name) return null;
    const normalized = name.toLowerCase();
    if (groupsRef.current.some((g) => g.name.trim().toLowerCase() === normalized)) {
      return null;
    }
    const created: RaffleGroup = {
      id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
    };
    const updated = [...groupsRef.current, created];
    groupsRef.current = updated;
    setGroups(updated);
    return created;
  }, []);

  const handleRenameGroup = useCallback((groupId: string, rawName: string): boolean => {
    const name = rawName.trim();
    if (!name) return false;
    const normalized = name.toLowerCase();
    const conflict = groupsRef.current.some(
      (g) => g.id !== groupId && g.name.trim().toLowerCase() === normalized,
    );
    if (conflict) return false;

    const updated = groupsRef.current.map((g) => (g.id === groupId ? {...g, name} : g));
    groupsRef.current = updated;
    setGroups(updated);
    return true;
  }, []);

  const handleDeleteGroup = useCallback((groupId: string) => {
    if (groupsRef.current.length <= 1) return;
    const remaining = groupsRef.current.filter((g) => g.id !== groupId);
    const fallbackId = remaining[0].id;
    groupsRef.current = remaining;
    setGroups(remaining);
    setParticipants((prev) =>
      prev.map((p) => (p.groupId === groupId ? {...p, groupId: fallbackId} : p)),
    );
    setSettings((s) => {
      const nextDual = resolveDefaultDualPair(remaining, s.dualGroupIds);
      const resetMode =
        s.selectedDrawGroupId === groupId ||
        (s.selectedDrawGroupId === 'DUAL' && remaining.length < 2);
      return {
        ...s,
        selectedDrawGroupId: resetMode ? 'ALL' : s.selectedDrawGroupId,
        dualGroupIds: nextDual,
      };
    });
  }, []);

  const handleResolveOrCreateGroupByName = useCallback((rawName: string): string => {
    const name = rawName.trim();
    if (!name) return groupsRef.current[0]?.id ?? '';
    const normalized = name.toLowerCase();
    const existing = groupsRef.current.find((g) => g.name.trim().toLowerCase() === normalized);
    if (existing) return existing.id;

    const created: RaffleGroup = {
      id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
    };
    const updated = [...groupsRef.current, created];
    groupsRef.current = updated;
    setGroups(updated);
    return created.id;
  }, []);

  const handleAddParticipants = useCallback((newEntries: Participant[]) => {
    setParticipants((prev) => [...prev, ...newEntries]);
  }, []);

  const handleRemoveParticipant = useCallback((id: string) => {
    setParticipants((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleChangeParticipantGroup = useCallback((participantId: string, groupId: string) => {
    setParticipants((prev) =>
      prev.map((p) => (p.id === participantId ? {...p, groupId} : p)),
    );
  }, []);

  const handleDeduplicateParticipants = useCallback((): number => {
    const seen = new Set<string>();
    const unique: Participant[] = [];
    let removedCount = 0;
    for (const p of participants) {
      const key = p.name.trim().toLowerCase();
      if (seen.has(key)) {
        removedCount++;
      } else {
        seen.add(key);
        unique.push(p);
      }
    }
    if (removedCount > 0) {
      setParticipants(unique);
    }
    return removedCount;
  }, [participants]);

  const handleClearAllParticipants = useCallback(() => {
    setParticipants([]);
  }, []);

  const handleWinnersConfirmed = useCallback(
    (selectedList: Participant[], prize: string): WinnerRecord[] => {
      const now = Date.now();
      const records: WinnerRecord[] = selectedList.map((participant, idx) => {
        const groupName = groupNameMap.get(participant.groupId) ?? 'General';
        return {
          id: `win-${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
          participantId: participant.id,
          name: participant.name,
          detail: participant.detail,
          groupName,
          ticketNumber: participant.ticketNumber,
          prize,
          drawnAt: now,
        };
      });
      setWinners((prev) => [...records, ...prev]);
      return records;
    },
    [groupNameMap],
  );

  const handleRestoreWinner = useCallback((winnerId: string) => {
    setWinners((prev) => prev.filter((w) => w.id !== winnerId));
  }, []);

  const handleClearWinners = useCallback(() => {
    setWinners([]);
  }, []);

  const fireConfetti = useCallback(() => {
    setConfettiBurstKey((k) => k + 1);
  }, []);

  const scrollToSection = (ref: React.RefObject<HTMLDivElement | null>) => {
    if (isPresenterMode) {
      setIsPresenterMode(false);
    }
    window.setTimeout(() => {
      ref.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
    }, 20);
  };

  return (
    <div className="min-h-screen bg-[#F4F5F8] text-[#111827]">
      <ConfettiCanvas burstKey={confettiBurstKey} />

      {/* Three-Zone Top Bar Contract */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-4">
          <a
            href="#stage"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection(stageSectionRef);
            }}
            className="font-display text-xl font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            GrandDraw
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <button
              type="button"
              onClick={() => scrollToSection(stageSectionRef)}
              className="transition-colors hover:text-slate-950 whitespace-nowrap shrink-0"
            >
              Draw Stage
            </button>
            <button
              type="button"
              onClick={() => scrollToSection(participantsSectionRef)}
              className="transition-colors hover:text-slate-950 whitespace-nowrap shrink-0"
            >
              Participants
            </button>
            <button
              type="button"
              onClick={() => scrollToSection(winnersSectionRef)}
              className="transition-colors hover:text-slate-950 whitespace-nowrap shrink-0"
            >
              Winners Log
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setIsPresenterMode((prev) => !prev)}
              className="inline-flex h-10 items-center rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {isPresenterMode ? 'Organizer View' : 'Presenter Mode'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:py-8">
        {isPresenterMode ? (
          <div ref={stageSectionRef}>
            <DrawStage
              eligibleParticipants={stageEligibleParticipants}
              totalParticipants={stageTotalParticipants}
              groups={groups}
              selectedDrawGroupId={settings.selectedDrawGroupId}
              onSelectDrawGroupId={(selectedDrawGroupId) =>
                setSettings((s) => ({...s, selectedDrawGroupId}))
              }
              dualGroupIds={settings.dualGroupIds}
              onDualGroupIdsChange={(dualGroupIds) => setSettings((s) => ({...s, dualGroupIds}))}
              groupEligibleCounts={groupEligibleCounts}
              prizeTitle={settings.prizeTitle}
              onPrizeTitleChange={(prizeTitle) => setSettings((s) => ({...s, prizeTitle}))}
              soundEnabled={settings.soundEnabled}
              onToggleSound={() => setSettings((s) => ({...s, soundEnabled: !s.soundEnabled}))}
              isPresenterMode={true}
              onTogglePresenterMode={() => setIsPresenterMode(false)}
              onWinnersConfirmed={handleWinnersConfirmed}
              onFireConfetti={fireConfetti}
              onDrawRunningChange={setIsDrawRunning}
              latestWinner={winners[0] ?? null}
              onOpenParticipantsTab={() => scrollToSection(participantsSectionRef)}
              confettiBurstKey={confettiBurstKey}
            />
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
              {/* Primary Focal Stage */}
              <div ref={stageSectionRef} className="lg:col-span-8">
                <DrawStage
                  eligibleParticipants={stageEligibleParticipants}
                  totalParticipants={stageTotalParticipants}
                  groups={groups}
                  selectedDrawGroupId={settings.selectedDrawGroupId}
                  onSelectDrawGroupId={(selectedDrawGroupId) =>
                    setSettings((s) => ({...s, selectedDrawGroupId}))
                  }
                  dualGroupIds={settings.dualGroupIds}
                  onDualGroupIdsChange={(dualGroupIds) => setSettings((s) => ({...s, dualGroupIds}))}
                  groupEligibleCounts={groupEligibleCounts}
                  prizeTitle={settings.prizeTitle}
                  onPrizeTitleChange={(prizeTitle) => setSettings((s) => ({...s, prizeTitle}))}
                  soundEnabled={settings.soundEnabled}
                  onToggleSound={() => setSettings((s) => ({...s, soundEnabled: !s.soundEnabled}))}
                  isPresenterMode={false}
                  onTogglePresenterMode={() => setIsPresenterMode(true)}
                  onWinnersConfirmed={handleWinnersConfirmed}
                  onFireConfetti={fireConfetti}
                  onDrawRunningChange={setIsDrawRunning}
                  latestWinner={winners[0] ?? null}
                  onOpenParticipantsTab={() => scrollToSection(participantsSectionRef)}
                  confettiBurstKey={confettiBurstKey}
                />
              </div>

              {/* Organizer Participant Roster & Import */}
              <div ref={participantsSectionRef} className="lg:col-span-4">
                <ParticipantPanel
                  participants={participants}
                  groups={groups}
                  drawnParticipantIds={drawnParticipantIds}
                  excludePastWinners={settings.excludePastWinners}
                  onToggleExcludePastWinners={() =>
                    setSettings((s) => ({...s, excludePastWinners: !s.excludePastWinners}))
                  }
                  onAddParticipants={handleAddParticipants}
                  onRemoveParticipant={handleRemoveParticipant}
                  onChangeParticipantGroup={handleChangeParticipantGroup}
                  onCreateGroup={handleCreateGroup}
                  onRenameGroup={handleRenameGroup}
                  onDeleteGroup={handleDeleteGroup}
                  onResolveOrCreateGroupByName={handleResolveOrCreateGroupByName}
                  onDeduplicateParticipants={handleDeduplicateParticipants}
                  onClearAllParticipants={handleClearAllParticipants}
                  isDrawRunning={isDrawRunning}
                />
              </div>
            </div>

            {/* Chronological Winners Log */}
            <div ref={winnersSectionRef}>
              <WinnersLog
                winners={winners}
                onRestoreWinner={handleRestoreWinner}
                onClearWinners={handleClearWinners}
                isDrawRunning={isDrawRunning}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
