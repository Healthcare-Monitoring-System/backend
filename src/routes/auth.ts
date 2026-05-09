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
import { stringify } from 'qs';

const ROLE_HOME: Record<string, string> = {
    doctor: '/doctor/dashboard',
    patient: '/patient/dashboard',
    admin: '/admin/dashboard',
    h_admin: '/h-admin/dashboard',
    unapproved: '/unapproved/info',
};

const cookieDomain = process.env.COOKIE_DOMAIN || undefined;
const DEFAULT_FRONTEND_URL = 'https://medipulse.life';
const DEFAULT_ALLOWED_FRONTEND_ORIGINS = [
    'http://localhost:3000',
    'https://medipulse.life',
];

function getFrontendUrl(): string {
    return process.env.FRONTEND_URL || DEFAULT_FRONTEND_URL;
}

function getAllowedFrontendOrigins(): Set<string> {
    const configured = (process.env.ALLOWED_FRONTEND_ORIGINS || '')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);

    const origins = configured.length > 0 ? configured : DEFAULT_ALLOWED_FRONTEND_ORIGINS;
    const allowed = new Set<string>(origins);

    try {
        allowed.add(new URL(getFrontendUrl()).origin);
    } catch {
        // Ignore malformed FRONTEND_URL and rely on explicit allowlist.
    }

    return allowed;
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

        if (!getAllowedFrontendOrigins().has(parsed.origin)) {
            return undefined;
        }

        return parsed.toString();
    } catch {
        return undefined;
    }
}

export function createAuthRouter(
    sessionStore: SessionStore,
    authService: AuthService
): Router {
    const router = Router();

    async function completeCallback(code: string, state: string, res: Response) {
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

        const syncResult = await authService.syncKeycloakLogin(claims, primaryRole as 'doctor' | 'patient' | 'admin' | 'h_admin');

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

        const authSubjectId = syncResult.authSubject?.id === undefined ? undefined : Number(syncResult.authSubject.id);
        const sessionId = randomBytes(32).toString('hex');
        const sessionData = {
            sub: claims.sub,
            role: primaryRole,
            roles: claims.roles,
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
        res.cookie('auth-role', primaryRole, {
            httpOnly: false,
            secure: authConfig.secureCookie,
            sameSite: 'lax',
            maxAge: authConfig.sessionMaxAge * 1000,
            path: '/',
            domain: cookieDomain,
        });

        console.log(`[Auth] Session created for ${primaryRole}: ${sessionId.slice(0, 8)}...`);

        return {
            sessionId,
            returnTo,
            user: {
                sub: claims.sub,
                role: primaryRole,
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

            const { user, returnTo } = await completeCallback(code, state, res);
            const roleHome = ROLE_HOME[user.role] ?? '/login';
            const redirectTarget = returnTo || `${frontendUrl}${roleHome}`;
            console.log(`[Auth] GET /callback: Redirecting ${user.role} to ${redirectTarget}`);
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

        res.json({
            success: true,
            user: {
                sub: session.sub,
                role: session.role,
                roles: session.roles,
                preferred_username: session.preferred_username,
                name: session.name,
                given_name: session.given_name,
                family_name: session.family_name,
                email: session.email,
                auth_subject_id: session.auth_subject_id === undefined ? undefined : Number(session.auth_subject_id),
            },
        });
    });

    return router;
}
