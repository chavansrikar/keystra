import { HttpError, methodNotAllowed } from './errors.js';
import {
  MAX_AUTH_BODY_BYTES,
  MAX_PROGRESS_BODY_BYTES,
  addSetCookie,
  applyApiHeaders,
  assertSameOrigin,
  getClientIp,
  handleError,
  isSecureRequest,
  parseCookies,
  readJsonBody,
  requireJsonContentType,
  sendJson,
} from './http.js';
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  clearSessionCookie,
  consumeRateLimit,
  createAccount,
  createSession,
  deleteSession,
  getSessionAccount,
  isAdminEmail,
  normalizeEmail,
  publicUser,
  sessionCookie,
  validateEmail,
  validateName,
  validatePassword,
  verifyLogin,
} from './auth.js';
import {
  emptyProgress,
  mergeProgress,
  sanitizeProgressDoc,
  summarizeProgress,
} from './progress.js';
import { StoreConflictError, createStore, sha256Hex, storeKeys, storeMode } from './store.js';

function methodOf(req) {
  return String(req.method || 'GET').toUpperCase();
}

function assertMethod(req, allowed) {
  const method = methodOf(req);
  if (!allowed.includes(method)) throw methodNotAllowed(allowed);
  return method;
}

function getSessionToken(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  return typeof token === 'string' && token ? token : null;
}

async function requireAccount(req, store) {
  const token = getSessionToken(req);
  if (!token) throw new HttpError(401, 'Please sign in to continue.', 'unauthorized');
  const found = await getSessionAccount(store, token, Date.now());
  if (!found) throw new HttpError(401, 'Your session has expired. Please sign in again.', 'unauthorized');
  return { account: found.account, etag: found.etag, token };
}

async function requireAdmin(req, store) {
  const auth = await requireAccount(req, store);
  if (!isAdminEmail(auth.account.email)) {
    throw new HttpError(403, 'Admin access is required.', 'forbidden');
  }
  return auth;
}

async function loadProgressDoc(store, account, now = Date.now()) {
  const stored = await store.get(storeKeys.progress(account.id));
  if (!stored || !stored.data) return emptyProgress(account.id, now, account.name);
  const doc = sanitizeProgressDoc(stored.data, account.id, now);
  if (!doc.profile.name) doc.profile.name = account.name;
  return doc;
}

async function enforceRateLimit({ store, scope, identifier, limit, windowSec }) {
  let result;
  try {
    result = await consumeRateLimit({ store, scope, identifier, limit, windowSec });
  } catch (error) {
    // Never let limiter storage take the whole auth endpoint down; account
    // storage still fails closed if the backend is unavailable.
    console.error('[keystra-api] rate limiter error:', error?.message || error);
    result = { allowed: true, remaining: 0, retryAfterSec: 0 };
  }
  if (!result.allowed) {
    throw new HttpError(429, 'Too many attempts. Please wait a little and try again.', 'rate_limited', {
      headers: { 'Retry-After': String(result.retryAfterSec) },
    });
  }
}

async function mapWithConcurrency(items, limit, worker) {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index;
      index += 1;
      await worker(items[current]);
    }
  });
  await Promise.all(workers);
}

/* -------------------------------------------------------------------------- */
/* Health                                                                     */
/* -------------------------------------------------------------------------- */

async function _handleHealth(req, res) {
  assertMethod(req, ['GET']);
  sendJson(res, 200, {
    ok: true,
    service: 'keystra',
    store: storeMode(),
    time: new Date().toISOString(),
  });
}

/* -------------------------------------------------------------------------- */
/* Auth                                                                       */
/* -------------------------------------------------------------------------- */

async function _handleRegister(req, res) {
  assertMethod(req, ['POST']);
  assertSameOrigin(req);
  requireJsonContentType(req);
  const store = createStore();
  const ip = getClientIp(req);
  await enforceRateLimit({ store, scope: 'register-ip', identifier: sha256Hex(ip), limit: 30, windowSec: 3600 });
  const body = await readJsonBody(req, MAX_AUTH_BODY_BYTES);
  const email = validateEmail(normalizeEmail(body.email));
  const password = validatePassword(body.password);
  const name = validateName(body.name);
  const now = Date.now();
  const account = await createAccount({ store, email, password, name, now });
  const session = await createSession(store, account.id, now);
  addSetCookie(
    res,
    sessionCookie(session.token, {
      secure: isSecureRequest(req),
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    }),
  );
  const progress = emptyProgress(account.id, now, account.name);
  sendJson(res, 201, { user: publicUser(account), progress });
}

async function _handleLogin(req, res) {
  assertMethod(req, ['POST']);
  assertSameOrigin(req);
  requireJsonContentType(req);
  const store = createStore();
  const ip = getClientIp(req);
  const body = await readJsonBody(req, MAX_AUTH_BODY_BYTES);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password || email.length > 254 || password.length > 200) {
    throw new HttpError(400, 'Enter your email and password.', 'invalid_input');
  }
  await enforceRateLimit({ store, scope: 'login-ip', identifier: sha256Hex(ip), limit: 120, windowSec: 900 });
  await enforceRateLimit({
    store,
    scope: 'login-account',
    identifier: sha256Hex(email),
    limit: 15,
    windowSec: 900,
  });
  const found = await verifyLogin(store, email, password);
  if (!found) throw new HttpError(401, 'Incorrect email or password.', 'invalid_credentials');

  const now = Date.now();
  const updated = { ...found.account, lastLoginAt: now, updatedAt: now };
  try {
    await store.put(storeKeys.account(found.account.id), updated, { ifMatch: found.etag });
  } catch (error) {
    // Recording the last login time must never block a valid sign-in.
    if (!(error instanceof StoreConflictError)) {
      console.error('[keystra-api] lastLoginAt update failed:', error?.message || error);
    }
  }
  const session = await createSession(store, found.account.id, now);
  addSetCookie(
    res,
    sessionCookie(session.token, {
      secure: isSecureRequest(req),
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    }),
  );
  const progress = await loadProgressDoc(store, found.account, now);
  sendJson(res, 200, { user: publicUser(updated), progress });
}

async function _handleLogout(req, res) {
  assertMethod(req, ['POST']);
  assertSameOrigin(req);
  const token = getSessionToken(req);
  if (token) {
    const store = createStore();
    await deleteSession(store, token);
  }
  addSetCookie(res, clearSessionCookie({ secure: isSecureRequest(req) }));
  sendJson(res, 200, { ok: true });
}

async function _handleMe(req, res) {
  assertMethod(req, ['GET']);
  const token = getSessionToken(req);
  if (!token) {
    sendJson(res, 200, { authenticated: false });
    return;
  }
  const store = createStore();
  const now = Date.now();
  const found = await getSessionAccount(store, token, now);
  if (!found) {
    sendJson(res, 200, { authenticated: false });
    return;
  }
  const progress = await loadProgressDoc(store, found.account, now);
  sendJson(res, 200, { authenticated: true, user: publicUser(found.account), progress });
}

/* -------------------------------------------------------------------------- */
/* Progress                                                                   */
/* -------------------------------------------------------------------------- */

async function _handleProgress(req, res) {
  const method = assertMethod(req, ['GET', 'PUT', 'DELETE']);
  if (method !== 'GET') {
    assertSameOrigin(req);
    if (method === 'PUT') requireJsonContentType(req);
  }
  const store = createStore();
  const { account } = await requireAccount(req, store);
  const key = storeKeys.progress(account.id);

  if (method === 'GET') {
    const progress = await loadProgressDoc(store, account, Date.now());
    sendJson(res, 200, { progress });
    return;
  }

  if (method === 'DELETE') {
    await store.del(key);
    sendJson(res, 200, { ok: true });
    return;
  }

  const body = await readJsonBody(req, MAX_PROGRESS_BODY_BYTES);
  if (!body.progress || typeof body.progress !== 'object' || Array.isArray(body.progress)) {
    throw new HttpError(400, 'Request body must include a progress object.', 'invalid_progress');
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await store.get(key);
    const now = Date.now();
    const merged = mergeProgress({
      stored: current?.data ?? null,
      incoming: body.progress,
      userId: account.id,
      now,
      fallbackName: account.name,
    });
    try {
      await store.put(key, merged, current ? { ifMatch: current.etag } : { ifMatch: null });
      sendJson(res, 200, { progress: merged });
      return;
    } catch (error) {
      if (error instanceof StoreConflictError && attempt < 4) continue;
      if (error instanceof StoreConflictError) {
        throw new HttpError(409, 'Progress changed at the same time. Please try again.', 'conflict');
      }
      throw error;
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Admin                                                                      */
/* -------------------------------------------------------------------------- */

function adminUserSummary(account, progress) {
  const stats = summarizeProgress(progress);
  return {
    id: account.id,
    email: account.email,
    name: account.name || progress.profile?.name || '',
    createdAt: account.createdAt ?? null,
    lastLoginAt: account.lastLoginAt ?? null,
    updatedAt: progress.updatedAt ?? account.updatedAt ?? null,
    isAdmin: isAdminEmail(account.email),
    ...stats,
  };
}

async function _handleAdminOverview(req, res) {
  assertMethod(req, ['GET']);
  const store = createStore();
  await requireAdmin(req, store);
  const now = Date.now();

  const [accountKeys, progressKeys] = await Promise.all([store.list('accounts/'), store.list('progress/')]);
  const progressByUser = new Map();
  await mapWithConcurrency(progressKeys, 8, async (key) => {
    try {
      const record = await store.get(key);
      if (!record || !record.data) return;
      const id = typeof record.data.userId === 'string'
        ? record.data.userId
        : key.slice('progress/'.length, -'.json'.length);
      progressByUser.set(id, sanitizeProgressDoc(record.data, id, now));
    } catch (error) {
      console.error('[keystra-api] skipped unreadable progress blob:', error?.message || error);
    }
  });

  const accounts = [];
  await mapWithConcurrency(accountKeys, 8, async (key) => {
    try {
      const record = await store.get(key);
      if (!record || !record.data) return;
      const account = record.data;
      if (typeof account.id !== 'string' || typeof account.email !== 'string') return;
      accounts.push(account);
    } catch (error) {
      console.error('[keystra-api] skipped unreadable account blob:', error?.message || error);
    }
  });

  const users = accounts.map((account) => {
    const progress = progressByUser.get(account.id) ?? emptyProgress(account.id, account.createdAt ?? now, account.name || '');
    return adminUserSummary(account, progress);
  });
  users.sort((a, b) => {
    const delta = (b.lastLoginAt || b.createdAt || 0) - (a.lastLoginAt || a.createdAt || 0);
    return delta !== 0 ? delta : a.email.localeCompare(b.email);
  });

  const totals = {
    users: users.length,
    sessions: users.reduce((sum, user) => sum + user.sessions, 0),
    lessonsCompleted: users.reduce((sum, user) => sum + user.lessonsCompleted, 0),
    totalXp: users.reduce((sum, user) => sum + user.xp, 0),
    activeLearners: users.filter((user) => user.sessions > 0).length,
  };

  sendJson(res, 200, { users, totals });
}

async function _handleAdminHistory(req, res) {
  assertMethod(req, ['GET']);
  const store = createStore();
  await requireAdmin(req, store);
  let url;
  try {
    url = new URL(req.url || '/', 'http://internal.local');
  } catch {
    throw new HttpError(400, 'Invalid request URL.', 'bad_request');
  }
  const userId = url.searchParams.get('userId') || '';
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(userId)) {
    throw new HttpError(400, 'Enter a valid userId.', 'invalid_user_id');
  }
  const now = Date.now();
  const record = await store.get(storeKeys.account(userId));
  const account = record?.data;
  if (!account || typeof account.id !== 'string' || typeof account.email !== 'string') {
    throw new HttpError(404, 'Account not found.', 'not_found');
  }
  const progress = await loadProgressDoc(store, account, now);
  sendJson(res, 200, { user: adminUserSummary(account, progress), progress });
}

/* -------------------------------------------------------------------------- */
/* Routing                                                                    */
/* -------------------------------------------------------------------------- */

function api(handler) {
  return async function wrappedHandler(req, res) {
    applyApiHeaders(res);
    try {
      await handler(req, res);
    } catch (error) {
      handleError(req, res, error);
    }
  };
}

export const handleHealth = api(_handleHealth);
export const handleRegister = api(_handleRegister);
export const handleLogin = api(_handleLogin);
export const handleLogout = api(_handleLogout);
export const handleMe = api(_handleMe);
export const handleProgress = api(_handleProgress);
export const handleAdminOverview = api(_handleAdminOverview);
export const handleAdminHistory = api(_handleAdminHistory);

const ROUTES = new Map([
  ['/api/health', handleHealth],
  ['/api/auth/register', handleRegister],
  ['/api/auth/login', handleLogin],
  ['/api/auth/logout', handleLogout],
  ['/api/auth/me', handleMe],
  ['/api/progress', handleProgress],
  ['/api/admin/overview', handleAdminOverview],
  ['/api/admin/history', handleAdminHistory],
]);

export async function handleApiRequest(req, res) {
  const raw = req.url || '/';
  let pathname = raw;
  try {
    pathname = new URL(raw, 'http://internal.local').pathname;
  } catch {
    pathname = raw.split('?')[0];
  }
  pathname = pathname.replace(/\/+$/, '') || '/';
  const handler = ROUTES.get(pathname);
  if (handler) return handler(req, res);
  applyApiHeaders(res);
  sendJson(res, 404, { error: 'API route not found.', code: 'not_found' });
  return undefined;
}
