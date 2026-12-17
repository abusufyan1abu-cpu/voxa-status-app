# VOXA REST API Documentation

Base URL: `${API_BASE_URL}/api/v1`

## Authentication & Registration
- `POST /auth/whatsapp-otp/request` — `{ phoneE164 }` -> Dispatches 6-digit OTP via Meta WhatsApp Business Cloud API. Returns `{ verificationSessionId, expiresInSeconds }` or `503 META_NOT_CONFIGURED`.
- `POST /auth/whatsapp-otp/verify` — `{ verificationSessionId, phoneE164, otpCode }` -> Validates single-use OTP. Logs in existing users or marks phone verified for new registration.
- `POST /auth/email-otp/request` — `{ verificationSessionId, email }` -> Sends 6-digit recovery email verification OTP via SMTP.
- `POST /auth/email-otp/verify` — `{ verificationSessionId, email, otpCode }` -> Marks email verified for the registration session.
- `POST /auth/register` — `{ verificationSessionId, phoneE164, email, fullName, username, bio }` -> Creates account, profile, device, and returns `{ accessToken, refreshToken, deviceId, user }`.
- `POST /auth/refresh` — `{ refreshToken, deviceId }` -> Rotates refresh token and issues a new 15-minute access token.
- `POST /auth/logout` — Revokes device refresh session.
- `DELETE /account` — Permanently deletes the authenticated user account and associated data.

## Contacts, Messaging & Groups (Bearer Token Required)
- `POST /contacts/sync` — `{ hashes: string[] }` -> Matches SHA-256 E.164 hashes against registered accounts without exposing the user directory.
- `GET /conversations` — Lists active direct and group conversations.
- `POST /conversations/direct` — `{ peerUserId }` -> Opens or fetches private 1-to-1 conversation.
- `GET /conversations/:id/messages` — Retrieves ordered conversation history.
- `POST /groups` — `{ name, description, onlyAdminsCanSend, memberIds }` -> Enforces 1,000-member maximum.
- `GET /groups/:groupId/members` — Lists members and roles.
- `POST /groups/:groupId/admins/:userId` / `DELETE /groups/:groupId/admins/:userId` — Admin-only promotion/demotion.
- `POST /groups/:groupId/leave` — Leaves group.

## Broadcasts, Status, Calls, Safety & Media
- `GET /broadcasts/lists` & `POST /broadcasts/lists` — Unlimited broadcast list management.
- `POST /broadcasts/lists/:listId/import` — Deduplicated CSV/Excel contact import and registration match.
- `POST /broadcasts/lists/:listId/send` — Queues private 1-to-1 messages in BullMQ for opted-in recipients.
- `GET /broadcasts/lists/:listId/reports` — Real backend delivery counts and percentages.
- `GET /status`, `POST /status`, `DELETE /status/:id` — 24-hour status updates.
- `GET /calls/ice-credentials` & `GET /calls/history` — Ephemeral Coturn TURN credentials and call logs.
- `POST /safety/block` & `POST /safety/report` — User blocking and abuse reporting.
- `POST /media/upload` — Multipart file upload (up to 50 MB).
