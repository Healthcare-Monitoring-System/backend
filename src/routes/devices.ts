/**
 * Devices Routes
 * Handles IoT medical device connections and data.
 */

import { Router, Request, Response } from 'express';
import { SessionStore } from '../auth/sessionStore';
import { createAuthenticationMiddleware } from '../auth/middleware';

export function createDevicesRouter(sessionStore: SessionStore): Router {
  const router = Router();

  // Middleware: Require authentication for all routes
  const requireAuth = createAuthenticationMiddleware(sessionStore);

  /**
   * GET /api/devices
   * Get all devices connected for the current user.
   */
  router.get('/', requireAuth, async (req: Request, res: Response) => {
    try {
      // TODO: Fetch devices for current user
      // Use req.user.sub to identify the user

      res.json({
        success: true,
        devices: [],
      });
    } catch (error) {
      console.error('Error fetching devices:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching devices',
      });
    }
  });

  /**
   * POST /api/devices
   * Register a new device.
   */
  router.post('/', requireAuth, async (req: Request, res: Response) => {
    try {
      const { deviceType, deviceName } = req.body;

      // TODO: Create device in database
      // Link to current user using req.user.sub

      res.json({
        success: true,
        device: {
          id: 1,
          deviceType,
          deviceName,
        },
      });
    } catch (error) {
      console.error('Error registering device:', error);
      res.status(500).json({
        success: false,
        message: 'Error registering device',
      });
    }
  });

  return router;
}
