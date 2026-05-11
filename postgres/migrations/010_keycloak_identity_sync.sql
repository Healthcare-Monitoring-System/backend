-- ============================================================
-- Migration 010: long-term Keycloak identity sync
--
-- Keycloak remains the source of truth for auth and identity claims.
-- The app users table keeps a local synced cache for relationships,
-- dashboards, audit logs, and profile linking.
-- ============================================================

BEGIN;

-- Restore/keep identity cache columns without dropping existing data.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_name text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS keycloak_sub text;

-- Backfill only rows that need safe values so NOT NULL can be restored.
-- These placeholders are intentionally stable and unique per local row.
UPDATE users
SET email = 'local-user-' || id::text || '@placeholder.invalid'
WHERE email IS NULL OR btrim(email) = '';

UPDATE users
SET first_name = 'Unknown'
WHERE first_name IS NULL OR btrim(first_name) = '';

UPDATE users
SET last_name = 'User'
WHERE last_name IS NULL OR btrim(last_name) = '';

ALTER TABLE users ALTER COLUMN email SET NOT NULL;
ALTER TABLE users ALTER COLUMN first_name SET NOT NULL;
ALTER TABLE users ALTER COLUMN last_name SET NOT NULL;

-- Preserve existing unique constraints when present; recreate if missing.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'users'::regclass
      AND contype = 'u'
      AND conname = 'users_email_key'
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE (email);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'users'::regclass
      AND contype = 'u'
      AND conname = 'users_keycloak_sub_key'
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_keycloak_sub_key UNIQUE (keycloak_sub);
  END IF;
END $$;

COMMIT;
