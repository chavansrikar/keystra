import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './errors.js';
import {
  StoreConflictError,
  createStore,
  sha256Hex,
  storeKeys,
} from './store.js';

const scryptAsync = promisify(crypto.scrypt);

export const SESSION_COOKIE = 'keystra_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const DEFAULT_ADMIN_EMAIL = 'chavansrikar@gmail.com';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const SALT_BYTES = 16;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* -------------------------------------------------------------------------- */
/* Validation                                                                 */
/* -------------------------------------------------------------------------- */

export function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

export function validateEmail(email) {
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new HttpError(400, 'Enter a valid email address.', 'invalid_email');
  }
  return email;
}

export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    throw new HttpError(400, 'Password must be 8 to 200 characters long.', 'invalid_password');
  }
  return password;
}

export function validateName(name) {
  if (name === undefined || name === null || name === '') return '';
  if (typeof name !== 'string') throw new HttpError(400, 'Enter a valid name.', 'invalid_name');
  const cleaned = name.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned.length > 40) throw new HttpError(400, 'Name must be 40 characters or fewer.', 'invalid_name');
  return cleaned;
}

/* -------------------------------------------------------------------------- */
/* Password hashing (scrypt)                                                  */
/* -------------------------------------------------------------------------- */

function encodeHash(salt, derived, N = SCRYPT_N, r = SCRYPT_R, p = SCRYPT_P) {
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });
  return encodeHash(salt, derived);
}

function parseStoredHash(stored) {
  if (typeof stored !== 'string') return null;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return null;
  if (N < 1024 || N > 1_048_576 || (N & (N - 1)) !== 0) return null;
  if (r < 1 || r > 32 || p < 1 || p > 16) return null;
  const salt = Buffer.from(parts[4], 'base64url');
  const hash = Buffer.from(parts[5], 'base64url');
  if (salt.length < 8 || hash.length < 16) return null;
  return { N, r, p, salt, hash };
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string') return false;
  const parsed = parseStoredHash(stored);
  if (!parsed) return false;
  try {
    const derived = await scryptAsync(password, parsed.salt, parsed.hash.length, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: SCRYPT_MAXMEM,
    });
    if (derived.length !== parsed.hash.length) return false;
    return crypto.timingSafeEqual(derived, parsed.hash);
  } catch {
    return false;
  }
}

let dummyHash = null;
function getDummyHash() {
  if (!dummyHash) {
    const salt = Buffer.alloc(SALT_BYTES, 7);
    const derived = crypto.scryptSync('keystra-dummy-password', salt, SCRYPT_KEYLEN, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      maxmem: SCRYPT_MAXMEM,
    });
    dummyHash = encodeHash(salt, derived);
  }
  return dummyHash;
}

/** Burn comparable CPU when an email has no account, so timing does not reveal it. */
export async function equalizePasswordTiming(password) {
  await verifyPassword(typeof password === 'string' ? password : '', getDummyHash());
}

/* -------------------------------------------------------------------------- */
/* Admin role                                                                 */
/* -------------------------------------------------------------------------- */

export function adminEmails(env = process.env) {
  const raw = typeof env.ADMIN_EMAILS === 'string' && env.ADMIN_EMAILS.trim()
    ? env.ADMIN_EMAILS
    : DEFAULT_ADMIN_EMAIL;
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email, env = process.env) {
  if (typeof email !== 'string') return false;
  return adminEmails(env).includes(email.trim().toLowerCase());
}

/** Only safe, public fields — never passwordHash or internal timestamps we don't need. */
export function publicUser(account) {
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    createdAt: account.createdAt,
    isAdmin: isAdminEmail(account.email),
  };
}

/* -------------------------------------------------------------------------- */
/* Accounts                                                                   */
/* -------------------------------------------------------------------------- */

export async function findAccountByEmail(store, email) {
  const emailHash = sha256Hex(email);
  const index = await store.get(storeKeys.emailIndex(emailHash));
  if (!index || !index.data || typeof index.data.userId !== 'string') return null;
  const userId = index.data.userId;
  let account;
  try {
    account = await store.get(storeKeys.account(userId));
  } catch {
    return null;
  }
  if (!account || !account.data || typeof account.data.id !== 'string') return null;
  return { account: account.data, etag: account.etag };
}

export async function createAccount({ store, email, password, name, now = Date.now() }) {
  const normalizedEmail = validateEmail(normalizeEmail(email));
  validatePassword(password);
  const cleanName = validateName(name) || normalizedEmail.split('@')[0].slice(0, 40);
  const passwordHash = await hashPassword(password);
  const id = crypto.randomUUID();
  const account = {
    id,
    email: normalizedEmail,
    name: cleanName,
    passwordHash,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };

  const emailHash = sha256Hex(normalizedEmail);
  const emailKey = storeKeys.emailIndex(emailHash);
  try {
    await store.put(emailKey, { userId: id, createdAt: now }, { ifMatch: null });
  } catch (error) {
    if (error instanceof StoreConflictError) {
      throw new HttpError(409, 'An account with this email already exists. Try signing in instead.', 'email_taken');
    }
    throw error;
  }

  try {
    await store.put(storeKeys.account(id), account, { ifMatch: null });
  } catch (error) {
    // Roll back the email claim so the address isn't permanently blocked.
    try {
      await store.del(emailKey);
    } catch {
      // best effort
    }
    throw error;
  }
  return account;
}

export async function verifyLogin(store, email, password) {
  const found = await findAccountByEmail(store, email);
  if (!found) {
    await equalizePasswordTiming(password);
    return null;
  }
  const ok = await verifyPassword(password, found.account.passwordHash);
  if (!ok) return null;
  return found;
}

/* -------------------------------------------------------------------------- */
/* Sessions                                                                   */
/* -------------------------------------------------------------------------- */

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export async function createSession(store, userId, now = Date.now()) {
  const token = generateSessionToken();
  const expiresAt = now + SESSION_TTL_MS;
  const doc = { userId, createdAt: now, expiresAt };
  await store.put(storeKeys.session(sha256Hex(token)), doc, { ifMatch: null });
  return { token, expiresAt };
}

export async function getSessionAccount(store, token, now = Date.now()) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return null;
  const key = storeKeys.session(sha256Hex(token));
  const session = await store.get(key);
  if (!session || !session.data) return null;
  const doc = session.data;
  if (typeof doc.userId !== 'string' || typeof doc.expiresAt !== 'number' || doc.expiresAt <= now) {
    try {
      await store.del(key);
    } catch {
      // best effort cleanup
    }
    return null;
  }
  let account;
  try {
    account = await store.get(storeKeys.account(doc.userId));
  } catch {
    return null;
  }
  if (!account || !account.data) {
    try {
      await store.del(key);
    } catch {
      // best effort cleanup
    }
    return null;
  }
  return { account: account.data, etag: account.etag };
}

export async function deleteSession(store, token) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return;
  await store.del(storeKeys.session(sha256Hex(token)));
}

/* -------------------------------------------------------------------------- */
/* Cookies                                                                    */
/* -------------------------------------------------------------------------- */

export function sessionCookie(token, { secure = false, maxAge = Math.floor(SESSION_TTL_MS / 1000) } = {}) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie({ secure = false } = {}) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/* -------------------------------------------------------------------------- */
/* Durable fixed-window rate limiting                                         */
/* -------------------------------------------------------------------------- */

export async function consumeRateLimit({
  store = createStore(),
  scope,
  identifier,
  limit,
  windowSec,
  now = Date.now(),
}) {
  const windowMs = windowSec * 1000;
  const bucket = Math.floor(now / windowMs);
  const key = storeKeys.throttle(sha256Hex(`${scope}|${identifier}|${bucket}`));
  const retryAfterSec = Math.max(1, Math.ceil(((bucket + 1) * windowMs - now) / 1000));

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const existing = await store.get(key);
    const count = typeof existing?.data?.count === 'number' ? existing.data.count : 0;
    if (count >= limit) {
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    try {
      await store.put(
        key,
        { count: count + 1, expiresAt: (bucket + 1) * windowMs },
        existing ? { ifMatch: existing.etag } : { ifMatch: null },
      );
      return { allowed: true, remaining: Math.max(0, limit - count - 1), retryAfterSec };
    } catch (error) {
      if (error instanceof StoreConflictError && attempt < 3) continue;
      if (error instanceof StoreConflictError) {
        // Contention only (not an allow/deny signal) — treat as allowed with no remaining.
        return { allowed: true, remaining: 0, retryAfterSec };
      }
      throw error;
    }
  }
  return { allowed: true, remaining: 0, retryAfterSec };
}
