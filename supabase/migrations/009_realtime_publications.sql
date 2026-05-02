-- ============================================================
-- Migration 009: Enable Supabase Realtime on all monitored tables
-- Run in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/irtjmdcwfdmigwyedeiu/sql
-- ============================================================

-- REPLICA IDENTITY FULL means Supabase sends the complete row in UPDATE/DELETE
-- payloads (not just the primary key). Required for payload.new to have data.

ALTER TABLE devices              REPLICA IDENTITY FULL;
ALTER TABLE vitals_readings      REPLICA IDENTITY FULL;
ALTER TABLE alerts               REPLICA IDENTITY FULL;
ALTER TABLE patients             REPLICA IDENTITY FULL;
ALTER TABLE care_team            REPLICA IDENTITY FULL;

-- Add all tables to the supabase_realtime publication so events are broadcast.
-- "IF NOT EXISTS" style: alter publication to add each table (safe to re-run).
ALTER PUBLICATION supabase_realtime ADD TABLE devices;
ALTER PUBLICATION supabase_realtime ADD TABLE vitals_readings;
ALTER PUBLICATION supabase_realtime ADD TABLE alerts;
ALTER PUBLICATION supabase_realtime ADD TABLE patients;
ALTER PUBLICATION supabase_realtime ADD TABLE care_team;
