-- ============================================================
-- Migration 002: unified users table + avatar storage
-- Run in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/irtjmdcwfdmigwyedeiu/sql
-- ============================================================

-- ── 1. Unified users table ────────────────────────────────────────────────
-- Single source of truth for identity, role, and avatar.
-- Links to domain tables (doctors / patients) via email.
CREATE TABLE IF NOT EXISTS users (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email        text        NOT NULL UNIQUE,
  display_name text        NOT NULL,
  role         text        NOT NULL CHECK (role IN ('doctor', 'patient', 'admin')),
  avatar_url   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- ── 2. Back-fill from existing tables ────────────────────────────────────
-- Doctors
INSERT INTO users (email, display_name, role, created_at, updated_at)
SELECT email, display_name, 'doctor', created_at, updated_at
FROM   doctors
WHERE  active = true
ON CONFLICT (email) DO NOTHING;

-- Patients (no email column yet; leave blank — admin can fill later)
-- We insert a placeholder so patient profiles can be linked via id
-- INSERT INTO users ... would need email; skip unless patients have emails.

-- ── 3. Avatar_url convenience columns ────────────────────────────────────
-- Keep avatar on the domain tables too so JOINs stay simple.
ALTER TABLE doctors  ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS avatar_url text;

-- ── 4. Supabase Storage bucket for avatars ───────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- ── 5. Storage RLS policies ───────────────────────────────────────────────
DROP POLICY IF EXISTS "avatars_public_read"   ON storage.objects;
DROP POLICY IF EXISTS "avatars_auth_upload"   ON storage.objects;
DROP POLICY IF EXISTS "avatars_auth_update"   ON storage.objects;
DROP POLICY IF EXISTS "avatars_auth_delete"   ON storage.objects;

CREATE POLICY "avatars_public_read"
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (bucket_id = 'avatars');

CREATE POLICY "avatars_auth_upload"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars');

CREATE POLICY "avatars_auth_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars');

CREATE POLICY "avatars_auth_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'avatars');

-- ── 6. RLS on users table ─────────────────────────────────────────────────
ALTER TABLE users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_read"   ON users;
DROP POLICY IF EXISTS "users_update" ON users;

-- Anyone can read user profiles (display name, avatar, role)
CREATE POLICY "users_read"
  ON users FOR SELECT TO anon, authenticated USING (true);

-- Only the row-owner can update (matched by email stored in JWT claims).
-- While using the anon key + mock auth, relax this to authenticated reads:
CREATE POLICY "users_update"
  ON users FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (true);

-- ── 7. Seed admin account ─────────────────────────────────────────────────
-- Update the email/name before running.
INSERT INTO users (email, display_name, role)
VALUES ('admin@test.com', 'Admin User', 'admin')
ON CONFLICT (email) DO NOTHING;

-- ── 8. Helper: updated_at auto-trigger ───────────────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_set_updated_at ON users;
CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
