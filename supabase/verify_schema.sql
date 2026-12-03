-- ===========================================================================
-- LENZI — post-apply schema verification
-- ---------------------------------------------------------------------------
-- READ-ONLY. Every statement in this file is a SELECT. Nothing is created,
-- altered, deleted or executed against application tables.
--
-- Run this in the Supabase SQL Editor AFTER the nine migrations have been
-- applied, and BEFORE creating users, bootstrapping the owner, publishing
-- fares or deploying.
--
-- Expected values come from docs/SCHEMA_INVENTORY.md.
--
-- Result legend:
--   OK              actual equals expected
--   EXTRA (review)  more objects than expected; inspect before continuing
--   MISSING         fewer objects than expected; stop and investigate
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Object counts
-- ---------------------------------------------------------------------------
with checks as (
  select 'public tables' as item, 28 as expected,
         (select count(*) from pg_tables where schemaname = 'public') as actual

  union all
  select 'public tables with RLS enabled', 28,
         (select count(*) from pg_tables
           where schemaname = 'public' and rowsecurity)

  union all
  select 'public enums', 18,
         (select count(*) from pg_type t
            join pg_namespace n on n.oid = t.typnamespace
           where n.nspname = 'public' and t.typtype = 'e')

  union all
  select 'functions (public + private)', 47,
         (select count(*) from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private'))

  union all
  select 'policies (public)', 52,
         (select count(*) from pg_policies where schemaname = 'public')

  union all
  select 'policies (storage)', 13,
         (select count(*) from pg_policies where schemaname = 'storage')

  union all
  select 'compatibility views', 5,
         (select count(*) from pg_views
           where schemaname = 'public'
             and viewname in (
               'user_roles', 'driver_vehicles', 'vehicle_documents',
               'ride_status_history', 'transactions'
             ))

  union all
  select 'non-internal triggers (public + auth.users)', 36,
         (select count(*) from pg_trigger t
            join pg_class c on c.oid = t.tgrelid
            join pg_namespace n on n.oid = c.relnamespace
           where not t.tgisinternal
             and (n.nspname = 'public'
                  or (n.nspname = 'auth' and c.relname = 'users')))

  union all
  select 'explicitly created public indexes', 39,
         (select count(*) from pg_indexes i
           where i.schemaname = 'public'
             and not exists (
               select 1
                 from pg_constraint c
                 join pg_class ic on ic.oid = c.conindid
                 join pg_namespace n on n.oid = ic.relnamespace
                where n.nspname = i.schemaname
                  and ic.relname = i.indexname
             ))

  union all
  select 'storage buckets (LENZI)', 4,
         (select count(*) from storage.buckets
           where id in (
             'avatars', 'driver-documents', 'vehicle-photos', 'support-attachments'
           ))
)
select item, expected, actual,
       case
         when actual = expected then 'OK'
         when actual > expected then 'EXTRA (review)'
         else 'MISSING'
       end as result
  from checks
 order by
   case
     when actual = expected then 0
     when actual > expected then 1
     else 2
   end,
   item;

-- ---------------------------------------------------------------------------
-- 2. Schema usage required by RLS policies
--    RLS and storage policies call private.is_platform_owner(). Callers need
--    USAGE on the private schema; EXECUTE is still granted per function.
-- ---------------------------------------------------------------------------
select nspname as schema_name,
       has_schema_privilege('anon', nspname::text, 'USAGE') as anon_usage,
       has_schema_privilege('authenticated', nspname::text, 'USAGE') as authenticated_usage,
       has_schema_privilege('service_role', nspname::text, 'USAGE') as service_role_usage
  from pg_namespace
 where nspname in ('public', 'private', 'extensions', 'storage')
 order by nspname;

-- Expect: anon_usage = true and authenticated_usage = true for `private`.

-- ---------------------------------------------------------------------------
-- 3. Enum labels
-- ---------------------------------------------------------------------------
select t.typname as enum_name, e.enumlabel as label, e.enumsortorder as sort
  from pg_type t
  join pg_enum e on e.enumtypid = t.oid
  join pg_namespace n on n.oid = t.typnamespace
 where n.nspname = 'public'
 order by t.typname, e.enumsortorder;

-- Expect user_role: platform_owner, passenger, driver, super_admin.

-- ---------------------------------------------------------------------------
-- 4. Table inventory: RLS, policies, triggers, columns
-- ---------------------------------------------------------------------------
select c.relname as table_name,
       case when c.relrowsecurity then 'enabled' else 'DISABLED' end as rls,
       case when c.relforcerowsecurity then 'forced' else 'not forced' end as rls_force,
       (select count(*) from pg_policy p where p.polrelid = c.oid) as policies,
       (select count(*) from pg_trigger t
         where t.tgrelid = c.oid and not t.tgisinternal) as triggers,
       (select count(*) from pg_attribute a
         where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r'
 order by c.relname;

-- Every row must show rls = enabled and policies >= 1 for application tables.

-- ---------------------------------------------------------------------------
-- 5. New physical tables and additive column
-- ---------------------------------------------------------------------------
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       (select count(*) from pg_policy p where p.polrelid = c.oid) as policies
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relname in ('complaints', 'ride_locations')
 order by c.relname;

select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and (
     (table_name = 'driver_documents' and column_name = 'vehicle_id')
     or (table_name = 'complaints'
         and column_name in (
           'id', 'ride_id', 'complainant_id', 'against_id', 'category',
           'description', 'status', 'priority', 'assigned_to', 'resolution',
           'resolved_at', 'created_at', 'updated_at'
         ))
     or (table_name = 'ride_locations'
         and column_name in (
           'id', 'ride_id', 'driver_id', 'location', 'heading', 'speed_mps',
           'accuracy_m', 'recorded_at'
         ))
   )
 order by table_name, ordinal_position;

select conname as constraint_name,
       pg_get_constraintdef(oid) as definition
  from pg_constraint
 where conrelid = 'public.driver_documents'::regclass
   and conname = 'driver_documents_vehicle_fk';

-- Expect vehicle_id uuid, nullable, FK to public.vehicles(id) on delete cascade.

-- ---------------------------------------------------------------------------
-- 6. Compatibility views: definition options and row counts
-- ---------------------------------------------------------------------------
select c.relname as view_name, c.reloptions as options
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relkind = 'v'
   and c.relname in (
     'user_roles', 'driver_vehicles', 'vehicle_documents',
     'ride_status_history', 'transactions'
   )
 order by c.relname;

-- Expect options to contain security_invoker=true.

select 'user_roles' as view_name, count(*) as rows from public.user_roles
union all select 'driver_vehicles', count(*) from public.driver_vehicles
union all select 'vehicle_documents', count(*) from public.vehicle_documents
union all select 'ride_status_history', count(*) from public.ride_status_history
union all select 'transactions', count(*) from public.transactions;

-- View rows are projections of the underlying tables; all should be 0 before setup.

-- ---------------------------------------------------------------------------
-- 7. Critical functions and execution privileges
-- ---------------------------------------------------------------------------
select n.nspname as schema_name,
       p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as arguments,
       case when p.prosecdef then 'SECURITY DEFINER' else 'invoker' end as security,
       case p.provolatile
         when 'i' then 'immutable'
         when 's' then 'stable'
         else 'volatile'
       end as volatility,
       p.proconfig as settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_execute
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where (n.nspname, p.proname) in (
   ('private', 'bootstrap_platform_owner'),
   ('private', 'handle_new_user'),
   ('private', 'dispatch_ride'),
   ('private', 'is_platform_owner'),
   ('private', 'is_approved_driver'),
   ('private', 'is_ride_participant'),
   ('private', 'protect_driver_fields'),
   ('private', 'protect_vehicle_fields'),
   ('private', 'validate_ride_payment_method'),
   ('private', 'validate_ride_driver_assignment'),
   ('private', 'validate_document_vehicle'),
   ('public',  'quote_ride'),
   ('public',  'request_ride'),
   ('public',  'complete_ride'),
   ('public',  'confirm_cash_payment'),
   ('public',  'admin_review_driver'),
   ('public',  'admin_publish_fare_rule'),
   ('public',  'admin_refund_payment'),
   ('public',  'expire_stale_offers'),
   ('public',  'update_driver_location')
 )
 order by n.nspname, p.proname;

-- Service-role-only functions must not be executable by anon/authenticated.
select n.nspname as schema_name,
       p.proname as function_name,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_execute
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where (n.nspname, p.proname) in (
   ('private', 'bootstrap_platform_owner'),
   ('private', 'dispatch_ride'),
   ('private', 'settle_payment'),
   ('public',  'expire_stale_offers')
 )
 order by n.nspname, p.proname;

-- Expect: anon_execute = false, authenticated_execute = false,
--         service_role_execute = true.

-- ---------------------------------------------------------------------------
-- 8. Trigger inventory
-- ---------------------------------------------------------------------------
select n.nspname as schema_name,
       c.relname as table_name,
       t.tgname as trigger_name,
       pg_get_triggerdef(t.oid) as definition
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
 where not t.tgisinternal
   and (n.nspname = 'public'
        or (n.nspname = 'auth' and c.relname = 'users'))
 order by n.nspname, c.relname, t.tgname;

-- Expect 36 triggers, including:
--   on_auth_user_created, protect_profile_fields, protect_driver_fields,
--   protect_vehicle_fields, prevent_ride_tampering,
--   validate_ride_status_transition, log_ride_event,
--   validate_ride_payment_method, validate_ride_driver_assignment,
--   validate_document_vehicle, set_updated_at, audit_change.

-- ---------------------------------------------------------------------------
-- 9. Policy inventory
-- ---------------------------------------------------------------------------
select schemaname, tablename, policyname, cmd, roles
  from pg_policies
 where schemaname in ('public', 'storage')
 order by schemaname, tablename, policyname;

-- ---------------------------------------------------------------------------
-- 10. Critical indexes
-- ---------------------------------------------------------------------------
select indexname, indexdef
  from pg_indexes
 where schemaname = 'public'
   and indexname in (
     'fare_rules_one_active_per_service_area',
     'rides_one_active_per_driver',
     'rides_one_active_per_passenger',
     'complaints_complainant_idx',
     'complaints_status_idx',
     'complaints_ride_idx',
     'ride_locations_ride_recorded_idx',
     'ride_locations_driver_idx',
     'ride_locations_gix',
     'driver_documents_vehicle_idx'
   )
 order by indexname;

-- ---------------------------------------------------------------------------
-- 11. Table privileges for the new modules
-- ---------------------------------------------------------------------------
select table_name, grantee,
       string_agg(privilege_type, ', ' order by privilege_type) as privileges
  from information_schema.role_table_grants
 where table_schema = 'public'
   and table_name in (
     'complaints', 'ride_locations', 'user_roles', 'driver_vehicles',
     'vehicle_documents', 'ride_status_history', 'transactions'
   )
 group by table_name, grantee
 order by table_name, grantee;

-- Expect:
--   complaints: authenticated select/insert/update; service_role all
--   ride_locations: authenticated select/insert; service_role all
--   views: authenticated/service_role select only
--   anon: no privileges on any of these objects

-- ---------------------------------------------------------------------------
-- 12. Seed data
-- ---------------------------------------------------------------------------
select code, name_sw, name_en, seats, active, sort_order
  from public.service_types
 order by sort_order;

select name, district, region, active, radius_m,
       extensions.ST_AsText(center::geometry) as center_wkt
  from public.operating_areas
 order by name;

select key, value, is_public
  from public.platform_settings
 order by key;

select count(*) as fare_rules
  from public.fare_rules;

-- Expect: 3 service types, 1 area, 10 settings, 0 fare rules.

-- ---------------------------------------------------------------------------
-- 13. Owner, fare and payment gates
-- ---------------------------------------------------------------------------
select count(*) as privileged_profiles
  from public.profiles
 where role::text in ('platform_owner', 'super_admin');

select value as enabled_methods
  from public.platform_settings
 where key = 'payments.enabled_methods';

-- Expect: 0 privileged profiles, ["cash"].

-- ---------------------------------------------------------------------------
-- 14. Empty-state check before creating users or publishing fares
-- ---------------------------------------------------------------------------
select 'profiles' as table_name, count(*) as rows from public.profiles
union all select 'rides', count(*) from public.rides
union all select 'payments', count(*) from public.payments
union all select 'driver_earnings', count(*) from public.driver_earnings
union all select 'payouts', count(*) from public.payouts
union all select 'ratings', count(*) from public.ratings
union all select 'complaints', count(*) from public.complaints
union all select 'ride_locations', count(*) from public.ride_locations
union all select 'admin_audit_logs', count(*) from public.admin_audit_logs
union all select 'auth.users', count(*) from auth.users
order by table_name;

-- Expect all zero before the pilot setup.

-- ---------------------------------------------------------------------------
-- 15. Migration history
-- ---------------------------------------------------------------------------
select to_regclass('supabase_migrations.schema_migrations') as migration_history_table;

-- If the value is NOT null, inspect the recorded versions with:
--   select version, name
--     from supabase_migrations.schema_migrations
--    order by version;
--
-- Expected after `supabase db push --remote`: 9 rows, versions
--   20261125120000 .. 20261203120100.
-- Expected after a manual `APPLY_ALL.sql` run: table may be absent or empty,
-- which is why a manual apply must not be followed by another `db push`
-- without first recording the versions (see docs/APPLY_ALL_REVIEW.md §4.6).
