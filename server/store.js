import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  BlobNotFoundError,
  BlobPreconditionFailedError,
  del as blobDel,
  get as blobGet,
  list as blobList,
  put as blobPut,
} from '@vercel/blob';

/**
 * Storage adapter used by every API handler.
 *
 * Production uses a private Vercel Blob store (`access: 'private'`), which is
 * only readable by this server's OIDC-authenticated identity — no public URLs.
 * Local development and the automated test suites use a private filesystem
 * directory (`KEYSTRA_DATA_DIR`, mode 0700/0600) with the exact same contract.
 */

export class StoreConflictError extends Error {
  constructor(message = 'Resource was modified by another request.') {
    super(message);
    this.name = 'StoreConflictError';
  }
}

const KEY_PATTERN = /^(accounts|email-index|sessions|progress|throttles)\/[a-z0-9][a-z0-9._-]{0,159}\.json$/;
const PREFIX_PATTERN = /^(accounts|email-index|sessions|progress|throttles)\/$/;

export function assertStoreKey(key) {
  if (typeof key !== 'string' || key.includes('..') || !KEY_PATTERN.test(key)) {
    throw new Error('Invalid store key.');
  }
  return key;
}

function assertPrefix(prefix) {
  if (typeof prefix !== 'string' || !PREFIX_PATTERN.test(prefix)) {
    throw new Error('Invalid store prefix.');
  }
  return prefix;
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export const storeKeys = {
  account(userId) {
    assertStoreKey(`accounts/${userId}.json`);
    return `accounts/${userId}.json`;
  },
  emailIndex(emailHash) {
    assertStoreKey(`email-index/${emailHash}.json`);
    return `email-index/${emailHash}.json`;
  },
  session(tokenHash) {
    assertStoreKey(`sessions/${tokenHash}.json`);
    return `sessions/${tokenHash}.json`;
  },
  progress(userId) {
    assertStoreKey(`progress/${userId}.json`);
    return `progress/${userId}.json`;
  },
  throttle(identifierHash) {
    assertStoreKey(`throttles/${identifierHash}.json`);
    return `throttles/${identifierHash}.json`;
  },
};

function etagOf(text) {
  return `"${crypto.createHash('sha256').update(text).digest('base64url')}"`;
}

/**
 * Compressed private Blob GETs return a weak ETag (`W/"…"`) while conditional
 * writes expect the strong form (`"…"`). Strip the weakness prefix so ifMatch
 * matches the stored entity tag.
 */
export function normalizeBlobEtag(etag) {
  if (typeof etag !== 'string') return '';
  return etag.trim().replace(/^W\//, '');
}

/**
 * Vercel Blob surfaces create-only collisions ("This blob already exists…")
 * and ETag mismatches as SDK errors; @vercel/blob only types the latter. Treat
 * both (plus 409/412 responses) as one retryable conflict.
 */
export function isBlobConflict(error) {
  if (error instanceof BlobPreconditionFailedError) return true;
  if (!error || typeof error !== 'object') return false;
  if (error.name === 'BlobPreconditionFailedError') return true;
  const status = Number(error.status ?? error.statusCode);
  if (status === 409 || status === 412) return true;
  const message = typeof error.message === 'string' ? error.message : '';
  return /blob already exists|precondition failed|etag mismatch/i.test(message);
}

/* -------------------------------------------------------------------------- */
/* Filesystem adapter (local dev, tests)                                      */
/* -------------------------------------------------------------------------- */

const locks = new Map();

function withLock(key, fn) {
  const previous = locks.get(key) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  locks.set(key, tail);
  tail.finally(() => {
    if (locks.get(key) === tail) locks.delete(key);
  });
  return run;
}

class FilesystemStore {
  constructor(root) {
    this.root = path.resolve(root);
  }

  resolveKey(key) {
    assertStoreKey(key);
    const target = path.resolve(this.root, key);
    if (!target.startsWith(this.root + path.sep)) throw new Error('Invalid store path.');
    return target;
  }

  async get(key) {
    const target = this.resolveKey(key);
    let text;
    try {
      text = await fs.readFile(target, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') return null;
      throw error;
    }
    return { data: JSON.parse(text), etag: etagOf(text) };
  }

  async put(key, value, options = {}) {
    const target = this.resolveKey(key);
    const body = JSON.stringify(value);
    const { ifMatch } = options;
    return withLock(target, async () => {
      await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      let existing = null;
      try {
        existing = await fs.readFile(target, 'utf8');
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error;
      }
      if (ifMatch === null) {
        if (existing !== null) throw new StoreConflictError();
      } else if (typeof ifMatch === 'string') {
        if (existing === null || etagOf(existing) !== ifMatch) throw new StoreConflictError();
      }
      const temp = `${target}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      await fs.writeFile(temp, body, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temp, target);
      return { etag: etagOf(body) };
    });
  }

  async del(key) {
    const target = this.resolveKey(key);
    try {
      await fs.unlink(target);
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error;
    }
  }

  async list(prefix) {
    assertPrefix(prefix);
    const folder = path.resolve(this.root, prefix.slice(0, -1));
    if (!folder.startsWith(this.root + path.sep)) throw new Error('Invalid store prefix.');
    let entries;
    try {
      entries = await fs.readdir(folder, { withFileTypes: true });
    } catch (error) {
      if (error && error.code === 'ENOENT') return [];
      throw error;
    }
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => `${prefix}${entry.name}`)
      .sort();
  }
}

/* -------------------------------------------------------------------------- */
/* Vercel Blob adapter (private store)                                        */
/* -------------------------------------------------------------------------- */

class BlobStore {
  async get(key) {
    assertStoreKey(key);
    const result = await blobGet(key, { access: 'private', useCache: false });
    if (!result || !result.stream) return null;
    const text = await new Response(result.stream).text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return null;
    }
    const etag = normalizeBlobEtag(result.blob?.etag) || etagOf(text);
    return { data, etag };
  }

  async put(key, value, options = {}) {
    assertStoreKey(key);
    const body = JSON.stringify(value);
    const putOptions = {
      access: 'private',
      addRandomSuffix: false,
      contentType: 'application/json',
      cacheControlMaxAge: 60,
    };
    const { ifMatch } = options;
    if (ifMatch === null) {
      // Default behaviour: never overwrite an existing blob (create-only).
    } else if (typeof ifMatch === 'string') {
      putOptions.ifMatch = ifMatch;
    } else {
      putOptions.allowOverwrite = true;
    }
    try {
      const result = await blobPut(key, body, putOptions);
      return { etag: normalizeBlobEtag(result.etag) || etagOf(body) };
    } catch (error) {
      if (isBlobConflict(error)) throw new StoreConflictError();
      throw error;
    }
  }

  async del(key) {
    assertStoreKey(key);
    try {
      await blobDel(key);
    } catch (error) {
      if (error instanceof BlobNotFoundError || error?.name === 'BlobNotFoundError') return;
      throw error;
    }
  }

  async list(prefix) {
    assertPrefix(prefix);
    const keys = [];
    let cursor;
    for (let page = 0; page < 100; page += 1) {
      const result = await blobList({ prefix, limit: 1000, cursor });
      for (const blob of result.blobs) keys.push(blob.pathname.replace(/^\/+/, ''));
      if (!result.hasMore || !result.cursor) break;
      cursor = result.cursor;
    }
    return keys.sort();
  }
}

/* -------------------------------------------------------------------------- */
/* Store selection                                                            */
/* -------------------------------------------------------------------------- */

export function storeMode(env = process.env) {
  const explicit = typeof env.KEYSTRA_STORE === 'string' ? env.KEYSTRA_STORE.trim().toLowerCase() : '';
  if (explicit === 'fs' || explicit === 'filesystem') return 'filesystem';
  if (explicit === 'blob') return 'blob';
  if (env.VERCEL === '1' && (env.BLOB_STORE_ID || env.BLOB_READ_WRITE_TOKEN)) return 'blob';
  if (env.BLOB_READ_WRITE_TOKEN) return 'blob';
  return 'filesystem';
}

export function storeInfo(env = process.env) {
  const mode = storeMode(env);
  if (mode === 'filesystem') {
    return { mode, root: path.resolve(env.KEYSTRA_DATA_DIR || path.join(process.cwd(), '.data')) };
  }
  return { mode };
}

export function createStore(env = process.env) {
  const mode = storeMode(env);
  if (mode === 'blob') return new BlobStore();
  return new FilesystemStore(env.KEYSTRA_DATA_DIR || path.join(process.cwd(), '.data'));
}
