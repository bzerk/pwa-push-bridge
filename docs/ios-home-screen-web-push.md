# iOS Home Screen Web Push

Web Push on iOS is not a Safari-tab feature. The supported path is an installed web app:

1. Serve the bridge over HTTPS.
2. Open the site in Safari on the iPhone.
3. Use Share -> Add to Home Screen.
4. Launch the installed app icon.
5. Save the client pairing token.
6. Tap Enable Push and allow notifications.

If the same URL is opened in a normal Safari tab, the app should explain that push needs the installed Home Screen app. That is intentional; it prevents us from debugging the wrong browser context.

## Operational Notes

- Use a stable origin. Changing scheme, host, or path scope can strand old subscriptions.
- Keep `manifest.webmanifest` and `sw.js` cache-light while iterating.
- If notification clicks open a stale or wrong page, bump the service worker cache name and reopen the installed app once.
- Do not put secrets in the service worker payload. Push payloads should contain enough context to route the tap, not private data.

