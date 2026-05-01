import { Router, Request, Response, NextFunction } from 'express';
import { supabase } from '../lib/supabase';

const router = Router();

function mapDevice(row: Record<string, unknown>) {
  const assignments = (row['patient_device_assignments'] as Array<{ patient_id: number; valid_to: string | null }> | null) ?? [];
  const activeAssignment = assignments.find((a) => a.valid_to === null);

  return {
    id: row['device_id'] as string,
    type: 'multi_sensor',
    name: (row['label'] as string | null) ?? (row['device_id'] as string),
    status: activeAssignment ? 'connected' : 'disconnected',
    assignedPatient: activeAssignment ? String(activeAssignment.patient_id) : undefined,
    firmware: (row['firmware_version'] as string | null) ?? undefined,
    lastSync: row['updated_at'] as string,
  };
}

// ── GET /api/devices ───────────────────────────────────────────────────────

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const { data, error } = await supabase
      .from('devices')
      .select(`
        device_id,
        label,
        hardware_model,
        firmware_version,
        updated_at,
        patient_device_assignments(patient_id, valid_to)
      `)
      .order('device_id');

    if (error) throw new Error(error.message);

    res.json((data ?? []).map((d) => mapDevice(d as Record<string, unknown>)));
  } catch (err) {
    next(err);
  }
});

// ── GET /api/devices/:id ───────────────────────────────────────────────────

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { data, error } = await supabase
      .from('devices')
      .select(`
        device_id,
        label,
        hardware_model,
        firmware_version,
        updated_at,
        patient_device_assignments(patient_id, valid_to)
      `)
      .eq('device_id', req.params.id)
      .single();

    if (error) {
      res.status(404).json({ error: 'Device not found' });
      return;
    }

    res.json(mapDevice(data as Record<string, unknown>));
  } catch (err) {
    next(err);
  }
});

export default router;
