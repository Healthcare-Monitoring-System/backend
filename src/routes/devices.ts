import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';
import type { DeviceTypeEnum } from '@prisma/client';

const router = Router();

function formatDevice(d: DeviceWithAssignment) {
  const activeAssignment = d.patientAssignments.find((a: { patientId: bigint | null; validFrom: Date; validTo: Date | null }) => !a.validTo);
  const organizationId = activeAssignment?.patient?.organizationId ?? null;
  return {
    id:               d.deviceId,
    deviceId:         d.deviceId,
    label:            d.label            ?? null,
    hardwareModel:    d.hardwareModel     ?? null,
    firmwareVersion:  d.firmwareVersion   ?? null,
    batteryLevel:     d.batteryLevel      ?? null,
    deviceType:       d.deviceType,
    connectionStatus: d.connectionStatus,
    organizationId:   organizationId?.toString() ?? null,
    registeredAt:     d.registeredAt.toISOString(),
    updatedAt:        d.updatedAt.toISOString(),
    // Backward-compat
    name:   d.label ?? d.deviceId,
    type:   d.deviceType,
    status: d.connectionStatus,
    firmware: d.firmwareVersion ?? null,
    assignedPatientId: activeAssignment?.patientId?.toString() ?? null,
    assignedPatient:   activeAssignment?.patientId?.toString() ?? null,
  };
}

type DeviceWithAssignment = Awaited<ReturnType<typeof fetchDevices>>[number];

function fetchDevices(where?: object) {
  return prisma.device.findMany({
    where,
    include: {
      patientAssignments: {
        where: { validTo: null },
        select: {
          patientId: true,
          validFrom: true,
          validTo: true,
          patient: { select: { organizationId: true } },
        },
        orderBy: { validFrom: 'desc' },
        take: 1,
      },
    },
    orderBy: { registeredAt: 'desc' },
  });
}

const PatchDeviceSchema = z.object({
  connectionStatus: z.enum(['connected', 'disconnected']).optional(),
  batteryLevel:     z.number().int().min(0).max(100).optional(),
  label:            z.string().optional(),
});

// ── GET /devices ──────────────────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId } = req.query;
    const where = organizationId
      ? { patientAssignments: { some: { patient: { organizationId: BigInt(organizationId as string) }, validTo: null } } }
      : undefined;
    const devices = await fetchDevices(where);
    res.json(devices.map(formatDevice));
  } catch (err) {
    next(err);
  }
});

// ── GET /devices/:id ──────────────────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const device = await prisma.device.findUnique({
      where: { deviceId: req.params.id },
      include: {
        patientAssignments: {
          orderBy: { validFrom: 'desc' },
          select: {
            patientId: true,
            validFrom: true,
            validTo: true,
            patient: { select: { organizationId: true } },
          },
        },
      },
    });

    if (!device) {
      const err: AppError = new Error('Device not found');
      err.statusCode = 404;
      throw err;
    }

    res.json(formatDevice(device));
  } catch (err) {
    next(err);
  }
});

// ── PATCH /devices/:id ────────────────────────────────────────────────────────
router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const updates = PatchDeviceSchema.parse(req.body);

    const device = await prisma.device.update({
      where: { deviceId: req.params.id },
      data: {
        ...(updates.connectionStatus && { connectionStatus: updates.connectionStatus }),
        ...(updates.batteryLevel    !== undefined && { batteryLevel: updates.batteryLevel }),
        ...(updates.label           !== undefined && { label: updates.label }),
      },
      include: {
        patientAssignments: {
          where: { validTo: null },
          select: {
            patientId: true,
            validFrom: true,
            validTo: true,
            patient: { select: { organizationId: true } },
          },
          take: 1,
        },
      },
    });

    res.json(formatDevice(device));
  } catch (err) {
    next(err);
  }
});

const RegisterDeviceSchema = z.object({
  deviceId:       z.string().optional(), // auto-generated if not supplied
  deviceType:     z.string().optional().default('multi_sensor'),
  patientId:      z.string().optional(),
  label:          z.string().optional(),
  organizationId: z.string().optional(),
});

// ── GET /devices/types ───────────────────────────────────────────────────
router.get('/types', (_req: Request, res: Response) => {
  // These values come directly from the device_type_enum in the DB schema.
  res.json(['multi_sensor', 'other']);
});

// ── POST /devices ─────────────────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { deviceId, deviceType, patientId, label } = RegisterDeviceSchema.parse(req.body);
    const newDeviceId = deviceId?.trim() || `DEV-${randomUUID().slice(0, 8).toUpperCase()}`;

    await prisma.device.create({
      data: {
        deviceId: newDeviceId,
        label:    label ?? null,
        deviceType: deviceType as DeviceTypeEnum,
        connectionStatus: 'disconnected',
        ...(patientId && {
          patientAssignments: {
            create: { patientId: BigInt(patientId), validFrom: new Date() },
          },
        }),
      },
    });

    const devices = await fetchDevices({ deviceId: newDeviceId });
    res.status(201).json(formatDevice(devices[0]));
  } catch (err) {
    next(err);
  }
});

// ── POST /devices/:id/assign ──────────────────────────────────────────────────
// A device has at most ONE row in patient_device_assignments.
// - If a row already exists for this device, update patientId in place.
// - If no row exists, create one.
// This avoids unique-constraint errors and keeps the table clean (no history rows).
router.post('/:id/assign', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const patientId = BigInt(z.string().parse(req.body.patientId));
    const deviceId  = req.params.id;

    const existing = await prisma.patientDeviceAssignment.findFirst({
      where: { deviceId },
    });

    if (existing) {
      await prisma.patientDeviceAssignment.update({
        where: { id: existing.id },
        data:  { patientId, validFrom: new Date(), validTo: null },
      });
    } else {
      await prisma.patientDeviceAssignment.create({
        data: { deviceId, patientId, validFrom: new Date() },
      });
    }

    const devices = await fetchDevices({ deviceId });
    res.json(formatDevice(devices[0]));
  } catch (err) {
    next(err);
  }
});

// ── DELETE /devices/:id/assign ────────────────────────────────────────────────
// Unassigning deletes the row entirely — no history kept.
router.delete('/:id/assign', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await prisma.patientDeviceAssignment.deleteMany({
      where: { deviceId: req.params.id },
    });

    const devices = await fetchDevices({ deviceId: req.params.id });
    res.json(formatDevice(devices[0]));
  } catch (err) {
    next(err);
  }
});

// ── DELETE /devices/:id ───────────────────────────────────────────────────────
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await prisma.device.delete({ where: { deviceId: req.params.id } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;









// old stuff before PR
// /**
//  * Devices Routes
//  * Handles IoT medical device connections and data.
//  */

// import { Router, Request, Response } from 'express';
// import { SessionStore } from '../auth/sessionStore';
// import { createAuthenticationMiddleware } from '../auth/middleware';

// export function createDevicesRouter(sessionStore: SessionStore): Router {
//   const router = Router();

//   // Middleware: Require authentication for all routes
//   const requireAuth = createAuthenticationMiddleware(sessionStore);

//   /**
//    * GET /api/devices
//    * Get all devices connected for the current user.
//    */
//   router.get('/', requireAuth, async (req: Request, res: Response) => {
//     try {
//       // TODO: Fetch devices for current user
//       // Use req.user.sub to identify the user

//       res.json({
//         success: true,
//         devices: [],
//       });
//     } catch (error) {
//       console.error('Error fetching devices:', error);
//       res.status(500).json({
//         success: false,
//         message: 'Error fetching devices',
//       });
//     }
//   });

//   /**
//    * POST /api/devices
//    * Register a new device.
//    */
//   router.post('/', requireAuth, async (req: Request, res: Response) => {
//     try {
//       const { deviceType, deviceName } = req.body;

//       // TODO: Create device in database
//       // Link to current user using req.user.sub

//       res.json({
//         success: true,
//         device: {
//           id: 1,
//           deviceType,
//           deviceName,
//         },
//       });
//     } catch (error) {
//       console.error('Error registering device:', error);
//       res.status(500).json({
//         success: false,
//         message: 'Error registering device',
//       });
//     }
//   });

//   return router;
// }
