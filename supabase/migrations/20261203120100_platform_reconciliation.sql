-- ===========================================================================
-- LENZI — Phase 1/2/3: schema reconciliation and authorization hardening
-- ---------------------------------------------------------------------------
-- Target project: LENZI
-- Project reference: hzpaxwnswiokkpxurlro
--
-- This migration reconciles the requested modules with the existing schema.
-- It does NOT create duplicate copies of tables that already exist.
--
-- Existing canonical tables kept as-is:
--   profiles, operating_areas, service_types, driver_profiles,
--   vehicles, driver_documents, rides, driver_locations, ride_events,
--   fare_rules, platform_settings, driver_earnings, payments, ratings,
--   notifications, support_tickets, support_messages, admin_audit_logs.
--
-- New physical tables:
--   complaints      (missing module)
--   ride_locations  (append-only GPS track; driver_locations stays latest-only)
--
-- Compatibility views (no duplicate storage):
--   user_roles            -> profiles.role, platform_owner exposed as super_admin
--   driver_vehicles       -> vehicles
--   vehicle_documents     -> driver_documents (vehicle-linked documents)
--   ride_status_history   -> ride_events
--   transactions          -> payments
--
-- Security changes:
--   * is_platform_owner accepts platform_owner and super_admin
--   * bootstrap_platform_owner is serialized and recognises both owner labels
--   * rides.payment_method is validated against payments.enabled_methods
--   * rides.driver_id / vehicle_id must be an approved driver + approved vehicle
--   * driver identity/licence edits require a fresh review
--   * vehicle category/plate/document edits require a fresh review
--   * RLS added for complaints and ride_locations
--   * update_driver_location now writes the active ride's GPS track
--
-- Additive column:
--   driver_documents.vehicle_id -> vehicles.id (nullable, per-vehicle documents)
--
-- No table, column or row is dropped, truncated or deleted.
-- Run 20261203120000_super_admin_role.sql first.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Authorization: platform_owner and super_admin are equivalent
-- ---------------------------------------------------------------------------
create or replace function private.is_platform_owner(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and p.role::text in ('platform_owner', 'super_admin')
      and p.status = 'active'
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Missing table: complaints
-- ---------------------------------------------------------------------------
create table if not exists public.complaints (
  id uuid primary key default extensions.gen_random_uuid(),
  ride_id uuid references public.rides (id) on delete set null,
  complainant_id uuid not null references public.profiles (id) on delete cascade,
  against_id uuid references public.profiles (id) on delete set null,
  category text not null check (char_length(category) between 2 and 60),
  description text not null check (char_length(trim(description)) between 5 and 4000),
  status public.support_status not null default 'open',
  priority public.support_priority not null default 'normal',
  assigned_to uuid references public.profiles (id) on delete set null,
  resolution text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.complaints is
  'Ride or conduct complaints. Support tickets remain the general help-desk channel.';

create index if not exists complaints_complainant_idx
  on public.complaints (complainant_id, created_at desc);

create index if not exists complaints_status_idx
  on public.complaints (status, priority, created_at desc);

create index if not exists complaints_ride_idx
  on public.complaints (ride_id)
  where ride_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Missing table: ride_locations (append-only track)
--    driver_locations remains the single latest position per driver.
-- ---------------------------------------------------------------------------
create table if not exists public.ride_locations (
  id bigint generated always as identity primary key,
  ride_id uuid not null references public.rides (id) on delete cascade,
  driver_id uuid not null references public.profiles (id) on delete cascade,
  location extensions.geography(Point, 4326) not null,
  heading numeric(5,2) check (heading is null or (heading >= 0 and heading < 360)),
  speed_mps numeric(6,2) check (speed_mps is null or speed_mps >= 0),
  accuracy_m numeric(7,2) check (accuracy_m is null or accuracy_m >= 0),
  recorded_at timestamptz not null default now()
);

comment on table public.ride_locations is
  'Append-only GPS points for a ride. driver_locations stores only the latest point.';

create index if not exists ride_locations_ride_recorded_idx
  on public.ride_locations (ride_id, recorded_at desc);

create index if not exists ride_locations_driver_idx
  on public.ride_locations (driver_id, recorded_at desc);

create index if not exists ride_locations_gix
  on public.ride_locations using gist (location);

-- ---------------------------------------------------------------------------
-- 3b. Per-vehicle document linkage
--     driver_documents remains the single document table. The new nullable
--     column links vehicle documents to a specific vehicle without creating
--     a duplicate vehicle_documents table.
-- ---------------------------------------------------------------------------
alter table public.driver_documents
  add column if not exists vehicle_id uuid;

do $$
begin
  alter table public.driver_documents
    add constraint driver_documents_vehicle_fk
    foreign key (vehicle_id) references public.vehicles (id) on delete cascade;
exception when duplicate_object then null;
end $$;

comment on column public.driver_documents.vehicle_id is
  'Optional vehicle link for registration, insurance, photo and roadworthiness documents.';

create index if not exists driver_documents_vehicle_idx
  on public.driver_documents (vehicle_id)
  where vehicle_id is not null;

create or replace function private.validate_document_vehicle()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.vehicle_id is not null then
    if not exists (
      select 1
      from public.vehicles v
      where v.id = new.vehicle_id
        and v.driver_id = new.driver_id
    ) then
      raise exception 'Vehicle does not belong to this driver' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists validate_document_vehicle on public.driver_documents;
create trigger validate_document_vehicle
  before insert or update of vehicle_id, driver_id on public.driver_documents
  for each row execute function private.validate_document_vehicle();

-- ---------------------------------------------------------------------------
-- 4. Compatibility views
--    security_invoker keeps the underlying RLS in force.
-- ---------------------------------------------------------------------------
create or replace view public.user_roles
with (security_invoker = true)
as
select
  p.id as user_id,
  case
    when p.role::text in ('platform_owner', 'super_admin') then 'super_admin'
    else p.role::text
  end as role,
  p.role::text as db_role,
  p.status,
  p.created_at as granted_at,
  p.updated_at
from public.profiles p;

comment on view public.user_roles is
  'Read-only role projection. Stored privileged role remains platform_owner; it is exposed as super_admin.';

create or replace view public.driver_vehicles
with (security_invoker = true)
as
select * from public.vehicles;

comment on view public.driver_vehicles is
  'Compatibility view over public.vehicles. No duplicate storage.';

create or replace view public.vehicle_documents
with (security_invoker = true)
as
select
  d.id,
  d.driver_id,
  d.vehicle_id,
  d.document_type,
  d.storage_path,
  d.status,
  d.reviewed_by,
  d.reviewed_at,
  d.expires_at,
  d.notes,
  d.created_at,
  d.updated_at
from public.driver_documents d
where d.vehicle_id is not null
   or d.document_type in (
     'vehicle_registration', 'vehicle_insurance', 'vehicle_photo', 'roadworthiness'
   );

comment on view public.vehicle_documents is
  'Compatibility view over public.driver_documents, including legacy vehicle document types that predate vehicle_id.';

create or replace view public.ride_status_history
with (security_invoker = true)
as
select
  e.id,
  e.ride_id,
  e.event_type,
  e.actor_id,
  e.actor_role,
  e.from_status,
  e.to_status,
  e.metadata,
  e.created_at
from public.ride_events e;

comment on view public.ride_status_history is
  'Compatibility view over public.ride_events. No duplicate storage.';

create or replace view public.transactions
with (security_invoker = true)
as
select
  p.id,
  p.ride_id,
  p.payer_id,
  p.method,
  p.provider,
  p.amount,
  p.currency,
  p.status,
  p.transaction_reference,
  p.provider_reference,
  p.idempotency_key,
  p.failure_code,
  p.failure_message,
  p.refunded_amount,
  p.paid_at,
  p.created_at,
  p.updated_at
from public.payments p;

comment on view public.transactions is
  'Compatibility view over public.payments. No duplicate storage.';

-- ---------------------------------------------------------------------------
-- 5. Ride location capture: extend update_driver_location
-- ---------------------------------------------------------------------------
create or replace function public.update_driver_location(
  p_lat double precision,
  p_lng double precision,
  p_heading numeric default null,
  p_speed_mps numeric default null,
  p_accuracy_m numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_driver public.driver_profiles%rowtype;
  v_point extensions.geography;
  v_existing public.driver_locations%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid coordinates' using errcode = '22023';
  end if;

  select * into v_driver from public.driver_profiles where user_id = v_uid;
  if not found or v_driver.approval_status <> 'approved' then
    raise exception 'Driver is not approved' using errcode = '42501';
  end if;

  if v_driver.location_consent_at is null then
    raise exception 'Location consent has not been granted' using errcode = '42501';
  end if;

  if v_driver.availability not in ('online', 'busy') then
    raise exception 'Location updates require online availability' using errcode = 'P0001';
  end if;

  v_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;

  select * into v_existing from public.driver_locations where driver_id = v_uid;
  if found then
    if now() - v_existing.updated_at < interval '4 seconds'
      and extensions.ST_Distance(v_existing.location, v_point) < 25
    then
      return jsonb_build_object('accepted', false, 'reason', 'throttled');
    end if;
  end if;

  insert into public.driver_locations (driver_id, location, heading, speed_mps, accuracy_m, recorded_at)
  values (v_uid, v_point, p_heading, p_speed_mps, p_accuracy_m, now())
  on conflict (driver_id) do update
  set location = excluded.location,
      heading = excluded.heading,
      speed_mps = excluded.speed_mps,
      accuracy_m = excluded.accuracy_m,
      recorded_at = excluded.recorded_at,
      updated_at = now();

  update public.driver_profiles
  set current_location = v_point,
      location_updated_at = now()
  where user_id = v_uid;

  insert into public.ride_locations (ride_id, driver_id, location, heading, speed_mps, accuracy_m, recorded_at)
  select r.id, v_uid, v_point, p_heading, p_speed_mps, p_accuracy_m, now()
  from public.rides r
  where r.driver_id = v_uid
    and r.status in ('accepted', 'driver_arriving', 'driver_arrived', 'in_progress')
  order by r.created_at desc
  limit 1;

  return jsonb_build_object('accepted', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Server-side payment method validation
-- ---------------------------------------------------------------------------
create or replace function private.validate_ride_payment_method()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_enabled jsonb;
begin
  select value into v_enabled
  from public.platform_settings
  where key = 'payments.enabled_methods';

  if v_enabled is null then
    v_enabled := '["cash"]'::jsonb;
  end if;

  if not jsonb_exists(v_enabled, new.payment_method::text) then
    raise exception 'Payment method % is not enabled', new.payment_method
      using errcode = '22023';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_ride_payment_method on public.rides;
create trigger validate_ride_payment_method
  before insert on public.rides
  for each row execute function private.validate_ride_payment_method();

-- ---------------------------------------------------------------------------
-- 7. Server-side driver/vehicle verification at assignment time
-- ---------------------------------------------------------------------------
create or replace function private.validate_ride_driver_assignment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.driver_id is not null then
    if not exists (
      select 1
      from public.driver_profiles dp
      join public.profiles p on p.id = dp.user_id
      where dp.user_id = new.driver_id
        and dp.approval_status = 'approved'
        and p.status = 'active'
    ) then
      raise exception 'Driver is not approved or the account is not active'
        using errcode = '42501';
    end if;
  end if;

  if new.vehicle_id is not null then
    if not exists (
      select 1
      from public.vehicles v
      join public.service_types st on st.id = new.service_type_id
      where v.id = new.vehicle_id
        and v.driver_id = new.driver_id
        and v.active
        and v.verification_status = 'approved'
        and v.category = st.code
    ) then
      raise exception 'Vehicle is not approved for this driver and service'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists validate_ride_driver_assignment on public.rides;
create trigger validate_ride_driver_assignment
  before update of driver_id, vehicle_id on public.rides
  for each row execute function private.validate_ride_driver_assignment();

-- ---------------------------------------------------------------------------
-- 7b. Verification integrity
--     A driver may re-submit a draft/rejected application, but may never
--     self-approve. Material identity/licence or vehicle changes invalidate a
--     previous approval and require a fresh review.
-- ---------------------------------------------------------------------------
create or replace function private.protect_driver_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() = old.user_id and not private.is_platform_owner(auth.uid()) then
    -- Only draft/rejected applications may move themselves to pending.
    if new.approval_status is distinct from old.approval_status then
      if not (
        old.approval_status in ('draft', 'rejected')
        and new.approval_status = 'pending'
      ) then
        new.approval_status := old.approval_status;
      end if;
    end if;

    -- Preserve review metadata unless this is a legitimate re-submission.
    if new.approval_status = 'pending' and old.approval_status in ('draft', 'rejected') then
      new.approved_at := null;
      new.approved_by := null;
      new.rejection_reason := null;
      new.suspended_reason := null;
    else
      new.approved_at := old.approved_at;
      new.approved_by := old.approved_by;
      new.rejection_reason := old.rejection_reason;
      new.suspended_reason := old.suspended_reason;
    end if;

    new.rating := old.rating;
    new.total_trips := old.total_trips;
    new.total_offers := old.total_offers;
    new.accepted_offers := old.accepted_offers;

    -- Identity or licence changes invalidate a prior approval.
    if old.approval_status = 'approved'
      and (
        new.national_id_last4 is distinct from old.national_id_last4
        or new.date_of_birth is distinct from old.date_of_birth
        or new.licence_number is distinct from old.licence_number
        or new.licence_expiry is distinct from old.licence_expiry
      )
    then
      new.approval_status := 'pending';
      new.approved_at := null;
      new.approved_by := null;
      new.rejection_reason := null;
      new.suspended_reason := null;
    end if;

    if new.approval_status <> 'approved' then
      new.availability := 'offline';
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.protect_vehicle_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() = new.driver_id and not private.is_platform_owner(auth.uid()) then
      new.verification_status := 'pending';
    end if;
    return new;
  end if;

  if auth.uid() = old.driver_id and not private.is_platform_owner(auth.uid()) then
    new.driver_id := old.driver_id;

    if old.verification_status in ('approved', 'rejected', 'expired')
      and (
        new.category is distinct from old.category
        or new.make is distinct from old.make
        or new.model is distinct from old.model
        or new.model_year is distinct from old.model_year
        or new.plate_number is distinct from old.plate_number
        or new.seats is distinct from old.seats
        or new.photo_path is distinct from old.photo_path
        or new.registration_document_path is distinct from old.registration_document_path
        or new.insurance_document_path is distinct from old.insurance_document_path
        or (new.active and not old.active)
      )
    then
      new.verification_status := 'pending';
    else
      new.verification_status := old.verification_status;
    end if;
  end if;

  return new;
end;
$$;

-- Serialize owner bootstrap so two concurrent service-role calls cannot both
-- observe "no owner" and promote two users.
create or replace function private.bootstrap_platform_owner(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'Auth user not found' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext('lenzi.bootstrap_platform_owner')::bigint);

  if exists (
    select 1 from public.profiles
    where role::text in ('platform_owner', 'super_admin')
  ) then
    raise exception 'A platform owner already exists' using errcode = 'P0001';
  end if;

  update public.profiles
  set role = 'platform_owner', status = 'active'
  where id = p_user_id;

  if not found then
    raise exception 'Profile not found. Sign the user up first.' using errcode = 'P0001';
  end if;

  insert into public.admin_audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_data)
  values (
    p_user_id, 'platform_owner', 'owner.bootstrapped', 'profiles', p_user_id::text,
    jsonb_build_object('userId', p_user_id, 'method', 'service_role_bootstrap')
  );

  return jsonb_build_object('ok', true, 'ownerId', p_user_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. RLS: complaints
-- ---------------------------------------------------------------------------
alter table public.complaints enable row level security;

drop policy if exists complaints_select_own_or_owner on public.complaints;
create policy complaints_select_own_or_owner on public.complaints
  for select to authenticated
  using (complainant_id = auth.uid() or private.is_platform_owner());

drop policy if exists complaints_insert_own on public.complaints;
create policy complaints_insert_own on public.complaints
  for insert to authenticated
  with check (
    complainant_id = auth.uid()
    and (
      ride_id is null
      or exists (
        select 1 from public.rides r
        where r.id = complaints.ride_id
          and (r.passenger_id = auth.uid() or r.driver_id = auth.uid())
      )
    )
  );

drop policy if exists complaints_owner_update on public.complaints;
create policy complaints_owner_update on public.complaints
  for update to authenticated
  using (private.is_platform_owner())
  with check (private.is_platform_owner());

-- ---------------------------------------------------------------------------
-- 9. RLS: ride_locations
-- ---------------------------------------------------------------------------
alter table public.ride_locations enable row level security;

drop policy if exists ride_locations_select_participant on public.ride_locations;
create policy ride_locations_select_participant on public.ride_locations
  for select to authenticated
  using (private.is_ride_participant(ride_id) or private.is_platform_owner());

drop policy if exists ride_locations_insert_driver on public.ride_locations;
create policy ride_locations_insert_driver on public.ride_locations
  for insert to authenticated
  with check (
    driver_id = auth.uid()
    and exists (
      select 1 from public.rides r
      where r.id = ride_locations.ride_id
        and r.driver_id = auth.uid()
        and r.status in ('accepted', 'driver_arriving', 'driver_arrived', 'in_progress')
    )
  );

-- ---------------------------------------------------------------------------
-- 10. Triggers: complaints
-- ---------------------------------------------------------------------------
drop trigger if exists set_updated_at on public.complaints;
create trigger set_updated_at
  before update on public.complaints
  for each row execute function public.set_updated_at();

drop trigger if exists audit_change on public.complaints;
create trigger audit_change
  after insert or update or delete on public.complaints
  for each row execute function private.audit_change();

-- ---------------------------------------------------------------------------
-- 11. Grants
-- ---------------------------------------------------------------------------
revoke all on public.complaints from anon;
revoke all on public.ride_locations from anon;
revoke all on public.user_roles from anon;
revoke all on public.driver_vehicles from anon;
revoke all on public.vehicle_documents from anon;
revoke all on public.ride_status_history from anon;
revoke all on public.transactions from anon;

grant select, insert, update on public.complaints to authenticated;
grant select, insert on public.ride_locations to authenticated;
grant select on public.user_roles to authenticated, service_role;
grant select on public.driver_vehicles to authenticated, service_role;
grant select on public.vehicle_documents to authenticated, service_role;
grant select on public.ride_status_history to authenticated, service_role;
grant select on public.transactions to authenticated, service_role;

grant all on public.complaints to service_role;
grant all on public.ride_locations to service_role;

-- Identity/sequence privileges for the new ride_locations table and any
-- sequence created by this migration.
grant usage, select on all sequences in schema public to authenticated;
grant usage, select on all sequences in schema public to service_role;

-- RLS policies and storage policies call helper functions in the private
-- schema. A caller needs USAGE on that schema as well as EXECUTE on the
-- individual function, so grant schema usage without widening function access.
grant usage on schema private to anon, authenticated;

-- Trigger functions are invoked by the database, never directly by clients.
-- Remove the default PUBLIC EXECUTE grant from every trigger function.
revoke all on function private.handle_new_user() from public, anon, authenticated;
revoke all on function private.protect_profile_fields() from public, anon, authenticated;
revoke all on function private.protect_driver_fields() from public, anon, authenticated;
revoke all on function private.protect_vehicle_fields() from public, anon, authenticated;
revoke all on function private.prevent_ride_tampering() from public, anon, authenticated;
revoke all on function private.validate_ride_status_transition() from public, anon, authenticated;
revoke all on function private.log_ride_event() from public, anon, authenticated;
revoke all on function private.audit_change() from public, anon, authenticated;
revoke all on function private.validate_document_vehicle() from public, anon, authenticated;
revoke all on function private.validate_ride_payment_method() from public, anon, authenticated;
revoke all on function private.validate_ride_driver_assignment() from public, anon, authenticated;
