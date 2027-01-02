-- Local/staging candidate only. Requires separate production approval.
-- Existing plaintext Status rows/tables are not rewritten or deleted.
BEGIN;
CREATE TABLE IF NOT EXISTS status_e2ee_device_keys(
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
 public_bundle JSONB NOT NULL CHECK(jsonb_typeof(public_bundle)='object'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 PRIMARY KEY(user_id,device_id)
);
CREATE TABLE IF NOT EXISTS status_updates_v2(
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
 client_request_id VARCHAR(160) NOT NULL,
 audience_user_ids UUID[] NOT NULL,
 media_type VARCHAR(16) NOT NULL CHECK(media_type IN('text','image','video')),
 encrypted_content TEXT NOT NULL CHECK(length(encrypted_content) BETWEEN 24 AND 20000),
 recipient_envelopes JSONB NOT NULL CHECK(jsonb_typeof(recipient_envelopes)='object'),
 author_public_identity JSONB NOT NULL CHECK(jsonb_typeof(author_public_identity)='object'),
 media_bytes BYTEA,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 expires_at TIMESTAMPTZ NOT NULL DEFAULT(NOW()+INTERVAL '24 hours'),
 UNIQUE(user_id,device_id,client_request_id),
 CHECK((media_type='text' AND media_bytes IS NULL) OR(media_type<>'text' AND octet_length(media_bytes) BETWEEN 17 AND 100000016))
);
CREATE INDEX IF NOT EXISTS status_v2_expires ON status_updates_v2(expires_at);
CREATE TABLE IF NOT EXISTS status_e2ee_intents(
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
 client_request_id VARCHAR(160) NOT NULL,
 audience_fingerprint TEXT NOT NULL,
 audience_user_ids UUID[] NOT NULL,
 recipient_bundles JSONB NOT NULL,
 author_public_identity JSONB NOT NULL,
 media_type VARCHAR(16) NOT NULL CHECK(media_type IN('text','image','video')),
 media_size INTEGER,
 encrypted_packet JSONB,
 completed_at TIMESTAMPTZ,
 published_status_id UUID REFERENCES status_updates_v2(id) ON DELETE SET NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 expires_at TIMESTAMPTZ NOT NULL DEFAULT(NOW()+INTERVAL '15 minutes'),
 PRIMARY KEY(user_id,device_id,client_request_id)
);
CREATE TABLE IF NOT EXISTS status_viewers_v2(
 status_id UUID NOT NULL REFERENCES status_updates_v2(id) ON DELETE CASCADE,
 viewer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 PRIMARY KEY(status_id,viewer_user_id)
);
COMMIT;
