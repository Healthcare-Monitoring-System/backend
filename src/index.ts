import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';
import { initSocket } from './lib/socket';
import { errorHandler } from './middleware/errorHandler';

import authRouter         from './routes/auth';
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
const PORT = Number(process.env.PORT ?? 4000);

// ── Middleware ───────────────────────────────────────────────────────────────
app.use(
  cors({
    origin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
    credentials: true,
  }),
);
app.use(express.json({ limit: '10mb' }));

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/api/v1/', (_req, res) => {
  res.json({ ok: true, service: 'healthcare-backend', version: '1.0.0' });
});

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/v1/auth',          authRouter);
app.use('/api/v1/patients',      patientsRouter);
app.use('/api/v1/doctors',       doctorsRouter);
app.use('/api/v1/devices',       devicesRouter);
app.use('/api/v1/alerts',        alertsRouter);
app.use('/api/v1/vitals',        vitalsRouter);
app.use('/api/v1/organizations', organizationsRouter);
app.use('/api/v1/audit-events',  auditEventsRouter);
app.use('/api/v1/assign-req',    assignReqRouter);
app.use('/api/v1/users',         usersRouter);

// Nested routes: /patients/:patientId/care-team and /patients/:patientId/notes
app.use('/api/v1/patients/:patientId/care-team', careTeamRouter);
app.use('/api/v1/patients/:patientId/notes',     clinicianNotesRouter);

// ── Error handler (must be last) ──────────────────────────────────────────────
app.use(errorHandler);

// ── HTTP server + Socket.IO ───────────────────────────────────────────────────
const server = http.createServer(app);
initSocket(server);

server.listen(PORT, () => {
  console.log(`[server] Healthcare backend listening on http://localhost:${PORT}`);
  console.log(`[server] API base: http://localhost:${PORT}/api/v1/`);
});

// ── Graceful shutdown ─────────────────────────────────────────────────────────
const shutdown = () => {
  console.log('[server] Shutting down...');
  server.close(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT',  shutdown);
