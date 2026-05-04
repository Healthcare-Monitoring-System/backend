<<<<<<< HEAD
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
// Optional query param: ?doctorId=<bigint>  → only patients on that doctor's care team
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { doctorId } = req.query as { doctorId?: string };
    const where = doctorId
      ? { careTeam: { some: { doctorId: BigInt(doctorId) } } }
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
=======
/**
 * Example Route: Patients
 * Demonstrates how to use authentication and role-based authorization.
 */

import { Router, Request, Response } from 'express';
import { SessionStore } from '../auth/sessionStore';
import { AuthService } from '../db/authService';
import { createRoleAuthorizationMiddleware } from '../auth/middleware';

export function createPatientsRouter(
  sessionStore: SessionStore,
  authService: AuthService
): Router {
  const router = Router();

  // Middleware: Only patients and admins can access these routes
  const requirePatientRole = createRoleAuthorizationMiddleware(sessionStore, [
    'patient',
    'admin',
  ]);

  /**
   * GET /api/patients/profile
   * Get current patient's profile information.
   */
  router.get('/profile', requirePatientRole, async (req: Request, res: Response) => {
    try {
      if (!req.user?.auth_subject_id) {
        return res.status(404).json({
          success: false,
          message: 'Patient not linked to auth subject',
        });
      }

      const patient = await authService.getPatientByAuthSubject(req.user.auth_subject_id);

      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient profile not found',
        });
      }

      res.json({
        success: true,
        patient: {
          id: patient.id,
          name: req.user.name,
          email: req.user.email,
          ...patient,
        },
      });
    } catch (error) {
      console.error('Error fetching patient profile:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching patient profile',
      });
    }
  });

  /**
   * GET /api/patients/vitals
   * Get patient's vital measurements.
   * (Example - implement based on your business logic)
   */
  router.get('/vitals', requirePatientRole, async (req: Request, res: Response) => {
    try {
      if (!req.user?.auth_subject_id) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized',
        });
      }

      // TODO: Fetch vitals for this patient
      // Use req.user.sub to identify the patient

      res.json({
        success: true,
        vitals: [],
      });
    } catch (error) {
      console.error('Error fetching vitals:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching vitals',
      });
    }
  });

  /**
   * POST /api/patients/vitals
   * Record a new vital measurement.
   * (Example - implement based on your business logic)
   */
  router.post('/vitals', requirePatientRole, async (req: Request, res: Response) => {
    try {
      if (!req.user?.auth_subject_id) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized',
        });
      }

      const { heartRate, bloodPressure, temperature, timestamp } = req.body;

      // TODO: Insert new vital into database
      // Link to current patient using req.user.auth_subject_id

      res.json({
        success: true,
        vital: {
          id: 1,
          heartRate,
          bloodPressure,
          temperature,
          timestamp,
        },
      });
    } catch (error) {
      console.error('Error recording vital:', error);
      res.status(500).json({
        success: false,
        message: 'Error recording vital',
      });
    }
  });

  /**
   * GET /api/patients/doctors
   * Get list of assigned doctors.
   * (Example - implement based on your business logic)
   */
  router.get('/doctors', requirePatientRole, async (req: Request, res: Response) => {
    try {
      // TODO: Fetch doctors assigned to this patient

      res.json({
        success: true,
        doctors: [],
      });
    } catch (error) {
      console.error('Error fetching doctors:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching doctors',
      });
    }
  });

  return router;
}
>>>>>>> 2c416d9 (add basic stuff + auth)
