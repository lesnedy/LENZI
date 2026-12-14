-- ===========================================================================
-- LENZI - distance-based Chunya fare (TZS 2,000 per estimated km)
-- ---------------------------------------------------------------------------
-- There were no fare_rules rows in LENZI-DEV, so quote_ride always raised
-- "Fare is not configured for this service in Chunya mjini".
--
-- This migration seeds one active rule per Chunya service type:
--   base_fare      = 0
--   per_km         = 2000
--   per_minute     = 0
--   minimum_fare   = 2000   (the 1 km rate, also the floor)
--   commission     = 0.15   (unchanged platform default)
--
-- The rule uses the existing quote_ride distance, which is the haversine
-- distance multiplied by pricing.road_factor (1.35). That means the displayed
-- distance and the charged distance are the same "estimated km".
--
-- Idempotent: a re-run keeps an already-correct active rule, closes a stale
-- active rule, then inserts the next version. No rides or earnings are touched.
-- ===========================================================================

do $$
declare
  v_area public.operating_areas%rowtype;
  v_service public.service_types%rowtype;
  v_version integer;
begin
  select * into v_area
  from public.operating_areas
  where name = 'Chunya mjini'
    and active
  order by created_at
  limit 1;

  if v_area.id is null then
    raise exception 'Chunya mjini operating area is missing; fare rules were not seeded';
  end if;

  for v_service in
    select * from public.service_types
    where code in ('boda_boda', 'bajaji', 'car')
      and active
    order by code
  loop
    select coalesce(max(version), 0) + 1 into v_version
    from public.fare_rules
    where service_type_id = v_service.id
      and operating_area_id = v_area.id;

    update public.fare_rules
    set active = false,
        effective_to = now()
    where service_type_id = v_service.id
      and operating_area_id = v_area.id
      and active
      and effective_to is null
      and (
        per_km <> 2000
        or base_fare <> 0
        or per_minute <> 0
        or minimum_fare <> 2000
      );

    if not exists (
      select 1
      from public.fare_rules
      where service_type_id = v_service.id
        and operating_area_id = v_area.id
        and active
        and effective_to is null
    ) then
      insert into public.fare_rules (
        service_type_id,
        operating_area_id,
        currency,
        base_fare,
        per_km,
        per_minute,
        minimum_fare,
        waiting_per_minute,
        cancellation_fee,
        commission_rate,
        rounding_increment,
        version,
        effective_from,
        active
      ) values (
        v_service.id,
        v_area.id,
        'TZS',
        0,
        2000,
        0,
        2000,
        0,
        0,
        0.15,
        50,
        v_version,
        now(),
        true
      );
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Expose the rate in the quote so the app can show "TZS 2,000 / km".
-- The body is identical to the applied quote_ride except for the two extra
-- fareBreakdown keys. Signature, security and grants are unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.quote_ride(
  p_service_type_id uuid,
  p_pickup_lat double precision,
  p_pickup_lng double precision,
  p_dropoff_lat double precision,
  p_dropoff_lng double precision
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
  v_road_factor numeric := private.setting_numeric('pricing.road_factor', 1.35);
  v_avg_speed numeric := private.setting_numeric('pricing.average_speed_kmh', 28);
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

  select * into v_service
  from public.service_types
  where id = p_service_type_id and active;

  if not found then
    raise exception 'Service type is not available' using errcode = 'P0001';
  end if;

  v_pickup := extensions.ST_SetSRID(extensions.ST_MakePoint(p_pickup_lng, p_pickup_lat), 4326)::extensions.geography;
  v_dropoff := extensions.ST_SetSRID(extensions.ST_MakePoint(p_dropoff_lng, p_dropoff_lat), 4326)::extensions.geography;

  select * into v_area
  from public.operating_areas oa
  where oa.active
    and (
      (oa.boundary is not null and extensions.ST_Contains(oa.boundary, v_pickup))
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

  v_distance := round((extensions.ST_Distance(v_pickup, v_dropoff) / 1000.0) * v_road_factor, 2);
  v_duration := greatest(1, ceil((v_distance / greatest(v_avg_speed, 5)) * 60)::integer);

  if v_distance > 500 then
    raise exception 'Journey distance is outside the supported range' using errcode = '22023';
  end if;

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
    'estimateSource', 'server_haversine_fallback',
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

revoke all on function public.quote_ride(uuid, double precision, double precision, double precision, double precision) from public;
grant execute on function public.quote_ride(uuid, double precision, double precision, double precision, double precision) to anon, authenticated, service_role;
