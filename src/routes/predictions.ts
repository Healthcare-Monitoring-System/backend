import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';

const router = Router();

/**
 * GET /api/v1/predictions?patientId=123
 * GET /api/v1/predictions?patientIds=1,2,3
 *
 * Returns the latest mlp_risk (current risk) and lstm_risk (future risk)
 * predictions for each requested patient, resolved via their active device assignment.
 *
 * Risk level convention: 0 = normal, 1 = warning, 2+ = critical
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawPatientId  = req.query['patientId']  as string | undefined;
    const rawPatientIds = req.query['patientIds'] as string | undefined;

    const patientIdSet = new Set<bigint>();
    if (rawPatientId) {
      try { patientIdSet.add(BigInt(rawPatientId)); } catch { /* ignore bad id */ }
    }
    if (rawPatientIds) {
      for (const part of rawPatientIds.split(',')) {
        try { patientIdSet.add(BigInt(part.trim())); } catch { /* ignore */ }
      }
    }

    const patientIds = [...patientIdSet];
    if (patientIds.length === 0) {
      res.status(400).json({ error: 'patientId or patientIds query param required' });
      return;
    }

    // Resolve active device for each patient
    const assignments = await prisma.patientDeviceAssignment.findMany({
      where: { patientId: { in: patientIds }, validTo: null },
      select: { patientId: true, deviceId: true },
    });

    if (assignments.length === 0) {
      res.json([]);
      return;
    }

    const deviceIds = assignments.map((a) => a.deviceId);
    // device_id → patient_id string
    const deviceToPatient: Record<string, string> = {};
    for (const a of assignments) {
      deviceToPatient[a.deviceId] = a.patientId.toString();
    }

    // Fetch latest mlp_risk + lstm_risk rows for each device (ordered newest first)
    const predictions = await prisma.modelPrediction.findMany({
      where: {
        deviceId: { in: deviceIds },
        modelName: { in: ['mlp_risk', 'lstm_risk'] },
      },
      orderBy: { ts: 'desc' },
    });

    // Build result map: patientId -> { currentRisk, futureRisk }
    type RiskEntry = {
      riskLevel: number | null;
      riskScore: number | null;
      ts: string;
    };
    const result: Record<string, { currentRisk: RiskEntry | null; futureRisk: RiskEntry | null }> = {};

    for (const pred of predictions) {
      const patientId = deviceToPatient[pred.deviceId];
      if (!patientId) continue;
      if (!result[patientId]) result[patientId] = { currentRisk: null, futureRisk: null };

      const entry: RiskEntry = {
        riskLevel: pred.riskLevel,
        riskScore: pred.riskScore,
        ts: pred.ts.toISOString(),
      };

      // Take the first (latest) entry seen for each model per patient
      if (pred.modelName === 'mlp_risk' && !result[patientId].currentRisk) {
        result[patientId].currentRisk = entry;
      }
      if (pred.modelName === 'lstm_risk' && !result[patientId].futureRisk) {
        result[patientId].futureRisk = entry;
      }
    }

    // Also include patients with no predictions so callers can handle gracefully
    for (const pid of patientIds) {
      const key = pid.toString();
      if (!result[key]) result[key] = { currentRisk: null, futureRisk: null };
    }

    res.json(
      Object.entries(result).map(([patientId, risks]) => ({ patientId, ...risks })),
    );
  } catch (err) {
    next(err);
  }
});

export default router;
