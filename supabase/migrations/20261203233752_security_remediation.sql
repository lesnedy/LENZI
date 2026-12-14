-- ===========================================================================
-- LENZI security hardening remediation (Gate 2.6)
-- ===========================================================================
-- Prepared locally on 2026-12-04. NOT APPLIED to LENZI-DEV or Production.
--
-- Scope:
--   1. Fix NULL-unsafe ownership checks in cancel_ride and the five driver
--      lifecycle RPCs. PostgreSQL evaluates `value <> NULL` as NULL, and an
--      IF condition that is NULL does not raise, so an unrelated authenticated
--      caller could bypass the ownership rejection when driver_id is NULL.
--   2. Restrict public.expire_stale_offers() to service_role. It is an
--      internal scheduler/backend task, not a client RPC.
--   3. Remove the incidental `anon` EXECUTE grant that Supabase default
--      privileges attach to every new public function, while preserving the
--      intended authenticated/service_role access and the intentionally
--      anonymous quote_ride path.
--
-- This migration is additive and targeted. It does not alter tables, data,
-- RLS policies, storage, enums or existing migration files.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. cancel_ride
-- ---------------------------------------------------------------------------
-- Authorization must be NULL-safe. A searching ride has driver_id = NULL, so
-- `v_uid <> v_ride.driver_id` is NULL (not true) for an unrelated caller and
-- never raises. IS DISTINCT FROM treats NULL as a value and closes the bypass.
create or replace function public.cancel_ride(p_ride_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides%rowtype;
  v_rule public.fare_rules%rowtype;
  v_fee numeric := 0;
  v_is_owner boolean := private.is_platform_owner(auth.uid());
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then
    raise exception 'Ride not found' using errcode = '42501';
  end if;

  if not v_is_owner
     and v_uid is distinct from v_ride.passenger_id
     and v_uid is distinct from v_ride.driver_id then
    raise exception 'Ride not found' using errcode = '42501';
  end if;

  if v_ride.status in ('completed', 'cancelled', 'no_driver_found') then
    raise exception 'Ride cannot be cancelled in its current state' using errcode = 'P0001';
  end if;

  if v_uid = v_ride.passenger_id and v_ride.status = 'in_progress' then
    raise exception 'Contact support to end an in-progress ride' using errcode = 'P0001';
  end if;

  if v_uid = v_ride.driver_id and v_ride.status = 'in_progress' then
    raise exception 'Contact support to end an in-progress ride' using errcode = 'P0001';
  end if;

  if v_uid = v_ride.passenger_id and v_ride.status = 'driver_arrived' then
    select * into v_rule from public.fare_rules where id = v_ride.fare_rule_id;
    v_fee := coalesce(v_rule.cancellation_fee, 0);
  end if;

  update public.rides
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = v_uid,
      cancellation_reason = nullif(left(trim(coalesce(p_reason, '')), 500), ''),
      cancellation_fee = v_fee
  where id = p_ride_id;

  update public.ride_offers
  set status = 'withdrawn', responded_at = now()
  where ride_id = p_ride_id and status = 'pending';

  if v_ride.driver_id is not null then
    update public.driver_profiles
    set availability = 'online'
    where user_id = v_ride.driver_id;
  end if;

  if v_fee > 0 then
    insert into public.payments (ride_id, payer_id, method, provider, amount, status, idempotency_key)
    values (
      p_ride_id, v_ride.passenger_id, v_ride.payment_method,
      case v_ride.payment_method
        when 'cash' then 'cash'::public.payment_provider
        when 'mpesa' then 'mpesa'::public.payment_provider
        when 'airtel_money' then 'airtel'::public.payment_provider
        when 'mixx_by_yas' then 'mixx'::public.payment_provider
      end,
      v_fee, 'pending', 'ride:' || p_ride_id::text || ':cancellation'
    )
    on conflict (idempotency_key) do nothing;
  end if;

  if (case when v_uid = v_ride.passenger_id then v_ride.driver_id else v_ride.passenger_id end) is not null then
    perform private.notify_user(
      case when v_uid = v_ride.passenger_id then v_ride.driver_id else v_ride.passenger_id end,
      'ride_cancelled',
      'Safari imeghairiwa', 'Ride cancelled',
      'Safari imeghairiwa. Fungua LENZI kuona maelezo.',
      'The ride was cancelled. Open LENZI for details.',
      jsonb_build_object('rideId', p_ride_id, 'cancelledBy', v_uid)
    );
  end if;

  return public.get_ride_detail(p_ride_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Driver lifecycle RPCs
-- ---------------------------------------------------------------------------
-- All five functions now reject a NULL caller explicitly and compare the
-- assigned driver with IS DISTINCT FROM. Existing state-transition rules are
-- unchanged.
create or replace function public.mark_driver_arriving(p_ride_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.driver_id is distinct from v_uid then
    raise exception 'Ride not found' using errcode = '42501';
  end if;
  if v_ride.status <> 'accepted' then
    raise exception 'Ride is not awaiting driver arrival' using errcode = 'P0001';
  end if;

  update public.rides set status = 'driver_arriving' where id = p_ride_id;

  perform private.notify_user(
    v_ride.passenger_id, 'driver_arriving',
    'Dereva anakuja', 'Driver on the way',
    'Dereva wako anaendesha kuelekea mahali ulipo.',
    'Your driver is heading to your pickup point.',
    jsonb_build_object('rideId', p_ride_id)
  );

  return public.get_ride_detail(p_ride_id);
end;
$$;

create or replace function public.mark_driver_arrived(p_ride_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.driver_id is distinct from v_uid then
    raise exception 'Ride not found' using errcode = '42501';
  end if;
  if v_ride.status <> 'driver_arriving' then
    raise exception 'Ride is not in transit to pickup' using errcode = 'P0001';
  end if;

  update public.rides set status = 'driver_arrived', arrived_at = now() where id = p_ride_id;

  perform private.notify_user(
    v_ride.passenger_id, 'driver_arrived',
    'Dereva amefika', 'Driver has arrived',
    'Dereva wako amefika mahali pa kukuchukua.',
    'Your driver has arrived at the pickup point.',
    jsonb_build_object('rideId', p_ride_id)
  );

  return public.get_ride_detail(p_ride_id);
end;
$$;

create or replace function public.start_ride(p_ride_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.driver_id is distinct from v_uid then
    raise exception 'Ride not found' using errcode = '42501';
  end if;
  if v_ride.status <> 'driver_arrived' then
    raise exception 'Passenger pickup has not been confirmed' using errcode = 'P0001';
  end if;

  update public.rides set status = 'in_progress', started_at = now() where id = p_ride_id;

  perform private.notify_user(
    v_ride.passenger_id, 'ride_started',
    'Safari imeanza', 'Ride started',
    'Safari yako imeanza. Fika salama.',
    'Your ride has started. Travel safely.',
    jsonb_build_object('rideId', p_ride_id)
  );

  return public.get_ride_detail(p_ride_id);
end;
$$;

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

create or replace function public.confirm_cash_payment(p_ride_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides%rowtype;
  v_payment public.payments%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_ride from public.rides where id = p_ride_id;
  if not found or v_ride.driver_id is distinct from v_uid then
    raise exception 'Ride not found' using errcode = '42501';
  end if;
  if v_ride.status <> 'completed' then
    raise exception 'Ride is not completed' using errcode = 'P0001';
  end if;
  if v_ride.payment_method <> 'cash' then
    raise exception 'This ride is not a cash payment' using errcode = 'P0001';
  end if;

  select * into v_payment
  from public.payments
  where ride_id = p_ride_id and method = 'cash'
  order by created_at desc limit 1
  for update;

  if not found then
    raise exception 'Payment record not found' using errcode = 'P0001';
  end if;

  if v_payment.status <> 'paid' then
    update public.payments
    set status = 'paid', paid_at = now(), transaction_reference = coalesce(transaction_reference, 'cash:' || p_ride_id::text)
    where id = v_payment.id;

    update public.driver_earnings
    set status = 'available', available_at = now()
    where ride_id = p_ride_id;
  end if;

  return jsonb_build_object('paymentId', v_payment.id, 'status', 'paid');
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. expire_stale_offers: service_role only
-- ---------------------------------------------------------------------------
-- This is an internal scheduled/backend task, not a client RPC. The body is
-- intentionally unchanged so an existing cron/Edge Function that connects with
-- the service role keeps working. Only the client-facing grants are removed.
revoke all on function public.expire_stale_offers() from public, anon, authenticated;
grant execute on function public.expire_stale_offers() to service_role;

-- ---------------------------------------------------------------------------
-- 4. Execution grants for the remaining flagged functions
-- ---------------------------------------------------------------------------
-- Supabase default privileges grant EXECUTE on new public functions to anon,
-- authenticated and service_role. The earlier migrations removed PUBLIC but
-- not the separate anon grant. Explicitly revoke anon here.

-- 4a. quote_ride is the only function intentionally callable before login.
--     The web ride planner quotes fares before authentication by design.
revoke all on function public.quote_ride(uuid, double precision, double precision, double precision, double precision) from public;
grant execute on function public.quote_ride(uuid, double precision, double precision, double precision, double precision) to anon, authenticated, service_role;

-- 4b. Authenticated application RPCs (passenger, driver and read-only).
revoke all on function public.accept_ride_offer(uuid) from public, anon;
grant execute on function public.accept_ride_offer(uuid) to authenticated, service_role;

revoke all on function public.decline_ride_offer(uuid, text) from public, anon;
grant execute on function public.decline_ride_offer(uuid, text) to authenticated, service_role;

revoke all on function public.get_driver_offers() from public, anon;
grant execute on function public.get_driver_offers() to authenticated, service_role;

revoke all on function public.get_driver_summary() from public, anon;
grant execute on function public.get_driver_summary() to authenticated, service_role;

revoke all on function public.get_nearby_driver_counts(double precision, double precision) from public, anon;
grant execute on function public.get_nearby_driver_counts(double precision, double precision) to authenticated, service_role;

revoke all on function public.get_ride_detail(uuid) from public, anon;
grant execute on function public.get_ride_detail(uuid) to authenticated, service_role;

revoke all on function public.rate_ride(uuid, smallint, text, text[]) from public, anon;
grant execute on function public.rate_ride(uuid, smallint, text, text[]) to authenticated, service_role;

revoke all on function public.request_ride(uuid, double precision, double precision, text, double precision, double precision, text, public.payment_method, uuid, text) from public, anon;
grant execute on function public.request_ride(uuid, double precision, double precision, text, double precision, double precision, text, public.payment_method, uuid, text) to authenticated, service_role;

revoke all on function public.set_driver_availability(public.driver_availability) from public, anon;
grant execute on function public.set_driver_availability(public.driver_availability) to authenticated, service_role;

revoke all on function public.set_location_consent(boolean) from public, anon;
grant execute on function public.set_location_consent(boolean) to authenticated, service_role;

revoke all on function public.submit_driver_application() from public, anon;
grant execute on function public.submit_driver_application() to authenticated, service_role;

revoke all on function public.update_driver_location(double precision, double precision, numeric, numeric, numeric) from public, anon;
grant execute on function public.update_driver_location(double precision, double precision, numeric, numeric, numeric) to authenticated, service_role;

-- 4c. Driver lifecycle RPCs recreated above.
revoke all on function public.mark_driver_arriving(uuid) from public, anon;
grant execute on function public.mark_driver_arriving(uuid) to authenticated, service_role;

revoke all on function public.mark_driver_arrived(uuid) from public, anon;
grant execute on function public.mark_driver_arrived(uuid) to authenticated, service_role;

revoke all on function public.start_ride(uuid) from public, anon;
grant execute on function public.start_ride(uuid) to authenticated, service_role;

revoke all on function public.complete_ride(uuid) from public, anon;
grant execute on function public.complete_ride(uuid) to authenticated, service_role;

revoke all on function public.confirm_cash_payment(uuid) from public, anon;
grant execute on function public.confirm_cash_payment(uuid) to authenticated, service_role;

revoke all on function public.cancel_ride(uuid, text) from public, anon;
grant execute on function public.cancel_ride(uuid, text) to authenticated, service_role;

-- 4d. Admin RPCs. Internal private.is_platform_owner() checks remain the
--     authorization boundary; authenticated is required for the owner session.
revoke all on function public.admin_dashboard_metrics() from public, anon;
grant execute on function public.admin_dashboard_metrics() to authenticated, service_role;

revoke all on function public.admin_publish_fare_rule(uuid, uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, integer) from public, anon;
grant execute on function public.admin_publish_fare_rule(uuid, uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, integer) to authenticated, service_role;

revoke all on function public.admin_refund_payment(uuid, numeric, text) from public, anon;
grant execute on function public.admin_refund_payment(uuid, numeric, text) to authenticated, service_role;

revoke all on function public.admin_revenue_series(integer) from public, anon;
grant execute on function public.admin_revenue_series(integer) to authenticated, service_role;

revoke all on function public.admin_review_driver(uuid, text, text) from public, anon;
grant execute on function public.admin_review_driver(uuid, text, text) to authenticated, service_role;

revoke all on function public.admin_review_payout(uuid, text, text, text) from public, anon;
grant execute on function public.admin_review_payout(uuid, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Explicit defense-in-depth: owner bootstrap helper
-- ---------------------------------------------------------------------------
-- 20261203120100_platform_reconciliation.sql redefined
-- private.bootstrap_platform_owner with CREATE OR REPLACE, which preserves the
-- ACLs originally set in 20261125120400_admin.sql:
--   revoke all ... from public, anon, authenticated;
--   grant execute ... to service_role;
-- Restate the revoke explicitly so the protection does not depend on ACL
-- preservation across future replacements. The function is not exposed by
-- PostgREST (only public/graphql_public are exposed), but this keeps the
-- privilege boundary obvious and testable.
revoke all on function private.bootstrap_platform_owner(uuid) from public, anon, authenticated;
grant execute on function private.bootstrap_platform_owner(uuid) to service_role;
