import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import webPush from 'web-push';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = path.join(root, 'web');

function readEnv(name, fallback = '') {
  const direct = process.env[name];
  if (direct) return direct.trim();
  const file = process.env[`${name}_FILE`];
  if (file) return fs.readFileSync(file, 'utf8').trim();
  return fallback;
}

function readBool(name, fallback = false) {
  const value = readEnv(name, fallback ? '1' : '0').toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(value);
}

function readNumber(name, fallback) {
  const value = Number(readEnv(name, String(fallback)));
  return Number.isFinite(value) ? value : fallback;
}

const config = {
  host: readEnv('BRIDGE_HOST', '127.0.0.1'),
  port: Number(readEnv('BRIDGE_PORT', '18090')),
  publicBaseUrl: readEnv('BRIDGE_PUBLIC_BASE_URL', ''),
  storePath: path.resolve(root, readEnv('BRIDGE_STORE', '.local/store.json')),
  adminToken: readEnv('BRIDGE_ADMIN_TOKEN'),
  clientToken: readEnv('BRIDGE_CLIENT_TOKEN'),
  vapidSubject: readEnv('BRIDGE_VAPID_SUBJECT'),
  vapidPublicKey: readEnv('BRIDGE_VAPID_PUBLIC_KEY'),
  vapidPrivateKey: readEnv('BRIDGE_VAPID_PRIVATE_KEY'),
  allowMissingTokens: readBool('BRIDGE_ALLOW_MISSING_TOKENS', false),
  rateLimitWindowMs: readNumber('BRIDGE_RATE_LIMIT_WINDOW_MS', 60_000),
  notifyRateLimit: readNumber('BRIDGE_NOTIFY_RATE_LIMIT', 30),
  clientRateLimit: readNumber('BRIDGE_CLIENT_RATE_LIMIT', 60)
};

function validateStartup() {
  if (config.allowMissingTokens) return;
  const missing = [];
  if (!config.adminToken) missing.push('BRIDGE_ADMIN_TOKEN');
  if (!config.clientToken) missing.push('BRIDGE_CLIENT_TOKEN');
  if (missing.length) {
    throw new Error(`missing_required_secret: ${missing.join(', ')}. Set BRIDGE_ALLOW_MISSING_TOKENS=1 only for isolated local demos.`);
  }
}

if (config.vapidPublicKey && config.vapidPrivateKey && config.vapidSubject) {
  webPush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
}

validateStartup();

function nowIso() {
  return new Date().toISOString();
}

function constantTimeEqual(a, b) {
  if (!a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function bearer(req) {
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function requireToken(req, expected) {
  return Boolean(expected) && constantTimeEqual(bearer(req), expected);
}

function loadStore() {
  try {
    const data = JSON.parse(fs.readFileSync(config.storePath, 'utf8'));
    return {
      subscriptions: Array.isArray(data.subscriptions) ? data.subscriptions : [],
      notifications: Array.isArray(data.notifications) ? data.notifications : [],
      responses: Array.isArray(data.responses) ? data.responses : []
    };
  } catch {
    return { subscriptions: [], notifications: [], responses: [] };
  }
}

function saveStore(store) {
  fs.mkdirSync(path.dirname(config.storePath), { recursive: true });
  const tmp = `${config.storePath}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, config.storePath);
}

function json(res, status, body) {
  const bytes = Buffer.from(`${JSON.stringify(body, null, 2)}\n`);
  res.writeHead(status, {
    ...securityHeaders(),
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': bytes.length
  });
  res.end(bytes);
}

function text(res, status, body, type = 'text/plain; charset=utf-8') {
  const bytes = Buffer.from(body);
  res.writeHead(status, {
    ...securityHeaders(),
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Content-Length': bytes.length
  });
  res.end(bytes);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error('request_too_large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function securityHeaders() {
  return {
    'Content-Security-Policy': [
      "default-src 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "form-action 'none'",
      "object-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "connect-src 'self'",
      "manifest-src 'self'",
      "worker-src 'self'"
    ].join('; '),
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY'
  };
}

const rateBuckets = new Map();

function clientAddress(req) {
  return req.socket?.remoteAddress || 'unknown';
}

function rateLimited(req, res, bucket, limit) {
  if (!limit || limit < 1) return false;
  const now = Date.now();
  const key = `${bucket}:${clientAddress(req)}`;
  const current = rateBuckets.get(key);
  const next = current && current.resetAt > now
    ? current
    : { resetAt: now + config.rateLimitWindowMs, count: 0 };

  if (next.count >= limit) {
    const retryAfter = Math.max(1, Math.ceil((next.resetAt - now) / 1000));
    res.writeHead(429, {
      ...securityHeaders(),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Retry-After': String(retryAfter)
    });
    res.end('{"ok":false,"error":"rate_limited"}\n');
    return true;
  }

  next.count += 1;
  rateBuckets.set(key, next);
  return false;
}

function subscriptionId(subscription) {
  return crypto.createHash('sha256').update(String(subscription.endpoint || '')).digest('hex').slice(0, 16);
}

function validSubscription(value) {
  return value
    && typeof value.endpoint === 'string'
    && value.endpoint.startsWith('https://')
    && value.keys
    && typeof value.keys.p256dh === 'string'
    && typeof value.keys.auth === 'string';
}

function safeString(value, fallback, maxLength) {
  const raw = value === undefined || value === null ? fallback : value;
  return String(raw).slice(0, maxLength);
}

function safeTtlSeconds(value) {
  const ttl = Number(value ?? 3600);
  if (!Number.isFinite(ttl)) return 3600;
  return Math.max(0, Math.min(2_419_200, Math.floor(ttl)));
}

function safeUrgency(value) {
  const urgency = String(value || 'normal');
  return ['very-low', 'low', 'normal', 'high'].includes(urgency) ? urgency : 'normal';
}

function safeNotificationPayload(input) {
  const id = safeString(input.id || `push-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, '', 128);
  const title = safeString(input.title, 'Push Bridge', 120);
  const body = safeString(input.body || input.message, 'Update available.', 500);
  const url = safeLocalUrl(input.url || '/');
  const source = safeString(input.source || input.agent, 'push-bridge', 80);
  const target = safeString(input.target, 'default', 80);
  return { id, title, body, url, source, target, sent_at: nowIso() };
}

function safeLocalUrl(value) {
  const fallback = '/';
  const raw = String(value || fallback).trim() || fallback;
  try {
    const base = new URL(config.publicBaseUrl || 'http://localhost');
    const parsed = new URL(raw, base);
    if (parsed.origin !== base.origin) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}` || fallback;
  } catch {
    return fallback;
  }
}

async function sendNotification(input) {
  if (!config.vapidPublicKey || !config.vapidPrivateKey || !config.vapidSubject) {
    throw new Error('vapid_not_configured');
  }
  const payload = safeNotificationPayload(input);
  const store = loadStore();
  const nextSubscriptions = [];
  const results = [];

  for (const subscription of store.subscriptions) {
    try {
      await webPush.sendNotification(subscription, JSON.stringify(payload), {
        TTL: safeTtlSeconds(input.ttl_seconds),
        urgency: safeUrgency(input.urgency)
      });
      nextSubscriptions.push(subscription);
      results.push({ id: subscriptionId(subscription), ok: true });
    } catch (error) {
      const statusCode = Number(error.statusCode || 0);
      const expired = statusCode === 404 || statusCode === 410;
      if (!expired) nextSubscriptions.push(subscription);
      results.push({
        id: subscriptionId(subscription),
        ok: false,
        statusCode,
        expired,
        error: error.body ? String(error.body).slice(0, 240) : error.message
      });
    }
  }

  store.subscriptions = nextSubscriptions;
  store.notifications.unshift({ ...payload, results });
  store.notifications = store.notifications.slice(0, 200);
  saveStore(store);
  return { payload, results };
}

function mimeType(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.svg')) return 'image/svg+xml';
  if (file.endsWith('.webmanifest')) return 'application/manifest+json; charset=utf-8';
  return 'application/octet-stream';
}

function isPathInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function serveStatic(req, res, pathname) {
  const target = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(webRoot, `.${target}`);
  if (!isPathInside(webRoot, resolved)) return text(res, 403, 'forbidden\n');
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return text(res, 404, 'not found\n');
  const cacheControl = target.endsWith('/sw.js') ? 'no-store' : 'public, max-age=300';
  const bytes = fs.readFileSync(resolved);
  res.writeHead(200, {
    ...securityHeaders(),
    'Content-Type': mimeType(resolved),
    'Cache-Control': cacheControl,
    'Content-Length': bytes.length
  });
  res.end(bytes);
}

async function route(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/healthz') {
    const store = loadStore();
    return json(res, 200, {
      ok: true,
      now: nowIso(),
      subscriptions: store.subscriptions.length,
      vapid_configured: Boolean(config.vapidPublicKey && config.vapidPrivateKey && config.vapidSubject),
      public_base_url: config.publicBaseUrl || null
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/public-key') {
    if (!config.vapidPublicKey) return json(res, 503, { ok: false, error: 'vapid_public_key_not_configured' });
    return json(res, 200, { ok: true, public_key: config.vapidPublicKey });
  }

  if (req.method === 'POST' && url.pathname === '/api/subscribe') {
    if (rateLimited(req, res, 'subscribe', config.clientRateLimit)) return;
    if (!requireToken(req, config.clientToken)) return json(res, 401, { ok: false, error: 'unauthorized' });
    const input = await readBody(req);
    if (!validSubscription(input)) return json(res, 400, { ok: false, error: 'invalid_subscription' });
    const store = loadStore();
    const record = { ...input, updated_at: nowIso(), user_agent: req.headers['user-agent'] || null };
    const next = store.subscriptions.filter((item) => item.endpoint !== record.endpoint);
    next.push(record);
    store.subscriptions = next;
    saveStore(store);
    return json(res, 200, { ok: true, subscription_id: subscriptionId(record), subscriptions: next.length });
  }

  if (req.method === 'POST' && url.pathname === '/api/notify') {
    if (rateLimited(req, res, 'notify', config.notifyRateLimit)) return;
    if (!requireToken(req, config.adminToken)) return json(res, 401, { ok: false, error: 'unauthorized' });
    const input = await readBody(req);
    const result = await sendNotification(input);
    return json(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/response') {
    if (rateLimited(req, res, 'response', config.clientRateLimit)) return;
    if (!requireToken(req, config.clientToken)) return json(res, 401, { ok: false, error: 'unauthorized' });
    const input = await readBody(req);
    const store = loadStore();
    const response = {
      id: `resp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      received_at: nowIso(),
      notification_id: String(input.notification_id || ''),
      kind: String(input.kind || 'reply'),
      message: String(input.message || '').slice(0, 4000),
      target: String(input.target || 'default'),
      source: 'pwa'
    };
    store.responses.unshift(response);
    store.responses = store.responses.slice(0, 500);
    saveStore(store);
    return json(res, 200, { ok: true, response });
  }

  if (req.method === 'GET' && url.pathname === '/api/responses') {
    if (rateLimited(req, res, 'responses', config.notifyRateLimit)) return;
    if (!requireToken(req, config.adminToken)) return json(res, 401, { ok: false, error: 'unauthorized' });
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit') || 50)));
    return json(res, 200, { ok: true, responses: loadStore().responses.slice(0, limit) });
  }

  if (req.method === 'GET') return serveStatic(req, res, url.pathname);
  return json(res, 405, { ok: false, error: 'method_not_allowed' });
}

const server = http.createServer((req, res) => {
  route(req, res).catch((error) => {
    json(res, error.message === 'invalid_json' ? 400 : 500, { ok: false, error: error.message });
  });
});

server.listen(config.port, config.host, () => {
  console.log(`pwa-push-bridge listening on http://${config.host}:${config.port}`);
});
