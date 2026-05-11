/**
 * Admin routes for user and role management.
 * Requires authentication and admin role.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthService } from '../db/authService';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const roleManagementSchema = z.object({
  roles: z.array(z.string().min(1)).min(1, 'At least one role is required'),
});

type RoleManagementRequest = z.infer<typeof roleManagementSchema>;

export function createAdminRouter(authService: AuthService): Router {
  const router = Router();

  /**
   * POST /api/v1/admin/users/:sub/roles/set
   * Set exact realm roles for a user (replaces all existing roles).
   * Body: { roles: string[] }
   * Example: { roles: ['doctor', 'admin'] }
   */
  router.post('/users/:sub/roles/set', async (req: Request, res: Response) => {
    try {
      const { sub } = req.params;
      
      // Validate request body
      const validation = roleManagementSchema.safeParse(req.body);
      if (!validation.success) {
        return res.status(400).json({
          success: false,
          message: 'Invalid request',
          errors: validation.error.errors,
        });
      }

      const { roles } = validation.data as RoleManagementRequest;

      // Call AuthService to set roles
      await authService.setKeycloakUserRolesBySub(sub, roles);

      res.json({
        success: true,
        message: `Roles set for user ${sub}`,
        roles,
      });
    } catch (error) {
      console.error('Error setting user roles:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      res.status(500).json({
        success: false,
        message: 'Failed to set user roles',
        error: errorMessage,
      });
    }
  });

  /**
   * POST /api/v1/admin/users/:sub/roles/add
   * Add roles to a user (keeps existing roles).
   * Body: { roles: string[] }
   * Example: { roles: ['medical'] }
   */
  router.post('/users/:sub/roles/add', async (req: Request, res: Response) => {
    try {
      const { sub } = req.params;

      // Validate request body
      const validation = roleManagementSchema.safeParse(req.body);
      if (!validation.success) {
        return res.status(400).json({
          success: false,
          message: 'Invalid request',
          errors: validation.error.errors,
        });
      }

      const { roles } = validation.data as RoleManagementRequest;

      // Call AuthService to add roles
      await authService.addKeycloakUserRolesBySub(sub, roles);

      res.json({
        success: true,
        message: `Roles added for user ${sub}`,
        roles,
      });
    } catch (error) {
      console.error('Error adding user roles:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      res.status(500).json({
        success: false,
        message: 'Failed to add user roles',
        error: errorMessage,
      });
    }
  });

  /**
   * POST /api/v1/admin/users/:sub/roles/remove
   * Remove specific roles from a user.
   * Body: { roles: string[] }
   * Example: { roles: ['medical'] }
   */
  router.post('/users/:sub/roles/remove', async (req: Request, res: Response) => {
    try {
      const { sub } = req.params;

      // Validate request body
      const validation = roleManagementSchema.safeParse(req.body);
      if (!validation.success) {
        return res.status(400).json({
          success: false,
          message: 'Invalid request',
          errors: validation.error.errors,
        });
      }

      const { roles } = validation.data as RoleManagementRequest;

      // Call AuthService to remove roles
      await authService.removeKeycloakUserRolesBySub(sub, roles);

      res.json({
        success: true,
        message: `Roles removed for user ${sub}`,
        roles,
      });
    } catch (error) {
      console.error('Error removing user roles:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      res.status(500).json({
        success: false,
        message: 'Failed to remove user roles',
        error: errorMessage,
      });
    }
  });

  const CreateUserSchema = z.object({
    firstName:  z.string().min(1),
    lastName:   z.string().min(1),
    email:      z.string().email(),
    password:   z.string().min(1),
    role:       z.enum(['doctor', 'patient', 'admin', 'h_admin']),
    condition:  z.string().optional(),
    specialization: z.string().optional(),
    organizationId: z.coerce.bigint().optional(),
  });

  /**
   * POST /api/v1/admin/users
   * Create a new user in Keycloak and the database.
   */
  router.post('/users', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = CreateUserSchema.parse(req.body);

      // Check if user exists in DB
      const existing = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
      if (existing) {
        const err: AppError = new Error('A user with that email already exists');
        err.statusCode = 409;
        throw err;
      }

      // Create in Keycloak
      const sub = await authService.createKeycloakUser({
        email: body.email,
        firstName: body.firstName,
        lastName: body.lastName,
        password: body.password,
      });

      // Assign Keycloak Role
      await authService.setKeycloakUserRolesBySub(sub, [body.role]);

      // Create in DB
      const newUser = await prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            email: body.email.toLowerCase(),
            keycloakSub: sub,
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

      if (!newUser) throw new Error('User creation failed in database');

      // Link auth subject
      const authSubject = await authService.upsertAuthSubject(sub);
      if (body.role === 'doctor') {
          await authService.linkAuthSubjectToDoctor(authSubject.id, newUser.email);
      } else if (body.role === 'patient') {
          await authService.linkAuthSubjectToPatient(authSubject.id, newUser.email);
      }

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
      console.error('Error creating user:', err);
      next(err);
    }
  });

  /**
   * GET /api/v1/admin/health
   * Simple health check for admin routes.
   */
  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      success: true,
      message: 'Admin routes are healthy',
    });
  });

  // ── Pending-user approval workflow ─────────────────────────────────────────

  /**
   * GET /api/v1/admin/users/pending
   * Return all users whose role is 'unapproved', waiting for admin review.
   */
  router.get('/users/pending', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const users = await prisma.user.findMany({
        where: { role: 'unapproved' },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true, firstName: true, lastName: true, email: true,
          keycloakSub: true, createdAt: true,
        },
      });

      res.json(users.map((u) => ({
        id:          u.id.toString(),
        firstName:   u.firstName,
        lastName:    u.lastName,
        name:        `${u.firstName} ${u.lastName}`,
        email:       u.email,
        keycloakSub: u.keycloakSub,
        createdAt:   u.createdAt.toISOString(),
      })));
    } catch (err) {
      next(err);
    }
  });

  const ApproveUserSchema = z.object({
    role:           z.enum(['doctor', 'patient', 'admin', 'h_admin']),
    organizationId: z.string().min(1, 'Organization is required'),
  });

  /**
   * POST /api/v1/admin/users/:userId/approve
   * Approve an unapproved user: assign role + organization, update Keycloak role,
   * and create the doctor/patient profile row if needed.
   */
  router.post('/users/:userId/approve', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = BigInt(req.params.userId);
      const body = ApproveUserSchema.parse(req.body);

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, keycloakSub: true, email: true },
      });

      if (!user) {
        const err: AppError = new Error('User not found');
        err.statusCode = 404;
        throw err;
      }

      if (user.role !== 'unapproved') {
        const err: AppError = new Error('User is already approved');
        err.statusCode = 409;
        throw err;
      }

      const orgId = BigInt(body.organizationId);

      // Update DB: role + organization
      const updated = await prisma.$transaction(async (tx) => {
        const u = await tx.user.update({
          where: { id: userId },
          data: { role: body.role, organizationId: orgId },
        });

        if (body.role === 'doctor') {
          await tx.doctor.upsert({
            where: { userId },
            create: { userId, organizationId: orgId },
            update: { organizationId: orgId },
          });
        } else if (body.role === 'patient') {
          await tx.patient.upsert({
            where: { userId },
            create: { userId, organizationId: orgId },
            update: { organizationId: orgId },
          });
        }

        return u;
      });

      // Update Keycloak role if sub is available
      if (user.keycloakSub) {
        try {
          await authService.setKeycloakUserRolesBySub(user.keycloakSub, [body.role]);
        } catch (kcErr) {
          // Log but don't fail the approval — admin can fix Keycloak separately
          console.error(`[Admin] Keycloak role update failed for sub ${user.keycloakSub}:`, kcErr);
        }
      }

      res.json({
        success: true,
        message: `User approved as ${body.role}`,
        userId: updated.id.toString(),
        role: updated.role,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * DELETE /api/v1/admin/users/:userId
   * Reject an unapproved user: permanently delete from the database.
   */
  router.delete('/users/:userId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = BigInt(req.params.userId);

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, email: true },
      });

      if (!user) {
        const err: AppError = new Error('User not found');
        err.statusCode = 404;
        throw err;
      }

      await prisma.user.delete({ where: { id: userId } });

      res.json({ success: true, message: `User ${user.email} deleted` });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
