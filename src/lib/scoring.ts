import type { Lesson } from '../types';

export interface SessionScoreInput {
  wpm: number;
  accuracy: number;
  totalKeys: number;
}

/** 1 star for finishing, +1 for hitting the accuracy goal, +1 for hitting the WPM goal. */
export function computeStars(lesson: Pick<Lesson, 'targetWpm' | 'targetAccuracy'>, input: SessionScoreInput): number {
  let stars = 1;
  if (input.accuracy >= lesson.targetAccuracy) stars += 1;
  if (input.wpm >= lesson.targetWpm) stars += 1;
  return Math.min(3, stars);
}

export const LESSON_PERFECT_BONUS = 25;

export function lessonXp(lesson: Pick<Lesson, 'xp'>, stars: number): { xpGain: number; goalBonus: number; goalReached: boolean } {
  const goalReached = stars >= 3;
  const goalBonus = goalReached ? LESSON_PERFECT_BONUS : 0;
  return { xpGain: lesson.xp + goalBonus, goalBonus, goalReached };
}

export const TEST_GOAL_ACCURACY = 95;
export const TEST_GOAL_BONUS = 20;
export const TEST_PERSONAL_BEST_BONUS = 20;

export function testXp(input: SessionScoreInput): { xpGain: number; goalBonus: number; goalReached: boolean } {
  const goalReached = input.totalKeys >= 20 && input.accuracy >= TEST_GOAL_ACCURACY;
  const goalBonus = goalReached ? TEST_GOAL_BONUS : 0;
  const base = Math.max(10, Math.round(12 + Math.min(80, input.wpm) * 0.45));
  return { xpGain: base + goalBonus, goalBonus, goalReached };
}

export const GAME_GOAL_BONUS = 20;
export const GAME_PERSONAL_BEST_BONUS = 15;

export function gameXp(score: number, targetScore: number): { xpGain: number; goalBonus: number; goalReached: boolean } {
  const goalReached = score >= targetScore;
  const goalBonus = goalReached ? GAME_GOAL_BONUS : 0;
  const base = Math.min(80, 12 + Math.floor(Math.max(0, score) / 20));
  return { xpGain: base + goalBonus, goalBonus, goalReached };
}

export function gameRating(score: number, targetScore: number): string {
  const ratio = score / Math.max(1, targetScore);
  if (ratio < 0.35) return 'Warming up';
  if (ratio < 0.7) return 'Getting the hang of it';
  if (ratio < 1) return 'So close';
  if (ratio < 1.5) return 'Target cleared';
  return 'Arcade ace';
}

export function testSummaryRating(wpm: number, previousBest: number): string {
  if (previousBest > 0 && wpm > previousBest) return 'New personal best';
  if (wpm >= 60) return 'Fast fingers';
  if (wpm >= 45) return 'Solid pace';
  if (wpm >= 30) return 'Finding your rhythm';
  return 'Warming up';
}
