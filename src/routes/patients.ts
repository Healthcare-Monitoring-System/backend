import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router();

// Helper: shape a DB patient row into the response the front-end expects
function formatPatient(p: PatientWithRelations) {
  const user = p.user;
  const activeDevice = p.deviceAssignments.find((a) => !a.validTo);
  return {
    id:             p.id.toString(),
    userId:         p.userId?.toString() ?? null,
    name:           user ? `${user.firstName} ${user.lastName}` : 'Unknown',
    firstName:      user?.firstName ?? '',
    lastName:       user?.lastName  ?? '',
    email:          user?.email     ?? '',
    gender:         user?.gender    ?? null,
    birthDay:       user?.birthDay  ? (user.birthDay as Date).toISOString().split('T')[0] : null,
    contactNo:      user?.contactNo ?? null,
    avatarUrl:      user?.avatarUrl ?? null,
    organizationId: p.organizationId?.toString() ?? null,
    organizationName: p.organization?.name ?? null,
    admittedAt:     p.admittedAt?.toISOString()  ?? null,
    dischargedAt:   p.dischargedAt?.toISOString() ?? null,
    riskScore:      p.riskScore     ?? null,
    overallStatus:  p.overallStatus ?? null,
    // Backward-compat fields used by existing front-end components
    status:         p.overallStatus ?? 'normal',
    condition:      p.overallStatus ?? 'normal',
    devices:        p.deviceAssignments
                      .filter((a) => !a.validTo)
                      .map((a) => a.deviceId),
    activeDeviceId: activeDevice?.deviceId ?? null,
    assignedDoctors: p.careTeam.map((ct) => ({
      id:   ct.doctor.doctorId.toString(),
      name: ct.doctor.user
              ? `${ct.doctor.user.firstName} ${ct.doctor.user.lastName}`
              : 'Unknown',
      relationship: ct.relationship,
    })),
    isAssigned: p.isAssigned,
  };
}

type PatientWithRelations = Awaited<ReturnType<typeof fetchPatients>>[number];

async function fetchPatients(where?: object) {
  return prisma.patient.findMany({
    where,
    include: {
      user: {
        select: {
          firstName: true, lastName: true, email: true,
          gender: true, birthDay: true, contactNo: true, avatarUrl: true,
        },
      },
      organization: { select: { id: true, name: true } },
      deviceAssignments: {
        select: { deviceId: true, validFrom: true, validTo: true },
        orderBy: { validFrom: 'desc' },
      },
      careTeam: {
        include: {
          doctor: {
            include: {
              user: { select: { firstName: true, lastName: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

// ── GET /patients ────────────────────────────────────────────────────────────
// Query params:
//   ?doctorId=<bigint>  → only patients on that doctor's care team (by doctor.doctor_id)
//   ?userId=<bigint>    → resolve the doctor row from users.id, then filter by care team
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { doctorId, userId } = req.query as { doctorId?: string; userId?: string };

    let resolvedDoctorId: bigint | undefined;

    if (doctorId) {
      resolvedDoctorId = BigInt(doctorId);
    } else if (userId) {
      // Resolve doctor.doctor_id from the users.id — works even when domainId is not yet
      // available on the frontend (e.g. first login after manual DB approval).
      const doctor = await prisma.doctor.findUnique({
        where: { userId: BigInt(userId) },
        select: { doctorId: true },
      });
      resolvedDoctorId = doctor?.doctorId;
    }

    const where = resolvedDoctorId
      ? { careTeam: { some: { doctorId: resolvedDoctorId } } }
      : undefined;
    const patients = await fetchPatients(where);
    res.json(patients.map(formatPatient));
  } catch (err) {
    next(err);
  }
});

// ── GET /patients/:id ────────────────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = BigInt(req.params.id);

    const patient = await prisma.patient.findUnique({
      where: { id },
      include: {
        user: true,
        deviceAssignments: {
          select: { deviceId: true, validFrom: true, validTo: true },
          orderBy: { validFrom: 'desc' },
        },
        organization: { select: { id: true, name: true } },
        careTeam: {
          include: {
            doctor: {
              include: {
                user: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
        clinicianNotes: {
          orderBy: { createdAt: 'desc' },
          include: {
            doctor: {
              include: {
                user: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
    });

    if (!patient) {
      const err: AppError = new Error('Patient not found');
      err.statusCode = 404;
      throw err;
    }

    const base = formatPatient(patient);
    res.json({
      ...base,
      clinicianNotes: patient.clinicianNotes.map((n) => ({
        id:        n.id.toString(),
        note:      n.note,
        createdAt: n.createdAt.toISOString(),
        updatedAt: n.updatedAt.toISOString(),
        doctorName: n.doctor?.user
          ? `${n.doctor.user.firstName} ${n.doctor.user.lastName}`
          : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
