import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  AppState,
  AuthStatus,
  CourseId,
  GameId,
  GameResultSummary,
  KeyCount,
  Lesson,
  LessonProgress,
  LessonResultSummary,
  Metrics,
  Profile,
  SessionEntry,
  Settings,
  SyncStatus,
  TestCategory,
  TestResultSummary,
} from './types';
import { COURSE_BY_ID } from './data/catalog';
import { loadState, saveState, defaultState } from './lib/storage';
import {
  ApiError,
  apiAvailable,
  apiClearProgress,
  apiLogin,
  apiLogout,
  apiMe,
  apiPutProgress,
  apiRegister,
} from './lib/api';
import type { ApiUser, CloudProgress } from './lib/api';
import { adoptCloudProgress, cloudSnapshot, hasMeaningfulProgress } from './lib/cloud';
import { dateKey, personalBest } from './lib/stats';
import {
  GAME_PERSONAL_BEST_BONUS,
  computeStars,
  gameXp,
  lessonXp,
  testSummaryRating,
  testXp,
  TEST_PERSONAL_BEST_BONUS,
} from './lib/scoring';
import { GAME_META } from './lib/games';
import { testCategoryMeta, durationLabel } from './lib/typing';

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    // fall through
  }
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function cappedSeconds(sec: number): number {
  return Math.min(1800, Math.max(1, Math.round(sec)));
}

function mergeKeyErrors(existing: Record<string, number>, problems: KeyCount[]): Record<string, number> {
  if (!problems.length) return existing;
  const next = { ...existing };
  for (const { key, count } of problems) {
    if (!key || count <= 0) continue;
    next[key] = (next[key] ?? 0) + count;
  }
  return next;
}

function addActivity(activity: Record<string, number>, seconds: number, timestamp: number): Record<string, number> {
  const key = dateKey(new Date(timestamp));
  return { ...activity, [key]: (activity[key] ?? 0) + seconds };
}

interface CompleteLessonInput {
  lesson: Lesson;
  metrics: Metrics;
}
interface CompleteTestInput {
  durationSec: number;
  category: TestCategory;
  metrics: Metrics;
}
interface CompleteGameInput {
  gameId: GameId;
  metrics: Metrics;
  score: number;
  words?: number;
}

export interface AppContextValue {
  state: AppState;
  updateSettings: (patch: Partial<Settings>) => void;
  updateProfile: (patch: Partial<Profile>) => void;
  completeOnboarding: (input: { name: string; activeCourse: CourseId; dailyGoalMin: number }) => void;
  setActiveCourse: (courseId: CourseId) => void;
  completeLesson: (input: CompleteLessonInput) => LessonResultSummary;
  completeTest: (input: CompleteTestInput) => TestResultSummary;
  completeGame: (input: CompleteGameInput) => GameResultSummary;
  resetAll: () => Promise<void>;
  authStatus: AuthStatus;
  user: ApiUser | null;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  syncError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: { name?: string; email: string; password: string }) => Promise<void>;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => loadState());
  const stateRef = useRef(state);

  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const authStatusRef = useRef<AuthStatus>('checking');
  const [user, setUser] = useState<ApiUser | null>(null);
  const userRef = useRef<ApiUser | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const generationRef = useRef(0);
  const pushSeqRef = useRef(0);
  const lastSyncedKeyRef = useRef<string | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  const commit = useCallback((next: AppState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const setSession = useCallback((status: AuthStatus, nextUser: ApiUser | null) => {
    authStatusRef.current = status;
    setAuthStatus(status);
    userRef.current = nextUser;
    setUser(nextUser);
  }, []);

  const clearSyncTimer = useCallback(() => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
  }, []);

  /**
   * Push the current learning record to the server. The server merges it with
   * whatever is stored (idempotently) and returns the merged document, which is
   * adopted locally only if nothing changed while the request was in flight.
   */
  const pushProgress = useCallback(
    async (options: { force?: boolean; onboarded?: boolean } = {}): Promise<boolean> => {
      if (authStatusRef.current !== 'authenticated' || !userRef.current) return false;
      const snapshot = cloudSnapshot(stateRef.current);
      const snapshotKey = JSON.stringify(snapshot);
      if (!options.force && snapshotKey === lastSyncedKeyRef.current) {
        setSyncStatus('synced');
        setSyncError(null);
        return true;
      }
      const gen = generationRef.current;
      pushSeqRef.current += 1;
      const seq = pushSeqRef.current;
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const { progress } = await apiPutProgress(snapshot);
        if (gen !== generationRef.current || seq !== pushSeqRef.current || authStatusRef.current !== 'authenticated') {
          return false;
        }
        const currentKey = JSON.stringify(cloudSnapshot(stateRef.current));
        if (currentKey === snapshotKey) {
          const adopted = adoptCloudProgress(progress, userRef.current as ApiUser, stateRef.current, {
            onboarded: options.onboarded,
          });
          lastSyncedKeyRef.current = JSON.stringify(cloudSnapshot(adopted));
          commit(adopted);
        } else {
          // Local progress kept moving during the request; the next debounce pushes it.
          lastSyncedKeyRef.current = snapshotKey;
        }
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
        setSyncError(null);
        return true;
      } catch (error) {
        if (gen !== generationRef.current || seq !== pushSeqRef.current) return false;
        const message = error instanceof ApiError ? error.message : 'Could not sync your progress right now.';
        setSyncStatus('error');
        setSyncError(message);
        return false;
      }
    },
    [commit],
  );

  // Persist every change locally. The app is intentionally local-first.
  useEffect(() => {
    saveState(state);
  }, [state]);

  // Keep the document theme in sync, including the browser chrome colour.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = state.settings.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.settings.theme === 'dark' ? '#0F1714' : '#F3EFE6');
  }, [state.settings.theme]);

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      const current = stateRef.current;
      commit({ ...current, settings: { ...current.settings, ...patch } });
    },
    [commit],
  );

  const updateProfile = useCallback(
    (patch: Partial<Profile>) => {
      const current = stateRef.current;
      commit({ ...current, profile: { ...current.profile, ...patch } });
    },
    [commit],
  );

  const completeOnboarding = useCallback(
    (input: { name: string; activeCourse: CourseId; dailyGoalMin: number }) => {
      const current = stateRef.current;
      commit({
        ...current,
        profile: {
          ...current.profile,
          name: input.name.trim().slice(0, 40),
          activeCourse: input.activeCourse,
          onboarded: true,
        },
        settings: {
          ...current.settings,
          dailyGoalMin: Math.min(120, Math.max(1, Math.round(input.dailyGoalMin))),
        },
      });
    },
    [commit],
  );

  const setActiveCourse = useCallback(
    (courseId: CourseId) => {
      const current = stateRef.current;
      if (current.profile.activeCourse === courseId) return;
      commit({ ...current, profile: { ...current.profile, activeCourse: courseId } });
    },
    [commit],
  );

  const completeLesson = useCallback(
    ({ lesson, metrics }: CompleteLessonInput): LessonResultSummary => {
      const current = stateRef.current;
      const now = Date.now();
      const stars = computeStars(lesson, metrics);
      const { xpGain, goalBonus, goalReached } = lessonXp(lesson, stars);
      const prev: LessonProgress | undefined = current.lessons[lesson.id];
      const firstTime = !prev || prev.completions === 0;
      const newBestWpm = metrics.wpm > (prev?.bestWpm ?? 0);
      const newBestAccuracy = metrics.accuracy > (prev?.bestAccuracy ?? 0);
      const summary: LessonResultSummary = {
        xpGain,
        goalBonus,
        firstTime,
        newBestWpm,
        newBestAccuracy,
        stars,
        goalReached,
      };

      const updated: LessonProgress = {
        stars: Math.max(prev?.stars ?? 0, stars),
        bestWpm: round1(Math.max(prev?.bestWpm ?? 0, metrics.wpm)),
        bestAccuracy: round1(Math.max(prev?.bestAccuracy ?? 0, metrics.accuracy)),
        completions: (prev?.completions ?? 0) + 1,
        lastAt: now,
        lastWpm: round1(metrics.wpm),
      };

      const session: SessionEntry = {
        id: newId(),
        kind: 'lesson',
        title: lesson.title,
        subtitle: COURSE_BY_ID[lesson.courseId]?.title,
        wpm: round1(metrics.wpm),
        accuracy: round1(metrics.accuracy),
        durationSec: round1(metrics.durationSec),
        timestamp: now,
        xp: xpGain,
        errors: metrics.errors,
        totalKeys: metrics.totalKeys,
        courseId: lesson.courseId,
        lessonId: lesson.id,
        stars,
        problemKeys: metrics.problemKeys.slice(0, 8),
      };

      const next: AppState = {
        ...current,
        xp: current.xp + xpGain,
        lessons: { ...current.lessons, [lesson.id]: updated },
        sessions: [session, ...current.sessions].slice(0, 500),
        activity: addActivity(current.activity, cappedSeconds(metrics.durationSec), now),
        keyErrors: mergeKeyErrors(current.keyErrors, metrics.problemKeys),
      };
      commit(next);
      return summary;
    },
    [commit],
  );

  const completeTest = useCallback(
    ({ durationSec, category, metrics }: CompleteTestInput): TestResultSummary => {
      const current = stateRef.current;
      const now = Date.now();
      const previousBest = personalBest(current, category);
      const base = testXp(metrics);
      const isPersonalBest = metrics.totalKeys >= 20 && metrics.wpm > previousBest;
      const xpGain = base.xpGain + (isPersonalBest ? TEST_PERSONAL_BEST_BONUS : 0);
      const summary: TestResultSummary = {
        xpGain,
        goalBonus: base.goalBonus,
        isPersonalBest,
        previousBest,
        rating: testSummaryRating(metrics.wpm, previousBest),
        goalReached: base.goalReached,
      };
      const categoryMeta = testCategoryMeta(category);
      const session: SessionEntry = {
        id: newId(),
        kind: 'test',
        title: `${categoryMeta.title} test`,
        subtitle: durationLabel(durationSec),
        wpm: round1(metrics.wpm),
        accuracy: round1(metrics.accuracy),
        durationSec: round1(metrics.durationSec),
        timestamp: now,
        xp: xpGain,
        errors: metrics.errors,
        totalKeys: metrics.totalKeys,
        testMode: category,
        testDuration: durationSec,
        problemKeys: metrics.problemKeys.slice(0, 8),
      };
      const next: AppState = {
        ...current,
        xp: current.xp + xpGain,
        sessions: [session, ...current.sessions].slice(0, 500),
        activity: addActivity(current.activity, cappedSeconds(metrics.durationSec), now),
        keyErrors: mergeKeyErrors(current.keyErrors, metrics.problemKeys),
      };
      commit(next);
      return summary;
    },
    [commit],
  );

  const completeGame = useCallback(
    ({ gameId, metrics, score, words }: CompleteGameInput): GameResultSummary => {
      const current = stateRef.current;
      const now = Date.now();
      const meta = GAME_META[gameId];
      const previousBest = current.gameBest[gameId]?.score ?? 0;
      const base = gameXp(score, meta.targetScore);
      const isPersonalBest = score > previousBest && score > 0;
      const xpGain = base.xpGain + (isPersonalBest ? GAME_PERSONAL_BEST_BONUS : 0);
      const summary: GameResultSummary = {
        xpGain,
        goalBonus: base.goalBonus,
        isPersonalBest,
        previousBest,
        goalReached: base.goalReached,
      };
      const session: SessionEntry = {
        id: newId(),
        kind: 'game',
        title: meta.title,
        subtitle: 'Arcade game',
        wpm: round1(metrics.wpm),
        accuracy: round1(metrics.accuracy),
        durationSec: round1(metrics.durationSec),
        timestamp: now,
        xp: xpGain,
        errors: metrics.errors,
        totalKeys: metrics.totalKeys,
        gameId,
        score,
        words,
        problemKeys: metrics.problemKeys.slice(0, 8),
      };
      const best = current.gameBest[gameId];
      const gameBest = isPersonalBest || !best
        ? {
            ...current.gameBest,
            [gameId]: {
              score: Math.max(score, best?.score ?? 0),
              wpm: round1(Math.max(metrics.wpm, best?.wpm ?? 0)),
              accuracy: round1(Math.max(metrics.accuracy, best?.accuracy ?? 0)),
              at: isPersonalBest ? now : (best?.at ?? now),
            },
          }
        : current.gameBest;
      const next: AppState = {
        ...current,
        xp: current.xp + xpGain,
        gameBest,
        sessions: [session, ...current.sessions].slice(0, 500),
        activity: addActivity(current.activity, cappedSeconds(metrics.durationSec), now),
        keyErrors: mergeKeyErrors(current.keyErrors, metrics.problemKeys),
      };
      commit(next);
      return summary;
    },
    [commit],
  );

  const finishAuth = useCallback(
    async (account: ApiUser, remoteProgress: CloudProgress) => {
      generationRef.current += 1;
      pushSeqRef.current += 1;
      clearSyncTimer();
      lastSyncedKeyRef.current = null;
      setSyncStatus('idle');
      setSyncError(null);
      setLastSyncedAt(null);
      setSession('authenticated', account);
      const local = stateRef.current;
      if (hasMeaningfulProgress(local)) {
        await pushProgress({ force: true, onboarded: true });
      } else {
        const adopted = adoptCloudProgress(remoteProgress, account, local, { onboarded: true });
        lastSyncedKeyRef.current = JSON.stringify(cloudSnapshot(adopted));
        commit(adopted);
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
      }
    },
    [clearSyncTimer, commit, pushProgress, setSession],
  );

  // Boot: detect whether accounts/sync exist on this host and restore the session.
  useEffect(() => {
    let cancelled = false;
    const bootGen = generationRef.current;
    async function boot() {
      if (!apiAvailable()) {
        setSession('unavailable', null);
        return;
      }
      try {
        const me = await apiMe();
        if (cancelled || bootGen !== generationRef.current) return;
        if (!me.authenticated) {
          setSession('anonymous', null);
          return;
        }
        const local = stateRef.current;
        if (hasMeaningfulProgress(local)) {
          setSession('authenticated', me.user);
          await pushProgress({ force: true });
        } else {
          const adopted = adoptCloudProgress(me.progress, me.user, local, {});
          lastSyncedKeyRef.current = JSON.stringify(cloudSnapshot(adopted));
          commit(adopted);
          setSession('authenticated', me.user);
          setSyncStatus('synced');
          setLastSyncedAt(Date.now());
          setSyncError(null);
        }
      } catch {
        if (cancelled || bootGen !== generationRef.current) return;
        setSession('unavailable', null);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [commit, pushProgress, setSession]);

  // Debounced auto-sync whenever local learning progress changes while signed in.
  useEffect(() => {
    if (authStatus !== 'authenticated' || !user) return undefined;
    const key = JSON.stringify(cloudSnapshot(state));
    if (key === lastSyncedKeyRef.current) return undefined;
    clearSyncTimer();
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void pushProgress();
    }, 700);
    return clearSyncTimer;
  }, [state, authStatus, user, pushProgress, clearSyncTimer]);

  useEffect(() => () => clearSyncTimer(), [clearSyncTimer]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const result = await apiLogin({ email: email.trim(), password });
      await finishAuth(result.user, result.progress);
    },
    [finishAuth],
  );

  const signUp = useCallback(
    async (input: { name?: string; email: string; password: string }) => {
      const result = await apiRegister({
        name: input.name?.trim() || undefined,
        email: input.email.trim(),
        password: input.password,
      });
      await finishAuth(result.user, result.progress);
    },
    [finishAuth],
  );

  const signOut = useCallback(async () => {
    await apiLogout();
    generationRef.current += 1;
    pushSeqRef.current += 1;
    clearSyncTimer();
    lastSyncedKeyRef.current = null;
    setSession('anonymous', null);
    setSyncStatus('idle');
    setSyncError(null);
    setLastSyncedAt(null);
    const local = stateRef.current;
    const fresh = defaultState();
    fresh.settings = { ...local.settings };
    fresh.profile = { ...fresh.profile, activeCourse: local.profile.activeCourse, onboarded: true };
    commit(fresh);
  }, [clearSyncTimer, commit, setSession]);

  const syncNow = useCallback(async () => {
    if (authStatusRef.current !== 'authenticated' || !userRef.current) {
      throw new ApiError('Sign in to sync your progress.', 401, 'unauthorized');
    }
    await pushProgress({ force: true });
  }, [pushProgress]);

  const resetAll = useCallback(async () => {
    if (authStatusRef.current === 'authenticated' && userRef.current) {
      await apiClearProgress();
    }
    generationRef.current += 1;
    pushSeqRef.current += 1;
    clearSyncTimer();
    const fresh = defaultState();
    commit(fresh);
    if (authStatusRef.current === 'authenticated' && userRef.current) {
      lastSyncedKeyRef.current = JSON.stringify(cloudSnapshot(fresh));
      setSyncStatus('synced');
      setSyncError(null);
      setLastSyncedAt(Date.now());
    } else {
      lastSyncedKeyRef.current = null;
    }
  }, [clearSyncTimer, commit]);

  const value = useMemo<AppContextValue>(
    () => ({
      state,
      updateSettings,
      updateProfile,
      completeOnboarding,
      setActiveCourse,
      completeLesson,
      completeTest,
      completeGame,
      resetAll,
      authStatus,
      user,
      syncStatus,
      lastSyncedAt,
      syncError,
      signIn,
      signUp,
      signOut,
      syncNow,
    }),
    [
      state,
      updateSettings,
      updateProfile,
      completeOnboarding,
      setActiveCourse,
      completeLesson,
      completeTest,
      completeGame,
      resetAll,
      authStatus,
      user,
      syncStatus,
      lastSyncedAt,
      syncError,
      signIn,
      signUp,
      signOut,
      syncNow,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
