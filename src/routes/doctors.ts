import { Router, Request, Response, NextFunction } from 'express';
import { supabase } from '../lib/supabase';

const router = Router();

// ── GET /api/doctors ───────────────────────────────────────────────────────

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const { data, error } = await supabase
      .from('doctors')
      .select('id, display_name, email, specialization, created_at')
      .order('display_name');

    if (error) throw new Error(error.message);

    const doctors = (data ?? []).map((row) => {
      const r = row as {
        id: number;
        display_name: string;
        email: string | null;
        specialization: string | null;
        created_at: string;
      };
      return {
        id: String(r.id),
        name: r.display_name,
        email: r.email ?? '',
        role: 'doctor' as const,
        specialization: r.specialization ?? '',
        created: r.created_at.split('T')[0],
      };
    });

    res.json(doctors);
  } catch (err) {
    next(err);
  }
});

// ── GET /api/doctors/:id ───────────────────────────────────────────────────

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { data, error } = await supabase
      .from('doctors')
      .select('id, display_name, email, specialization, created_at')
      .eq('id', Number(req.params.id))
      .single();

    if (error) {
      res.status(404).json({ error: 'Doctor not found' });
      return;
    }

    const r = data as {
      id: number;
      display_name: string;
      email: string | null;
      specialization: string | null;
      created_at: string;
    };

    res.json({
      id: String(r.id),
      name: r.display_name,
      email: r.email ?? '',
      role: 'doctor' as const,
      specialization: r.specialization ?? '',
      created: r.created_at.split('T')[0],
    });
  } catch (err) {
    next(err);
  }
});

export default router;
