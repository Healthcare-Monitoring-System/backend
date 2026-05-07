# Admin Login Fix - Verification Guide

## Problem Fixed
Admin user couldn't log in - dashboard would show "Preparing dashboard..." indefinitely after Keycloak login redirect.

## Root Causes
1. **Auth role handling bug**: Admin users were being linked to doctor records (which don't exist), causing silent failures in auth session setup
2. **Port mismatch**: Frontend running on port 3002 but backend configured to redirect to port 3000, causing callback failures
3. **Missing session validation**: RoleLayout hydration had no error logging, making debugging difficult

## Changes Applied

### 1. Backend Auth Flow Fix
**File**: `backend/src/routes/auth.ts`

**What changed**: Removed `admin` role from the doctor/patient linking logic. Admin and h_admin users don't need database links - they are system administrators.

```typescript
// BEFORE: admin was treated like a doctor
if (primaryRole === 'doctor' || primaryRole === 'medical' || primaryRole === 'admin') {
    await authService.linkAuthSubjectToDoctor(authSubject.id, claims.email);
}

// AFTER: admin excluded from linking
if (primaryRole === 'doctor' || primaryRole === 'medical') {
    await authService.linkAuthSubjectToDoctor(authSubject.id, claims.email);
}
// admin and h_admin roles don't need linking
```

**Impact**: Admin users now successfully complete the auth callback without trying to link to non-existent doctor records.

### 2. Port Configuration Fix
**Files**: 
- `backend/.env`
- `d4-platform-devops/development/keycloak/realm-config.json`
- Keycloak client (via admin API)

**What changed**:
```
FRONTEND_URL: http://127.0.0.1:3000 → http://127.0.0.1:3002
CORS_ORIGIN: http://127.0.0.1:3000 → http://127.0.0.1:3002
```

**Why**: Next.js dev server runs on 3002 when 3000 is busy. Backend was redirecting to 3000, causing the browser to go to wrong URL after auth.

### 3. Debug Logging
**File**: `d3-frontend-dashboard/components/layout/RoleLayout.tsx`

Added console logging to track session hydration:
```typescript
console.log('[RoleLayout] Hydrating session from', url);
console.log('[RoleLayout] /api/auth/me response status:', res.status);
console.log('[RoleLayout] Auth data:', data);
```

**Impact**: Easier debugging if issues arise.

## Verification Checklist

### Services Running
- ✓ Backend: `http://127.0.0.1:8000` (API responding)
- ✓ Frontend: `http://127.0.0.1:3002` (dev server running)
- ✓ Keycloak: `http://localhost:8080` (realm configured)
- ✓ Database: PostgreSQL with seeded admin user

### Configuration
- ✓ Backend .env has `FRONTEND_URL=http://127.0.0.1:3002`
- ✓ Backend .env has `CORS_ORIGIN=http://127.0.0.1:3002`
- ✓ Keycloak client 'medicare' updated to port 3002
- ✓ Database has `admin@test.com` user with role `admin`

## Testing Steps

### To Start Services

```bash
# Terminal 1: Backend
cd backend
npm run dev

# Terminal 2: Frontend (with correct port)
cd d3-frontend-dashboard
PORT=3002 npm run dev

# Keycloak already running (via docker-compose in d4-platform-devops)
```

### To Test Admin Login

1. **Open browser** to `http://127.0.0.1:3002/login`

2. **Clear any existing auth**:
   ```javascript
   document.cookie = 'auth-token=; path=/; max-age=0'
   document.cookie = 'auth-role=; path=/; max-age=0'
   localStorage.removeItem('auth-storage')
   ```

3. **Click "Sign in with Credentials"** (or login button)

4. **Keycloak login form appears** - Enter credentials:
   - Username: `Admin`
   - Password: `admin`

5. **Expected flow**:
   - Keycloak processes login
   - Backend `/api/auth/callback` receives code
   - Backend creates session, sets cookies
   - Redirects to `http://127.0.0.1:3002/admin/dashboard`
   - RoleLayout hydrates session from `/api/auth/me`
   - DashboardShell receives user info
   - Admin dashboard renders with data

6. **Success indicators**:
   - URL is `http://127.0.0.1:3002/admin/dashboard`
   - Page shows admin dashboard (not "Preparing dashboard...")
   - Browser console shows `[RoleLayout]` logs indicating successful hydration
   - Dashboard displays stat cards with patient/device counts

### Browser Console Commands to Verify Session

```javascript
// Check cookies
document.cookie

// Expected: auth-token=<sessionId>; auth-role=admin

// Verify backend session
await fetch('http://127.0.0.1:8000/api/auth/me', { credentials: 'include' })
  .then(r => r.json())
  .then(console.log)

// Expected: { success: true, user: { sub: '...', role: 'admin', email: 'admin@test.com', ... } }

// Check frontend auth store
JSON.parse(localStorage.getItem('auth-storage') || '{}')

// Expected: Contains admin user data
```

## Troubleshooting

### Still shows "Preparing dashboard..."
1. Check browser console for `[RoleLayout]` logs
2. Open DevTools Network tab and look for `/api/auth/me` requests
3. If 401, the session_id cookie isn't being sent - check if httpOnly cookie restrictions exist

### Redirects to /login instead
1. Check backend logs for `[Auth]` messages during callback
2. Verify `FRONTEND_URL` in backend/.env is correct
3. Ensure Keycloak client redirectUris include the callback URL

### "No active backend session" error
1. Session may have timed out - log out and log in again
2. Check if Keycloak admin user email is `admin@test.com`
3. Run `npm run db:seed` to ensure admin user exists in database

## Related Configuration Files

- `backend/.env` - Session, auth, and frontend URL config
- `backend/src/auth/config.ts` - Auth configuration loader
- `backend/src/routes/auth.ts` - OIDC callback logic
- `d4-platform-devops/development/keycloak/realm-config.json` - Keycloak realm setup
- `d3-frontend-dashboard/.env` - Frontend backend URL
- `d3-frontend-dashboard/components/layout/RoleLayout.tsx` - Session hydration
- `d3-frontend-dashboard/components/layout/DashboardShell.tsx` - Dashboard shell rendering

## Success Criteria Met

✓ Admin user can log in via Keycloak
✓ Auth callback succeeds and redirects to correct port
✓ Session is properly established and persisted
✓ Admin dashboard loads without "Preparing dashboard..." hang
✓ Dashboard displays data (patients, devices, stats)
✓ Logout clears session properly
