'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname } from 'next/navigation';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

export interface DoughProcessStep {
  id: string;
  name: string;
  durationMins: number;
  note?: string;
}

export type ActiveTimerStatus =
  | 'running'
  | 'paused'
  | 'stage_done'
  | 'completed';

export interface ActiveDoughTimer {
  id: string;
  formulaId: string | null;
  formulaName: string;
  steps: DoughProcessStep[];
  currentStepIndex: number;
  status: ActiveTimerStatus;
  endsAtMs: number | null;
  remainingSec: number;
  startedAtIso: string;
}

interface StartTimerInput {
  formulaId: string | null;
  formulaName: string;
  steps: DoughProcessStep[];
}

interface DoughTimerContextValue {
  timers: ActiveDoughTimer[];
  startTimer: (input: StartTimerInput) => void;
  dismissTimer: (timerId: string) => void;
}

const STORAGE_KEY = 'benchos_active_dough_timers_v1';

export const DOUGH_TIMER_PRESETS: Record<
  'sourdough' | 'enriched' | 'direct',
  { label: string; steps: Omit<DoughProcessStep, 'id'>[] }
> = {
  sourdough: {
    label: 'Artisan Sourdough',
    steps: [
      { name: 'Autolyse', durationMins: 45, note: 'Flour + water rest' },
      { name: 'Mix & Salt', durationMins: 12, note: 'Incorporate levain & salt' },
      { name: 'Coil Fold 1', durationMins: 30, note: 'Target 78°F dough' },
      { name: 'Coil Fold 2', durationMins: 30, note: 'Build tension' },
      { name: 'Coil Fold 3', durationMins: 30, note: 'Gentle fold' },
      { name: 'Bulk Remainder', durationMins: 120, note: 'Watch rise & feel' },
      { name: 'Bake w/ Steam', durationMins: 20, note: '500°F deck / Dutch oven' },
      { name: 'Dry Bake', durationMins: 20, note: 'Drop to 450°F, vent steam' },
    ],
  },
  enriched: {
    label: 'Brioche / Enriched',
    steps: [
      { name: 'Initial Mix', durationMins: 10, note: 'Develop gluten before butter' },
      { name: 'Butter Mix', durationMins: 12, note: 'Add cool butter gradually' },
      { name: 'Bulk Ferment', durationMins: 90, note: 'Until puffy & doubled' },
      { name: 'Final Proof', durationMins: 120, note: '78–80°F proofing' },
      { name: 'Bake', durationMins: 30, note: '350°F until 190°F internal' },
    ],
  },
  direct: {
    label: 'Straight Yeast',
    steps: [
      { name: 'Mix', durationMins: 10, note: 'Smooth windowpane' },
      { name: 'Bulk Ferment', durationMins: 60, note: 'Covered at room temp' },
      { name: 'Fold & Rest', durationMins: 30, note: 'Degas & strengthen' },
      { name: 'Final Proof', durationMins: 60, note: 'Poke test ready' },
      { name: 'Bake', durationMins: 30, note: '450°F w/ initial steam' },
    ],
  },
};

const DoughTimerContext = createContext<DoughTimerContextValue>({
  timers: [],
  startTimer: () => {},
  dismissTimer: () => {},
});

export function useDoughTimers() {
  return useContext(DoughTimerContext);
}

function formatCountdown(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

function playTimerChime() {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = [587.33, 880, 1174.66]; // D5 -> A5 -> D6
    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.14);
      gain.gain.setValueAtTime(0.001, now + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.38);
    });
  } catch {
    // Ignore browser autoplay restrictions
  }
}

export function DoughTimerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? '';
  const [timers, setTimers] = useState<ActiveDoughTimer[]>([]);
  const [nowMs, setNowMs] = useState<number>(0);
  const [minimized, setMinimized] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);

  const hydratedRef = useRef<boolean>(false);
  const timersRef = useRef<ActiveDoughTimer[]>([]);
  const mutedRef = useRef<boolean>(false);

  timersRef.current = timers;
  mutedRef.current = muted;

  // Hydrate active timers & clock from localStorage on client mount
  useEffect(() => {
    const now = Date.now();
    setNowMs(now);

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ActiveDoughTimer[];
        if (Array.isArray(parsed)) {
          const reconciled = parsed.map((t) => {
            if (t.status === 'running' && t.endsAtMs !== null && now >= t.endsAtMs) {
              return {
                ...t,
                status: 'stage_done' as const,
                endsAtMs: null,
                remainingSec: 0,
              };
            }
            return t;
          });
          setTimers(reconciled);
        }
      }
    } catch {
      // Ignore corrupt storage
    } finally {
      hydratedRef.current = true;
    }
  }, []);

  // Persist timers whenever they change
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(timers));
    } catch {
      // Ignore quota errors
    }
  }, [timers]);

  const hasRunning = timers.some((t) => t.status === 'running');

  // Sleep-safe 1-second tick based on endsAtMs timestamps
  useEffect(() => {
    if (!hasRunning) return;

    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);

      const expiredIds = timersRef.current
        .filter(
          (t) =>
            t.status === 'running' && t.endsAtMs !== null && now >= t.endsAtMs
        )
        .map((t) => t.id);

      if (expiredIds.length > 0) {
        if (!mutedRef.current) {
          playTimerChime();
        }
        setMinimized(false);
        setTimers((prev) =>
          prev.map((t) =>
            expiredIds.includes(t.id)
              ? {
                  ...t,
                  status: 'stage_done',
                  endsAtMs: null,
                  remainingSec: 0,
                }
              : t
          )
        );
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [hasRunning]);

  const startTimer = useCallback((input: StartTimerInput) => {
    const validSteps = input.steps.filter(
      (s) => s.name.trim() !== '' && s.durationMins > 0
    );
    if (validSteps.length === 0) return;

    const firstDurationSec = Math.max(1, Math.round(validSteps[0].durationMins * 60));
    const now = Date.now();

    const newTimer: ActiveDoughTimer = {
      id: `timer_${now}_${Math.random().toString(36).slice(2, 7)}`,
      formulaId: input.formulaId,
      formulaName: input.formulaName.trim() || 'Dough Batch',
      steps: validSteps,
      currentStepIndex: 0,
      status: 'running',
      endsAtMs: now + firstDurationSec * 1000,
      remainingSec: firstDurationSec,
      startedAtIso: new Date(now).toISOString(),
    };

    setNowMs(now);
    setMinimized(false);
    setTimers((prev) => [newTimer, ...prev]);
  }, []);

  const dismissTimer = useCallback((timerId: string) => {
    setTimers((prev) => prev.filter((t) => t.id !== timerId));
  }, []);

  const togglePause = (timerId: string) => {
    const now = Date.now();
    setNowMs(now);
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== timerId) return t;
        if (t.status === 'running') {
          const left =
            t.endsAtMs !== null
              ? Math.max(0, Math.ceil((t.endsAtMs - now) / 1000))
              : t.remainingSec;
          return {
            ...t,
            status: 'paused',
            endsAtMs: null,
            remainingSec: left,
          };
        }
        if (t.status === 'paused') {
          const left = Math.max(1, t.remainingSec);
          return {
            ...t,
            status: 'running',
            endsAtMs: now + left * 1000,
            remainingSec: left,
          };
        }
        return t;
      })
    );
  };

  const extendTimer = (timerId: string, addMinutes: number) => {
    const now = Date.now();
    const addSec = Math.round(addMinutes * 60);
    setNowMs(now);
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== timerId || t.status === 'completed') return t;
        if (t.status === 'running' && t.endsAtMs !== null) {
          const nextEndsAt = Math.max(now, t.endsAtMs) + addSec * 1000;
          return {
            ...t,
            endsAtMs: nextEndsAt,
            remainingSec: Math.ceil((nextEndsAt - now) / 1000),
          };
        }
        if (t.status === 'stage_done') {
          return {
            ...t,
            status: 'running',
            endsAtMs: now + addSec * 1000,
            remainingSec: addSec,
          };
        }
        return {
          ...t,
          remainingSec: Math.max(0, t.remainingSec + addSec),
        };
      })
    );
  };

  const advanceStage = (timerId: string) => {
    const now = Date.now();
    setNowMs(now);
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== timerId) return t;
        const nextIdx = t.currentStepIndex + 1;
        if (nextIdx >= t.steps.length) {
          return {
            ...t,
            status: 'completed',
            endsAtMs: null,
            remainingSec: 0,
          };
        }
        const nextDurationSec = Math.max(
          1,
          Math.round(t.steps[nextIdx].durationMins * 60)
        );
        return {
          ...t,
          currentStepIndex: nextIdx,
          status: 'running',
          endsAtMs: now + nextDurationSec * 1000,
          remainingSec: nextDurationSec,
        };
      })
    );
  };

  const restartCurrentStage = (timerId: string) => {
    const now = Date.now();
    setNowMs(now);
    setTimers((prev) =>
      prev.map((t) => {
        if (t.id !== timerId) return t;
        const step = t.steps[t.currentStepIndex];
        if (!step) return t;
        const sec = Math.max(1, Math.round(step.durationMins * 60));
        return {
          ...t,
          status: 'running',
          endsAtMs: now + sec * 1000,
          remainingSec: sec,
        };
      })
    );
  };

  const contextValue = useMemo(
    () => ({ timers, startTimer, dismissTimer }),
    [timers, startTimer, dismissTimer]
  );

  const hideDock =
    timers.length === 0 ||
    pathname === '/' ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/join');

  const doneCount = timers.filter((t) => t.status === 'stage_done').length;

  return (
    <DoughTimerContext.Provider value={contextValue}>
      {children}

      {!hideDock && (
        <aside className="fixed bottom-3 right-3 left-3 z-40 mx-auto max-w-4xl print:hidden">
          <div className="overflow-hidden rounded-2xl border border-stone-700 bg-stone-950/95 text-stone-100 shadow-2xl backdrop-blur">
            {/* Dock Header */}
            <div className="flex items-center justify-between gap-2 border-b border-stone-800 px-3.5 py-2">
              <button
                type="button"
                onClick={() => setMinimized((m) => !m)}
                className="flex items-center gap-2 text-xs font-bold text-amber-400 cursor-pointer"
              >
                <Timer className="h-4 w-4" />
                <span>
                  Active Dough Timers ({timers.length})
                </span>
                {doneCount > 0 && (
                  <span className="animate-pulse rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold text-stone-950">
                    {doneCount} READY
                  </span>
                )}
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  title={muted ? 'Unmute chime' : 'Mute chime'}
                  className="rounded-md p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-200 cursor-pointer"
                >
                  {muted ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setMinimized((m) => !m)}
                  title={minimized ? 'Expand timers' : 'Minimize timers'}
                  className="rounded-md p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-200 cursor-pointer"
                >
                  {minimized ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Timer Cards */}
            {!minimized && (
              <div className="grid max-h-[45vh] gap-2.5 overflow-y-auto p-3 sm:grid-cols-2">
                {timers.map((t) => {
                  const step = t.steps[t.currentStepIndex];
                  const nextStep = t.steps[t.currentStepIndex + 1];
                  const liveSec =
                    t.status === 'running' && t.endsAtMs !== null && nowMs > 0
                      ? Math.max(0, Math.ceil((t.endsAtMs - nowMs) / 1000))
                      : t.remainingSec;

                  const isDone = t.status === 'stage_done';
                  const isCompleted = t.status === 'completed';

                  return (
                    <div
                      key={t.id}
                      className={`rounded-xl border p-3 transition ${
                        isDone
                          ? 'border-amber-400 bg-amber-500/15'
                          : isCompleted
                            ? 'border-emerald-600/60 bg-emerald-950/30'
                            : 'border-stone-800 bg-stone-900'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold uppercase tracking-wide text-amber-400">
                            {t.formulaName}
                          </div>
                          <div className="mt-0.5 truncate text-sm font-bold text-stone-100">
                            {isCompleted
                              ? 'All Stages Complete'
                              : `${t.currentStepIndex + 1}/${t.steps.length}: ${
                                  step?.name ?? 'Stage'
                                }`}
                          </div>
                          {!isCompleted && step?.note && (
                            <div className="truncate text-[11px] text-stone-400">
                              {step.note}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <div
                            className={`font-mono text-xl font-extrabold ${
                              isDone
                                ? 'text-amber-300'
                                : isCompleted
                                  ? 'text-emerald-400'
                                  : 'text-stone-50'
                            }`}
                          >
                            {isCompleted ? (
                              <CheckCircle2 className="h-6 w-6" />
                            ) : isDone ? (
                              'DONE'
                            ) : (
                              formatCountdown(liveSec)
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => dismissTimer(t.id)}
                            title="Dismiss timer"
                            className="rounded p-1 text-stone-500 hover:bg-stone-800 hover:text-stone-200 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Controls */}
                      {!isCompleted ? (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1">
                            {!isDone && (
                              <button
                                type="button"
                                onClick={() => togglePause(t.id)}
                                className="flex items-center gap-1 rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] font-semibold text-stone-200 hover:bg-stone-800 cursor-pointer"
                              >
                                {t.status === 'running' ? (
                                  <>
                                    <Pause className="h-3 w-3" /> Pause
                                  </>
                                ) : (
                                  <>
                                    <Play className="h-3 w-3" /> Resume
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => extendTimer(t.id, 5)}
                              className="flex items-center gap-0.5 rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] font-semibold text-stone-200 hover:bg-stone-800 cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                              5m
                            </button>
                            <button
                              type="button"
                              onClick={() => extendTimer(t.id, 15)}
                              className="flex items-center gap-0.5 rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] font-semibold text-stone-200 hover:bg-stone-800 cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                              15m
                            </button>
                            <button
                              type="button"
                              onClick={() => restartCurrentStage(t.id)}
                              title="Restart this stage"
                              className="rounded-md border border-stone-700 bg-stone-950 p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-200 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => advanceStage(t.id)}
                            className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                              isDone
                                ? 'bg-amber-500 text-stone-950 hover:bg-amber-400'
                                : 'bg-stone-800 text-amber-300 hover:bg-stone-700'
                            }`}
                          >
                            <SkipForward className="h-3 w-3" />
                            {nextStep
                              ? `Next: ${nextStep.name}`
                              : 'Finish Batch'}
                          </button>
                        </div>
                      ) : (
                        <div className="mt-2 flex items-center justify-between text-[11px] text-emerald-300">
                          <span>Completed all {t.steps.length} stages.</span>
                          <button
                            type="button"
                            onClick={() => dismissTimer(t.id)}
                            className="rounded-md bg-emerald-500/20 px-2.5 py-1 font-semibold text-emerald-200 hover:bg-emerald-500/30 cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      )}
    </DoughTimerContext.Provider>
  );
}