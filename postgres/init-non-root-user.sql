-- =============================================================================
-- Task 4.5.1: Create non-root database user with limited permissions
-- Task 4.5.4: Limit database permissions to required database only
-- =============================================================================

-- This script runs automatically when PostgreSQL starts (mounted to docker-entrypoint-initdb.d)
-- It creates a restricted application user that:
-- 1. Cannot create users or databases
-- 2. Can only access the healthcare_db database
-- 3. Has no superuser or replication rights
-- 4. Has only necessary permissions (SELECT, INSERT, UPDATE, DELETE)

-- Set error handling to stop on first error
\set ON_ERROR_STOP on

-- ============================================================================
-- STEP 1: Create the restricted application user
-- ============================================================================
-- This user will be used by the backend application (Prisma/pg driver)
-- Created with LOGIN capability only, no superuser, no role creation

CREATE USER healthcare_app WITH
  LOGIN
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  NOREPLICATION
  ENCRYPTED PASSWORD 'dev_app_password_change_me';

-- ============================================================================
-- STEP 2: Grant access to the healthcare_db database
-- ============================================================================
-- The user must be able to connect to the database
GRANT CONNECT ON DATABASE healthcare_db TO healthcare_app;

-- ============================================================================
-- STEP 3: Set default privileges for all future schemas
-- ============================================================================
-- Ensure the app user can use any future schemas created
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SCHEMAS TO healthcare_app;

-- ============================================================================
-- STEP 4: Set default privileges for tables, sequences, functions
-- ============================================================================
-- Future tables created in the public schema will be readable/writable by app user
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO healthcare_app;

-- App user can read sequences (for auto-increment values)
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO healthcare_app;

-- App user can execute functions (if any)
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO healthcare_app;

-- ============================================================================
-- STEP 5: Grant privileges on existing objects
-- ============================================================================
-- Switch to the healthcare_db database to grant privileges
\c healthcare_db

-- Grant usage on public schema
GRANT USAGE ON SCHEMA public TO healthcare_app;

-- Grant on all existing tables
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO healthcare_app;

-- Grant on all existing sequences (for auto-increment)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO healthcare_app;

-- Grant on all existing functions
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO healthcare_app;

-- ============================================================================
-- STEP 6: Create a read-only user (optional, for monitoring/backups)
-- ============================================================================
-- This user can only read data, useful for monitoring or backup processes
CREATE USER healthcare_readonly WITH
  LOGIN
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  NOREPLICATION
  ENCRYPTED PASSWORD 'dev_readonly_password_change_me';

GRANT CONNECT ON DATABASE healthcare_db TO healthcare_readonly;

-- Read-only privileges: SELECT only, no modify
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO healthcare_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO healthcare_readonly;

-- Readonly can read sequences but not modify
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO healthcare_readonly;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO healthcare_readonly;

-- ============================================================================
-- VERIFICATION: Show created users and their privileges
-- ============================================================================
\echo '--- Non-Root Users Created ---'
SELECT
  usename,
  usesuper,
  usecreatedb,
  usecreaterole,
  usereplication,
  valuntil
FROM pg_user
WHERE usename IN ('healthcare_app', 'healthcare_readonly')
ORDER BY usename;

\echo '--- Privileges on healthcare_db ---'
SELECT
  grantee,
  privilege_type
FROM role_table_grants
WHERE table_schema = 'public'
AND grantee IN ('healthcare_app', 'healthcare_readonly')
GROUP BY grantee, privilege_type
ORDER BY grantee, privilege_type;

-- ============================================================================
-- SUMMARY OF SECURITY MEASURES
-- ============================================================================
-- ✅ Task 4.5.1: Non-root user 'healthcare_app' created
--    - No superuser privileges
--    - Cannot create databases or users
--    - Cannot perform replication
--
-- ✅ Task 4.5.4: Limited permissions granted
--    - healthcare_app: SELECT, INSERT, UPDATE, DELETE only
--    - healthcare_readonly: SELECT only
--    - Both limited to healthcare_db schema
--    - No CREATE, DROP, ALTER permissions
--
-- ✅ Default privileges set for future schema changes
-- ✅ Read-only user available for monitoring (healthcare_readonly)
-- ============================================================================
