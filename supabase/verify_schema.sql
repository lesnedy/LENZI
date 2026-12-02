-- ===========================================================================
-- LENZI — post-apply schema verification (READ-ONLY)
-- ---------------------------------------------------------------------------
-- Run this in the Supabase SQL Editor AFTER `supabase/APPLY_ALL.sql` has been
-- applied and BEFORE creating users, bootstrapping the owner, or publishing
-- fares. Every statement below is a SELECT/read; nothing is created, altered,
-- or deleted.
--
-- Expected values come from docs/APPLY_ALL_REVIEW.md.
-- ===========================================================================

-- 1. Object counts -----------------------------------------------------------
with checks as (
  select 'public tables' as item, 26 as expected,
         (select count(*) from pg_tables where schemaname = 'public') as actual
  union all
  select 'public enums', 18,
         (select count(*) from pg_type t
            join pg_namespace n on n.oid = t.typnamespace
           where n.nspname = 'public' and t.typtype = 'e')
  union all
  select 'functions (public + private)', 44,
         (select count(*) from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private'))
  union all
  select 'policies (public + storage)', 60,
         (select count(*) from pg_policies where schemaname in ('public', 'storage'))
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
  select 'public tables with RLS enabled', 26,
         (select count(*) from pg_tables where schemaname = 'public' and rowsecurity)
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
   ('public',  'quote_ride'),
   ('public',  'request_ride'),
   ('public',  'complete_ride'),
   ('public',  'confirm_cash_payment'),
   ('public',  'admin_publish_fare_rule'),
   ('public',  'admin_refund_payment'),
   ('public',  'expire_stale_offers')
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
   'log_ride_event'
 )
 order by event_object_table, trigger_name;

-- 5. Active-ride uniqueness guards ------------------------------------------
select indexname, indexdef
  from pg_indexes
 where schemaname = 'public'
   and indexname in (
     'fare_rules_one_active_per_service_area',
     'rides_one_active_per_driver',
     'rides_one_active_per_passenger'
   )
 order by indexname;

-- 6. Expected empty state before the pilot ----------------------------------
select 'rides' as table_name, count(*) as rows from public.rides
union all select 'payments', count(*) from public.payments
union all select 'driver_earnings', count(*) from public.driver_earnings
union all select 'payouts', count(*) from public.payouts
union all select 'admin_audit_logs', count(*) from public.admin_audit_logs
union all select 'profiles', count(*) from public.profiles
union all select 'auth.users', count(*) from auth.users;
