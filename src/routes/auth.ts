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

        const decodedToken = await verifyToken(access_token);
        const claims = extractClaims(decodedToken);
        const primaryRole = getPrimaryRole(claims.roles);
        if (!ROLE_HOME[primaryRole]) {
            throw new Error(`No supported application role found in Keycloak token. Roles: ${claims.roles.join(', ') || 'none'}`);
        }

        let authSubject;
        try {
            authSubject = await authService.upsertAuthSubject(claims.sub);
        } catch (dbError) {
            console.error('Database error upserting auth subject:', dbError);
        }

        if (authSubject) {
            try {
                if (primaryRole === 'doctor' || primaryRole === 'medical') {
                    await authService.linkAuthSubjectToDoctor(authSubject.id, claims.email);
                } else if (primaryRole === 'patient') {
                    await authService.linkAuthSubjectToPatient(authSubject.id, claims.email);
                }
                // admin and h_admin roles don't need linking - they're system/organization admins
            } catch (linkError) {
                console.error('Error linking auth subject:', linkError);
            }
        }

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
            auth_subject_id: authSubject?.id,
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
        });
        res.cookie('auth-role', primaryRole, {
            httpOnly: false,
            secure: authConfig.secureCookie,
            sameSite: 'lax',
            maxAge: authConfig.sessionMaxAge * 1000,
            path: '/',
        });

        console.log(`[Auth] Session created for ${primaryRole}: ${sessionId.slice(0, 8)}...`);

        return {
            sessionId,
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

            // Store PKCE data server-side
            await sessionStore.setPKCEData(state, {
                state,
                code_verifier: verifier,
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

            if (!code || !state) {
                return res.redirect(`${process.env.FRONTEND_URL || 'http://127.0.0.1:3000'}/login?auth=missing`);
            }

            const { user } = await completeCallback(code, state, res);
            const frontendUrl = process.env.FRONTEND_URL || 'http://127.0.0.1:3000';
            console.log(`[Auth] GET /callback: Redirecting ${user.role} to ${ROLE_HOME[user.role]}`);
            res.redirect(`${frontendUrl}${ROLE_HOME[user.role] ?? '/login'}`);
        } catch (error) {
            console.error('[Auth] Callback redirect error:', error);
            const frontendUrl = process.env.FRONTEND_URL || 'http://127.0.0.1:3000';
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
     * POST /api/auth/logout
     * Clears session and cookie.
     */
    router.get('/logout', async (req: Request, res: Response) => {
        try {
            const sessionId = getSessionId(req);
            
            const session = await sessionStore.getSession(sessionId || '');

            const idToken = session?.id_token;

            if (sessionId) {
                await sessionStore.deleteSession(sessionId);
            }

            clearSessionCookie(res);
            res.clearCookie('auth-token', {
                secure: authConfig.secureCookie,
                sameSite: 'lax',
                path: '/',
            });
            res.clearCookie('auth-role', {
                secure: authConfig.secureCookie,
                sameSite: 'lax',
                path: '/',
            });

            const keycloakLogout = `${authConfig.keycloakUrl}/realms/${authConfig.keycloakRealm}/protocol/openid-connect/logout`;
            const postLogoutRedirect = process.env.POST_LOGOUT_REDIRECT_URI || 'http://localhost:3000/login';

            const params = new URLSearchParams({
                post_logout_redirect_uri: postLogoutRedirect,
                id_token_hint: idToken || '',
            });

            const url = `${keycloakLogout}?${params.toString()}`;

            res.json({
                status: "ok",
                url: url
            });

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
            });
            res.clearCookie('auth-role', {
                secure: authConfig.secureCookie,
                sameSite: 'lax',
                path: '/',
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
                auth_subject_id: session.auth_subject_id,
            },
        });
    });

    return router;
}
