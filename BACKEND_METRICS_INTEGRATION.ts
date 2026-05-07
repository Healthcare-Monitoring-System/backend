/**
 * Backend Integration Example - Prometheus Light Version
 * Copy this pattern into your Express app (src/index.ts or similar)
 */

import express from 'express';
import { metricsMiddlewareLight } from './middleware/metrics-light';
import { metricsRegistry } from './lib/prometheus-light';
import {
  trackVitalReceived,
  trackVitalInvalid,
  trackAlertGenerated,
  setActiveSessions,
  setHealthStatus,
} from './lib/metricsTracking-light';

const app = express();

// ── Middleware Setup ──────────────────────────────────────────
// Register metrics middleware EARLY in the chain
app.use(metricsMiddlewareLight);

// ── Metrics Endpoint ──────────────────────────────────────────
// Prometheus scrapes this endpoint every 30 seconds
app.get('/metrics', async (_req, res) => {
  try {
    res.set('Content-Type', metricsRegistry.contentType);
    res.end(await metricsRegistry.metrics());
  } catch (err) {
    res.status(500).end(err.message);
  }
});

// ── Health Endpoint ───────────────────────────────────────────
// Used by Docker healthchecks and Prometheus service monitoring
app.get('/health', async (_req, res) => {
  try {
    // Example: Check database connection
    const dbHealthy = await checkDatabase();
    
    // Example: Check Keycloak availability (optional)
    let keycloakHealthy = true;
    try {
      keycloakHealthy = await checkKeycloak();
    } catch {
      keycloakHealthy = false;
    }
    
    // Update health metric
    const allHealthy = dbHealthy && keycloakHealthy;
    setHealthStatus(allHealthy);
    
    // Return response
    const statusCode = allHealthy ? 200 : 503;
    res.status(statusCode).json({
      ok: allHealthy,
      timestamp: new Date().toISOString(),
      components: {
        database: dbHealthy ? 'healthy' : 'unhealthy',
        keycloak: keycloakHealthy ? 'healthy' : 'unhealthy',
      },
    });
  } catch (err) {
    setHealthStatus(false);
    res.status(503).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
  }
});

// ── Vitals Routes Example ─────────────────────────────────────
app.post('/vitals', async (req, res) => {
  try {
    trackVitalReceived();
    
    // Validate vital data
    if (!isValidVital(req.body)) {
      trackVitalInvalid();
      return res.status(400).json({ error: 'Invalid vital format' });
    }
    
    // Process and save vital
    await saveVital(req.body);
    
    res.status(201).json({ ok: true, id: '...' });
  } catch (err) {
    res.status(500).json({ error: 'Internal error' });
  }
});

// ── Alerts Routes Example ─────────────────────────────────────
app.post('/alerts', async (req, res) => {
  try {
    trackAlertGenerated();
    
    // Process alert
    await processAlert(req.body);
    
    res.status(201).json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Internal error' });
  }
});

// ── Session Management Example ────────────────────────────────
app.post('/auth/login', async (req, res) => {
  try {
    const user = await authenticateUser(req.body);
    
    // Update active session count
    const sessions = await getActiveSessions();
    setActiveSessions(sessions);
    
    res.json({ token: user.token });
  } catch (err) {
    res.status(401).json({ error: 'Authentication failed' });
  }
});

// ── Periodic Session Count Update ─────────────────────────────
// Update active sessions every minute
setInterval(async () => {
  try {
    const count = await getActiveSessions();
    setActiveSessions(count);
  } catch (err) {
    console.error('Failed to update session count:', err);
  }
}, 60000);

// ── Start Server ──────────────────────────────────────────────
const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
  console.log(`Backend running on port ${PORT}`);
  console.log(`  Metrics:  http://localhost:${PORT}/metrics`);
  console.log(`  Health:   http://localhost:${PORT}/health`);
  console.log(`  Prometheus scrapes every 30 seconds`);
});

// ── Helper Functions (implement according to your needs) ──────
async function checkDatabase(): Promise<boolean> {
  // TODO: Implement actual database health check
  // Example: try to execute simple query
  return true;
}

async function checkKeycloak(): Promise<boolean> {
  // TODO: Check Keycloak availability
  // Example: curl http://keycloak:8080/auth/health
  return true;
}

function isValidVital(data: any): boolean {
  // TODO: Validate vital data structure
  return data && typeof data === 'object';
}

async function saveVital(data: any): Promise<void> {
  // TODO: Save to database/Kafka
}

async function processAlert(data: any): Promise<void> {
  // TODO: Send alert to appropriate channel
}

async function authenticateUser(creds: any): Promise<{ token: string }> {
  // TODO: Authenticate against Keycloak or your auth system
  return { token: 'example-token' };
}

async function getActiveSessions(): Promise<number> {
  // TODO: Query number of active sessions
  // Example: SELECT COUNT(*) FROM sessions WHERE expires_at > NOW()
  return 0;
}
