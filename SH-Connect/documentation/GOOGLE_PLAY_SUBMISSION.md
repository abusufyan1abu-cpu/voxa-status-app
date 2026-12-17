# Google Play Store Preparation & Data Safety Checklist

- **Package Name**: `com.voxa.app`
- **Monetization Model**: One-time paid app download (no subscriptions, no IAP, no ads).
- **Required Public Web URLs**:
  - Privacy Policy URL (`https://your-domain.com/privacy-policy`)
  - Terms & Conditions URL (`https://your-domain.com/terms`)
  - Account Deletion Web Resource (`https://api.your-domain.com/account-deletion` — already served by `backend-server`)
- **In-App Account Deletion**: Implemented in `SettingsScreen.tsx` -> `DELETE /api/v1/account`.
- **Permissions Disclosure**: `READ_CONTACTS`, `RECORD_AUDIO`, `CAMERA`, `ACCESS_FINE_LOCATION`, `POST_NOTIFICATIONS` — each includes an explicit Android rationale string in `app.json`.
- **UGC Moderation & Safety**: User blocking (`/api/v1/safety/block`), abuse reporting (`/api/v1/safety/report`), owner moderation in `admin-panel`, and broadcast opt-in/unsubscribe consent.
- **Release Gate**: Do not submit to Play Console production until real-device tests and owner sign-off are complete.
