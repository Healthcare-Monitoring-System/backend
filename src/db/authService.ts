/**
 * Database service layer for authentication and identity operations.
 * Handles CRUD operations on auth_subjects, doctors, and patients.
 */

import { Pool } from 'pg';

export interface AuthSubject {
  id: number;
  sub: string;
  first_seen_at: string;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

export class AuthService {
  constructor(private pool: Pool) {}

  /**
   * Upsert an auth subject by sub claim.
   * Returns the auth_subject record.
   */
  async upsertAuthSubject(sub: string): Promise<AuthSubject> {
    try {
      // Check if exists
      const existingResult = await this.pool.query(
        'SELECT * FROM auth_subjects WHERE sub = $1',
        [sub]
      );

      if (existingResult.rows.length > 0) {
        // Update last_seen_at
        const updateResult = await this.pool.query(
          `UPDATE auth_subjects 
           SET last_seen_at = NOW(), updated_at = NOW() 
           WHERE sub = $1 
           RETURNING *`,
          [sub]
        );
        return updateResult.rows[0];
      }

      // Create new auth subject
      const createResult = await this.pool.query(
        `INSERT INTO auth_subjects (sub, first_seen_at, last_seen_at, created_at, updated_at)
         VALUES ($1, NOW(), NOW(), NOW(), NOW())
         RETURNING *`,
        [sub]
      );

      return createResult.rows[0];
    } catch (error) {
      console.error('Error upserting auth subject:', error);
      throw error;
    }
  }

  /**
   * Get auth subject by sub claim.
   */
  async getAuthSubjectBySub(sub: string): Promise<AuthSubject | null> {
    try {
      const result = await this.pool.query(
        'SELECT * FROM auth_subjects WHERE sub = $1',
        [sub]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error getting auth subject by sub:', error);
      throw error;
    }
  }

  /**
   * Get auth subject by ID.
   */
  async getAuthSubjectById(id: number): Promise<AuthSubject | null> {
    try {
      const result = await this.pool.query(
        'SELECT * FROM auth_subjects WHERE id = $1',
        [id]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error getting auth subject by id:', error);
      throw error;
    }
  }

  /**
   * Link an auth subject to a doctor record by email.
   * Returns true if link was created/updated, false if doctor not found.
   */
  async linkAuthSubjectToDoctor(
    authSubjectId: number,
    email: string
  ): Promise<boolean> {
    try {
      // Find doctor by email
      const doctorResult = await this.pool.query(
        'SELECT id FROM doctors WHERE email = $1',
        [email]
      );

      if (doctorResult.rows.length === 0) {
        console.log(`No doctor found with email: ${email}`);
        return false;
      }

      const doctorId = doctorResult.rows[0].id;

      // Update doctor with auth_subject_id
      await this.pool.query(
        'UPDATE doctors SET auth_subject_id = $1 WHERE id = $2',
        [authSubjectId, doctorId]
      );

      return true;
    } catch (error) {
      console.error('Error linking auth subject to doctor:', error);
      return false;
    }
  }

  /**
   * Link an auth subject to a patient record by email.
   * Returns true if link was created/updated, false if patient not found.
   */
  async linkAuthSubjectToPatient(
    authSubjectId: number,
    email: string
  ): Promise<boolean> {
    try {
      // Find patient by email
      const patientResult = await this.pool.query(
        'SELECT id FROM patients WHERE email = $1',
        [email]
      );

      if (patientResult.rows.length === 0) {
        console.log(`No patient found with email: ${email}`);
        return false;
      }

      const patientId = patientResult.rows[0].id;

      // Update patient with auth_subject_id
      await this.pool.query(
        'UPDATE patients SET auth_subject_id = $1 WHERE id = $2',
        [authSubjectId, patientId]
      );

      return true;
    } catch (error) {
      console.error('Error linking auth subject to patient:', error);
      return false;
    }
  }

  /**
   * Get doctor record linked to an auth subject.
   */
  async getDoctorByAuthSubject(authSubjectId: number): Promise<any | null> {
    try {
      const result = await this.pool.query(
        'SELECT * FROM doctors WHERE auth_subject_id = $1',
        [authSubjectId]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error getting doctor by auth subject:', error);
      throw error;
    }
  }

  /**
   * Get patient record linked to an auth subject.
   */
  async getPatientByAuthSubject(authSubjectId: number): Promise<any | null> {
    try {
      const result = await this.pool.query(
        'SELECT * FROM patients WHERE auth_subject_id = $1',
        [authSubjectId]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error getting patient by auth subject:', error);
      throw error;
    }
  }

  /**
   * Delete an auth subject (cascades based on FK constraints).
   */
  async deleteAuthSubject(id: number): Promise<void> {
    try {
      await this.pool.query('DELETE FROM auth_subjects WHERE id = $1', [id]);
    } catch (error) {
      console.error('Error deleting auth subject:', error);
      throw error;
    }
  }
}
