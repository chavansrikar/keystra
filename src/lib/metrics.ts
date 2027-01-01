import type { KeyCount, Metrics } from '../types';

export interface TrackerInput {
  correctChars: number;
  correctKeys: number;
  totalKeys: number;
  startedAt: number;
  endedAt: number;
  problemKeys?: KeyCount[];
  typedChars?: number;
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Canonical Keystra metrics.
 *  - WPM: correct characters / 5 / minutes elapsed (the standard "net" measure).
 *  - Raw WPM: all key presses / 5 / minutes elapsed.
 *  - Accuracy: correct key presses / all key presses.
 */
export function computeMetrics(input: TrackerInput): Metrics {
  const elapsedMs = Math.max(1, input.endedAt - input.startedAt);
  const durationSec = elapsedMs / 1000;
  const minutes = durationSec / 60;
  const totalKeys = Math.max(0, input.totalKeys);
  const correctKeys = Math.min(totalKeys, Math.max(0, input.correctKeys));
  const correctChars = Math.max(0, input.correctChars);
  const errors = totalKeys - correctKeys;
  const wpm = round1(Math.min(320, correctChars / 5 / minutes));
  const rawWpm = round1(Math.min(360, totalKeys / 5 / minutes));
  const accuracy = totalKeys > 0 ? round1((correctKeys / totalKeys) * 100) : 100;
  const problemKeys = [...(input.problemKeys ?? [])]
    .filter((k) => k.count > 0)
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));

  return {
    wpm,
    rawWpm,
    accuracy,
    durationSec: round1(durationSec),
    errors,
    totalKeys,
    correctKeys,
    correctChars,
    typedChars: input.typedChars ?? correctChars + errors,
    problemKeys,
  };
}

/** Live reading while a session is still running. */
export function liveMetrics(
  stats: { correctChars: number; correctKeys: number; totalKeys: number; startedAt: number | null },
  now: number,
): { wpm: number; accuracy: number; elapsedSec: number; errors: number } {
  const startedAt = stats.startedAt;
  if (!startedAt) return { wpm: 0, accuracy: 100, elapsedSec: 0, errors: 0 };
  const elapsedSec = Math.max(0, (now - startedAt) / 1000);
  const minutes = Math.max(elapsedSec, 0.75) / 60;
  const wpm = stats.startedAt ? Math.min(320, stats.correctChars / 5 / minutes) : 0;
  const accuracy = stats.totalKeys > 0 ? (stats.correctKeys / stats.totalKeys) * 100 : 100;
  return {
    wpm: Math.round(wpm),
    accuracy: Math.round(accuracy),
    elapsedSec,
    errors: stats.totalKeys - stats.correctKeys,
  };
}

export function accuracyRounded(accuracy: number): number {
  return Math.round(accuracy);
}
