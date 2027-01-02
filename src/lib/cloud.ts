import type { AppState, CourseId, GameBest, LessonProgress, SessionEntry } from '../types';
import { COURSE_IDS } from '../data/catalog';
import type { ApiUser, CloudProgress, CloudSnapshot } from './api';

/**
 * Pure helpers that bridge the local-first AppState and the cloud progress
 * document. Settings and onboarding stay device-local; only the learning
 * record below is uploaded.
 */

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function cloudSnapshot(state: AppState): CloudSnapshot {
  return {
    xp: Math.max(0, Math.round(state.xp)),
    lessons: cloneJson(state.lessons),
    sessions: cloneJson(state.sessions).slice(0, 500),
    activity: { ...state.activity },
    keyErrors: { ...state.keyErrors },
    gameBest: cloneJson(state.gameBest),
    profile: {
      name: state.profile.name.trim().slice(0, 40),
      activeCourse: state.profile.activeCourse,
      joinedAt: state.profile.joinedAt,
    },
  };
}

export function hasMeaningfulProgress(state: AppState): boolean {
  return (
    state.xp > 0 ||
    state.sessions.length > 0 ||
    Object.keys(state.lessons).length > 0 ||
    Object.keys(state.gameBest).length > 0 ||
    Object.keys(state.activity).length > 0
  );
}

export function cloudHasHistory(source: CloudProgress | CloudSnapshot): boolean {
  return (
    source.xp > 0 ||
    source.sessions.length > 0 ||
    Object.keys(source.lessons).length > 0 ||
    Object.keys(source.gameBest).length > 0
  );
}

export interface AdoptOptions {
  /** Force the onboarding flag (true after an explicit sign-in / registration). */
  onboarded?: boolean;
}

/**
 * Build the new local AppState after the server returns the merged cloud
 * document. Device settings and the onboarding state are preserved unless
 * explicitly overridden, and the cloud's learning record replaces local data.
 */
export function adoptCloudProgress(
  cloud: CloudProgress | CloudSnapshot,
  user: ApiUser,
  local: AppState,
  options: AdoptOptions = {},
): AppState {
  const profile = cloud.profile ?? { name: '', activeCourse: 'touch' as CourseId, joinedAt: 0 };
  const activeCourse = COURSE_IDS.includes(profile.activeCourse as CourseId) ? profile.activeCourse : local.profile.activeCourse;
  const name = (profile.name || local.profile.name || user.name || '').trim().slice(0, 40);
  const onboarded = options.onboarded ?? (local.profile.onboarded || cloudHasHistory(cloud));
  const lessons = cloneJson(cloud.lessons ?? {}) as Record<string, LessonProgress>;
  const sessions = cloneJson(cloud.sessions ?? []) as SessionEntry[];
  sessions.sort((a, b) => b.timestamp - a.timestamp);
  const gameBest = cloneJson(cloud.gameBest ?? {}) as Record<string, GameBest>;
  return {
    version: 1,
    profile: {
      name,
      onboarded,
      activeCourse,
      joinedAt: profile.joinedAt > 0 ? profile.joinedAt : local.profile.joinedAt,
    },
    settings: { ...local.settings },
    xp: Math.max(0, Math.round(cloud.xp ?? 0)),
    lessons,
    sessions: sessions.slice(0, 500),
    activity: { ...(cloud.activity ?? {}) },
    keyErrors: { ...(cloud.keyErrors ?? {}) },
    gameBest,
  };
}
