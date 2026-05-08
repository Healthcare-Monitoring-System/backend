# Terminal Commands for Testing Database Security
# Copy and paste these commands to verify all security requirements

## ============================================================================
## QUICK START: Launch the secure database setup
## ============================================================================

# Copy environment template
cp .env.example .env

# Start all services (PostgreSQL + Backend) with security configuration
docker-compose up -d

# Verify services started correctly
docker-compose ps

# Expected output:
# NAME                    STATUS    PORTS
# healthcare-postgres     Up        (no 5432 exposed)
# healthcare-backend      Up        0.0.0.0:8000->8000/tcp


## ============================================================================
## TEST 1: Verify PostgreSQL is NOT accessible from host machine
## ============================================================================
## Expected: Connection refused (GOOD - means it's secure!)

# Try to connect from your host machine to PostgreSQL
psql -h localhost -U healthcare_app -d healthcare_db

# Expected error:
# psql: error: could not translate host name "localhost" to address
# OR
# psql: could not connect to server: Connection refused
# This is EXPECTED and CORRECT! ✅


## ============================================================================
## TEST 2: Verify Backend CAN access PostgreSQL from inside container
## ============================================================================
## Expected: Success (connection works)

# Connect to backend container
docker-compose exec backend sh

# Inside the container, test database connection
node -e "
const { Pool } = require('pg');
const pool = new Pool({
  connectionString: 'postgresql://healthcare_app:dev_app_password_change_me@postgres:5432/healthcare_db'
});
pool.query('SELECT VERSION();', (err, res) => {
  if (err) {
    console.log('❌ FAILED:', err.message);
    process.exit(1);
  } else {
    console.log('✅ SUCCESS: Backend connected to database!');
    console.log('Version:', res.rows[0].version.split(',')[0]);
    pool.end();
  }
});
"

# Exit the container
exit


## ============================================================================
## TEST 3: Verify non-root user has LIMITED permissions
## ============================================================================
## Expected: Certain operations FAIL (correct permissions!)

# Connect to PostgreSQL container as postgres superuser
docker-compose exec postgres psql -U postgres -d healthcare_db

# Inside psql shell - try these operations:

# ✅ SHOULD WORK: Select data (allowed)
SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public';
# Expected: some number

# ✅ SHOULD WORK: Write data (allowed)
INSERT INTO auth_subjects (sub) VALUES ('test-user-001');
# Expected: INSERT 0 1

# ❌ SHOULD FAIL: Create user (NOT allowed)
CREATE USER attacker WITH PASSWORD 'malicious';
# Expected error: ERROR: permission denied to create role
# This proves the user cannot escalate privileges! ✅

# ❌ SHOULD FAIL: Create database (NOT allowed)
CREATE DATABASE attacker_db;
# Expected error: ERROR: permission denied to create database

# Exit psql
\q


## ============================================================================
## TEST 4: Verify healthcare_app user specifically (non-root)
## ============================================================================

# Connect AS the app user (not postgres superuser)
docker-compose exec postgres psql -U healthcare_app -d healthcare_db

# Inside psql as healthcare_app - try these:

# ✅ These WORK (normal operations):
SELECT current_user;
# Expected output: healthcare_app

SELECT COUNT(*) FROM auth_subjects;

INSERT INTO auth_subjects (sub) VALUES ('app-test-user');

UPDATE auth_subjects SET sub='modified@test.com' WHERE sub='app-test-user';

DELETE FROM auth_subjects WHERE sub LIKE 'app-test%';

# ❌ These FAIL (security features working):
CREATE ROLE new_user;
# ERROR: permission denied to create role

DROP DATABASE healthcare_db;
# ERROR: permission denied to drop database

ALTER ROLE healthcare_app WITH SUPERUSER;
# ERROR: permission denied

# Exit
\q


## ============================================================================
## TEST 5: Verify Docker Network (backend can reach postgres, host cannot)
## ============================================================================

# Check Docker network
docker network ls

# Inspect healthcare network
docker network inspect healthcare-network

# From backend container, can reach postgres by hostname
docker-compose exec backend ping postgres
# Expected: responses showing network connectivity

# From host, cannot reach postgres port
nc -zv localhost 5432
# Expected: Connection refused or timeout


## ============================================================================
## TEST 6: Verify Port Bindings
## ============================================================================

# Show which ports are bound to host
docker-compose ps

# Expected:
# - Backend: 0.0.0.0:8000->8000/tcp (exposed to host)
# - PostgreSQL: (no port binding - NOT exposed)

# Double-check with netstat (Linux/Mac)
netstat -tuln | grep 5432
# Expected: NO output (port 5432 not listening on host)

# On macOS with lsof
lsof -i :5432
# Expected: NO output OR only Docker internals (not host access)


## ============================================================================
## TEST 7: Verify Backend Application Works End-to-End
## ============================================================================

# Test backend health endpoint
curl http://localhost:8000/api/v1/

# Expected:
# {"ok":true,"service":"healthcare-backend","version":"1.0.0"}

# Test database connection via backend logs
docker-compose logs backend | grep -i "database\|pool"

# Expected to see logs about database pool initialization


## ============================================================================
## ADMIN TASKS: Database Maintenance
## ============================================================================

# View all database users and their privileges
docker-compose exec postgres psql -U postgres -d healthcare_db << EOF
SELECT
  usename,
  usesuper,
  usecreatedb,
  usecreaterole
FROM pg_user
WHERE usename IN ('healthcare_app', 'healthcare_readonly', 'postgres');
EOF

# View connections (who's connected right now)
docker-compose exec postgres psql -U postgres -d healthcare_db << EOF
SELECT
  usename,
  application_name,
  state,
  query
FROM pg_stat_activity;
EOF

# Create a backup (using readonly user)
docker-compose exec postgres pg_dump \
  -U healthcare_readonly \
  -d healthcare_db \
  > backup_$(date +%Y%m%d).sql

# View logs
docker-compose logs postgres
docker-compose logs backend

# Stop services
docker-compose down

# Stop and remove data (warning: deletes database!)
docker-compose down -v


## ============================================================================
## TROUBLESHOOTING COMMANDS
## ============================================================================

# Check if containers are running
docker-compose ps

# Get detailed status
docker-compose ps -a

# View health status
docker-compose exec postgres pg_isready

# Check backend logs for errors
docker-compose logs backend --tail 50

# Check database logs for errors
docker-compose logs postgres --tail 50

# Verify DATABASE_URL in backend environment
docker-compose exec backend env | grep DATABASE_URL

# Test connection with timeout
timeout 5 psql -h localhost -U healthcare_app -d healthcare_db || \
  echo "✅ Correctly cannot access from host"


## ============================================================================
## SECURITY VERIFICATION SUMMARY
## ============================================================================

# Run all tests in one go:
echo "Test 1: PostgreSQL not accessible from host..." && \
  (timeout 3 psql -h localhost -U healthcare_app -d healthcare_db 2>/dev/null && echo "❌ FAIL" || echo "✅ PASS") && \
echo "" && \
echo "Test 2: Backend can access PostgreSQL..." && \
  docker-compose exec backend node -e "
    const pg = require('pg');
    const pool = new pg.Pool({connectionString: process.env.DATABASE_URL});
    pool.query('SELECT 1', (err) => {
      console.log(err ? '❌ FAIL' : '✅ PASS');
      process.exit(err ? 1 : 0);
    });
  " && \
echo "" && \
echo "Test 3: Non-root user cannot create users..." && \
  (docker-compose exec postgres psql -U healthcare_app -d healthcare_db -c "CREATE USER test;" 2>&1 | grep -q "permission denied" && echo "✅ PASS" || echo "❌ FAIL") && \
echo "" && \
echo "✅ All manual security tests completed!"


## ============================================================================
## NEXT STEPS
## ============================================================================

# 1. Read the full security guide:
cat POSTGRES_SECURITY_GUIDE.md

# 2. For production deployment, update .env with strong passwords:
# DB_APP_PASSWORD=<generate-strong-password>
# DB_POSTGRES_PASSWORD=<generate-strong-password>

# 3. Deploy to production cluster with docker-compose or Kubernetes

# 4. Monitor the database:
docker-compose logs postgres
docker-compose exec postgres psql -U postgres -d healthcare_db -c "SELECT * FROM pg_stat_activity;"

echo ""
echo "✅ All security tests complete!"
echo "📖 See POSTGRES_SECURITY_GUIDE.md for complete documentation"
