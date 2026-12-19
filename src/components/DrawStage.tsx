import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Maximize,
  Maximize2,
  Minimize,
  Minimize2,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {DrawPhase, Participant, RaffleGroup, WinnerRecord} from '../types/raffle';
import {pickCryptoRandomIndex} from '../utils/csv';
import {soundEngine} from '../utils/sound';
import {ConfettiCanvas} from './ConfettiCanvas';
import {RaffleBox3D} from './RaffleBox3D';

const DRAW_DURATION_MS = 3000;

interface DrawStageProps {
  eligibleParticipants: Participant[];
  totalParticipants: number;
  groups: RaffleGroup[];
  selectedDrawGroupId: string;
  onSelectDrawGroupId: (groupId: string) => void;
  dualGroupIds: [string, string];
  onDualGroupIdsChange: (pair: [string, string]) => void;
  groupEligibleCounts: Record<string, number>;
  prizeTitle: string;
  onPrizeTitleChange: (value: string) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  isPresenterMode: boolean;
  onTogglePresenterMode: () => void;
  onWinnersConfirmed: (participants: Participant[], prize: string) => WinnerRecord[];
  onFireConfetti: () => void;
  onDrawRunningChange?: (running: boolean) => void;
  latestWinner: WinnerRecord | null;
  onOpenParticipantsTab?: () => void;
  confettiBurstKey?: number;
}

export function DrawStage({
  eligibleParticipants,
  totalParticipants,
  groups,
  selectedDrawGroupId,
  onSelectDrawGroupId,
  dualGroupIds,
  onDualGroupIdsChange,
  groupEligibleCounts,
  prizeTitle,
  onPrizeTitleChange,
  soundEnabled,
  onToggleSound,
  isPresenterMode,
  onTogglePresenterMode,
  onWinnersConfirmed,
  onFireConfetti,
  onDrawRunningChange,
  latestWinner,
  onOpenParticipantsTab,
  confettiBurstKey = 0,
}: DrawStageProps) {
  const [phase, setPhase] = useState<DrawPhase>('IDLE');
  const [remainingMs, setRemainingMs] = useState<number>(DRAW_DURATION_MS);
  const [revealedRecords, setRevealedRecords] = useState<WinnerRecord[]>([]);

  const rafRef = useRef<number | null>(null);
  const poolSizeRef = useRef<number>(0);
  const prizeSnapshotRef = useRef<string>('');
  const isDualRunRef = useRef<boolean>(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === sectionRef.current);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const el = sectionRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // Fullscreen can be blocked by the browser; ignore cleanly.
    }
  }, []);

  const stopTimer = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    onDrawRunningChange?.(phase === 'COUNTDOWN');
  }, [phase, onDrawRunningChange]);

  useEffect(() => {
    return () => stopTimer();
  }, [stopTimer]);

  const groupNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      map.set(g.id, g.name);
    }
    return map;
  }, [groups]);

  const isDualMode = selectedDrawGroupId === 'DUAL' && groups.length >= 2;
  const dualGroupAId = dualGroupIds[0];
  const dualGroupBId = dualGroupIds[1];
  const dualGroupAName = groupNameMap.get(dualGroupAId) ?? 'Group 1';
  const dualGroupBName = groupNameMap.get(dualGroupBId) ?? 'Group 2';

  const dualPoolA = useMemo(
    () => eligibleParticipants.filter((p) => p.groupId === dualGroupAId),
    [eligibleParticipants, dualGroupAId],
  );
  const dualPoolB = useMemo(
    () => eligibleParticipants.filter((p) => p.groupId === dualGroupBId),
    [eligibleParticipants, dualGroupBId],
  );

  const activeGroupLabel = isDualMode
    ? `${dualGroupAName} + ${dualGroupBName}`
    : selectedDrawGroupId === 'ALL'
      ? 'All Groups'
      : (groupNameMap.get(selectedDrawGroupId) ?? 'Selected Group');

  const dualMissingGroup = useMemo(() => {
    if (!isDualMode) return null;
    if (dualGroupAId === dualGroupBId) {
      return 'Select two different groups for a simultaneous draw.';
    }
    const missingA = dualPoolA.length === 0;
    const missingB = dualPoolB.length === 0;
    if (missingA && missingB) {
      return `Both ${dualGroupAName} and ${dualGroupBName} need at least 1 eligible ticket.`;
    }
    if (missingA) {
      return `${dualGroupAName} needs at least 1 eligible ticket.`;
    }
    if (missingB) {
      return `${dualGroupBName} needs at least 1 eligible ticket.`;
    }
    return null;
  }, [isDualMode, dualGroupAId, dualGroupBId, dualPoolA.length, dualPoolB.length, dualGroupAName, dualGroupBName]);

  const canDraw = isDualMode
    ? dualMissingGroup === null && phase !== 'COUNTDOWN'
    : eligibleParticipants.length > 0 && phase !== 'COUNTDOWN';

  const startDraw = useCallback(() => {
    if (phase === 'COUNTDOWN') return;

    let selectedWinners: Participant[] = [];
    let activePoolCount = 0;

    if (isDualMode) {
      if (dualGroupAId === dualGroupBId || dualPoolA.length === 0 || dualPoolB.length === 0) {
        return;
      }
      const winnerA = dualPoolA[pickCryptoRandomIndex(dualPoolA.length)];
      const winnerB = dualPoolB[pickCryptoRandomIndex(dualPoolB.length)];
      selectedWinners = [winnerA, winnerB];
      activePoolCount = dualPoolA.length + dualPoolB.length;
      isDualRunRef.current = true;
    } else {
      if (eligibleParticipants.length === 0) return;
      const pool = [...eligibleParticipants];
      const winner = pool[pickCryptoRandomIndex(pool.length)];
      selectedWinners = [winner];
      activePoolCount = pool.length;
      isDualRunRef.current = false;
    }

    soundEngine.unlock();
    soundEngine.playStartChime();

    poolSizeRef.current = activePoolCount;
    prizeSnapshotRef.current = prizeTitle.trim() || 'Grand Prize';

    setRevealedRecords([]);
    setRemainingMs(DRAW_DURATION_MS);
    setPhase('COUNTDOWN');

    let lastWholeSecond = Math.ceil(DRAW_DURATION_MS / 1000);
    let lastRustleTime = performance.now();
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const left = Math.max(0, DRAW_DURATION_MS - elapsed);
      const t = Math.min(1, elapsed / DRAW_DURATION_MS);

      setRemainingMs(left);

      const currentWholeSecond = Math.ceil(left / 1000);
      if (currentWholeSecond > 0 && currentWholeSecond < lastWholeSecond) {
        lastWholeSecond = currentWholeSecond;
        soundEngine.playCountdownBeat(currentWholeSecond);
      }

      // Soft ticket-flutter ticks inside the 3D raffle box during swirling
      const flutterInterval = 95 + Math.pow(t, 2) * 190;
      if (now - lastRustleTime >= flutterInterval && left > 120) {
        lastRustleTime = now;
        soundEngine.playReelTick(t);
      }

      if (elapsed >= DRAW_DURATION_MS) {
        stopTimer();
        setRemainingMs(0);
        const records = onWinnersConfirmed(selectedWinners, prizeSnapshotRef.current);
        setRevealedRecords(records);
        setPhase('REVEALED');
        soundEngine.playWinnerFanfare();
        onFireConfetti();
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [
    dualGroupAId,
    dualGroupBId,
    dualPoolA,
    dualPoolB,
    eligibleParticipants,
    isDualMode,
    onFireConfetti,
    onWinnersConfirmed,
    phase,
    prizeTitle,
    stopTimer,
  ]);

  const cancelDraw = useCallback(() => {
    stopTimer();
    soundEngine.playCancelTone();
    setPhase('IDLE');
    setRemainingMs(DRAW_DURATION_MS);
  }, [stopTimer]);

  const resetToIdle = useCallback(() => {
    stopTimer();
    setPhase('IDLE');
    setRemainingMs(DRAW_DURATION_MS);
    setRevealedRecords([]);
  }, [stopTimer]);

  // Keyboard shortcuts: F toggles fullscreen (like YouTube), N starts the next draw.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'f') {
        e.preventDefault();
        void toggleFullscreen();
      } else if (key === 'n') {
        e.preventDefault();
        if (phase === 'REVEALED' || phase === 'IDLE') {
          startDraw();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, startDraw, toggleFullscreen]);

  const secondsDisplay = (remainingMs / 1000).toFixed(1);
  const wholeSecondsLeft = Math.max(0, Math.ceil(remainingMs / 1000));
  const progressPercent =
    phase === 'COUNTDOWN'
      ? Math.min(100, Math.max(0, ((DRAW_DURATION_MS - remainingMs) / DRAW_DURATION_MS) * 100))
      : phase === 'REVEALED'
        ? 100
        : 0;

  const displayedWinners =
    revealedRecords.length > 0
      ? revealedRecords
      : phase === 'IDLE' || !latestWinner
        ? []
        : [latestWinner];

  const handleChangeDualA = (nextId: string) => {
    if (nextId === dualGroupBId) {
      const other = groups.find((g) => g.id !== nextId)?.id ?? dualGroupBId;
      onDualGroupIdsChange([nextId, other]);
    } else {
      onDualGroupIdsChange([nextId, dualGroupBId]);
    }
  };

  const handleChangeDualB = (nextId: string) => {
    if (nextId === dualGroupAId) {
      const other = groups.find((g) => g.id !== nextId)?.id ?? dualGroupAId;
      onDualGroupIdsChange([other, nextId]);
    } else {
      onDualGroupIdsChange([dualGroupAId, nextId]);
    }
  };

  const boxLabelShort = isDualMode
    ? `${dualGroupAName} + ${dualGroupBName}`
    : `${dualGroupAName} + ${dualGroupBName}`;

  return (
    <section
      ref={sectionRef}
      aria-label="3D Live Draw Stage"
      className={`flex flex-col overflow-hidden bg-white ${
        isFullscreen
          ? 'h-screen w-screen rounded-none border-0'
          : isPresenterMode
            ? 'rounded-xl border border-slate-200 min-h-[calc(100vh-5.5rem)]'
            : 'rounded-xl border border-slate-200 h-full min-h-[620px]'
      }`}
    >
      {isFullscreen && <ConfettiCanvas burstKey={confettiBurstKey} />}

      {!isFullscreen && (
        <>
      {/* Top Stage Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
        <div className="min-w-0 flex-1">
          <label htmlFor="prize-title-input" className="block text-xs font-medium text-slate-500">
            Prize / Round Title
          </label>
          <input
            id="prize-title-input"
            type="text"
            value={prizeTitle}
            onChange={(e) => onPrizeTitleChange(e.target.value)}
            disabled={phase === 'COUNTDOWN'}
            placeholder="e.g. Grand Prize — Studio Headphones"
            className="mt-0.5 w-full max-w-md bg-transparent font-display text-lg font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-70"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 text-rose-600" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-400" />
            )}
            <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)'}
            title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            {isFullscreen ? (
              <Minimize className="h-4 w-4 text-slate-600" />
            ) : (
              <Maximize className="h-4 w-4 text-slate-600" />
            )}
            <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>

          <button
            type="button"
            onClick={onTogglePresenterMode}
            aria-label={isPresenterMode ? 'Exit stage view' : 'Expand stage view'}
            title={isPresenterMode ? 'Exit stage view' : 'Stage View'}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            {isPresenterMode ? (
              <Minimize2 className="h-4 w-4 text-slate-600" />
            ) : (
              <Maximize2 className="h-4 w-4 text-slate-600" />
            )}
            <span>{isPresenterMode ? 'Exit Stage' : 'Stage View'}</span>
          </button>
        </div>
      </div>

      {/* Group Pool Selector */}
      <div className="border-b border-slate-200 px-5 py-3 sm:px-6 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-medium text-slate-500 whitespace-nowrap">
            Draw from:
          </span>
          <button
            type="button"
            disabled={phase === 'COUNTDOWN'}
            onClick={() => onSelectDrawGroupId('ALL')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
              selectedDrawGroupId === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span>All Groups</span>
            <span className="font-mono text-[11px] opacity-75 tabular-nums">
              {groupEligibleCounts.ALL ?? 0}
            </span>
          </button>

          {groups.map((group) => {
            const isSelected = selectedDrawGroupId === group.id;
            const count = groupEligibleCounts[group.id] ?? 0;
            return (
              <button
                key={group.id}
                type="button"
                disabled={phase === 'COUNTDOWN'}
                onClick={() => onSelectDrawGroupId(group.id)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                  isSelected
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{group.name}</span>
                <span className="font-mono text-[11px] opacity-75 tabular-nums">{count}</span>
              </button>
            );
          })}

          {groups.length >= 2 && (
            <button
              type="button"
              disabled={phase === 'COUNTDOWN'}
              onClick={() => onSelectDrawGroupId('DUAL')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                isDualMode
                  ? 'bg-rose-600 text-white'
                  : 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
              }`}
              title={`Draw 2 winners simultaneously: 1 from ${dualGroupAName} and 1 from ${dualGroupBName}`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>2 Winners: {boxLabelShort}</span>
            </button>
          )}
        </div>

        {/* Inline group pair pickers when Dual Draw mode is active */}
        {isDualMode && (
          <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-slate-600">
            <label className="inline-flex items-center gap-2">
              <span className="font-semibold text-rose-700">Winner 1:</span>
              <select
                aria-label="First winner group"
                disabled={phase === 'COUNTDOWN'}
                value={dualGroupAId}
                onChange={(e) => handleChangeDualA(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-rose-500 focus:outline-none disabled:opacity-60"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({groupEligibleCounts[g.id] ?? 0})
                  </option>
                ))}
              </select>
            </label>

            <span className="text-slate-300" aria-hidden="true">
              +
            </span>

            <label className="inline-flex items-center gap-2">
              <span className="font-semibold text-blue-700">Winner 2:</span>
              <select
                aria-label="Second winner group"
                disabled={phase === 'COUNTDOWN'}
                value={dualGroupBId}
                onChange={(e) => handleChangeDualB(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none disabled:opacity-60"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({groupEligibleCounts[g.id] ?? 0})
                  </option>
                ))}
              </select>
            </label>

            <span className="text-[11px] text-slate-500">
              Draws 1 random ticket from each group at the same time
            </span>
          </div>
        )}
      </div>
        </>
      )}

      {/* Unobstructed 3D Raffle Box Viewport */}
      <div className="relative flex-1 min-h-[380px] bg-[#F1F3F6]">
        <RaffleBox3D
          participants={eligibleParticipants}
          groupNameMap={groupNameMap}
          phase={phase}
          remainingMs={remainingMs}
          winners={displayedWinners}
        />

        {/* Subtle Top-Left 3D Interaction Hint */}
        <div className="pointer-events-none absolute left-4 top-3 z-10 text-[11px] font-medium text-slate-500">
          Drag to orbit · Scroll to zoom · F fullscreen · N next draw
        </div>

        {/* Live 3.0s Countdown Readout (Top-Right Corner, non-occluding) */}
        {phase === 'COUNTDOWN' && (
          <div className="pointer-events-none absolute right-4 top-3 z-10 rounded-lg border border-slate-200 bg-white/95 px-3.5 py-2 text-right shadow-xs">
            <div className="text-[11px] font-medium text-slate-500">
              {isDualRunRef.current ? 'Drawing 2 winners' : 'Swirling tickets'}
            </div>
            <div className="font-mono text-2xl font-bold leading-tight text-rose-600 tabular-nums">
              {secondsDisplay}s
            </div>
          </div>
        )}
      </div>

      {/* Bottom Stage Control Dock (Zero Center Occlusion) */}
      <div className="border-t border-slate-200 bg-white px-5 py-4 sm:px-6">
        {phase === 'IDLE' && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-left">
              <div className="font-display text-base font-bold text-slate-900">
                {isDualMode ? (
                  dualMissingGroup ? (
                    'Dual draw needs tickets in both groups'
                  ) : (
                    `Ready to draw 1 ${dualGroupAName} (${dualPoolA.length}) + 1 ${dualGroupBName} (${dualPoolB.length})`
                  )
                ) : eligibleParticipants.length > 0 ? (
                  `${eligibleParticipants.length} eligible ${
                    eligibleParticipants.length === 1 ? 'ticket' : 'tickets'
                  } ready in ${activeGroupLabel}`
                ) : totalParticipants > 0 ? (
                  `No eligible tickets remaining in ${activeGroupLabel}`
                ) : (
                  'Raffle box ready for entries'
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {isDualMode
                  ? dualMissingGroup ||
                    'Both winning tickets rise out side-by-side after the 3.0s countdown.'
                  : eligibleParticipants.length > 0
                    ? 'Tickets swirl inside the 3D box for 3.0s before the winning ticket rises out.'
                    : 'Add participants manually or import a CSV file to fill the box.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {!canDraw && onOpenParticipantsTab && (
                <button
                  type="button"
                  onClick={onOpenParticipantsTab}
                  className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Add Participants
                </button>
              )}

              <button
                type="button"
                onClick={startDraw}
                disabled={!canDraw}
                title="Start draw (N)"
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-rose-600 px-6 text-sm font-semibold text-white transition-all hover:bg-rose-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>
                  {isDualMode ? 'Draw 2 Winners (3s)' : 'Start 3-Second Draw'}
                </span>
              </button>
            </div>
          </div>
        )}

        {phase === 'COUNTDOWN' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-medium text-slate-600 tabular-nums">
                {isDualRunRef.current
                  ? `Floating ${poolSizeRef.current} tickets (${dualGroupAName} + ${dualGroupBName}) · Revealing 2 winners at 0.0s`
                  : `Floating ${poolSizeRef.current} tickets in ${activeGroupLabel} · Revealing at 0.0s`}
              </div>
              <button
                type="button"
                onClick={cancelDraw}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Cancel Draw</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {[3, 2, 1].map((sec) => {
                const isActive = wholeSecondsLeft === sec;
                const isPassed = wholeSecondsLeft < sec;
                return (
                  <div
                    key={sec}
                    className={`flex h-7 items-center justify-center rounded border font-mono text-xs font-semibold transition-colors tabular-nums ${
                      isActive
                        ? 'border-rose-600 bg-rose-600 text-white'
                        : isPassed
                          ? 'border-slate-200 bg-slate-100 text-slate-400'
                          : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {sec}s
                  </div>
                );
              })}
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-rose-600 transition-[width] duration-75 ease-linear"
                style={{width: `${progressPercent}%`}}
              />
            </div>
          </div>
        )}

        {phase === 'REVEALED' && displayedWinners.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              {displayedWinners.length === 1 ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-emerald-700">
                    <Trophy className="h-3.5 w-3.5" />
                    <span>Winner Drawn</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {displayedWinners[0].ticketNumber}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-600">{displayedWinners[0].groupName}</span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-baseline gap-2">
                    <h2 className="font-display text-2xl font-bold text-slate-950 truncate">
                      {displayedWinners[0].name}
                    </h2>
                    {displayedWinners[0].detail && (
                      <span className="text-xs text-slate-500 truncate">
                        {displayedWinners[0].detail}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {displayedWinners.slice(0, 2).map((w, idx) => (
                    <div key={w.id} className="min-w-0">
                      <div
                        className={`flex flex-wrap items-center gap-1.5 text-xs font-semibold ${
                          idx === 0 ? 'text-rose-700' : 'text-blue-700'
                        }`}
                      >
                        <Trophy className="h-3.5 w-3.5" />
                        <span>{w.groupName}</span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono text-slate-600 tabular-nums">
                          {w.ticketNumber}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
                        <h2 className="font-display text-xl font-bold text-slate-950 truncate">
                          {w.name}
                        </h2>
                        {w.detail && (
                          <span className="text-xs text-slate-500 truncate">{w.detail}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={startDraw}
                disabled={!canDraw}
                title="Draw next (N)"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-rose-600 px-5 text-xs font-semibold text-white transition-all hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>{isDualMode ? 'Draw Next Pair' : 'Draw Next Winner'}</span>
              </button>

              <button
                type="button"
                onClick={onFireConfetti}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                <span>Confetti</span>
              </button>

              <button
                type="button"
                onClick={resetToIdle}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
