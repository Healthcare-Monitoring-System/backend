import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { randomUUID } from 'crypto';
import { prisma } from './prisma';
import { queryLatestVital } from './influx';
import { getAllowedFrontendOrigins } from '../auth/frontendOrigins';

const POLL_INTERVAL_MS = 1_000;
// How often to reload alert thresholds from the DB (5 minutes)
const THRESHOLD_RELOAD_MS = 5 * 60 * 1_000;

const THRESHOLDS_KEY = 'alert_thresholds';

interface AlertThresholds {
  hrCritical:     number;  // upper critical (tachycardia)
  hrWarning:      number;  // upper warning
  hrLow:          number;  // lower critical (bradycardia)
  hrLowWarning:   number;  // lower warning
  spo2Critical:   number;  // lower critical (hypoxia)
  spo2Warning:    number;  // lower warning
  tempCritical:   number;  // upper critical (hyperthermia)
  tempWarning:    number;  // upper warning
  tempLow:        number;  // lower critical (hypothermia)
  tempLowWarning: number;  // lower warning
}

const DEFAULT_THRESHOLDS: AlertThresholds = {
  hrCritical:     120,
  hrWarning:      100,
  hrLow:          40,
  hrLowWarning:   50,
  spo2Critical:   90,
  spo2Warning:    94,
  tempCritical:   39.0,
  tempWarning:    38.0,
  tempLow:        35.0,
  tempLowWarning: 36.0,
};

let cachedThresholds: AlertThresholds = { ...DEFAULT_THRESHOLDS };

async function loadThresholds(): Promise<void> {
  try {
    const row = await prisma.systemSetting.findUnique({
      where: { key: THRESHOLDS_KEY },
    });
    if (row?.value) {
      cachedThresholds = { ...DEFAULT_THRESHOLDS, ...(row.value as object) };
    }
  } catch {
    // Non-fatal — keep using the previously cached values
  }
}

/** Compute the highest alert severity for the given vital values using admin thresholds. */
function computeAlertSeverity(
  pulse: number | null,
  spo2: number | null,
  temp: number | null,
  t: AlertThresholds,
): 'critical' | 'warning' | 'normal' {
  const hrHighCrit  = pulse !== null && pulse > t.hrCritical;
  const hrLowCrit   = pulse !== null && pulse < t.hrLow;
  const spo2Crit    = spo2  !== null && spo2  < t.spo2Critical;
  const tempHighCrit = temp !== null && temp  > t.tempCritical;
  const tempLowCrit  = temp !== null && temp  < t.tempLow;
  if (hrHighCrit || hrLowCrit || spo2Crit || tempHighCrit || tempLowCrit) return 'critical';

  const hrHighWarn  = pulse !== null && pulse > t.hrWarning;
  const hrLowWarn   = pulse !== null && pulse < t.hrLowWarning;
  const spo2Warn    = spo2  !== null && spo2  < t.spo2Warning;
  const tempHighWarn = temp !== null && temp  > t.tempWarning;
  const tempLowWarn  = temp !== null && temp  < t.tempLowWarning;
  if (hrHighWarn || hrLowWarn || spo2Warn || tempHighWarn || tempLowWarn) return 'warning';

  return 'normal';
}

/** Build a human-readable alert reason string. */
function buildAlertReason(
  pulse: number,
  spo2: number,
  temp: number,
  severity: 'critical' | 'warning',
  t: AlertThresholds,
  overallStatus?: string | null,
): string {
  const parts: string[] = [];
  if (pulse > t.hrCritical || pulse < t.hrLow || pulse > t.hrWarning || pulse < t.hrLowWarning) {
    parts.push(`HR ${pulse} bpm`);
  }
  if (spo2 < t.spo2Critical || spo2 < t.spo2Warning) {
    parts.push(`SpO₂ ${spo2}%`);
  }
  if (temp > t.tempCritical || temp < t.tempLow || temp > t.tempWarning || temp < t.tempLowWarning) {
    parts.push(`Temp ${temp}°C`);
  }
  if (parts.length === 0 && overallStatus) {
    parts.push(`Status: ${overallStatus}`);
  }
  const label = severity === 'critical' ? 'Critical' : 'Warning';
  return `${label} vitals detected${parts.length ? ': ' + parts.join(', ') : ''}.`;
}

let _io: SocketIOServer | null = null;

/** Returns the Socket.IO server instance (available after initSocket is called). */
export function getIO(): SocketIOServer {
  if (!_io) throw new Error('[socket] Socket.IO server has not been initialized yet.');
  return _io;
}
// Debounce critical alerts: don't re-emit for the same patient within 2 minutes
const ALERT_DEBOUNCE_MS = 2 * 60 * 1_000;
const lastAlertEmit: Record<string, number> = {};

export function initSocket(httpServer: HttpServer): SocketIOServer {
  _io = new SocketIOServer(httpServer, {
    cors: {
      origin: getAllowedFrontendOrigins(),
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  // ── Connection handling ──────────────────────────────────────────────────
  _io.on('connection', (socket: Socket) => {
    console.log(`[socket] client connected: ${socket.id}`);

    // Client can subscribe to a specific patient's vitals
    socket.on('subscribe:patient', (patientId: string) => {
      socket.join(`patient:${patientId}`);
    });

    socket.on('unsubscribe:patient', (patientId: string) => {
      socket.leave(`patient:${patientId}`);
    });

    // Doctor subscribes to their own doctor room to receive alerts regardless of which page they're on
    socket.on('subscribe:doctor', (doctorId: string) => {
      socket.join(`doctor:${doctorId}`);
    });

    socket.on('unsubscribe:doctor', (doctorId: string) => {
      socket.leave(`doctor:${doctorId}`);
    });

    // Doctor acknowledges a real-time threshold alert — broadcast to patient room so patient banner also hides.
    // If the alertId is a numeric DB id (ML model alert), also mark acknowledged=true in PostgreSQL.
    socket.on('acknowledge:alert', ({ alertId, patientId }: { alertId: string; patientId: string }) => {
      if (typeof alertId !== 'string' || typeof patientId !== 'string') return;

      // Re-broadcast to patient room so both sides update in real-time
      _io!.to(`patient:${patientId}`).emit('alert-acknowledged', { id: alertId });

      // If this is a DB-backed alert (numeric ID from ML model), persist acknowledged=true
      const numericId = Number(alertId);
      if (Number.isInteger(numericId) && numericId > 0) {
        prisma.alert.update({
          where: { id: BigInt(numericId) },
          data:  { acknowledged: true },
        }).catch(() => { /* non-fatal — socket broadcast already succeeded */ });
      }
    });

    socket.on('disconnect', () => {
      console.log(`[socket] client disconnected: ${socket.id}`);
    });
  });

  // ── Polling loop — reads InfluxDB and broadcasts vital-update events ─────
  let pollActive = true;

  const poll = async () => {
    if (!pollActive) return;

    try {
      // Get all active patient→device assignments
      const assignments = await prisma.patientDeviceAssignment.findMany({
        where: { validTo: null },
        select: { patientId: true, deviceId: true },
      });

      await Promise.allSettled(
        assignments.map(async ({ patientId, deviceId }) => {
          try {
            const vital = await queryLatestVital(deviceId);
            if (!vital) return;

            const patientIdStr = patientId.toString();

            // Map VitalPoint → D1VitalData field names that the frontend expects.
            // is_moving / is_falling are encoded both as booleans (for status logic)
            // and as a synthetic motion_data object (for VitalsGrid motion card).
            const payload = {
              patientId:   patientIdStr,
              deviceId:    vital.deviceId,
              timestamp:   vital.timestamp,
              pulse_rate:  vital.pulse        ?? 0,
              spo2:        vital.bloodOxygen  ?? 0,
              temperature: vital.temperature  ?? 0,
              isFalling:   vital.isFalling,
              isMoving:    vital.isMoving,
              hrStatus:    vital.hrStatus,
              spo2Status:  vital.spo2Status,
              tempStatus:  vital.tempStatus,
              overallStatus: vital.overallStatus,
              riskScore:   vital.riskScore,
              // D1VitalData compat field — motion_data object
              motion_data: {
                acc:  { x: vital.isMoving ? 1 : 0, y: vital.isFalling ? 2 : 0, z: 0 },
                gyro: { x: 0, y: 0, z: 0 },
              },
            };

            _io!.to(`patient:${patientIdStr}`).emit('vital-update', payload);

            // ── Emit latest risk predictions from model_predictions table ──────
            try {
              const preds = await prisma.modelPrediction.findMany({
                where: {
                  deviceId,
                  modelName: { in: ['mlp_risk', 'lstm_risk'] },
                },
                orderBy: { ts: 'desc' },
                take: 4, // 2 models × up to 2 rows each — first of each is newest
              });
              const currentPred = preds.find((p) => p.modelName === 'mlp_risk');
              const futurePred  = preds.find((p) => p.modelName === 'lstm_risk');
              if (currentPred || futurePred) {
                _io!.to(`patient:${patientIdStr}`).emit('risk-update', {
                  patientId:   patientIdStr,
                  currentRisk: currentPred
                    ? { riskLevel: currentPred.riskLevel, riskScore: currentPred.riskScore, ts: currentPred.ts.toISOString() }
                    : null,
                  futureRisk: futurePred
                    ? { riskLevel: futurePred.riskLevel, riskScore: futurePred.riskScore, ts: futurePred.ts.toISOString() }
                    : null,
                });
              }
            } catch {
              // Non-fatal: prediction query failure must not crash the vital poll
            }

            // Emit threshold alert if vitals breach admin-configured bounds OR if
            // the InfluxDB-computed overallStatus is warning/critical. Alerts are
            // real-time only — NOT stored in the database (ML model handles DB alerts).
            const thresholdSeverity = computeAlertSeverity(
              payload.pulse_rate,
              payload.spo2,
              payload.temperature,
              cachedThresholds,
            );
            // Combine with InfluxDB's own overallStatus
            const effectiveSeverity: 'critical' | 'warning' | 'normal' =
              thresholdSeverity === 'critical' || vital.overallStatus === 'critical'
                ? 'critical'
                : thresholdSeverity === 'warning' || vital.overallStatus === 'warning'
                  ? 'warning'
                  : 'normal';

            if (effectiveSeverity !== 'normal') {
              // Separate debounce keys per patient × severity so a warning → critical
              // escalation can still fire even if warning was recently emitted.
              const debounceKey = `${patientIdStr}:${effectiveSeverity}`;
              const now = Date.now();
              const lastEmit = lastAlertEmit[debounceKey] ?? 0;
              if (now - lastEmit > ALERT_DEBOUNCE_MS) {
                lastAlertEmit[debounceKey] = now;
                try {
                  const reason = buildAlertReason(
                    payload.pulse_rate,
                    payload.spo2,
                    payload.temperature,
                    effectiveSeverity,
                    cachedThresholds,
                    vital.overallStatus,
                  );
                  const alertPayload = {
                    id:           randomUUID(),
                    patientId:    patientIdStr,
                    deviceId:     vital.deviceId,
                    alertType:    effectiveSeverity,
                    severity:     effectiveSeverity,
                    message:      reason,
                    triggeredAt:  new Date().toISOString(),
                    acknowledged: false,
                  };

                  // Emit to the patient's room
                  _io!.to(`patient:${patientIdStr}`).emit('critical-alert', alertPayload);

                  // Also emit to the assigned doctor's room
                  try {
                    const careEntry = await prisma.careTeam.findFirst({
                      where: { patientId: BigInt(patientIdStr) },
                      select: { doctorId: true },
                    });
                    if (careEntry) {
                      _io!.to(`doctor:${careEntry.doctorId.toString()}`).emit('critical-alert', alertPayload);
                    }
                  } catch {
                    // Non-fatal — patient room delivery already succeeded
                  }

                  console.log(`[socket] ${effectiveSeverity} alert emitted for patient ${patientIdStr}`);
                } catch (alertErr) {
                  console.error('[socket] failed to emit threshold alert:', alertErr);
                }
              }
            }
          } catch {
            // Non-fatal: single device failure must not crash the loop
          }
        }),
      );
    } catch (err) {
      console.error('[socket] polling error:', err);
    }

    if (pollActive) {
      setTimeout(poll, POLL_INTERVAL_MS);
    }
  };

  // Start polling after a short delay to let the server fully start
  setTimeout(poll, 2_000);

  // Load alert thresholds from DB now, and reload periodically
  loadThresholds();
  setInterval(loadThresholds, THRESHOLD_RELOAD_MS);

  // Expose cleanup for graceful shutdown
  (_io as SocketIOServer & { stopPolling: () => void }).stopPolling = () => {
    pollActive = false;
  };

  return _io;
}
