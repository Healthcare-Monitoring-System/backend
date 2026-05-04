# Quick Start Guide

Get the OIDC authentication system running in 5 minutes.

## Prerequisites

- Node.js 18+ installed
- PostgreSQL running locally or remote
- Keycloak server running (localhost:8080)

## Step 1: Install Dependencies

```bash
npm install
```

## Step 2: Configure Environment Variables

Create `.env.local` in the project root:

```env
# Keycloak
KEYCLOAK_URL=http://localhost:8080
KEYCLOAK_REALM=master
KEYCLOAK_CLIENT_ID=healthcare-backend
KEYCLOAK_CLIENT_SECRET=your-client-secret-from-keycloak

# PostgreSQL
DATABASE_URL=postgresql://postgres:password@localhost:5432/healthcare_db
DB_POOL_MAX=10
DB_IDLE_TIMEOUT=30000
DB_CONNECTION_TIMEOUT=2000

# Server
PORT=3000
NODE_ENV=development
SESSION_MAX_AGE=86400
SECURE_COOKIE=false
```

## Step 3: Apply Database Migrations

Run migrations using psql:

```bash
psql -U postgres -d healthcare_db -f supabase/migrations/003_auth_subjects.sql
psql -U postgres -d healthcare_db -f supabase/migrations/004_auth_subject_links.sql
```

Or if using Docker PostgreSQL:
```bash
docker exec postgres psql -U postgres -d healthcare_db -f migrations/003_auth_subjects.sql
docker exec postgres psql -U postgres -d healthcare_db -f migrations/004_auth_subject_links.sql
```

## Step 4: Start the Server

```bash
npm run dev
```

You should see:
```
Server running on http://localhost:3000
OIDC/Keycloak endpoint: http://localhost:8080/realms/master
Auth endpoints:
  GET  /api/auth/login
  POST /api/auth/callback
  POST /api/auth/logout
  GET  /api/auth/me
```

## Step 5: Test the Flow

### 5a. Get Login URL from Frontend

```bash
curl http://localhost:3000/api/auth/login
```

Response:
```json
{
  "success": true,
  "authUrl": "http://localhost:8080/realms/master/protocol/openid-connect/auth?..."
}
```

### 5b. User Visits authUrl

User authenticates at Keycloak (you should see login screen).

### 5c. Keycloak Redirects Back

Browser redirects to:
```
http://localhost:3000/api/auth/callback?code=...&state=...
```

### 5d. Check Session

If frontend received session_id in cookie, try:

```bash
curl -b "session_id=YOUR_SESSION_ID" \
  http://localhost:3000/api/protected/me
```

Response (if successful):
```json
{
  "success": true,
  "user": {
    "sub": "user-uuid",
    "role": "patient",
    "email": "user@example.com",
    ...
  }
}
```

## Common Issues

**"Cannot find module"**
- Run `npm install`
- Clear node_modules: `rm -rf node_modules && npm install`

**"KEYCLOAK_CLIENT_SECRET not set"**
- Check `.env.local` has correct variable names
- Check Keycloak client credentials tab for secret

**"Unauthorized: No session"**
- Session cookie not being sent - check browser cookie settings
- Session may have expired (24 hours default)

**"Connection refused" on database startup**
- Ensure PostgreSQL is running: `psql -U postgres`
- Check DATABASE_URL format: `postgresql://user:pass@host:port/db`
- If using Docker: `docker ps | grep postgres`
- Verify firewall allows port 5432

## Using in Your Routes

```typescript
// Protect route with authentication
app.get('/api/my-data', requireAuth, (req, res) => {
  res.json({
    userId: req.user.sub,
    role: req.user.role,
    email: req.user.email
  });
});

// Protect route with specific role
app.get('/api/doctors-only', requireRole(['doctor', 'admin']), (req, res) => {
  res.json({ message: 'Doctors only' });
});
```

## Next Steps

1. **Keycloak Setup**
   - Create OAuth client in Keycloak
   - Set redirect URI to `http://localhost:3000/api/auth/callback`
   - Get client secret

2. **Create Test Users**
   - Add users with different roles in Keycloak
   - Test login with different roles

3. **Implement Domain Routes**
   - See `/api/doctors` and `/api/patients` examples
   - Add your own business logic

4. **Frontend Integration**
   - Call GET /api/auth/login to get authUrl
   - Redirect to authUrl
   - Frontend calls POST /api/auth/callback after Keycloak redirects
   - Store user info in React state (not localStorage!)

## For More Details

- See [README.md](./README.md) for architecture overview
- See [OIDC_IMPLEMENTATION.md](./OIDC_IMPLEMENTATION.md) for detailed documentation
- See [.env.example](./.env.example) for all configuration options

## Production Checklist

Before deploying:

- [ ] Change `NODE_ENV` to `production`
- [ ] Set `SECURE_COOKIE` to `true`
- [ ] Use HTTPS for all URLs
- [ ] Replace InMemorySessionStore with Redis
- [ ] Set strong `KEYCLOAK_CLIENT_SECRET`
- [ ] Configure CORS for frontend domain
- [ ] Enable email verification in Keycloak
- [ ] Set up monitoring and logging
- [ ] Test with multiple users and roles

Good luck! 🚀
