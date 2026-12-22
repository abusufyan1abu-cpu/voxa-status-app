# VOXA continuation checkpoint

**ACTIVE RESTART PAUSE:** The owner asked to stop temporarily while they restart Windows. Read `VOXA-RESTART-CHECKPOINT.md` FIRST after they return. It records the current unfinished work and supersedes the old build pause below: the owner now authorizes APK building AFTER completing the pictured group features and verifying Firebase/background notifications. No new APK has been built. Do not resume until the owner returns.

The owner paused the large requirements batch to package the changes prepared so far. Their latest request is to build the APK, show its exact address and identify any required Push origin or Fetch action. Final completion of the 180 requirements has not been claimed.

## Active source and build

- Work from this repository and its SH-Connect Android project.
- Current source version is 1.0.7 with Android versionCode 8. The owner explicitly stopped APK building to review further changes first. The running build was interrupted; do NOT resume building, install, or represent a 1.0.7 APK as ready until the owner requests it.
- Component-level interaction checks passed for main Settings Groups/Broadcasts links, visible Back/history/fallback, all seven Settings categories, nested privacy/timer/device navigation and Android Back callbacks. Top-tab order, selected state, navigation callbacks/event cancellation and full-history configuration also passed. These checks used the real TSX components with mocked platform/navigation dependencies in `../.voxa-ui-check/check.cjs`; they are not physical-device or real-backend verification. Mobile TypeScript check passed.
- Version 1.0.6 APK was exported and emulator installation/cold launch passed. Its deployed backend was corrected in commit 932d5a3 to include and correctly locate database migrations; the new live health response is healthy. A real email OTP request succeeded but the disposable mailbox did not receive the code, so production OTP sign-in was not signed off.
- The previously exported 1.0.5 APK predates this batch.
- Standard Android builds must apply plugins/withVoxaCallControls.js. Its tracked Kotlin source is in mobile-app/native/android.
- The package contains original VOXA artwork and six original vector stickers.
- react-native-webview 13.12.5 matches Expo 52 and supports the new interactive location picker.

## Owner decisions

- Latest UI instruction overrides the earlier bottom-navigation layout: put Chats, Calls, Status and Settings at the TOP immediately beneath the VOXA name.
- Groups and Broadcasts must be directly visible on the MAIN Settings page, not hidden inside Other Settings. Keep their existing real list/detail/create behavior.
- Settings needs a visible Back button; Android Back and on-screen Back must follow the prior page, including nested Settings history.
- Status composer follows the owner's latest three screenshot references: compact camera/text actions beside own status, full media preview, bottom caption pill and audience/send controls; centered text entry with automatic keyboard focus and selectable background colors. Preserve actual audience enforcement. Do not add nonfunctional reference toolbar icons. APK building remains paused until requested.
- Latest Settings reference uses a plain profile-and-list layout, with Back and functional settings search. Preserve working categories and direct Groups/Broadcasts management access. The subsequent owner request adds Settings access to the home overflow menu: its current entries are New group, New broadcast and Settings. Created groups and broadcasts must appear together with direct chats in the main Chats list and open their own existing detail screens.
- The latest own-profile reference has a large circular photo with Edit, then Name, About, Phone and Links. Keep existing username editing and private recovery email available. Phone entry/verification logic is unchanged; the profile number remains read-only. No APK build/install is authorized yet.
- Latest group reference: tapping the group name/avatar opens a hero-style group information page with Members, Media and Settings tabs. The owner also asks to check actual group and broadcast messaging. APK building/installation remains paused.
- Defer Firebase until the other work is reviewed.
- Firebase setup was not confirmed. Google sign-in failed even after the owner completed two-step verification.
- The owner explicitly approved OpenStreetMap for displaying the selected/current map area.
- The owner explicitly selected seven days for undelivered encrypted server copies.
- Contact numbers continue to follow the existing confirmed-contact visibility condition.
- Build the prepared changes now. Continue the remaining requirements in the next session.

## Source changes prepared

- Four main tabs at the top under the VOXA brand, with selected-tab styling; groups/broadcasts remain directly accessible in main Settings. Settings now has profile/bio, plain icon rows with descriptions and functional search, following the latest reference.
- Unified home Chats shows direct/group conversations and actual broadcast lists; the overflow menu has two creation actions plus a Settings shortcut. Broadcast metadata cache is account-scoped, preserves offline visibility, and follows successful rename/delete. Existing broadcast history supplies its local last-message preview. Group creation refreshes real conversation records before returning.
- Own profile now uses a large editable photo and separate field editors for name, about, username and up to five website links; private email and read-only phone remain present. Photo choose/remove and link-open actions are functional. Profile links require backend migration `008_profile_links` and updated profile routes, which are prepared locally and have NOT been deployed. The final release must push/deploy these server changes before signing off link saving. The client checks the server's linksSaved acknowledgement and rejects an old server silently ignoring links. Profile PATCH is transactional and handles username conflicts without partial changes.
- Group Info now has a large photo/name/description, three sticky tabs, actual members/admin management, member search/history, embedded shared content, theme/wallpaper, biometric chat lock, disappearing timer, similar-group creation, Android text export excluding View Once/deleted content, and confirmed leave/delete. Notifications explicitly opens global Android controls, not a per-group mute setting. Share info shares only the group name/description, not a join link. Existing admin/member permission checks remain enforced.
- Added authenticated group-events reading and event records for group creation, direct member adds and admin changes. These backend changes have NOT been deployed. Group chat header now refreshes the actual group photo/name; its profile tap opens Group Info. Direct-contact call/security controls are hidden for groups, because group calling is still not implemented.
- Admin-only groups now hide the member composer and guard send actions. Explicit server rejection changes an outgoing message to Failed with a real retry action; a network timeout remains queued. Group retry keeps the original client message ID and prepares envelopes for current members. Delivery-status updates preserve Sent/Delivered/Read from late backward failures.
- Contacts plus menu, contact pictures, profile editing and contact-sharing actions.
- Persistent three-chat pin limit, day-aware timestamps and active status rings.
- Status avatar/add controls, viewed rings and bottom media caption field.
- Bubble inputs, per-chat wallpaper choices, local biometric chat lock and shared-content categories.
- Camera, gallery, voice, document, contact, sticker and map sharing controls.
- Temporary encrypted media upload/download, inline image previews and video playback.
- Per-recipient, token-limited View Once download and local consumed-state persistence.
- Broadcast delivery through transactional private messages without a mandatory Redis worker.
- Broadcast retries retain stable message IDs. Larger lists are split into requests of at most 256 recipients and approximately 512 KB.
- Real delivery/read events, durable local receipt updates and pending-inbox synchronization.
- Stored-profile restoration and a reconnect screen protect saved sign-in during temporary outages.
- Native Android audio routing, audio-only proximity control and an ongoing-call foreground service.
- Expiring presence heartbeat, pending call offers and caller-specific history clearing.
- Group information editing, administrator/member management, permissions, owner transfer on exit and deletion.
- Group messages use separate envelopes for the existing peer sessions. Physical group delivery needs verification.
- Server cleanup removes expired data, delivered encrypted copies after a grace period and undelivered encrypted copies after the approved seven days.

## Checks and limits

Latest group/messaging checks passed:
- `../.voxa-ui-check/group-check.cjs`: group tabs, member/add/manage routes, permissions, history, theme, biometric-lock callback, timer, similar group, leave confirmation and actual export formatting/destination calls.
- `../.voxa-ui-check/group-chat-check.cjs`: group header/avatar information route, search return action, admin send, member restriction and retry with stable message ID.
- `../.voxa-ui-check/messaging-check.cjs`: existing unmodified cryptographic routines and actual mobile preparation/decoding code round-trip three newly generated local test identities through group send/reply, direct-after-group and private broadcast. The transport in this client harness is mocked. Successful/failed/timed-out socket acknowledgements were checked separately; no private user keys/messages were used or logged.
- Expanded backend integration suite uses a real local Socket.IO server and disposable Postgres-compatible database: group recipient socket delivery, Delivered/Read receipts, recipient-specific history, nonmember/admin-only rejection, incomplete-recipient rejection, stable-ID deduplication and owner-only groups. Broadcast delivery reaches 2/5/10 connected test recipient sockets, uses separate private conversations, and repeated dispatch does not duplicate database records. Opaque envelope fixtures test server transport rather than phone encryption.
- Earlier navigation, status, home and profile component checks passed again. Mobile typecheck and backend TypeScript build passed.
These results are NOT deployed-Render delivery or physical two-phone verification. No new APK has been built, installed or sent. Final release still requires owner-requested APK building plus source Push/deployment and real-phone tests.

The group reference is a layout/implemented-controls checkpoint, not completion of every pictured WhatsApp feature. Group audio/video calling, status shortcut, join-link sharing/opening, member tags, starred/favourites/lists, Save to Photos, per-group notification mute, Restricted Chat, Clear Chat, Report Group and storage cleanup remain unimplemented/unverified; no dummy buttons for those were shipped.

Profile interaction checks in `../.voxa-ui-check/profile-check.cjs` passed for field editing/validation/cancel, photo choose/remove, link editing/opening, save failures and old-server acknowledgement. These use mocked native/network dependencies. The real local database/API integration suite passed migration from an existing profile table without links, repeat application, owner-isolated link persistence/clearing, unsafe/invalid/too-many URL rejection, unchanged phone/email and atomic username-conflict handling. Mobile typecheck and backend TypeScript build passed. No live deployment, physical-device profile check or APK build/install was performed.

The component interaction checks in `../.voxa-ui-check/home-check.cjs` passed for unified direct/group/broadcast display, correct detail routes, pinned ordering, broadcast preview, search, offline metadata cache, online removal of stale groups, the two-action home menu, group creation/cache refresh, contact-first broadcast creation, and rename/delete cache updates. `check.cjs` also passed for Settings search/profile routing and earlier Back/tab-history behavior. Tests use mocked native/navigation/network dependencies and do not establish physical-device appearance or real multi-phone delivery. Mobile typecheck passed; the owner still forbids APK building/installation at this checkpoint.

Status editor component interaction checks passed in `../.voxa-ui-check/status-check.cjs`: autofocus configuration and keyboard avoidance, empty-text guard, background/API payload, photo caption retention through audience changes, multipart file/audience payload, camera permission handling, video-mode selection and editor Back. These use mocked platform/picker/network dependencies and are not physical keyboard/layout or live delivery tests. Mobile typecheck and the backend status text/photo/video audience-and-media integration test passed. No new APK was built or installed for these changes.

Local regression tests cover email/session flows, contacts, privacy, status, groups, QR linking, WebSocket transport and receipts. Broadcast cases cover 2, 5 and 10 database recipients, duplicate prevention and authorization. These are local regression tests with opaque encrypted transport fixtures.

Physical Android devices have not been connected through ADB. Neither physical camera/sensor behavior nor real cross-network calling has been signed off. Render deployment and deployed-server broadcast tests must be recorded separately.

The native Android call module compiled successfully before the final APK build. The final APK needs its package ID, version, signing certificate and included native libraries verified.

## Remaining work

- Firebase Android configuration, server service credentials, lock-screen incoming-call notification and real closed-app push tests.
- Reliable TURN access and real network recovery tests.
- Group audio/video calling, ongoing-call participant management and actual multi-phone testing.
- Group invitation opening/joining and membership approval UI. The unverified invitation-link button was withheld from this release.
- Edit, forward, reactions, starred messages, shared message pinning and Delete for Me.
- Optional live location and a dedicated dialer.
- Per-recipient broadcast delivery details, recovery of server-rejected recipients and large-list stress testing.
- Broader account-isolation and privacy verification across multiple devices.
- Finish the individual review in VOXA-REQUIREMENTS.md. Keep every item open until the required successful Android test exists.

## Tool and deployment blockers

The default Windows tool process and both computer-control runtimes fail with CreateProcessWithLogonW error 3. Approved scoped PowerShell commands work. Do not substitute unobserved clicks or claim a WhatsApp transfer.

Git CLI currently uses the GitHub identity sufyan143abu, which lacks write permission to abusufyan1abu-cpu/voxa-status-app. Selecting the owner identity found no saved CLI credential. GitHub Desktop previously used the correct account. A source commit must be created before asking the owner to click Push origin.

APK installation on the owner's physical phone cannot be claimed without a connected device or the owner's confirmation.
> Current work supersedes historical instructions below: read VOXA-CURRENT-CHECKPOINT.md (22 December2026). The owner returned, approved Firebase completion, APK release and applicable traffic/security protections.
