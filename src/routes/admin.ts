/**
 * Admin routes for user and role management.
 * Requires authentication and admin role.
 */

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { AuthService } from '../db/authService';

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

  return router;
}
