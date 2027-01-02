import { HttpError } from './errors.js';

export const MAX_AUTH_BODY_BYTES = 8 * 1024;
export const MAX_PROGRESS_BODY_BYTES = 512 * 1024;

export function applyApiHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
}

export function sendJson(res, status, payload, headers = {}) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.end(body);
}

export function addSetCookie(res, cookie) {
  const previous = res.getHeader('Set-Cookie');
  if (!previous) {
    res.setHeader('Set-Cookie', [cookie]);
  } else if (Array.isArray(previous)) {
    res.setHeader('Set-Cookie', [...previous, cookie]);
  } else {
    res.setHeader('Set-Cookie', [String(previous), cookie]);
  }
}

export function parseCookies(req) {
  const header = req.headers?.cookie;
  if (typeof header !== 'string' || !header) return {};
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

export function requestProtocol(req) {
  const forwarded = req.headers?.['x-forwarded-proto'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const first = forwarded.split(',')[0].trim().toLowerCase();
    if (first === 'https' || first === 'http') return first;
  }
  return req.socket?.encrypted ? 'https' : 'http';
}

export function requestHost(req) {
  const forwarded = req.headers?.['x-forwarded-host'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  const host = req.headers?.host;
  return typeof host === 'string' ? host.trim() : '';
}

export function requestOrigin(req) {
  return `${requestProtocol(req)}://${requestHost(req)}`;
}

export function isSecureRequest(req) {
  return requestProtocol(req) === 'https';
}

export function getClientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 80);
  }
  const real = req.headers?.['x-real-ip'];
  if (typeof real === 'string' && real.trim()) return real.trim().slice(0, 80);
  return String(req.socket?.remoteAddress || 'unknown').slice(0, 80);
}

export function assertSameOrigin(req) {
  const site = req.headers?.['sec-fetch-site'];
  if (typeof site === 'string' && site) {
    const value = site.trim().toLowerCase();
    if (value !== 'same-origin' && value !== 'none') {
      throw new HttpError(403, 'Cross-site requests are not allowed.', 'cross_origin');
    }
  }
  const origin = req.headers?.origin;
  if (typeof origin === 'string' && origin) {
    if (origin !== requestOrigin(req)) {
      throw new HttpError(403, 'Cross-site requests are not allowed.', 'cross_origin');
    }
    return;
  }
  const referer = req.headers?.referer;
  if (typeof referer === 'string' && referer) {
    let ok = false;
    try {
      ok = new URL(referer).origin === requestOrigin(req);
    } catch {
      ok = false;
    }
    if (!ok) throw new HttpError(403, 'Cross-site requests are not allowed.', 'cross_origin');
  }
}

export function requireJsonContentType(req) {
  const header = req.headers?.['content-type'];
  if (typeof header !== 'string' || !header.trim().toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'Requests must use application/json.', 'unsupported_media_type');
  }
}

function checkContentLength(req, maxBytes) {
  const header = req.headers?.['content-length'];
  if (header === undefined) return;
  const length = Number(header);
  if (Number.isFinite(length) && length > maxBytes) {
    throw new HttpError(413, 'Request body is too large.', 'too_large');
  }
}

function readBodyStream(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let finished = false;
    let size = 0;
    const chunks = [];
    const fail = (error) => {
      if (finished) return;
      finished = true;
      reject(error);
    };
    if (req.readableEnded) {
      resolve('');
      return;
    }
    req.on('data', (chunk) => {
      if (finished) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBytes) {
        fail(new HttpError(413, 'Request body is too large.', 'too_large'));
        try {
          req.destroy();
        } catch {
          // ignore
        }
        return;
      }
      chunks.push(buffer);
    });
    req.on('end', () => {
      if (finished) return;
      finished = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', () => fail(new HttpError(400, 'Could not read the request body.', 'bad_body')));
    req.on('aborted', () => fail(new HttpError(400, 'The request was aborted.', 'bad_body')));
  });
}

/**
 * Reads a JSON object body from a Node request. Vercel may hand us a pre-parsed
 * body (object/string/Buffer) while a raw Node server streams it — support both
 * and always enforce the same byte cap.
 */
export async function readJsonBody(req, maxBytes) {
  checkContentLength(req, maxBytes);
  let raw = req.body;
  if (raw === undefined || raw === null) {
    raw = await readBodyStream(req, maxBytes);
  }
  let text;
  if (typeof raw === 'string') {
    text = raw;
  } else if (Buffer.isBuffer(raw)) {
    text = raw.toString('utf8');
  } else if (raw instanceof Uint8Array) {
    text = Buffer.from(raw).toString('utf8');
  } else if (typeof raw === 'object') {
    let serialized;
    try {
      serialized = JSON.stringify(raw);
    } catch {
      throw new HttpError(400, 'Invalid JSON body.', 'bad_body');
    }
    if (typeof serialized !== 'string') throw new HttpError(400, 'Invalid JSON body.', 'bad_body');
    text = serialized;
  } else {
    throw new HttpError(400, 'Invalid request body.', 'bad_body');
  }
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new HttpError(413, 'Request body is too large.', 'too_large');
  }
  if (!text.trim()) throw new HttpError(400, 'Request body is required.', 'bad_body');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON body.', 'bad_body');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Invalid JSON body.', 'bad_body');
  }
  return parsed;
}

export function handleError(req, res, error) {
  if (res.writableEnded) return;
  if (error instanceof HttpError) {
    sendJson(res, error.status, { error: error.message, code: error.code }, error.headers ?? {});
    return;
  }
  console.error(`[keystra-api] ${req?.method || '?'} ${req?.url || '?'} failed:`, error);
  sendJson(res, 500, { error: 'Something went wrong on the server. Please try again.', code: 'internal_error' });
}
