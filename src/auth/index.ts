/**
 * Auth module exports.
 * Centralized export point for authentication utilities and middleware.
 */

// Session store
export { SessionStore, SessionData, PKCEData, InMemorySessionStore } from './sessionStore';

// JWT utilities
export { extractClaims, getPrimaryRole, verifyToken, initializeJWKS, UserClaims } from './jwt';

// PKCE utilities
export {
  generateState,
  generateCodeVerifier,
  generateCodeChallenge,
  generatePKCEPair,
} from './pkce';

// Middleware
export {
  createAuthenticationMiddleware,
  createRoleAuthorizationMiddleware,
  requireRole,
  setSessionCookie,
  clearSessionCookie,
  getSessionId,
} from './middleware';

// Configuration
export { getAuthConfig, loadAuthConfig } from './config';
