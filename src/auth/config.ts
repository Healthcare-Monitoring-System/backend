/**
 * Authentication configuration.
 * Load from environment variables.
 */

export interface AuthConfig {
  keycloakUrl: string;
  keycloakRealm: string;
  clientId: string;
  clientSecret: string;
  adminClientId: string;
  adminClientSecret: string;
  redirectUri: string;
  sessionMaxAge: number; // in seconds
  secureCookie: boolean; // Use secure flag for cookies in production
  cookieDomain?: string;
}

export function loadAuthConfig(): AuthConfig {
  const keycloakUrl = process.env.KEYCLOAK_URL || 'http://localhost:8080';
  const keycloakRealm = process.env.KEYCLOAK_REALM || 'master';
  const clientId = process.env.KEYCLOAK_CLIENT_ID || '';
  const clientSecret = process.env.KEYCLOAK_CLIENT_SECRET || '';
  const adminClientId = process.env.KEYCLOAK_ADMIN_CLIENT_ID || clientId;
  const adminClientSecret = process.env.KEYCLOAK_ADMIN_CLIENT_SECRET || clientSecret;
  const redirectUri = process.env.KEYCLOAK_REDIRECT_URI || 'http://localhost:3000/api/auth/callback';
  const sessionMaxAge = parseInt(process.env.SESSION_MAX_AGE || '86400', 10); // 24 hours default
  const secureCookie = process.env.NODE_ENV === 'production' || process.env.SECURE_COOKIE === 'true';
  const cookieDomain = process.env.COOKIE_DOMAIN || undefined;

  if (!clientId || !clientSecret) {
    console.warn(
      'Warning: KEYCLOAK_CLIENT_ID or KEYCLOAK_CLIENT_SECRET not set. Auth will fail.'
    );
  }

  return {
    keycloakUrl,
    keycloakRealm,
    clientId,
    clientSecret,
    adminClientId,
    adminClientSecret,
    redirectUri,
    sessionMaxAge,
    secureCookie,
    cookieDomain,
  };
}

export const authConfig = loadAuthConfig();
