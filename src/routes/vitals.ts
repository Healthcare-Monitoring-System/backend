import { Router, Request, Response, NextFunction } from 'express';
import { z, ZodError } from 'zod';
import { queryLatestVital, queryVitalHistory } from '../lib/influx';
import { AppError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';

const router = Router();

// Flux duration (e.g. -1h) or RFC3339 timestamp (e.g. 2024-01-01T00:00:00Z)
const FLUX_DURATION_OR_RFC3339 = /^-?\d+[smhd]$|^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

const PatientIdSchema = z.string().regex(/^\d+$/, 'patientId must be a numeric string');

function formatZodErrors(err: ZodError) {
  return { error: 'Validation failed', issues: err.errors.map((e: z.ZodIssue) => ({ path: e.path.join('.'), message: e.message })) };
}

const HistoryQuerySchema = z.object({
  start: z
    .string()
    .optional()
    .default('-1h')
    .refine((s: string) => FLUX_DURATION_OR_RFC3339.test(s), {
      message: 'start must be a Flux duration (e.g. -1h) or RFC3339 timestamp',
    }),
  stop: z
    .string()
    .optional()
    .refine((s: string | undefined) => s === undefined || RFC3339.test(s), {
      message: 'stop must be a RFC3339 timestamp',
    }),
  limit: z.coerce.number().int().min(1).max(5000).optional().default(300),
});

// ── GET /vitals/:deviceId/latest ──────────────────────────────────────────────
router.get('/:deviceId/latest', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { deviceId } = req.params;
    const vital = await queryLatestVital(deviceId);

    if (!vital) {
      res.json(null);
      return;
    }

    // Shape to match the VitalUpdate type used by the front-end stores
    res.json({
      patientId:  null,
      deviceId,
      timestamp:  vital.timestamp,
      temperature: vital.temperature,
      spo2:        vital.bloodOxygen,
      pulse_rate:  vital.pulse,
      isFalling:   vital.isFalling,
      isMoving:    vital.isMoving,
      hrStatus:    vital.hrStatus,
      spo2Status:  vital.spo2Status,
      tempStatus:  vital.tempStatus,
      overallStatus: vital.overallStatus,
      riskScore:   vital.riskScore,
      motion_data: {
        acc:  { x: vital.isMoving ? 1 : 0, y: vital.isFalling ? 2 : 0, z: 0 },
        gyro: { x: 0, y: 0, z: 0 },
      },
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /vitals/:deviceId/history ─────────────────────────────────────────────
router.get('/:deviceId/history', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { deviceId } = req.params;
    const { start, stop, limit } = HistoryQuerySchema.parse(req.query);

    const vitals = await queryVitalHistory(deviceId, start, limit, stop);
    res.json(
      vitals.map((v) => ({
        deviceId,
        timestamp:   v.timestamp,
        temperature: v.temperature,
        spo2:        v.bloodOxygen,
        pulse_rate:  v.pulse,
        isFalling:   v.isFalling,
        isMoving:    v.isMoving,
        overallStatus: v.overallStatus,
        riskScore:   v.riskScore,
        motion_data: {
          acc:  { x: v.isMoving ? 1 : 0, y: v.isFalling ? 2 : 0, z: 0 },
          gyro: { x: 0, y: 0, z: 0 },
        },
      })),
    );
  } catch (err) {
    next(err);
  }
});

// ── GET /vitals/patient/:patientId/history ────────────────────────────────────
// Resolves the patient's active device then queries InfluxDB history
router.get('/patient/:patientId/history', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { patientId } = req.params;

    // Validate patientId format (numeric string)
    try {
      PatientIdSchema.parse(patientId);
    } catch (err) {
      if (err instanceof ZodError) {
        res.status(400).json(formatZodErrors(err));
        return;
      }
      throw err;
    }

    const { start, stop, limit } = HistoryQuerySchema.parse(req.query);

    // Find the active device assignment
    const assignment = await prisma.patientDeviceAssignment.findFirst({
      where: { patientId: BigInt(patientId), validTo: null },
      orderBy: { validFrom: 'desc' },
    });

    if (!assignment) {
      res.json([]);
      return;
    }

    const vitals = await queryVitalHistory(assignment.deviceId, start, limit, stop);
    res.json(
      vitals.map((v) => ({
        patientId,
        deviceId: assignment.deviceId,
        timestamp:   v.timestamp,
        temperature: v.temperature,
        spo2:        v.bloodOxygen,
        pulse_rate:  v.pulse,
        isFalling:   v.isFalling,
        isMoving:    v.isMoving,
        overallStatus: v.overallStatus,
        riskScore:   v.riskScore,
        motion_data: {
          acc:  { x: v.isMoving ? 1 : 0, y: v.isFalling ? 2 : 0, z: 0 },
          gyro: { x: 0, y: 0, z: 0 },
        },
      })),
    );
  } catch (err) {
    next(err);
  }
});

export default router;
