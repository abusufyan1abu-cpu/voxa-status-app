# Deploy VOXA from GitHub

Keep the project in a private GitHub repository. Upload the contents of the project directory, including the hidden `.github` directory, to the repository root. The **VOXA backend** workflow tests the Status API, then publishes a container image to GitHub Container Registry. Use the image tag matching the tested commit.

## New server

1. Point an API domain at a Linux host with Docker Compose. Allow inbound TCP ports 80 and 443 so Caddy can enable HTTPS. PostgreSQL and Redis stay on the private Docker network.
2. Check out the same commit on the host and open `SH-Connect/deployment`. Copy `.env.example` to `.env` and `backend.env.example` to `.env.backend`. Set the domain, the pinned container image, and a unique PostgreSQL hex password. Fill in the authentication secrets, Meta OTP and SMTP settings on the host. Keep these files out of Git.
3. If the container image is private, authenticate Docker to `ghcr.io` with package read access.
4. Run `docker compose -f compose.production.yml up -d`. Compose initializes a new database and applies the Status migration before it starts the backend. Check `docker compose -f compose.production.yml ps -a` and `https://<api-domain>/health`.

## Existing database

Confirm the active database and back it up with `pg_dump` before updating. On an established Compose installation, run the `migrate` service against the existing stack and confirm success before starting the updated backend. On a separately hosted PostgreSQL database, apply `../database/migrations/002_status_audience_and_media.sql` directly with `psql -v ON_ERROR_STOP=1 -f` against that database, then update its existing backend deployment. Keep the current database volumes and login secrets. The migration is transactional and can be run again safely.

## Android phone test

Run **VOXA Android test APK** from GitHub Actions and pass the running HTTPS API origin. The workflow builds a sideloadable APK with the JavaScript bundle and server address included. Download the APK from the run's artifact. The APK uses a test signing key. Use your own release signing key for distribution.

Log into a sender and two different contact accounts. On the sender, use **Status → +** to post **Text**, **Photo** and **Video**. Before posting each one, use **Share With → Only Share With** and select one of the contacts. Verify that the selected contact can open every status, and the other contact cannot see a status in the list or fetch its media. Try a second post using **My Contacts Except**. Use the device's gallery for the photo and video tests. Real account registration requires working OTP configuration. Firebase and TURN must be configured for push notifications and reliable calling over external networks.
