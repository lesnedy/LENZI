-- ===========================================================================
-- LENZI - nearby drivers, preferred-driver booking and live tracking
-- ---------------------------------------------------------------------------
-- Adds the passenger-facing pieces of the matching flow:
--
--   1. public.get_nearby_drivers(lat, lng, service_type): a sanitised list of
--      approved, online drivers within the matching radius for one service.
--      Coordinates are rounded to three decimals (~110 m) and phone numbers
--      are never exposed, so a passenger can see who is around without
--      learning a driver's exact position or contact details.
--   2. request_ride(..., preferred_driver_id): when the passenger picks a
--      driver, only that driver receives the offer first. If they decline or
--      the offer expires, the normal nearby dispatch takes over.
--   3. get_ride_detail() now includes the vehicle category so the passenger
--      map can draw the approaching vehicle with the right icon.
--   4. Approval now also approves the driver's pending documents, so the
--      admin checklist matches the decision.
--
-- Location freshness: a driver only appears as nearby when their location was
-- updated within matching.location_max_age_seconds (default 600 s). A driver
-- who closed the app therefore stops attracting offers.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Nearby drivers for the ride planner
-- ---------------------------------------------------------------------------
create or replace function public.get_nearby_drivers(
  p_lat double precision,
  p_lng double precision,
  p_service_type_id uuid
)
returns table (
  driver_id uuid,
  display_name text,
  vehicle_id uuid,
  category public.vehicle_category,
  make text,
  model text,
  color text,
  plate_number text,
  rating numeric,
  total_trips integer,
  distance_km numeric,
  eta_minutes integer,
  lat double precision,
  lng double precision
)
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_point extensions.geography;
  v_code public.vehicle_category;
  v_radius_m numeric := private.setting_numeric('matching.radius_km', 7) * 1000;
  v_road_factor numeric := greatest(1, private.setting_numeric('pricing.road_factor', 1.35));
  v_speed_kmh numeric := greatest(5, private.setting_numeric('pricing.average_speed_kmh', 28));
  v_max_age_seconds integer := greatest(
    60,
    private.setting_numeric('matching.location_max_age_seconds', 600)::integer
  );
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_lat is null or p_lng is null
    or p_lat not between -90 and 90
    or p_lng not between -180 and 180
  then
    raise exception 'Invalid coordinates' using errcode = '22023';
  end if;

  select st.code into v_code
  from public.service_types st
  where st.id = p_service_type_id and st.active;

  if v_code is null then
    raise exception 'Unknown service type' using errcode = '22023';
  end if;

  v_point := extensions.ST_SetSRID(
    extensions.ST_MakePoint(p_lng, p_lat),
    4326
  )::extensions.geography;

  return query
  select
    dp.user_id,
    split_part(coalesce(nullif(trim(p.full_name), ''), 'LENZI driver'), ' ', 1),
    veh.id,
    veh.category,
    veh.make,
    veh.model,
    veh.color,
    veh.plate_number,
    dp.rating,
    dp.total_trips,
    round(
      (extensions.ST_Distance(dp.current_location, v_point) / 1000)::numeric,
      2
    ) as distance_km,
    greatest(
      1,
      ceil(
        (extensions.ST_Distance(dp.current_location, v_point) / 1000)
        * v_road_factor / v_speed_kmh * 60
      )
    )::integer as eta_minutes,
    round(
      extensions.ST_Y(dp.current_location::extensions.geometry)::numeric,
      3
    )::double precision as lat,
    round(
      extensions.ST_X(dp.current_location::extensions.geometry)::numeric,
      3
    )::double precision as lng
  from public.driver_profiles dp
  join public.profiles p
    on p.id = dp.user_id and p.status = 'active'
  join lateral (
    select v.id, v.category, v.make, v.model, v.color, v.plate_number
    from public.vehicles v
    where v.driver_id = dp.user_id
      and v.category = v_code
      and v.active
      and v.verification_status = 'approved'
    order by v.created_at asc
    limit 1
  ) veh on true
  where dp.approval_status = 'approved'
    and dp.availability = 'online'
    and dp.current_location is not null
    and dp.location_updated_at > now() - make_interval(secs => v_max_age_seconds)
    and extensions.ST_DWithin(dp.current_location, v_point, v_radius_m)
    and not exists (
      select 1 from public.rides r
      where r.driver_id = dp.user_id
        and r.status in ('accepted', 'driver_arriving', 'driver_arrived', 'in_progress')
    )
  order by
    extensions.ST_Distance(dp.current_location, v_point) asc,
    dp.rating desc nulls last,
    dp.total_trips desc
  limit 10;
end;
$$;

revoke all on function public.get_nearby_drivers(double precision, double precision, uuid) from public, anon;
grant execute on function public.get_nearby_drivers(double precision, double precision, uuid) to authenticated, service_role;

comment on function public.get_nearby_drivers(double precision, double precision, uuid) is
  'Approved, online drivers near a pickup point. Rounds coordinates and never exposes contact details.';

-- ---------------------------------------------------------------------------
-- Counts should follow the same freshness rule as the nearby list.
-- ---------------------------------------------------------------------------
create or replace function public.get_nearby_driver_counts(
  p_lat double precision,
  p_lng double precision
)
returns table (category public.vehicle_category, available_drivers bigint)
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_point extensions.geography;
  v_radius_m numeric := private.setting_numeric('matching.radius_km', 7) * 1000;
  v_max_age_seconds integer := greatest(
    60,
    private.setting_numeric('matching.location_max_age_seconds', 600)::integer
  );
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;

  return query
  select v.category, count(distinct dp.user_id)
  from public.driver_profiles dp
  join public.vehicles v on v.driver_id = dp.user_id
    and v.active and v.verification_status = 'approved'
  where dp.approval_status = 'approved'
    and dp.availability = 'online'
    and dp.current_location is not null
    and dp.location_updated_at > now() - make_interval(secs => v_max_age_seconds)
    and extensions.ST_DWithin(dp.current_location, v_point, v_radius_m)
    and not exists (
      select 1 from public.rides r
      where r.driver_id = dp.user_id
        and r.status in ('accepted', 'driver_arriving', 'driver_arrived', 'in_progress')
    )
  group by v.category;
end;
$$;

revoke all on function public.get_nearby_driver_counts(double precision, double precision) from public, anon;
grant execute on function public.get_nearby_driver_counts(double precision, double precision) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- request_ride gains an optional preferred driver.
-- The old 10-argument signature is dropped first so PostgREST resolves only
-- one function; the new parameter has a default, so existing callers keep
-- working unchanged.
-- ---------------------------------------------------------------------------
drop function if exists public.request_ride(
  uuid, double precision, double precision, text,
  double precision, double precision, text,
  public.payment_method, uuid, text
);

create or replace function public.request_ride(
  p_service_type_id uuid,
  p_pickup_lat double precision,
  p_pickup_lng double precision,
  p_pickup_address text,
  p_dropoff_lat double precision,
  p_dropoff_lng double precision,
  p_dropoff_address text,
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
    p_service_type_id, p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng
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
  public.payment_method, uuid, text, uuid
) from public, anon;
grant execute on function public.request_ride(
  uuid, double precision, double precision, text,
  double precision, double precision, text,
  public.payment_method, uuid, text, uuid
) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Expose the vehicle category to the passenger's live map.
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

-- ---------------------------------------------------------------------------
-- Approving a driver also approves the documents they submitted.
-- ---------------------------------------------------------------------------
create or replace function private.approve_driver_documents_on_approval()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.approval_status = 'approved'
    and old.approval_status is distinct from 'approved'
  then
    update public.driver_documents
    set status = 'approved',
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where driver_id = new.user_id
      and status = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists approve_driver_documents_on_approval on public.driver_profiles;
create trigger approve_driver_documents_on_approval
  after update of approval_status on public.driver_profiles
  for each row execute function private.approve_driver_documents_on_approval();

revoke all on function private.approve_driver_documents_on_approval() from public, anon, authenticated;
grant execute on function private.approve_driver_documents_on_approval() to service_role;
