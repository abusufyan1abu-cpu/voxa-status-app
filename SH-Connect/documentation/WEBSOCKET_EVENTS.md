# VOXA WebSocket Events (Socket.IO)

Connection URL: `${WEBSOCKET_URL}`
Handshake Auth: `{ auth: { token: "<JWT Access Token>", deviceId: "<Device UUID>" } }`

## Client -> Server Events
- `message:send` (`{ clientTempId, conversationId, type, body, replyToMessageId }`, ack) — Persists deduplicated message by `(sender_id, client_temp_id)` and dispatches to conversation recipients.
- `message:delivered` (`{ messageId }`) — Marks message delivered in `message_delivery_receipts`.
- `message:read` (`{ messageId }`) — Marks message read in `message_delivery_receipts`.
- `typing:update` (`{ conversationId, isTyping }`) — Broadcasts ephemeral typing state.
- `call:signal` (`{ type: 'offer' | 'answer' | 'ice-candidate' | 'hangup', callId, targetUserId, sdp?, candidate? }`) — Relays WebRTC SDP offers/answers and ICE candidates.

## Server -> Client Events
- `message:new` (`ChatMessage`) — Real-time incoming message for personal, group, or private broadcast delivery.
- `message:status` (`{ messageId, clientTempId, status }`) — Delivery/read state update.
- `typing:update` (`{ conversationId, userId, isTyping }`) — Remote participant typing indicator.
- `call:signal` (`{ type, callId, fromUserId, sdp?, candidate? }`) — Incoming WebRTC signaling payload.
