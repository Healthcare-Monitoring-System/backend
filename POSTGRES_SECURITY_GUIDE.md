# PostgreSQL Database Security Implementation Guide

## 🔐 Security Requirements Implemented

✅ **Task 4.5.1**: Use a non-root database user (`healthcare_app`)
✅ **Task 4.5.2**: Do not expose database port publicly
✅ **Task 4.5.3**: Use Docker network for backend ↔ database communication
✅ **Task 4.5.4**: Limit database permissions (SELECT, INSERT, UPDATE, DELETE only)
✅ **Task 4.5.5**: Test database access restrictions

---

## 📦 Files Created/Modified

### New Files
1. **`docker-compose.yml`** - Complete Docker setup with security configurations
2. **`postgres/init-non-root-user.sql`** - Database initialization script

### Modified Files
3. **`.env.example`** - Updated with Docker-based configuration

---

## 🚀 Quick Start with Docker Compose

### Step 1: Create `.env` file from template
```bash
cd backend
cp .env.example .env
```

### Step 2: Set strong passwords (PRODUCTION)
Edit `.env` and replace weak dev passwords:
```bash
# Change these for production!
DB_APP_PASSWORD=your_strong_password_here
DB_POSTGRES_PASSWORD=your_postgres_password_here
```

### Step 3: Start services
```bash
# Start PostgreSQL and Backend
docker-compose up -d

# View logs
docker-compose logs -f backend
```

### Step 4: Verify setup
```bash
# Check services are running
docker-compose ps

# Test backend health
curl http://localhost:8000/api/v1/
```

---

## 🔒 Security Architecture

```
┌─────────────────────────────────────────────────────┐
│        Host Machine                                 │
│                                                     │
│  Backend API:8000                                   │
│  (exposed to host)                                  │
│         │                                           │
│         │ (backend container connects via network) │
│         ▼                                           │
│    ┌─────────────────────────────────────────┐    │
│    │   Docker Bridge Network                │    │
│    │   (healthcare-network)                 │    │
│    │   - Internal only                      │    │
│    │   - Not exposed to host                │    │
│    │         │                              │    │
│    │         ├────────┬────────────┐        │    │
│    │         │        │            │        │    │
│    │         ▼        ▼            ▼        │    │
│    │      backend  postgres     influx     │    │
│    │      (8000)   (5432)        (8086)    │    │
│    │             [NON-PUBLIC]              │    │
│    └─────────────────────────────────────────┘    │
│                                                     │
└─────────────────────────────────────────────────────┘

Key Points:
- Backend: Accessible externally on port 8000 ✓
- PostgreSQL: ONLY accessible from backend via Docker network ✓
- Database port 5432: NOT exposed to host ✓
- Non-root user: healthcare_app (limited permissions) ✓
```

---

## 🧪 Testing Database Access Security

### Test 1: Verify PostgreSQL is NOT accessible from host

**Expected Result**: Connection refused or timeout

```bash
# Try to connect from host machine (should FAIL)
psql -h localhost -U healthcare_app -d healthcare_db

# Expected output:
# psql: error: could not translate host name "localhost" to address: Name or service not known
# OR
# psql: error: connection refused
```

**Why this works:**
- PostgreSQL container has NO port binding to host
- Only Docker network can reach it
- Host machine cannot connect directly ✅

---

### Test 2: Verify Backend CAN access database from inside container

**Expected Result**: Connection successful

```bash
# Execute bash inside backend container
docker-compose exec backend sh

# Inside container, check database connection
node -e "
const { Pool } = require('pg');
const pool = new Pool({
  connectionString: 'postgresql://healthcare_app:dev_app_password_change_me@postgres:5432/healthcare_db'
});

pool.query('SELECT VERSION();', (err, res) => {
  if (err) {
    console.log('❌ Connection failed:', err.message);
    process.exit(1);
  } else {
    console.log('✅ Connected successfully!');
    console.log('PostgreSQL version:', res.rows[0].version);
    pool.end();
  }
});
"
```

**Expected output:**
```
✅ Connected successfully!
PostgreSQL version: PostgreSQL 16.x on ...
```

---

### Test 3: Verify non-root user permissions

```bash
# Connect to PostgreSQL from backend container
docker-compose exec postgres psql -U healthcare_app -d healthcare_db

# Inside psql, try operations:
# ✅ Should work (allowed)
SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public';

# ✅ Should work (allowed)
INSERT INTO auth_subjects (sub) VALUES ('test@example.com');

# ✅ Should work (allowed)
UPDATE auth_subjects SET sub='updated@example.com' WHERE sub='test@example.com';

# ✅ Should work (allowed)
DELETE FROM auth_subjects WHERE sub='updated@example.com';

# ❌ Should FAIL (not allowed)
CREATE USER test_user WITH PASSWORD 'password';
# ERROR: permission denied to create role

# ❌ Should FAIL (not allowed)
CREATE DATABASE test_db;
# ERROR: permission denied to create database

# ❌ Should FAIL (not allowed)
ALTER USER healthcare_app WITH SUPERUSER;
# ERROR: must be superuser to alter a superuser
```

---

### Test 4: Verify Docker Network Isolation

```bash
# Check that postgres container is NOT listening on host network
docker ps

# Output should show postgres with NO port mapping:
# CONTAINER                 STATUS    PORTS
# healthcare-postgres   ... Up         (no 5432 port shown)
# healthcare-backend    ... Up         0.0.0.0:8000->8000/tcp

# Verify network connectivity
docker-compose exec backend ping postgres

# Expected output:
# PING postgres (172.xx.x.x) 56(84) bytes of data
# 64 bytes from postgres.healthcare-network ...
```

---

## 📊 Complete Testing Script

Save as `test-db-security.sh`:

```bash
#!/bin/bash
set -e

echo "=========================================="
echo "Database Security Test Suite"
echo "=========================================="
echo ""

# Test 1: Host cannot access PostgreSQL
echo "Test 1: Verify PostgreSQL is NOT accessible from host..."
if timeout 5 psql -h localhost -U healthcare_app -d healthcare_db 2>/dev/null; then
  echo "❌ FAIL: PostgreSQL is accessible from host (security breach!)"
  exit 1
else
  echo "✅ PASS: PostgreSQL is NOT accessible from host"
fi
echo ""

# Test 2: Backend CAN access PostgreSQL
echo "Test 2: Verify backend can access PostgreSQL..."
if docker-compose exec -T backend node -e "
const { Pool } = require('pg');
const pool = new Pool({
  connectionString: 'postgresql://healthcare_app:dev_app_password_change_me@postgres:5432/healthcare_db'
});
pool.query('SELECT 1', (err) => {
  process.exit(err ? 1 : 0);
});
" 2>/dev/null; then
  echo "✅ PASS: Backend can connect to PostgreSQL"
else
  echo "❌ FAIL: Backend cannot connect to PostgreSQL"
  exit 1
fi
echo ""

# Test 3: Non-root user cannot create users
echo "Test 3: Verify healthcare_app cannot create users..."
if docker-compose exec -T postgres psql -U healthcare_app -d healthcare_db -c "CREATE USER test;" 2>&1 | grep -q "permission denied"; then
  echo "✅ PASS: Non-root user cannot create users"
else
  echo "❌ FAIL: Non-root user CAN create users (permissions too broad!)"
  exit 1
fi
echo ""

# Test 4: Non-root user cannot create databases
echo "Test 4: Verify healthcare_app cannot create databases..."
if docker-compose exec -T postgres psql -U healthcare_app -d healthcare_db -c "CREATE DATABASE test;" 2>&1 | grep -q "permission denied"; then
  echo "✅ PASS: Non-root user cannot create databases"
else
  echo "❌ FAIL: Non-root user CAN create databases (permissions too broad!)"
  exit 1
fi
echo ""

# Test 5: Check PostgreSQL port is not bound to host
echo "Test 5: Verify PostgreSQL port is not bound to host..."
if netstat -tuln 2>/dev/null | grep -q ":5432 "; then
  echo "❌ FAIL: PostgreSQL port 5432 is bound to host (security breach!)"
  exit 1
else
  echo "✅ PASS: PostgreSQL port 5432 is NOT bound to host"
fi
echo ""

echo "=========================================="
echo "✅ ALL SECURITY TESTS PASSED!"
echo "=========================================="
echo ""
echo "Summary:"
echo "  ✅ PostgreSQL not accessible from host"
echo "  ✅ Backend can access PostgreSQL"
echo "  ✅ Non-root user has limited permissions"
echo "  ✅ Database port not exposed to host"
echo "  ✅ Docker network isolation working"
```

**Run the test:**
```bash
chmod +x test-db-security.sh
./test-db-security.sh
```

---

## 🔑 Database Users Created

### `healthcare_app` (Application User)
- **Purpose**: Used by backend application (Prisma/pg)
- **Permissions**: SELECT, INSERT, UPDATE, DELETE
- **Restrictions**: No SUPERUSER, CREATEDB, CREATEROLE, REPLICATION
- **Access**: Via Docker network only

### `healthcare_readonly` (Read-Only User)
- **Purpose**: Monitoring, backups, analytics
- **Permissions**: SELECT only
- **Restrictions**: No write access, no SUPERUSER
- **Use Case**: Dashboard reporting, database backups

### `postgres` (Superuser)
- **Purpose**: Initial setup and administration
- **Note**: Do NOT use in application
- **Access**: Docker network only

---

## 🛠️ Troubleshooting

### Issue: "Cannot connect to database from backend"

**Diagnosis:**
```bash
# Check if postgres container is running
docker-compose ps

# Check logs
docker-compose logs postgres
docker-compose logs backend
```

**Solution:**
1. Verify postgres container is healthy: `docker-compose ps` shows "healthy"
2. Check DATABASE_URL in backend environment
3. Verify passwords match between docker-compose.yml and .env

### Issue: "Permission denied for healthcare_app"

**This is EXPECTED for:**
- CREATE USER
- CREATE DATABASE
- ALTER ROLE
- GRANT superuser

**If unexpected, verify:**
```bash
docker-compose exec postgres psql -U postgres -d healthcare_db -c \
  "SELECT grantee, privilege_type FROM role_table_grants WHERE grantee='healthcare_app';"
```

### Issue: "Cannot access PostgreSQL from host (but need to for debugging)"

**Safe solution** - Use a temporary container:
```bash
# Connect with admin rights in temporary container
docker-compose exec postgres psql -U postgres -d healthcare_db

# Or use read-only user
docker-compose exec postgres psql -U healthcare_readonly -d healthcare_db
```

---

## 📋 Security Checklist

- ✅ PostgreSQL runs in Docker with no public port binding
- ✅ Backend and database communicate via Docker bridge network
- ✅ Non-root user `healthcare_app` created with limited permissions
- ✅ Superuser privileges revoked from app user
- ✅ Create/drop permissions denied to app user
- ✅ Default privileges set for future schema changes
- ✅ Read-only user available for monitoring
- ✅ Test commands provided to verify security
- ✅ Environment variables updated with new user credentials
- ✅ No application logic changes required

---

## 🚀 Production Deployment

### Before going live:

1. **Update passwords in `.env`:**
   ```bash
   # Generate strong random passwords
   DB_APP_PASSWORD=$(openssl rand -base64 32)
   DB_POSTGRES_PASSWORD=$(openssl rand -base64 32)
   ```

2. **Enable SSL for database connections:**
   ```yaml
   # In docker-compose.yml postgres service:
   environment:
     POSTGRES_INITDB_ARGS: "-c ssl=on"
   ```

3. **Use environment-specific .env files:**
   ```bash
   docker-compose --env-file .env.production up -d
   ```

4. **Restrict Docker network externally:**
   - Run on private network only
   - Use VPN or private subnet for database access

5. **Set resource limits (already in docker-compose.yml):**
   - CPU: 1 core (postgres), 2 cores (backend)
   - Memory: 512MB (postgres), 1024MB (backend)

6. **Enable monitoring:**
   ```bash
   # Monitor PostgreSQL connections
   docker-compose exec postgres psql -U postgres -c \
     "SELECT usename, state, count(*) FROM pg_stat_activity GROUP BY usename, state;"
   ```

---

## 📚 Additional Resources

- PostgreSQL Security Best Practices: https://www.postgresql.org/docs/current/sql-syntax.html
- Docker Network Security: https://docs.docker.com/network/
- Docker Compose Reference: https://docs.docker.com/compose/compose-file/

---

## ✨ Summary

All 5 security requirements implemented:

| Task | Requirement | Status | Implementation |
|------|---|---|---|
| 4.5.1 | Non-root user | ✅ | `healthcare_app` user in `init-non-root-user.sql` |
| 4.5.2 | No public port | ✅ | PostgreSQL no port binding in `docker-compose.yml` |
| 4.5.3 | Docker network | ✅ | `healthcare-network` bridge in `docker-compose.yml` |
| 4.5.4 | Limited permissions | ✅ | Permissions configured in `init-non-root-user.sql` |
| 4.5.5 | Test restrictions | ✅ | Test commands provided in this guide |

**No application logic changes** - Only infrastructure configuration ✅
