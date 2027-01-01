import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  AppState,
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
  TestCategory,
  TestResultSummary,
} from './types';
import { COURSE_BY_ID } from './data/catalog';
import { loadState, saveState, defaultState } from './lib/storage';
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
  resetAll: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => loadState());
  const stateRef = useRef(state);

  const commit = useCallback((next: AppState) => {
    stateRef.current = next;
    setState(next);
  }, []);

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

  const resetAll = useCallback(() => {
    commit(defaultState());
  }, [commit]);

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
    }),
    [state, updateSettings, updateProfile, completeOnboarding, setActiveCourse, completeLesson, completeTest, completeGame, resetAll],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
