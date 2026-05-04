/**
 * Example Route: Doctors
 * Demonstrates how to use authentication and role-based authorization.
 */

import { Router, Request, Response } from 'express';
import { SessionStore } from '../auth/sessionStore';
import { AuthService } from '../db/authService';
import { createRoleAuthorizationMiddleware } from '../auth/middleware';

export function createDoctorsRouter(
  sessionStore: SessionStore,
  authService: AuthService
): Router {
  const router = Router();

  // Middleware: Only doctors and admins can access these routes
  const requireDoctorRole = createRoleAuthorizationMiddleware(sessionStore, [
    'doctor',
    'admin',
  ]);

  /**
   * GET /api/doctors/profile
   * Get current doctor's profile information.
   */
  router.get('/profile', requireDoctorRole, async (req: Request, res: Response) => {
    try {
      if (!req.user?.auth_subject_id) {
        return res.status(404).json({
          success: false,
          message: 'Doctor not linked to auth subject',
        });
      }

      const doctor = await authService.getDoctorByAuthSubject(req.user.auth_subject_id);

      if (!doctor) {
        return res.status(404).json({
          success: false,
          message: 'Doctor profile not found',
        });
      }

      res.json({
        success: true,
        doctor: {
          id: doctor.id,
          name: req.user.name,
          email: req.user.email,
          ...doctor,
        },
      });
    } catch (error) {
      console.error('Error fetching doctor profile:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching doctor profile',
      });
    }
  });

  /**
   * GET /api/doctors/patients
   * Get list of patients for this doctor.
   * (Example - implement based on your business logic)
   */
  router.get('/patients', requireDoctorRole, async (req: Request, res: Response) => {
    try {
      // TODO: Fetch patients assigned to this doctor
      // Use req.user.sub to identify the doctor

      res.json({
        success: true,
        patients: [],
      });
    } catch (error) {
      console.error('Error fetching doctor patients:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching patients',
      });
    }
  });

  /**
   * POST /api/doctors/patients/:patientId/prescribe
   * Create a prescription for a patient.
   * (Example - implement based on your business logic)
   */
  router.post('/patients/:patientId/prescribe', requireDoctorRole, async (req: Request, res: Response) => {
    try {
      const { patientId } = req.params;
      const { medication, dosage, duration } = req.body;

      // TODO: Create prescription in database
      // Verify that doctor has access to this patient

      res.json({
        success: true,
        prescription: {
          id: 1,
          patientId,
          medication,
          dosage,
          duration,
        },
      });
    } catch (error) {
      console.error('Error creating prescription:', error);
      res.status(500).json({
        success: false,
        message: 'Error creating prescription',
      });
    }
  });

  return router;
}
