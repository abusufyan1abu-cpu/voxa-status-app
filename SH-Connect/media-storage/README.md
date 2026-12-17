# VOXA Media Storage

- **Private Testing Mode**: Uploaded media attachments (images, videos, voice notes, PDF/Excel/Word documents) are written by `backend-server` to `media-storage/uploads/` using randomized UUID filenames (`crypto.randomUUID()`).
- **Production Scaling**: Replace the Multer disk storage adapter with a self-hosted S3-compatible MinIO server or encrypted block volume and update `MEDIA_SERVER_URL`.
- **Backup Rule**: Include `media-storage/uploads/` in scheduled backup runs (`deployment/backup.sh`).
