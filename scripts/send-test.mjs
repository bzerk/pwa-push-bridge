import process from 'node:process';

const baseUrl = (process.env.BRIDGE_URL || 'http://127.0.0.1:18090').replace(/\/+$/, '');
const token = process.env.BRIDGE_ADMIN_TOKEN || '';
const [title = 'Push Bridge test', body = 'Self-hosted Web Push is wired.'] = process.argv.slice(2);

if (!token) {
  console.error('BRIDGE_ADMIN_TOKEN is required.');
  process.exit(2);
}

const response = await fetch(`${baseUrl}/api/notify`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({ title, body, url: '/', source: 'send-test' })
});

const data = await response.json().catch(() => ({}));
if (!response.ok || !data.ok) {
  console.error(JSON.stringify(data, null, 2));
  process.exit(1);
}

console.log(JSON.stringify(data, null, 2));

