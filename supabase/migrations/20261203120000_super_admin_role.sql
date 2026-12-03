-- ===========================================================================
-- LENZI — Phase 1: add the super_admin role label
-- ---------------------------------------------------------------------------
-- The existing database stores the privileged role as `platform_owner`.
-- This migration adds `super_admin` as an additional enum value so the
-- platform can use the requested role name without breaking existing rows,
-- functions or the audited bootstrap flow.
--
-- `platform_owner` remains valid and is treated as equivalent to `super_admin`.
--
-- Run this file before 20261203120100_platform_reconciliation.sql.
-- It is idempotent and contains no destructive operation.
-- ===========================================================================

alter type public.user_role add value if not exists 'super_admin';
