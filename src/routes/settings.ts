import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';

const router = Router();

const THRESHOLDS_KEY = 'alert_thresholds';

const DEFAULT_THRESHOLDS = {
  hrCritical:     120,
  hrWarning:      100,
  hrLow:          40,    // lower critical (bradycardia)
  hrLowWarning:   50,    // lower warning
  spo2Critical:   90,    // trigger when BELOW this value
  spo2Warning:    94,    // trigger when BELOW this value
  tempCritical:   39.0,
  tempWarning:    38.0,
  tempLow:        35.0,  // lower critical (hypothermia)
  tempLowWarning: 36.0,  // lower warning
};

// ── GET /api/v1/settings/thresholds ──────────────────────────────────────────
router.get('/thresholds', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const row = await prisma.systemSetting.findUnique({
      where: { key: THRESHOLDS_KEY },
    });

    const value = row?.value ?? DEFAULT_THRESHOLDS;
    res.json({ ...(DEFAULT_THRESHOLDS), ...(value as object) });
  } catch (err) {
    next(err);
  }
});

// ── PUT /api/v1/settings/thresholds ──────────────────────────────────────────
router.put('/thresholds', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      hrCritical,
      hrWarning,
      hrLow,
      hrLowWarning,
      spo2Critical,
      spo2Warning,
      tempCritical,
      tempWarning,
      tempLow,
      tempLowWarning,
    } = req.body as Partial<typeof DEFAULT_THRESHOLDS>;

    const current = await prisma.systemSetting.findUnique({
      where: { key: THRESHOLDS_KEY },
    });

    const existing = (current?.value ?? DEFAULT_THRESHOLDS) as typeof DEFAULT_THRESHOLDS;

    const updated = {
      hrCritical:     hrCritical     !== undefined ? Number(hrCritical)     : existing.hrCritical,
      hrWarning:      hrWarning      !== undefined ? Number(hrWarning)      : existing.hrWarning,
      hrLow:          hrLow          !== undefined ? Number(hrLow)          : existing.hrLow,
      hrLowWarning:   hrLowWarning   !== undefined ? Number(hrLowWarning)   : existing.hrLowWarning,
      spo2Critical:   spo2Critical   !== undefined ? Number(spo2Critical)   : existing.spo2Critical,
      spo2Warning:    spo2Warning    !== undefined ? Number(spo2Warning)    : existing.spo2Warning,
      tempCritical:   tempCritical   !== undefined ? Number(tempCritical)   : existing.tempCritical,
      tempWarning:    tempWarning    !== undefined ? Number(tempWarning)    : existing.tempWarning,
      tempLow:        tempLow        !== undefined ? Number(tempLow)        : existing.tempLow,
      tempLowWarning: tempLowWarning !== undefined ? Number(tempLowWarning) : existing.tempLowWarning,
    };

    await prisma.systemSetting.upsert({
      where:  { key: THRESHOLDS_KEY },
      update: { value: updated },
      create: { key: THRESHOLDS_KEY, value: updated },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
