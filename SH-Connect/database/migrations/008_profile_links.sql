ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS links JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(links) = 'array' AND jsonb_array_length(links) <= 5);
