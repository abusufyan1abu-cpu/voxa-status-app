# VOXA current work — 22 December 2026

## LATEST delivery — Universal 32/64-bit APK, 12:04 local

- Owner explicitly requested ONE APK for both32-bit and64-bit Android, preserving all features. Rebuilt the existing1.0.7/code8 without feature-source/backend changes, with `-PreactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64`.
- NEW preferred share file: `../../outputs/VOXA-1.0.7-Universal.apk`, **164,402,235 bytes**, SHA256 `D5255F7D89B1AA1655F8A197BD607DADF00FF019095F8614210C15092DEC1BC9`. Android7+; all four processor types. Use this instead of the older99MB64-bit-only APK when sharing.
- Build succeeded12m48s; same protected release signer/lineage, v2/v3 verification. All11 existing bundle/asset/DEX entries exactly match the64-bit1.0.7 baseline. All26 native modules exist for each processor type; all104 ELF headers verified, no64-bit module removed. Backup/cleartext protections and private-file exclusion checked.
- Universal APK successfully updated the existing emulator installation without uninstall/data clear. Actual email sign-in screen visually inspected; no observed app AndroidRuntime/ReactNativeJS error. Cold emulator startup took15.571s, beyond am-start's15s wait, and Android SystemUI briefly showed its own ANR; chose Wait, then VOXA displayed normally. Do not claim performance sign-off.
- Available emulator is Android14/zygote64 and cannot execute32-bit apps.32-bit native compilation/package checks passed; physical32-bit install/run and real two-phone calls remain unverified. No source feature was removed to support32-bit.
- Detailed report: `../../outputs/VOXA-1.0.7-Universal-release-check.md`; inspected screenshot adjacent. New build log `../voxa107-apk-universal.log`; verifier `../voxa-verify-universal.ps1` and package-check log outside source. No new server deployment or push required. Temporary test emulator stopped after checks. No WhatsApp transmission in this build task.

## FINAL verified state — 11:35 local, supersedes the historical preparation notes below

- Owner successfully pushed `b3bd7d72e50e0b0ff0465d6aa76799653fd8e881` using GitHub Desktop. Render deploy `dep-dcl27pijnfac73bp4v8g` is LIVE; real health reports emailConfigured:true and pushConfigured:true. Do not ask them to push that commit again or redeploy it unnecessarily.
- FINAL share APK: `../../outputs/VOXA-1.0.7-Android64.apk`, 98,989,159 bytes, SHA256 `5AF07E87E0B8D8AA7BD4224AE88E0DEB1AFEA7C985D8A6CBFD0FB536305354F9`. Full release report is adjacent `VOXA-1.0.7-release-check.md`.
- Latest Android hardening additionally disables backup/fullBackup/cleartext, with cloud/device-transfer exclusions. Final build succeeded and packaged manifest was checked. Protected signer/lineage finalization and v2/v3 verification PASSED.
- Emulator Android14 upgraded directly from1.0.6 to1.0.7 without uninstall. Private sentinel survived. Real Firebase token obtained and kept private. Cold launch succeeded without observed app runtime error.
- Real Google FCM message arrived as an Android notification while UI was backgrounded/screen asleep. Real high-priority call data push started native incoming-call short foreground service, high-importance ringtone/vibration notification2102 and Android recorded lock-screen call-activity launch. Background cancellation retest ended the service. Emulator has no audio; do not claim audible ringtone or a two-party media call was tested. No signed-in test account was used for the native push probe.
- Physical two-phone acceptance, audio/video sensors and restrictive-network media calls remain pending. TURN is not configured. Do not mark the entire180-item master list complete. No WhatsApp transfer/physical phone install was done in this batch.
- The two latest mobile hardening files and this checkpoint are saved in a local commit titled `Protect Android app backup and cleartext traffic`. That mobile-only follow-up has not been pushed yet; it does not block this APK or the live server. Server b3bd7d7 already includes active Firebase/traffic/group changes. Private signing/FCM files remain outside Git. Leave unrelated `.idea/` alone. Temporary QA instrumentation was uninstalled, test token removed, and our emulator stopped after checks.

## Historical preparation notes (superseded by verified state above)

The owner returned after restarting, and authorized finishing the existing Android app, Firebase, notification checks and a latest APK. They subsequently required applicable security and excess-traffic protection before release. Skip unrelated/nonapplicable checklist items and preserve existing working features. Urdu RTL responses. No physical phone is connected. Do not claim every master requirement is complete.

## Firebase actually configured

- CLI login succeeded as abusufyan1.abu@gmail.com using `npx -y firebase-tools@latest login --interactive`. Noninteractive auth.firebase.tools could not be reached; do not repeat that failed flow.
- Correct project `voxa-d6f90`; Android package `com.voxa.app`; registered Firebase Android app `1:1092488563551:android:07941e189a3161404d04ea`.
- Official CLI downloaded `SH-Connect/mobile-app/google-services.json` (Git ignored). Native prebuild includes the Firebase app plugin and Google services resources.
- A dedicated `voxa-render-push` service account has only the project's `roles/firebasecloudmessaging.admin` role. Google FCM accepted its credential and a real API dry-run message. This is credential validation, not device delivery proof.
- The owner's organization is `abusufyan1-abu-org`, ID 145795829503. Owner explicitly approved temporarily assigning policy-admin to their own organization-admin account and a project-only key-creation exception. The original inherited key-creation restriction WAS RESTORED and the temporary policy-admin role WAS REMOVED after successful key creation. Do not weaken the organization policy again. The created key's provider validity was 9999-12-31.
- Credential is in the owner's ACL-protected `../.voxa-secrets/voxa-render-push.json`, OUTSIDE the Git repo. NEVER print it, include it in APK/source, or send it to WhatsApp. It was passed directly into Render's secret environment without displaying its contents.
- Render `FIREBASE_SERVICE_ACCOUNT_JSON` and `FIREBASE_PROJECT_ID` were saved with `deploy:false`. They are NOT active until a new deploy.
- Confirmed Render workspace `tea-dchu0hgm7kps73aq5c4g`; service `srv-dchu6q8m7kps73aqnjkg`, live base https://voxa-status-app.onrender.com. Current live commit was still 9cdbc2d before this batch. Use the working Render connector.

## Prepared changes / checks

- Draft release remains 1.0.7 / Android versionCode 8. Last completed older baseline commit 9cdbc2d; current batch is uncommitted until final checks.
- Group call room/signaling APIs, 8-member WebRTC mesh, real GroupCallScreen and incoming-call/root routes. Call history includes group calls. Camera/microphone are opened only after acceptance. No TURN relay is configured; restrictive-network and physical multiphone tests remain pending.
- Group report storage/review API, own-only Clear Chat server/local watermark, member tags, per-group mute/gallery saving, favorites/lists filters, starred messages, restricted chat screenshot/export/gallery controls, storage cache cleanup. Existing group admin permissions, theme, timer, leave/delete remain.
- Android incoming-call short foreground service, lock-screen window, notification/open/silence controls, FCM background task and cancellation path. Message pushes use system notifications. Settings has real notification-readiness check and Android incoming-call permission access. Physical background ringing is NOT signed off yet.
- Migration009 supplies group tools/calls and active-session index. Server checks active user/device sessions; Socket.IO refreshes expired transports and periodically checks revocation. Existing email sign-in and self-reported phone flow preserved. No SMS provider added.
- Traffic protection: bounded token buckets per IP/account/socket, trusted proxy handling, finite socket/request/work limits, 2 concurrent uploads, 20MB file size, finite prioritized notification queue, recipient-weighted broadcast budget, request/database timeouts, bounded temporary media storage (256MB/account, 512MB total defaults, configurable), generic errors and no-store API responses. Existing OTP limits remain; admin login is limited and successful admin writes are audited with no private message contents.
- Security cleanup expires email-code records and 90-day audit records. Terms no longer make unsupported paid/lifetime claims; privacy notice describes actual delivery retention and providers.
- Upgraded server Zod to4.6.7 and Nodemailer10.6.10 for identified high-severity advisories; added express-async-errors3.1.1 to handle async Express4 failures. No forced framework upgrade. Removed unused `xlsx` (no code referenced it; not in Android bundle).
- Incoming attachment metadata loses sender-local filesystem paths. Download references require a matching UUID and media route before filesystem access, preventing arbitrary cache paths. Cryptographic algorithms were not changed or analyzed.
- Relevant tests passed: backend build; six traffic/queue/async-error tests; full email/session/discovery/group/broadcast transport integration including own-only clear, reports, group call membership/signaling/history, malformed socket payload and logout invalidation; status text/photo/video audience tests after updating active-session fixtures. Existing UI interaction suite passed. Attachment path boundary and existing three-test-user messaging functional round-trip passed.
- npm audit reports were moved outside source to `../voxa-*-dependencies-audit.json`. Remaining Expo/build/web-only dependency warnings must not be described as all fixed. Source map showed zero Android runtime modules for Firestore web, grpc-js, postcss, tar and xlsx. Broad Expo58 migration was intentionally avoided to preserve this app.

## Build and signing — important

- Native Kotlin compile succeeded. First full APK build succeeded (29m, caches now warm). A later incremental APK build succeeded (2m21s). More recent attachment hardening must be included in the FINAL incremental build before sharing.
- Short drive V: maps to this repo; W: maps to its parent `work`. Java is `W:\.voxa-gradle\jdks\eclipse_adoptium-17-amd64-windows.2`; GRADLE_USER_HOME `W:\.voxa-gradle`; SDK `C:\Users\Sufyan Golden Com\AppData\Local\Android\Sdk`.
- Build in V:/SH-Connect/mobile-app/android with `:app:assembleRelease '-PreactNativeArchitectures=arm64-v8a,x86_64' --max-workers=2`, production EXPO_PUBLIC URLs above and env label live. Logs `../voxa107-apk-build.log`, `../voxa107-apk-final.log`. Current generated app-release.apk is intermediate, NOT the final share file.
- Prior APKs used the template debug key. Prepared a PRIVATE release key and official Android signing lineage under the protected `.voxa-secrets` folder. `SH-Connect/mobile-app/tools/finalize-android-release.cjs` must finalize the APK. Set VOXA_SIGNING_DIRECTORY to the absolute protected folder, JAVA_HOME and ANDROID_HOME. Then pass input APK and final output APK paths. Never print the signing password or copy the private signing files into source/APK.
- The finalizer uses old signer for old Android compatibility and new private signer with rotation min SDK28. It has only been prepared, NOT yet tested through an installed update. Validate upgrade from the prior1.0.6 APK on emulator without uninstall/data deletion. Android<9 retains the old signer for compatibility and cannot gain the newer signing protection.
- ADB tools available. AVD `Resizable_Experimental_API_34`. Our temporary emulator was stopped to free build RAM; no physical phone connected. Start it hidden/no-window for final tests.
- Windows CUA/default process still fail CreateProcessWithLogonW3; scoped elevated PowerShell works. Do not claim WhatsApp transfer or use undocumented UI automation.

## Next immediate steps

1. Finalize remaining checks after the last source edits. Commit relevant source (exclude unrelated .idea and ALL private credentials). Try pushing; CLI previously authenticated the wrong GitHub identity, so the owner may need one GitHub Desktop Push origin AFTER a concrete commit is ready.
2. Use Render connector to monitor the actual deployment; verify /health pushConfigured true. Do not trigger an extra deploy if an environment update or source push already triggered one.
3. Build final incremental APK including last attachment changes; finalize with private signing lineage. Verify package/version/ABIs/signatures and absence of private credentials.
4. Emulator upgrade/cold launch/crash checks; real FCM message/call background/locked emulator test if feasible. A native test-only instrumentation probe (outside production source) can get this test installation's FCM token without exposing it in logs. Real physical two-phone call delivery remains a distinct check.
5. Give final APK path and accurate test/remaining limitations. No new APK has yet been shared or installed on a physical phone in this batch.
