import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { prisma } from './prisma';
import { queryLatestVital } from './influx';

const POLL_INTERVAL_MS = 5_000;

export function initSocket(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  // ── Connection handling ──────────────────────────────────────────────────
  io.on('connection', (socket: Socket) => {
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

            // Emit to the patient-specific room and to all subscribers
            const payload = {
              patientId: patientIdStr,
              ...vital,
            };

            io.to(`patient:${patientIdStr}`).emit('vital-update', payload);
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
  (io as SocketIOServer & { stopPolling: () => void }).stopPolling = () => {
    pollActive = false;
  };

  return io;
}
