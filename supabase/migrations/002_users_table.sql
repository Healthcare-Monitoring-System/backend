-- ============================================================
-- Migration 002: unified users table (identity + roles + avatars)
--
-- Best-practice approach:
--   • ONE users table = single source of truth for login identity,
--     role, display name, avatar.
--   • doctors / patients keep their domain-specific clinical columns.
--   • users.id is the FK target from doctors and patients.
--   • Supabase Storage bucket "avatars" for profile photos.
--
-- Run this in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/irtjmdcwfdmigwyedeiu/sql
-- ============================================================

-- ── 1. Core users table ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email        text        NOT NULL UNIQUE,
  display_name text        NOT NULL,
  avatar_url   text,
  role         text        NOT NULL DEFAULT 'patient'
                 CHECK (role IN ('doctor', 'patient', 'admin')),
  active       boolean     NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- ── 2. Link doctors → users ───────────────────────────────────────────────
ALTER TABLE doctors
  ADD COLUMN IF NOT EXISTS user_id bigint REFERENCES users(id) ON DELETE SET NULL;

-- Seed users from existing doctor rows so existing data is not orphaned
INSERT INTO users (email, display_name, role, active, created_at)
SELECT
  email,
  COALESCE(display_name, email),
  'doctor',
  active,
  created_at
FROM doctors
ON CONFLICT (email) DO UPDATE
  SET display_name = EXCLUDED.display_name,
      role         = 'doctor';

-- Back-fill doctors.user_id
UPDATE doctors d
SET    user_id = u.id
FROM   users u
WHERE  u.email = d.email
  AND  d.user_id IS NULL;

-- ── 3. Link patients → users ──────────────────────────────────────────────
-- patients table has no email column so we cannot auto-seed.
-- user_id will be populated when a patient account is created via auth.
ALTER TABLE patients
  ADD COLUMN IF NOT EXISTS user_id bigint REFERENCES users(id) ON DELETE SET NULL;

-- ── 4. Seed admin account ─────────────────────────────────────────────────
-- !! Change 'admin@test.com' to your real admin email before running !!
INSERT INTO users (email, display_name, role)
VALUES ('admin@test.com', 'Admin User', 'admin')
ON CONFLICT (email) DO NOTHING;

-- ── 5. Convenience view: look up any user's role by email ─────────────────
CREATE OR REPLACE VIEW user_roles AS
SELECT id, email, display_name, avatar_url, role, active
FROM   users;

-- ── 6. Supabase Storage bucket for avatars ────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  5242880,   -- 5 MB per file
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- Storage RLS (drop-then-create for idempotency)
DROP POLICY IF EXISTS "avatars_read"   ON storage.objects;
DROP POLICY IF EXISTS "avatars_upload" ON storage.objects;
DROP POLICY IF EXISTS "avatars_update" ON storage.objects;
DROP POLICY IF EXISTS "avatars_delete" ON storage.objects;

CREATE POLICY "avatars_read"
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (bucket_id = 'avatars');

CREATE POLICY "avatars_upload"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars');

CREATE POLICY "avatars_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars');

CREATE POLICY "avatars_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'avatars');

-- ── 7. RLS for users table ────────────────────────────────────────────────
ALTER TABLE users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_read_users" ON users;
CREATE POLICY "anon_read_users"
  ON users FOR SELECT TO anon, authenticated USING (true);

-- Only the service role (backend) may insert / update users
DROP POLICY IF EXISTS "service_write_users" ON users;
CREATE POLICY "service_write_users"
  ON users FOR ALL TO service_role USING (true) WITH CHECK (true);
