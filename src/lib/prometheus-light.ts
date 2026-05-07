/**
 * Prometheus Metrics - Light Version
 * Essential metrics only (8 key metrics instead of 20+)
 * Optimized for limited storage
 */

import * as promClient from 'prom-client';

// Default metrics only (skip memory-heavy ones)
promClient.collectDefaultMetrics({ timeout: 5000 });

// ── Essential Metrics Only ────────────────────────────────────────

// HTTP Requests (combined counter)
export const httpRequestsTotal = new promClient.Counter({
  name: 'http_requests_total',
  help: 'Total HTTP requests',
  labelNames: ['status'],
});

// Request Duration (single histogram, aggregated)
export const httpRequestDurationSeconds = new promClient.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration',
  labelNames: ['status'],
  buckets: [0.1, 0.5, 1, 5], // Fewer buckets = less storage
});

// Backend Errors (single counter)
export const backendErrorsTotal = new promClient.Counter({
  name: 'backend_errors_total',
  help: 'Total backend errors',
});

// Vitals Processing
export const vitalsReceivedTotal = new promClient.Counter({
  name: 'vitals_received_total',
  help: 'Total vitals received',
});

export const vitalsInvalidTotal = new promClient.Counter({
  name: 'vitals_invalid_total',
  help: 'Invalid vitals rejected',
});

// Alerts
export const alertsGeneratedTotal = new promClient.Counter({
  name: 'alerts_generated_total',
  help: 'Total alerts generated',
});

// Health Status
export const healthCheckStatus = new promClient.Gauge({
  name: 'health_check_status',
  help: 'Service health (1=healthy, 0=unhealthy)',
});

// Active Sessions
export const activeSessions = new promClient.Gauge({
  name: 'active_sessions',
  help: 'Active user sessions',
});

export const metricsRegistry = promClient.register;
