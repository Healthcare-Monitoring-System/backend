/**
 * Main Express application entry point.
 * Sets up OIDC/PKCE authentication with Keycloak.
 */

import dotenv from 'dotenv';
dotenv.config();

import express, { Express } from 'express';
import cookieParser from 'cookie-parser';
import { initializeDatabase, getDatabase, closeDatabase } from './db/client';
import { InMemorySessionStore } from './auth/sessionStore';
import { initializeJWKS as initJWKS } from './auth/jwt';
import { getAuthConfig } from './auth/config';
import { createAuthenticationMiddleware, createRoleAuthorizationMiddleware } from './auth/middleware';
import { AuthService } from './db/authService';
import { createAuthRouter } from './routes/auth';
import { createDoctorsRouter } from './routes/doctors';
import { createPatientsRouter } from './routes/patients';
import { createAlertsRouter } from './routes/alerts';
import { createDevicesRouter } from './routes/devices';
import cors from 'cors';

const app: Express = express();
const port = process.env.PORT || 8000;
const authConfig = getAuthConfig();

app.use(cors({
    origin: 'http://localhost:3000',
    credentials: true
}));


// Initialize session store
const sessionStore = new InMemorySessionStore();

// Initialize database pool
let dbPool;
try {
    dbPool = initializeDatabase();
    console.log('Database pool initialized');
} catch (error) {
    console.error('Failed to initialize database:', error);
    process.exit(1);
}

// Initialize auth service
const authService = new AuthService(dbPool);

// Initialize JWT verification
try {
    initJWKS(authConfig.keycloakUrl, authConfig.keycloakRealm);
    console.log('JWKS client initialized');
} catch (error) {
    console.error('Failed to initialize JWKS:', error);
    process.exit(1);
}

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Create middleware instances
const requireAuth = createAuthenticationMiddleware(sessionStore);
const requireRole = (roles: string[]) =>
    createRoleAuthorizationMiddleware(sessionStore, roles);

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
});

// Auth routes (public - no authentication required for login/callback)
app.use('/api/auth', createAuthRouter(sessionStore, authService));

// Application routes with auth
app.use('/api/doctors', createDoctorsRouter(sessionStore, authService));
app.use('/api/patients', createPatientsRouter(sessionStore, authService));
app.use('/api/alerts', createAlertsRouter(sessionStore));
app.use('/api/devices', createDevicesRouter(sessionStore));

// Protected route example: GET /api/protected/me (requires authentication)
app.get('/api/protected/me', requireAuth, (req, res) => {
    res.json({
        success: true,
        user: req.user,
    });
});

// Role-based protected route example: doctors only
app.get('/api/protected/doctors/info', requireRole(['doctor', 'admin']), (req, res) => {
    res.json({
        success: true,
        message: 'Doctor/admin only endpoint',
        user: req.user,
    });
});

// Role-based protected route example: patients only
app.get('/api/protected/patients/info', requireRole(['patient']), (req, res) => {
    res.json({
        success: true,
        message: 'Patient only endpoint',
        user: req.user,
    });
});

// Error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error('Unhandled error:', err);
    res.status(500).json({
        success: false,
        message: 'Internal server error',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined,
    });
});

// Start server
const server = app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
    console.log(`OIDC/Keycloak endpoint: ${authConfig.keycloakUrl}/realms/${authConfig.keycloakRealm}`);
    console.log('Auth endpoints:');
    console.log('  GET  /api/auth/login');
    console.log('  POST /api/auth/callback');
    console.log('  POST /api/auth/logout');
    console.log('  GET  /api/auth/me');
});

// Graceful shutdown
async function shutdown(signal: string) {
    console.log(`${signal} received, shutting down gracefully...`);

    server.close(async () => {
        sessionStore.destroy();
        await closeDatabase();
        console.log('Server shut down');
        process.exit(0);
    });

    // Force shutdown after 10 seconds
    setTimeout(() => {
        console.error('Forced shutdown after timeout');
        process.exit(1);
    }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default app;
