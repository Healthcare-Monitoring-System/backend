/**
 * Database service layer for authentication and identity operations.
 * Handles CRUD operations on auth_subjects and user profile provisioning.
 *
 * NOTE: auth_subjects is a legacy OIDC table that is not modelled in
 * schema.prisma. Operations against it use prisma.$queryRaw.
 * Profile writes use only Prisma model fields from schema.prisma.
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
    keycloakSub: string | null;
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
    const keycloakSub = claims.sub?.trim();
    if (!keycloakSub) {
      throw new Error('Keycloak token is missing a subject');
    }

    const email = this.normalizeEmail(claims.email);
    if (!email) {
      throw new Error('Keycloak token is missing an email address');
    }

    const { firstName, lastName } = this.resolveNameParts(claims);

    return prisma.$transaction(async (tx) => {
      const authSubject = await this.upsertAuthSubjectInTx(tx, keycloakSub);

      const existingUserBySub = await tx.user.findUnique({
        where: { keycloakSub },
        select: { id: true },
      });

      const existingUserByEmail = existingUserBySub
        ? null
        : await tx.user.findUnique({
            where: { email },
            select: { id: true },
          });

      const existingUser = existingUserBySub ?? existingUserByEmail;

      // Determine the role to store in DB:
      // - New users always start as 'unapproved' (pending admin review).
      // - Existing users keep their current DB role UNLESS the JWT carries a
      //   promoted role (doctor/patient/admin/h_admin) and their DB role is
      //   still 'unapproved' — which means the admin already approved them in
      //   Keycloak but the DB hasn't been updated yet (edge-case recovery).
      // - Never downgrade an approved role back to 'unapproved' from the JWT.
      let roleToStore: UserRole;
      if (!existingUser) {
        roleToStore = UserRole.unapproved;
      } else {
        const currentDbUser = await tx.user.findUnique({
          where: { id: existingUser.id },
          select: { role: true },
        });
        const currentDbRole = currentDbUser?.role ?? UserRole.unapproved;
        const jwtIsPromoted = role !== UserRole.unapproved;
        const dbIsUnapproved = currentDbRole === UserRole.unapproved;
        // Allow JWT to promote an unapproved DB user; never demote an approved user.
        roleToStore = jwtIsPromoted && dbIsUnapproved ? role : currentDbRole;
      }

      const user = existingUser
        ? await tx.user.update({
            where: { id: existingUser.id },
            data: {
              email,
              keycloakSub,
              firstName,
              lastName,
              role: roleToStore,
            },
          })
        : await tx.user.create({
            data: {
              email,
              keycloakSub,
              firstName,
              lastName,
              role: roleToStore,
            },
          });

      let createdDoctorProfile = false;
      let createdPatientProfile = false;

      if (roleToStore === 'doctor') {
        const existingDoctor = await tx.doctor.findUnique({
          where: { userId: user.id },
          select: { doctorId: true },
        });

        await tx.doctor.upsert({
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
      } else if (roleToStore === 'patient') {
        const existingPatient = await tx.patient.findUnique({
          where: { userId: user.id },
          select: { id: true },
        });

        await tx.patient.upsert({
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
      }

      return {
        authSubject,
        user: {
          id: user.id,
          email: user.email,
          keycloakSub: user.keycloakSub,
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
   * Ensure doctor profile exists for a doctor user by email.
   * Returns true when ensured, false for non-doctor users.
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

    const authSubject = await this.getAuthSubjectById(authSubjectId);
    if (!authSubject) {
      throw new Error(`Auth subject not found: ${authSubjectId}`);
    }

    if (user.role !== 'doctor') {
      return false;
    }

    await prisma.doctor.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        organizationId: user.organizationId ?? null,
      },
      update: {
        organizationId: user.organizationId ?? null,
      },
    });

    return true;
  }

  /**
   * Ensure patient profile exists for a patient user by email.
   * Returns true when ensured, false for non-patient users.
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

    const authSubject = await this.getAuthSubjectById(authSubjectId);
    if (!authSubject) {
      throw new Error(`Auth subject not found: ${authSubjectId}`);
    }

    if (user.role !== 'patient') {
      return false;
    }

    await prisma.patient.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        organizationId: user.organizationId ?? null,
      },
      update: {
        organizationId: user.organizationId ?? null,
      },
    });

    return true;
  }

  /**
   * Legacy helper retained for compatibility.
   * No doctor/auth_subject relation exists in current Prisma schema.
   */
  async getDoctorByAuthSubject(authSubjectId: number): Promise<unknown | null> {
    void authSubjectId;
    return null;
  }

  /**
   * Legacy helper retained for compatibility.
   * No patient/auth_subject relation exists in current Prisma schema.
   */
  async getPatientByAuthSubject(authSubjectId: number): Promise<unknown | null> {
    void authSubjectId;
    return null;
  }

  /**
   * Delete an auth subject (cascades based on FK constraints).
   */
  async deleteAuthSubject(id: number): Promise<void> {
    await prisma.$queryRaw(
      Prisma.sql`DELETE FROM auth_subjects WHERE id = ${id}`
    );
  }
}
