import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router();

const CreateSchema = z.object({
  userId: z.string().min(1),
  orgId:  z.string().min(1),
  role:   z.enum(['doctor', 'patient', 'admin', 'h_admin']),
  notes:  z.string().optional(),
});

const UpdateSchema = z.object({
  status:    z.enum(['pending', 'approved', 'rejected']),
  decidedAt: z.string().optional(),
});

function formatReq(r: AssignReqWithRelations) {
  return {
    id:        r.id.toString(),
    userId:    r.userId.toString(),
    orgId:     r.orgId.toString(),
    orgName:   r.organization.name,
    userName:  r.user ? `${r.user.firstName} ${r.user.lastName}` : 'Unknown',
    userEmail: r.user?.email ?? null,
    role:      r.role,
    status:    r.status,
    notes:     r.notes ?? null,
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
  };
}

type AssignReqWithRelations = Awaited<ReturnType<typeof fetchReqs>>[number];

function fetchReqs(where?: object) {
  return prisma.assignReq.findMany({
    where,
    include: {
      user:         { select: { firstName: true, lastName: true, email: true } },
      organization: { select: { name: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
}

// ── GET /assign-req ───────────────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { orgId, status } = req.query as { orgId?: string; status?: string };
    const where: Record<string, unknown> = {};
    if (orgId)  where['orgId']  = BigInt(orgId);
    if (status) where['status'] = status;

    const reqs = await fetchReqs(where);
    res.json(reqs.map(formatReq));
  } catch (err) {
    next(err);
  }
});

// ── POST /assign-req ──────────────────────────────────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = CreateSchema.parse(req.body);
    const created = await prisma.assignReq.create({
      data: {
        userId: BigInt(data.userId),
        orgId:  BigInt(data.orgId),
        role:   data.role,
        notes:  data.notes,
      },
      include: {
        user:         { select: { firstName: true, lastName: true, email: true } },
        organization: { select: { name: true } },
      },
    });

    res.status(201).json(formatReq(created));
  } catch (err) {
    next(err);
  }
});

// ── PATCH /assign-req/:id ─────────────────────────────────────────────────────
router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id   = BigInt(req.params.id);
    const data = UpdateSchema.parse(req.body);

    const updated = await prisma.assignReq.update({
      where: { id },
      data: {
        status:    data.status,
        decidedAt: data.decidedAt ? new Date(data.decidedAt) : new Date(),
      },
      include: {
        user:         { select: { firstName: true, lastName: true, email: true } },
        organization: { select: { name: true } },
      },
    });

    res.json(formatReq(updated));
  } catch (err) {
    const e = err as AppError;
    if ((e as NodeJS.ErrnoException).message?.includes('P2025')) {
      e.statusCode = 404;
      e.message = 'Request not found';
    }
    next(e);
  }
});

export default router;
