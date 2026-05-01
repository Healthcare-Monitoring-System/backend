# Healthcare Backend

Standalone REST API server for the HealthCare platform. Both the web frontend and mobile apps connect to this service.

## Setup

```bash
cp .env.example .env
# Fill in SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
npm install
npm run dev
```

## Production

```bash
npm run build
npm start
```

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Health check |
| GET | `/api/patients` | All patients with care team & devices |
| GET | `/api/patients/:id` | Single patient |
| GET | `/api/patients/:id/vitals?limit=100` | Vitals history (newest first, max 500) |
| GET | `/api/alerts?patientId=<id>` | Recent alerts (optionally filtered by patient) |
| PATCH | `/api/alerts/:id/acknowledge` | Acknowledge an alert |
| GET | `/api/devices` | All registered devices |
| GET | `/api/devices/:id` | Single device |
| GET | `/api/doctors` | All doctors |
| GET | `/api/doctors/:id` | Single doctor |

## Environment Variables

| Variable | Description |
|----------|-------------|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key (server-side only — never expose to browser) |
| `PORT` | Port to listen on (default: 4000) |
| `CORS_ORIGIN` | Comma-separated allowed origins (default: `http://localhost:3000`) |
