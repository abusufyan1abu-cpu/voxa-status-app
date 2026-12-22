ALTER TABLE groups ADD COLUMN IF NOT EXISTS restricted_chat BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE groups ADD COLUMN IF NOT EXISTS invite_link_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE group_members ADD COLUMN IF NOT EXISTS member_tag VARCHAR(40) NOT NULL DEFAULT '';
ALTER TABLE conversation_user_settings ADD COLUMN IF NOT EXISTS cleared_before TIMESTAMPTZ;
ALTER TABLE conversation_user_settings ADD COLUMN IF NOT EXISTS save_to_photos VARCHAR(10) NOT NULL DEFAULT 'default'
  CHECK (save_to_photos IN ('default','always','never'));
CREATE TABLE IF NOT EXISTS group_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID REFERENCES groups(id) ON DELETE SET NULL,
  group_name VARCHAR(120) NOT NULL,
  reporter_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason VARCHAR(30) NOT NULL,
  detail VARCHAR(2000) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','action_taken','dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW()+INTERVAL '90 days'
);
CREATE TABLE IF NOT EXISTS group_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  caller_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  call_type VARCHAR(10) NOT NULL CHECK(call_type IN ('audio','video')),
  state VARCHAR(10) NOT NULL DEFAULT 'active' CHECK(state IN ('active','ended')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS group_one_active_call ON group_calls(group_id) WHERE state='active';
CREATE TABLE IF NOT EXISTS group_call_participants (
  call_id UUID NOT NULL REFERENCES group_calls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  state VARCHAR(10) NOT NULL CHECK(state IN ('invited','joined','declined','left','missed')),
  joined_at TIMESTAMPTZ,
  left_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  video_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  history_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY(call_id,user_id)
);
CREATE TABLE IF NOT EXISTS group_call_signals (
  id BIGSERIAL PRIMARY KEY,
  call_id UUID NOT NULL REFERENCES group_calls(id) ON DELETE CASCADE,
  from_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW()+INTERVAL '60 seconds'
);
CREATE INDEX IF NOT EXISTS group_call_signal_inbox ON group_call_signals(call_id,to_user_id,id);
CREATE INDEX IF NOT EXISTS auth_sessions_active_device ON auth_sessions(user_id,device_id) WHERE revoked_at IS NULL;
