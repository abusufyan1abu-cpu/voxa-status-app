# Server Connection Guide

1. Copy `VOXA/mobile-app/.env.example` to `VOXA/mobile-app/.env`.
2. Update the endpoints for your target environment (Local LAN, Private Tunnel, or Production VPS):
   - `EXPO_PUBLIC_API_BASE_URL=https://api.your-domain.com`
   - `EXPO_PUBLIC_WEBSOCKET_URL=wss://api.your-domain.com`
   - `EXPO_PUBLIC_MEDIA_SERVER_URL=https://api.your-domain.com/media`
   - `EXPO_PUBLIC_STUN_SERVER_URL=stun:turn.your-domain.com:3478`
   - `EXPO_PUBLIC_TURN_SERVER_URL=turn:turn.your-domain.com:3478`
3. Android requires HTTPS/WSS (`cleartextTraffic` disabled in production builds). Use Nginx + Let's Encrypt or a secure HTTPS tunnel during private multi-network testing.
