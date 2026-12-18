# VOXA 1.0.1 Android test

Build and deploy the tracked backend source on the same commit as the phone app. The root Dockerfile and the one in backend-server both compile source. Keep the existing PostgreSQL database, JWT secrets, OTP HMAC secret and Redis settings. This update uses existing tables and requires the full schema and status migration 002. Do not reset the database.

## Email delivery

For Render Free, add BREVO_API_KEY and EMAIL_FROM to the backend environment. Use a transactional email key and a confirmed sender address. Store both on the server only. Test using a recipient you control and check the provider sending limit. When the API key is absent the server can use the existing TLS SMTP settings on hosts with SMTP egress. No WhatsApp webhook, SMS or Meta credentials are used for sign-in.

After deployment GET /health should report status ok, authentication email-only and emailConfigured true. This checks configuration presence only. Confirm actual delivery with a login on a phone. A sleeping server may need time to start.

## Two phone check

1. Install the same test APK on both devices. Use a different accessible mailbox on each. Existing accounts sign in with a code and any account password or PIN enabled. New accounts also enter a contact number, full name and username.
2. Save the other number in each address book using its international prefix. Open Contacts, grant access and refresh. Select View to check the username before chatting. Phone numbers are self-declared. No phone number can be used to sign in or recover an account.
3. Confirm identity separately and use Add to VOXA contacts to allow the person to be selected for future statuses. Open Status and choose Only share with. Check a text, photo and video from the selected account and a separate excluded account.
4. Reopen the app, check message delivery both ways and test voice and video on different networks. Media relay, push credentials and real email delivery require separate operational checks.

## Checks

Run npm run build, npm run test:auth and npm run test:status in backend-server and npm run typecheck in mobile-app. The tests use a temporary database and intercept outgoing email in memory. They do not touch live user records or send real messages.
