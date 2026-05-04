-- Migration 004: Add auth_subject_id to doctors and patients
-- Links domain records to OIDC identity

-- Add column to doctors table if not exists
ALTER TABLE IF EXISTS doctors ADD COLUMN auth_subject_id BIGINT UNIQUE REFERENCES auth_subjects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_doctors_auth_subject_id ON doctors(auth_subject_id) WHERE auth_subject_id IS NOT NULL;

-- Add column to patients table if not exists
ALTER TABLE IF EXISTS patients ADD COLUMN auth_subject_id BIGINT UNIQUE REFERENCES auth_subjects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_patients_auth_subject_id ON patients(auth_subject_id) WHERE auth_subject_id IS NOT NULL;

-- Update updated_at timestamp when auth_subject_id changes
-- (Assuming doctors and patients have updated_at column)
-- If not, this can be adjusted based on your actual schema
