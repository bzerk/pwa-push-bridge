# Security Model

This bridge is deliberately small. It is not a replacement for an SSO portal, MDM, or a full notification SaaS.

## Trust Boundaries

- The public PWA is reachable by the phone.
- Browser subscriptions are stored server-side in `BRIDGE_STORE`.
- `/api/notify` is an admin endpoint and must not be public without a strong bearer token and rate limiting.
- `/api/subscribe` and `/api/response` are client endpoints. Set `BRIDGE_CLIENT_TOKEN` so only paired devices can subscribe or send replies.
- VAPID private keys and bearer tokens must live in environment variables or secret files outside git.

## Recommended Production Shape

- Terminate HTTPS in nginx, Caddy, Traefik, or the existing edge tier.
- Keep the Node service bound to localhost or a private backend address.
- Put request-size limits and rate limits at the proxy.
- Keep the app's built-in rate limits enabled unless an upstream limiter fully replaces them.
- Rotate `BRIDGE_CLIENT_TOKEN` if a phone is lost.
- Rotate `BRIDGE_ADMIN_TOKEN` if any agent workspace leaks it.
- Back up `BRIDGE_STORE`; it contains subscriptions and operator replies.

## Lock-Screen Preview Policy

Transport encryption does not make notification previews private. iOS may show notification titles and bodies on the lock screen, and local notification databases or forensic artifacts can preserve preview content even when the message transport was otherwise encrypted.

If notification confidentiality matters:

- Send generic notification titles and bodies.
- Put sensitive details behind the authenticated PWA/app open, not in the push payload.
- Use `url` to route the tap to the relevant private surface.
- Configure iOS notification previews to hide content on the lock screen.
- Treat push text as potentially visible to anyone who can see or later inspect the phone.

Good body: `Capture queue needs review.`

Bad body: `Passport scan and bank statement OCR are ready at /private/...`

## What Not To Do

- Do not expose `/api/notify` without auth.
- Do not bake tokens into `web/app.js` or `web/sw.js`.
- Do not log push subscription keys into public logs.
- Do not assume notification delivery means the user saw or acted on the message.
