export type CourseId = 'touch' | 'flow' | 'symbols' | 'code';
export type ThemeMode = 'light' | 'dark';

export interface Lesson {
  id: string;
  courseId: CourseId;
  unitId: string;
  title: string;
  blurb: string;
  focus: string[];
  kind: 'lesson' | 'review' | 'check';
  steps: string[];
  targetWpm: number;
  targetAccuracy: number;
  xp: number;
  tip: string;
  order: number;
  courseOrder: number;
  chars: number;
  minutes: number;
}

export interface Unit {
  id: string;
  title: string;
  description: string;
  lessonIds: string[];
}

export interface Course {
  id: CourseId;
  title: string;
  kicker: string;
  description: string;
  level: string;
  accent: string;
  units: Unit[];
  lessonIds: string[];
  chars: number;
  minutes: number;
}

export interface LessonProgress {
  stars: number;
  bestWpm: number;
  bestAccuracy: number;
  completions: number;
  lastAt: number;
  lastWpm: number;
}

export type SessionKind = 'lesson' | 'test' | 'game';

export interface KeyCount {
  key: string;
  count: number;
}

export interface Metrics {
  wpm: number;
  rawWpm: number;
  accuracy: number;
  durationSec: number;
  errors: number;
  totalKeys: number;
  correctKeys: number;
  correctChars: number;
  typedChars: number;
  problemKeys: KeyCount[];
}

export interface SessionEntry {
  id: string;
  kind: SessionKind;
  title: string;
  subtitle?: string;
  wpm: number;
  accuracy: number;
  durationSec: number;
  timestamp: number;
  xp: number;
  errors: number;
  totalKeys: number;
  courseId?: CourseId;
  lessonId?: string;
  stars?: number;
  testMode?: TestCategory;
  testDuration?: number;
  gameId?: string;
  score?: number;
  words?: number;
  problemKeys?: KeyCount[];
}

export interface Settings {
  sound: boolean;
  showKeyboard: boolean;
  stopOnMistakes: boolean;
  dailyGoalMin: number;
  theme: ThemeMode;
}

export interface Profile {
  name: string;
  onboarded: boolean;
  activeCourse: CourseId;
  joinedAt: number;
}

export interface GameBest {
  score: number;
  wpm: number;
  accuracy: number;
  at: number;
}

export interface AppState {
  version: 1;
  profile: Profile;
  settings: Settings;
  xp: number;
  lessons: Record<string, LessonProgress>;
  sessions: SessionEntry[];
  activity: Record<string, number>;
  keyErrors: Record<string, number>;
  gameBest: Record<string, GameBest>;
}

export type TestCategory = 'everyday' | 'passages' | 'numbers';
export type GameId = 'word-rain' | 'key-pop';
export type AuthStatus = 'checking' | 'unavailable' | 'anonymous' | 'authenticated';
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export interface LessonResultSummary {
  xpGain: number;
  goalBonus: number;
  firstTime: boolean;
  newBestWpm: boolean;
  newBestAccuracy: boolean;
  stars: number;
  goalReached: boolean;
}

export interface TestResultSummary {
  xpGain: number;
  goalBonus: number;
  isPersonalBest: boolean;
  previousBest: number;
  rating: string;
  goalReached: boolean;
}

export interface GameResultSummary {
  xpGain: number;
  goalBonus: number;
  isPersonalBest: boolean;
  previousBest: number;
  goalReached: boolean;
}

export type Route =
  | { name: 'lessons' }
  | { name: 'lesson'; lessonId: string }
  | { name: 'tests' }
  | { name: 'test'; durationSec: number; category: TestCategory }
  | { name: 'games' }
  | { name: 'game'; gameId: GameId }
  | { name: 'progress' }
  | { name: 'setup' }
  | { name: 'account' }
  | { name: 'admin' }
  | { name: 'notfound' };
