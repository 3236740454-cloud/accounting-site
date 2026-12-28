#!/usr/bin/env node
/**
 * 公网演示网关（本地同源部署）：
 *   - 静态前端：apps/web/dist（vite build --mode public，base=/）
 *   - /api/*      → 反向代理到本机 API（默认 http://127.0.0.1:8799，保持 /api 前缀与 cookie）
 *   - /content/*  → 内容仓库文件（accounting-site-content）
 * 仅用于本机演示 / 隧道暴露；生产建议 Cloudflare Pages Functions + Pages 静态。
 */
import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url))); // 仓库根（scripts/..）
const PORT = Number(process.env.GATEWAY_PORT || 8800);
const API_UPSTREAM = new URL(process.env.API_UPSTREAM || 'http://127.0.0.1:8799');
const WEB_DIST = resolve(process.env.WEB_DIST || resolve(ROOT, 'apps/web/dist'));
const CONTENT_ROOT = resolve(
  process.env.CONTENT_ROOT || resolve(ROOT, '../accounting-site-content'),
);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};
const mimeFor = (f) => MIME[extname(f).toLowerCase()] || 'application/octet-stream';

function safeResolve(rootDir, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const target = resolve(rootDir, '.' + decoded);
  if (target !== rootDir && !target.startsWith(rootDir + sep)) return null;
  return target;
}

function serveFile(req, res, file, extraHeaders = {}) {
  let stat;
  try {
    stat = statSync(file);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  res.writeHead(200, {
    'Content-Type': mimeFor(file),
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache',
    ...extraHeaders,
  });
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  createReadStream(file).pipe(res);
  return true;
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
  });
  res.end(body);
}

function proxyApi(req, res) {
  const upstream = http.request(
    {
      hostname: API_UPSTREAM.hostname,
      port: API_UPSTREAM.port || 80,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, host: API_UPSTREAM.host },
    },
    (upRes) => {
      res.writeHead(upRes.statusCode || 502, upRes.headers);
      upRes.pipe(res);
    },
  );
  upstream.on('error', (err) => {
    if (!res.headersSent) {
      sendJson(res, 502, {
        error: { code: 'GATEWAY_UPSTREAM', message: `API upstream error: ${err.message}` },
      });
    } else {
      res.end();
    }
  });
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  const method = req.method || 'GET';
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;

  // 1) API：原样转发
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    proxyApi(req, res);
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }

  // 2) 内容仓库：/content/<file>
  if (pathname === '/content' || pathname.startsWith('/content/')) {
    const rel = pathname.slice('/content'.length) || '/manifest.json';
    const file = safeResolve(CONTENT_ROOT, rel);
    if (!file || !serveFile(req, res, file)) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'content not found' }));
    }
    return;
  }

  // 3) 静态前端（SPA fallback → index.html）
  const file = safeResolve(WEB_DIST, pathname === '/' ? '/index.html' : pathname);
  if (file && serveFile(req, res, file)) return;
  if (pathname.includes('.')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
    return;
  }
  if (!serveFile(req, res, resolve(WEB_DIST, 'index.html'))) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('web dist not built');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[gateway] http://127.0.0.1:${PORT}  web=${WEB_DIST}  api=${API_UPSTREAM.origin}  content=${CONTENT_ROOT}`,
  );
});
