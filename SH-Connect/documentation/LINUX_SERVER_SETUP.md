# Linux Production / VPS Server Setup Guide

1. Provision an Ubuntu 24.04 VPS with Node.js 22 LTS, PostgreSQL 16, Redis 7, Nginx, Certbot, and Coturn.
2. Start PostgreSQL, Redis, and Coturn via `VOXA/deployment/docker-compose.yml` or native packages:
   ```bash
   cd VOXA/deployment
   POSTGRES_PASSWORD=strong_password docker compose up -d
   ```
3. Configure `VOXA/backend-server/.env` from `.env.example`.
4. Build and run the backend:
   ```bash
   cd VOXA/backend-server
   npm install
   npm run build
   npm start
   ```
5. Configure Nginx using `VOXA/deployment/nginx.conf` and issue TLS certificates with `certbot --nginx`.
6. Keep PostgreSQL (`5432`) and Redis (`6379`) bound strictly to `127.0.0.1` and blocked in `ufw`.
