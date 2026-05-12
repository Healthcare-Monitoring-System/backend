import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router({ mergeParams: true });

const AddMemberSchema = z.object({
  doctorId:     z.string().min(1),
  relationship: z.enum(['primary', 'consulting', 'covering']).optional().default('primary'),
});

// ── GET /patients/:patientId/care-team ────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const patientId = BigInt(req.params.patientId);

    const members = await prisma.careTeam.findMany({
      where: { patientId },
      include: {
        doctor: {
          include: {
            user: {
              select: { firstName: true, lastName: true, email: true, avatarUrl: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    res.json(
      members.map((m) => ({
        id:           m.id.toString(),
        doctorId:     m.doctorId.toString(),
        doctorName:   m.doctor.user
          ? `${m.doctor.user.firstName} ${m.doctor.user.lastName}`
          : 'Unknown',
        email:        m.doctor.user?.email    ?? null,
        avatarUrl:    m.doctor.user?.avatarUrl ?? null,
        relationship: m.relationship,
        createdAt:    m.createdAt.toISOString(),
      })),
    );
  } catch (err) {
    next(err);
  }
});

// ── POST /patients/:patientId/care-team ───────────────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const patientId = BigInt(req.params.patientId);
    const { doctorId, relationship } = AddMemberSchema.parse(req.body);

    // Enforce 1-doctor-per-patient rule
    const existing = await prisma.careTeam.findFirst({ where: { patientId } });
    if (existing) {
      const err: AppError = new Error('Patient already has an assigned doctor. Unassign them first.');
      err.statusCode = 409;
      throw err;
    }

    const [entry] = await prisma.$transaction([
      prisma.careTeam.create({
        data: { patientId, doctorId: BigInt(doctorId), relationship },
        include: {
          doctor: {
            include: {
              user: { select: { firstName: true, lastName: true } },
            },
          },
        },
      }),
      prisma.patient.update({
        where: { id: patientId },
        data:  { isAssigned: true },
      }),
    ]);

    res.status(201).json({
      id:           entry.id.toString(),
      doctorId:     entry.doctorId.toString(),
      doctorName:   entry.doctor.user
        ? `${entry.doctor.user.firstName} ${entry.doctor.user.lastName}`
        : 'Unknown',
      relationship: entry.relationship,
      createdAt:    entry.createdAt.toISOString(),
    });
  } catch (err) {
    const e = err as AppError;
    if ((e as NodeJS.ErrnoException).message?.includes('Unique constraint')) {
      e.message = 'This doctor is already on the care team';
      e.statusCode = 409;
    }
    next(e);
  }
});

// ── DELETE /patients/:patientId/care-team/:doctorId ───────────────────────────
router.delete('/:doctorId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const patientId = BigInt(req.params.patientId);
    const doctorId  = BigInt(req.params.doctorId);

    await prisma.careTeam.deleteMany({
      where: { patientId, doctorId },
    });

    // If patient has no remaining care team entries, clear is_assigned flag
    const remaining = await prisma.careTeam.count({ where: { patientId } });
    if (remaining === 0) {
      await prisma.patient.update({
        where: { id: patientId },
        data:  { isAssigned: false },
      });
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
