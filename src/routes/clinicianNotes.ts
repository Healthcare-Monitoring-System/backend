import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';

const router = Router({ mergeParams: true });

const NoteSchema = z.object({
  note:     z.string().min(1).max(5000),
  doctorId: z.string().optional(),
});

// ── GET /patients/:patientId/notes ────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const patientId = BigInt(req.params.patientId);

    const notes = await prisma.clinicianNote.findMany({
      where: { patientId },
      orderBy: { createdAt: 'desc' },
      include: {
        doctor: {
          include: {
            user: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    res.json(
      notes.map((n) => ({
        id:         n.id.toString(),
        note:       n.note,
        createdAt:  n.createdAt.toISOString(),
        updatedAt:  n.updatedAt.toISOString(),
        doctorId:   n.doctorId?.toString() ?? null,
        doctorName: n.doctor?.user
          ? `${n.doctor.user.firstName} ${n.doctor.user.lastName}`
          : null,
      })),
    );
  } catch (err) {
    next(err);
  }
});

// ── POST /patients/:patientId/notes ───────────────────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const patientId = BigInt(req.params.patientId);
    const { note, doctorId } = NoteSchema.parse(req.body);

    const created = await prisma.clinicianNote.create({
      data: {
        patientId,
        note,
        doctorId: doctorId ? BigInt(doctorId) : undefined,
      },
      include: {
        doctor: {
          include: {
            user: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    res.status(201).json({
      id:         created.id.toString(),
      note:       created.note,
      createdAt:  created.createdAt.toISOString(),
      updatedAt:  created.updatedAt.toISOString(),
      doctorId:   created.doctorId?.toString() ?? null,
      doctorName: created.doctor?.user
        ? `${created.doctor.user.firstName} ${created.doctor.user.lastName}`
        : null,
    });
  } catch (err) {
    next(err);
  }
});

// ── PATCH /notes/:noteId ───────────────────────────────────────────────────────
// Mounted under /notes for top-level access
router.patch('/:noteId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id   = BigInt(req.params.noteId);
    const { note } = z.object({ note: z.string().min(1).max(5000) }).parse(req.body);

    const updated = await prisma.clinicianNote.update({
      where: { id },
      data:  { note },
      include: {
        doctor: {
          include: {
            user: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    res.json({
      id:         updated.id.toString(),
      note:       updated.note,
      updatedAt:  updated.updatedAt.toISOString(),
      doctorName: updated.doctor?.user
        ? `${updated.doctor.user.firstName} ${updated.doctor.user.lastName}`
        : null,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
