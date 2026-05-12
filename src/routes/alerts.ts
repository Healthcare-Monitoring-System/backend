import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';
import { getIO } from '../lib/socket';

const router = Router();

function formatAlert(a: AlertWithPatient) {
  const patientUser = a.patient?.user;
  return {
    id:           a.id.toString(),
    deviceId:     a.deviceId,
    patientId:    a.patientId?.toString() ?? null,
    patientName:  patientUser
                    ? `${patientUser.firstName} ${patientUser.lastName}`
                    : null,
    ts:           a.ts.toISOString(),
    pulse:        a.pulse        ?? null,
    bloodOxygen:  a.bloodOxygen  ?? null,
    temperature:  a.temperature  ?? null,
    isFalling:    a.isFalling,
    isMoving:     a.isMoving,
    hrStatus:     a.hrStatus     ?? null,
    spo2Status:   a.spo2Status   ?? null,
    tempStatus:   a.tempStatus   ?? null,
    reason:       a.reason,
    acknowledged: a.acknowledged,
    createdAt:    a.createdAt.toISOString(),
    // Backward-compat: derive a severity string for front-end
    severity: (() => {
      const statuses = [a.hrStatus, a.spo2Status, a.tempStatus];
      if (statuses.includes('critical')) return 'critical';
      if (statuses.includes('warning'))  return 'warning';
      return 'warning';
    })(),
    // Front-end uses 'message' as the display string
    message: a.reason,
    timestamp: a.ts.toISOString(),
  };
}

type AlertWithPatient = Awaited<ReturnType<typeof fetchAlerts>>[number];

function fetchAlerts(where?: object) {
  return prisma.alert.findMany({
    where,
    include: {
      patient: {
        include: {
          user: { select: { firstName: true, lastName: true } },
        },
      },
    },
    orderBy: { ts: 'desc' },
    take: 200,
  });
}

// ── GET /alerts ───────────────────────────────────────────────────────────────
// Query params: ?patientId=&doctorId=&userId=&acknowledged=false|true|all
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { patientId, doctorId, userId, acknowledged } = req.query as {
      patientId?: string;
      doctorId?: string;
      userId?: string;
      acknowledged?: string;
    };

    const where: Record<string, unknown> = {};

    if (patientId) {
      where['patientId'] = BigInt(patientId);
    } else if (doctorId) {
      // Scope alerts to only patients assigned to this doctor via care_team
      where['patient'] = {
        careTeam: { some: { doctorId: BigInt(doctorId) } },
      };
    } else if (userId) {
      // Resolve doctor.doctor_id from users.id, then scope alerts the same way
      const doctor = await prisma.doctor.findUnique({
        where: { userId: BigInt(userId) },
        select: { doctorId: true },
      });
      if (doctor?.doctorId) {
        where['patient'] = {
          careTeam: { some: { doctorId: doctor.doctorId } },
        };
      }
    }

    // Default: only unacknowledged unless explicitly asked for all
    if (acknowledged === 'true') {
      where['acknowledged'] = true;
    } else if (acknowledged !== 'all') {
      where['acknowledged'] = false;
    }

    const alerts = await fetchAlerts(where);
    res.json(alerts.map(formatAlert));
  } catch (err) {
    next(err);
  }
});

// ── PATCH /alerts/:id/acknowledge ─────────────────────────────────────────────
router.patch('/:id/acknowledge', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = BigInt(req.params.id);

    const alert = await prisma.alert.update({
      where: { id },
      data:  { acknowledged: true },
      include: {
        patient: {
          include: {
            user: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    // Broadcast to the patient's room so all subscribers (patient + assigned doctor)
    // update their local alert store in real-time
    if (alert.patientId) {
      try {
        getIO().to(`patient:${alert.patientId.toString()}`).emit('alert-acknowledged', { id: alert.id.toString() });
      } catch { /* socket not yet initialised in test env */ }
    }

    res.json(formatAlert(alert));
  } catch (err) {
    const e = err as AppError;
    // Prisma P2025 = record not found
    if ((e as NodeJS.ErrnoException).message?.includes('P2025')) {
      e.statusCode = 404;
      e.message = 'Alert not found';
    }
    next(e);
  }
});

export default router;





// // old stuff before PR
// /**
//  * Alerts Routes
//  * Handles medical alerts and notifications.
//  */

// import { Router, Request, Response } from 'express';
// import { SessionStore } from '../auth/sessionStore';
// import { createAuthenticationMiddleware } from '../auth/middleware';

// export function createAlertsRouter(sessionStore: SessionStore): Router {
//   const router = Router();

//   // Middleware: Require authentication for all routes
//   const requireAuth = createAuthenticationMiddleware(sessionStore);

//   /**
//    * GET /api/alerts
//    * Get all alerts for the current user.
//    */
//   router.get('/', requireAuth, async (req: Request, res: Response) => {
//     try {
//       // TODO: Fetch alerts for current user
//       // Use req.user.sub to identify the user

//       res.json({
//         success: true,
//         alerts: [],
//       });
//     } catch (error) {
//       console.error('Error fetching alerts:', error);
//       res.status(500).json({
//         success: false,
//         message: 'Error fetching alerts',
//       });
//     }
//   });

//   return router;
// }
