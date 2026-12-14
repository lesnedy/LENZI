-- ===========================================================================
-- LENZI - self-service driver profile (fix vehicles_driver_id_fkey)
-- ---------------------------------------------------------------------------
-- A passenger who opens /driver and saves a vehicle failed with:
--   insert or update on table "vehicles" violates foreign key constraint
--   "vehicles_driver_id_fkey"
--
-- Cause: vehicles.driver_id references driver_profiles(user_id), and only
-- sign-ups whose metadata said role=driver received a driver_profiles row.
-- Anyone who signed up as a passenger and later chose "Become a driver" had no
-- row, so the vehicle (and document) inserts had nothing to reference.
--
-- This migration:
--   1. Adds public.ensure_driver_profile(): an authenticated, idempotent RPC
--      that creates the missing profile/driver_profiles rows for the caller.
--   2. Promotes the caller from passenger to driver when they submit a complete
--      application, and only then.
--   3. Narrows the profile guard so a user may only self-upgrade
--      passenger -> driver. platform_owner is still impossible to self-assign,
--      and status/email stay protected.
-- ===========================================================================

create or replace function private.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() = old.id and not private.is_platform_owner(auth.uid()) then
    -- Self-service driver onboarding is allowed; every other role change,
    -- including any attempt to become platform_owner, is reverted.
    if not (old.role = 'passenger' and new.role = 'driver') then
      new.role := old.role;
    end if;
    new.status := old.status;
    new.email := old.email;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Idempotent driver profile provisioning for the signed-in user.
-- ---------------------------------------------------------------------------
create or replace function public.ensure_driver_profile()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_driver public.driver_profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  -- Self-heal accounts created before the provisioning trigger existed.
  insert into public.profiles (id)
  values (v_uid)
  on conflict (id) do nothing;

  insert into public.driver_profiles (user_id)
  values (v_uid)
  on conflict (user_id) do nothing;

  select * into v_driver
  from public.driver_profiles
  where user_id = v_uid;

  return jsonb_build_object(
    'userId', v_uid,
    'approvalStatus', v_driver.approval_status,
    'availability', v_driver.availability
  );
end;
$$;

revoke all on function public.ensure_driver_profile() from public;
grant execute on function public.ensure_driver_profile() to authenticated;

-- ---------------------------------------------------------------------------
-- Submitting a complete application also makes the account a driver. The
-- promotion happens after every requirement check, so an empty or incomplete
-- application cannot change the role.
-- ---------------------------------------------------------------------------
create or replace function public.submit_driver_application()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_driver public.driver_profiles%rowtype;
  v_vehicle_count integer;
  v_doc_count integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_driver from public.driver_profiles where user_id = v_uid for update;
  if not found then
    raise exception 'Driver profile not found' using errcode = 'P0001';
  end if;

  if v_driver.approval_status in ('approved', 'suspended') then
    raise exception 'Application is already approved or suspended' using errcode = 'P0001';
  end if;

  select count(*) into v_vehicle_count
  from public.vehicles
  where driver_id = v_uid and active;

  select count(distinct document_type) into v_doc_count
  from public.driver_documents
  where driver_id = v_uid
    and document_type in ('national_id', 'driving_licence', 'vehicle_registration');

  if v_vehicle_count = 0 then
    raise exception 'Add at least one active vehicle before submitting' using errcode = 'P0001';
  end if;

  if v_doc_count < 3 then
    raise exception 'Upload national ID, driving licence and vehicle registration first' using errcode = 'P0001';
  end if;

  update public.driver_profiles
  set approval_status = 'pending',
      rejection_reason = null
  where user_id = v_uid;

  update public.profiles
  set role = 'driver'
  where id = v_uid
    and role = 'passenger';

  return jsonb_build_object('ok', true, 'approvalStatus', 'pending');
end;
$$;

revoke all on function public.submit_driver_application() from public;
grant execute on function public.submit_driver_application() to authenticated;
