import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router();

function formatDoctor(d: DoctorWithRelations) {
  const user = d.user;
  return {
    id:               d.doctorId.toString(),
    userId:           d.userId.toString(),
    name:             `${user.firstName} ${user.lastName}`,
    firstName:        user.firstName,
    lastName:         user.lastName,
    email:            user.email,
    avatarUrl:        user.avatarUrl ?? null,
    gender:           user.gender    ?? null,
    contactNo:        user.contactNo ?? null,
    organizationId:   d.organizationId?.toString() ?? null,
    organizationName: d.organization?.name ?? null,
    isOnline:         user.isOnline,
    // Backward-compat alias used by front-end
    display_name:     `${user.firstName} ${user.lastName}`,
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
      organization: { select: { id: true, name: true } },
    },
    orderBy: { doctorId: 'asc' },
  });
}

// ── GET /doctors ─────────────────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { search, orgId } = req.query as { search?: string; orgId?: string };
    const where: Record<string, unknown> = {};
    if (orgId) where.organizationId = BigInt(orgId);
    if (search) {
      const s = search.toLowerCase();
      // Filter after fetch (simple ILIKE-equivalent via Prisma mode)
      const doctors = await fetchDoctors(
        Object.keys(where).length ? where : undefined,
      );
      const filtered = doctors.filter((d) =>
        `${d.user.firstName} ${d.user.lastName}`.toLowerCase().includes(s),
      );
      res.json(filtered.map(formatDoctor));
      return;
    }
    const doctors = await fetchDoctors(Object.keys(where).length ? where : undefined);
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
        organization: { select: { id: true, name: true } },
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
