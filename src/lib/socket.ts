import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { prisma } from './prisma';
import { queryLatestVital } from './influx';
import { getAllowedFrontendOrigins } from '../auth/frontendOrigins';

const POLL_INTERVAL_MS = 2_000;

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

            // Emit critical alert if overallStatus is critical (debounced)
            if (vital.overallStatus === 'critical') {
              const now = Date.now();
              const lastEmit = lastAlertEmit[patientIdStr] ?? 0;
              if (now - lastEmit > ALERT_DEBOUNCE_MS) {
                lastAlertEmit[patientIdStr] = now;
                try {
                  // Look up the device's first active assignment to get the device row
                  const device = await prisma.device.findUnique({ where: { deviceId: vital.deviceId } });
                  if (device) {
                    const alert = await prisma.alert.create({
                      data: {
                        deviceId:    device.deviceId,
                        patientId:   BigInt(patientIdStr),
                        ts:          new Date(),
                        pulse:       Math.round(payload.pulse_rate),
                        bloodOxygen: payload.spo2,
                        temperature: payload.temperature,
                        isFalling:   payload.isFalling ?? false,
                        isMoving:    payload.isMoving  ?? false,
                        hrStatus:    (payload.hrStatus   as 'normal'|'warning'|'critical'|null) ?? null,
                        spo2Status:  (payload.spo2Status as 'normal'|'warning'|'critical'|null) ?? null,
                        tempStatus:  (payload.tempStatus as 'normal'|'warning'|'critical'|null) ?? null,
                        reason:      `Overall vitals critical: HR ${payload.pulse_rate}, SpO2 ${payload.spo2}, Temp ${payload.temperature}`,
                      },
                    });
                    const alertPayload = {
                      id:           alert.id.toString(),
                      patientId:    patientIdStr,
                      deviceId:     vital.deviceId,
                      alertType:    'critical',
                      severity:     'critical',
                      message:      alert.reason,
                      triggeredAt:  alert.ts.toISOString(),
                      acknowledged: false,
                    };
                    _io!.to(`patient:${patientIdStr}`).emit('critical-alert', alertPayload);
                    console.log(`[socket] critical alert emitted for patient ${patientIdStr}`);
                  }
                } catch (alertErr) {
                  console.error('[socket] failed to create critical alert:', alertErr);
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

  // Expose cleanup for graceful shutdown
  (_io as SocketIOServer & { stopPolling: () => void }).stopPolling = () => {
    pollActive = false;
  };

  return _io;
}
