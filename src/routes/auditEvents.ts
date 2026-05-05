import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import type { AuditActionCategory } from '@prisma/client';

const router = Router();

// ── GET /audit-events ─────────────────────────────────────────────────────────
// Query params: ?limit=50&userId=&action=
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const limit  = Math.min(Number(req.query.limit ?? 100), 500);
    const userId = req.query.userId ? BigInt(req.query.userId as string) : undefined;
    const action = req.query.action as AuditActionCategory | undefined;

    const events = await prisma.auditEvent.findMany({
      where: {
        ...(userId !== undefined && { userId }),
        ...(action  !== undefined && { action }),
      },
      orderBy: { ts: 'desc' },
      take: limit,
      include: {
        user: {
          select: { firstName: true, lastName: true, email: true, role: true },
        },
      },
    });

    res.json(
      events.map((e) => ({
        id:           e.id.toString(),
        ts:           e.ts.toISOString(),
        userId:       e.userId?.toString() ?? null,
        actorName:    e.user
          ? `${e.user.firstName} ${e.user.lastName}`
          : null,
        actorEmail:   e.user?.email    ?? null,
        actorRole:    e.actorRole      ?? e.user?.role ?? null,
        action:       e.action,
        actionDetail: e.actionDetail,
        payload:      e.payload,
      })),
    );
  } catch (err) {
    next(err);
  }
});

export default router;
