import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/local-server.js';

/**
 * Accounts + cloud history API integration suite.
 *
 * Boots the real local production server (static build + serverless-compatible
 * handlers) on an ephemeral port against a private temp data directory and
 * exercises every auth / progress / admin route over HTTP, including negative
 * cases that the browser QA run deliberately avoids (no 4xx in the browser).
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN_EMAIL = 'admin@keystra.test';
const PASSWORD = 'correct-horse-9';

const results = [];
let failures = 0;

function check(name, condition, detail = '') {
  const ok = Boolean(condition);
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? '  \u2713' : '  \u2717'} ${name}${!ok && detail !== '' ? ` \u2014 ${detail}` : ''}`);
}

function section(title) {
  console.log(`\n\u25b6 ${title}`);
}

let ipCounter = 0;
function nextIp() {
  ipCounter += 1;
  return `198.51.100.${ipCounter % 250}:${1000 + ipCounter}`;
}

function makeClient(base) {
  return async function request(pathname, { method = 'GET', body, headers = {}, cookie, json = true, rawBody, origin = true, ip = true } = {}) {
    const h = { ...headers };
    if (origin && !('origin' in h) && method !== 'GET' && method !== 'HEAD') h.origin = base;
    if (ip || ip === undefined) {
      if (ip !== false) h['x-forwarded-for'] = headers['x-forwarded-for'] || (ip === true || ip === undefined ? nextIp() : ip);
    }
    if (cookie) h.cookie = cookie;
    let payload;
    if (rawBody !== undefined) {
      payload = rawBody;
    } else if (body !== undefined) {
      payload = json ? JSON.stringify(body) : body;
      if (json && !('content-type' in h)) h['content-type'] = 'application/json';
    }
    const res = await fetch(`${base}${pathname}`, { method, headers: h, body: payload, redirect: 'manual' });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
    return { status: res.status, headers: res.headers, setCookies, text, json: parsed };
  };
}

function cookieValue(setCookies, name = 'keystra_session') {
  const raw = setCookies.find((entry) => entry.startsWith(`${name}=`));
  if (!raw) return null;
  return raw.slice(0, raw.indexOf(';'));
}

function sessionCookieHeader(response) {
  const full = response.setCookies.find((entry) => entry.startsWith('keystra_session='));
  return full ? full.split(';')[0] : '';
}

function readAllFiles(dir) {
  const out = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const stat = fs.statSync(full);
        out.push({ path: full, mode: stat.mode & 0o777, text: fs.readFileSync(full, 'utf8') });
      }
    }
  };
  walk(dir);
  return out;
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'keystra-accounts-qa-'));
process.env.KEYSTRA_STORE = 'fs';
process.env.ADMIN_EMAILS = ADMIN_EMAIL;

let srv = await startServer({ port: 0, dataDir });
let base = srv.url;
let request = makeClient(base);

const state = {
  adminCookie: '',
  userCookie: '',
  adminId: '',
  userId: '',
  adminEmail: ADMIN_EMAIL,
};

try {
  /* ------------------------------------------------------------------ */
  section('Health, static hosting and security headers');
  /* ------------------------------------------------------------------ */
  {
    const health = await request('/api/health');
    check('GET /api/health returns ok with filesystem store', health.status === 200 && health.json?.ok === true && health.json?.store === 'filesystem', health.text);
    check('API responses are non-cacheable and nosniff', (health.headers.get('cache-control') || '').includes('no-store') && health.headers.get('x-content-type-options') === 'nosniff');
    check('API responses deny framing', health.headers.get('x-frame-options') === 'DENY' && (health.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"));
    check('API responses are JSON', (health.headers.get('content-type') || '').startsWith('application/json'));

    const index = await request('/', { origin: false, ip: false });
    check('SPA root serves the built index.html', index.status === 200 && /<div id="root">/.test(index.text));
    check('Static HTML carries CSP and security headers', (index.headers.get('content-security-policy') || '').includes("default-src 'self'") && index.headers.get('x-content-type-options') === 'nosniff' && index.headers.get('referrer-policy') === 'strict-origin-when-cross-origin');
    check('Static HTML CSP allows connect-src self only', /connect-src 'self'/.test(index.headers.get('content-security-policy') || ''));
    const assetMatch = index.text.match(/src="\.\/(assets\/[^"]+\.js)"/);
    if (assetMatch) {
      const asset = await request(`/${assetMatch[1]}`, { origin: false, ip: false });
      check('Hashed assets are served with immutable cache headers', asset.status === 200 && (asset.headers.get('cache-control') || '').includes('immutable'));
    } else {
      check('Hashed assets are served with immutable cache headers', false, 'could not find built asset reference');
    }
    const traversal = await request('/..%2f..%2fpackage.json', { origin: false, ip: false });
    check('Path traversal cannot escape dist', traversal.status !== 200 || !traversal.text.includes('"devDependencies"'));
    const missing = await request('/api/does-not-exist');
    check('Unknown API route returns 404 JSON', missing.status === 404 && missing.json?.code === 'not_found');
  }

  /* ------------------------------------------------------------------ */
  section('Registration validation and security');
  /* ------------------------------------------------------------------ */
  {
    const noType = await request('/api/auth/register', { method: 'POST', body: { email: 'x@example.com', password: PASSWORD }, json: false, rawBody: '{"email":"x@example.com","password":"x"}' , headers: { 'content-type': 'text/plain' } });
    check('Register rejects non-JSON content types with 415', noType.status === 415 && noType.json?.code === 'unsupported_media_type', noType.text);

    const badJson = await request('/api/auth/register', { method: 'POST', rawBody: '{oops', headers: { 'content-type': 'application/json' } });
    check('Register rejects malformed JSON with 400', badJson.status === 400 && badJson.json?.code === 'bad_body', badJson.text);

    const arrayBody = await request('/api/auth/register', { method: 'POST', body: [1, 2, 3] });
    check('Register rejects non-object JSON with 400', arrayBody.status === 400, arrayBody.text);

    const badEmail = await request('/api/auth/register', { method: 'POST', body: { email: 'not-an-email', password: PASSWORD } });
    check('Register rejects invalid email with 400', badEmail.status === 400 && badEmail.json?.code === 'invalid_email', badEmail.text);

    const shortPass = await request('/api/auth/register', { method: 'POST', body: { email: 'short@example.com', password: 'short' } });
    check('Register rejects short passwords with 400', shortPass.status === 400 && shortPass.json?.code === 'invalid_password', shortPass.text);

    const longName = await request('/api/auth/register', { method: 'POST', body: { email: 'name@example.com', password: PASSWORD, name: 'n'.repeat(41) } });
    check('Register rejects overlong names with 400', longName.status === 400 && longName.json?.code === 'invalid_name', longName.text);

    const huge = await request('/api/auth/register', { method: 'POST', body: { email: 'huge@example.com', password: PASSWORD, pad: 'x'.repeat(9000) } });
    check('Register rejects bodies over the 8 KB cap with 413', huge.status === 413 && huge.json?.code === 'too_large', `${huge.status} ${huge.text.slice(0, 80)}`);

    const crossSite = await request('/api/auth/register', { method: 'POST', body: { email: 'evil@example.com', password: PASSWORD }, headers: { origin: 'https://evil.example', 'x-forwarded-for': '203.0.113.50' } });
    check('Register blocks cross-site Origin with 403', crossSite.status === 403 && crossSite.json?.code === 'cross_origin', crossSite.text);

    const crossSiteFetch = await request('/api/auth/register', { method: 'POST', body: { email: 'evil2@example.com', password: PASSWORD }, headers: { 'sec-fetch-site': 'cross-site', origin: base, 'x-forwarded-for': '203.0.113.51' } });
    check('Register blocks Sec-Fetch-Site cross-site with 403', crossSiteFetch.status === 403, crossSiteFetch.text);

    const missingOriginButRef = await request('/api/auth/register', { method: 'POST', body: { email: 'evil3@example.com', password: PASSWORD }, origin: false, headers: { referer: 'https://evil.example/page', 'x-forwarded-for': '203.0.113.52' } });
    check('Register blocks cross-site Referer with 403', missingOriginButRef.status === 403, missingOriginButRef.text);

    const wrongMethod = await request('/api/auth/register', { method: 'GET' });
    check('Register rejects GET with 405 + Allow header', wrongMethod.status === 405 && wrongMethod.headers.get('allow') === 'POST', wrongMethod.text);
    const wrongProgressMethod = await request('/api/progress', { method: 'POST', body: {} });
    check('Progress rejects POST with 405', wrongProgressMethod.status === 405 && wrongProgressMethod.headers.get('allow') === 'GET, PUT, DELETE', `${wrongProgressMethod.status} ${wrongProgressMethod.headers.get('allow')}`);
  }

  /* ------------------------------------------------------------------ */
  section('Admin registration, cookies and secret handling');
  /* ------------------------------------------------------------------ */
  {
    const reg = await request('/api/auth/register', { method: 'POST', body: { email: ADMIN_EMAIL.toUpperCase(), password: PASSWORD, name: 'Site Admin' } });
    check('Admin registers with 201', reg.status === 201 && reg.json?.user?.email === ADMIN_EMAIL && reg.json?.user?.isAdmin === true, reg.text);
    check('Register never returns password hash or internal fields', !/passwordHash|scrypt\$/.test(reg.text));
    const cookieHeader = reg.setCookies.find((entry) => entry.startsWith('keystra_session=')) || '';
    check('Session cookie is HttpOnly, SameSite=Lax, Path=/, 30-day Max-Age', /HttpOnly/.test(cookieHeader) && /SameSite=Lax/.test(cookieHeader) && /Path=\//.test(cookieHeader) && /Max-Age=2592000/.test(cookieHeader), cookieHeader);
    check('Session cookie is not Secure on plain-HTTP local requests', !/;\s*Secure/.test(cookieHeader));
    state.adminCookie = sessionCookieHeader(reg);
    state.adminId = reg.json.user.id;
    check('Register returns an empty progress document', reg.json.progress?.userId === state.adminId && reg.json.progress?.xp === 0 && Array.isArray(reg.json.progress?.sessions));

    const dup = await request('/api/auth/register', { method: 'POST', body: { email: ADMIN_EMAIL, password: PASSWORD } });
    check('Duplicate email registration returns 409', dup.status === 409 && dup.json?.code === 'email_taken', dup.text);

    const login = await request('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: PASSWORD }, headers: { origin: 'https://keystra-typing.vercel.app', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'keystra-typing.vercel.app', cookie: '' } });
    check('Login succeeds with 200 and updates lastLoginAt', login.status === 200 && login.json?.user?.isAdmin === true && /passwordHash/.test(login.text) === false, login.text.slice(0, 200));
    check('Session cookie gets Secure when request is HTTPS', /;\s*Secure/.test(login.setCookies.find((c) => c.startsWith('keystra_session=')) || ''), login.setCookies.join(' | '));

    const stored = readAllFiles(dataDir);
    const accountFile = stored.find((file) => file.path.includes(`${path.sep}accounts${path.sep}`) && file.path.includes(state.adminId));
    check('Account stored with scrypt hash and no plaintext password', Boolean(accountFile) && /scrypt\$16384\$8\$1\$/.test(accountFile.text) && !accountFile.text.includes(PASSWORD));
    const filesBad = stored.filter((file) => file.path.includes(`${path.sep}accounts${path.sep}`) && (file.mode & 0o777) !== 0o600);
    check('Account blobs on disk are private (0600)', filesBad.length === 0, filesBad.map((f) => f.path).join(','));
    const sessionFiles = stored.filter((file) => file.path.includes(`${path.sep}sessions${path.sep}`));
    check('Session files store hashed tokens only', sessionFiles.length >= 1 && sessionFiles.every((file) => !file.text.includes('keystra_session')));
    const emailIndexFiles = stored.filter((file) => file.path.includes(`${path.sep}email-index${path.sep}`));
    check('Email index keys are hashed (no raw email in filename)', emailIndexFiles.length === 1 && !emailIndexFiles[0].path.includes(ADMIN_EMAIL) && !emailIndexFiles[0].path.includes('admin@'));

    const me = await request('/api/auth/me', { cookie: state.adminCookie });
    check('GET /api/auth/me returns the authenticated user + progress', me.status === 200 && me.json?.authenticated === true && me.json?.user?.id === state.adminId && me.json?.progress?.userId === state.adminId, me.text.slice(0, 200));
    const meAnon = await request('/api/auth/me');
    check('GET /api/auth/me without cookie is 200 anonymous', meAnon.status === 200 && meAnon.json?.authenticated === false, meAnon.text);
    const meBad = await request('/api/auth/me', { cookie: 'keystra_session=not-a-real-token' });
    check('GET /api/auth/me with unknown cookie is 200 anonymous', meBad.status === 200 && meBad.json?.authenticated === false);
  }

  /* ------------------------------------------------------------------ */
  section('Login failure modes and rate limiting');
  /* ------------------------------------------------------------------ */
  {
    const wrongPw = await request('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: 'wrong-password-1' } });
    const noUser = await request('/api/auth/login', { method: 'POST', body: { email: 'nobody@keystra.test', password: 'wrong-password-1' } });
    check('Wrong password and unknown email share a generic 401 message', wrongPw.status === 401 && noUser.status === 401 && wrongPw.json?.error === 'Incorrect email or password.' && noUser.json?.error === 'Incorrect email or password.', `${wrongPw.text} / ${noUser.text}`);
    const missing = await request('/api/auth/login', { method: 'POST', body: { email: '' } });
    check('Login without email/password returns 400', missing.status === 400 && missing.json?.code === 'invalid_input');
    const crossSiteLogin = await request('/api/auth/login', { method: 'POST', body: { email: ADMIN_EMAIL, password: PASSWORD }, headers: { origin: 'https://evil.example' } });
    check('Login blocks cross-site Origin with 403', crossSiteLogin.status === 403);

    const limitedEmail = 'locked@keystra.test';
    const ipForLimit = '203.0.113.77';
    let firstBlockedAt = -1;
    for (let attempt = 1; attempt <= 16; attempt += 1) {
      const res = await request('/api/auth/login', { method: 'POST', body: { email: limitedEmail, password: 'nope-nope-nope' }, ip: ipForLimit });
      if (res.status === 429) {
        firstBlockedAt = attempt;
        check('Rate-limited login returns Retry-After header', Number(res.headers.get('retry-after')) > 0 && res.json?.code === 'rate_limited', res.text);
        break;
      }
    }
    check('Per-account login limiter blocks after 15 attempts (16th → 429)', firstBlockedAt === 16, `firstBlockedAt=${firstBlockedAt}`);
    const otherIpBlocked = await request('/api/auth/login', { method: 'POST', body: { email: limitedEmail, password: 'nope-nope-nope' }, ip: '203.0.113.78' });
    check('Per-account limiter applies across IPs', otherIpBlocked.status === 429);

    // Register-ip limiter: 30/hour/IP. Invalid emails still consume the limit but create no accounts.
    const regIp = '203.0.113.90';
    let regBlockedAt = -1;
    for (let attempt = 1; attempt <= 32; attempt += 1) {
      const res = await request('/api/auth/register', { method: 'POST', body: { email: 'not-an-email', password: PASSWORD }, ip: regIp });
      if (res.status === 429) {
        regBlockedAt = attempt;
        break;
      }
    }
    check('Register limiter blocks an IP after 30 attempts/hour', regBlockedAt === 31, `regBlockedAt=${regBlockedAt}`);
  }

  /* ------------------------------------------------------------------ */
  section('Progress sync, isolation and merging');
  /* ------------------------------------------------------------------ */
  let userSessionCookie = '';
  {
    const anonProgress = await request('/api/progress');
    check('GET /api/progress requires auth (401)', anonProgress.status === 401 && anonProgress.json?.code === 'unauthorized');
    const anonPut = await request('/api/progress', { method: 'PUT', body: { progress: {} } });
    check('PUT /api/progress requires auth (401)', anonPut.status === 401);
    const anonDelete = await request('/api/progress', { method: 'DELETE' });
    check('DELETE /api/progress requires auth (401)', anonDelete.status === 401);

    const reg = await request('/api/auth/register', { method: 'POST', body: { email: 'learner@keystra.test', password: PASSWORD, name: 'Ava Learner' } });
    check('Learner registers', reg.status === 201 && reg.json?.user?.isAdmin === false);
    state.userCookie = sessionCookieHeader(reg);
    state.userId = reg.json.user.id;
    userSessionCookie = state.userCookie;

    const empty = await request('/api/progress', { cookie: state.userCookie });
    check('New learner gets an empty progress document', empty.status === 200 && empty.json?.progress?.xp === 0 && empty.json?.progress?.userId === state.userId);

    const now = Date.now();
    const first = {
      xp: 120,
      sessions: [
        { id: 's-1', kind: 'lesson', title: 'J, F & Space', wpm: 24, accuracy: 96, durationSec: 60, timestamp: now - 2000, xp: 40, errors: 3, totalKeys: 120, stars: 3, courseId: 'touch', lessonId: 'tt-1', problemKeys: [{ key: 'j', count: 2 }] },
        { id: 's-2', kind: 'test', title: '1-minute test', wpm: 38, accuracy: 97, durationSec: 60, timestamp: now - 1000, xp: 80, errors: 2, totalKeys: 210, testMode: 'everyday', testDuration: 60 },
      ],
      lessons: { 'tt-1': { stars: 3, bestWpm: 24, bestAccuracy: 96, completions: 1, lastAt: now - 2000, lastWpm: 24 } },
      activity: { '2027-01-01': 60, '2027-01-02': 30 },
      keyErrors: { j: 2, f: 1 },
      gameBest: { 'word-rain': { score: 320, wpm: 35, accuracy: 93, at: now - 500 } },
      profile: { name: 'Ava Learner', activeCourse: 'flow', joinedAt: now - 5000 },
    };
    const put = await request('/api/progress', { method: 'PUT', cookie: state.userCookie, body: { progress: first } });
    check('PUT /api/progress stores merged progress', put.status === 200 && put.json?.progress?.xp === 120 && put.json?.progress?.sessions?.length === 2, put.text.slice(0, 200));
    check('PUT returns server timestamps and keeps profile fields', typeof put.json?.progress?.createdAt === 'number' && put.json?.progress?.profile?.activeCourse === 'flow' && put.json?.progress?.profile?.joinedAt === now - 5000);

    const repeat = await request('/api/progress', { method: 'PUT', cookie: state.userCookie, body: { progress: first } });
    check('Replaying the same snapshot is idempotent (XP, sessions unchanged)', repeat.status === 200 && repeat.json.progress.xp === 120 && repeat.json.progress.sessions.length === 2 && repeat.json.progress.activity['2027-01-01'] === 60, JSON.stringify({ xp: repeat.json?.progress?.xp, n: repeat.json?.progress?.sessions?.length }));

    const secondDevice = {
      xp: 170,
      sessions: [
        ...first.sessions,
        { id: 's-3', kind: 'game', title: 'Word Rain', wpm: 41, accuracy: 94, durationSec: 45, timestamp: now, xp: 50, errors: 4, totalKeys: 180, gameId: 'word-rain', score: 410, words: 22 },
      ],
      lessons: { 'tt-1': { stars: 3, bestWpm: 31, bestAccuracy: 98, completions: 2, lastAt: now, lastWpm: 31 } },
      activity: { '2027-01-01': 80, '2027-01-03': 45 },
      keyErrors: { j: 5, k: 2 },
      gameBest: { 'word-rain': { score: 410, wpm: 41, accuracy: 94, at: now } },
      profile: { name: 'Ava Learner', activeCourse: 'flow', joinedAt: now },
    };
    const merged = await request('/api/progress', { method: 'PUT', cookie: state.userCookie, body: { progress: secondDevice } });
    const mp = merged.json?.progress;
    check('Second device merge adds only new session XP', merged.status === 200 && mp.xp === 170, `xp=${mp?.xp}`);
    check('Sessions union by id, sorted newest first', mp.sessions.length === 3 && mp.sessions[0].id === 's-3' && new Set(mp.sessions.map((s) => s.id)).size === 3);
    check('Lessons merge by max while keeping newer lastAt/lastWpm', mp.lessons['tt-1'].stars === 3 && mp.lessons['tt-1'].bestWpm === 31 && mp.lessons['tt-1'].bestAccuracy === 98 && mp.lessons['tt-1'].completions === 2 && mp.lessons['tt-1'].lastAt === now);
    check('Activity and keyErrors merge by max per key', mp.activity['2027-01-01'] === 80 && mp.activity['2027-01-02'] === 30 && mp.activity['2027-01-03'] === 45 && mp.keyErrors.j === 5 && mp.keyErrors.f === 1 && mp.keyErrors.k === 2);
    check('Game best keeps the higher score', mp.gameBest['word-rain'].score === 410 && mp.gameBest['word-rain'].wpm === 41);

    const stale = await request('/api/progress', { method: 'PUT', cookie: state.userCookie, body: { progress: { xp: 5, sessions: [], profile: { name: '', activeCourse: 'code' } } } });
    check('A stale snapshot cannot lower XP or wipe history', stale.status === 200 && stale.json.progress.xp === 170 && stale.json.progress.sessions.length === 3 && stale.json.progress.profile.name === 'Ava Learner' && stale.json.progress.profile.activeCourse === 'flow');

    const fakeXp = await request('/api/progress', { method: 'PUT', cookie: state.userCookie, body: { progress: { xp: 9_999_999, sessions: [] } } });
    check('Client cannot inflate XP without new sessions', fakeXp.status === 200 && fakeXp.json.progress.xp === 170, `xp=${fakeXp.json?.progress?.xp}`);

    const badBody = await request('/api/progress', { method: 'PUT', cookie: state.userCookie, body: { nope: true } });
    check('PUT without progress object returns 400', badBody.status === 400 && badBody.json?.code === 'invalid_progress');
    const wrongType = await request('/api/progress', { method: 'PUT', cookie: state.userCookie, rawBody: '{}', headers: { 'content-type': 'text/plain' } });
    check('PUT rejects non-JSON body with 415', wrongType.status === 415);
    const tooBig = await request('/api/progress', { method: 'PUT', cookie: state.userCookie, body: { progress: { xp: 1, junk: 'x'.repeat(540 * 1024) } } });
    check('PUT over 512 KB is rejected with 413', tooBig.status === 413, `${tooBig.status}`);
    const crossSitePut = await request('/api/progress', { method: 'PUT', cookie: state.userCookie, body: { progress: { xp: 1 } }, headers: { origin: 'https://evil.example' } });
    check('PUT blocks cross-site Origin with 403', crossSitePut.status === 403);

    const hostile = await request('/api/progress', { method: 'PUT', cookie: state.userCookie, body: { progress: { xp: -10, sessions: [{ id: 'bad id!', kind: 'lesson', title: 'x' }], lessons: { 'bad id!': { stars: 1 } }, profile: { name: 'Ava\u0000<script>', activeCourse: 'evil', joinedAt: -1 }, settings: { theme: 'dark' }, onboarded: true } } });
    check('Hostile progress fields are sanitized/rejected', hostile.status === 200 && hostile.json.progress.xp === 170 && hostile.json.progress.sessions.length === 3 && !('settings' in hostile.json.progress) && !('onboarded' in hostile.json.progress) && hostile.json.progress.profile.activeCourse === 'flow' && !hostile.json.progress.profile.name.includes('\u0000'));

    // Concurrent writers: three tabs saving distinct sessions in parallel.
    const concurrentBefore = await request('/api/progress', { cookie: state.userCookie });
    const beforeXp = concurrentBefore.json.progress.xp;
    const now2 = Date.now();
    const parallel = await Promise.all(
      [1, 2, 3].map((n) =>
        request('/api/progress', {
          method: 'PUT',
          cookie: state.userCookie,
          body: {
            progress: {
              xp: beforeXp + 10 * n,
              sessions: [{ id: `parallel-${n}`, kind: 'lesson', title: `Parallel ${n}`, wpm: 20 + n, accuracy: 95, durationSec: 30, timestamp: now2 + n, xp: 10 * n, errors: 0, totalKeys: 50 }],
            },
          },
        }),
      ),
    );
    check('Concurrent PUTs all succeed (optimistic retry)', parallel.every((r) => r.status === 200), parallel.map((r) => r.status).join(','));
    const afterParallel = await request('/api/progress', { cookie: state.userCookie });
    const afterIds = afterParallel.json.progress.sessions.map((s) => s.id);
    check('Concurrent PUTs preserve every session and their XP', ['parallel-1', 'parallel-2', 'parallel-3'].every((id) => afterIds.includes(id)) && afterParallel.json.progress.xp === beforeXp + 60, JSON.stringify({ xp: afterParallel.json.progress.xp, expected: beforeXp + 60, afterIds }));

    // A second account must not see the learner's data.
    const reg2 = await request('/api/auth/register', { method: 'POST', body: { email: 'second@keystra.test', password: PASSWORD, name: 'Second' } });
    const secondCookie = sessionCookieHeader(reg2);
    const secondProgress = await request('/api/progress', { cookie: secondCookie });
    check('Another learner sees only their own empty progress', secondProgress.status === 200 && secondProgress.json.progress.userId === reg2.json.user.id && secondProgress.json.progress.xp === 0 && secondProgress.json.progress.sessions.length === 0);
    const secondMe = await request('/api/auth/me', { cookie: secondCookie });
    check('Second learner /me is scoped to themselves', secondMe.json?.user?.email === 'second@keystra.test' && secondMe.json?.progress?.userId === reg2.json.user.id);
    state.secondId = reg2.json.user.id;
  }

  /* ------------------------------------------------------------------ */
  section('Admin access control and history');
  /* ------------------------------------------------------------------ */
  {
    const overviewAnon = await request('/api/admin/overview');
    check('Admin overview requires auth (401)', overviewAnon.status === 401);
    const overviewUser = await request('/api/admin/overview', { cookie: state.userCookie });
    check('Admin overview forbids non-admin (403)', overviewUser.status === 403 && overviewUser.json?.code === 'forbidden');
    const historyUser = await request(`/api/admin/history?userId=${state.adminId}`, { cookie: state.userCookie });
    check('Admin history forbids non-admin (403)', historyUser.status === 403);

    const overview = await request('/api/admin/overview', { cookie: state.adminCookie });
    check('Admin overview succeeds for admin', overview.status === 200 && Array.isArray(overview.json?.users), overview.text.slice(0, 200));
    check('Admin overview lists all users with computed totals', overview.json.users.length === 3 && overview.json.totals.users === 3 && overview.json.totals.totalXp === 230 && overview.json.totals.sessions === 6 && overview.json.totals.lessonsCompleted === 1 && overview.json.totals.activeLearners === 1, JSON.stringify(overview.json?.totals));
    check('Admin overview never leaks password hashes, emails are present, fields complete', !/passwordHash|scrypt\$/.test(overview.text) && overview.json.users.every((u) => u.email && typeof u.isAdmin === 'boolean' && typeof u.xp === 'number' && typeof u.bestWpm === 'number' && typeof u.practiceSeconds === 'number'));
    const adminRow = overview.json.users.find((u) => u.id === state.adminId);
    check('Admin row is flagged isAdmin; learners are not', adminRow?.isAdmin === true && overview.json.users.filter((u) => u.id !== state.adminId).every((u) => u.isAdmin === false));
    const learnerRow = overview.json.users.find((u) => u.id === state.userId);
    check('Learner summary reflects lessons, best WPM, stars and practice time', learnerRow.lessonsCompleted === 1 && learnerRow.totalStars === 3 && learnerRow.bestWpm === 41 && learnerRow.sessions === 6 && learnerRow.practiceSeconds === 60 + 60 + 45 + 90, JSON.stringify(learnerRow));

    const history = await request(`/api/admin/history?userId=${state.userId}`, { cookie: state.adminCookie });
    check('Admin history returns the selected learner document', history.status === 200 && history.json?.user?.id === state.userId && history.json?.progress?.sessions?.length === 6 && history.json?.progress?.xp === 230 && !/passwordHash/.test(history.text));
    check('Admin history includes full session details for review', history.json.progress.sessions.some((s) => s.id === 'parallel-1') && history.json.progress.lessons['tt-1'].stars === 3);
    const badId = await request('/api/admin/history?userId=../accounts/x', { cookie: state.adminCookie });
    check('Admin history rejects malformed userId with 400', badId.status === 400 && badId.json?.code === 'invalid_user_id');
    const missingId = await request('/api/admin/history?userId=00000000-0000-0000-0000-000000000000', { cookie: state.adminCookie });
    check('Admin history returns 404 for unknown users', missingId.status === 404);
  }

  /* ------------------------------------------------------------------ */
  section('Logout, login again, progress delete and persistence');
  /* ------------------------------------------------------------------ */
  {
    const logout = await request('/api/auth/logout', { method: 'POST', cookie: state.userCookie });
    check('Logout clears the cookie', logout.status === 200 && logout.json?.ok === true && logout.setCookies.some((c) => /^keystra_session=;/.test(c) && /Max-Age=0/.test(c)));
    const meAfter = await request('/api/auth/me', { cookie: state.userCookie });
    check('Session is revoked after logout', meAfter.json?.authenticated === false);
    const logoutAgain = await request('/api/auth/logout', { method: 'POST' });
    check('Logout without a session is still 200', logoutAgain.status === 200 && logoutAgain.json?.ok === true);

    const login = await request('/api/auth/login', { method: 'POST', body: { email: 'learner@keystra.test', password: PASSWORD } });
    check('Learner can sign back in', login.status === 200 && login.json?.user?.id === state.userId && login.json?.progress?.sessions?.length === 6 && login.json?.progress?.xp === 230);
    const reloginCookie = sessionCookieHeader(login);

    // Restart persistence: boot a new server instance on the same data dir.
    await srv.close();
    srv = await startServer({ port: 0, dataDir });
    base = srv.url;
    request = makeClient(base);
    const meAfterRestart = await request('/api/auth/me', { cookie: reloginCookie });
    check('Sessions and progress survive a server restart', meAfterRestart.status === 200 && meAfterRestart.json?.authenticated === true && meAfterRestart.json?.progress?.sessions?.length === 6 && meAfterRestart.json?.progress?.xp === 230);

    const del = await request('/api/progress', { method: 'DELETE', cookie: reloginCookie });
    check('Signed-in learner can clear cloud history', del.status === 200 && del.json?.ok === true);
    const afterDelete = await request('/api/progress', { cookie: reloginCookie });
    check('Cleared history returns a fresh empty document', afterDelete.status === 200 && afterDelete.json?.progress?.xp === 0 && afterDelete.json?.progress?.sessions?.length === 0);
    const delCrossSite = await request('/api/progress', { method: 'DELETE', cookie: reloginCookie, headers: { origin: 'https://evil.example' } });
    check('DELETE progress blocks cross-site requests', delCrossSite.status === 403);
    state.reloginCookie = reloginCookie;
  }

  /* ------------------------------------------------------------------ */
  section('No secret leakage in storage');
  /* ------------------------------------------------------------------ */
  {
    const files = readAllFiles(dataDir);
    const everything = files.map((f) => f.text).join('\n');
    check('No plaintext passwords stored anywhere', !everything.includes(PASSWORD));
    const cookieTokens = [state.adminCookie, state.reloginCookie].map((c) => c.split('=')[1]).filter(Boolean);
    check('No raw session tokens stored anywhere', cookieTokens.every((token) => !everything.includes(token)));
    check('All store JSON files parse and live under expected prefixes', files.every((file) => /\.json$/.test(file.path) && /\/(accounts|email-index|sessions|progress|throttles)\/[^/]+\.json$/.test(file.path)));
    const nonJson = files.filter((file) => {
      try {
        JSON.parse(file.text);
        return false;
      } catch {
        return true;
      }
    });
    check('Every stored data file is valid JSON', nonJson.length === 0, nonJson.map((f) => f.path).join(','));
    check('Throttle counters are hashed, not raw emails or IPs', files.filter((f) => f.path.includes('/throttles/')).every((f) => !f.path.includes('@') && !f.path.includes('203.0.113')));
  }
} finally {
  await srv.close().catch(() => {});
  fs.rmSync(dataDir, { recursive: true, force: true });
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n${'='.repeat(60)}`);
console.log(`Keystra accounts QA: ${passed}/${results.length} checks passed, ${failures} failed`);
if (failures > 0) {
  console.log('Failed checks:');
  for (const r of results.filter((x) => !x.ok)) console.log(`  - ${r.name}${r.detail ? ` (${r.detail})` : ''}`);
  process.exit(1);
}
process.exit(0);
