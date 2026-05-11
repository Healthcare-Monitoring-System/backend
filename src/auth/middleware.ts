/**
 * Authentication and authorization middleware.
 * Handles session validation, role checking, and token refresh.
 */

import { CookieOptions, Request, Response, NextFunction } from 'express';
import { SessionStore, SessionData } from './sessionStore';

// user and sessionId are declared in src/middleware/auth.ts which is the active auth layer.
// This file (OIDC/Keycloak flow) casts request assignments to avoid type conflicts.

const SESSION_COOKIE_NAME = 'session_id';

function cookieDomain(): string | undefined {
  return process.env.COOKIE_DOMAIN || undefined;
}

/**
 * Create authentication middleware factory.
 */
export function createAuthenticationMiddleware(sessionStore: SessionStore) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionId = req.cookies[SESSION_COOKIE_NAME];

      if (!sessionId) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized: No session',
        });
      }

      const session = await sessionStore.getSession(sessionId);
      if (!session) {
        // Clear invalid cookie
        res.clearCookie(SESSION_COOKIE_NAME, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'strict',
          domain: cookieDomain(),
          path: '/',
        });
        return res.status(401).json({
          success: false,
          message: 'Unauthorized: Session expired or invalid',
        });
      }

      // Attach user info to request
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (req as any).user = session;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (req as any).sessionId = sessionId;

      next();
    } catch (error) {
      console.error('Auth middleware error:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error',
      });
    }
  };
}

/**
 * Create role-based authorization middleware factory.
 */
export function createRoleAuthorizationMiddleware(
  sessionStore: SessionStore,
  requiredRoles: string[]
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionId = req.cookies[SESSION_COOKIE_NAME];

      if (!sessionId) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized: No session',
        });
      }

      const session = await sessionStore.getSession(sessionId);
      if (!session) {
        res.clearCookie(SESSION_COOKIE_NAME, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'strict',
          domain: cookieDomain(),
          path: '/',
        });
        return res.status(401).json({
          success: false,
          message: 'Unauthorized: Session expired or invalid',
        });
      }

      // Check if user has one of the required roles
      if (!requiredRoles.includes(session.role)) {
        return res.status(403).json({
          success: false,
          message: `Forbidden: Required roles: ${requiredRoles.join(', ')}`,
        });
      }

      // Attach user info to request
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (req as any).user = session;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (req as any).sessionId = sessionId;

      next();
    } catch (error) {
      console.error('Role authorization middleware error:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error',
      });
    }
  };
}

/**
 * Create a middleware wrapper for specific roles on routes.
 */
export function requireRole(...roles: string[]) {
  return (sessionStore: SessionStore) =>
    createRoleAuthorizationMiddleware(sessionStore, roles);
}

/**
 * Set session cookie with secure defaults.
 */
export function setSessionCookie(
  res: Response,
  sessionId: string,
  maxAge: number,
  secureCookie: boolean
): void {
  const options: CookieOptions = {
    httpOnly: true,
    secure: secureCookie,
    sameSite: 'lax',
    maxAge: maxAge * 1000, // Convert to milliseconds
    path: '/',
    domain: cookieDomain(),
  };

  res.cookie(SESSION_COOKIE_NAME, sessionId, options);
}

/**
 * Clear session cookie.
 */
export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    domain: cookieDomain(),
  });
}

/**
 * Get session ID from request cookies.
 */
export function getSessionId(req: Request): string | null {
  return req.cookies[SESSION_COOKIE_NAME] || null;
}
