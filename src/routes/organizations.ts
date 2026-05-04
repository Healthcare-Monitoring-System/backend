import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router();

// ── GET /organizations ────────────────────────────────────────────────────────
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const orgs = await prisma.organization.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, address: true, phone: true, createdAt: true },
    });
    res.json(
      orgs.map((o) => ({
        id:        o.id.toString(),
        name:      o.name,
        address:   o.address ?? null,
        phone:     o.phone   ?? null,
        createdAt: o.createdAt.toISOString(),
      })),
    );
  } catch (err) {
    next(err);
  }
});

// ── GET /organizations/:id ────────────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id  = BigInt(req.params.id);
    const org = await prisma.organization.findUnique({
      where: { id },
      include: {
        _count: { select: { users: true, doctors: true, patients: true } },
      },
    });

    if (!org) {
      const err: AppError = new Error('Organization not found');
      err.statusCode = 404;
      throw err;
    }

    res.json({
      id:        org.id.toString(),
      name:      org.name,
      address:   org.address ?? null,
      phone:     org.phone   ?? null,
      createdAt: org.createdAt.toISOString(),
      counts:    org._count,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
