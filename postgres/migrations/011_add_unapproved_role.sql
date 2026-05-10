-- ============================================================
-- Migration 011: Add 'unapproved' role to user_role enum
--
-- Adds support for users with unapproved role status
-- This allows Keycloak to send the unapproved role without errors
-- ============================================================

BEGIN;

-- Add unapproved to user_role enum type
ALTER TYPE user_role ADD VALUE 'unapproved' AFTER 'h_admin';

COMMIT;
