-- ===========================================================================
-- LENZI — post-apply schema verification (READ-ONLY)
-- ---------------------------------------------------------------------------
-- Run this in the Supabase SQL Editor AFTER the base schema and the Phase 2
-- reconciliation migrations have been applied, and BEFORE creating users,
-- bootstrapping the owner, or publishing fares. Every statement below is a
-- SELECT/read; nothing is created, altered, or deleted.
--
-- Expected values come from docs/SCHEMA_INVENTORY.md.
-- ===========================================================================

-- 1. Object counts -----------------------------------------------------------
with checks as (
  select 'public tables' as item, 28 as expected,
         (select count(*) from pg_tables where schemaname = 'public') as actual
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
  select 'policies (public + storage)', 65,
         (select count(*) from pg_policies where schemaname in ('public', 'storage'))
  union all
  select 'compatibility views', 5,
         (select count(*) from pg_views
           where schemaname = 'public'
             and viewname in (
               'user_roles', 'driver_vehicles', 'vehicle_documents',
               'ride_status_history', 'transactions'
             ))
  union all
  select 'storage buckets', 4,
         (select count(*) from storage.buckets
           where id in ('avatars', 'driver-documents', 'vehicle-photos', 'support-attachments'))
  union all
  select 'service types', 3,
         (select count(*) from public.service_types)
  union all
  select 'operating areas', 1,
         (select count(*) from public.operating_areas)
  union all
  select 'platform settings', 10,
         (select count(*) from public.platform_settings)
  union all
  select 'fare rules (expect 0 before publish)', 0,
         (select count(*) from public.fare_rules)
  union all
  select 'public tables with RLS enabled', 28,
         (select count(*) from pg_tables where schemaname = 'public' and rowsecurity)
  union all
  select 'complaints rows (expect 0)', 0,
         (select count(*) from public.complaints)
  union all
  select 'ride_locations rows (expect 0)', 0,
         (select count(*) from public.ride_locations)
  union all
  select 'driver_documents.vehicle_id column', 1,
         (select count(*) from information_schema.columns
           where table_schema = 'public'
             and table_name = 'driver_documents'
             and column_name = 'vehicle_id')
)
select item, expected, actual,
       case when actual = expected then 'OK' else 'MISMATCH' end as result
  from checks
 order by result desc, item;

-- 2. Seed rows ---------------------------------------------------------------
select code, name, active, max_passengers
  from public.service_types
 order by sort_order;

select id, name, district, region, active, radius_m
  from public.operating_areas;

select key, value
  from public.platform_settings
 order by key;

-- 3. Critical functions exist ------------------------------------------------
select n.nspname as schema, p.proname as function,
       case when p.prosecdef then 'SECURITY DEFINER' else 'invoker' end as security
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where (n.nspname, p.proname) in (
   ('private', 'bootstrap_platform_owner'),
   ('private', 'handle_new_user'),
   ('private', 'dispatch_ride'),
   ('private', 'is_platform_owner'),
   ('private', 'protect_driver_fields'),
   ('private', 'protect_vehicle_fields'),
   ('private', 'validate_ride_payment_method'),
   ('private', 'validate_ride_driver_assignment'),
   ('private', 'validate_document_vehicle'),
   ('public',  'quote_ride'),
   ('public',  'request_ride'),
   ('public',  'complete_ride'),
   ('public',  'confirm_cash_payment'),
   ('public',  'admin_publish_fare_rule'),
   ('public',  'admin_refund_payment'),
   ('public',  'expire_stale_offers'),
   ('public',  'update_driver_location')
 )
 order by n.nspname, p.proname;

-- 4. Critical triggers exist -------------------------------------------------
select event_object_schema as schema, event_object_table as table_name,
       trigger_name, event_manipulation, action_timing
  from information_schema.triggers
 where trigger_name in (
   'on_auth_user_created',
   'protect_profile_fields',
   'protect_driver_fields',
   'protect_vehicle_fields',
   'prevent_ride_tampering',
   'validate_ride_status_transition',
   'log_ride_event',
   'validate_ride_payment_method',
   'validate_ride_driver_assignment',
   'validate_document_vehicle',
   'set_updated_at',
   'audit_change'
 )
 order by event_object_table, trigger_name, event_manipulation;

-- 5. Critical indexes --------------------------------------------------------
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

-- 6. Compatibility views -----------------------------------------------------
select table_name
  from information_schema.views
 where table_schema = 'public'
   and table_name in (
     'user_roles', 'driver_vehicles', 'vehicle_documents',
     'ride_status_history', 'transactions'
   )
 order by table_name;

select id, driver_id, vehicle_id, document_type, status
  from public.vehicle_documents
 order by created_at desc
 limit 5;

-- 7. Expected empty state before the pilot -----------------------------------
select 'rides' as table_name, count(*) as rows from public.rides
union all select 'payments', count(*) from public.payments
union all select 'driver_earnings', count(*) from public.driver_earnings
union all select 'payouts', count(*) from public.payouts
union all select 'admin_audit_logs', count(*) from public.admin_audit_logs
union all select 'profiles', count(*) from public.profiles
union all select 'complaints', count(*) from public.complaints
union all select 'ride_locations', count(*) from public.ride_locations
union all select 'auth.users', count(*) from auth.users;

-- 8. Owner gate (expect 0 before bootstrap) ----------------------------------
select count(*) as privileged_profiles
  from public.profiles
 where role::text in ('platform_owner', 'super_admin');

-- 9. Payment-method gate (expect ["cash"]) -----------------------------------
select value as enabled_methods
  from public.platform_settings
 where key = 'payments.enabled_methods';
