-- ===========================================================================
-- LENZI - ride transition and driver counter integrity
--
-- STATUS: PREPARED, NOT APPLIED.
--
-- Addresses two findings from the Gate 2.5 hardening review:
--
--   H1  The ride status trigger rejected the two legitimate driver transitions
--       out of `searching`:
--         * accepting an offer:   searching -> accepted
--         * declining the last offer: searching -> no_driver_found
--       `accept_ride_offer` and `decline_ride_offer` update `rides.status`, but
--       the trigger's driver branch only allowed `driver_arriving`,
--       `driver_arrived`, `in_progress`, driver cancellation and completion.
--       Both RPCs therefore raised `42501` and a ride could never be accepted.
--
--   M1  `private.protect_driver_fields()` resets `total_trips`,
--       `total_offers` and `accepted_offers` on every update performed by the
--       driver. The lifecycle RPCs run with the driver's `auth.uid()`, so the
--       accept and complete counter increments were silently rolled back.
--
-- Approach:
--   * Recreate the transition trigger with the two missing driver transitions.
--   * Recreate `protect_driver_fields` so direct client writes still cannot
--     change counters, but trusted internal RPCs may maintain them by setting
--     the transaction-local `lenzi.driver_counters` flag.
--   * Recreate `decline_ride_offer` so the last-offer decline sets the
--     transaction-local `lenzi.allow_no_driver_found` flag. A declining driver
--     is not yet a ride participant (`rides.driver_id` is still NULL), so the
--     trigger cannot identify the driver by the row alone.
--   * Recreate `accept_ride_offer` and `complete_ride` with the NULL-safe
--     ownership checks from the security remediation and set the counter flag
--     immediately before the counter update.
--
-- This migration changes no table, row, policy, storage object or enum. It is
-- additive and safe to re-run (CREATE OR REPLACE / DROP TRIGGER IF EXISTS).
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Ride status transition trigger (H1)
-- ---------------------------------------------------------------------------
create or replace function private.validate_ride_status_transition()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_allowed boolean;
  v_actor_allowed boolean := false;
begin
  if new.status = old.status then
    return new;
  end if;

  v_allowed := case old.status
    when 'requested' then new.status in ('searching', 'cancelled', 'no_driver_found')
    when 'searching' then new.status in ('accepted', 'cancelled', 'no_driver_found')
    when 'accepted' then new.status in ('driver_arriving', 'cancelled', 'disputed')
    when 'driver_arriving' then new.status in ('driver_arrived', 'cancelled', 'disputed')
    when 'driver_arrived' then new.status in ('in_progress', 'cancelled', 'disputed')
    when 'in_progress' then new.status in ('completed', 'disputed')
    when 'completed' then new.status in ('disputed')
    when 'cancelled' then new.status in ('disputed')
    when 'no_driver_found' then false
    when 'disputed' then new.status in ('completed', 'cancelled')
    else false
  end;

  if not v_allowed then
    raise exception 'Illegal ride transition from % to %', old.status, new.status
      using errcode = 'P0001';
  end if;

  if v_uid is null
    or coalesce(auth.role(), '') = 'service_role'
    or private.is_platform_owner(v_uid)
  then
    return new;
  end if;

  -- A driver declining the last live offer is not yet a ride participant, so
  -- `driver_id` is still NULL. `decline_ride_offer` validates the caller's
  -- pending offer and sets this transaction-local flag immediately before the
  -- transition. `rides` UPDATE is platform-owner-only under RLS, so this branch
  -- is not reachable through a direct client update.
  if old.status = 'searching'
    and new.status = 'no_driver_found'
    and coalesce(current_setting('lenzi.allow_no_driver_found', true), '') = 'on'
  then
    return new;
  end if;

  if v_uid = old.passenger_id then
    v_actor_allowed :=
      (new.status in ('cancelled', 'no_driver_found') and old.status in ('requested', 'searching', 'accepted', 'driver_arriving', 'driver_arrived'))
      or (new.status = 'searching' and old.status = 'requested')
      or (new.status = 'disputed' and old.status in ('completed', 'cancelled'));
  elsif v_uid = coalesce(old.driver_id, new.driver_id) then
    v_actor_allowed :=
      (new.status = 'accepted' and old.status = 'searching')
      or (new.status = 'no_driver_found' and old.status = 'searching')
      or (new.status = 'completed' and old.status = 'in_progress')
      or new.status in ('driver_arriving', 'driver_arrived', 'in_progress')
      or (new.status = 'cancelled' and old.status in ('accepted', 'driver_arriving', 'driver_arrived'));
  end if;

  if not v_actor_allowed then
    raise exception 'You are not allowed to perform this ride transition' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_ride_status_transition on public.rides;
create trigger validate_ride_status_transition
  before update of status on public.rides
  for each row execute function private.validate_ride_status_transition();

revoke all on function private.validate_ride_status_transition() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Driver field protection (M1)
-- ---------------------------------------------------------------------------
-- The body matches 20261203120100_platform_reconciliation.sql, except that the
-- three counters are preserved only when no internal counter flag is present.
-- `set_config(..., true)` is transaction-local, so the permission cannot leak
-- into another statement or session.
create or replace function private.protect_driver_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_allow_counters boolean :=
    coalesce(current_setting('lenzi.driver_counters', true), '') = 'on';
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

    if not v_allow_counters then
      new.total_trips := old.total_trips;
      new.total_offers := old.total_offers;
      new.accepted_offers := old.accepted_offers;
    end if;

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

revoke all on function private.protect_driver_fields() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. decline_ride_offer - allow the last-offer terminal transition
-- ---------------------------------------------------------------------------
create or replace function public.decline_ride_offer(
  p_ride_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_remaining integer;
  v_dispatched integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  update public.ride_offers
  set status = 'declined', responded_at = now()
  where ride_id = p_ride_id and driver_id = v_uid and status = 'pending';

  if not found then
    raise exception 'Ride offer not found' using errcode = 'P0001';
  end if;

  select count(*) into v_remaining
  from public.ride_offers
  where ride_id = p_ride_id and status = 'pending' and expires_at > now();

  if v_remaining = 0 then
    v_dispatched := private.dispatch_ride(p_ride_id);
    if v_dispatched = 0 then
      -- The offer update above already proved this driver held the last live
      -- offer. The flag lets the transition trigger accept the terminal move
      -- without weakening direct ride updates.
      perform set_config('lenzi.allow_no_driver_found', 'on', true);
      update public.rides
      set status = 'no_driver_found'
      where id = p_ride_id and status = 'searching';
    end if;
  end if;

  return jsonb_build_object('declined', true, 'remainingOffers', v_remaining, 'newOffers', v_dispatched);
end;
$$;

revoke all on function public.decline_ride_offer(uuid, text) from public, anon;
grant execute on function public.decline_ride_offer(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. accept_ride_offer - allow the counter update
-- ---------------------------------------------------------------------------
create or replace function public.accept_ride_offer(p_ride_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides%rowtype;
  v_offer public.ride_offers%rowtype;
  v_driver public.driver_profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_driver from public.driver_profiles where user_id = v_uid for update;
  if not found or v_driver.approval_status <> 'approved' or v_driver.availability <> 'online' then
    raise exception 'Driver is not available to accept rides' using errcode = 'P0001';
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.status <> 'searching' then
    raise exception 'Ride is no longer available' using errcode = 'P0001';
  end if;

  select * into v_offer
  from public.ride_offers
  where ride_id = p_ride_id and driver_id = v_uid and status = 'pending'
  for update;

  if not found then
    raise exception 'Ride offer not found' using errcode = 'P0001';
  end if;

  if v_offer.expires_at <= now() then
    update public.ride_offers set status = 'expired', responded_at = now() where id = v_offer.id;
    raise exception 'Ride offer has expired' using errcode = 'P0001';
  end if;

  update public.ride_offers
  set status = 'accepted', responded_at = now()
  where id = v_offer.id;

  update public.ride_offers
  set status = 'withdrawn', responded_at = now()
  where ride_id = p_ride_id and id <> v_offer.id and status = 'pending';

  -- Transaction-local permission for the counter increment. A direct client
  -- update cannot set this flag, so counters remain protected.
  perform set_config('lenzi.driver_counters', 'on', true);

  update public.driver_profiles
  set availability = 'busy',
      accepted_offers = accepted_offers + 1
  where user_id = v_uid;

  update public.rides
  set driver_id = v_uid,
      vehicle_id = v_offer.vehicle_id,
      status = 'accepted',
      accepted_at = now()
  where id = p_ride_id;

  perform private.notify_user(
    v_ride.passenger_id,
    'driver_assigned',
    'Dereva amepatikana',
    'Driver assigned',
    'Dereva wako anakuja. Unaweza kufuatilia safari kwenye LENZI.',
    'Your driver is on the way. Track the ride in LENZI.',
    jsonb_build_object('rideId', p_ride_id, 'driverId', v_uid)
  );

  return public.get_ride_detail(p_ride_id);
end;
$$;

revoke all on function public.accept_ride_offer(uuid) from public, anon;
grant execute on function public.accept_ride_offer(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. complete_ride - allow the counter update
-- ---------------------------------------------------------------------------
create or replace function public.complete_ride(p_ride_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides%rowtype;
  v_rule public.fare_rules%rowtype;
  v_free_wait numeric := private.setting_numeric('pricing.free_waiting_minutes', 3);
  v_wait_minutes numeric := 0;
  v_wait_charge numeric := 0;
  v_final numeric;
  v_commission numeric;
  v_earnings numeric;
  v_breakdown jsonb;
  v_provider public.payment_provider;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.driver_id is distinct from v_uid then
    raise exception 'Ride not found' using errcode = '42501';
  end if;
  if v_ride.status <> 'in_progress' then
    raise exception 'Ride is not in progress' using errcode = 'P0001';
  end if;

  select * into v_rule from public.fare_rules where id = v_ride.fare_rule_id;

  if v_ride.arrived_at is not null and v_ride.started_at is not null then
    v_wait_minutes := greatest(
      0,
      ceil(extract(epoch from (v_ride.started_at - v_ride.arrived_at)) / 60) - v_free_wait
    );
  end if;

  v_wait_charge := round(v_wait_minutes * v_rule.waiting_per_minute);
  v_final := v_ride.estimated_fare + v_wait_charge;
  v_commission := round(v_final * v_rule.commission_rate);
  v_earnings := v_final - v_commission;
  v_breakdown := v_ride.fare_breakdown || jsonb_build_object(
    'waitingMinutes', v_wait_minutes,
    'waitingFare', v_wait_charge,
    'total', v_final,
    'commissionAmount', v_commission,
    'driverEarnings', v_earnings
  );

  update public.rides
  set status = 'completed',
      final_fare = v_final,
      commission_amount = v_commission,
      driver_earnings = v_earnings,
      fare_breakdown = v_breakdown,
      completed_at = now()
  where id = p_ride_id;

  perform set_config('lenzi.driver_counters', 'on', true);

  update public.driver_profiles
  set availability = 'online', total_trips = total_trips + 1
  where user_id = v_uid;

  v_provider := case v_ride.payment_method
    when 'cash' then 'cash'::public.payment_provider
    when 'mpesa' then 'mpesa'::public.payment_provider
    when 'airtel_money' then 'airtel'::public.payment_provider
    when 'mixx_by_yas' then 'mixx'::public.payment_provider
  end;

  insert into public.payments (
    ride_id, payer_id, method, provider, amount, status, idempotency_key
  )
  values (
    p_ride_id, v_ride.passenger_id, v_ride.payment_method, v_provider, v_final, 'pending',
    'ride:' || p_ride_id::text || ':fare'
  )
  on conflict (idempotency_key) do nothing;

  insert into public.driver_earnings (
    driver_id, ride_id, gross_amount, commission_amount, net_amount, status
  )
  values (v_uid, p_ride_id, v_final, v_commission, v_earnings, 'pending')
  on conflict (ride_id) do nothing;

  perform private.notify_user(
    v_ride.passenger_id, 'ride_completed',
    'Umefika salama', 'You have arrived',
    'Safari yako imekamilika. Tafadhali lipa na umpe dereva alama.',
    'Your ride is complete. Please pay and rate your driver.',
    jsonb_build_object('rideId', p_ride_id, 'fare', v_final, 'paymentMethod', v_ride.payment_method)
  );

  return public.get_ride_detail(p_ride_id);
end;
$$;

revoke all on function public.complete_ride(uuid) from public, anon;
grant execute on function public.complete_ride(uuid) to authenticated, service_role;
