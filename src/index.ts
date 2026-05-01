import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import patientsRouter from './routes/patients';
import alertsRouter from './routes/alerts';
import devicesRouter from './routes/devices';
import doctorsRouter from './routes/doctors';
import { errorHandler } from './middleware/errorHandler';

const app = express();
const PORT = Number(process.env['PORT'] ?? 4000);
const CORS_ORIGIN = (process.env['CORS_ORIGIN'] ?? 'http://localhost:3000').split(',');

app.use(helmet());
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json());

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ts: new Date().toISOString() });
});

app.use('/api/patients', patientsRouter);
app.use('/api/alerts', alertsRouter);
app.use('/api/devices', devicesRouter);
app.use('/api/doctors', doctorsRouter);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`Healthcare API running on http://localhost:${PORT}`);
});
