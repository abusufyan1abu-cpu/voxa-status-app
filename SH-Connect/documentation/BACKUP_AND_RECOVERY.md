# Backup and Recovery Procedure

## Creating a Verified Backup
```bash
cd VOXA/deployment
DATABASE_URL="postgresql://voxa:PASSWORD@127.0.0.1:5432/voxa" ./backup.sh
```
This exports a PostgreSQL custom dump (`voxa.dump`), compresses `media-storage/uploads` (`media.tar.gz`), and writes `SHA256SUMS`.

## Scheduled Backups (Linux Cron)
Run daily at 02:00 UTC:
```cron
0 2 * * * DATABASE_URL=... /opt/voxa/deployment/backup.sh >> /var/log/voxa-backup.log 2>&1
```

## Disaster Recovery Restoration
1. Verify backup integrity and restore database + media:
   ```bash
   cd VOXA/deployment
   DATABASE_URL="postgresql://voxa:PASSWORD@127.0.0.1:5432/voxa" ./restore.sh ../database/backups/YYYYMMDD_HHMMSS
   ```
2. Restart the Node.js backend service and verify `/health` returns `200 OK`.
3. Never expose the `database/backups/` directory over HTTP or public storage.
