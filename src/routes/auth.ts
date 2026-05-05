import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router();

// ---------------------------------------------------------------------------
// Shared demo password map — must match se-front-end/lib/api/mock/mockApi.ts
// In production this will be replaced by Keycloak.
// ---------------------------------------------------------------------------
const DEMO_PASSWORDS: Record<string, string> = {
  'doctor@test.com':  'password',
  'patient@test.com': 'password',
  'admin@test.com':   'password',
  'h_admin@test.com': 'password',
};

const LoginSchema = z.object({
  email:    z.string().email(),
  password: z.string().min(1),
});

// ── POST /auth/login ────────────────────────────────────────────────────────
router.post('/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = LoginSchema.parse(req.body);
    const normalised = email.toLowerCase();

    const expected = DEMO_PASSWORDS[normalised];
    if (!expected || expected !== password) {
      const err: AppError = new Error('Invalid email or password');
      err.statusCode = 401;
      throw err;
    }

    // Load user profile from DB
    const user = await prisma.user.findUnique({
      where: { email: normalised },
      select: {
        id: true, firstName: true, lastName: true, role: true,
        avatarUrl: true, organizationId: true, gender: true,
        birthDay: true, contactNo: true,
        doctor: { select: { doctorId: true } },
        patient: { select: { id: true } },
      },
    });

    if (!user) {
      const err: AppError = new Error('User profile not found in database');
      err.statusCode = 404;
      throw err;
    }

    const domainId =
      user.role === 'doctor'  ? user.doctor?.doctorId?.toString()  :
      user.role === 'patient' ? user.patient?.id?.toString()       :
      undefined;

    const token = `mock-jwt-${user.role}-${Date.now()}`;

    // Mark user online
    await prisma.user.update({ where: { id: user.id }, data: { isOnline: true } }).catch(() => {});

    res.json({
      user: {
        id:         user.id.toString(),
        name:       `${user.firstName} ${user.lastName}`,
        firstName:  user.firstName,
        lastName:   user.lastName,
        email:      normalised,
        role:       user.role,
        avatar:     user.avatarUrl ?? undefined,
        domainId,
        organizationId: user.organizationId?.toString() ?? undefined,
        contactNo:  user.contactNo ?? null,
        birthDay:   user.birthDay?.toISOString().split('T')[0] ?? null,
        gender:     user.gender ?? null,
      },
      token,
    });
  } catch (err) {
    next(err);
  }
});

// ── POST /auth/logout ───────────────────────────────────────────────────────
router.post('/logout', async (req: Request, res: Response) => {
  try {
    const { email } = req.body as { email?: string };
    if (email) {
      await prisma.user.update({
        where: { email: email.toLowerCase() },
        data: { isOnline: false },
      }).catch(() => {});
    }
  } catch { /* ignore */ }
  res.json({ ok: true });
});

// ── POST /auth/register ─────────────────────────────────────────────────────
// Creates a new patient user (demo sign-up flow).
// In production this will be replaced by Keycloak.
const RegisterSchema = z.object({
  email:    z.string().email(),
  password: z.string().min(6),
  username: z.string().min(1),
  age:      z.number().int().min(1).max(120),
});

router.post('/register', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password, username } = RegisterSchema.parse(req.body);
    const normalised = email.toLowerCase();

    // Idempotent — if user already exists, just log them in
    const existing = await prisma.user.findUnique({
      where: { email: normalised },
      include: {
        patient: { select: { id: true } },
      },
    });

    if (existing) {
      const token = `mock-jwt-${existing.role}-${Date.now()}`;
      // Add to DEMO_PASSWORDS so login works immediately
      DEMO_PASSWORDS[normalised] = password;
      return res.json({
        user: {
          id:       existing.id.toString(),
          name:     `${existing.firstName} ${existing.lastName}`,
          email:    normalised,
          role:     existing.role,
          domainId: existing.patient?.id?.toString(),
        },
        token,
      });
    }

    // Create user + patient row in a transaction
    const nameParts = username.trim().split(' ');
    const firstName = nameParts[0] ?? username;
    const lastName  = nameParts.slice(1).join(' ') || '-';

    const newUser = await prisma.$transaction(async (tx: import('@prisma/client').Prisma.TransactionClient) => {
      const u = await tx.user.create({
        data: { email: normalised, firstName, lastName, role: 'patient' },
      });
      await tx.patient.create({ data: { userId: u.id } });
      return tx.user.findUnique({
        where: { id: u.id },
        include: { patient: { select: { id: true } } },
      });
    });

    if (!newUser) throw new Error('User creation failed');

    DEMO_PASSWORDS[normalised] = password;
    const token = `mock-jwt-patient-${Date.now()}`;

    return res.status(201).json({
      user: {
        id:       newUser.id.toString(),
        name:     `${newUser.firstName} ${newUser.lastName}`,
        email:    normalised,
        role:     newUser.role,
        domainId: newUser.patient?.id?.toString(),
      },
      token,
    });
  } catch (err) {
    return next(err);
  }
});

// ── GET /auth/me ────────────────────────────────────────────────────────────
// Returns current user profile based on email query param (mock — no real session)
router.get('/me', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email } = req.query as { email?: string };
    if (!email) {
      const err: AppError = new Error('email query param required');
      err.statusCode = 400;
      throw err;
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: {
        id: true, firstName: true, lastName: true, role: true,
        avatarUrl: true, organizationId: true,
        doctor: { select: { doctorId: true } },
        patient: { select: { id: true } },
      },
    });

    if (!user) {
      const err: AppError = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    const domainId =
      user.role === 'doctor'  ? user.doctor?.doctorId?.toString()  :
      user.role === 'patient' ? user.patient?.id?.toString()       :
      undefined;

    res.json({
      id:       user.id.toString(),
      name:     `${user.firstName} ${user.lastName}`,
      email:    email.toLowerCase(),
      role:     user.role,
      avatar:   user.avatarUrl ?? undefined,
      domainId,
      organizationId: user.organizationId?.toString() ?? undefined,
    });
  } catch (err) {
    next(err);
  }
});

export default router;



// stuff before PR
// /**
//  * Authentication routes: login, callback, logout.
//  * Implements OIDC Authorization Code flow with PKCE.
//  */

// import { Router, Request, Response } from 'express';
// import axios from 'axios';
// import { randomBytes } from 'crypto';
// import { SessionStore } from '../auth/sessionStore';
// import { generateState, generatePKCEPair } from '../auth/pkce';
// import { verifyToken, extractClaims, getPrimaryRole } from '../auth/jwt';
// import { authConfig } from '../auth/config';
// import {
//     setSessionCookie,
//     clearSessionCookie,
//     getSessionId,
// } from '../auth/middleware';
// import { AuthService } from '../db/authService';
// import { stringify } from 'qs';

// export function createAuthRouter(
//     sessionStore: SessionStore,
//     authService: AuthService
// ): Router {
//     const router = Router();

//     /**
//      * GET /api/auth/login
//      * Initiates OIDC login flow.
//      * Returns authorization URL to redirect to Keycloak.
//      */
//     router.get('/login', async (req: Request, res: Response) => {
//         try {
//             const state = generateState();
//             const { verifier, challenge } = generatePKCEPair();

//             // Store PKCE data server-side
//             await sessionStore.setPKCEData(state, {
//                 state,
//                 code_verifier: verifier,
//             });

//             // Build Keycloak authorization URL
//             const authUrl = new URL(
//                 `${authConfig.keycloakUrl}/realms/${authConfig.keycloakRealm}/protocol/openid-connect/auth`
//             );

//             authUrl.searchParams.append('client_id', authConfig.clientId);
//             authUrl.searchParams.append('redirect_uri', authConfig.redirectUri);
//             authUrl.searchParams.append('response_type', 'code');
//             authUrl.searchParams.append('scope', 'openid profile email');
//             authUrl.searchParams.append('state', state);
//             authUrl.searchParams.append('code_challenge', challenge);
//             authUrl.searchParams.append('code_challenge_method', 'S256');

//             res.redirect(authUrl.toString());
//         } catch (error) {
//             console.error('Login error:', error);
//             res.status(500).json({
//                 success: false,
//                 message: 'Error initiating login',
//             });
//         }
//     });

//     /**
//      * POST /api/auth/callback
//      * Handles OIDC callback from Keycloak.
//      * Accepts { code, state } and exchanges for tokens.
//      */
//     router.post('/callback', async (req: Request, res: Response) => {
//         try {
//             const { code, state } = req.body;

//             if (!code || !state) {
//                 return res.status(400).json({
//                     success: false,
//                     message: 'Missing code or state',
//                 });
//             }

//             // Validate state and retrieve PKCE data
//             const pkceData = await sessionStore.getPKCEData(state);
//             if (!pkceData) {
//                 return res.status(400).json({
//                     success: false,
//                     message: 'Invalid or expired state',
//                 });
//             }

//             // Clean up PKCE data after retrieval
//             await sessionStore.deletePKCEData(state);

//             // Exchange code for tokens
//             const tokenUrl = `${authConfig.keycloakUrl}/realms/${authConfig.keycloakRealm}/protocol/openid-connect/token`;

//             const tokenResponse = await axios.post(tokenUrl, stringify({
//                 grant_type: 'authorization_code',
//                 client_id: authConfig.clientId,
//                 client_secret: authConfig.clientSecret,
//                 code,
//                 redirect_uri: authConfig.redirectUri,
//                 code_verifier: pkceData.code_verifier,
//             }), {
//                 headers: {
//                     'Content-Type': 'application/x-www-form-urlencoded',
//                 },
//             });

//             const {
//                 access_token,
//                 refresh_token,
//                 id_token: idToken,
//                 expires_in,
//             } = tokenResponse.data;

//             if (!access_token || !idToken) {
//                 return res.status(400).json({
//                     success: false,
//                     message: 'No access token or ID token in response',
//                 });
//             }

//             // Verify and decode ID token
//             let decodedToken;
//             try {
//                 decodedToken = await verifyToken(idToken);
//             } catch (error) {
//                 console.error('Token verification error:', error);
//                 return res.status(401).json({
//                     success: false,
//                     message: 'Token verification failed',
//                 });
//             }

//             // Extract user claims
//             const claims = extractClaims(decodedToken);
//             const primaryRole = getPrimaryRole(claims.roles);

//             // Upsert auth subject in database
//             let authSubject;
//             try {
//                 authSubject = await authService.upsertAuthSubject(claims.sub);
//             } catch (dbError) {
//                 console.error('Database error upserting auth subject:', dbError);
//                 // Continue with session even if DB fails, but log it
//             }

//             // Link auth subject to doctor/patient based on role
//             if (authSubject) {
//                 try {
//                     if (primaryRole === 'doctor' || primaryRole === 'medical' || primaryRole === 'admin') {
//                         await authService.linkAuthSubjectToDoctor(authSubject.id, claims.email);
//                     } else if (primaryRole === 'patient') {
//                         await authService.linkAuthSubjectToPatient(authSubject.id, claims.email);
//                     }
//                 } catch (linkError) {
//                     // Log but don't fail - linking can happen later
//                     console.error('Error linking auth subject:', linkError);
//                 }
//             }

//             // Create session
//             const sessionId = randomBytes(32).toString('hex');
//             const sessionData = {
//                 sub: claims.sub,
//                 role: primaryRole,
//                 preferred_username: claims.preferred_username,
//                 name: claims.name,
//                 email: claims.email,
//                 access_token,
//                 refresh_token,
//                 id_token: idToken,
//                 auth_subject_id: authSubject?.id,
//                 expires_at: Date.now() + expires_in * 1000,
//             };

//             await sessionStore.setSession(sessionId, sessionData);

//             // Set session cookie
//             setSessionCookie(res, sessionId, authConfig.sessionMaxAge, authConfig.secureCookie);

//             // Return session details to frontend
//             res.json({
//                 success: true,
//                 sessionId,
//                 user: {
//                     sub: claims.sub,
//                     role: primaryRole,
//                     preferred_username: claims.preferred_username,
//                     name: claims.name,
//                     email: claims.email,
//                 },
//             });
//         } catch (error) {
//             console.error('Callback error:', error);
//             res.status(500).json({
//                 success: false,
//                 message: 'Error during token exchange',
//             });
//         }
//     });

//     /**
//      * POST /api/auth/logout
//      * Clears session and cookie.
//      */
//     router.get('/logout', async (req: Request, res: Response) => {
//         try {
//             const sessionId = getSessionId(req);
            
//             const session = await sessionStore.getSession(sessionId || '');

//             const idToken = session?.id_token;

//             if (sessionId) {
//                 await sessionStore.deleteSession(sessionId);
//             }

//             clearSessionCookie(res);


//             const baseUrl = process.env.KEYCLOAK_SERVER_URL || 'http://localhost:8080/';
//             const keycloakLogout = `${baseUrl}realms/HealthCare/protocol/openid-connect/logout`;
//             const postLogoutRedirect = process.env.POST_LOGOUT_REDIRECT_URI || 'http://localhost:3000/';

//             const params = new URLSearchParams({
//                 post_logout_redirect_uri: postLogoutRedirect,
//                 id_token_hint: idToken || '',
//             });

//             const url = `${keycloakLogout}?${params.toString()}`;

//             res.json({
//                 status: "ok",
//                 url: url
//             });

//         } catch (error) {
//             console.error('Logout error:', error);
//             res.status(500).json({
//                 success: false,
//                 message: 'Error during logout',
//             });
//         }
//     });

//     /**
//      * GET /api/auth/me
//      * Returns current user session info.
//      * Should be protected by authentication middleware.
//      */
//     router.get('/me', (req: Request, res: Response) => {
//         if (!req.user) {
//             return res.status(401).json({
//                 success: false,
//                 message: 'Unauthorized',
//             });
//         }

//         res.json({
//             success: true,
//             user: {
//                 sub: req.user.sub,
//                 role: req.user.role,
//                 preferred_username: req.user.preferred_username,
//                 name: req.user.name,
//                 email: req.user.email,
//                 auth_subject_id: req.user.auth_subject_id,
//             },
//         });
//     });

//     return router;
// }
