# Windows Private Testing Server Setup Guide

1. Install **Node.js 22 LTS**, **PostgreSQL 16**, and **Docker Desktop** (for Redis + Coturn) or Memurai/WSL2 Redis.
2. Open PowerShell in `VOXA/database`:
   - Create the `voxa` database in PostgreSQL.
   - Run `psql -U voxa -d voxa -f schema.sql`.
3. Configure `VOXA/backend-server/.env` from `.env.example`:
   - Set `DATABASE_URL`, `REDIS_URL`, `ADMIN_PASSCODE`.
   - Add your Meta WhatsApp Business Cloud API credentials (`META_WABA_ID`, `META_PHONE_NUMBER_ID`, `META_ACCESS_TOKEN`, `META_AUTH_TEMPLATE_NAME`).
   - Add SMTP credentials (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`).
4. Install dependencies and start the server:
   ```powershell
   cd VOXA\backend-server
   npm install
   npm run dev
   ```
5. Expose HTTPS safely for remote Android testing across mobile data / external Wi-Fi using a reverse proxy or Cloudflare Tunnel pointing to `http://127.0.0.1:4000` (never expose PostgreSQL port 5432 publicly).
