import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router();

// ---------------------------------------------------------------------------
// Shared demo password map — must match se-front-end/lib/api/mock/mockApi.ts
// In production this will be replaced by Keycloak.
// ---------------------------------------------------------------------------
const DEMO_PASSWORDS: Record<string, string> = {
  'doctor@test.com':  'password',
  'patient@test.com': 'password',
  'admin@test.com':   'password',
  'h_admin@test.com': 'password',
};

const LoginSchema = z.object({
  email:    z.string().email(),
  password: z.string().min(1),
});

// ── POST /auth/login ────────────────────────────────────────────────────────
router.post('/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = LoginSchema.parse(req.body);
    const normalised = email.toLowerCase();

    const expected = DEMO_PASSWORDS[normalised];
    if (!expected || expected !== password) {
      const err: AppError = new Error('Invalid email or password');
      err.statusCode = 401;
      throw err;
    }

    // Load user profile from DB
    const user = await prisma.user.findUnique({
      where: { email: normalised },
      select: {
        id: true, firstName: true, lastName: true, role: true,
        avatarUrl: true, organizationId: true, gender: true,
        birthDay: true, contactNo: true,
        doctor: { select: { doctorId: true } },
        patient: { select: { id: true } },
      },
    });

    if (!user) {
      const err: AppError = new Error('User profile not found in database');
      err.statusCode = 404;
      throw err;
    }

    const domainId =
      user.role === 'doctor'  ? user.doctor?.doctorId?.toString()  :
      user.role === 'patient' ? user.patient?.id?.toString()       :
      undefined;

    const token = `mock-jwt-${user.role}-${Date.now()}`;

    // Mark user online
    await prisma.user.update({ where: { id: user.id }, data: { isOnline: true } }).catch(() => {});

    res.json({
      user: {
        id:         user.id.toString(),
        name:       `${user.firstName} ${user.lastName}`,
        firstName:  user.firstName,
        lastName:   user.lastName,
        email:      normalised,
        role:       user.role,
        avatar:     user.avatarUrl ?? undefined,
        domainId,
        organizationId: user.organizationId?.toString() ?? undefined,
        contactNo:  user.contactNo ?? null,
        birthDay:   user.birthDay?.toISOString().split('T')[0] ?? null,
      },
      token,
    });
  } catch (err) {
    next(err);
  }
});

// ── POST /auth/logout ───────────────────────────────────────────────────────
router.post('/logout', async (req: Request, res: Response) => {
  try {
    const { email } = req.body as { email?: string };
    if (email) {
      await prisma.user.update({
        where: { email: email.toLowerCase() },
        data: { isOnline: false },
      }).catch(() => {});
    }
  } catch { /* ignore */ }
  res.json({ ok: true });
});

// ── POST /auth/register ─────────────────────────────────────────────────────
// Creates a new patient user (demo sign-up flow).
// In production this will be replaced by Keycloak.
const RegisterSchema = z.object({
  email:    z.string().email(),
  password: z.string().min(6),
  username: z.string().min(1),
  age:      z.number().int().min(1).max(120),
});

router.post('/register', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password, username } = RegisterSchema.parse(req.body);
    const normalised = email.toLowerCase();

    // Idempotent — if user already exists, just log them in
    const existing = await prisma.user.findUnique({
      where: { email: normalised },
      include: {
        patient: { select: { id: true } },
      },
    });

    if (existing) {
      const token = `mock-jwt-${existing.role}-${Date.now()}`;
      // Add to DEMO_PASSWORDS so login works immediately
      DEMO_PASSWORDS[normalised] = password;
      return res.json({
        user: {
          id:       existing.id.toString(),
          name:     `${existing.firstName} ${existing.lastName}`,
          email:    normalised,
          role:     existing.role,
          domainId: existing.patient?.id?.toString(),
        },
        token,
      });
    }

    // Create user + patient row in a transaction
    const nameParts = username.trim().split(' ');
    const firstName = nameParts[0] ?? username;
    const lastName  = nameParts.slice(1).join(' ') || '-';

    const newUser = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: { email: normalised, firstName, lastName, role: 'patient' },
      });
      await tx.patient.create({ data: { userId: u.id } });
      return tx.user.findUnique({
        where: { id: u.id },
        include: { patient: { select: { id: true } } },
      });
    });

    if (!newUser) throw new Error('User creation failed');

    DEMO_PASSWORDS[normalised] = password;
    const token = `mock-jwt-patient-${Date.now()}`;

    return res.status(201).json({
      user: {
        id:       newUser.id.toString(),
        name:     `${newUser.firstName} ${newUser.lastName}`,
        email:    normalised,
        role:     newUser.role,
        domainId: newUser.patient?.id?.toString(),
      },
      token,
    });
  } catch (err) {
    return next(err);
  }
});

// ── GET /auth/me ────────────────────────────────────────────────────────────
// Returns current user profile based on email query param (mock — no real session)
router.get('/me', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email } = req.query as { email?: string };
    if (!email) {
      const err: AppError = new Error('email query param required');
      err.statusCode = 400;
      throw err;
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: {
        id: true, firstName: true, lastName: true, role: true,
        avatarUrl: true, organizationId: true,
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
      id:       user.id.toString(),
      name:     `${user.firstName} ${user.lastName}`,
      email:    email.toLowerCase(),
      role:     user.role,
      avatar:   user.avatarUrl ?? undefined,
      domainId,
      organizationId: user.organizationId?.toString() ?? undefined,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
