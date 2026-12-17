-- ===========================================================================
-- LENZI - cash payment confirmation and dashboard payment visibility
--
-- STATUS: APPLIED to LENZI-DEV. NOT applied to Production.
--
-- Additive and idempotent:
--   1. confirm_cash_payment() may be called by the ride passenger or the
--      assigned driver, but only after the ride is completed and only for a
--      cash ride. It records the payment amount/paid_at once and makes the
--      matching driver earning available (unless already reversed).
--   2. get_ride_detail() exposes paymentAmount and paymentPaidAt alongside
--      paymentStatus so both parties can confirm settlement after completion.
--   3. admin_dashboard_metrics() exposes confirmed and pending payment totals
--      and counts so the administrator dashboard can show the payment amount.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Passenger or driver confirms cash payment after completion
-- ---------------------------------------------------------------------------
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

  select * into v_ride
  from public.rides
  where id = p_ride_id
  for update;

  if not found
    or (
      v_ride.passenger_id is distinct from v_uid
      and v_ride.driver_id is distinct from v_uid
    )
  then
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
  order by created_at desc
  limit 1
  for update;

  if not found then
    raise exception 'Payment record not found' using errcode = 'P0001';
  end if;

  if v_payment.status in ('refunded', 'partially_refunded') then
    raise exception 'Payment has already been refunded' using errcode = 'P0001';
  end if;

  if v_payment.status <> 'paid' then
    update public.payments
    set status = 'paid',
        paid_at = now(),
        transaction_reference = coalesce(transaction_reference, 'cash:' || p_ride_id::text)
    where id = v_payment.id
    returning * into v_payment;

    update public.driver_earnings
    set status = 'available', available_at = now()
    where ride_id = p_ride_id
      and status <> 'reversed';
  end if;

  return jsonb_build_object(
    'paymentId', v_payment.id,
    'status', v_payment.status,
    'amount', v_payment.amount,
    'paidAt', v_payment.paid_at
  );
end;
$$;

revoke all on function public.confirm_cash_payment(uuid) from public, anon;
grant execute on function public.confirm_cash_payment(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Ride detail includes payment amount and confirmation time
-- ---------------------------------------------------------------------------
create or replace function public.get_ride_detail(p_ride_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides%rowtype;
  v_counterpart jsonb;
  v_driver_location jsonb;
  v_events jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_ride from public.rides where id = p_ride_id;
  if not found then
    raise exception 'Ride not found' using errcode = '42501';
  end if;

  if v_uid <> v_ride.passenger_id
    and v_uid <> coalesce(v_ride.driver_id, '00000000-0000-0000-0000-000000000000'::uuid)
    and not private.is_platform_owner(v_uid)
  then
    raise exception 'Ride not found' using errcode = '42501';
  end if;

  if v_uid = v_ride.passenger_id then
    select jsonb_build_object(
      'role', 'driver',
      'id', p.id,
      'fullName', p.full_name,
      'avatarUrl', p.avatar_url,
      'phone', p.phone,
      'rating', dp.rating,
      'totalTrips', dp.total_trips,
      'vehicle', case when v.id is null then null else jsonb_build_object(
        'id', v.id, 'category', v.category, 'make', v.make, 'model', v.model,
        'color', v.color, 'plateNumber', v.plate_number
      ) end
    )
    into v_counterpart
    from public.profiles p
    join public.driver_profiles dp on dp.user_id = p.id
    left join public.vehicles v on v.id = v_ride.vehicle_id
    where p.id = v_ride.driver_id;
  else
    select jsonb_build_object(
      'role', 'passenger',
      'id', p.id,
      'fullName', p.full_name,
      'avatarUrl', p.avatar_url,
      'phone', p.phone
    )
    into v_counterpart
    from public.profiles p
    where p.id = v_ride.passenger_id;
  end if;

  if v_uid = v_ride.passenger_id
    and v_ride.driver_id is not null
    and v_ride.status in ('accepted', 'driver_arriving', 'driver_arrived', 'in_progress')
  then
    select jsonb_build_object(
      'lat', extensions.ST_Y(dl.location::extensions.geometry),
      'lng', extensions.ST_X(dl.location::extensions.geometry),
      'heading', dl.heading,
      'recordedAt', dl.recorded_at
    )
    into v_driver_location
    from public.driver_locations dl
    where dl.driver_id = v_ride.driver_id;
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'eventType', e.event_type,
      'fromStatus', e.from_status,
      'toStatus', e.to_status,
      'createdAt', e.created_at
    ) order by e.created_at
  ), '[]'::jsonb)
  into v_events
  from public.ride_events e
  where e.ride_id = p_ride_id;

  return jsonb_build_object(
    'id', v_ride.id,
    'status', v_ride.status,
    'passengerId', v_ride.passenger_id,
    'driverId', v_ride.driver_id,
    'vehicleId', v_ride.vehicle_id,
    'serviceTypeId', v_ride.service_type_id,
    'operatingAreaId', v_ride.operating_area_id,
    'pickup', jsonb_build_object(
      'lat', extensions.ST_Y(v_ride.pickup::extensions.geometry),
      'lng', extensions.ST_X(v_ride.pickup::extensions.geometry),
      'address', v_ride.pickup_address
    ),
    'dropoff', jsonb_build_object(
      'lat', extensions.ST_Y(v_ride.dropoff::extensions.geometry),
      'lng', extensions.ST_X(v_ride.dropoff::extensions.geometry),
      'address', v_ride.dropoff_address
    ),
    'estimatedDistanceKm', v_ride.estimated_distance_km,
    'estimatedDurationMinutes', v_ride.estimated_duration_min,
    'estimateSource', v_ride.estimate_source,
    'fareBreakdown', v_ride.fare_breakdown,
    'estimatedFare', v_ride.estimated_fare,
    'finalFare', v_ride.final_fare,
    'currency', v_ride.currency,
    'paymentMethod', v_ride.payment_method,
    'paymentStatus', (
      select pm.status from public.payments pm
      where pm.ride_id = v_ride.id
      order by pm.created_at desc limit 1
    ),
    'paymentAmount', (
      select pm.amount from public.payments pm
      where pm.ride_id = v_ride.id
      order by pm.created_at desc limit 1
    ),
    'paymentPaidAt', (
      select pm.paid_at from public.payments pm
      where pm.ride_id = v_ride.id
      order by pm.created_at desc limit 1
    ),
    'requestedAt', v_ride.requested_at,
    'acceptedAt', v_ride.accepted_at,
    'arrivedAt', v_ride.arrived_at,
    'startedAt', v_ride.started_at,
    'completedAt', v_ride.completed_at,
    'cancelledAt', v_ride.cancelled_at,
    'cancellationFee', v_ride.cancellation_fee,
    'counterpart', v_counterpart,
    'driverLocation', v_driver_location,
    'events', v_events
  );
end;
$$;

revoke all on function public.get_ride_detail(uuid) from public, anon;
grant execute on function public.get_ride_detail(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Admin metrics include confirmed and pending payment totals
-- ---------------------------------------------------------------------------
create or replace function public.admin_dashboard_metrics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  if not private.is_platform_owner(auth.uid()) then
    raise exception 'Owner access required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'totalPassengers', (select count(*) from public.profiles where role = 'passenger'),
    'totalDrivers', (select count(*) from public.profiles where role = 'driver'),
    'pendingDrivers', (select count(*) from public.driver_profiles where approval_status = 'pending'),
    'approvedDrivers', (select count(*) from public.driver_profiles where approval_status = 'approved'),
    'onlineDrivers', (select count(*) from public.driver_profiles where availability in ('online', 'busy') and approval_status = 'approved'),
    'activeRides', (select count(*) from public.rides where status in ('requested', 'searching', 'accepted', 'driver_arriving', 'driver_arrived', 'in_progress')),
    'completedRides', (select count(*) from public.rides where status = 'completed'),
    'cancelledRides', (select count(*) from public.rides where status = 'cancelled'),
    'grossBookingValue', coalesce((select sum(final_fare) from public.rides where status = 'completed'), 0),
    'platformRevenue', coalesce((select sum(commission_amount) from public.rides where status = 'completed'), 0),
    'driverEarnings', coalesce((
      select sum(net_amount - reversed_amount) from public.driver_earnings
      where status in ('pending', 'available', 'paid')
    ), 0),
    'confirmedPaymentAmount', coalesce((
      select sum(amount - refunded_amount) from public.payments
      where status in ('paid', 'partially_refunded')
    ), 0),
    'confirmedPaymentsCount', (
      select count(*) from public.payments
      where status in ('paid', 'partially_refunded')
    ),
    'pendingPaymentAmount', coalesce((
      select sum(amount) from public.payments
      where status in ('pending', 'processing')
    ), 0),
    'pendingPaymentsCount', (
      select count(*) from public.payments
      where status in ('pending', 'processing')
    ),
    'pendingPayouts', coalesce((select sum(amount) from public.payouts where status in ('requested', 'processing')), 0)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_dashboard_metrics() from public, anon;
grant execute on function public.admin_dashboard_metrics() to authenticated, service_role;
