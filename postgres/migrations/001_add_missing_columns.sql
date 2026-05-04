-- ============================================================
-- Migration: add missing columns
-- Run this in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/irtjmdcwfdmigwyedeiu/sql
--
-- ============================================================

-- â”€â”€ patients: contact number â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
ALTER TABLE patients
  ADD COLUMN IF NOT EXISTS contact_number text;

-- â”€â”€ devices: battery level, type, and connection status â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
ALTER TABLE devices
  ADD COLUMN IF NOT EXISTS battery_level      smallint CHECK (battery_level BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS device_type        text NOT NULL DEFAULT 'multi_sensor',
  ADD COLUMN IF NOT EXISTS connection_status  text NOT NULL DEFAULT 'disconnected';

-- â”€â”€ indexes: speed up common queries â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
CREATE INDEX IF NOT EXISTS vitals_readings_patient_ts
  ON vitals_readings (patient_id, ts DESC);

CREATE INDEX IF NOT EXISTS alerts_patient_ts
  ON alerts (patient_id, ts DESC);

-- â”€â”€ RLS policies: allow anon/authenticated reads â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
ALTER TABLE patients                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctors                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE devices                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE care_team                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_device_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE vitals_readings            ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerts                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events               ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinician_notes            ENABLE ROW LEVEL SECURITY;

-- Drop existing policies first so re-running is idempotent
DROP POLICY IF EXISTS "anon_read_patients"      ON patients;
DROP POLICY IF EXISTS "anon_read_doctors"       ON doctors;
DROP POLICY IF EXISTS "anon_read_devices"       ON devices;
DROP POLICY IF EXISTS "anon_read_care_team"     ON care_team;
DROP POLICY IF EXISTS "anon_read_pda"           ON patient_device_assignments;
DROP POLICY IF EXISTS "anon_read_vitals"        ON vitals_readings;
DROP POLICY IF EXISTS "anon_read_alerts"        ON alerts;
DROP POLICY IF EXISTS "anon_read_audit_events"  ON audit_events;
DROP POLICY IF EXISTS "anon_read_clinician_notes" ON clinician_notes;

CREATE POLICY "anon_read_patients"
  ON patients FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "anon_read_doctors"
  ON doctors FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "anon_read_devices"
  ON devices FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "anon_read_care_team"
  ON care_team FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "anon_read_pda"
  ON patient_device_assignments FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "anon_read_vitals"
  ON vitals_readings FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "anon_read_alerts"
  ON alerts FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "anon_read_audit_events"
  ON audit_events FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "anon_read_clinician_notes"
  ON clinician_notes FOR SELECT TO anon, authenticated USING (true);
