# Status media policy

Owner-requested limits use decimal MB: one photo up to **50,000,000 bytes**, or one MP4 video up to **100,000,000 bytes** and **30,000 milliseconds** per update. Chat-photo limits remain unchanged at 10 MB. Existing statuses are not deleted or rewritten.

The Android candidate uses `MEDIA_LIMITS` for selection, picker trimming and pre-upload validation. Installed APKs need the later app update for the matching client UI/checks; new uploads on older clients are still subject to server limits.

The existing v1 Status endpoint is not E2EE. For this existing endpoint the backend checks the actual staged MP4 container and video/audio track durations using pinned MIT-licensed `music-metadata@13.11.0`, rather than trusting caller-supplied duration fields. Parsing runs in one isolated worker at a time with a 10-second deadline, 64-MB old-generation/16-MB young-generation limits, 1-MiB individual metadata allocation limit, bounded metadata counts and cancellation cleanup. These are resource bounds, not a full codec/decoder validation or an OS-level security boundary.

The future E2EE Status design cannot inspect ciphertext duration without compromising end-to-end confidentiality. That separate migration is not activated by this policy update.

Actual local verification: backend build; three Status policy/route tests, including an 11-MB photo and rejected 31-second MP4 with misleading client duration; four existing media streaming/security tests, now including exact 50-MB Status photo upload/download/hash parity and rejection at 50,000,001 bytes; Node 22 worker checks; Android policy boundaries and full TypeScript. Dependency scan remains 0 Critical, 0 High and two previously documented Moderate cron-related entries.

Public `/health` exposes `statusMediaPolicy.photoMaxBytes`, `videoMaxBytes` and `videoMaxDurationMs` for deployment verification. No database migration, secret, Firebase enforcement or Android signing change is needed. No final APK/AAB is part of this update.
