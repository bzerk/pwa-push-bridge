# Agent Client Contract

Agents should treat this bridge as a narrow outbound notification service.

## Environment

Required:

```sh
PUSH_BRIDGE_URL=https://push.example.com
PUSH_BRIDGE_ADMIN_TOKEN=read-from-local-secret-store
```

Optional:

```sh
PUSH_BRIDGE_SOURCE=capture-agent
PUSH_BRIDGE_TARGET=operator
```

## Send A Push

```sh
scripts/agent-notify.sh \
  'Capture queue' \
  'Three new inbox notes need triage.' \
  '/'
```

The helper uses `python3` only to encode JSON safely, then sends with `curl`. It does not print the bearer token.

## Payload Rules

- Keep notification text short.
- Put secrets nowhere in the payload.
- Put sensitive content nowhere in the notification title or body; lock-screen previews are not private.
- Use `url` for the tap target; do not rely on a URL pasted in the body.
- Treat successful HTTP response as “delivered to push service,” not “the user saw it.”
- For detailed state, link to a private operator page instead of putting the state into the push body.

## Response Polling

```sh
curl -fsS "${PUSH_BRIDGE_URL%/}/api/responses" \
  -H "Authorization: Bearer ${PUSH_BRIDGE_ADMIN_TOKEN}"
```

Responses are queued in the bridge store. A higher-level dispatcher can convert them into mailbox packets or lane nudges.
