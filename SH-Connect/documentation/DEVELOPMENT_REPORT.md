# VOXA — Phase 1–6 Engineering & Security Report

## 1. Completed Application Features
- **VOXA Branding & Clean Header Architecture**: White/dark adaptive header displaying the VOXA logo on the left, `+` action button on the opposite line (opening searchable all-contacts chat/group/broadcast creation), and the active page title directly beneath the logo.
- **Separated 6-Tab Bottom Navigation**: `Chats` (personal 1-to-1 chats only) | `Status` | `Broadcasts` | `Groups` (group chats only, up to 1,000 members) | `Calls` | `Settings` (`RootNavigator.tsx` & `src/App.tsx`).
- **Broadcasts Tab & `Settings > Broadcasts`**:
  - Streamlined creation flow: tap `New Broadcast` -> select registered eligible contacts (search + `Select All` + zero commercial recipient cap) -> enter broadcast name -> open broadcast messaging directly.
  - Supports text, photos, videos, voice messages, PDFs, and documents with individual 1-to-1 private delivery and Broadcast Information management.
- **Complete 12-Item Settings Hierarchy**: `User Profile`, `Account` (unique username check, phone change verification preserving history, recovery email, Argon2id password, 6-digit Two-Step Verification PIN, Passkeys via Credential Manager/WebAuthn, re-authenticated Delete Account), `Privacy` (click-through `Last Seen & Online` -> `Status` -> `Profile Photo` -> `About` -> `Groups` -> `Calls` -> `Read Receipts` -> `Blocked Contacts` -> `Default Message Timer` + Apply to Existing confirmation -> `App Lock` -> `Advanced Privacy`), `Linked Devices` (biometric-gated short-lived single-use QR pairing & session logout), `Chats` (themes, wallpapers, font size, Keep Archived, Export, Clear All, and client-side PBKDF2 + AES-256-GCM `.voxabak` Encrypted Backup/Restore), `Notifications` (Personal, Group, Broadcast, Calls, Status), `Broadcasts`, `Storage & Data`, `Appearance`, `Help & Support`, `About VOXA`, and `Logout`.
- **Messaging Enhancements**: `1× View-Once` Photo/Video/Voice messages, `Delete for Everyone` / `Delete for Me`, manual per-chat `Disappearing Messages` (`Off`, `24h`, `7d`, `30d`, `90d`), `Locked Chats`, `Archived Chats`, and full Personal & Group Chat Info screens.
- **Zero Sample Data**: `INITIAL_* = []` across contacts, chats, calls, statuses, and broadcasts.
- **End-to-End Encryption & 39-Table PostgreSQL Schema**:
  - X25519 X3DH + Double Ratchet + AES-256-GCM AEAD + client-side encrypted attachments (`voxaE2eeProtocol.ts`).
  - 39 PostgreSQL tables (`SH-Connect/database/schema.sql`), Argon2id credential hashing (`passwordService.ts`), WebAuthn passkeys, QR challenge linking, privacy/notification tables, and 1,000-member group limit trigger.

## 2. Partially Completed / Real-Device QA Items
- **Android Hardware Credential Manager & Biometric Camera QR Scanner**: Web preview implements WebAuthn when permitted by browser context and displays single-use pairing payloads; native Android APK build wires `expo-local-authentication`, Android Credential Manager passkeys, and native camera QR scanning.
- **Native Voice Recording & Video Transcoding**: Encrypted attachment upload and AES-256-GCM media sealing are wired; microphone AAC waveform encoding and hardware video compression require Phase 5 physical Android device QA.
- **WebRTC TURN/ICE Relay Traversal**: `calls_protect_ip` restricts ICE candidates to TURN relays; symmetric-NAT call traversal requires deploying Coturn with a public IP.

## 3. Pending External Provisioning (Owner Action Required)
- **PostgreSQL 16 + Redis 7**: Provision via `SH-Connect/deployment/docker-compose.yml` and apply `SH-Connect/database/schema.sql`.
- **Meta WhatsApp Business Cloud API**: Supply `META_WABA_ID`, `META_PHONE_NUMBER_ID`, `META_ACCESS_TOKEN`, `META_AUTH_TEMPLATE_NAME`, `META_WEBHOOK_VERIFY_TOKEN`.
- **SMTP Email Verification**: Supply `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.
- **Firebase Cloud Messaging**: Supply `FIREBASE_SERVICE_ACCOUNT_PATH` and `google-services.json` (wake-up notifications only).
- **Coturn STUN/TURN Secret**: Set `TURN_SHARED_SECRET`.

## 4. Security Summary
- Zero plaintext message bodies, broadcast previews, passwords, or backup decryption keys stored on the backend server.
- Argon2id password/PIN hashing, re-authentication guard before `DELETE /api/v1/settings/account`, atomic single-use QR challenges, strict membership/block/privacy validation, and `Protect IP` TURN enforcement.
- Full audit summary and PoC traces documented in `walkthrough.md`.

## 5. Automated Verification & Export
- **Tests**: Run `node --test SH-Connect/tests/integration-and-load.test.mjs SH-Connect/tests/e2ee-security.test.mjs`.
- **Project Export**: Export the complete `SH-Connect/` archive from `/api/export-archive`.
