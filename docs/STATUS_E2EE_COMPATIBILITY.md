# Status v2 compatible rollout

This release adds encrypted Status routes and migration011 alongside existing Status. It does not change Android signing/package identity, calls, messaging, Firebase enforcement, credentials, DNS or the approved UI.

## Live configuration

- `ZEQU_STATUS_E2EE_SCHEMA=true`: additive tables/public-key registration.
- `ZEQU_STATUS_E2EE_ENABLED=true`: compatible clients can publish/read encrypted v2.
- `ZEQU_STATUS_E2EE_REQUIRED=false`: keep existing APKs' legacy publication working.

The last switch is separate and must remain false during old-APK support. Only a separately approved future rollout may reject legacy publication. Updated clients never downgrade an encrypted publication to v1. Old APKs cannot decrypt v2 or supply its keys. A missing recipient device causes an explicit update-required error, not silent exclusion or plaintext fallback. Existing v1 content remains legacy/server-readable until its existing retention expires; this deployment does not retroactively encrypt it or erase backups.

Migration `011_status_e2ee_v2.sql` creates four separate tables, indexes and constraints under the existing migration runner/transaction. It neither replaces existing tables nor deletes existing users/messages/statuses. Retention and media budgets account for the new ciphertext. `/health` reports only schema/config readiness, not customer rows or keys. Both upload and download use the existing bounded media deadline; Status limits remain photo50 MB, video100 MB and30 seconds.

## Verification

`npm run test:status:e2ee` runs actual routes against a dedicated local/CI PostgreSQL17 instance. Its checksum-verified client source fixtures are verbatim exports of the existing Android TypeScript modules. The same Noble versions are development-only dependencies for the tests and are pruned from the production image. No alternative cryptographic implementation was substituted. Existing auth, Status, security and media tests remain enabled in CI.

The local evidence also includes the actual Android file-cipher helper and interoperability with the existing client attachment library. These are functional/implementation checks, not an independent protocol audit or a claim of full Signal conformance. Key-directory first-use trust, independent protocol review, device recovery and provider backup verification remain separate concerns. Identity pins reject changed device identities.

No new APK/AAB is built by this backend release. Real installed-app encrypted photo/video tests, signed upgrades and two-phone call/FCM tests require a subsequently authorized app build. A healthy live deployment is not a real-phone test. Do not expose real user sessions or email credentials to create a demo.

## Rollback

Disable `ZEQU_STATUS_E2EE_ENABLED` while retaining `ZEQU_STATUS_E2EE_REQUIRED=false` to preserve legacy service. New clients fail closed and keep recoverable drafts; they do not fall back to plaintext. Preserve migration011 data and keys; do not drop tables or delete users. Reverting source requires reviewing ciphertext retention compatibility. Never rotate signing or server credentials as an incidental rollback.
