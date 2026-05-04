/**
 * Example Route: Patients
 * Demonstrates how to use authentication and role-based authorization.
 */

import { Router, Request, Response } from 'express';
import { SessionStore } from '../auth/sessionStore';
import { AuthService } from '../db/authService';
import { createRoleAuthorizationMiddleware } from '../auth/middleware';

export function createPatientsRouter(
  sessionStore: SessionStore,
  authService: AuthService
): Router {
  const router = Router();

  // Middleware: Only patients and admins can access these routes
  const requirePatientRole = createRoleAuthorizationMiddleware(sessionStore, [
    'patient',
    'admin',
  ]);

  /**
   * GET /api/patients/profile
   * Get current patient's profile information.
   */
  router.get('/profile', requirePatientRole, async (req: Request, res: Response) => {
    try {
      if (!req.user?.auth_subject_id) {
        return res.status(404).json({
          success: false,
          message: 'Patient not linked to auth subject',
        });
      }

      const patient = await authService.getPatientByAuthSubject(req.user.auth_subject_id);

      if (!patient) {
        return res.status(404).json({
          success: false,
          message: 'Patient profile not found',
        });
      }

      res.json({
        success: true,
        patient: {
          id: patient.id,
          name: req.user.name,
          email: req.user.email,
          ...patient,
        },
      });
    } catch (error) {
      console.error('Error fetching patient profile:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching patient profile',
      });
    }
  });

  /**
   * GET /api/patients/vitals
   * Get patient's vital measurements.
   * (Example - implement based on your business logic)
   */
  router.get('/vitals', requirePatientRole, async (req: Request, res: Response) => {
    try {
      if (!req.user?.auth_subject_id) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized',
        });
      }

      // TODO: Fetch vitals for this patient
      // Use req.user.sub to identify the patient

      res.json({
        success: true,
        vitals: [],
      });
    } catch (error) {
      console.error('Error fetching vitals:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching vitals',
      });
    }
  });

  /**
   * POST /api/patients/vitals
   * Record a new vital measurement.
   * (Example - implement based on your business logic)
   */
  router.post('/vitals', requirePatientRole, async (req: Request, res: Response) => {
    try {
      if (!req.user?.auth_subject_id) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized',
        });
      }

      const { heartRate, bloodPressure, temperature, timestamp } = req.body;

      // TODO: Insert new vital into database
      // Link to current patient using req.user.auth_subject_id

      res.json({
        success: true,
        vital: {
          id: 1,
          heartRate,
          bloodPressure,
          temperature,
          timestamp,
        },
      });
    } catch (error) {
      console.error('Error recording vital:', error);
      res.status(500).json({
        success: false,
        message: 'Error recording vital',
      });
    }
  });

  /**
   * GET /api/patients/doctors
   * Get list of assigned doctors.
   * (Example - implement based on your business logic)
   */
  router.get('/doctors', requirePatientRole, async (req: Request, res: Response) => {
    try {
      // TODO: Fetch doctors assigned to this patient

      res.json({
        success: true,
        doctors: [],
      });
    } catch (error) {
      console.error('Error fetching doctors:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching doctors',
      });
    }
  });

  return router;
}
