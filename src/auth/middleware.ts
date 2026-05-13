/**
 * Authentication and authorization middleware.
 * Handles session validation, role checking, and token refresh.
 * Supports BOTH Cookie-based sessions (Web) and JWT Bearer tokens (Mobile).
 */

import { CookieOptions, Request, Response, NextFunction } from 'express';
import { SessionStore, SessionData } from './sessionStore';
// Import your existing JWT utilities to verify the mobile tokens
import { verifyToken, extractClaims, getPrimaryRole } from './jwt'; 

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
      const authHeader = req.headers.authorization;

      // ----------------------------------------------------------------------
      // 1. Try Cookie Session (React Web App)
      // ----------------------------------------------------------------------
      if (sessionId) {
        const session = await sessionStore.getSession(sessionId);
        if (session) {
          (req as any).user = session;
          (req as any).sessionId = sessionId;
          return next();
        } else {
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
      }

      // ----------------------------------------------------------------------
      // 2. Try JWT Bearer Token (Flutter Mobile App)
      // ----------------------------------------------------------------------
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.split(' ')[1];
        try {
          // Verify token against Keycloak JWKS and extract claims
          const decodedToken = await verifyToken(token);
          const claims = extractClaims(decodedToken);
          
          // Construct an ephemeral SessionData object from the token claims
          // so downstream routes that rely on `req.user` don't break.
          const mobileSession: Partial<SessionData> = {
            sub: claims.sub,
            role: getPrimaryRole(claims.roles),
            roles: claims.roles,
            preferred_username: claims.preferred_username,
            name: claims.name,
            given_name: claims.given_name,
            family_name: claims.family_name,
            email: claims.email,
            access_token: token,
            id_token: token, // Fallback for mobile
          };

          (req as any).user = mobileSession;
          return next();
        } catch (tokenError) {
          return res.status(401).json({
            success: false,
            message: 'Unauthorized: Invalid or expired token',
          });
        }
      }

      // ----------------------------------------------------------------------
      // 3. No Cookie and No Token found
      // ----------------------------------------------------------------------
      return res.status(401).json({
        success: false,
        message: 'Unauthorized: No session or token provided',
      });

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
      const authHeader = req.headers.authorization;
      
      let currentUser: Partial<SessionData> | null = null;

      // 1. Resolve user from Cookie
      if (sessionId) {
        const session = await sessionStore.getSession(sessionId);
        if (session) {
          currentUser = session;
          (req as any).sessionId = sessionId;
        } else {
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
      } 
      // 2. Resolve user from Bearer Token
      else if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.split(' ')[1];
        try {
          const decodedToken = await verifyToken(token);
          const claims = extractClaims(decodedToken);
          currentUser = {
            sub: claims.sub,
            role: getPrimaryRole(claims.roles),
            roles: claims.roles,
            preferred_username: claims.preferred_username,
            name: claims.name,
            email: claims.email,
          };
        } catch (tokenError) {
          return res.status(401).json({
            success: false,
            message: 'Unauthorized: Invalid or expired token',
          });
        }
      }

      // If neither worked, reject
      if (!currentUser) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized: No session or token provided',
        });
      }

      // 3. Verify roles
      if (!currentUser.role || !requiredRoles.includes(currentUser.role)) {
        return res.status(403).json({
          success: false,
          message: `Forbidden: Required roles: ${requiredRoles.join(', ')}`,
        });
      }

      // Attach user to request
      (req as any).user = currentUser;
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
