# 100 MB media transport — ZEQU

Scope: owner-authorized server mismatch correction, starting from commit `15ec841cf2a2f36001e95fdaafe4f978dd67e86f`. Android source, approved design, package identity, signing and existing message encryption are untouched by this server change. Phase 3 security work is separate and must not deploy without its required approval.

## Behavior

- Video transport accepts exactly **100,000,000 bytes**; encrypted attachments accept **100,000,064 bytes**, retaining the existing bounded framing allowance. Legacy routes, request fields and response identifiers remain the same.
- Raw Status photos enforce **10,000,000 bytes**, using the existing signature checks. Encrypted chat media remains opaque to the backend; the server cannot inspect its actual media kind/duration. Client photo/video/duration limits remain in place.
- Uploads use a private, random temporary directory and a fixed exclusive-created 0600 file, independent of the supplied filename. The bounded multipart parser retains file/field/part limits, a strict oversize error, abort handling and cleanup.
- An authenticated upload admission slot limits the single-instance service to one upload at a time. A separate two-stage disk reservation prevents aborted requests from accumulating temporary files while unwinding. Small existing photo preloads are not subject to the long-download slot restriction; large downloads reserve at most two slots globally and one per account.
- PostgreSQL **binary COPY FROM STDIN**, through maintained `pg-copy-streams@7.0.0`, stages one bytea value in an **ON COMMIT DROP temporary table**. A normal parameterized INSERT transfers it into the existing media table. No permanent schema, storage service, account, credential or paid infrastructure is added. Special server-file or superuser privileges are unnecessary; database TEMP privilege is checked read-only at startup/health.
- Downloads read at most 256 KiB per query from the existing bytea column and honor HTTP backpressure. Status video byte-range support is retained. The existing driver’s normal bytea decoding is preserved; its incomplete binary-row result path was tested and rejected rather than used.
- Eligible upload/download requests get a bounded ten-minute deadline, matching the current Android multipart timeout. Other requests retain a two-minute ceiling. Early rejected uploads get a bounded, at-most-two-request drain, capped by bytes and ten seconds, so ordinary clients receive the actual 401/413/503 response instead of a forced connection reset.
- Existing authentication, conversation/audience checks, View Once token consumption, storage quotas and expiry remain in effect. Overall user/global temporary-media budgets remain unchanged; **a 100 MB per-file cap does not mean unlimited storage**.

## Local evidence

Tests use actual PostgreSQL 17.12 in dedicated synthetic databases, never a production connection. A protocol-emulation fixture could not complete COPY; the integration suites now use a real database and CI provisions its own loopback-only PostgreSQL 17 service. Existing dependency versions remain unchanged; only `pg-copy-streams@7.0.0` (MIT) and its development types were added.

From `SH-Connect/backend-server`:

```text
npm run build
npm run typecheck
npm run test:auth
npm run test:status
npm run test:security
npm run test:media
```

On the existing Windows workspace, `node tools/start-media100-postgres.cjs` starts the already-installed PostgreSQL binaries with a fresh test-only cluster. Its local connection state is ignored by Git. The test helper checks the actual database directory and only creates/drops randomly named synthetic test databases. GitHub Actions uses a dedicated PostgreSQL service; production database configuration is never used by these tests.

The full-size test verifies:

1. Exact 100 MB + 64-byte encrypted-transport boundary and a complete byte/hash-identical authorized download.
2. Exact 100 MB raw Status video, identical download and retained byte-range response.
3. Exact 10 MB Status photo and rejection of one byte over its limit.
4. Rejection above the encrypted transport limit.
5. Unauthorized/foreign media access stays denied.
6. Mid-upload cancellation releases the temporary file and admission slot; another upload succeeds.
7. Cancelled download releases its database transaction/connection.
8. Concurrent upload admission and existing storage quotas remain enforced.
9. Malformed, duplicate-file and header-only-aborted multipart requests clean up their private staging files.
10. Exact-byte COPY, transaction rollback and ordinary-role operation.

Actual logs are saved locally in `docs/MEDIA100_*.log`. The last completed full-size local run reported 100,000,064 encrypted bytes and 100,000,000 Status bytes round-tripped, zero temporary uploads left, and a peak test-process RSS below 200 MB. These measurements are local observations, not a worst-case production database/RAM or global-scaling certification.

## Rollout and remaining verification

After local regressions pass, use the existing approved GitHub/Render release path. Verify the live revision and `/health` media policy: `streamingReady: true`, `videoMaxBytes: 100000000`, `encryptedMaxBytes: 100000064`. A failed privilege/readiness check must not be described as a working 100 MB deployment.

No synthetic large files or messages are posted to the live server during this verification. Actual phone encoding/decoding, low-RAM/32-bit behavior and FCM/calls remain separate device checks. Current client attachment processing still materializes plaintext/Base64 for encryption/decryption; server streaming does not itself eliminate that client memory cost. Do not claim a 100 MB low-RAM phone test passed without running it. Legacy Status v1 remains server-readable; this transport change does not activate Status E2EE or claim it complete.
