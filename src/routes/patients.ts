import { Router, Request, Response, NextFunction } from 'express';
import { supabase } from '../lib/supabase';

const router = Router();

// ── helpers ────────────────────────────────────────────────────────────────

function ageFromDOB(dob: string | null): number {
  if (!dob) return 0;
  const diff = Date.now() - new Date(dob).getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
}

function toStatus(raw: string | null): 'critical' | 'warning' | 'normal' {
  if (raw === 'critical') return 'critical';
  if (raw === 'warning') return 'warning';
  return 'normal';
}

function mapPatient(p: Record<string, unknown>, statusOverride?: string | null) {
  const careTeam = (p.care_team as Array<{ doctors: { id: number; display_name: string } | null }> | null) ?? [];
  const assignments = (p.patient_device_assignments as Array<{ device_id: string; valid_to: string | null }> | null) ?? [];
  const doctor = careTeam[0]?.doctors ?? null;
  const activeDevices = assignments.filter((a) => a.valid_to === null).map((a) => a.device_id);

  return {
    id: String(p.id),
    name: p.full_name as string,
    email: '',
    age: ageFromDOB(p.date_of_birth as string | null),
    gender: (p.gender as string) ?? 'other',
    condition: (p.notes as string | null) ?? '',
    status: toStatus(statusOverride ?? null),
    assignedDoctor: doctor ? String(doctor.id) : undefined,
    assignedDoctorName: doctor?.display_name ?? undefined,
    admissionDate: (p.created_at as string).split('T')[0],
    devices: activeDevices,
    lastUpdated: p.updated_at as string,
  };
}

// ── GET /api/patients ──────────────────────────────────────────────────────

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [patientsResult, vitalsResult] = await Promise.all([
      supabase.from('patients').select(`
        id,
        full_name,
        date_of_birth,
        gender,
        notes,
        created_at,
        updated_at,
        care_team(doctors(id, display_name)),
        patient_device_assignments(device_id, valid_to)
      `),
      supabase
        .from('vitals_readings')
        .select('patient_id, overall_status')
        .order('ts', { ascending: false }),
    ]);

    if (patientsResult.error) throw new Error(patientsResult.error.message);
    if (vitalsResult.error) throw new Error(vitalsResult.error.message);

    const latestStatusMap = new Map<number, string>();
    for (const row of (vitalsResult.data ?? [])) {
      const r = row as { patient_id: number; overall_status: string | null };
      if (!latestStatusMap.has(r.patient_id)) {
        latestStatusMap.set(r.patient_id, r.overall_status ?? 'normal');
      }
    }

    const patients = (patientsResult.data ?? []).map((p) =>
      mapPatient(p as Record<string, unknown>, latestStatusMap.get(p.id as number) ?? null),
    );

    res.json(patients);
  } catch (err) {
    next(err);
  }
});

// ── GET /api/patients/:id ──────────────────────────────────────────────────

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { data, error } = await supabase
      .from('patients')
      .select(`
        id,
        full_name,
        date_of_birth,
        gender,
        notes,
        created_at,
        updated_at,
        care_team(doctors(id, display_name)),
        patient_device_assignments(device_id, valid_to),
        vitals_readings(overall_status, ts)
      `)
      .eq('id', Number(req.params.id))
      .order('ts', { ascending: false, referencedTable: 'vitals_readings' })
      .limit(1, { referencedTable: 'vitals_readings' })
      .single();

    if (error) {
      res.status(404).json({ error: 'Patient not found' });
      return;
    }

    const p = data as Record<string, unknown>;
    const vitalsReadings = (p.vitals_readings as Array<{ overall_status: string | null }> | null) ?? [];
    const statusOverride = vitalsReadings[0]?.overall_status ?? null;

    res.json(mapPatient(p, statusOverride));
  } catch (err) {
    next(err);
  }
});

// ── GET /api/patients/:id/vitals?limit=100 ────────────────────────────────

router.get('/:id/vitals', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const limit = Math.min(Number(req.query['limit'] ?? 100), 500);

    const { data, error } = await supabase
      .from('vitals_readings')
      .select('id, patient_id, ts, pulse, blood_oxygen, temperature')
      .eq('patient_id', Number(req.params.id))
      .order('ts', { ascending: false })
      .limit(limit);

    if (error) throw new Error(error.message);

    const readings = (data ?? [])
      .map((row) => {
        const r = row as { patient_id: number; ts: string; pulse: number; blood_oxygen: number; temperature: number };
        return {
          patientId: String(r.patient_id),
          timestamp: new Date(r.ts).getTime(),
          temperature: r.temperature,
          spo2: r.blood_oxygen,
          pulse_rate: r.pulse,
          motion_data: { acc: { x: 0, y: 0, z: 0 }, gyro: { x: 0, y: 0, z: 0 } },
        };
      })
      .reverse();

    res.json(readings);
  } catch (err) {
    next(err);
  }
});

export default router;
