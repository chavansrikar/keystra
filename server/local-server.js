import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { handleApiRequest } from './handlers.js';
import { storeInfo } from './store.js';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(MODULE_DIR, '..');

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ');

// Mirrors the headers configured in vercel.json so local QA exercises the real CSP.
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function safeResolve(distDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const target = path.resolve(distDir, decoded.replace(/^\/+/, ''));
  if (target !== distDir && !target.startsWith(distDir + path.sep)) return null;
  return target;
}

async function statFile(filePath) {
  try {
    const stats = await fsp.stat(filePath);
    return stats.isFile() ? stats : null;
  } catch {
    return null;
  }
}

async function serveStatic(req, res, distDir, pathname) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/plain; charset=utf-8',
      Allow: 'GET, HEAD',
      'Cache-Control': 'no-store',
    });
    res.end('Method not allowed');
    return;
  }

  const target = safeResolve(distDir, pathname);
  if (!target) {
    res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }

  let filePath = target;
  let stats = await statFile(filePath);
  if (!stats) {
    // Directory request (e.g. `/`) or SPA fallback → index.html.
    const index = path.join(distDir, 'index.html');
    if (filePath === distDir || !path.extname(filePath)) {
      filePath = index;
      stats = await statFile(filePath);
    }
  }
  if (!stats) {
    if (path.extname(filePath)) {
      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    stats = await statFile(path.join(distDir, 'index.html'));
    filePath = path.join(distDir, 'index.html');
  }
  if (!stats) {
    res.writeHead(500, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Run `npm run build` first: dist/index.html is missing.');
    return;
  }

  const relative = path.relative(distDir, filePath).split(path.sep).join('/');
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = relative.startsWith('assets/')
    ? 'public, max-age=31536000, immutable'
    : relative === 'index.html'
      ? 'no-cache'
      : 'public, max-age=86400';

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    'Content-Length': stats.size,
    'Cache-Control': cacheControl,
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

export async function startServer({
  port = Number(process.env.PORT) || 4173,
  host = '127.0.0.1',
  rootDir = PROJECT_ROOT,
  distDir = path.join(rootDir, 'dist'),
  dataDir = null,
} = {}) {
  if (dataDir) process.env.KEYSTRA_DATA_DIR = dataDir;
  const indexFile = path.join(distDir, 'index.html');
  try {
    await fsp.access(indexFile);
  } catch {
    throw new Error(`Built app not found at ${indexFile}. Run \`npm run build\` first.`);
  }

  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = new URL(req.url || '/', 'http://internal.local').pathname;
    } catch {
      pathname = (req.url || '/').split('?')[0];
    }
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      handleApiRequest(req, res).catch((error) => {
        console.error('[keystra-local] unhandled API error:', error);
        if (!res.headersSent) {
          res.writeHead(500, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
        }
        if (!res.writableEnded) res.end(JSON.stringify({ error: 'Server error.', code: 'internal_error' }));
      });
      return;
    }
    serveStatic(req, res, distDir, pathname).catch((error) => {
      console.error('[keystra-local] static error:', error);
      if (!res.headersSent) res.writeHead(500, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      if (!res.writableEnded) res.end('Server error');
    });
  });

  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      resolve();
    });
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const url = `http://${host}:${actualPort}`;

  return {
    server,
    port: actualPort,
    url,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const info = storeInfo();
  const started = await startServer({
    port: Number(process.env.PORT) || 4173,
    host: process.env.HOST || '127.0.0.1',
  });
  console.log(`Keystra server listening on ${started.url} (store: ${info.mode}${info.root ? ` @ ${info.root}` : ''})`);
  const shutdown = async () => {
    await started.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
