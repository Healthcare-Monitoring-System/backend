/**
 * Authentication routes: login, callback, logout.
 * Implements OIDC Authorization Code flow with PKCE.
 */

import { Router, Request, Response } from 'express';
import axios from 'axios';
import { randomBytes } from 'crypto';
import { SessionStore } from '../auth/sessionStore';
import { generateState, generatePKCEPair } from '../auth/pkce';
import { verifyToken, extractClaims, getPrimaryRole } from '../auth/jwt';
import { authConfig } from '../auth/config';
import {
    setSessionCookie,
    clearSessionCookie,
    getSessionId,
} from '../auth/middleware';
import { AuthService } from '../db/authService';
import { prisma } from '../lib/prisma';
import { stringify } from 'qs';
import { isLocalFrontendOrigin, isAllowedFrontendOrigin } from '../auth/frontendOrigins';

const ROLE_HOME: Record<string, string> = {
    doctor: '/doctor/dashboard',
    patient: '/patient/dashboard',
    admin: '/admin/dashboard',
    h_admin: '/h-admin/dashboard',
    unapproved: '/unapproved/info',
};

const cookieDomain = process.env.COOKIE_DOMAIN || undefined;
const DEFAULT_FRONTEND_URL = 'https://medipulse.life';
const AUTH_EXCHANGE_CODE_TTL_MS = 60_000;

type LoginFlowResult = {
    sessionId: string;
    returnTo?: string;
    user: {
        id?: string;
        sub: string;
        role: 'doctor' | 'patient' | 'admin' | 'h_admin' | 'unapproved';
        roles: string[];
        preferred_username?: string;
        name?: string;
        given_name?: string;
        family_name?: string;
        email?: string;
    };
    authExchangeCode?: string;
    redirectTo?: string;
};

function getFrontendUrl(): string {
    return process.env.FRONTEND_URL || DEFAULT_FRONTEND_URL;
}

function getSafeReturnTo(rawReturnTo: unknown): string | undefined {
    if (typeof rawReturnTo !== 'string' || rawReturnTo.trim().length === 0) {
        return undefined;
    }

    try {
        const parsed = new URL(rawReturnTo);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return undefined;
        }

        if (!isAllowedFrontendOrigin(parsed.origin)) {
            return undefined;
        }

        return parsed.toString();
    } catch {
        return undefined;
    }
}

function getSafeRedirectPath(rawDest: string | null, fallbackPath: string): string {
    if (!rawDest || !rawDest.startsWith('/') || rawDest.startsWith('//')) {
        return fallbackPath;
    }

    return rawDest;
}

function getExchangeRedirectTo(returnTo: string, fallbackPath: string): string {
    const returnToUrl = new URL(returnTo);
    const dest = getSafeRedirectPath(returnToUrl.searchParams.get('dest'), fallbackPath);
    return new URL(dest, returnToUrl.origin).toString();
}

async function resolveAppUserBySessionClaims(claims: {
    sub: string;
    email?: string;
    preferred_username?: string;
    first_name?: string;
    last_name?: string;
    given_name?: string;
    family_name?: string;
    name?: string;
    role: 'doctor' | 'patient' | 'admin' | 'h_admin' | 'unapproved';
}) {
    const normalizedEmail = claims.email?.trim().toLowerCase();
    const user = await prisma.user.findFirst({
        where: normalizedEmail
            ? {
                OR: [
                    { email: normalizedEmail },
                    { keycloakSub: claims.sub },
                ],
            }
            : { keycloakSub: claims.sub },
        select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
            avatarUrl: true,
            contactNo: true,
            birthDay: true,
            gender: true,
            organizationId: true,
            doctor: { select: { doctorId: true } },
            patient: { select: { id: true } },
        },
    });

    const domainId =
        user?.role === 'doctor' ? user.doctor?.doctorId?.toString() :
        user?.role === 'patient' ? user.patient?.id?.toString() :
        undefined;

    return {
        id: user?.id.toString(),
        firstName: user?.firstName ?? claims.first_name ?? claims.given_name,
        lastName: user?.lastName ?? claims.last_name ?? claims.family_name,
        name: user ? `${user.firstName} ${user.lastName}` : (claims.name || claims.preferred_username || claims.email || 'MediPulse User'),
        email: user?.email ?? claims.email ?? '',
        role: claims.role,
        avatarUrl: user?.avatarUrl ?? null,
        contactNo: user?.contactNo ?? null,
        birthDay: user?.birthDay?.toISOString().split('T')[0] ?? null,
        gender: user?.gender ?? null,
        organizationId: user?.organizationId?.toString() ?? null,
        domainId,
    };
}

async function loadAppUserById(userId: number, role: 'doctor' | 'patient' | 'admin' | 'h_admin' | 'unapproved') {
    const user = await prisma.user.findUnique({
        where: { id: BigInt(userId) },
        select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            role: true,
            avatarUrl: true,
            contactNo: true,
            birthDay: true,
            gender: true,
            organizationId: true,
            doctor: { select: { doctorId: true } },
            patient: { select: { id: true } },
        },
    });

    const domainId =
        user?.role === 'doctor' ? user.doctor?.doctorId?.toString() :
        user?.role === 'patient' ? user.patient?.id?.toString() :
        undefined;

    return {
        id: user?.id.toString(),
        firstName: user?.firstName,
        lastName: user?.lastName,
        name: user ? `${user.firstName} ${user.lastName}` : 'MediPulse User',
        email: user?.email ?? '',
        role,
        avatarUrl: user?.avatarUrl ?? null,
        contactNo: user?.contactNo ?? null,
        birthDay: user?.birthDay?.toISOString().split('T')[0] ?? null,
        gender: user?.gender ?? null,
        organizationId: user?.organizationId?.toString() ?? null,
        domainId,
    };
}

export function createAuthRouter(
    sessionStore: SessionStore,
    authService: AuthService
): Router {
    const router = Router();

    function buildLocalCallbackRedirect(returnTo: string, exchangeCode: string): string {
        const redirectUrl = new URL(returnTo);
        redirectUrl.searchParams.set('code', exchangeCode);
        return redirectUrl.toString();
    }

    async function completeCallback(code: string, state: string, res: Response): Promise<LoginFlowResult> {
        const pkceData = await sessionStore.getPKCEData(state);
        if (!pkceData) {
            throw new Error('Invalid or expired state');
        }

        const returnTo = pkceData.return_to;

        await sessionStore.deletePKCEData(state);

        const tokenUrl = `${authConfig.keycloakUrl}/realms/${authConfig.keycloakRealm}/protocol/openid-connect/token`;
        const tokenResponse = await axios.post(tokenUrl, stringify({
            grant_type: 'authorization_code',
            client_id: authConfig.clientId,
            client_secret: authConfig.clientSecret,
            code,
            redirect_uri: authConfig.redirectUri,
            code_verifier: pkceData.code_verifier,
        }), {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
            },
        });

        const {
            access_token,
            refresh_token,
            id_token: idToken,
            expires_in,
        } = tokenResponse.data;

        if (!access_token || !idToken) {
            throw new Error('No access token or ID token in response');
        }

        const accessClaims = extractClaims(await verifyToken(access_token));
        const idClaims = extractClaims(await verifyToken(idToken));
        const claims = {
            ...idClaims,
            ...accessClaims,
            roles: accessClaims.roles.length > 0 ? accessClaims.roles : idClaims.roles,
            preferred_username: accessClaims.preferred_username || idClaims.preferred_username,
            name: accessClaims.name || idClaims.name,
            given_name: accessClaims.given_name || idClaims.given_name,
            family_name: accessClaims.family_name || idClaims.family_name,
            first_name: accessClaims.first_name || idClaims.first_name,
            last_name: accessClaims.last_name || idClaims.last_name,
            email: accessClaims.email || idClaims.email,
        };
        const primaryRole = getPrimaryRole(claims.roles);
        if (!ROLE_HOME[primaryRole]) {
            throw new Error(`No supported application role found in Keycloak token. Roles: ${claims.roles.join(', ') || 'none'}`);
        }
        const appRole = primaryRole as 'doctor' | 'patient' | 'admin' | 'h_admin' | 'unapproved';

        const syncResult = await authService.syncKeycloakLogin(claims, appRole);

        if (syncResult.createdUser) {
            console.log(`[Auth] Created new user: ${syncResult.user.email}`);
        } else {
            console.log(`[Auth] Updated existing user: ${syncResult.user.email}`);
        }

        if (syncResult.createdDoctorProfile) {
            console.log(`[Auth] Created doctor profile: ${syncResult.user.email}`);
        }

        if (syncResult.createdPatientProfile) {
            console.log(`[Auth] Created patient profile: ${syncResult.user.email}`);
        }

        // Use the DB role as the effective role for this session.
        // The Keycloak JWT may still say 'unapproved' even after admin has promoted the user
        // in the DB (Keycloak role sync can lag). Using the DB role ensures the user gets
        // the correct session immediately after approval.
        const effectiveRole = syncResult.user.role as 'doctor' | 'patient' | 'admin' | 'h_admin' | 'unapproved';

        const authSubjectId = syncResult.authSubject?.id === undefined ? undefined : Number(syncResult.authSubject.id);
        const resolvedUser = await resolveAppUserBySessionClaims({
            sub: claims.sub,
            email: claims.email,
            preferred_username: claims.preferred_username,
            first_name: claims.first_name,
            last_name: claims.last_name,
            name: claims.name,
            role: effectiveRole,
        });
        const sessionId = randomBytes(32).toString('hex');
        const sessionData = {
            sub: claims.sub,
            role: effectiveRole,
            roles: claims.roles,
            app_user_id: resolvedUser.id ? Number(resolvedUser.id) : undefined,
            preferred_username: claims.preferred_username,
            name: claims.name,
            given_name: claims.given_name,
            family_name: claims.family_name,
            email: claims.email,
            access_token,
            refresh_token,
            id_token: idToken,
            auth_subject_id: authSubjectId,
            expires_at: Date.now() + expires_in * 1000,
        };

        await sessionStore.setSession(sessionId, sessionData);
        setSessionCookie(res, sessionId, authConfig.sessionMaxAge, authConfig.secureCookie);
        res.cookie('auth-token', sessionId, {
            httpOnly: false,
            secure: authConfig.secureCookie,
            sameSite: 'lax',
            maxAge: authConfig.sessionMaxAge * 1000,
            path: '/',
            domain: cookieDomain,
        });
        res.cookie('auth-role', effectiveRole, {
            httpOnly: false,
            secure: authConfig.secureCookie,
            sameSite: 'lax',
            maxAge: authConfig.sessionMaxAge * 1000,
            path: '/',
            domain: cookieDomain,
        });

        console.log(`[Auth] Session created for ${effectiveRole}: ${sessionId.slice(0, 8)}...`);

        return {
            sessionId,
            returnTo,
            user: {
                id: resolvedUser.id,
                sub: claims.sub,
                role: effectiveRole,
                roles: claims.roles,
                preferred_username: claims.preferred_username,
                name: claims.name,
                given_name: claims.given_name,
                family_name: claims.family_name,
                email: claims.email,
            },
        };
    }

    /**
     * GET /api/auth/login
     * Initiates OIDC login flow.
     * Returns authorization URL to redirect to Keycloak.
     */
    router.get('/login', async (req: Request, res: Response) => {
        try {
            const state = generateState();
            const { verifier, challenge } = generatePKCEPair();
            const returnTo = getSafeReturnTo(req.query.returnTo ?? req.query.redirectTo);

            // Store PKCE data server-side
            await sessionStore.setPKCEData(state, {
                state,
                code_verifier: verifier,
                return_to: returnTo,
            });

            // Build Keycloak authorization URL
            const authUrl = new URL(
                `${authConfig.keycloakUrl}/realms/${authConfig.keycloakRealm}/protocol/openid-connect/auth`
            );

            authUrl.searchParams.append('client_id', authConfig.clientId);
            authUrl.searchParams.append('redirect_uri', authConfig.redirectUri);
            authUrl.searchParams.append('response_type', 'code');
            authUrl.searchParams.append('scope', 'openid profile email');
            authUrl.searchParams.append('state', state);
            authUrl.searchParams.append('code_challenge', challenge);
            authUrl.searchParams.append('code_challenge_method', 'S256');

            res.redirect(authUrl.toString());
        } catch (error) {
            console.error('Login error:', error);
            res.status(500).json({
                success: false,
                message: 'Error initiating login',
            });
        }
    });

    router.get('/callback', async (req: Request, res: Response) => {
        try {
            const code = typeof req.query.code === 'string' ? req.query.code : '';
            const state = typeof req.query.state === 'string' ? req.query.state : '';
            const frontendUrl = getFrontendUrl();

            if (!code || !state) {
                return res.redirect(`${frontendUrl}/login?auth=missing`);
            }

            const flow = await completeCallback(code, state, res);
            const roleHome = ROLE_HOME[flow.user.role] ?? '/login';

            // Unapproved users must never follow returnTo — they have no dashboard access yet.
            // Always send them to the unapproved holding page to avoid infinite redirect loops.
            if (flow.user.role === 'unapproved') {
                console.log(`[Auth] GET /callback: Redirecting unapproved user to holding page`);
                return res.redirect(`${getFrontendUrl()}${ROLE_HOME['unapproved']}`);
            }

            if (flow.returnTo && isLocalFrontendOrigin(new URL(flow.returnTo).origin)) {
                const exchangeCode = randomBytes(32).toString('hex');
                const redirectTarget = buildLocalCallbackRedirect(flow.returnTo, exchangeCode);

                await sessionStore.setAuthExchangeCode(exchangeCode, {
                    token: flow.sessionId,
                    user: {
                        id: flow.user.id ?? flow.user.sub,
                        email: flow.user.email ?? '',
                        role: flow.user.role,
                        firstName: flow.user.given_name || flow.user.preferred_username || flow.user.name,
                        lastName: flow.user.family_name,
                    },
                    redirectTo: getExchangeRedirectTo(flow.returnTo, roleHome),
                    expiresAt: Date.now() + AUTH_EXCHANGE_CODE_TTL_MS,
                });

                console.log(`[Auth] GET /callback: Redirecting ${flow.user.role} to local exchange callback ${redirectTarget}`);
                return res.redirect(redirectTarget);
            }

            const redirectTarget = flow.returnTo || `${frontendUrl}${roleHome}`;
            console.log(`[Auth] GET /callback: Redirecting ${flow.user.role} to ${redirectTarget}`);
            res.redirect(redirectTarget);
        } catch (error) {
            console.error('[Auth] Callback redirect error:', error);
            const frontendUrl = getFrontendUrl();
            res.redirect(`${frontendUrl}/login?auth=failed`);
        }
    });

    router.post('/callback', async (req: Request, res: Response) => {
        try {
            const { code, state } = req.body;

            if (!code || !state) {
                return res.status(400).json({
                    success: false,
                    message: 'Missing code or state',
                });
            }

            const result = await completeCallback(code, state, res);

            // Return session details to frontend
            res.json({
                success: true,
                ...result,
            });
        } catch (error) {
            console.error('Callback error:', error);
            res.status(500).json({
                success: false,
                message: 'Error during token exchange',
            });
        }
    });

    router.post('/exchange', async (req: Request, res: Response) => {
        try {
            const code = typeof req.body?.code === 'string' ? req.body.code : '';
            const origin = req.get('origin');

            if (!code) {
                return res.status(400).json({
                    success: false,
                    message: 'Missing one-time exchange code',
                });
            }

            if (origin && !isAllowedFrontendOrigin(origin)) {
                return res.status(403).json({
                    success: false,
                    message: 'Frontend origin is not allowed',
                });
            }

            const exchange = await sessionStore.consumeAuthExchangeCode(code);
            if (!exchange) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid or expired exchange code',
                });
            }

            res.json({
                success: true,
                token: exchange.token,
                user: {
                    id: exchange.user.id,
                    email: exchange.user.email,
                    role: exchange.user.role,
                    firstName: exchange.user.firstName,
                    lastName: exchange.user.lastName,
                },
                redirectTo: exchange.redirectTo,
            });
        } catch (error) {
            console.error('Exchange error:', error);
            res.status(500).json({
                success: false,
                message: 'Error exchanging one-time code',
            });
        }
    });

    /**
     * GET /api/auth/logout
     * Clears session cookies and redirects to Keycloak to clear SSO session.
     * Keycloak will then redirect back to /login for a clean slate.
     */
    router.get('/logout', async (req: Request, res: Response) => {
        try {
            const sessionId = getSessionId(req);
            const session = sessionId ? await sessionStore.getSession(sessionId) : null;
            const idTokenHint = session?.id_token;

            if (sessionId) {
                await sessionStore.deleteSession(sessionId);
            }

            // Clear all auth-related cookies
            res.clearCookie('auth-token', {
                secure: authConfig.secureCookie,
                sameSite: 'lax',
                path: '/',
                domain: cookieDomain,
            });
            res.clearCookie('auth-role', {
                secure: authConfig.secureCookie,
                sameSite: 'lax',
                path: '/',
                domain: cookieDomain,
            });
            res.clearCookie('session_id', {
                httpOnly: true,
                secure: authConfig.secureCookie,
                sameSite: 'lax',
                path: '/',
                domain: cookieDomain,
            });

            // Redirect to Keycloak logout, which will then redirect to /login
            const keycloakLogoutUrl =
                `${process.env.KEYCLOAK_URL}/realms/${process.env.KEYCLOAK_REALM}` +
                `/protocol/openid-connect/logout` +
                `?post_logout_redirect_uri=${encodeURIComponent(getFrontendUrl() + '/login')}` +
                `&client_id=${process.env.KEYCLOAK_CLIENT_ID}` +
                (idTokenHint ? `&id_token_hint=${encodeURIComponent(idTokenHint)}` : '');

            res.redirect(keycloakLogoutUrl);
        } catch (error) {
            console.error('Logout error:', error);
            res.status(500).json({
                success: false,
                message: 'Error during logout',
            });
        }
    });

    /**
     * GET /api/auth/me
     * Returns current user session info.
     * Should be protected by authentication middleware.
     */
    router.get('/me', async (req: Request, res: Response) => {
        let sessionId = getSessionId(req);
        let session = sessionId ? await sessionStore.getSession(sessionId) : null;

        if (!session && req.cookies['auth-token']) {
            sessionId = req.cookies['auth-token'];
            if (sessionId) {
                session = await sessionStore.getSession(sessionId);
            }
        }

        if (!session) {
            clearSessionCookie(res);
            res.clearCookie('auth-token', {
                secure: authConfig.secureCookie,
                sameSite: 'lax',
                path: '/',
                domain: cookieDomain,
            });
            res.clearCookie('auth-role', {
                secure: authConfig.secureCookie,
                sameSite: 'lax',
                path: '/',
                domain: cookieDomain,
            });
            return res.status(401).json({
                success: false,
                message: 'Unauthorized',
            });
        }

        const resolvedUser = await resolveAppUserBySessionClaims({
            sub: session.sub,
            email: session.email,
            preferred_username: session.preferred_username,
            name: session.name,
            role: session.role as LoginFlowResult['user']['role'],
        });
        const sessionUser = session.app_user_id ? await loadAppUserById(session.app_user_id, session.role as LoginFlowResult['user']['role']) : null;
        const activeUser = sessionUser?.id ? sessionUser : resolvedUser;

        res.json({
            success: true,
            user: {
                id: activeUser.id,
                sub: session.sub,
                role: session.role as LoginFlowResult['user']['role'],
                roles: session.roles,
                preferred_username: session.preferred_username,
                name: session.name,
                given_name: session.given_name,
                family_name: session.family_name,
                email: session.email,
                auth_subject_id: session.auth_subject_id === undefined ? undefined : Number(session.auth_subject_id),
                firstName: activeUser.firstName,
                lastName: activeUser.lastName,
                avatarUrl: activeUser.avatarUrl,
                contactNo: activeUser.contactNo,
                birthDay: activeUser.birthDay,
                gender: activeUser.gender,
                organizationId: activeUser.organizationId,
                domainId: activeUser.domainId,
            },
        });
    });

    return router;
}
