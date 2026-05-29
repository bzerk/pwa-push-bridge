import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import webPush from 'web-push';

const root = process.cwd();
const localDir = path.join(root, '.local');
const envPath = path.join(localDir, 'dev.env');

if (fs.existsSync(envPath)) {
  console.log(`dev env already exists: ${envPath}`);
  process.exit(0);
}

const keys = webPush.generateVAPIDKeys();

fs.mkdirSync(localDir, { recursive: true, mode: 0o700 });
fs.writeFileSync(envPath, [
  'BRIDGE_HOST=127.0.0.1',
  'BRIDGE_PORT=18090',
  'BRIDGE_PUBLIC_BASE_URL=http://127.0.0.1:18090/',
  'BRIDGE_STORE=.local/store.json',
  `BRIDGE_ADMIN_TOKEN=${crypto.randomBytes(32).toString('base64url')}`,
  `BRIDGE_CLIENT_TOKEN=${crypto.randomBytes(32).toString('base64url')}`,
  'BRIDGE_ALLOW_MISSING_TOKENS=0',
  'BRIDGE_RATE_LIMIT_WINDOW_MS=60000',
  'BRIDGE_NOTIFY_RATE_LIMIT=30',
  'BRIDGE_CLIENT_RATE_LIMIT=60',
  'BRIDGE_VAPID_SUBJECT=mailto:dev@example.invalid',
  `BRIDGE_VAPID_PUBLIC_KEY=${keys.publicKey}`,
  `BRIDGE_VAPID_PRIVATE_KEY=${keys.privateKey}`,
  ''
].join('\n'), { mode: 0o600 });

console.log(`wrote ${envPath}`);
