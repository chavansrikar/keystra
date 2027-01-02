/**
 * Server-side progress validation and idempotent merge.
 *
 * The browser keeps the full AppState (including settings), but only the
 * learning record below is ever uploaded. Everything is clamped / normalized so
 * a malformed or hostile payload can never poison the stored document or the
 * admin views.
 */

export const COURSE_IDS = ['touch', 'flow', 'symbols', 'code'];
const COURSE_SET = new Set(COURSE_IDS);
const TEST_MODE_SET = new Set(['everyday', 'passages', 'numbers']);

export const PROGRESS_LIMITS = {
  sessions: 500,
  lessons: 200,
  activity: 750,
  keyErrors: 250,
  gameBest: 16,
  problemKeysPerSession: 12,
};

const MAX_XP = 100_000_000;
const MAX_TS = 8_640_000_000_000_000;

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampNumber(value, fallback, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function clampInt(value, fallback, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function cleanString(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLength);
}

function optionalString(value, maxLength, pattern = null) {
  const text = cleanString(value, maxLength);
  if (!text) return undefined;
  if (pattern && !pattern.test(text)) return undefined;
  return text;
}

const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;
const LESSON_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const GAME_ID_PATTERN = /^[a-z0-9-]{1,32}$/;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeSession(raw) {
  if (!isObject(raw)) return null;
  if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) return null;
  if (raw.kind !== 'lesson' && raw.kind !== 'test' && raw.kind !== 'game') return null;
  const title = cleanString(raw.title, 120);
  if (!title) return null;

  const session = {
    id: raw.id,
    kind: raw.kind,
    title,
    wpm: round1(clampNumber(raw.wpm, 0, 0, 400)),
    accuracy: round1(clampNumber(raw.accuracy, 0, 0, 100)),
    durationSec: round1(clampNumber(raw.durationSec, 0, 0, 86_400)),
    timestamp: clampInt(raw.timestamp, 0, 0, MAX_TS),
    xp: clampInt(raw.xp, 0, 0, 100_000),
    errors: clampInt(raw.errors, 0, 0, 1_000_000),
    totalKeys: clampInt(raw.totalKeys, 0, 0, 1_000_000),
  };
  const subtitle = optionalString(raw.subtitle, 120);
  if (subtitle) session.subtitle = subtitle;
  if (COURSE_SET.has(raw.courseId)) session.courseId = raw.courseId;
  const lessonId = optionalString(raw.lessonId, 64, LESSON_ID_PATTERN);
  if (lessonId) session.lessonId = lessonId;
  if (typeof raw.stars === 'number') session.stars = clampInt(raw.stars, 0, 0, 3);
  if (TEST_MODE_SET.has(raw.testMode)) session.testMode = raw.testMode;
  if (typeof raw.testDuration === 'number') session.testDuration = clampInt(raw.testDuration, 60, 1, 3600);
  const gameId = optionalString(raw.gameId, 32, GAME_ID_PATTERN);
  if (gameId) session.gameId = gameId;
  if (typeof raw.score === 'number') session.score = clampInt(raw.score, 0, 0, 10_000_000);
  if (typeof raw.words === 'number') session.words = clampInt(raw.words, 0, 0, 1_000_000);

  if (Array.isArray(raw.problemKeys)) {
    const keys = [];
    for (const entry of raw.problemKeys.slice(0, PROGRESS_LIMITS.problemKeysPerSession)) {
      if (!isObject(entry) || typeof entry.key !== 'string') continue;
      const key = entry.key.slice(0, 32);
      if (!key) continue;
      const count = clampInt(entry.count, 0, 0, 1_000_000);
      if (count <= 0) continue;
      keys.push({ key, count });
    }
    if (keys.length) session.problemKeys = keys;
  }
  return session;
}

function sanitizeSessions(raw) {
  if (!Array.isArray(raw)) return [];
  const byId = new Map();
  for (const entry of raw.slice(0, 1200)) {
    const session = sanitizeSession(entry);
    if (!session || byId.has(session.id)) continue;
    byId.set(session.id, session);
  }
  return Array.from(byId.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, PROGRESS_LIMITS.sessions);
}

function sanitizeLessons(raw) {
  const lessons = {};
  if (!isObject(raw)) return lessons;
  let count = 0;
  for (const [id, value] of Object.entries(raw)) {
    if (count >= PROGRESS_LIMITS.lessons) break;
    if (!LESSON_ID_PATTERN.test(id) || !isObject(value)) continue;
    lessons[id] = {
      stars: clampInt(value.stars, 0, 0, 3),
      bestWpm: round1(clampNumber(value.bestWpm, 0, 0, 400)),
      bestAccuracy: round1(clampNumber(value.bestAccuracy, 0, 0, 100)),
      completions: clampInt(value.completions, 0, 0, 100_000),
      lastAt: clampInt(value.lastAt, 0, 0, MAX_TS),
      lastWpm: round1(clampNumber(value.lastWpm, 0, 0, 400)),
    };
    count += 1;
  }
  return lessons;
}

function sanitizeActivity(raw) {
  if (!isObject(raw)) return {};
  const entries = [];
  for (const [key, value] of Object.entries(raw)) {
    if (!DATE_KEY_PATTERN.test(key)) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
    entries.push([key, round1(clampNumber(value, 0, 0, 10_000_000))]);
  }
  entries.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  const activity = {};
  for (const [key, value] of entries.slice(0, PROGRESS_LIMITS.activity)) activity[key] = value;
  return activity;
}

function sanitizeKeyErrors(raw) {
  if (!isObject(raw)) return {};
  const entries = [];
  for (const [key, value] of Object.entries(raw)) {
    if (typeof key !== 'string' || key.length === 0 || key.length > 32) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
    entries.push([key, clampInt(value, 0, 0, 1_000_000)]);
  }
  entries.sort((a, b) => b[1] - a[1]);
  const keyErrors = {};
  for (const [key, value] of entries.slice(0, PROGRESS_LIMITS.keyErrors)) {
    if (value > 0) keyErrors[key] = value;
  }
  return keyErrors;
}

function sanitizeGameBest(raw) {
  const gameBest = {};
  if (!isObject(raw)) return gameBest;
  let count = 0;
  for (const [id, value] of Object.entries(raw)) {
    if (count >= PROGRESS_LIMITS.gameBest) break;
    if (!GAME_ID_PATTERN.test(id) || !isObject(value)) continue;
    gameBest[id] = {
      score: clampInt(value.score, 0, 0, 10_000_000),
      wpm: round1(clampNumber(value.wpm, 0, 0, 400)),
      accuracy: round1(clampNumber(value.accuracy, 0, 0, 100)),
      at: clampInt(value.at, 0, 0, MAX_TS),
    };
    count += 1;
  }
  return gameBest;
}

function sanitizeProfile(raw) {
  const profile = isObject(raw) ? raw : {};
  const name = typeof profile.name === 'string'
    ? profile.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40)
    : '';
  return {
    name,
    activeCourse: COURSE_SET.has(profile.activeCourse) ? profile.activeCourse : 'touch',
    joinedAt: clampInt(profile.joinedAt, 0, 0, MAX_TS),
  };
}

/** Fields the browser syncs (settings and onboarding stay local). */
export function sanitizeProgressFields(raw) {
  const source = isObject(raw) ? raw : {};
  return {
    xp: clampInt(source.xp, 0, 0, MAX_XP),
    lessons: sanitizeLessons(source.lessons),
    sessions: sanitizeSessions(source.sessions),
    activity: sanitizeActivity(source.activity),
    keyErrors: sanitizeKeyErrors(source.keyErrors),
    gameBest: sanitizeGameBest(source.gameBest),
    profile: sanitizeProfile(source.profile),
  };
}

export function emptyProgress(userId, now = Date.now(), name = '') {
  return {
    userId,
    createdAt: now,
    updatedAt: now,
    xp: 0,
    lessons: {},
    sessions: [],
    activity: {},
    keyErrors: {},
    gameBest: {},
    profile: {
      name: cleanString(name, 40),
      activeCourse: 'touch',
      joinedAt: now,
    },
  };
}

export function sanitizeProgressDoc(raw, userId, now = Date.now()) {
  const source = isObject(raw) ? raw : {};
  const fields = sanitizeProgressFields(source);
  if (!fields.profile.joinedAt) fields.profile.joinedAt = now;
  return {
    userId,
    createdAt: clampInt(source.createdAt, now, 0, MAX_TS),
    updatedAt: clampInt(source.updatedAt, now, 0, MAX_TS),
    ...fields,
  };
}

function mergeLessons(stored, incoming) {
  const lessons = { ...stored };
  for (const [id, next] of Object.entries(incoming)) {
    const prev = lessons[id];
    if (!prev) {
      lessons[id] = next;
      continue;
    }
    const latest = next.lastAt >= prev.lastAt ? next : prev;
    lessons[id] = {
      stars: Math.max(prev.stars, next.stars),
      bestWpm: Math.max(prev.bestWpm, next.bestWpm),
      bestAccuracy: Math.max(prev.bestAccuracy, next.bestAccuracy),
      completions: Math.max(prev.completions, next.completions),
      lastAt: latest.lastAt,
      lastWpm: latest.lastWpm,
    };
  }
  return lessons;
}

function mergeActivity(stored, incoming) {
  const merged = { ...stored };
  for (const [key, value] of Object.entries(incoming)) {
    merged[key] = Math.max(merged[key] ?? 0, value);
  }
  const entries = Object.entries(merged).sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  const trimmed = {};
  for (const [key, value] of entries.slice(0, PROGRESS_LIMITS.activity)) trimmed[key] = value;
  return trimmed;
}

function mergeKeyErrors(stored, incoming) {
  const merged = { ...stored };
  for (const [key, value] of Object.entries(incoming)) {
    merged[key] = Math.max(merged[key] ?? 0, value);
  }
  const entries = Object.entries(merged).sort((a, b) => b[1] - a[1]);
  const trimmed = {};
  for (const [key, value] of entries.slice(0, PROGRESS_LIMITS.keyErrors)) trimmed[key] = value;
  return trimmed;
}

function mergeGameBest(stored, incoming) {
  const merged = { ...stored };
  for (const [id, next] of Object.entries(incoming)) {
    const prev = merged[id];
    if (!prev) {
      merged[id] = next;
      continue;
    }
    if (next.score > prev.score || (next.score === prev.score && next.at > prev.at)) {
      merged[id] = {
        score: Math.max(prev.score, next.score),
        wpm: Math.max(prev.wpm, next.wpm),
        accuracy: Math.max(prev.accuracy, next.accuracy),
        at: next.at,
      };
    } else {
      merged[id] = {
        score: prev.score,
        wpm: Math.max(prev.wpm, next.wpm),
        accuracy: Math.max(prev.accuracy, next.accuracy),
        at: Math.max(prev.at, next.at),
      };
    }
  }
  return merged;
}

function mergeProfile(stored, incoming, incomingHasHistory, now, fallbackName) {
  const joinedCandidates = [stored.joinedAt, incoming.joinedAt].filter((value) => value > 0);
  const joinedAt = joinedCandidates.length ? Math.min(...joinedCandidates) : now;
  const name = incoming.name || stored.name || cleanString(fallbackName, 40);
  return {
    name,
    activeCourse: incomingHasHistory ? incoming.activeCourse : stored.activeCourse,
    joinedAt,
  };
}

/**
 * Merge a client snapshot into the stored progress document.
 *
 * Every field is monotonic / idempotent so retries, duplicate tabs and offline
 * replays never inflate XP, sessions, activity or key error counts. New session
 * XP is credited when a fresh snapshot arrives from a device that had not yet
 * seen the sessions already stored on the server.
 */
export function mergeProgress({ stored, incoming, userId, now = Date.now(), fallbackName = '' }) {
  const storedDoc = sanitizeProgressDoc(stored, userId, now);
  const incomingFields = sanitizeProgressFields(incoming);

  const sessionById = new Map();
  for (const session of storedDoc.sessions) sessionById.set(session.id, session);
  let addedXp = 0;
  for (const session of incomingFields.sessions) {
    if (sessionById.has(session.id)) continue;
    sessionById.set(session.id, session);
    addedXp += session.xp;
  }
  const sessions = Array.from(sessionById.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, PROGRESS_LIMITS.sessions);

  // XP is only ever credited through genuinely new sessions, so a stale or
  // hostile snapshot can neither lower the stored total nor inflate it.
  const xp = clampInt(storedDoc.xp + addedXp, 0, 0, MAX_XP);
  const incomingHasHistory =
    incomingFields.sessions.length > 0 || Object.keys(incomingFields.lessons).length > 0;

  return {
    userId,
    createdAt: storedDoc.createdAt,
    updatedAt: now,
    xp,
    lessons: mergeLessons(storedDoc.lessons, incomingFields.lessons),
    sessions,
    activity: mergeActivity(storedDoc.activity, incomingFields.activity),
    keyErrors: mergeKeyErrors(storedDoc.keyErrors, incomingFields.keyErrors),
    gameBest: mergeGameBest(storedDoc.gameBest, incomingFields.gameBest),
    profile: mergeProfile(storedDoc.profile, incomingFields.profile, incomingHasHistory, now, fallbackName),
  };
}

/** Compact summary used by the admin dashboard. */
export function summarizeProgress(progress) {
  const doc = isObject(progress) ? progress : emptyProgress('', 0);
  const lessons = isObject(doc.lessons) ? doc.lessons : {};
  const sessions = Array.isArray(doc.sessions) ? doc.sessions : [];
  let lessonsCompleted = 0;
  let totalStars = 0;
  let bestLessonWpm = 0;
  for (const lesson of Object.values(lessons)) {
    if (!isObject(lesson)) continue;
    if ((lesson.completions ?? 0) > 0) lessonsCompleted += 1;
    totalStars += lesson.stars ?? 0;
    bestLessonWpm = Math.max(bestLessonWpm, lesson.bestWpm ?? 0);
  }
  let bestSessionWpm = 0;
  let totalPracticeSec = 0;
  for (const session of sessions) {
    if (!isObject(session)) continue;
    bestSessionWpm = Math.max(bestSessionWpm, session.wpm ?? 0);
    totalPracticeSec += session.durationSec ?? 0;
  }
  const activitySec = Object.values(isObject(doc.activity) ? doc.activity : {}).reduce(
    (sum, value) => sum + (typeof value === 'number' ? value : 0),
    0,
  );
  return {
    xp: doc.xp ?? 0,
    lessonsCompleted,
    totalStars,
    sessions: sessions.length,
    bestWpm: Math.round(Math.max(bestLessonWpm, bestSessionWpm) * 10) / 10,
    practiceSeconds: Math.round(Math.max(totalPracticeSec, activitySec)),
  };
}
