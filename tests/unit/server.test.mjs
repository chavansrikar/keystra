import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  StoreConflictError,
  assertStoreKey,
  createStore,
  isBlobConflict,
  normalizeBlobEtag,
  sha256Hex,
  storeKeys,
  storeMode,
} from '../../server/store.js';
import {
  HttpError,
  methodNotAllowed,
} from '../../server/errors.js';
import {
  assertSameOrigin,
  parseCookies,
  readJsonBody,
  requireJsonContentType,
} from '../../server/http.js';
import {
  PROGRESS_LIMITS,
  emptyProgress,
  mergeProgress,
  sanitizeProgressFields,
  summarizeProgress,
} from '../../server/progress.js';
import {
  adminEmails,
  clearSessionCookie,
  consumeRateLimit,
  createAccount,
  createSession,
  deleteSession,
  equalizePasswordTiming,
  generateSessionToken,
  getSessionAccount,
  hashPassword,
  isAdminEmail,
  normalizeEmail,
  publicUser,
  sessionCookie,
  validateEmail,
  validateName,
  validatePassword,
  verifyPassword,
} from '../../server/auth.js';

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'keystra-unit-'));
}

describe('store', () => {
  test('validates keys and refuses traversal', () => {
    assert.equal(storeKeys.account('abc-123'), 'accounts/abc-123.json');
    assert.equal(storeKeys.emailIndex('deadbeef'), 'email-index/deadbeef.json');
    assert.equal(storeKeys.session('tok'), 'sessions/tok.json');
    assert.equal(storeKeys.progress('u1'), 'progress/u1.json');
    for (const bad of ['../x.json', 'accounts/../x.json', 'accounts/x.txt', '/accounts/x.json', 'accounts/x', 'other/x.json', 'accounts/.json', 'accounts/x.json\n']) {
      assert.throws(() => assertStoreKey(bad), /Invalid store key/);
    }
    assert.throws(() => storeKeys.account('../evil'), /Invalid store key/);
  });

  test('storeMode follows KEYSTRA_STORE and Vercel Blob env', () => {
    assert.equal(storeMode({}), 'filesystem');
    assert.equal(storeMode({ VERCEL: '1' }), 'filesystem');
    assert.equal(storeMode({ VERCEL: '1', BLOB_STORE_ID: 'store_x' }), 'blob');
    assert.equal(storeMode({ VERCEL: '1', BLOB_STORE_ID: 'store_x', KEYSTRA_STORE: 'fs' }), 'filesystem');
    assert.equal(storeMode({ KEYSTRA_STORE: 'blob' }), 'blob');
    assert.equal(storeMode({ BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_x' }), 'blob');
    assert.equal(storeMode({ BLOB_READ_WRITE_TOKEN: 'x', KEYSTRA_STORE: 'filesystem' }), 'filesystem');
  });

  test('blob weak etags are normalized and blob conflicts are classified', () => {
    assert.equal(normalizeBlobEtag('W/"abc123"'), '"abc123"');
    assert.equal(normalizeBlobEtag('"abc123"'), '"abc123"');
    assert.equal(normalizeBlobEtag('  W/"abc123" '), '"abc123"');
    assert.equal(normalizeBlobEtag(undefined), '');
    assert.equal(normalizeBlobEtag(null), '');
    assert.equal(
      isBlobConflict(new Error('Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it.')),
      true,
    );
    assert.equal(isBlobConflict(new Error('Vercel Blob: Precondition failed: ETag mismatch.')), true);
    assert.equal(isBlobConflict(Object.assign(new Error('conflict'), { status: 409 })), true);
    assert.equal(isBlobConflict(Object.assign(new Error('conflict'), { statusCode: 412 })), true);
    assert.equal(isBlobConflict(new Error('fetch failed')), false);
    assert.equal(isBlobConflict(null), false);
  });

  test('filesystem store supports create-only, ifMatch updates, delete and list', async () => {
    const dir = await tempDir();
    try {
      const store = createStore({ KEYSTRA_STORE: 'fs', KEYSTRA_DATA_DIR: dir });
      assert.equal(await store.get('progress/u1.json'), null);
      const created = await store.put('progress/u1.json', { xp: 1 }, { ifMatch: null });
      assert.match(created.etag, /^".+"$/);
      await assert.rejects(store.put('progress/u1.json', { xp: 2 }, { ifMatch: null }), StoreConflictError);
      await assert.rejects(store.put('progress/u1.json', { xp: 2 }, { ifMatch: '"stale"' }), StoreConflictError);
      const before = await store.get('progress/u1.json');
      assert.deepEqual(before.data, { xp: 1 });
      assert.equal(before.etag, created.etag);
      const updated = await store.put('progress/u1.json', { xp: 2 }, { ifMatch: before.etag });
      assert.notEqual(updated.etag, created.etag);
      assert.deepEqual((await store.get('progress/u1.json')).data, { xp: 2 });
      await store.put('progress/u2.json', { xp: 3 }, { ifMatch: null });
      await store.put('progress/game.json', { ok: true });
      assert.deepEqual(await store.list('progress/'), ['progress/game.json', 'progress/u1.json', 'progress/u2.json']);
      assert.deepEqual(await store.list('accounts/'), []);
      await store.del('progress/u1.json');
      await store.del('progress/u1.json');
      assert.equal(await store.get('progress/u1.json'), null);
      await assert.rejects(store.list('progress'), /Invalid store prefix/);
      const mode = (await fs.stat(path.join(dir, 'progress', 'u2.json'))).mode & 0o777;
      assert.equal(mode, 0o600);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('scrypt password hashing', () => {
  test('hashes and verifies with per-password salt and timing-safe compare', async () => {
    const a = await hashPassword('correct horse battery staple');
    const b = await hashPassword('correct horse battery staple');
    assert.match(a, /^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    assert.notEqual(a, b);
    assert.equal(await verifyPassword('correct horse battery staple', a), true);
    assert.equal(await verifyPassword('wrong', a), false);
    assert.equal(await verifyPassword('correct horse battery staple', b), true);
    assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
    assert.equal(await verifyPassword('anything', null), false);
    assert.equal(await verifyPassword('anything', 'scrypt$7$8$1$abcd$efgh'), false);
    assert.equal(await verifyPassword('anything', 'scrypt$16384$8$1$!!!!$!!!!'), false);
    const parsed = a.split('$');
    const tampered = [...parsed.slice(0, 5), Buffer.alloc(64).toString('base64url')].join('$');
    assert.equal(await verifyPassword('correct horse battery staple', tampered), false);
    await equalizePasswordTiming('whatever');
  });
});

describe('auth validation + cookies + admin role', () => {
  test('validation helpers normalize and reject bad input', () => {
    assert.equal(normalizeEmail('  Ava@Example.COM '), 'ava@example.com');
    assert.equal(validateEmail('ava@example.com'), 'ava@example.com');
    assert.throws(() => validateEmail('nope'), (e) => e instanceof HttpError && e.status === 400);
    assert.throws(() => validateEmail('a@b.c'), (e) => e.status === 400);
    assert.equal(validatePassword('12345678'), '12345678');
    assert.throws(() => validatePassword('short'), (e) => e.status === 400);
    assert.throws(() => validatePassword('x'.repeat(201)), (e) => e.status === 400);
    assert.equal(validateName('  Ava  '), 'Ava');
    assert.equal(validateName(undefined), '');
    assert.throws(() => validateName('x'.repeat(41)), (e) => e.status === 400);
  });

  test('session cookies are hardened', () => {
    const cookie = sessionCookie('tok_value');
    assert.match(cookie, /^keystra_session=tok_value;/);
    assert.match(cookie, /Path=\//);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Max-Age=2592000/);
    assert.doesNotMatch(cookie, /Secure/);
    assert.match(sessionCookie('tok_value', { secure: true }), /Secure/);
    const cleared = clearSessionCookie({ secure: true });
    assert.match(cleared, /Max-Age=0/);
    assert.match(cleared, /keystra_session=;/);
    assert.match(cleared, /Secure/);
    assert.equal(generateSessionToken().length, 43);
    assert.notEqual(generateSessionToken(), generateSessionToken());
  });

  test('parseCookies decodes values and tolerates junk', () => {
    assert.deepEqual(parseCookies({ headers: { cookie: 'a=1; keystra_session=abc%2Ddef; bad; b=' } }), {
      a: '1',
      keystra_session: 'abc-def',
      b: '',
    });
    assert.deepEqual(parseCookies({ headers: {} }), {});
  });

  test('admin role uses ADMIN_EMAILS with default fallback', () => {
    assert.deepEqual(adminEmails({}), ['chavansrikar@gmail.com']);
    assert.equal(isAdminEmail('ChavanSrikar@gmail.com', {}), true);
    assert.equal(isAdminEmail('user@example.com', {}), false);
    assert.deepEqual(adminEmails({ ADMIN_EMAILS: ' Admin@Example.com, two@example.com ' }), ['admin@example.com', 'two@example.com']);
    assert.equal(isAdminEmail('two@example.com', { ADMIN_EMAILS: 'admin@example.com,two@example.com' }), true);
    assert.equal(isAdminEmail('nope@example.com', { ADMIN_EMAILS: 'admin@example.com' }), false);
  });

  test('publicUser never exposes password hashes', () => {
    const user = publicUser({ id: 'u1', email: 'a@b.co', name: 'A', passwordHash: 'scrypt$secret', createdAt: 5, updatedAt: 6, lastLoginAt: 7 });
    assert.deepEqual(user, { id: 'u1', email: 'a@b.co', name: 'A', createdAt: 5, isAdmin: false });
    assert.equal('passwordHash' in user, false);
  });

  test('account creation, login lookup and sessions round-trip on the FS store', async () => {
    const dir = await tempDir();
    try {
      const store = createStore({ KEYSTRA_STORE: 'fs', KEYSTRA_DATA_DIR: dir });
      const now = 1_700_000_000_000;
      const account = await createAccount({ store, email: 'User@Example.com', password: 'password123', name: '', now });
      assert.equal(account.email, 'user@example.com');
      assert.equal(account.name, 'user');
      assert.match(account.passwordHash, /^scrypt\$/);
      await assert.rejects(
        createAccount({ store, email: 'user@example.com', password: 'password123', name: 'Dup', now }),
        (e) => e instanceof HttpError && e.status === 409,
      );
      const session = await createSession(store, account.id, now);
      const restored = await getSessionAccount(store, session.token, now + 1000);
      assert.equal(restored.account.id, account.id);
      assert.equal(restored.account.passwordHash, account.passwordHash);
      const raw = await fs.readFile(path.join(dir, 'sessions', `${sha256Hex(session.token)}.json`), 'utf8');
      assert.equal(raw.includes(session.token), false, 'raw session token must not be stored');
      await deleteSession(store, session.token);
      assert.equal(await getSessionAccount(store, session.token, now + 1000), null);
      // Expired sessions are rejected and cleaned up.
      const expired = await createSession(store, account.id, now);
      assert.equal(await getSessionAccount(store, expired.token, now + 31 * 24 * 60 * 60 * 1000), null);
      assert.equal(await getSessionAccount(store, 'short', now), null);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test('rate limiter counts within a fixed window and resets on the next bucket', async () => {
    const dir = await tempDir();
    try {
      const store = createStore({ KEYSTRA_STORE: 'fs', KEYSTRA_DATA_DIR: dir });
      const now = 1_700_000_000_000;
      for (let i = 0; i < 3; i += 1) {
        const result = await consumeRateLimit({ store, scope: 'unit', identifier: 'id', limit: 3, windowSec: 60, now });
        assert.equal(result.allowed, true);
        assert.equal(result.remaining, 2 - i);
      }
      const blocked = await consumeRateLimit({ store, scope: 'unit', identifier: 'id', limit: 3, windowSec: 60, now: now + 10 });
      assert.equal(blocked.allowed, false);
      assert.ok(blocked.retryAfterSec > 0 && blocked.retryAfterSec <= 60);
      const next = await consumeRateLimit({ store, scope: 'unit', identifier: 'id', limit: 3, windowSec: 60, now: now + 60_000 });
      assert.equal(next.allowed, true);
      const other = await consumeRateLimit({ store, scope: 'unit', identifier: 'other', limit: 3, windowSec: 60, now: now + 10 });
      assert.equal(other.allowed, true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('progress sanitize + merge', () => {
  const NOW = 1_800_000_000_000;

  test('sanitize clamps hostile values and caps collections', () => {
    const sessions = Array.from({ length: 700 }, (_, i) => ({
      id: `s-${i}`,
      kind: 'lesson',
      title: `Lesson ${i}`,
      wpm: 1e9,
      accuracy: -5,
      durationSec: 1e9,
      timestamp: NOW - i,
      xp: 1e9,
      errors: -1,
      totalKeys: 12.7,
      stars: 99,
      problemKeys: Array.from({ length: 30 }, (_, k) => ({ key: `k${k}`, count: 5 })),
    }));
    sessions.push({ id: 'bad id with spaces', kind: 'lesson', title: 'x' });
    sessions.push({ id: 'bad-kind', kind: 'hack', title: 'x' });
    const fields = sanitizeProgressFields({
      xp: 9e99,
      sessions,
      lessons: Object.fromEntries(Array.from({ length: 260 }, (_, i) => [`l${i}`, { stars: 9, bestWpm: 1e9, bestAccuracy: 500, completions: 1.9, lastAt: -1, lastWpm: -3 }])),
      activity: { '2027-01-01': 120, '2027-01-02': -5, 'not-a-date': 20, '2027-01-03': 5 },
      keyErrors: { a: 3, b: 3.6, c: -1, d: 2, '': 4 },
      gameBest: { 'word-rain': { score: 12.4, wpm: 999, accuracy: -2, at: NOW } },
      profile: { name: '  Ava\u0000  ', activeCourse: 'evil', joinedAt: NOW },
      settings: { theme: 'dark' },
      onboarded: true,
    });
    assert.equal(fields.xp, 100_000_000);
    assert.equal(fields.sessions.length, PROGRESS_LIMITS.sessions);
    assert.equal(fields.sessions.find((s) => s.id === 's-0').wpm, 400);
    assert.equal(fields.sessions.find((s) => s.id === 's-0').accuracy, 0);
    assert.equal(fields.sessions.find((s) => s.id === 's-0').xp, 100_000);
    assert.equal(fields.sessions.find((s) => s.id === 's-0').totalKeys, 13);
    assert.equal(fields.sessions.find((s) => s.id === 's-0').problemKeys.length, PROGRESS_LIMITS.problemKeysPerSession);
    assert.equal(fields.sessions.some((s) => s.id === 'bad id with spaces' || s.id === 'bad-kind'), false);
    assert.equal(Object.keys(fields.lessons).length, PROGRESS_LIMITS.lessons);
    assert.deepEqual(fields.lessons.l0, { stars: 3, bestWpm: 400, bestAccuracy: 100, completions: 2, lastAt: 0, lastWpm: 0 });
    assert.deepEqual(fields.activity, { '2027-01-01': 120, '2027-01-03': 5 });
    assert.equal(fields.keyErrors.b, 4);
    assert.equal(fields.keyErrors.d, 2);
    assert.equal('c' in fields.keyErrors, false);
    assert.deepEqual(fields.gameBest['word-rain'], { score: 12, wpm: 400, accuracy: 0, at: NOW });
    assert.deepEqual(fields.profile, { name: 'Ava', activeCourse: 'touch', joinedAt: NOW });
    assert.equal('settings' in fields, false);
    assert.equal('onboarded' in fields, false);
  });

  test('empty progress has the full document shape', () => {
    const doc = emptyProgress('u1', 123, 'Ava');
    assert.equal(doc.userId, 'u1');
    assert.equal(doc.createdAt, 123);
    assert.deepEqual(doc.profile, { name: 'Ava', activeCourse: 'touch', joinedAt: 123 });
    assert.deepEqual(doc.sessions, []);
    assert.deepEqual(summarizeProgress(doc), {
      xp: 0,
      lessonsCompleted: 0,
      totalStars: 0,
      sessions: 0,
      bestWpm: 0,
      practiceSeconds: 0,
    });
  });

  test('merge is idempotent and never loses stored data', () => {
    const stored = mergeProgress({
      stored: null,
      incoming: {
        xp: 80,
        sessions: [
          { id: 'a', kind: 'lesson', title: 'A', wpm: 30, accuracy: 95, durationSec: 60, timestamp: 1000, xp: 80, errors: 2, totalKeys: 50 },
        ],
        lessons: { 'tt-1': { stars: 2, bestWpm: 30, bestAccuracy: 95, completions: 1, lastAt: 1000, lastWpm: 30 } },
        activity: { '2027-01-01': 60 },
        keyErrors: { j: 2 },
        profile: { name: 'Ava', activeCourse: 'flow', joinedAt: 900 },
      },
      userId: 'u1',
      now: NOW,
      fallbackName: 'Account',
    });
    assert.equal(stored.xp, 80);
    assert.equal(stored.profile.activeCourse, 'flow');
    assert.equal(stored.profile.joinedAt, 900);
    assert.equal(stored.createdAt, NOW);

    const again = mergeProgress({
      stored,
      incoming: {
        xp: 80,
        sessions: stored.sessions,
        lessons: stored.lessons,
        activity: stored.activity,
        keyErrors: stored.keyErrors,
        profile: stored.profile,
      },
      userId: 'u1',
      now: NOW + 1000,
      fallbackName: 'Account',
    });
    assert.equal(again.xp, 80);
    assert.equal(again.sessions.length, 1);
    assert.deepEqual(again.lessons, stored.lessons);
    assert.deepEqual(again.activity, stored.activity);
    assert.deepEqual(again.keyErrors, stored.keyErrors);
    assert.equal(again.profile.joinedAt, 900);
  });

  test('merge credits new session XP once, merges lessons by max, and lets a second device add history', () => {
    const base = mergeProgress({
      stored: null,
      incoming: {
        xp: 100,
        sessions: [
          { id: 's1', kind: 'lesson', title: 'One', wpm: 20, accuracy: 90, durationSec: 60, timestamp: 1000, xp: 100, errors: 5, totalKeys: 100 },
        ],
        lessons: { 'tt-1': { stars: 2, bestWpm: 20, bestAccuracy: 90, completions: 1, lastAt: 1000, lastWpm: 20 } },
        profile: { name: 'Ava', activeCourse: 'touch', joinedAt: 1000 },
      },
      userId: 'u1',
      now: NOW,
    });

    // Device B has local history s1 (same id) and new s2.
    const merged = mergeProgress({
      stored: base,
      incoming: {
        xp: 160,
        sessions: [
          { id: 's1', kind: 'lesson', title: 'One', wpm: 20, accuracy: 90, durationSec: 60, timestamp: 1000, xp: 100, errors: 5, totalKeys: 100 },
          { id: 's2', kind: 'test', title: 'Timed test', wpm: 45, accuracy: 97, durationSec: 60, timestamp: 2000, xp: 60, errors: 3, totalKeys: 200 },
        ],
        lessons: { 'tt-1': { stars: 3, bestWpm: 44, bestAccuracy: 97, completions: 2, lastAt: 2000, lastWpm: 44 } },
        activity: { '2027-01-01': 120 },
        keyErrors: { j: 7, k: 1 },
        profile: { name: 'Ava B', activeCourse: 'flow', joinedAt: 1500 },
      },
      userId: 'u1',
      now: NOW + 1,
      fallbackName: 'Account',
    });
    assert.equal(merged.xp, 160, 'only the new session XP is added on top of stored XP');
    assert.deepEqual(merged.sessions.map((s) => s.id), ['s2', 's1']);
    assert.deepEqual(merged.lessons['tt-1'], { stars: 3, bestWpm: 44, bestAccuracy: 97, completions: 2, lastAt: 2000, lastWpm: 44 });
    assert.equal(merged.profile.name, 'Ava B');
    assert.equal(merged.profile.joinedAt, 1000);
    assert.equal(merged.profile.activeCourse, 'flow');

    // A device with a lower xp snapshot cannot decrease stored XP or overwrite profile name with empty.
    const older = mergeProgress({
      stored: merged,
      incoming: {
        xp: 10,
        sessions: [],
        lessons: {},
        profile: { name: '', activeCourse: 'code', joinedAt: 0 },
      },
      userId: 'u1',
      now: NOW + 2,
      fallbackName: 'Account',
    });
    assert.equal(older.xp, 160);
    assert.equal(older.profile.name, 'Ava B');
    assert.equal(older.profile.activeCourse, 'flow', 'activeCourse from an empty incoming snapshot is ignored');
    assert.equal(older.profile.joinedAt, 1000);
    assert.deepEqual(older.keyErrors, { j: 7, k: 1 });
    assert.equal(older.activity['2027-01-01'], 120);
  });

  test('merge clamps inflated incoming XP to stored + genuinely new session XP', () => {
    const stored = emptyProgress('u1', NOW);
    const merged = mergeProgress({
      stored,
      incoming: {
        xp: 5_000_000,
        sessions: [
          { id: 'x1', kind: 'lesson', title: 'X', wpm: 10, accuracy: 80, durationSec: 10, timestamp: NOW, xp: 25, errors: 0, totalKeys: 10 },
        ],
      },
      userId: 'u1',
      now: NOW,
    });
    assert.equal(merged.xp, 25);
  });

  test('summarize aggregates lessons, sessions and activity', () => {
    const summary = summarizeProgress({
      xp: 500,
      lessons: {
        'tt-1': { stars: 3, bestWpm: 35, bestAccuracy: 98, completions: 2, lastAt: 1, lastWpm: 35 },
        'tt-2': { stars: 2, bestWpm: 42, bestAccuracy: 96, completions: 0, lastAt: 1, lastWpm: 42 },
      },
      sessions: [
        { wpm: 30, durationSec: 60 },
        { wpm: 50, durationSec: 90 },
      ],
      activity: { '2027-01-01': 100, '2027-01-02': 120 },
    });
    assert.deepEqual(summary, {
      xp: 500,
      lessonsCompleted: 1,
      totalStars: 5,
      sessions: 2,
      bestWpm: 50,
      practiceSeconds: 220,
    });
  });
});

describe('http helpers', () => {
  function fakeReq(overrides = {}) {
    return { headers: {}, socket: {}, method: 'POST', url: '/api/x', ...overrides };
  }

  test('readJsonBody accepts pre-parsed, string, Buffer and stream bodies', async () => {
    assert.deepEqual(await readJsonBody(fakeReq({ body: { a: 1 } }), 1024), { a: 1 });
    assert.deepEqual(await readJsonBody(fakeReq({ body: '{"b":2}' }), 1024), { b: 2 });
    assert.deepEqual(await readJsonBody(fakeReq({ body: Buffer.from('{"c":3}') }), 1024), { c: 3 });
    assert.deepEqual(await readJsonBody(fakeReq({ body: new Uint8Array(Buffer.from('{"d":4}')) }), 1024), { d: 4 });
    const stream = Readable.from([Buffer.from('{"e":'), Buffer.from('5}')]);
    stream.headers = {};
    assert.deepEqual(await readJsonBody(stream, 1024), { e: 5 });
  });

  test('readJsonBody rejects malformed, array, empty and oversized bodies', async () => {
    const expectHttp = (promise, status) =>
      assert.rejects(promise, (error) => error instanceof HttpError && error.status === status);
    await expectHttp(readJsonBody(fakeReq({ body: '[1,2]' }), 1024), 400);
    await expectHttp(readJsonBody(fakeReq({ body: 'null' }), 1024), 400);
    await expectHttp(readJsonBody(fakeReq({ body: '42' }), 1024), 400);
    await expectHttp(readJsonBody(fakeReq({ body: '{bad' }), 1024), 400);
    await expectHttp(readJsonBody(fakeReq({ body: '' }), 1024), 400);
    await expectHttp(readJsonBody(fakeReq({ body: '{"a":"' + 'x'.repeat(200) + '"}' }), 64), 413);
    await expectHttp(readJsonBody(fakeReq({ headers: { 'content-length': '9999' }, body: '{}' }), 64), 413);
  });

  test('requireJsonContentType enforces application/json', () => {
    assert.doesNotThrow(() => requireJsonContentType(fakeReq({ headers: { 'content-type': 'application/json; charset=utf-8' } })));
    assert.throws(() => requireJsonContentType(fakeReq({ headers: { 'content-type': 'text/plain' } })), (e) => e.status === 415);
    assert.throws(() => requireJsonContentType(fakeReq({ headers: {} })), (e) => e.status === 415);
  });

  test('assertSameOrigin blocks cross-site origins and allows same-origin/none', () => {
    const base = { headers: { host: 'keystra.test' }, socket: {} };
    assert.doesNotThrow(() => assertSameOrigin({ ...base, headers: { ...base.headers, origin: 'http://keystra.test', 'sec-fetch-site': 'same-origin' } }));
    assert.doesNotThrow(() => assertSameOrigin({ ...base, headers: { ...base.headers, origin: 'http://keystra.test', 'sec-fetch-site': 'none' } }));
    assert.doesNotThrow(() => assertSameOrigin({ ...base, headers: { ...base.headers, referer: 'http://keystra.test/setup' } }));
    assert.doesNotThrow(() => assertSameOrigin({ ...base, headers: {} }));
    assert.throws(() => assertSameOrigin({ ...base, headers: { ...base.headers, origin: 'https://evil.test' } }), (e) => e.status === 403);
    assert.throws(() => assertSameOrigin({ ...base, headers: { ...base.headers, 'sec-fetch-site': 'cross-site' } }), (e) => e.status === 403);
    assert.throws(() => assertSameOrigin({ ...base, headers: { ...base.headers, referer: 'https://evil.test/x' } }), (e) => e.status === 403);
    assert.doesNotThrow(() => assertSameOrigin({ headers: { host: 'keystra.test', 'x-forwarded-proto': 'https', origin: 'https://keystra.test' }, socket: {} }));
  });

  test('methodNotAllowed produces 405 with Allow header', () => {
    const error = methodNotAllowed(['GET', 'HEAD']);
    assert.equal(error.status, 405);
    assert.equal(error.headers.Allow, 'GET, HEAD');
  });
});
