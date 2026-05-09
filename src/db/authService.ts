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
import { Prisma, UserRole } from '@prisma/client';
import axios from 'axios';
import { authConfig } from '../auth/config';
import { UserClaims } from '../auth/jwt';

export interface AuthSubject {
  id: number;
  sub: string;
  first_seen_at: string;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

interface KeycloakRoleRepresentation {
  id: string;
  name: string;
  description?: string;
  composite?: boolean;
  clientRole?: boolean;
  containerId?: string;
}

export interface KeycloakLoginSyncResult {
  authSubject: AuthSubject;
  user: {
    id: bigint;
    email: string;
    firstName: string;
    lastName: string;
    role: UserRole;
  };
  createdUser: boolean;
  createdDoctorProfile: boolean;
  createdPatientProfile: boolean;
}

export class AuthService {
  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  private resolveNameParts(claims: Pick<UserClaims, 'email' | 'name' | 'given_name' | 'family_name' | 'first_name' | 'last_name' | 'preferred_username'>) {
    const nameParts = (claims.name || '').trim().split(/\s+/).filter(Boolean);
    const emailLocalPart = claims.email.split('@')[0]?.trim() || '';

    const firstName =
      claims.given_name?.trim() ||
      claims.first_name?.trim() ||
      nameParts[0] ||
      claims.preferred_username?.trim() ||
      emailLocalPart ||
      'User';

    const lastName =
      claims.family_name?.trim() ||
      claims.last_name?.trim() ||
      nameParts.slice(1).join(' ') ||
      '';

    return { firstName, lastName };
  }

  private async upsertAuthSubjectInTx(
    tx: Prisma.TransactionClient,
    sub: string
  ): Promise<AuthSubject> {
    const rows = await tx.$queryRaw<AuthSubject[]>(
      Prisma.sql`
        INSERT INTO auth_subjects (sub, first_seen_at, last_seen_at)
        VALUES (${sub}, NOW(), NOW())
        ON CONFLICT (sub)
        DO UPDATE SET last_seen_at = NOW(), updated_at = NOW()
        RETURNING *
      `
    );

    const authSubject = rows[0];
    if (!authSubject) {
      throw new Error('Failed to upsert auth subject');
    }

    return authSubject;
  }

  private async getKeycloakAdminAccessToken(): Promise<string> {
    if (!authConfig.adminClientId || !authConfig.adminClientSecret) {
      throw new Error('Keycloak admin client credentials are not configured');
    }

    const tokenUrl = `${authConfig.keycloakUrl}/realms/${authConfig.keycloakRealm}/protocol/openid-connect/token`;
    const response = await axios.post(
      tokenUrl,
      new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: authConfig.adminClientId,
        client_secret: authConfig.adminClientSecret,
      }).toString(),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      }
    );

    if (!response.data?.access_token) {
      throw new Error('Failed to obtain Keycloak admin access token');
    }

    return response.data.access_token as string;
  }

  private async getKeycloakUserBySub(sub: string): Promise<{ id: string; username?: string } | null> {
    const accessToken = await this.getKeycloakAdminAccessToken();
    const userUrl = `${authConfig.keycloakUrl}/admin/realms/${authConfig.keycloakRealm}/users/${encodeURIComponent(sub)}`;

    try {
      const response = await axios.get(userUrl, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      return response.data as { id: string; username?: string };
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        return null;
      }
      throw error;
    }
  }

  private async getRealmRoleRepresentation(roleName: string): Promise<KeycloakRoleRepresentation> {
    const accessToken = await this.getKeycloakAdminAccessToken();
    const roleUrl = `${authConfig.keycloakUrl}/admin/realms/${authConfig.keycloakRealm}/roles/${encodeURIComponent(roleName)}`;
    const response = await axios.get(roleUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    return response.data as KeycloakRoleRepresentation;
  }

  private async getCurrentRealmRoles(userId: string): Promise<KeycloakRoleRepresentation[]> {
    const accessToken = await this.getKeycloakAdminAccessToken();
    const rolesUrl = `${authConfig.keycloakUrl}/admin/realms/${authConfig.keycloakRealm}/users/${encodeURIComponent(userId)}/role-mappings/realm`;
    const response = await axios.get(rolesUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    return (response.data as KeycloakRoleRepresentation[]) || [];
  }

  private async addRealmRoles(userId: string, roleNames: string[]): Promise<void> {
    if (roleNames.length === 0) {
      return;
    }

    const accessToken = await this.getKeycloakAdminAccessToken();
    const roles = await Promise.all(roleNames.map((roleName) => this.getRealmRoleRepresentation(roleName)));
    const rolesUrl = `${authConfig.keycloakUrl}/admin/realms/${authConfig.keycloakRealm}/users/${encodeURIComponent(userId)}/role-mappings/realm`;

    await axios.post(rolesUrl, roles, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
    });
  }

  private async removeRealmRoles(userId: string, roleNames: string[]): Promise<void> {
    if (roleNames.length === 0) {
      return;
    }

    const accessToken = await this.getKeycloakAdminAccessToken();
    const currentRoles = await this.getCurrentRealmRoles(userId);
    const rolesToRemove = currentRoles.filter((role) => roleNames.includes(role.name));

    if (rolesToRemove.length === 0) {
      return;
    }

    const rolesUrl = `${authConfig.keycloakUrl}/admin/realms/${authConfig.keycloakRealm}/users/${encodeURIComponent(userId)}/role-mappings/realm`;
    await axios.delete(rolesUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      data: rolesToRemove,
    });
  }

  async setKeycloakUserRolesBySub(sub: string, roleNames: string[]): Promise<void> {
    const user = await this.getKeycloakUserBySub(sub);
    if (!user) {
      throw new Error(`Keycloak user not found for sub: ${sub}`);
    }

    const uniqueRoleNames = [...new Set(roleNames)].filter(Boolean);
    const currentRoles = await this.getCurrentRealmRoles(user.id);
    const currentRoleNames = new Set(currentRoles.map((role) => role.name));
    const desiredRoleNames = new Set(uniqueRoleNames);

    const rolesToAdd = uniqueRoleNames.filter((roleName) => !currentRoleNames.has(roleName));
    const rolesToRemove = currentRoles
      .map((role) => role.name)
      .filter((roleName) => !desiredRoleNames.has(roleName));

    await this.addRealmRoles(user.id, rolesToAdd);
    await this.removeRealmRoles(user.id, rolesToRemove);
  }

  async addKeycloakUserRolesBySub(sub: string, roleNames: string[]): Promise<void> {
    const user = await this.getKeycloakUserBySub(sub);
    if (!user) {
      throw new Error(`Keycloak user not found for sub: ${sub}`);
    }

    const uniqueRoleNames = [...new Set(roleNames)].filter(Boolean);
    await this.addRealmRoles(user.id, uniqueRoleNames);
  }

  async removeKeycloakUserRolesBySub(sub: string, roleNames: string[]): Promise<void> {
    const user = await this.getKeycloakUserBySub(sub);
    if (!user) {
      throw new Error(`Keycloak user not found for sub: ${sub}`);
    }

    const uniqueRoleNames = [...new Set(roleNames)].filter(Boolean);
    await this.removeRealmRoles(user.id, uniqueRoleNames);
  }

  async createKeycloakUser(payload: any): Promise<string> {
    const accessToken = await this.getKeycloakAdminAccessToken();
    const usersUrl = `${authConfig.keycloakUrl}/admin/realms/${authConfig.keycloakRealm}/users`;

    try {
      await axios.post(
        usersUrl,
        {
          username: payload.email,
          email: payload.email,
          firstName: payload.firstName,
          lastName: payload.lastName,
          enabled: true,
          credentials: [
            {
              type: 'password',
              value: payload.password,
              temporary: false,
            },
          ],
        },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        }
      );
    } catch (e: any) {
      if (e.response?.status === 409) {
        throw new Error('User already exists in Keycloak');
      }
      throw e;
    }

    const usersListUrl = `${authConfig.keycloakUrl}/admin/realms/${authConfig.keycloakRealm}/users?username=${encodeURIComponent(payload.email)}&exact=true`;
    const response = await axios.get(usersListUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    
    if (response.data && response.data.length > 0) {
      return response.data[0].id;
    }
    
    throw new Error('Failed to retrieve Keycloak user after creation');
  }

  async syncKeycloakLogin(
    claims: UserClaims,
    role: UserRole
  ): Promise<KeycloakLoginSyncResult> {
    const email = this.normalizeEmail(claims.email);
    if (!email) {
      throw new Error('Keycloak token is missing an email address');
    }

    const { firstName, lastName } = this.resolveNameParts(claims);

    return prisma.$transaction(async (tx) => {
      const authSubject = await this.upsertAuthSubjectInTx(tx, claims.sub);

      const existingUser = await tx.user.findUnique({
        where: { email },
        select: { id: true },
      });

      const user = await tx.user.upsert({
        where: { email },
        create: {
          email,
          firstName,
          lastName,
          role,
        },
        update: {
          firstName,
          lastName,
          role,
        },
      });

      let createdDoctorProfile = false;
      let createdPatientProfile = false;

      if (role === 'doctor') {
        const existingDoctor = await tx.doctor.findUnique({
          where: { userId: user.id },
          select: { doctorId: true },
        });

        const doctor = await tx.doctor.upsert({
          where: { userId: user.id },
          create: {
            userId: user.id,
            organizationId: user.organizationId ?? null,
          },
          update: {
            organizationId: user.organizationId ?? null,
          },
        });

        createdDoctorProfile = !existingDoctor;

        await tx.$executeRaw(
          Prisma.sql`UPDATE doctor SET auth_subject_id = ${authSubject.id} WHERE doctor_id = ${doctor.doctorId}`
        );
      } else if (role === 'patient') {
        const existingPatient = await tx.patient.findUnique({
          where: { userId: user.id },
          select: { id: true },
        });

        const patient = await tx.patient.upsert({
          where: { userId: user.id },
          create: {
            userId: user.id,
            organizationId: user.organizationId ?? null,
          },
          update: {
            organizationId: user.organizationId ?? null,
          },
        });

        createdPatientProfile = !existingPatient;

        await tx.$executeRaw(
          Prisma.sql`UPDATE patients SET auth_subject_id = ${authSubject.id} WHERE id = ${patient.id}`
        );
      }

      return {
        authSubject,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
        },
        createdUser: !existingUser,
        createdDoctorProfile,
        createdPatientProfile,
      };
    });
  }

  /**
   * Upsert an auth subject by sub claim.
   * Returns the auth_subject record.
   */
  async upsertAuthSubject(sub: string): Promise<AuthSubject> {
    return this.upsertAuthSubjectInTx(prisma, sub);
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
    const normalizedEmail = this.normalizeEmail(email);
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        role: true,
        organizationId: true,
        doctor: { select: { doctorId: true } },
      },
    });

    if (!user) {
      throw new Error(`Cannot link doctor auth subject: app user not found for email ${normalizedEmail}`);
    }

    if (user.role !== 'doctor') {
      return false;
    }

    const doctor = await prisma.doctor.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        organizationId: user.organizationId ?? null,
      },
      update: {
        organizationId: user.organizationId ?? null,
      },
    });

    await prisma.$executeRaw(
      Prisma.sql`UPDATE doctor SET auth_subject_id = ${authSubjectId} WHERE doctor_id = ${doctor.doctorId}`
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
    const normalizedEmail = this.normalizeEmail(email);
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        role: true,
        organizationId: true,
        patient: { select: { id: true } },
      },
    });

    if (!user) {
      throw new Error(`Cannot link patient auth subject: app user not found for email ${normalizedEmail}`);
    }

    if (user.role !== 'patient') {
      return false;
    }

    const patient = await prisma.patient.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        organizationId: user.organizationId ?? null,
      },
      update: {
        organizationId: user.organizationId ?? null,
      },
    });

    await prisma.$executeRaw(
      Prisma.sql`UPDATE patients SET auth_subject_id = ${authSubjectId} WHERE id = ${patient.id}`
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