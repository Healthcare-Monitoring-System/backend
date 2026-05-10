import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router();

// UUID pattern — Keycloak subs look like this
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolve a users.id (BigInt) from either:
 *  - a numeric string  → parse as BigInt directly
 *  - a Keycloak sub UUID → raw SQL lookup on keycloak_sub column
 *
 * Raw SQL is intentional: bypasses Prisma generated-client type issues
 * when the server Prisma client predates the keycloakSub field addition.
 */
async function resolveUserId(param: string): Promise<bigint> {
  if (UUID_RE.test(param)) {
    const rows = await prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT id FROM users WHERE keycloak_sub = ${param} LIMIT 1
    `;
    if (!rows.length) {
      const err: AppError = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }
    return rows[0].id;
  }
  return BigInt(param);
}

const UpdateUserSchema = z.object({
  firstName:  z.string().min(1).optional(),
  lastName:   z.string().optional(),
  avatarUrl:  z.string().nullable().optional(),
  contactNo:  z.string().nullable().optional(),
  birthDay:   z.string().nullable().optional(), // ISO date string
  gender:     z.enum(['male', 'female']).nullable().optional(),
});

// ── PATCH /users/:userId ────────────────────────────────────────────────────
router.patch('/:userId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await resolveUserId(req.params.userId);
    const body = UpdateUserSchema.parse(req.body);

    const data: Prisma.UserUpdateInput = {};
    if (body.firstName !== undefined) data.firstName = body.firstName;
    if (body.lastName  !== undefined) data.lastName  = body.lastName;
    if (body.avatarUrl !== undefined) data.avatarUrl = body.avatarUrl;
    if (body.contactNo !== undefined) data.contactNo = body.contactNo;
    if (body.gender    !== undefined) data.gender    = body.gender;
    if (body.birthDay  !== undefined) {
      data.birthDay = body.birthDay ? new Date(body.birthDay) : null;
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data,
      select: {
        id: true, firstName: true, lastName: true, email: true,
        role: true, avatarUrl: true, contactNo: true, birthDay: true,
        gender: true, organizationId: true,
      },
    });

    res.json({
      id:         updated.id.toString(),
      firstName:  updated.firstName,
      lastName:   updated.lastName,
      name:       `${updated.firstName} ${updated.lastName}`,
      email:      updated.email,
      role:       updated.role,
      avatarUrl:  updated.avatarUrl ?? null,
      contactNo:  updated.contactNo ?? null,
      birthDay:   updated.birthDay?.toISOString().split('T')[0] ?? null,
      gender:     updated.gender ?? null,
      organizationId: updated.organizationId?.toString() ?? null,
    });
  } catch (err) {
    console.error('[PATCH /users/:userId] Error:', req.params.userId, err);
    next(err);
  }
});

// GET /users/:userId
router.get('/:userId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await resolveUserId(req.params.userId);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, firstName: true, lastName: true, email: true,
        role: true, avatarUrl: true, contactNo: true, birthDay: true,
        gender: true, organizationId: true, isOnline: true,
        doctor: { select: { doctorId: true } },
        patient: { select: { id: true } },
      },
    });

    if (!user) {
      const err: AppError = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    const domainId =
      user.role === 'doctor'  ? user.doctor?.doctorId?.toString()  :
      user.role === 'patient' ? user.patient?.id?.toString()       :
      undefined;

    res.json({
      id:         user.id.toString(),
      firstName:  user.firstName,
      lastName:   user.lastName,
      name:       `${user.firstName} ${user.lastName}`,
      email:      user.email,
      role:       user.role,
      avatarUrl:  user.avatarUrl ?? null,
      contactNo:  user.contactNo ?? null,
      birthDay:   user.birthDay?.toISOString().split('T')[0] ?? null,
      gender:     user.gender ?? null,
      organizationId: user.organizationId?.toString() ?? null,
      isOnline:   user.isOnline,
      domainId,
    });
  } catch (err) {
    console.error('[GET /users/:userId] Error:', req.params.userId, err);
    next(err);
  }
});
const CreateUserSchema = z.object({
  firstName:  z.string().min(1),
  lastName:   z.string().min(1),
  email:      z.string().email(),
  role:       z.enum(['doctor', 'patient', 'admin', 'h_admin']),
  condition:  z.string().optional(), // For patients
  specialization: z.string().optional(), // For doctors (unused in DB but stored in notes)
  organizationId: z.coerce.bigint().optional(),
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = CreateUserSchema.parse(req.body);

    const existing = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (existing) {
      const err: AppError = new Error('A user with that email already exists');
      err.statusCode = 409;
      throw err;
    }

    const newUser = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          email: body.email.toLowerCase(),
          firstName: body.firstName,
          lastName: body.lastName,
          role: body.role,
          organizationId: body.organizationId ?? null,
        },
      });
      if (body.role === 'doctor') {
        await tx.doctor.create({ data: { userId: u.id, organizationId: body.organizationId ?? null } });
      } else if (body.role === 'patient') {
        await tx.patient.create({ data: { userId: u.id, organizationId: body.organizationId ?? null } });
      }
      return tx.user.findUnique({
        where: { id: u.id },
        include: { doctor: { select: { doctorId: true } }, patient: { select: { id: true } } },
      });
    });

    if (!newUser) throw new Error('User creation failed');

    const domainId =
      newUser.role === 'doctor'  ? newUser.doctor?.doctorId?.toString() :
      newUser.role === 'patient' ? newUser.patient?.id?.toString()       :
      undefined;

    res.status(201).json({
      id:        newUser.id.toString(),
      firstName: newUser.firstName,
      lastName:  newUser.lastName,
      name:      `${newUser.firstName} ${newUser.lastName}`,
      email:     newUser.email,
      role:      newUser.role,
      domainId,
    });
  } catch (err) {
    next(err);
  }
});

// ── DELETE /users/:userId ────────────────────────────────────────────────────
router.delete('/:userId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await resolveUserId(req.params.userId);

    // Cascade deletes depend on DB constraints. Here we do a simple deleteMany on related tables first.
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      const err: AppError = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    await prisma.user.delete({ where: { id: userId } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
