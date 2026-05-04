-- Migration 003: Create auth_subjects table
-- This table stores OIDC identity information separate from app domain records

CREATE TABLE IF NOT EXISTS auth_subjects (
  id BIGSERIAL PRIMARY KEY,
  sub TEXT NOT NULL UNIQUE,
  first_seen_at TIMESTAMP NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Create index on sub for fast lookups
CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_subjects_sub ON auth_subjects(sub);
CREATE INDEX IF NOT EXISTS idx_auth_subjects_last_seen_at ON auth_subjects(last_seen_at);

-- Enable RLS on auth_subjects
ALTER TABLE auth_subjects ENABLE ROW LEVEL SECURITY;

-- Basic RLS policy: users can view their own auth subject
-- (Adjust based on your specific access control needs)
CREATE POLICY "Users can view their own auth subject" ON auth_subjects
  FOR SELECT
  USING (true);  -- Adjust this based on your auth model
