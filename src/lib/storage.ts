import type { AppState, CourseId, SessionEntry, Settings, ThemeMode } from '../types';
import { COURSE_IDS } from '../data/catalog';

export const STORAGE_KEY = 'keystra.v1';

export function defaultState(): AppState {
  return {
    version: 1,
    profile: {
      name: '',
      onboarded: false,
      activeCourse: 'touch',
      joinedAt: Date.now(),
    },
    settings: {
      sound: true,
      showKeyboard: true,
      stopOnMistakes: true,
      dailyGoalMin: 10,
      theme: 'light',
    },
    xp: 0,
    lessons: {},
    sessions: [],
    activity: {},
    keyErrors: {},
    gameBest: {},
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function sanitizeSession(raw: unknown): SessionEntry | null {
  if (!isObject(raw)) return null;
  if (typeof raw.id !== 'string' || typeof raw.title !== 'string') return null;
  if (raw.kind !== 'lesson' && raw.kind !== 'test' && raw.kind !== 'game') return null;
  return {
    id: raw.id,
    kind: raw.kind,
    title: raw.title,
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : undefined,
    wpm: numberOr(raw.wpm, 0, 0, 400),
    accuracy: numberOr(raw.accuracy, 0, 0, 100),
    durationSec: numberOr(raw.durationSec, 0, 0, 60 * 60 * 24),
    timestamp: numberOr(raw.timestamp, Date.now()),
    xp: numberOr(raw.xp, 0, 0, 100000),
    errors: numberOr(raw.errors, 0, 0, 1000000),
    totalKeys: numberOr(raw.totalKeys, 0, 0, 1000000),
    courseId: COURSE_IDS.includes(raw.courseId as CourseId) ? (raw.courseId as CourseId) : undefined,
    lessonId: typeof raw.lessonId === 'string' ? raw.lessonId : undefined,
    stars: typeof raw.stars === 'number' ? numberOr(raw.stars, 0, 0, 3) : undefined,
    testMode: raw.testMode === 'everyday' || raw.testMode === 'passages' || raw.testMode === 'numbers' ? raw.testMode : undefined,
    testDuration: typeof raw.testDuration === 'number' ? numberOr(raw.testDuration, 60, 1, 3600) : undefined,
    gameId: typeof raw.gameId === 'string' ? raw.gameId : undefined,
    score: typeof raw.score === 'number' ? numberOr(raw.score, 0, 0, 10000000) : undefined,
    words: typeof raw.words === 'number' ? numberOr(raw.words, 0, 0, 1000000) : undefined,
    problemKeys: Array.isArray(raw.problemKeys)
      ? raw.problemKeys
          .filter((k): k is { key: string; count: number } => isObject(k) && typeof k.key === 'string' && typeof k.count === 'number')
          .map((k) => ({ key: k.key, count: k.count }))
      : undefined,
  };
}

/** Merge a persisted blob with defaults, dropping anything malformed. */
export function hydrateState(raw: unknown): AppState {
  const base = defaultState();
  if (!isObject(raw)) return base;

  const profile = isObject(raw.profile) ? raw.profile : {};
  const settings = isObject(raw.settings) ? raw.settings : {};
  const theme: ThemeMode = settings.theme === 'dark' ? 'dark' : 'light';
  const activeCourse = COURSE_IDS.includes(profile.activeCourse as CourseId) ? (profile.activeCourse as CourseId) : 'touch';
  const safeSettings: Settings = {
    sound: boolOr(settings.sound, base.settings.sound),
    showKeyboard: boolOr(settings.showKeyboard, base.settings.showKeyboard),
    stopOnMistakes: boolOr(settings.stopOnMistakes, base.settings.stopOnMistakes),
    dailyGoalMin: numberOr(settings.dailyGoalMin, base.settings.dailyGoalMin, 1, 180),
    theme,
  };

  const lessons: AppState['lessons'] = {};
  if (isObject(raw.lessons)) {
    for (const [id, value] of Object.entries(raw.lessons)) {
      if (!isObject(value)) continue;
      lessons[id] = {
        stars: numberOr(value.stars, 0, 0, 3),
        bestWpm: numberOr(value.bestWpm, 0, 0, 400),
        bestAccuracy: numberOr(value.bestAccuracy, 0, 0, 100),
        completions: numberOr(value.completions, 0, 0, 100000),
        lastAt: numberOr(value.lastAt, 0),
        lastWpm: numberOr(value.lastWpm, 0, 0, 400),
      };
    }
  }

  const sessions = Array.isArray(raw.sessions)
    ? raw.sessions
        .map(sanitizeSession)
        .filter((s): s is SessionEntry => s !== null)
        .slice(0, 500)
    : [];

  const activity: Record<string, number> = {};
  if (isObject(raw.activity)) {
    for (const [key, value] of Object.entries(raw.activity)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(key) && typeof value === 'number' && Number.isFinite(value)) {
        activity[key] = Math.max(0, value);
      }
    }
  }

  const keyErrors: Record<string, number> = {};
  if (isObject(raw.keyErrors)) {
    for (const [key, value] of Object.entries(raw.keyErrors)) {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) keyErrors[key] = Math.round(value);
    }
  }

  const gameBest: AppState['gameBest'] = {};
  if (isObject(raw.gameBest)) {
    for (const [id, value] of Object.entries(raw.gameBest)) {
      if (!isObject(value)) continue;
      gameBest[id] = {
        score: numberOr(value.score, 0),
        wpm: numberOr(value.wpm, 0, 0, 400),
        accuracy: numberOr(value.accuracy, 0, 0, 100),
        at: numberOr(value.at, 0),
      };
    }
  }

  return {
    version: 1,
    profile: {
      name: stringOr(profile.name, '').slice(0, 40),
      onboarded: boolOr(profile.onboarded, false),
      activeCourse,
      joinedAt: numberOr(profile.joinedAt, base.profile.joinedAt),
    },
    settings: safeSettings,
    xp: numberOr(raw.xp, 0, 0, 100000000),
    lessons,
    sessions,
    activity,
    keyErrors,
    gameBest,
  };
}

export function loadState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return hydrateState(JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

export function saveState(state: AppState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private browsing or full storage: the app remains usable for this session.
  }
}
