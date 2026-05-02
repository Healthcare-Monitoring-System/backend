-- ============================================================
-- Migration 007: Backfill patient_id in vitals_readings + RLS + trigger
-- Run in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/irtjmdcwfdmigwyedeiu/sql
-- ============================================================

-- ── 1. Backfill patient_id from patient_device_assignments ────────────────
-- Links existing rows that have a device_id but NULL patient_id.
UPDATE vitals_readings vr
SET patient_id = pda.patient_id
FROM patient_device_assignments pda
WHERE vr.device_id = pda.device_id
  AND vr.patient_id IS NULL;

-- ── 2. Trigger: auto-fill patient_id on future INSERTs ────────────────────
CREATE OR REPLACE FUNCTION fill_vitals_patient_id()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.patient_id IS NULL AND NEW.device_id IS NOT NULL THEN
    SELECT patient_id INTO NEW.patient_id
    FROM patient_device_assignments
    WHERE device_id = NEW.device_id
    LIMIT 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fill_vitals_patient_id ON vitals_readings;
CREATE TRIGGER trg_fill_vitals_patient_id
  BEFORE INSERT ON vitals_readings
  FOR EACH ROW EXECUTE FUNCTION fill_vitals_patient_id();

-- ── 3. RLS policy for vitals_readings ────────────────────────────────────
ALTER TABLE vitals_readings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "vitals_readings_select" ON vitals_readings;
CREATE POLICY "vitals_readings_select"
  ON vitals_readings FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "vitals_readings_insert" ON vitals_readings;
CREATE POLICY "vitals_readings_insert"
  ON vitals_readings FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);
