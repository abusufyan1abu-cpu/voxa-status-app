# ZEVQ owner panel verification

The admin changes are based on live source commit `7564e0c`. The original working checkout and the Phase 2 candidate were preserved. This work covers the owner panel and its existing admin API.

## Changes

- Added authenticated, paginated user listing and literal search by name, username, email and phone.
- Added status filtering and confirmed block/unblock actions with refresh after successful updates.
- Added target validation, missing-user responses, deleted-account protection and conditional updates for stale account states.
- Blocking closes the account's sockets on the current backend instance. Existing API authentication checks enforce account status.
- Queue failures and missing Redis configuration return unavailable counts, with separate state for a verified empty queue.
- The panel labels registered devices, active accounts, stored message records, host load and memory according to the underlying queries.
- Long values wrap within cards. Integration status reflects available configuration evidence.

## Recorded checks

| Check | Result |
| --- | --- |
| Backend `npm run build` | Passed |
| Backend `node node_modules/tsx/dist/cli.mjs --test tests/admin.integration.test.ts` | 7 passed, 0 failed |
| Frontend `npm run typecheck` | Passed |
| Frontend `npm run build` | Passed |
| Browser login against disposable local backend | Passed |
| List and pagination with 28 synthetic accounts | Passed |
| Search and status filtering | Passed |
| Cancel action leaves the account available for blocking | Passed |
| Block and unblock through the browser and actual local database | Passed |
| Deleted account has no restore button | Passed |
| Sign-out returns to the login screen | Passed |
| Browser console and horizontal card/page overflow | No errors or overflow observed in the tested desktop viewport |

The integration tests use PGlite over a local PostgreSQL-compatible socket and the actual backend routers. Socket disconnection was tested through an actual local Socket.IO connection. Injected queue failures exercise error handling. Browser tests used a separate disposable database on loopback ports 5190 and 5188. Production customer accounts were not changed by these tests.

## Live verification

The owner approved deployment and a reversible live-account test. Render successfully deployed code revision `a59032a` in deployment `dep-dcmbhtjl550s73c3ms4g`.

- The authenticated live panel loaded all three existing accounts.
- Exact username, email and phone searches each returned the intended single account.
- A previously active account was blocked through the confirmation dialog, read back as blocked, then immediately unblocked and read back as active.
- The final overview showed three active accounts and zero blocked accounts.
- The blocked-account filter correctly returned an empty result after restoration. All filters were cleared and the complete user list was left visible.
- The final browser check showed no console errors, page overflow or overflowing metric cards.

The live block test verified the administrative action and subsequent server state. Actual phone behavior during this live test was not observed. Socket disconnection and API denial were verified separately in the local integration test. No credentials or account identifiers are recorded here.

## Remaining external conditions

TURN and Redis are currently reported as not configured by the live server. They require separate infrastructure setup. The panel displays that state and avoids fabricated queue counts. Distributed security remediation remains in the separate Phase 2 candidate. Phase 3 work was not started.

Run `npm run dev` in this directory to open the loopback owner panel at `http://127.0.0.1:5187`. The default proxy destination is the existing HTTPS backend. Administrator tokens are kept in application memory. Sign in again after a page reload.
