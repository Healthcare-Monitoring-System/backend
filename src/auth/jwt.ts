/**
 * JWT verification and claim extraction utilities.
 * Verifies tokens against Keycloak's JWKS endpoint and extracts relevant claims.
 */

import jwtDecode from 'jsonwebtoken';
import axios from 'axios';
import { JwksClient } from 'jwks-rsa';

export interface UserClaims {
  sub: string;
  roles: string[];
  preferred_username: string;
  name: string;
  given_name?: string;
  family_name?: string;
  first_name?: string;
  last_name?: string;
  email: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  id_token: string;
  expires_in: number;
  token_type: string;
}

let jwksClient: JwksClient | null = null;

/**
 * Initialize JWKS client for token verification.
 * This should be called once during app initialization.
 */
export function initializeJWKS(keycloakUrl: string, realm: string): void {
  jwksClient = new JwksClient({
    jwksUri: `${keycloakUrl}/realms/${realm}/protocol/openid-connect/certs`,
  });
}

/**
 * Get the signing key from Keycloak's JWKS endpoint.
 */
async function getSigningKey(token: string): Promise<string> {
  if (!jwksClient) {
    throw new Error('JWKS client not initialized. Call initializeJWKS first.');
  }

  const decoded = jwtDecode.decode(token, { complete: true });
  if (!decoded || typeof decoded === 'string') {
    throw new Error('Invalid token format');
  }

  const key = await jwksClient.getSigningKey(decoded.header.kid);
  return key.getPublicKey();
}

/**
 * Verify a JWT token against Keycloak's public key.
 */
export async function verifyToken(token: string): Promise<any> {
  if (!jwksClient) {
    throw new Error('JWKS client not initialized. Call initializeJWKS first.');
  }

  const signingKey = await getSigningKey(token);
  const verified = jwtDecode.verify(token, signingKey) as any;
  return verified;
}

/**
 * Extract user claims from a JWT token (ID token or access token).
 * Keycloak stores roles in realm_access.roles by default.
 */
export function extractClaims(decodedToken: any): UserClaims {
  // Extract roles from realm_access or fallback to roles
  let roles: string[] = [];
  if (decodedToken.realm_access?.roles) {
    roles = decodedToken.realm_access.roles.filter(
      (r: string) => r !== 'offline_access' && r !== 'uma_authorization'
    );
  } else if (Array.isArray(decodedToken.roles)) {
    roles = decodedToken.roles;
  }

  // If no standard roles found, check for resource_access roles
  if (roles.length === 0 && decodedToken.resource_access) {
    for (const resource of Object.values(decodedToken.resource_access) as any[]) {
      if (resource.roles) {
        roles.push(...resource.roles);
      }
    }
  }

  return {
    sub: decodedToken.sub,
    roles: roles.length > 0 ? roles : [],
    preferred_username: decodedToken.preferred_username || decodedToken.email || '',
    name:
      decodedToken.name ||
      [decodedToken.given_name || decodedToken.first_name, decodedToken.family_name || decodedToken.last_name]
        .filter(Boolean)
        .join(' '),
    given_name: decodedToken.given_name || decodedToken.first_name,
    family_name: decodedToken.family_name || decodedToken.last_name,
    first_name: decodedToken.first_name || decodedToken.given_name,
    last_name: decodedToken.last_name || decodedToken.family_name,
    email: decodedToken.email || '',
  };
}

/**
 * Determine the primary role from the list of roles.
 * Priority: admin > h_admin > doctor > medical > patient > unapproved
 * Defaults to 'unapproved' so new users without an assigned role are held for admin review.
 */
export function getPrimaryRole(roles: string[]): string {
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('h_admin')) return 'h_admin';
  if (roles.includes('doctor')) return 'doctor';
  if (roles.includes('medical')) return 'doctor';
  if (roles.includes('patient')) return 'patient';
  return 'unapproved'; // Default: new/unassigned users await admin approval
}
