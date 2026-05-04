import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';
import type { DeviceTypeEnum } from '@prisma/client';

const router = Router();

function formatDevice(d: DeviceWithAssignment) {
  const activeAssignment = d.patientAssignments.find((a) => !a.validTo);
  return {
    id:               d.deviceId,
    deviceId:         d.deviceId,
    label:            d.label            ?? null,
    hardwareModel:    d.hardwareModel     ?? null,
    firmwareVersion:  d.firmwareVersion   ?? null,
    batteryLevel:     d.batteryLevel      ?? null,
    deviceType:       d.deviceType,
    connectionStatus: d.connectionStatus,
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
        select: { patientId: true, validFrom: true, validTo: true },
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
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const devices = await fetchDevices();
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
          select: { patientId: true, validFrom: true, validTo: true },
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
          select: { patientId: true, validFrom: true, validTo: true },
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
  deviceId:     z.string(),
  deviceType:   z.string().optional().default('multi_sensor'),
  patientId:    z.string().optional(),
});

// ── POST /devices ─────────────────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { deviceId, deviceType, patientId } = RegisterDeviceSchema.parse(req.body);

    await prisma.device.create({
      data: {
        deviceId,
        deviceType: deviceType as DeviceTypeEnum,
        connectionStatus: 'disconnected',
        ...(patientId && {
          patientAssignments: {
            create: { patientId: BigInt(patientId), validFrom: new Date() },
          },
        }),
      },
    });

    const devices = await fetchDevices({ deviceId });
    res.status(201).json(formatDevice(devices[0]));
  } catch (err) {
    next(err);
  }
});

// ── POST /devices/:id/assign ──────────────────────────────────────────────────
router.post('/:id/assign', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const patientId = BigInt(z.string().parse(req.body.patientId));
    const deviceId  = req.params.id;

    // Close any existing open assignment
    await prisma.patientDeviceAssignment.updateMany({
      where: { deviceId, validTo: null },
      data:  { validTo: new Date() },
    });

    await prisma.patientDeviceAssignment.create({
      data: { deviceId, patientId, validFrom: new Date() },
    });

    const devices = await fetchDevices({ deviceId });
    res.json(formatDevice(devices[0]));
  } catch (err) {
    next(err);
  }
});

// ── DELETE /devices/:id/assign ────────────────────────────────────────────────
router.delete('/:id/assign', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await prisma.patientDeviceAssignment.updateMany({
      where: { deviceId: req.params.id, validTo: null },
      data:  { validTo: new Date() },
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
