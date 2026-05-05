import { Request, Response, NextFunction } from 'express';
import { AppError } from './errorHandler';

// ---------------------------------------------------------------------------
// Mock token format: mock-jwt-<role>-<timestamp>
// This matches what the front-end mockApi produces.
// Keycloak will replace this — the interface (req.user) stays the same.
// ---------------------------------------------------------------------------

export type AuthRole = 'doctor' | 'patient' | 'admin' | 'h_admin';

// Augment Express Request
declare global {
  namespace Express {
    interface Request {
      user?: {
        role: AuthRole;
        tokenIssuedAt: number;
      };
    }
  }
}

const VALID_ROLES: AuthRole[] = ['doctor', 'patient', 'admin', 'h_admin'];

/** Extracts and validates the mock JWT from the Authorization header. */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    const err: AppError = new Error('Missing authorization token');
    err.statusCode = 401;
    return next(err);
  }

  // Format: mock-jwt-<role>-<timestamp>
  const parts = token.split('-');
  // parts: ['mock', 'jwt', role, timestamp]  (role may itself contain dashes e.g. h_admin)
  if (parts.length < 4 || parts[0] !== 'mock' || parts[1] !== 'jwt') {
    const err: AppError = new Error('Invalid token format');
    err.statusCode = 401;
    return next(err);
  }

  // The role is everything between "mock-jwt-" and the trailing "-<timestamp>"
  const ts = Number(parts[parts.length - 1]);
  if (isNaN(ts)) {
    const err: AppError = new Error('Invalid token format');
    err.statusCode = 401;
    return next(err);
  }

  const role = parts.slice(2, parts.length - 1).join('-') as AuthRole;
  if (!VALID_ROLES.includes(role)) {
    const err: AppError = new Error('Invalid role in token');
    err.statusCode = 401;
    return next(err);
  }

  req.user = { role, tokenIssuedAt: ts };
  next();
}

/** Restricts a route to specific roles. Must run after `authenticate`. */
export function requireRole(...roles: AuthRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      const err: AppError = new Error('Forbidden');
      err.statusCode = 403;
      return next(err);
    }
    next();
  };
}
