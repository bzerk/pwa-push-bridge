# PWA Push Bridge

Small self-hosted Web Push bridge for agents, scripts, and private operator tools.

It gives you:

- an installable phone PWA that can subscribe to Web Push
- a token-protected `/api/notify` endpoint for local agents or backend services
- a local JSON store for subscriptions, sent notifications, and phone replies
- no Discord, Telegram, WhatsApp, Firebase, or third-party bot account

This repo packages a generic self-hosted phone push pattern for personal agents, private operator tools, and small backend services.

## Platform Reality

The underlying pieces are standard Web Platform APIs: Service Workers, Push API, Notifications API, and VAPID. On iOS and iPadOS, push works for web apps added to the Home Screen on supported versions, not for an arbitrary Safari tab.

This repo does not attempt to make Web Push magically universal. It packages the known-good path:

1. host the PWA over HTTPS
2. open it on the phone and add it to the Home Screen
3. open the installed app icon
4. enter the client pairing token
5. enable notifications
6. send pushes through the authenticated backend endpoint

## Quick Start

```sh
git clone https://github.com/your-org/pwa-push-bridge.git
cd pwa-push-bridge
npm install
npm run dev:env
```

For manual production setup, copy `.env.example` to `.env`, run `npm run generate:vapid`, and replace both tokens. For local development, `npm run dev:env` writes a ready-to-run `.local/dev.env` without printing secrets. Then run:

```sh
set -a
. ./.local/dev.env
set +a
npm start
```

Open `http://127.0.0.1:18090` for local browser testing. For real phone push, put it behind HTTPS and use the public URL from the phone.

Send a test notification:

```sh
BRIDGE_URL=http://127.0.0.1:18090 \
BRIDGE_ADMIN_TOKEN=replace-with-long-random-admin-token \
npm run send:test -- "Bridge online" "This came through self-hosted Web Push."
```

## API

`GET /healthz`

Returns service state and subscription count.

`GET /api/public-key`

Returns the VAPID public key for the browser subscription flow.

`POST /api/subscribe`

Stores or updates a browser push subscription. Requires `Authorization: Bearer <BRIDGE_CLIENT_TOKEN>` when `BRIDGE_CLIENT_TOKEN` is configured.

`POST /api/notify`

Sends a push to all stored subscriptions. Requires `Authorization: Bearer <BRIDGE_ADMIN_TOKEN>`.

Payload:

```json
{
  "title": "Agent update",
  "body": "Capture queue has three new notes.",
  "url": "/",
  "source": "capture-agent",
  "target": "operator"
}
```

`POST /api/response`

Stores a phone-side reply. Requires the client token when configured.

`GET /api/responses`

Lists recent phone-side replies. Requires the admin token.

## Deployment

See:

- `docs/zero-to-functional-cheap-vps.md`
- `docs/agent-client.md`
- `docs/ios-home-screen-web-push.md`
- `docs/security-model.md`
- `docs/deploy-systemd-nginx.md`

## Portability Notes

This repo is intentionally not tied to any one private infrastructure layout. Keep deployment hostnames, operator names, bearer tokens, VAPID keys, stores, and service-specific routing details outside git.
