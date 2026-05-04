# OIDC Authentication Implementation Guide

## Overview

This document provides a complete guide to the OIDC/Keycloak authentication system implemented in this backend, including architecture, data flow, security considerations, and integration patterns.

## Architecture

### High-Level Component Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                         Frontend (Browser)                       │
│  - Login button → GET /api/auth/login                           │
│  - Redirect to Keycloak authorization URL                        │
│  - User authenticates at Keycloak                               │
│  - Keycloak redirects to POST /api/auth/callback                │
│  - Frontend receives user session info (not tokens!)            │
│  - User stored in React state (not localStorage)                │
│  - All subsequent requests include session_id cookie            │
└─────────────────────────────────────────────────────────────────┘
                              ↕
┌─────────────────────────────────────────────────────────────────┐
│                    Express Backend (Node.js)                     │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ Auth Routes (/api/auth)                                  │  │
│  │  ├─ GET  /login      → Generate PKCE, return auth URL    │  │
│  │  ├─ POST /callback   → Exchange code, verify JWT        │  │
│  │  ├─ POST /logout     → Clear session                    │  │
│  │  └─ GET  /me         → Return current user info         │  │
│  └──────────────────────────────────────────────────────────┘  │
│           ↓                                      ↑               │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ Auth Middleware                                          │  │
│  │  ├─ requireAuth        → Check session, attach req.user │  │
│  │  └─ requireRole([r])   → Check role, ensure permission │  │
│  └──────────────────────────────────────────────────────────┘  │
│           ↓                                                     │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ Application Routes (/api/doctors, /api/patients, etc)   │  │
│  │  - All protected with requireAuth or requireRole         │  │
│  │  - Use req.user for current user context                │  │
│  └──────────────────────────────────────────────────────────┘  │
│           ↓                                                     │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ Core Auth Modules                                        │  │
│  │  ├─ sessionStore.ts    → Server-side session storage    │  │
│  │  ├─ jwt.ts            → JWT verification & claims       │  │
│  │  ├─ pkce.ts           → PKCE utilities                  │  │
│  │  └─ config.ts         → Configuration management        │  │
│  └──────────────────────────────────────────────────────────┘  │
│           ↓                                                     │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ Database Layer (authService.ts)                          │  │
│  │  ├─ upsertAuthSubject()       → Create/update identity  │  │
│  │  ├─ linkAuthSubjectToDoctor() → Link to doctor record   │  │
│  │  └─ linkAuthSubjectToPatient()→ Link to patient record  │  │
│  └──────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
                              ↕
         ┌────────────────────────────────────────┐
         │    Keycloak (OIDC Provider)            │
         │  - Authenticate users                  │
         │  - Issue ID/access tokens              │
         │  - Provide JWKS for verification       │
         └────────────────────────────────────────┘
                              ↕
         ┌────────────────────────────────────────┐
         │  PostgreSQL (Supabase)                 │
         │  Tables:                               │
         │   • auth_subjects                      │
         │   • doctors (with auth_subject_id)    │
         │   • patients (with auth_subject_id)   │
         │   • other domain tables                │
         └────────────────────────────────────────┘
```

## Data Flow

### 1. Login Initiation

```
User clicks "Login" in Frontend
         ↓
Frontend calls GET /api/auth/login
         ↓
Backend generates:
  - state (CSRF protection)
  - code_verifier (PKCE - stored server-side)
  - code_challenge (SHA256(code_verifier))
         ↓
Backend stores {state, code_verifier} in InMemorySessionStore
         ↓
Backend constructs Keycloak auth URL with:
  - client_id
  - redirect_uri
  - response_type=code
  - scope=openid profile email
  - state
  - code_challenge
  - code_challenge_method=S256
         ↓
Backend returns {success, authUrl} to frontend
         ↓
Frontend redirects user to authUrl
```

### 2. User Authentication (at Keycloak)

```
User authenticates with Keycloak (username + password, MFA, etc.)
         ↓
Keycloak validates credentials (implementation detail)
         ↓
Keycloak generates authorization code
         ↓
Keycloak redirects browser to:
  http://localhost:3000/api/auth/callback?code=authorization-code&state=state
```

### 3. Token Exchange (Callback)

```
Browser receives redirect from Keycloak
         ↓
Frontend extracts code and state from URL
         ↓
Frontend calls POST /api/auth/callback with {code, state}
         ↓
Backend validates state against stored PKCE data
  (If invalid → return 400 "Invalid or expired state")
         ↓
Backend retrieves stored code_verifier for this state
         ↓
Backend exchanges code for tokens:
  POST to Keycloak token endpoint with:
  - grant_type=authorization_code
  - code
  - client_id
  - client_secret
  - redirect_uri
  - code_verifier
         ↓
Keycloak validates code_challenge against code_verifier
  (PKCE signature check - prevents code interception)
         ↓
Keycloak returns tokens to backend:
  {
    access_token: "...",
    refresh_token: "...",
    id_token: "...",
    expires_in: 3600,
    token_type: "Bearer"
  }
         ↓
Backend stores tokens server-side (NOT sent to browser!)
```

### 4. JWT Verification & Claim Extraction

```
Backend receives id_token from Keycloak
         ↓
Backend fetches Keycloak's JWKS (public keys)
  (cached in memory - set up once at startup)
         ↓
Backend uses JWKS to verify id_token signature
  (Ensures token is authentic and not tampered)
         ↓
Backend decodes verified JWT:
  {
    "sub": "user-id-uuid",
    "realm_access": {
      "roles": ["patient", "offline_access"]
    },
    "preferred_username": "john_doe",
    "name": "John Doe",
    "email": "john@example.com",
    ...
  }
         ↓
Backend extracts claims:
  sub: "user-id-uuid"
  roles: ["patient"]  (filtered to remove offine_access, uma_authorization)
  role (primary): "patient"  (from priority: admin > doctor > medical > patient)
  preferred_username: "john_doe"
  name: "John Doe"
  email: "john@example.com"
         ↓
Verified claims are now safe to use
```

### 5. Database Operations

```
Backend has verified claims, now persists identity
         ↓
Backend calls authService.upsertAuthSubject(sub)
         ↓
AuthService queries auth_subjects table for existing record:
  SELECT * FROM auth_subjects WHERE sub = ?
         ↓
If found:
  UPDATE auth_subjects SET last_seen_at = NOW() WHERE sub = ?
  (Record that this identity was just seen)
         ↓
If not found:
  INSERT INTO auth_subjects (sub, first_seen_at, last_seen_at)
  VALUES (?, NOW(), NOW())
  (Create new identity record)
         ↓
Backend gets auth_subject_id from database
         ↓
Backend attempts role-based linking:
  If role in ["doctor", "medical", "admin"]:
    authService.linkAuthSubjectToDoctor(auth_subject_id, email)
      ↓
      SELECT id FROM doctors WHERE email = ?
      If found:
        UPDATE doctors SET auth_subject_id = ? WHERE id = ?
      (Link doctor to OIDC identity)
         ↓
  Else if role == "patient":
    authService.linkAuthSubjectToPatient(auth_subject_id, email)
      ↓
      SELECT id FROM patients WHERE email = ?
      If found:
        UPDATE patients SET auth_subject_id = ? WHERE id = ?
      (Link patient to OIDC identity)
         ↓
Note: Linking failures don't fail the overall authentication
      (User can log in even if not yet linked to doctor/patient)
```

### 6. Session Creation & Cookie

```
Backend now creates server-side session
         ↓
Backend generates opaque session_id (32 random bytes hex-encoded)
         ↓
Backend creates SessionData object:
  {
    sub: verified-sub,
    role: primary-role,
    preferred_username: "...",
    name: "...",
    email: "...",
    access_token: (stored server-side),
    refresh_token: (stored server-side),
    id_token: (stored server-side),
    auth_subject_id: database-id,
    expires_at: now + expires_in * 1000
  }
         ↓
Backend stores SessionData in InMemorySessionStore:
  sessionStore.setSession(session_id, session_data)
         ↓
Backend sets HTTP cookie:
  Set-Cookie: session_id=<opaque-id>;
              HttpOnly;           (JS cannot access)
              Secure;             (HTTPS only in production)
              SameSite=Strict;    (CSRF protection)
              Path=/;
              Max-Age=86400       (configurable)
         ↓
Backend returns JSON response to frontend:
  {
    success: true,
    sessionId: "...",  (for frontend awareness, not required)
    user: {
      sub: "...",
      role: "...",
      preferred_username: "...",
      name: "...",
      email: "..."
    }
  }
```

### 7. Subsequent Protected Requests

```
Frontend stores user info in React state (never in localStorage!)
         ↓
Frontend makes authenticated request to protected route:
  GET /api/doctors/profile
  (Browser automatically includes session_id cookie)
         ↓
Backend receives request with cookie:
  Cookie: session_id=<opaque-id>
         ↓
requireAuth middleware runs:
  ├─ Read session_id from req.cookies.session_id
  ├─ Load session_data = sessionStore.getSession(session_id)
  ├─ Check if session expired (session_data.expires_at > now)
  ├─ If valid: attach req.user = session_data, call next()
  └─ If invalid: return 401 Unauthorized
         ↓
If route requires specific role, requireRole middleware runs:
  ├─ Check if req.user.role in allowed_roles
  ├─ If match: call next()
  └─ If no match: return 403 Forbidden
         ↓
Route handler executes with req.user available:
  const doctorId = req.user.auth_subject_id;
  const emailAddress = req.user.email;
  ... perform business logic ...
         ↓
Response sent to frontend
```

### 8. Logout

```
Frontend calls POST /api/auth/logout
         ↓
Backend extracts session_id from cookie
         ↓
Backend deletes session from sessionStore:
  sessionStore.deleteSession(session_id)
         ↓
Backend clears session_id cookie:
  Set-Cookie: session_id=;
              HttpOnly;
              Secure;
              SameSite=Strict;
              Max-Age=0;    (expired immediately)
         ↓
Backend returns {success: true}
         ↓
Frontend clears user state
         ↓
Frontend redirects to login page
```

## Database Schema

### auth_subjects Table

```sql
CREATE TABLE auth_subjects (
  id BIGSERIAL PRIMARY KEY,
  sub TEXT NOT NULL UNIQUE,
  first_seen_at TIMESTAMP NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
```

- `id`: Internal database identifier
- `sub`: OIDC subject claim from Keycloak (unique identifier for user)
- `first_seen_at`: When this identity first authenticated
- `last_seen_at`: When this identity last authenticated
- `created_at` / `updated_at`: Audit timestamps

### doctors Table (Modified)

```sql
ALTER TABLE doctors ADD COLUMN auth_subject_id BIGINT UNIQUE
  REFERENCES auth_subjects(id) ON DELETE SET NULL;
```

- Links a doctor record to their OIDC identity
- UNIQUE means one doctor per auth subject
- ON DELETE SET NULL means if auth_subject is deleted, doctor row is preserved

### patients Table (Modified)

```sql
ALTER TABLE patients ADD COLUMN auth_subject_id BIGINT UNIQUE
  REFERENCES auth_subjects(id) ON DELETE SET NULL;
```

- Links a patient record to their OIDC identity
- UNIQUE means one patient per auth subject
- ON DELETE SET NULL means if auth_subject is deleted, patient row is preserved

## Security Analysis

### 1. Authorization Code Flow (vs Implicit Flow)

**Why not Implicit?**
- Implicit flow passes tokens in URL fragment (#)
- URL fragments are visible in browser history
- Tokens can be intercepted by malicious JavaScript

**Why Authorization Code?**
- Only authorization code passed in URL (not a token)
- Authorization code is single-use and expires quickly
- Code is exchanged server-to-server with client secret
- Tokens never exposed to browser

### 2. PKCE (Proof Key for Public Clients)

**Threat:**
```
Attacker intercepts authorization code
code = "ABC123"
Attacker redirects to attacker.com/callback?code=ABC123
Attacker's app exchanges code for access token
Attacker gets user's access token
```

**PKCE Protection:**
```
1. During login, generate:
   code_verifier = "random-128-chars"
   code_challenge = SHA256(code_verifier)

2. Pass code_challenge to Keycloak

3. During callback, pass code_verifier to Keycloak token endpoint

4. Keycloak verifies: SHA256(code_verifier) == code_challenge

5. Even if attacker intercepts code, they can't get tokens
   (because they don't have the code_verifier)
```

### 3. Session Security

**What we store server-side:**
```
Session {
  access_token,      // Sensitive! Never in browser!
  refresh_token,     // Sensitive! Never in browser!
  id_token,          // Sensitive! Never in browser!
  user_info,         // Safe to send to browser
}
```

**What we store in cookie:**
```
Cookie: session_id=<opaque-random-32-bytes>  ← Not a token!
```

**Why this is secure:**
- JavaScript cannot read httpOnly cookie (XSS safe)
- Browser HTTPS transmission only (MITM safe)
- SameSite=Strict prevents CSRF attacks
- Opaque session_id has no value if compromised (lookup required)
- Server immediately detects and rejects expired/compromised sessions

### 4. JWT Verification

**Threat:**
```
Attacker creates fake JWT claiming to be admin
Attacker sends JWT in Authorization header
Backend should reject fake JWT
```

**Protection:**
```
1. Keycloak signs JWT with private key

2. Backend fetches Keycloak's public key (JWKS endpoint)

3. Backend verifies JWT signature:
   - Decode JWT payload
   - Use Keycloak public key to verify signature
   - Only accept if signature is valid

4. If attacker creates fake JWT with wrong private key:
   - Signature verification fails
   - JWT is rejected immediately
```

### 5. Cross-Site Request Forgery (CSRF)

**Threat:**
```
User visits attacker.com
attacker.com has: <img src="http://our-app.com/api/auth/logout">
our-app browser automatically sends session_id cookie
Logout happens without user knowing
```

**Protections:**
```
1. SameSite=Strict on session_id cookie:
   - Cookie not sent on cross-site requests
   - attacker.com cannot trigger requests with our cookie

2. State parameter in OIDC flow:
   - Generates random state before redirecting to Keycloak
   - Verifies state matches on callback
   - Attacker cannot forge state value
```

### 6. Token Interception in Transit

**Threat:**
```
Frontend stores access_token in localStorage
JavaScript malware reads localStorage
Malware sends access_token to attacker
```

**Protection:**
```
Tokens are never sent to frontend at all!
- Access token stored only on backend (memory + session)
- Refresh token stored only on backend
- ID token stored only on backend
- Backend uses tokens to talk to Keycloak
- Frontend only gets user info (non-sensitive)
```

### 7. Token Expiration & Refresh

**Current implementation:**
- All sessions expire after SESSION_MAX_AGE (default 24 hours)
- Expired sessions are automatically cleaned up

**Future enhancement:**
```typescript
// Check if token expiring soon
if (session.expires_at - Date.now() < 5 * 60 * 1000) {
  // Less than 5 minutes remaining
  // Silently refresh using refresh_token
  const newTokens = await keycloak.refreshToken(session.refresh_token);
  session.access_token = newTokens.access_token;
  session.expires_at = Date.now() + newTokens.expires_in * 1000;
  await sessionStore.setSession(sessionId, session);
}
```

## Integration Guide

### Using req.user in Route Handlers

```typescript
// All authenticated properties available
app.get('/api/my-data', requireAuth, (req, res) => {
  console.log(req.user.sub);                // User's OIDC subject ID
  console.log(req.user.email);              // User's email
  console.log(req.user.role);               // "doctor", "patient", "admin", etc.
  console.log(req.user.name);               // Full name from Keycloak
  console.log(req.user.preferred_username); // Username from Keycloak
  console.log(req.user.auth_subject_id);    // Database ID in auth_subjects
});
```

### Linking to Domain Records

```typescript
// After authentication, users can be linked to doctor/patient records
// Linking happens automatically if email matches:
//   - Doctor with matching email → auto-linked to doctor record
//   - Patient with matching email → auto-linked to patient record

// Link can be used to fetch related records:
app.get('/api/doctors/patients', requireRole(['doctor']), async (req, res) => {
  const doctorRecord = await authService.getDoctorByAuthSubject(
    req.user.auth_subject_id
  );
  // doctorRecord.id can now be used to fetch this doctor's patients
});
```

### Creating New Domain Routes

```typescript
// 1. Create router factory
export function createPatientsRouter(
  sessionStore: SessionStore,
  authService: AuthService
): Router {
  const router = Router();
  const requireAuth = createAuthenticationMiddleware(sessionStore);
  const requirePatientRole = createRoleAuthorizationMiddleware(
    sessionStore,
    ['patient', 'admin']
  );

  // 2. Add routes with middleware
  router.get(
    '/profile',
    requirePatientRole,
    async (req, res) => {
      // req.user is guaranteed to exist and have patient role
      const patient = await authService.getPatientByAuthSubject(
        req.user.auth_subject_id
      );
      res.json({ patient });
    }
  );

  return router;
}

// 3. Wire into main app
app.use('/api/patients', createPatientsRouter(sessionStore, authService));
```

## Keycloak Configuration for This Implementation

### Creating OAuth Client in Keycloak

1. **Navigate to Clients**
   - Select your realm
   - Click "Clients"
   - Click "Create"

2. **Basic Settings**
   - Client ID: `healthcare-backend`
   - Client Protocol: `openid-connect`
   - Click "Save"

3. **Access Type**
   - Click "Settings" tab
   - Access Type: Select `confidential`
   - Click "Save"

4. **Redirect URIs**
   - Click "Settings" tab
   - Valid Redirect URIs:
     - `http://localhost:3000/api/auth/callback` (dev)
     - `https://prod.example.com/api/auth/callback` (production)
   - Valid Post Logout Redirect URIs:
     - `http://localhost:3000/login` (dev)
     - `https://prod.example.com/login` (production)
   - Click "Save"

5. **Get Credentials**
   - Click "Credentials" tab
   - Copy "Secret" value → `KEYCLOAK_CLIENT_SECRET`
   - Copy "Client ID" value → `KEYCLOAK_CLIENT_ID`

6. **Configure Roles**
   - Click "Roles" tab in realm
   - Create roles: `patient`, `doctor`, `admin`, `medical`
   - Click "Save" for each

7. **Assign Roles to Users**
   - Click "Users"
   - Select user
   - Click "Role Mappings" tab
   - Select role from "Available Roles"
   - Click "Add selected"

## Troubleshooting Guide

### Issue: "JWKS client not initialized"

**Cause:** JWKS initialization failed on server startup

**Solution:**
```bash
# Check environment variables
echo $KEYCLOAK_URL      # Should be http://localhost:8080
echo $KEYCLOAK_REALM    # Should be master or your realm name

# Check Keycloak is running
curl http://localhost:8080/auth/realms/master/protocol/openid-connect/certs

# Check server logs for detailed error
npm run dev   # Should show initialization progress
```

### Issue: "Token verification failed"

**Cause:** JWT signature doesn't match public key

**Solution:**
```bash
# Verify token is from correct Keycloak instance
# Check KEYCLOAK_URL and KEYCLOAK_REALM are correct
# Check token was recently issued (not old/expired)

# If recently changed OAuth client secret,
# get new tokens (old tokens won't verify)
```

### Issue: "Invalid or expired state"

**Cause:** User took too long to authenticate, state expired

**Solution:**
```bash
# State expires after 1 hour in-memory store
# User should complete login within reasonable time
# Can increase timeout if there's a legitimate use case:
# (Modify InMemorySessionStore cleanup interval)
```

### Issue: "No doctor found with email"

**Cause:** Email in Keycloak doesn't match email in doctors table

**Solution:**
```sql
-- Check what emails we have
SELECT email FROM doctors LIMIT 5;

-- Check what email is in Keycloak JWT
-- (Will be logged during callback - add logging if needed)

-- Make sure emails match exactly (case-sensitive)
-- Link manually if needed:
UPDATE doctors SET auth_subject_id = ? WHERE email = ?;
```

### Issue: Session keeps expiring

**Cause:** Session max age too short or server time out of sync

**Solution:**
```bash
# Check SESSION_MAX_AGE environment variable
echo $SESSION_MAX_AGE   # Default 86400 (24 hours)

# Check server time is correct
date

# If server time is off, sync with NTP
sudo ntpdate -s time.nist.gov

# If session legitimately needs to be longer,
# increase SESSION_MAX_AGE:
export SESSION_MAX_AGE=604800  # 7 days
```

## Performance Considerations

### Session Store

**Current:** In-memory storage
- Fast (O(1) lookups)
- Limited to single server instance
- Data lost on restart

**For Production:** Redis Session Store
- Fast (fast cache)
- Distributed across multiple servers
- Persistent (survives restarts)

### JWKS Caching

**Current:** jwks-rsa client caches keys in memory automatically
- First request: Fetch from Keycloak
- Subsequent: Use cached keys
- Automatic refresh when new keys appear

### Database Sessions

**Current:** Only created/updated on login/logout
- Minimal database load
- Tokens and user info stored in server memory

### Cleanup

**Current:** Expired sessions cleaned every 5 minutes
- Configurable interval
- Fine-grained control over memory usage

## Testing the Implementation

### Manual Testing

```bash
# 1. Start server
npm run dev

# 2. Test login endpoint
curl http://localhost:3000/api/auth/login

# Response:
# {
#   "success": true,
#   "authUrl": "http://localhost:8080/..."
# }

# 3. Visit authUrl in browser
# 4. Authenticate with Keycloak
# 5. You'll be redirected to /api/auth/callback?code=...&state=...
# 6. Frontend should receive user info
# 7. Try accessing protected route:

curl -H "Cookie: session_id=YOUR_SESSION_ID" \
  http://localhost:3000/api/protected/me

# Should return your user info
```

### Integration Testing

See test files for:
- Session creation/retrieval
- JWT verification
- Role-based access control
- Database linking
- Error cases

## Conclusion

This implementation provides a production-ready OIDC authentication system that is:

✅ **Secure** - PKCE, JWT verification, server-side sessions, CSRF protection
✅ **Scalable** - Session store abstraction, can swap implementations
✅ **Maintainable** - Clean middleware pattern, well-documented
✅ **User-friendly** - Automatic role-based access control, seamless login
✅ **Compliant** - Follows OAuth 2.0 and OIDC standards

Use this guide to extend, customize, and integrate with your application!
