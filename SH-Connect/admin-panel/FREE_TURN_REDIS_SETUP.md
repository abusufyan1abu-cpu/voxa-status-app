# Free TURN / Redis setup and verification

Scope: the existing live backend and owner panel. Security Phase 3 is not started. Original unfinished source and Phase 2 candidate remain separate and untouched. No Android build, package or signing change is required for server-provided ICE credentials.

## Redis

- Created Render Key Value `zevq-redis`, ID `red-dcmbn8dckfvc73ejb0e0`, in Oregon alongside the web service.
- Selected Free, $0/month, 25 MB, 50 connections, persistence Off, `noeviction` memory policy.
- External incoming traffic is blocked. No public Redis access was enabled.
- Set the backend's `REDIS_URL` to the instance's private internal URL through Render and saved/redeployed.
- The authenticated live panel subsequently returned verified BullMQ counts `waiting=0, active=0, failed=0`.
- An owner-only POST `/api/admin/integrations/redis-test` performs a unique diagnostic-key write/read/delete in one Redis transaction, with a 30-second TTL and a 3-second request bound. It never reads or removes customer keys or messages. The panel exposes this as **Test Redis**.

Free Redis has no persistence across restarts. It must not become the sole durable store for messages. The existing active broadcast dispatcher uses PostgreSQL transactions, individual encrypted envelopes and receipts, then Socket.IO/FCM. It does not enqueue jobs in the legacy BullMQ worker, which is not started by `server.ts`. Connecting Redis alone does not change that architecture. The panel now explicitly distinguishes this delivery path from the separate Redis queue counters.

## TURN

The previous endpoint supports coturn REST shared-secret credentials. It cannot authenticate to a managed provider merely by inserting that provider's hostname into `TURN_SERVER_URL`.

The new `src/services/turnService.ts` retains coturn compatibility and supports Metered's credential-scoped Get TURN Credential API. The mobile `/api/v1/calls/ice-credentials` response shape remains `{ iceServers, iceTransportPolicy }`.

Set these backend-only variables after owner registration/login and creation of a TURN credential:

| Variable | Value |
| --- | --- |
| `METERED_TURN_DOMAIN` | Actual project domain such as `<project>.metered.live`, without a scheme/path |
| `METERED_TURN_API_KEY` | Credential-scoped Get Credential API key, not an account administrator key |

No actual key is stored in this document, source code or Android configuration. The provider hostname is restricted to a single `metered.live` subdomain, HTTPS is mandatory, redirects are rejected, requests time out, response fields are validated, concurrent requests are coalesced, and credentials are cached for only 30 seconds. Provider errors are returned without URLs, secrets or response contents.

For Protect IP calls, the endpoint returns only TURN entries with `iceTransportPolicy=relay`. Missing/unavailable TURN returns HTTP 503 rather than weakening that setting. Normal unconfigured calling retains the existing STUN fallback. Configuration status alone is not proof of successful relay allocation or media delivery.

The adapter fetches an existing credential; it does not create or rotate credentials automatically. Set the credential lifetime and usage limit in the provider dashboard, allow the documented propagation time, and renew/rotate before expiry. For broader launch, per-session short-lived credential automation needs a separate tested rollout.

### Free plan boundaries

Metered's official pricing currently lists a $0 trial with 500 MB monthly TURN traffic (ingress + egress) and no credit card required. Verify the actual dashboard's free plan, exhausted-quota behavior and disabled automatic recharge before activation. Do not select a paid plan or enter payment information. This is limited testing capacity, not unlimited free global calling.

Sources checked:

- https://render.com/docs/key-value
- https://www.metered.ca/pricing
- https://www.metered.ca/docs/turn-rest-api/get-credential/
- https://www.metered.ca/docs/turn-server-service/creating-turn-credentials/

## Local verification

Executed from the isolated backend source:

| Command | Result |
| --- | --- |
| `npm run build` | Passed |
| `node node_modules/tsx/dist/cli.mjs --test tests/turn.test.ts` | 8 passed, 0 failed |
| `node node_modules/tsx/dist/cli.mjs --test tests/admin.integration.test.ts tests/email.integration.test.ts` | 8 passed, 0 failed |
| `node node_modules/tsx/dist/cli.mjs --test tests/email.integration.test.ts` after adding ICE route checks | 1 passed, 0 failed |

Executed from the owner panel:

| Command | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm run build` | Passed |

The actual local backend regression includes broadcasts to 2, 5 and 10 synthetic recipients over local database and real Socket.IO connections; idempotent retries; duplicate recipient rejection; unauthorized sender rejection; and individual private message history. The same regression also covers call signaling. Email provider responses are test doubles; this is not live email delivery. TURN provider responses in `turn.test.ts` are controlled test responses; no live TURN relay was available at that stage.

## Remaining verification

- Complete TURN provider account access and free-plan limits, configure the two backend variables and fetch real credentials.
- Run forced-relay connectivity/data-channel verification, then audio/video calls between two physical Android devices on different networks.
- Test actual phone broadcast receipt on the live service using owner-designated test accounts.
- Record the live Redis diagnostic result after deploying its owner endpoint.

Render's free web instance can spin down while idle, delaying signaling. Redis and TURN configuration do not change the web instance's sleep policy.
