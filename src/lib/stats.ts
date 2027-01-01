import type { AppState, CourseId, KeyCount, Lesson, SessionEntry, TestCategory } from '../types';
import { COURSES, COURSE_BY_ID, LESSONS, LESSON_BY_ID, TOTAL_LESSONS, nextCourseAfter } from '../data/catalog';

/* ------------------------------------------------------------------ */
/*  Dates + time                                                       */
/* ------------------------------------------------------------------ */

export function dateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(date: Date, delta: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + delta);
  return next;
}

export function activitySeconds(state: AppState, key: string = dateKey()): number {
  return Math.round(state.activity[key] ?? 0);
}

export function goalSeconds(state: AppState): number {
  return Math.max(1, state.settings.dailyGoalMin) * 60;
}

export function goalPercent(state: AppState, now: Date = new Date()): number {
  const today = activitySeconds(state, dateKey(now));
  return Math.min(100, Math.round((today / goalSeconds(state)) * 100));
}

/** Consecutive active days ending today (or yesterday, if today has not started yet). */
export function streakDays(state: AppState, now: Date = new Date()): number {
  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!(state.activity[dateKey(cursor)] > 0)) {
    cursor = addDays(cursor, -1);
    if (!(state.activity[dateKey(cursor)] > 0)) return 0;
  }
  let streak = 0;
  for (let i = 0; i < 3660; i += 1) {
    if (state.activity[dateKey(cursor)] > 0) {
      streak += 1;
      cursor = addDays(cursor, -1);
    } else {
      break;
    }
  }
  return streak;
}

export function dayGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 5) return 'Burning the midnight oil';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function formatMinutes(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const mins = Math.round(s / 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function formatLongMinutes(seconds: number): string {
  const mins = Math.round(Math.max(0, seconds) / 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function formatDateShort(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatRelativeDay(ts: number, now: Date = new Date()): string {
  const key = dateKey(new Date(ts));
  if (key === dateKey(now)) return 'Today';
  if (key === dateKey(addDays(now, -1))) return 'Yesterday';
  return formatDateShort(ts);
}

/* ------------------------------------------------------------------ */
/*  Level + XP                                                         */
/* ------------------------------------------------------------------ */

export const LEVEL_STEP = 300;

const LEVEL_TITLES = [
  'Curious fingers',
  'Home-row rookie',
  'Steady hands',
  'Rhythm finder',
  'Flow seeker',
  'Quick draw',
  'Keyboard athlete',
  'Typing virtuoso',
  'Keystra legend',
];

export interface LevelInfo {
  level: number;
  title: string;
  into: number;
  need: number;
  percent: number;
  totalXp: number;
}

export function levelInfo(xp: number): LevelInfo {
  const safeXp = Math.max(0, Math.round(xp));
  const level = Math.floor(safeXp / LEVEL_STEP) + 1;
  const into = safeXp % LEVEL_STEP;
  const title = LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, level - 1)];
  return {
    level,
    title,
    into,
    need: LEVEL_STEP,
    percent: Math.round((into / LEVEL_STEP) * 100),
    totalXp: safeXp,
  };
}

/* ------------------------------------------------------------------ */
/*  Courses + lessons                                                  */
/* ------------------------------------------------------------------ */

export function isLessonComplete(state: AppState, lessonId: string): boolean {
  return (state.lessons[lessonId]?.completions ?? 0) > 0;
}

export function completedLessonCount(state: AppState): number {
  return LESSONS.filter((l) => isLessonComplete(state, l.id)).length;
}

export function totalStars(state: AppState): number {
  // Only count real catalog lessons so stale or hand-edited keys cannot inflate the total.
  return LESSONS.reduce((sum, lesson) => {
    const progress = state.lessons[lesson.id];
    return sum + (progress && progress.completions > 0 ? progress.stars : 0);
  }, 0);
}

export interface CourseProgressInfo {
  courseId: CourseId;
  completed: number;
  total: number;
  percent: number;
  stars: number;
  maxStars: number;
  nextLesson: Lesson | null;
}

export function courseProgress(state: AppState, courseId: CourseId): CourseProgressInfo {
  const course = COURSE_BY_ID[courseId];
  const completed = course.lessonIds.filter((id) => isLessonComplete(state, id)).length;
  const stars = course.lessonIds.reduce((sum, id) => sum + (state.lessons[id]?.stars ?? 0), 0);
  const next = course.lessonIds.map((id) => LESSON_BY_ID[id]).find((l) => l && !isLessonComplete(state, l.id)) ?? null;
  return {
    courseId,
    completed,
    total: course.lessonIds.length,
    percent: course.lessonIds.length ? Math.round((completed / course.lessonIds.length) * 100) : 0,
    stars,
    maxStars: course.lessonIds.length * 3,
    nextLesson: next,
  };
}

/** The next lesson to recommend: first unfinished in the active course, then the next course. */
export function currentLesson(state: AppState): Lesson | null {
  const active = courseProgress(state, state.profile.activeCourse);
  if (active.nextLesson) return active.nextLesson;
  let course: CourseId | null = state.profile.activeCourse;
  while (course) {
    const nextCourse = nextCourseAfter(course);
    if (!nextCourse) break;
    const info = courseProgress(state, nextCourse.id);
    if (info.nextLesson) return info.nextLesson;
    course = nextCourse.id;
  }
  return null;
}

export function nextRecommendedLesson(state: AppState): Lesson {
  return currentLesson(state) ?? LESSONS[0];
}

export function courseOrder(courseId: CourseId): number {
  return COURSES.findIndex((c) => c.id === courseId);
}

export function bestLessonWpm(lessonId: string, state: AppState): number {
  return state.lessons[lessonId]?.bestWpm ?? 0;
}

/* ------------------------------------------------------------------ */
/*  Sessions                                                           */
/* ------------------------------------------------------------------ */

export function sortedSessions(state: AppState): SessionEntry[] {
  return [...state.sessions].sort((a, b) => b.timestamp - a.timestamp);
}

export function recentSessions(state: AppState, limit = 8): SessionEntry[] {
  return sortedSessions(state).slice(0, limit);
}

export function sessionsOfKind(state: AppState, kind: SessionEntry['kind'], limit?: number): SessionEntry[] {
  const list = sortedSessions(state).filter((s) => s.kind === kind);
  return typeof limit === 'number' ? list.slice(0, limit) : list;
}

export function averageWpm(sessions: SessionEntry[]): number {
  const useful = sessions.filter((s) => s.kind !== 'game' && s.totalKeys > 0);
  if (!useful.length) return 0;
  return Math.round(useful.reduce((sum, s) => sum + s.wpm, 0) / useful.length);
}

export function averageAccuracy(sessions: SessionEntry[]): number {
  const useful = sessions.filter((s) => s.totalKeys > 0);
  if (!useful.length) return 0;
  return Math.round(useful.reduce((sum, s) => sum + s.accuracy, 0) / useful.length);
}

export function recentAverageWpm(state: AppState, count = 5): number {
  return averageWpm(sortedSessions(state).filter((s) => s.kind !== 'game').slice(0, count));
}

export function bestWpmEver(state: AppState): number {
  // Ignore games, empty sessions and unknown lesson ids so a stray entry cannot inflate the record.
  const typing = state.sessions.filter((s) => s.kind !== 'game' && s.totalKeys > 0);
  const bestSession = typing.reduce((best, s) => Math.max(best, s.wpm), 0);
  const bestLesson = LESSONS.reduce((best, l) => Math.max(best, state.lessons[l.id]?.bestWpm ?? 0), 0);
  return Math.round(Math.max(bestSession, bestLesson));
}

export function totalPracticeSeconds(state: AppState): number {
  return Object.values(state.activity).reduce((sum, sec) => sum + sec, 0);
}

export function personalBest(state: AppState, category?: TestCategory, durationSec?: number): number {
  let best = 0;
  for (const s of state.sessions) {
    if (s.kind !== 'test') continue;
    if (category && s.testMode !== category) continue;
    if (typeof durationSec === 'number' && s.testDuration !== durationSec) continue;
    if (s.wpm > best) best = s.wpm;
  }
  return Math.round(best);
}

export function sessionsToday(state: AppState, now: Date = new Date()): SessionEntry[] {
  const today = dateKey(now);
  return state.sessions.filter((s) => dateKey(new Date(s.timestamp)) === today);
}

export function testRating(wpm: number): string {
  if (wpm < 20) return 'Warming up';
  if (wpm < 30) return 'Finding your rhythm';
  if (wpm < 45) return 'Solid pace';
  if (wpm < 60) return 'Fast fingers';
  if (wpm < 80) return 'Speeding along';
  return 'Lightning hands';
}

/* ------------------------------------------------------------------ */
/*  Weekly activity + charts                                           */
/* ------------------------------------------------------------------ */

export interface DayActivity {
  key: string;
  weekday: string;
  short: string;
  dayNumber: string;
  seconds: number;
  minutes: number;
  isToday: boolean;
}

export function weeklyActivity(state: AppState, now: Date = new Date()): DayActivity[] {
  const out: DayActivity[] = [];
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = dateKey(base);
  for (let i = 6; i >= 0; i -= 1) {
    const d = addDays(base, -i);
    const key = dateKey(d);
    const seconds = Math.round(state.activity[key] ?? 0);
    out.push({
      key,
      weekday: d.toLocaleDateString(undefined, { weekday: 'short' }),
      short: d.toLocaleDateString(undefined, { weekday: 'narrow' }),
      dayNumber: String(d.getDate()),
      seconds,
      minutes: Math.round(seconds / 60),
      isToday: key === todayKey,
    });
  }
  return out;
}

export interface WpmPoint {
  id: string;
  wpm: number;
  accuracy: number;
  timestamp: number;
  title: string;
  kind: SessionEntry['kind'];
}

export function wpmTrend(state: AppState, limit = 12): WpmPoint[] {
  return sortedSessions(state)
    .filter((s) => s.kind !== 'game' && s.totalKeys > 0)
    .slice(0, limit)
    .reverse()
    .map((s) => ({ id: s.id, wpm: s.wpm, accuracy: s.accuracy, timestamp: s.timestamp, title: s.title, kind: s.kind }));
}

/* ------------------------------------------------------------------ */
/*  Problem keys                                                       */
/* ------------------------------------------------------------------ */

export function topProblemKeys(state: AppState, limit = 6): KeyCount[] {
  return Object.entries(state.keyErrors)
    .map(([key, count]) => ({ key, count }))
    .filter((k) => k.count > 0)
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, limit);
}

/* ------------------------------------------------------------------ */
/*  Daily checklist                                                    */
/* ------------------------------------------------------------------ */

export interface QuestInfo {
  id: string;
  title: string;
  description: string;
  detail: string;
  done: boolean;
  percent: number;
}

export function todayQuests(state: AppState, now: Date = new Date()): QuestInfo[] {
  const today = sessionsToday(state, now);
  const typedToday = today.filter((s) => s.totalKeys >= 10);
  const seconds = activitySeconds(state, dateKey(now));
  const warmTarget = 180;
  const precisionDone = typedToday.some((s) => s.kind !== 'game' && s.accuracy >= 95);
  const doubleDone = typedToday.length >= 2;
  return [
    {
      id: 'warmup',
      title: 'Warm up',
      description: `Type for ${warmTarget / 60} focused minutes`,
      detail: `${Math.min(seconds, warmTarget)} / ${warmTarget} sec`,
      done: seconds >= warmTarget,
      percent: Math.min(100, Math.round((seconds / warmTarget) * 100)),
    },
    {
      id: 'precision',
      title: 'Precision rep',
      description: 'Finish a lesson or test at 95%+ accuracy',
      detail: precisionDone ? 'Complete' : 'Not yet',
      done: precisionDone,
      percent: precisionDone ? 100 : 0,
    },
    {
      id: 'double',
      title: 'Double session',
      description: 'Complete two sessions today',
      detail: `${Math.min(typedToday.length, 2)} / 2 sessions`,
      done: doubleDone,
      percent: Math.min(100, Math.round((typedToday.length / 2) * 100)),
    },
  ];
}

/* ------------------------------------------------------------------ */
/*  Badges                                                             */
/* ------------------------------------------------------------------ */

export interface BadgeInfo {
  id: string;
  title: string;
  description: string;
  icon: string;
  earned: boolean;
  progress: number;
  progressLabel: string;
}

export function earnedBadges(state: AppState, now: Date = new Date()): BadgeInfo[] {
  const completed = completedLessonCount(state);
  const allSessions = state.sessions;
  const touch = courseProgress(state, 'touch');
  const bestGame = Math.max(0, ...Object.values(state.gameBest).map((g) => g.score));
  const totalSeconds = totalPracticeSeconds(state);
  const streak = streakDays(state, now);
  const symbolDone = courseProgress(state, 'symbols').completed;
  const codeDone = courseProgress(state, 'code').completed;
  const anyFast = allSessions.some((s) => s.kind !== 'game' && s.wpm >= 40 && s.accuracy >= 90 && s.totalKeys >= 20);
  const anyPrecise = allSessions.some((s) => s.totalKeys >= 40 && s.accuracy >= 98 && s.wpm >= 20);

  return [
    {
      id: 'first-keys',
      title: 'First keys',
      description: 'Complete your first lesson',
      icon: 'spark',
      earned: completed >= 1,
      progress: Math.min(1, completed),
      progressLabel: `${Math.min(1, completed)} / 1`,
    },
    {
      id: 'home-row-hero',
      title: 'Home row hero',
      description: 'Finish the Starting Out unit',
      icon: 'anchor',
      earned: (COURSE_BY_ID.touch.units[0]?.lessonIds ?? []).every((id) => isLessonComplete(state, id)),
      progress: (() => {
        const ids = COURSE_BY_ID.touch.units[0]?.lessonIds ?? [];
        const n = ids.filter((id) => isLessonComplete(state, id)).length;
        return ids.length ? n / ids.length : 0;
      })(),
      progressLabel: `${(COURSE_BY_ID.touch.units[0]?.lessonIds ?? []).filter((id) => isLessonComplete(state, id)).length} / ${COURSE_BY_ID.touch.units[0]?.lessonIds.length ?? 0}`,
    },
    {
      id: 'touch-typist',
      title: 'Touch typist',
      description: 'Complete all 22 Touch Typing lessons',
      icon: 'keyboard',
      earned: touch.completed >= touch.total,
      progress: touch.percent / 100,
      progressLabel: `${touch.completed} / ${touch.total}`,
    },
    {
      id: 'speed-40',
      title: 'Forty club',
      description: 'Reach 40 WPM with 90%+ accuracy',
      icon: 'speed',
      earned: anyFast,
      progress: Math.min(1, Math.max(0, ...allSessions.filter((s) => s.kind !== 'game').map((s) => s.wpm)) / 40),
      progressLabel: anyFast ? 'Earned' : `${Math.round(Math.min(40, Math.max(0, ...allSessions.filter((s) => s.kind !== 'game').map((s) => s.wpm))))} / 40 WPM`,
    },
    {
      id: 'precision',
      title: 'Precision',
      description: 'Finish a 40+ key session at 98%+ accuracy',
      icon: 'target',
      earned: anyPrecise,
      progress: anyPrecise ? 1 : 0,
      progressLabel: anyPrecise ? 'Earned' : 'Locked',
    },
    {
      id: 'streak-7',
      title: 'Seven-day rhythm',
      description: 'Practice 7 days in a row',
      icon: 'flame',
      earned: streak >= 7,
      progress: Math.min(1, streak / 7),
      progressLabel: `${Math.min(7, streak)} / 7 days`,
    },
    {
      id: 'game-on',
      title: 'Game on',
      description: 'Score 300+ points in an arcade game',
      icon: 'gamepad',
      earned: bestGame >= 300,
      progress: Math.min(1, bestGame / 300),
      progressLabel: `${Math.min(300, bestGame)} / 300`,
    },
    {
      id: 'symbol-sage',
      title: 'Symbol sage',
      description: 'Complete a Numbers & Symbols lesson',
      icon: 'hash',
      earned: symbolDone >= 1,
      progress: Math.min(1, symbolDone),
      progressLabel: `${Math.min(1, symbolDone)} / 1`,
    },
    {
      id: 'code-cadet',
      title: 'Code cadet',
      description: 'Complete a Coding Keys lesson',
      icon: 'code',
      earned: codeDone >= 1,
      progress: Math.min(1, codeDone),
      progressLabel: `${Math.min(1, codeDone)} / 1`,
    },
    {
      id: 'marathon',
      title: 'Focused hour',
      description: 'Practice for 60 total minutes',
      icon: 'clock',
      earned: totalSeconds >= 3600,
      progress: Math.min(1, totalSeconds / 3600),
      progressLabel: `${Math.round(Math.min(60, totalSeconds / 60))} / 60 min`,
    },
  ];
}

export { TOTAL_LESSONS };
