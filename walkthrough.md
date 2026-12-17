# Security Summary

**Reviewed Files**: 19
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Plaintext Message & Broadcast Storage | `SH-Connect/database/schema.sql` | 178, 249 | `messages.body` and `broadcast_campaigns.body` / `message_preview` stored raw plaintext message strings in PostgreSQL. | High | Fixed | Replaced plaintext columns with `ciphertext_envelope JSONB NOT NULL` and `encrypted_payload JSONB NOT NULL`; private keys remain strictly on client devices. |
| Missing Conversation Membership Check (IDOR) | `SH-Connect/backend-server/src/routes/messagingRoutes.ts` | 28, 341–352 | Any authenticated user knowing a conversation UUID could read message history or group member lists without verifying participation. | High | Fixed | Added `isConversationMember()` check enforcing direct-pair or `group_members` participation before returning encrypted history, and added group membership validation on `GET /groups/:groupId/members`. |
| Unchecked Group Socket Relay & Admin Send Rule | `SH-Connect/backend-server/src/socket/socketServer.ts` | 55–111 | Socket `message:send` did not verify group membership, `only_admins_can_send`, or encrypted envelope presence before persisting and broadcasting events. | High | Fixed | Required `ciphertextEnvelope.ciphertextB64`, verified direct/group participation and `only_admins_can_send` admin RBAC before persisting or relaying messages. |
| Push Notification Plaintext Exposure | `SH-Connect/backend-server/src/socket/socketServer.ts`, `SH-Connect/backend-server/src/services/broadcastQueue.ts` | 153 | Push notification payloads could reflect server-side message text to external notification relays. | Medium | Fixed | Changed FCM push alerts to emit a generic `"New encrypted message"` signal so notification content is only decrypted on the target device. |
| Missing Multi-Device Session Inspection & Remote Logout | `SH-Connect/backend-server/src/routes/authRoutes.ts` | 309–369 | Users could not inspect active connected devices or remotely revoke compromised sessions bound to their account. | Medium | Fixed | Added `GET /sessions` and `DELETE /sessions/:deviceId` enforcing strict `user_id` ownership (`WHERE device_id = $1 AND user_id = $2`). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| End-to-End Message Encryption | `SH-Connect/mobile-app/src/crypto/voxaE2eeProtocol.ts` | Implements X25519 X3DH key agreement + Ed25519 signed-prekey verification + HKDF/HMAC Double Ratchet message keys with replay counter protection and AES-256-GCM AEAD. |
| Client-Side Media Encryption | `SH-Connect/mobile-app/src/crypto/voxaE2eeProtocol.ts`, `SH-Connect/mobile-app/src/screens/PersonalChatScreen.tsx` | Encrypts files on-device with random 256-bit AES-GCM keys before upload; only the key, nonce, and SHA-256 ciphertext hash ride inside the E2EE envelope. |
| Safety Number Verification | `src/components/VoxaOverlays.tsx`, `SH-Connect/mobile-app/src/crypto/voxaE2eeProtocol.ts` | Derives a deterministic 60-digit Safety Number from sorted identity public keys via SHA-256 and never marks a contact verified without explicit client computation. |
| Group Sender Key Rotation & Capacity Cap | `SH-Connect/database/schema.sql`, `SH-Connect/backend-server/src/routes/messagingRoutes.ts` | Database trigger enforces a strict 1,000-member group limit, while leaving a group increments `sender_key_epoch` so departed members cannot decrypt future messages. |
| Broadcast Consent & Deduplication | `SH-Connect/backend-server/src/routes/messagingRoutes.ts`, `SH-Connect/backend-server/src/services/broadcastQueue.ts` | Deduplicates recipients at database and list level, validates ownership of broadcast lists, and filters out unsubscribed or blocked recipients before queuing encrypted 1-to-1 deliveries. |
| Argon2id Credentials & Two-Step PIN | `SH-Connect/backend-server/src/services/passwordService.ts`, `SH-Connect/backend-server/src/routes/settingsRoutes.ts` | Hashes passwords and 6-digit Two-Step Verification PINs using Argon2id with attempt rate limiting/lockout and never stores plaintext secrets. |
| Re-Authentication Guard on Account Deletion | `SH-Connect/backend-server/src/routes/settingsRoutes.ts`, `SH-Connect/backend-server/src/routes/authRoutes.ts` | Removed unverified delete bypass and enforced recent OTP/password verification before executing `DELETE /api/v1/settings/account`. |
| Single-Use Short-Lived QR Device Linking | `SH-Connect/backend-server/src/routes/settingsRoutes.ts`, `SH-Connect/database/schema.sql` | Requires authenticated approval of an atomic 90-second single-use challenge containing zero private keys or passwords, and records device authorization history. |
| Privacy Visibility, TURN IP Relay & View-Once | `SH-Connect/backend-server/src/routes/messagingRoutes.ts`, `SH-Connect/backend-server/src/socket/socketServer.ts` | Filters statuses by `status_scope` + exceptions + blocks, filters non-TURN ICE servers when `calls_protect_ip` is enabled, enforces `1× View-Once` single open timestamps, and broadcasts verified `Delete for Everyone` updates. |

---

## PoC Verification

### 1. Conversation History IDOR Guard (`GET /api/v1/conversations/:id/messages`)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Participant Authorization Check |
| Impact | High |
| Affected File | `SH-Connect/backend-server/src/routes/messagingRoutes.ts:341-352` |
| Test Scenario | Authenticated non-participant User C requests `GET /api/v1/conversations/<conv-id>/messages` for a private conversation between User A and User B. |

#### How It Was Fixed
Added `isConversationMember(req.auth!.userId, convIdCheck.data)` before querying the `messages` table.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request with User C's JWT reaches `messagingRouter.get('/conversations/:id/messages')` | UUID syntax validated at line 342 |
| 2 | `isConversationMember(userId, conversationId)` inspects `direct_pair_key` or `group_members` at lines 28–46 | Returns `false` for User C |
| 3 | Route executes lines 349–351 | Returns HTTP `403` (`You are not a participant in this conversation.`) — **Handled Safely** |

#### Conclusion
**Fix Verified** - Non-participants cannot query message rows or ciphertext envelopes from conversations they do not belong to.

---

### 2. Zero Plaintext Relay & Replay Rejection (X3DH + Double Ratchet)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Server Plaintext Exposure & Message Replay |
| Impact | High |
| Affected File | `SH-Connect/mobile-app/src/crypto/voxaE2eeProtocol.ts` & `SH-Connect/backend-server/src/socket/socketServer.ts:55-61` |
| Test Scenario | Executed automated Node cryptographic suite (`node --test SH-Connect/tests/e2ee-security.test.mjs`) transmitting `Quarterly audit signed: DO NOT LEAK TO RELAY` and replaying counter `0`. |

#### How It Was Fixed
All 1-to-1 and broadcast payloads are sealed client-side in AES-256-GCM envelopes using ratcheted per-message keys; the socket handler rejects events lacking `ciphertextEnvelope.ciphertextB64`, and the schema omits plaintext message columns.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Sender verifies peer Ed25519 signed-prekey signature and completes X3DH + HKDF ratchet | Produces unique `msgKey0` and advances `aliceChain` |
| 2 | Message sealed with AES-256-GCM (`iv`, `ciphertextB64`, `tagB64`) | Serialized relay payload contains zero plaintext substring |
| 3 | Recipient decrypts once, advances `bobChain`, and replays `envelope` against advanced chain key | Decryption throws authentication tag mismatch — **Handled Safely** |

#### Conclusion
**Fix Verified** - Relay servers and databases never see plaintext message content and replayed envelopes fail cryptographic verification.
