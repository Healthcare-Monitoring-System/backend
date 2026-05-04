import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router();

function formatDoctor(d: DoctorWithRelations) {
  const user = d.user;
  return {
    id:             d.doctorId.toString(),
    name:           `${user.firstName} ${user.lastName}`,
    firstName:      user.firstName,
    lastName:       user.lastName,
    email:          user.email,
    avatarUrl:      user.avatarUrl ?? null,
    gender:         user.gender    ?? null,
    contactNo:      user.contactNo ?? null,
    organizationId: d.organizationId?.toString() ?? null,
    isOnline:       user.isOnline,
    // Backward-compat alias used by front-end
    display_name:   `${user.firstName} ${user.lastName}`,
  };
}

type DoctorWithRelations = Awaited<ReturnType<typeof fetchDoctors>>[number];

function fetchDoctors(where?: object) {
  return prisma.doctor.findMany({
    where,
    include: {
      user: {
        select: {
          firstName: true, lastName: true, email: true,
          avatarUrl: true, gender: true, contactNo: true, isOnline: true,
        },
      },
    },
    orderBy: { doctorId: 'asc' },
  });
}

// ── GET /doctors ─────────────────────────────────────────────────────────────
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const doctors = await fetchDoctors();
    res.json(doctors.map(formatDoctor));
  } catch (err) {
    next(err);
  }
});

// ── GET /doctors/:id ──────────────────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorId = BigInt(req.params.id);
    const doctor = await prisma.doctor.findUnique({
      where: { doctorId },
      include: {
        user: true,
        careTeams: {
          include: {
            patient: {
              include: {
                user: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
    });

    if (!doctor) {
      const err: AppError = new Error('Doctor not found');
      err.statusCode = 404;
      throw err;
    }

    res.json({
      ...formatDoctor(doctor),
      patients: doctor.careTeams.map((ct) => ({
        id:   ct.patient.id.toString(),
        name: ct.patient.user
          ? `${ct.patient.user.firstName} ${ct.patient.user.lastName}`
          : 'Unknown',
        relationship: ct.relationship,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
