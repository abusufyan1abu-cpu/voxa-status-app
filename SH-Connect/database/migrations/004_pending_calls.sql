CREATE TABLE IF NOT EXISTS pending_calls (
  call_id VARCHAR(120) PRIMARY KEY,
  caller_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  callee_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  offer JSONB NOT NULL,
  caller_ice JSONB NOT NULL DEFAULT '[]',
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '60 seconds'
);
ALTER TABLE call_history ADD COLUMN IF NOT EXISTS signaling_id VARCHAR(120);
ALTER TABLE call_history ADD COLUMN IF NOT EXISTS answered_at TIMESTAMPTZ;
ALTER TABLE call_history ADD COLUMN IF NOT EXISTS hidden_for UUID[] NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX IF NOT EXISTS call_history_signaling ON call_history(signaling_id);
