-- ============================================================
-- Migration 006: RLS policies for care_team, users, and avatars storage
-- Run in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/irtjmdcwfdmigwyedeiu/sql
-- ============================================================

-- ── care_team ─────────────────────────────────────────────────────────────
ALTER TABLE care_team ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "care_team_select" ON care_team;
CREATE POLICY "care_team_select"
  ON care_team FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "care_team_insert" ON care_team;
CREATE POLICY "care_team_insert"
  ON care_team FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "care_team_delete" ON care_team;
CREATE POLICY "care_team_delete"
  ON care_team FOR DELETE
  TO anon, authenticated
  USING (true);

-- ── users ─────────────────────────────────────────────────────────────────
ALTER TABLE users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_select" ON users;
CREATE POLICY "users_select"
  ON users FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "users_insert" ON users;
CREATE POLICY "users_insert"
  ON users FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "users_update" ON users;
CREATE POLICY "users_update"
  ON users FOR UPDATE
  TO anon, authenticated
  USING (true);

-- ── doctors ───────────────────────────────────────────────────────────────
ALTER TABLE doctors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "doctors_select" ON doctors;
CREATE POLICY "doctors_select"
  ON doctors FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "doctors_insert" ON doctors;
CREATE POLICY "doctors_insert"
  ON doctors FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "doctors_update" ON doctors;
CREATE POLICY "doctors_update"
  ON doctors FOR UPDATE
  TO anon, authenticated
  USING (true);

-- ── patients ──────────────────────────────────────────────────────────────
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "patients_select" ON patients;
CREATE POLICY "patients_select"
  ON patients FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "patients_insert" ON patients;
CREATE POLICY "patients_insert"
  ON patients FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "patients_update" ON patients;
CREATE POLICY "patients_update"
  ON patients FOR UPDATE
  TO anon, authenticated
  USING (true);

-- ── devices ───────────────────────────────────────────────────────────────
ALTER TABLE devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "devices_select" ON devices;
CREATE POLICY "devices_select"
  ON devices FOR SELECT
  TO anon, authenticated
  USING (true);

-- ── patient_device_assignments ────────────────────────────────────────────
ALTER TABLE patient_device_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pda_select" ON patient_device_assignments;
CREATE POLICY "pda_select"
  ON patient_device_assignments FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "pda_insert" ON patient_device_assignments;
CREATE POLICY "pda_insert"
  ON patient_device_assignments FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- ── alerts (read-only for anon) ───────────────────────────────────────────
ALTER TABLE alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "alerts_select" ON alerts;
CREATE POLICY "alerts_select"
  ON alerts FOR SELECT
  TO anon, authenticated
  USING (true);

-- ── avatars Storage bucket ────────────────────────────────────────────────
-- Create bucket if it doesn't exist yet (safe to re-run)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
  SET public             = true,
      file_size_limit    = 5242880,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

DROP POLICY IF EXISTS "avatars_read"   ON storage.objects;
DROP POLICY IF EXISTS "avatars_upload" ON storage.objects;
DROP POLICY IF EXISTS "avatars_update" ON storage.objects;
DROP POLICY IF EXISTS "avatars_delete" ON storage.objects;

CREATE POLICY "avatars_read"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'avatars');

CREATE POLICY "avatars_upload"
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (bucket_id = 'avatars');

CREATE POLICY "avatars_update"
  ON storage.objects FOR UPDATE
  TO anon, authenticated
  USING (bucket_id = 'avatars');

CREATE POLICY "avatars_delete"
  ON storage.objects FOR DELETE
  TO anon, authenticated
  USING (bucket_id = 'avatars');
