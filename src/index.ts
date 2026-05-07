/**
 * Main Express application entry point.
 * Sets up OIDC/PKCE authentication with Keycloak.
 */

import 'dotenv/config';
import cookieParser from 'cookie-parser';
import { closeDatabase } from './db/client';
import { InMemorySessionStore } from './auth/sessionStore';
import { initializeJWKS as initJWKS } from './auth/jwt';
import { authConfig } from './auth/config';
import { createAuthenticationMiddleware, createRoleAuthorizationMiddleware } from './auth/middleware';
import { AuthService } from './db/authService';

import express from 'express';
import cors from 'cors';
import http from 'http';
import { initSocket } from './lib/socket';
import { errorHandler } from './middleware/errorHandler';
import { metricsMiddleware } from './middleware/metrics';
import { metricsRegistry, healthCheckStatus } from './lib/prometheus';

import { createAuthRouter } from './routes/auth';
import { createAdminRouter } from './routes/admin';
import patientsRouter     from './routes/patients';
import doctorsRouter      from './routes/doctors';
import devicesRouter      from './routes/devices';
import alertsRouter       from './routes/alerts';
import vitalsRouter       from './routes/vitals';
import careTeamRouter     from './routes/careTeam';
import organizationsRouter from './routes/organizations';
import auditEventsRouter  from './routes/auditEvents';
import assignReqRouter    from './routes/assignReq';
import clinicianNotesRouter from './routes/clinicianNotes';
import usersRouter         from './routes/users';

const app = express();
const port = process.env.PORT || 8000;

// ── Middleware ───────────────────────────────────────────────────────────────
app.use(
  cors({
    origin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
    credentials: true,
  }),
);

// Apply metrics middleware EARLY to track all requests
app.use(metricsMiddleware);

// Apply middleware BEFORE routes
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

const sessionStore = new InMemorySessionStore();
const authService = new AuthService();
const authRouter = createAuthRouter(sessionStore, authService);
const adminRouter = createAdminRouter(authService);

app.get('/api/v1/', (_req, res) => {
  res.json({ ok: true, service: 'healthcare-backend', version: '1.0.0' });
});

// ── Prometheus Metrics & Health Endpoints ─────────────────────────────────────
// Metrics endpoint for Prometheus scraping (OpenMetrics format)
app.get('/metrics', async (_req, res) => {
  try {
    res.set('Content-Type', metricsRegistry.contentType);
    res.end(await metricsRegistry.metrics());
  } catch (err) {
    console.error('Error generating metrics:', err);
    res.status(500).end('Internal Server Error');
  }
});

// Health check endpoint
app.get('/health', async (_req, res) => {
  try {
    // Check database connectivity
    const dbHealthy = true; // TODO: Add actual database health check
    healthCheckStatus.labels('database').set(dbHealthy ? 1 : 0);

    if (!dbHealthy) {
      return res.status(503).json({
        ok: false,
        timestamp: new Date().toISOString(),
        components: {
          database: 'unhealthy',
        },
      });
    }

    res.status(200).json({
      ok: true,
      timestamp: new Date().toISOString(),
      service: 'healthcare-backend',
      version: '1.0.0',
      components: {
        database: 'healthy',
      },
    });
  } catch (err) {
    console.error('Health check error:', err);
    res.status(503).json({
      ok: false,
      timestamp: new Date().toISOString(),
      error: 'Internal health check error',
    });
  }
});

// Initialize JWT verification
try {
    initJWKS(authConfig.keycloakUrl, authConfig.keycloakRealm);
    console.log('JWKS client initialized');
} catch (error) {
    console.error('Failed to initialize JWKS:', error);
    process.exit(1);
}

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/auth',          authRouter);
app.use('/api/v1/patients',      patientsRouter);
app.use('/api/v1/doctors',       doctorsRouter);
app.use('/api/v1/devices',       devicesRouter);
app.use('/api/v1/alerts',        alertsRouter);
app.use('/api/v1/vitals',        vitalsRouter);
app.use('/api/v1/organizations', organizationsRouter);
app.use('/api/v1/audit-events',  auditEventsRouter);
app.use('/api/v1/assign-req',    assignReqRouter);
app.use('/api/v1/users',         usersRouter);
app.use('/api/v1/admin',         adminRouter);

// Nested routes: /patients/:patientId/care-team and /patients/:patientId/notes
app.use('/api/v1/patients/:patientId/care-team', careTeamRouter);
app.use('/api/v1/patients/:patientId/notes',     clinicianNotesRouter);

// Create middleware instances
const requireAuth = createAuthenticationMiddleware(sessionStore);
const requireRole = (roles: string[]) =>
    createRoleAuthorizationMiddleware(sessionStore, roles);

// Protected route example: GET /api/protected/me (requires authentication)
app.get('/api/protected/me', requireAuth, (req, res) => {
    res.json({
        success: true,
        user: req.user,
    });
});


// ── Error handler (must be last) ──────────────────────────────────────────────
app.use(errorHandler);

// ── HTTP server + Socket.IO ───────────────────────────────────────────────────
const server = http.createServer(app);
initSocket(server);

server.listen(port, () => {
  console.log(`[server] Healthcare backend listening on http://localhost:${port}`);
  console.log(`[server] API base: http://localhost:${port}/api/v1/`);
});

// ── Graceful shutdown ─────────────────────────────────────────────────────────
const shutdown = () => {
  console.log('[server] Shutting down...');
  server.close(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT',  shutdown);



// // Error handling middleware
// app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
//     console.error('Unhandled error:', err);
//     res.status(500).json({
//         success: false,
//         message: 'Internal server error',
//         error: process.env.NODE_ENV === 'development' ? err.message : undefined,
//     });
// });
