-- ===========================================================================
-- LENZI - price rides from routed road distance, not straight-line displacement
-- ---------------------------------------------------------------------------
-- Until now quote_ride multiplied the straight-line (haversine) distance by a
-- flat 1.35 "road factor" to approximate how far the car actually drives. On a
-- Chunya trip that estimate was off by a wide margin (3.9 km straight-line
-- versus 7.3 km of road), so fares under-charged long, winding routes.
--
-- The fare engine now takes the routed distance and duration from a routing
-- service and prices from those numbers. Displacement is kept only as a
-- sanity check: a routed distance below the straight line, or above
-- `pricing.max_road_factor` times it (default 4.0), is rejected as tampered or
-- broken. The maximum supported journey stays 500 km.
--
--   * quote_ride(service, pickup, dropoff, route_km, route_min): now requires
--     the routed numbers and reports `estimateSource = 'routed_road_distance'`.
--   * request_ride(...) forwards the routed numbers to quote_ride, so the
--     authoritative booking quote uses the same road distance.
--   * Both old signatures are dropped first so PostgREST resolves only one
--     overload.
--
-- Versioned and idempotent; no rides, payments or earnings are touched.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. quote_ride - routed distance is required.
-- ---------------------------------------------------------------------------
drop function if exists public.quote_ride(
  uuid, double precision, double precision, double precision, double precision
);

create or replace function public.quote_ride(
  p_service_type_id uuid,
  p_pickup_lat double precision,
  p_pickup_lng double precision,
  p_dropoff_lat double precision,
  p_dropoff_lng double precision,
  p_route_distance_km numeric,
  p_route_duration_min numeric
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_pickup extensions.geography;
  v_dropoff extensions.geography;
  v_area public.operating_areas%rowtype;
  v_rule public.fare_rules%rowtype;
  v_service public.service_types%rowtype;
  v_max_road_factor numeric := private.setting_numeric('pricing.max_road_factor', 4.0);
  v_avg_speed numeric := private.setting_numeric('pricing.average_speed_kmh', 28);
  v_straight numeric;
  v_distance numeric;
  v_duration integer;
  v_base numeric;
  v_distance_fare numeric;
  v_time_fare numeric;
  v_subtotal numeric;
  v_before_discount numeric;
  v_total numeric;
  v_commission numeric;
  v_minimum_applied boolean;
begin
  if p_pickup_lat is null or p_pickup_lng is null or p_dropoff_lat is null or p_dropoff_lng is null then
    raise exception 'Pickup and dropoff coordinates are required' using errcode = '22023';
  end if;

  if p_pickup_lat not between -90 and 90 or p_dropoff_lat not between -90 and 90
    or p_pickup_lng not between -180 and 180 or p_dropoff_lng not between -180 and 180 then
    raise exception 'Invalid coordinates' using errcode = '22023';
  end if;

  if p_route_distance_km is null or p_route_distance_km <= 0 then
    raise exception 'Routed road distance is required' using errcode = '22023';
  end if;

  if p_route_distance_km > 500 then
    raise exception 'Journey distance is outside the supported range' using errcode = '22023';
  end if;

  select * into v_service
  from public.service_types
  where id = p_service_type_id and active;

  if not found then
    raise exception 'Service type is not available' using errcode = 'P0001';
  end if;

  v_pickup := extensions.ST_SetSRID(extensions.ST_MakePoint(p_pickup_lng, p_pickup_lat), 4326)::extensions.geography;
  v_dropoff := extensions.ST_SetSRID(extensions.ST_MakePoint(p_dropoff_lng, p_dropoff_lat), 4326)::extensions.geography;

  -- Straight-line distance is no longer priced; it only bounds the routed
  -- distance so a forged request cannot book a long trip at a token fare.
  v_straight := (extensions.ST_Distance(v_pickup, v_dropoff) / 1000.0)::numeric;
  if v_straight >= 0.2 and (
    p_route_distance_km < v_straight * 0.98
    or p_route_distance_km > v_straight * greatest(v_max_road_factor, 1.0)
  ) then
    raise exception 'Routed distance is not consistent with the pickup and dropoff' using errcode = '22023';
  end if;

  select * into v_area
  from public.operating_areas oa
  where oa.active
    and (
      (oa.boundary is not null and extensions.ST_Covers(oa.boundary, v_pickup))
      or extensions.ST_DWithin(oa.center, v_pickup, oa.radius_m)
    )
  order by extensions.ST_Distance(oa.center, v_pickup)
  limit 1;

  if not found then
    raise exception 'LENZI is not yet available at this pickup location' using errcode = 'P0001';
  end if;

  select * into v_rule
  from public.fare_rules fr
  where fr.service_type_id = p_service_type_id
    and fr.operating_area_id = v_area.id
    and fr.active
    and fr.effective_from <= now()
    and (fr.effective_to is null or fr.effective_to > now())
  order by fr.version desc
  limit 1;

  if not found then
    raise exception 'Fare is not configured for this service in %', v_area.name using errcode = 'P0001';
  end if;

  v_distance := round(p_route_distance_km, 2);
  v_duration := case
    when p_route_duration_min is not null and p_route_duration_min > 0
      then greatest(1, least(1440, round(p_route_duration_min)::integer))
    else greatest(1, ceil((v_distance / greatest(v_avg_speed, 5)) * 60)::integer)
  end;

  v_base := round(v_rule.base_fare);
  v_distance_fare := round(v_distance * v_rule.per_km);
  v_time_fare := round(v_duration * v_rule.per_minute);
  v_subtotal := v_base + v_distance_fare + v_time_fare;
  v_minimum_applied := v_subtotal < v_rule.minimum_fare;
  v_before_discount := greatest(v_subtotal, v_rule.minimum_fare);
  v_total := ceil(v_before_discount / v_rule.rounding_increment) * v_rule.rounding_increment;
  v_commission := round(v_total * v_rule.commission_rate);

  return jsonb_build_object(
    'serviceTypeId', v_service.id,
    'serviceCode', v_service.code,
    'operatingAreaId', v_area.id,
    'fareRuleId', v_rule.id,
    'distanceKm', v_distance,
    'durationMinutes', v_duration,
    'estimateSource', 'routed_road_distance',
    'currency', 'TZS',
    'fareBreakdown', jsonb_build_object(
      'currency', 'TZS',
      'baseFare', v_base,
      'perKm', v_rule.per_km,
      'minimumFare', v_rule.minimum_fare,
      'distanceFare', v_distance_fare,
      'timeFare', v_time_fare,
      'waitingFare', 0,
      'waitingMinutes', 0,
      'subtotal', v_subtotal,
      'discount', 0,
      'total', v_total,
      'minimumApplied', v_minimum_applied,
      'commissionRate', v_rule.commission_rate,
      'commissionAmount', v_commission,
      'driverEarnings', v_total - v_commission,
      'ruleId', v_rule.id,
      'ruleVersion', v_rule.version
    ),
    'total', v_total
  );
end;
$$;

revoke all on function public.quote_ride(
  uuid, double precision, double precision, double precision, double precision,
  numeric, numeric
) from public;
grant execute on function public.quote_ride(
  uuid, double precision, double precision, double precision, double precision,
  numeric, numeric
) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. request_ride - forward the routed numbers to the fare engine.
-- ---------------------------------------------------------------------------
drop function if exists public.request_ride(
  uuid, double precision, double precision, text,
  double precision, double precision, text,
  public.payment_method, uuid, text, uuid
);

create or replace function public.request_ride(
  p_service_type_id uuid,
  p_pickup_lat double precision,
  p_pickup_lng double precision,
  p_pickup_address text,
  p_dropoff_lat double precision,
  p_dropoff_lng double precision,
  p_dropoff_address text,
  p_route_distance_km numeric,
  p_route_duration_min numeric,
  p_payment_method public.payment_method default 'cash',
  p_client_request_id uuid default null,
  p_promotion_code text default null,
  p_preferred_driver_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_existing public.rides%rowtype;
  v_quote jsonb;
  v_breakdown jsonb;
  v_promotion public.promotions%rowtype;
  v_discount numeric := 0;
  v_total numeric;
  v_commission numeric;
  v_ride public.rides%rowtype;
  v_client_id uuid := coalesce(p_client_request_id, extensions.gen_random_uuid());
  v_offer_count integer;
  v_code public.vehicle_category;
  v_pickup extensions.geography;
  v_dropoff extensions.geography;
  v_radius_m numeric := private.setting_numeric('matching.radius_km', 7) * 1000;
  v_ttl integer := greatest(
    15,
    least(180, private.setting_numeric('matching.offer_ttl_seconds', 45)::integer)
  );
  v_max_age_seconds integer := greatest(
    60,
    private.setting_numeric('matching.location_max_age_seconds', 600)::integer
  );
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.status <> 'active' then
    raise exception 'Account is not active' using errcode = '42501';
  end if;

  select * into v_existing
  from public.rides
  where passenger_id = v_uid and client_request_id = v_client_id;

  if found then
    return public.get_ride_detail(v_existing.id);
  end if;

  if exists (
    select 1 from public.rides
    where passenger_id = v_uid
      and status in ('requested', 'searching', 'accepted', 'driver_arriving', 'driver_arrived', 'in_progress')
  ) then
    raise exception 'You already have an active ride' using errcode = 'P0001';
  end if;

  v_quote := public.quote_ride(
    p_service_type_id,
    p_pickup_lat,
    p_pickup_lng,
    p_dropoff_lat,
    p_dropoff_lng,
    p_route_distance_km,
    p_route_duration_min
  );
  v_total := (v_quote ->> 'total')::numeric;
  v_breakdown := v_quote -> 'fareBreakdown';

  if p_promotion_code is not null and trim(p_promotion_code) <> '' then
    select * into v_promotion
    from public.promotions
    where code = upper(trim(p_promotion_code))
      and active
      and starts_at <= now()
      and (ends_at is null or ends_at > now())
    for update;

    if not found then
      raise exception 'Promotion code is not valid' using errcode = 'P0001';
    end if;

    if v_promotion.service_type_id is not null and v_promotion.service_type_id <> p_service_type_id then
      raise exception 'Promotion does not apply to this service' using errcode = 'P0001';
    end if;

    if v_promotion.operating_area_id is not null and v_promotion.operating_area_id <> (v_quote ->> 'operatingAreaId')::uuid then
      raise exception 'Promotion does not apply to this area' using errcode = 'P0001';
    end if;

    if v_promotion.usage_limit is not null and v_promotion.used_count >= v_promotion.usage_limit then
      raise exception 'Promotion has reached its usage limit' using errcode = 'P0001';
    end if;

    if (
      select count(*) from public.promotion_redemptions pr
      where pr.promotion_id = v_promotion.id and pr.user_id = v_uid
    ) >= v_promotion.per_user_limit then
      raise exception 'Promotion has already been used' using errcode = 'P0001';
    end if;

    if v_total >= v_promotion.minimum_fare then
      v_discount := case
        when v_promotion.discount_type = 'percentage'
          then least(
            floor(v_total * v_promotion.discount_value / 100),
            coalesce(v_promotion.max_discount, v_total)
          )
        else least(v_promotion.discount_value, v_total)
      end;
    end if;
  end if;

  v_discount := greatest(0, least(v_discount, v_total));
  v_total := v_total - v_discount;
  v_commission := round(v_total * (v_breakdown ->> 'commissionRate')::numeric);
  v_breakdown := v_breakdown || jsonb_build_object(
    'discount', v_discount,
    'total', v_total,
    'commissionAmount', v_commission,
    'driverEarnings', v_total - v_commission
  );

  v_pickup := extensions.ST_SetSRID(
    extensions.ST_MakePoint(p_pickup_lng, p_pickup_lat),
    4326
  )::extensions.geography;
  v_dropoff := extensions.ST_SetSRID(
    extensions.ST_MakePoint(p_dropoff_lng, p_dropoff_lat),
    4326
  )::extensions.geography;

  -- A chosen driver must still be approved, online, fresh and idle for this
  -- service; otherwise fail before creating an orphan ride.
  if p_preferred_driver_id is not null then
    select st.code into v_code
    from public.service_types st
    where st.id = p_service_type_id and st.active;

    if v_code is null then
      raise exception 'Unknown service type' using errcode = '22023';
    end if;

    if not exists (
      select 1
      from public.driver_profiles dp
      join public.profiles p on p.id = dp.user_id and p.status = 'active'
      join lateral (
        select v.id
        from public.vehicles v
        where v.driver_id = dp.user_id
          and v.category = v_code
          and v.active
          and v.verification_status = 'approved'
        order by v.created_at asc
        limit 1
      ) veh on true
      where dp.user_id = p_preferred_driver_id
        and dp.approval_status = 'approved'
        and dp.availability = 'online'
        and dp.current_location is not null
        and dp.location_updated_at > now() - make_interval(secs => v_max_age_seconds)
        and extensions.ST_DWithin(dp.current_location, v_pickup, v_radius_m)
        and not exists (
          select 1 from public.rides active_ride
          where active_ride.driver_id = dp.user_id
            and active_ride.status in ('accepted', 'driver_arriving', 'driver_arrived', 'in_progress')
        )
    ) then
      raise exception 'Selected driver is no longer available' using errcode = 'P0001';
    end if;
  end if;

  insert into public.rides (
    client_request_id, passenger_id, service_type_id, operating_area_id, fare_rule_id,
    status, pickup, pickup_address, dropoff, dropoff_address,
    estimated_distance_km, estimated_duration_min, estimate_source,
    fare_breakdown, estimated_fare, payment_method, promotion_id, discount_amount
  )
  values (
    v_client_id, v_uid, p_service_type_id,
    (v_quote ->> 'operatingAreaId')::uuid,
    (v_quote ->> 'fareRuleId')::uuid,
    'searching',
    v_pickup,
    trim(p_pickup_address),
    v_dropoff,
    trim(p_dropoff_address),
    (v_quote ->> 'distanceKm')::numeric,
    (v_quote ->> 'durationMinutes')::integer,
    v_quote ->> 'estimateSource',
    v_breakdown,
    v_total,
    p_payment_method,
    v_promotion.id,
    v_discount
  )
  returning * into v_ride;

  if v_promotion.id is not null and v_discount > 0 then
    insert into public.promotion_redemptions (promotion_id, user_id, ride_id, discount_amount)
    values (v_promotion.id, v_uid, v_ride.id, v_discount);

    update public.promotions
    set used_count = used_count + 1
    where id = v_promotion.id;
  end if;

  perform private.notify_user(
    v_uid,
    'ride_searching',
    'Tunatafuta dereva',
    'Finding your driver',
    'Tunawasiliana na madereva waliokaribu. Tafadhali subiri.',
    'We are contacting nearby drivers. Please wait.',
    jsonb_build_object('rideId', v_ride.id)
  );

  if p_preferred_driver_id is not null then
    insert into public.ride_offers (ride_id, driver_id, vehicle_id, expires_at)
    select
      v_ride.id,
      dp.user_id,
      veh.id,
      now() + make_interval(secs => v_ttl)
    from public.driver_profiles dp
    join lateral (
      select v.id
      from public.vehicles v
      where v.driver_id = dp.user_id
        and v.category = v_code
        and v.active
        and v.verification_status = 'approved'
      order by v.created_at asc
      limit 1
    ) veh on true
    where dp.user_id = p_preferred_driver_id
    on conflict (ride_id, driver_id) do nothing;

    if found then
      v_offer_count := 1;

      update public.driver_profiles
      set total_offers = total_offers + 1
      where user_id = p_preferred_driver_id;

      perform private.notify_user(
        p_preferred_driver_id,
        'ride_offer',
        'Safari mpya karibu nawe',
        'New ride nearby',
        'Abiria amekuchagua kwa safari hii. Fungua LENZI kuona maelezo.',
        'A passenger selected you for this ride. Open LENZI to view the details.',
        jsonb_build_object('rideId', v_ride.id, 'expiresInSeconds', v_ttl)
      );
    else
      v_offer_count := 0;
    end if;
  else
    v_offer_count := private.dispatch_ride(v_ride.id);
  end if;

  if v_offer_count = 0 then
    update public.rides
    set status = 'no_driver_found'
    where id = v_ride.id and status = 'searching';

    perform private.notify_user(
      v_uid,
      'no_driver_found',
      'Hakuna dereva aliyepatikana',
      'No driver found',
      'Hatukuweza kupata dereva karibu. Tafadhali jaribu tena baadaye.',
      'We could not find a nearby driver. Please try again shortly.',
      jsonb_build_object('rideId', v_ride.id)
    );
  end if;

  return public.get_ride_detail(v_ride.id);
end;
$$;

revoke all on function public.request_ride(
  uuid, double precision, double precision, text,
  double precision, double precision, text,
  numeric, numeric,
  public.payment_method, uuid, text, uuid
) from public, anon;
grant execute on function public.request_ride(
  uuid, double precision, double precision, text,
  double precision, double precision, text,
  numeric, numeric,
  public.payment_method, uuid, text, uuid
) to authenticated, service_role;
