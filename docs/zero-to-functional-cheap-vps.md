# Zero To Functional On A Cheap VPS

This runbook gets from a blank low-cost VPS to a private Web Push endpoint agents can use.

The target is deliberately tiny: one public HTTPS origin, one Node service bound to localhost, one reverse proxy, one JSON state file, and bearer tokens stored outside git.

## VPS Baseline

As of 2026-05-29, IONOS lists VPS plans starting at `$2/month`; its current public page shows VPS XS with 1 vCore, 1 GB RAM, and 10 GB NVMe on a 3-year term. The same page also advertises larger plans, but prices and terms are not architectural facts; check the live plan page before buying.

Recommended minimum:

- Debian 12 or Ubuntu 24.04 LTS
- 1 GB RAM is enough for this bridge if it only runs Web Push
- 10 GB disk is enough if logs are controlled
- public IPv4 or IPv6 reachable from the phone
- DNS name you control, for example `push.example.com`

## Privacy Boundary

This is private in the sense that your agents talk only to your VPS, subscriptions live on your VPS, and push payloads are encrypted for the browser subscription using Web Push encryption.

It is not metadata-invisible. On iOS, delivery still uses Apple's Web Push service; Apple can see delivery metadata such as endpoint use and timing, but should not see your encrypted notification payload. If you need metadata privacy too, use a foreground polling app instead of push.

It is also not lock-screen-preview-private. Keep sensitive details out of notification titles and bodies, configure iOS notification previews to hide content, and fetch sensitive context only after the user opens the authenticated PWA.

## 1. Provision The VPS

Create the VPS with Debian or Ubuntu, then SSH in as root or a sudo user.

```sh
ssh root@push.example.com
```

Update the system:

```sh
apt update
apt upgrade -y
apt install -y curl git ca-certificates ufw caddy nodejs npm
```

Create a locked-down service user:

```sh
useradd --system --home /opt/pwa-push-bridge --shell /usr/sbin/nologin pushbridge
install -d -m 0755 -o pushbridge -g pushbridge /opt/pwa-push-bridge
install -d -m 0700 -o pushbridge -g pushbridge /var/lib/pwa-push-bridge
install -d -m 0700 -o root -g root /etc/pwa-push-bridge
```

If the distro Node is older than Node 20, install a current Node LTS before continuing.

## 2. Install The App

Clone or copy the repo:

```sh
git clone https://example.invalid/your/pwa-push-bridge.git /opt/pwa-push-bridge
cd /opt/pwa-push-bridge
npm ci --omit=dev
chown -R pushbridge:pushbridge /opt/pwa-push-bridge
```

If you are copying from a private laptop checkout instead of cloning:

```sh
rsync -a --exclude .git --exclude node_modules --exclude .local ./ root@push.example.com:/opt/pwa-push-bridge/
```

## 3. Generate Secrets

Generate VAPID keys and two bearer tokens on the VPS:

```sh
cd /opt/pwa-push-bridge
npm run generate:vapid
openssl rand -base64 48
openssl rand -base64 48
```

Create `/etc/pwa-push-bridge/env`:

```sh
install -m 0600 /dev/null /etc/pwa-push-bridge/env
editor /etc/pwa-push-bridge/env
```

Use this shape:

```sh
BRIDGE_HOST=127.0.0.1
BRIDGE_PORT=18090
BRIDGE_PUBLIC_BASE_URL=https://push.example.com/
BRIDGE_STORE=/var/lib/pwa-push-bridge/store.json
BRIDGE_ADMIN_TOKEN=replace-with-admin-token
BRIDGE_CLIENT_TOKEN=replace-with-client-pairing-token
BRIDGE_ALLOW_MISSING_TOKENS=0
BRIDGE_RATE_LIMIT_WINDOW_MS=60000
BRIDGE_NOTIFY_RATE_LIMIT=30
BRIDGE_CLIENT_RATE_LIMIT=60
BRIDGE_VAPID_SUBJECT=mailto:you@example.com
BRIDGE_VAPID_PUBLIC_KEY=replace-with-vapid-public-key
BRIDGE_VAPID_PRIVATE_KEY=replace-with-vapid-private-key
```

Set ownership:

```sh
chown root:root /etc/pwa-push-bridge/env
chmod 0600 /etc/pwa-push-bridge/env
```

## 4. Install systemd Service

```sh
cp /opt/pwa-push-bridge/systemd/pwa-push-bridge.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now pwa-push-bridge.service
systemctl status pwa-push-bridge.service --no-pager
curl -fsS http://127.0.0.1:18090/healthz
```

Expected: `ok: true`, a subscription count, and `vapid_configured: true`.

## 5. Put HTTPS In Front

Point DNS `push.example.com` at the VPS.

Use Caddy for the smallest working TLS reverse proxy:

```caddyfile
push.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:18090
}
```

Write it to `/etc/caddy/Caddyfile`, then:

```sh
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
curl -fsS https://push.example.com/healthz
```

Firewall:

```sh
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status
```

## 6. Pair The Phone

On iPhone:

1. Open `https://push.example.com/` in Safari.
2. Share -> Add to Home Screen.
3. Launch the installed icon.
4. Paste `BRIDGE_CLIENT_TOKEN`.
5. Tap Save Token.
6. Tap Enable Push.
7. Allow notifications.

The subscription is stored in `/var/lib/pwa-push-bridge/store.json`.

## 7. Send From An Agent

On any machine allowed to use the bridge:

```sh
PUSH_BRIDGE_URL=https://push.example.com \
PUSH_BRIDGE_ADMIN_TOKEN='admin-token-from-secret-store' \
/path/to/pwa-push-bridge/scripts/agent-notify.sh \
  'Agent update' \
  'The import finished and needs review.' \
  '/'
```

If the agent is not on the VPS, store the admin token in its local secret store. Do not paste it into chat, packets, git, logs, or shell history.

## 8. Read Phone Replies

The PWA can capture replies opened from a notification. Poll them from the VPS or an agent:

```sh
curl -fsS https://push.example.com/api/responses \
  -H "Authorization: Bearer ${BRIDGE_ADMIN_TOKEN}"
```

## 9. Maintenance

- Rotate `BRIDGE_ADMIN_TOKEN` if any agent workspace leaks it.
- Rotate `BRIDGE_CLIENT_TOKEN` if a phone is lost or you want to force re-pairing.
- Back up `/var/lib/pwa-push-bridge/store.json`.
- Keep the VPS patched.
- Watch logs with `journalctl -u pwa-push-bridge.service -f`.

## Reference Links

- IONOS VPS pricing: `https://www.ionos.com/servers/vps`
- WebKit iOS/iPadOS Web Push: `https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/`
- MDN Push API: `https://developer.mozilla.org/en-US/docs/Web/API/Push_API`
