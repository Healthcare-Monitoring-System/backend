/**
 * Database service layer for authentication and identity operations.
 * Handles CRUD operations on auth_subjects, doctors, and patients.
 *
 * NOTE: auth_subjects is a legacy OIDC table that is not modelled in
 * schema.prisma. Operations against it use prisma.$queryRaw / $executeRaw
 * with tagged-template parameterised queries (safe from SQL injection).
 * All other operations use standard Prisma model queries.
 */

import { prisma } from '../lib/prisma';
import { Prisma } from '@prisma/client';

export interface AuthSubject {
  id: number;
  sub: string;
  first_seen_at: string;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

export class AuthService {
  /**
   * Upsert an auth subject by sub claim.
   * Returns the auth_subject record.
   */
  async upsertAuthSubject(sub: string): Promise<AuthSubject> {
    const existing = await prisma.$queryRaw<AuthSubject[]>(
      Prisma.sql`SELECT * FROM auth_subjects WHERE sub = ${sub}`
    );

    if (existing.length > 0) {
      const updated = await prisma.$queryRaw<AuthSubject[]>(
        Prisma.sql`
          UPDATE auth_subjects
          SET last_seen_at = NOW(), updated_at = NOW()
          WHERE sub = ${sub}
          RETURNING *
        `
      );
      return updated[0];
    }

    const created = await prisma.$queryRaw<AuthSubject[]>(
      Prisma.sql`
        INSERT INTO auth_subjects (sub, first_seen_at, last_seen_at, created_at, updated_at)
        VALUES (${sub}, NOW(), NOW(), NOW(), NOW())
        RETURNING *
      `
    );
    return created[0];
  }

  /**
   * Get auth subject by sub claim.
   */
  async getAuthSubjectBySub(sub: string): Promise<AuthSubject | null> {
    const rows = await prisma.$queryRaw<AuthSubject[]>(
      Prisma.sql`SELECT * FROM auth_subjects WHERE sub = ${sub}`
    );
    return rows[0] ?? null;
  }

  /**
   * Get auth subject by ID.
   */
  async getAuthSubjectById(id: number): Promise<AuthSubject | null> {
    const rows = await prisma.$queryRaw<AuthSubject[]>(
      Prisma.sql`SELECT * FROM auth_subjects WHERE id = ${id}`
    );
    return rows[0] ?? null;
  }

  /**
   * Link an auth subject to a doctor record by email.
   * Returns true if link was created/updated, false if doctor not found.
   * Note: auth_subject_id is a legacy OIDC column not in schema.prisma;
   * it is updated via $executeRaw.
   */
  async linkAuthSubjectToDoctor(
    authSubjectId: number,
    email: string
  ): Promise<boolean> {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { doctor: { select: { doctorId: true } } },
    });

    if (!user?.doctor) {
      console.log(`No doctor found with email: ${email}`);
      return false;
    }

    await prisma.$executeRaw(
      Prisma.sql`UPDATE doctor SET auth_subject_id = ${authSubjectId} WHERE doctor_id = ${user.doctor.doctorId}`
    );
    return true;
  }

  /**
   * Link an auth subject to a patient record by email.
   * Returns true if link was created/updated, false if patient not found.
   */
  async linkAuthSubjectToPatient(
    authSubjectId: number,
    email: string
  ): Promise<boolean> {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { patient: { select: { id: true } } },
    });

    if (!user?.patient) {
      console.log(`No patient found with email: ${email}`);
      return false;
    }

    await prisma.$executeRaw(
      Prisma.sql`UPDATE patients SET auth_subject_id = ${authSubjectId} WHERE id = ${user.patient.id}`
    );
    return true;
  }

  /**
   * Get doctor record linked to an auth subject.
   */
  async getDoctorByAuthSubject(authSubjectId: number): Promise<unknown | null> {
    const rows = await prisma.$queryRaw<unknown[]>(
      Prisma.sql`SELECT * FROM doctor WHERE auth_subject_id = ${authSubjectId}`
    );
    return rows[0] ?? null;
  }

  /**
   * Get patient record linked to an auth subject.
   */
  async getPatientByAuthSubject(authSubjectId: number): Promise<unknown | null> {
    const rows = await prisma.$queryRaw<unknown[]>(
      Prisma.sql`SELECT * FROM patients WHERE auth_subject_id = ${authSubjectId}`
    );
    return rows[0] ?? null;
  }

  /**
   * Delete an auth subject (cascades based on FK constraints).
   */
  async deleteAuthSubject(id: number): Promise<void> {
    await prisma.$executeRaw(
      Prisma.sql`DELETE FROM auth_subjects WHERE id = ${id}`
    );
  }
}