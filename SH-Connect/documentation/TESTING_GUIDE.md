# VOXA Testing Guide

## 1. Automated Schema & Security Checks
```bash
node --test VOXA/tests/integration-and-load.test.mjs
```

## 2. Real-Device Android Testing Checklist
Test on at least 2 physical Android devices across separate Wi-Fi and mobile data networks:
- Real WhatsApp OTP delivery via Meta Cloud API & 60s resend countdown
- Email OTP verification via SMTP
- Duplicate phone E.164 prevention
- Contact sync with permission granted and permission denied fallback
- 1-to-1 text, media, document, location, edit, reply, delete-for-everyone
- Offline outbox queuing and reconnect deduplication
- WebRTC Audio & Video calling across different ISPs (validating Coturn TURN relay)
- 24-hour Status creation, viewing, and automatic expiration
- Group creation, 1,000-member backend enforcement, and admin-only send restrictions
- Broadcast CSV/Excel import, duplicate detection, consent enforcement, and delivery reports
- FCM push notifications (foreground, background, closed)
- Account blocking, reporting, and permanent account deletion
