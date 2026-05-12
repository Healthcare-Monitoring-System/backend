import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { getIO } from '../lib/socket';

const router = Router();

const noteShape = (n: {
  id: bigint;
  patientId: bigint;
  doctorId: bigint | null;
  note: string;
  createdAt: Date;
  doctor: {
    user: { firstName: string; lastName: string } | null;
  } | null;
}) => ({
  id:         n.id.toString(),
  patientId:  n.patientId.toString(),
  doctorId:   n.doctorId?.toString() ?? null,
  doctorName: n.doctor?.user
    ? `${n.doctor.user.firstName} ${n.doctor.user.lastName}`
    : null,
  note:       n.note,
  createdAt:  n.createdAt.toISOString(),
});

const include = {
  doctor: {
    include: {
      user: { select: { firstName: true, lastName: true } },
    },
  },
} as const;

// ── GET /api/v1/messages?patientId=X ─────────────────────────────────────────
// Doctor: fetch all messages for a specific patient (oldest → newest).
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { patientId } = req.query;
    if (!patientId || typeof patientId !== 'string') {
      res.status(400).json({ error: 'patientId query param is required' });
      return;
    }

    const notes = await prisma.clinicianNote.findMany({
      where:   { patientId: BigInt(patientId), doctorId: { not: null } },
      orderBy: { createdAt: 'asc' },
      include,
    });

    res.json(notes.map(noteShape));
  } catch (err) {
    next(err);
  }
});

// ── GET /api/v1/messages/mine?patientId=X ────────────────────────────────────
// Patient: fetch their own messages (oldest → newest).
router.get('/mine', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { patientId } = req.query;
    if (!patientId || typeof patientId !== 'string') {
      res.status(400).json({ error: 'patientId query param is required' });
      return;
    }

    const notes = await prisma.clinicianNote.findMany({
      where:   { patientId: BigInt(patientId), doctorId: { not: null } },
      orderBy: { createdAt: 'asc' },
      include,
    });

    res.json(notes.map(noteShape));
  } catch (err) {
    next(err);
  }
});

const SendMessageSchema = z.object({
  patientId: z.string().min(1),
  note:      z.string().min(1).max(5000),
  doctorId:  z.string().min(1),
});

// ── POST /api/v1/messages ─────────────────────────────────────────────────────
// Doctor: send a message to an assigned patient.
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { patientId, note, doctorId } = SendMessageSchema.parse(req.body);

    const created = await prisma.clinicianNote.create({
      data: {
        patientId: BigInt(patientId),
        note,
        doctorId:  BigInt(doctorId),
      },
      include,
    });

    const message = noteShape(created);

    // Real-time: push to patient's socket room
    try {
      getIO().to(`patient:${patientId}`).emit('new-message', message);
    } catch {
      // Non-fatal if socket hasn't initialised yet
    }

    res.status(201).json(message);
  } catch (err) {
    next(err);
  }
});

export default router;
