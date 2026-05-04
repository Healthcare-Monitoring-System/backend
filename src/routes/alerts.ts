/**
 * Alerts Routes
 * Handles medical alerts and notifications.
 */

import { Router, Request, Response } from 'express';
import { SessionStore } from '../auth/sessionStore';
import { createAuthenticationMiddleware } from '../auth/middleware';

export function createAlertsRouter(sessionStore: SessionStore): Router {
  const router = Router();

  // Middleware: Require authentication for all routes
  const requireAuth = createAuthenticationMiddleware(sessionStore);

  /**
   * GET /api/alerts
   * Get all alerts for the current user.
   */
  router.get('/', requireAuth, async (req: Request, res: Response) => {
    try {
      // TODO: Fetch alerts for current user
      // Use req.user.sub to identify the user

      res.json({
        success: true,
        alerts: [],
      });
    } catch (error) {
      console.error('Error fetching alerts:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching alerts',
      });
    }
  });

  return router;
}
