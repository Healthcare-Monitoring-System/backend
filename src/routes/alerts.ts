import { Router, Request, Response, NextFunction } from 'express';
import { supabase } from '../lib/supabase';

const router = Router();

function toSeverity(raw: string): 'critical' | 'warning' | 'info' {
  if (raw === 'critical') return 'critical';
  if (raw === 'warning') return 'warning';
  return 'info';
}

// ── GET /api/alerts?patientId=<id> ────────────────────────────────────────

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    let query = supabase
      .from('alerts')
      .select(`
        id,
        patient_id,
        ts,
        severity,
        reason,
        acknowledged,
        patients(full_name)
      `)
      .order('ts', { ascending: false })
      .limit(100);

    if (req.query['patientId']) {
      query = query.eq('patient_id', Number(req.query['patientId']));
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const alerts = (data ?? []).map((row) => {
      const r = row as {
        id: number;
        patient_id: number;
        ts: string;
        severity: string;
        reason: string;
        acknowledged: boolean;
        patients: { full_name: string } | null;
      };
      return {
        id: String(r.id),
        patientId: String(r.patient_id),
        patientName: r.patients?.full_name ?? 'Unknown',
        message: r.reason,
        severity: toSeverity(r.severity),
        timestamp: r.ts,
        acknowledged: r.acknowledged,
      };
    });

    res.json(alerts);
  } catch (err) {
    next(err);
  }
});

// ── PATCH /api/alerts/:id/acknowledge ─────────────────────────────────────

router.patch('/:id/acknowledge', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error } = await supabase
      .from('alerts')
      .update({ acknowledged: true })
      .eq('id', Number(req.params.id));

    if (error) throw new Error(error.message);

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
