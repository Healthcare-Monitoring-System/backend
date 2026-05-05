/**
 * Authentication configuration.
 * Load from environment variables.
 */

export interface AuthConfig {
  keycloakUrl: string;
  keycloakRealm: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  sessionMaxAge: number; // in seconds
  secureCookie: boolean; // Use secure flag for cookies in production
}

let cachedAuthConfig: AuthConfig | null = null;

export function loadAuthConfig(): AuthConfig {
  const keycloakUrl = process.env.KEYCLOAK_URL || 'http://localhost:8080';
  const keycloakRealm = process.env.KEYCLOAK_REALM || 'master';
  const clientId = process.env.KEYCLOAK_CLIENT_ID || '';
  const clientSecret = process.env.KEYCLOAK_CLIENT_SECRET || '';
  const redirectUri = process.env.KEYCLOAK_REDIRECT_URI || 'http://localhost:3000/api/auth/callback';
  const sessionMaxAge = parseInt(process.env.SESSION_MAX_AGE || '86400', 10); // 24 hours default
  const secureCookie = process.env.NODE_ENV === 'production' || process.env.SECURE_COOKIE === 'true';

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
    redirectUri,
    sessionMaxAge,
    secureCookie,
  };
}

export function getAuthConfig(): AuthConfig {
  if (!cachedAuthConfig) {
    cachedAuthConfig = loadAuthConfig();
  }
  return cachedAuthConfig;
}
