-- ============================================================
-- Realtime Test Commands
-- Run individual blocks in Supabase SQL Editor to test live UI updates.
-- Keep the patient monitoring page open while running these.
-- ============================================================

-- ── CHECK: What patient is assigned to DEV001? ────────────────────────────
SELECT d.device_id, d.connection_status, pda.patient_id, p.full_name
FROM   devices d
LEFT   JOIN patient_device_assignments pda ON pda.device_id = d.device_id AND pda.valid_to IS NULL
LEFT   JOIN patients p ON p.id = pda.patient_id
WHERE  d.device_id = 'DEV001';

-- ============================================================
-- TEST 1: Insert a new vital reading → should appear in real-time chart
-- (run this while the monitoring page is open)
-- ============================================================
INSERT INTO vitals_readings (device_id, ts, pulse, blood_oxygen, temperature, is_falling, is_moving, contact_on)
VALUES (
  'DEV001',
  now(),
  78,      -- heart rate bpm
  98.2,    -- blood oxygen %
  36.7,    -- temperature °C
  false,
  false,
  true
);
-- The trigger will auto-fill patient_id from patient_device_assignments.
-- SocketProvider listens for INSERT on vitals_readings → updates the chart live.

-- ── Run multiple readings to see a trend ─────────────────────────────────
INSERT INTO vitals_readings (device_id, ts, pulse, blood_oxygen, temperature, is_falling, is_moving, contact_on)
VALUES
  ('DEV001', now() - interval '5 minutes',  72, 97.5, 36.6, false, false, true),
  ('DEV001', now() - interval '4 minutes',  74, 97.8, 36.7, false, true,  true),
  ('DEV001', now() - interval '3 minutes',  80, 96.9, 36.9, false, true,  true),
  ('DEV001', now() - interval '2 minutes',  88, 95.5, 37.1, false, false, true),
  ('DEV001', now() - interval '1 minute',   76, 97.2, 36.8, false, false, true),
  ('DEV001', now(),                          73, 97.6, 36.7, false, false, true);

-- ============================================================
-- TEST 2: Disconnect the device → UI should show "Device Disconnected"
-- ============================================================
UPDATE devices SET connection_status = 'disconnected' WHERE device_id = 'DEV001';

-- ============================================================
-- TEST 3: Reconnect the device → UI should show vitals again
-- ============================================================
UPDATE devices SET connection_status = 'connected' WHERE device_id = 'DEV001';

-- ============================================================
-- TEST 4: Simulate a critical alert → should appear in alerts panel
-- ============================================================
INSERT INTO alerts (patient_id, ts, severity, reason)
SELECT p.id, now(), 'critical', 'Heart rate exceeded 150 bpm — urgent review required'
FROM   patients p
WHERE  p.email = 'patient@test.com';

-- ============================================================
-- VERIFY: Check latest vitals for the patient
-- ============================================================
SELECT vr.id, vr.device_id, vr.patient_id, vr.ts, vr.pulse, vr.blood_oxygen, vr.temperature
FROM   vitals_readings vr
JOIN   patients p ON p.id = vr.patient_id
WHERE  p.email = 'patient@test.com'
ORDER  BY vr.ts DESC
LIMIT  10;
