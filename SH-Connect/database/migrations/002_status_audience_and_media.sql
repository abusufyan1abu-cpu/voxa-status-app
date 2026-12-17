BEGIN;
ALTER TABLE status_updates ADD COLUMN IF NOT EXISTS audience_user_ids UUID[];
ALTER TABLE status_updates ADD COLUMN IF NOT EXISTS status_media_bytes BYTEA;
ALTER TABLE status_updates ADD COLUMN IF NOT EXISTS status_media_mime VARCHAR(32);
COMMIT;
