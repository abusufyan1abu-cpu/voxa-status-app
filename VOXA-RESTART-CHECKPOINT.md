# Historical restart checkpoint — superseded by VOXA-CURRENT-CHECKPOINT.md

The owner returned and authorized continued work. Do NOT apply the former restart pause below. Read VOXA-CURRENT-CHECKPOINT.md for the active state; the remainder of this file is historical.

## Latest authorized goal after restart

Complete ALL working group options shown in the supplied screenshots, especially real group audio/video calling, Report Group and Clear Chat; then build an APK. The owner subsequently required Firebase verification/configuration BEFORE building, so locked/pocketed phones with internet receive message notifications and call ringing when the app is not in use. Preserve all existing registration, data and working features. This supersedes the older instruction to avoid APK building indefinitely, but the current explicit restart pause takes priority.

## Source baseline and unfinished work

Repository: this folder. Last completed commit before current unfinished changes: `9cdbc2d` (group info and messaging checks). Current source version remains draft 1.0.7 / Android versionCode 8. Earlier completed screenshot changes are recorded in VOXA-NEXT-SESSION.md. Do not revert the current uncommitted files or confuse them with a completed release.

Partial changes saved during the current batch (NOT signed off):

- Migration `009_group_tools_and_calls.sql`: restricted group flag, invite-link version, member tag, per-user chat clear/save-to-photos options, group reports with 90-day expiry, group call rooms/participants and 60-second temporary signaling storage.
- New backend `services/conversationAccess.ts`, `middleware/safeRoute.ts`, `routes/groupToolsRoutes.ts`, `routes/groupCallRoutes.ts`. Both routers mounted after authentication in messagingRoutes. Group tools include real options, clear, report, member tag. Call routes include rooms, invitation/active/history, join/leave/heartbeat and authenticated recipient signaling, capped at 8 simultaneous participants.
- History/pending/conversation-preview queries now respect the owner's server clear watermark. Clear does not delete other participants' messages. Restricted group flag is writable through group settings; members query includes memberTag.
- Push service now accepts `FIREBASE_SERVICE_ACCOUNT_JSON` as well as the existing file path, and checks per-chat mute for message pushes. Admin API has group-report read/review endpoints. Retention removes expired reports/signals and stale group-call states.
- Mobile SQLite has a local clear watermark table, `isMessageCleared`, transactional clear and local starred flag/toggle. Incoming cache returns nullable for cleared messages; SocketService subscribers were adjusted to skip them. Add corresponding stub methods to existing test doubles before running old tests.
- Mobile `services/groupChatTools.ts`: owner-scoped favourites/list metadata, real server options and clear calls, media gallery saving, per-chat cache size/cleanup.
- Installed Expo-52-compatible `expo-media-library` via `npx expo install`; package install finished. No audit-fix/force-upgrade performed. Native config/prebuild/permission verification still required before release.
- `tsconfig.json` now has `module: esnext` to support the dynamic import used for nonblocking gallery save after receiving a message.
- Added `secureContent` reason tracking in callAudio.ts; ChatMedia uses it so closing View Once does not inadvertently disable another secure-window reason.
- `chatExport.ts` now refuses export when server chat policy is restricted. Existing export tests must mock the options lookup.
- New `services/groupCallMesh.ts` uses the established WebRTC package with one peer connection per participant, queued ICE, deterministic offerer, reconnection attempts, mic/camera controls and speaking statistics. It has NOT yet been typechecked/tested after creation.
- SocketService now exposes a group-call event subscription and listens for `group-call:event`.

Major implementation still required: actual GroupCallScreen and Root incoming-call/navigation integration; complete the Group Info UI and all pictured options using the real helpers; clear watermark synchronization/filtering on UI; favourite/list filters and starred display; gallery settings/config; invite-link preview/join/deep-link and approval UI; robust locked/background Android incoming-call flow and notification actions. No dummy buttons or false delivery statuses.

Latest checks: backend TypeScript build passed after initial group tools and call routes were created. Mobile typecheck passed after setting module=esnext, before groupCallMesh creation. ALL new work still needs meaningful tests. Earlier completed group/messaging tests are documented elsewhere and must not be claimed to cover these new features.

## Firebase / browser / Render facts

- Owner says they are logged into Firebase in the browser and 2-step verification is enabled. The actual console/project has NOT been read or authenticated by the assistant; no CLI OAuth flow has started yet.
- Both CUA and node_repl/@oai/sky currently fail with Windows CreateProcessWithLogonW error 3. Browser activity was closed. Restart may fix this. Never use undocumented UI automation or extract browser cookies/tokens.
- Neither `mobile-app/google-services.json` nor `mobile-app/android/app/google-services.json` exists. No matching Firebase files were found directly in Downloads. No firebase/gcloud command was installed in PATH when checked.
- Firebase official plugin is now cached at `C:/Users/Sufyan Golden Com/.codex/plugins/cache/openai-curated-remote/firebase/1.2.0/skills/`. On return, read `firebase-basics/SKILL.md` before using its workflow. This path was found in the last read-only command, but the skill has not been read yet. No Firebase deferred tools were available at the pause.
- Render connector IS connected and working. The owner explicitly confirmed workspace `tea-dchu0hgm7kps73aq5c4g`, “My Workspace”, account `abusufyan1.abu@gmail.com`.
- Correct Render service: `srv-dchu6q8m7kps73aqnjkg`, name `voxa-status-app`, live base `https://voxa-status-app.onrender.com`.
- Exact environment KEY NAMES read through the connector: DATABASE_URL, EMAIL_FROM, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, MAILJET_API_KEY, MAILJET_SECRET_KEY, OTP_HMAC_SECRET. No Firebase credentials are configured there. Values were not read or exposed.
- Firebase and Render connections were suggested; do not repeat the Render connection blocker, since it is now connected. Inspect the latest tool state for Firebase after restart. If a new OAuth/Google permission step is required, the owner can perform password/2FA themselves.
- One pending async question asks for Firebase project name/Project ID; owner has not answered it. Do not ask for passwords or private keys in chat. Use secure local configuration/connector methods for credentials, and do not commit them.

## Next steps after the owner returns

1. Re-read this checkpoint and inspect working tree. Re-test browser/runtime once after restart, or use the newly available Firebase plugin instructions/official CLI login flow.
2. Verify correct Firebase project and Android package com.voxa.app, download correct google-services.json and configure server admin credentials securely. Browser login alone is not push activation.
3. Finish group call UI/signaling lifecycle, remaining pictured settings and native background notifications/ringing. Keep genuine pending limitations explicit, particularly missing TURN or FCM configuration.
4. Test local DB/API permissions, own-only clear/no restoration, reports, groups/broadcast delivery, real multi-peer WebRTC behavior, all UI controls and existing features. Do not claim simulated/native-mocked checks as physical phone tests.
5. Commit completed changes, arrange needed Push origin/deploy (Render connector can inspect deployment/env now), then build and verify APK ONLY after Firebase pre-build checks satisfy the owner's requirement. Real locked-phone notification/call tests require connected Android devices or owner participation.
