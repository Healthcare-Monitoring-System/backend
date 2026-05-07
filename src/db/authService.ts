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
import axios from 'axios';
import { authConfig } from '../auth/config';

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

export class AuthService {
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
          SET last_seen_at = NOW()
          WHERE sub = ${sub}
          RETURNING *
        `
      );
      return updated[0];
    }

    const created = await prisma.$queryRaw<AuthSubject[]>(
      Prisma.sql`
        INSERT INTO auth_subjects (sub, first_seen_at, last_seen_at)
        VALUES (${sub}, NOW(), NOW())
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