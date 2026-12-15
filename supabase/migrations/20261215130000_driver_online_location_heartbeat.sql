-- ===========================================================================
-- LENZI - going online is atomic with a usable location, plus a heartbeat
-- ---------------------------------------------------------------------------
-- Matching only considers drivers whose location is under ten minutes old, but
-- `set_driver_availability('online')` never required a location. A driver could
-- therefore appear "online" and receive nothing, and the console could not
-- upload a fresh position before switching because
-- `update_driver_location()` refuses to run while the driver is offline.
--
--   * go_online(lat, lng, ...) validates the same preconditions as
--     set_driver_availability('online'), stores the device position and turns
--     availability on in one transaction. When the browser has no position it
--     reuses a recent last-known location and reports source = 'last_known';
--     if there is none, it fails and the driver stays offline.
--   * refresh_driver_location() is a heartbeat for the console: while online it
--     marks the stored location as fresh again, so a browser that denies
--     geolocation does not silently drop the driver out of matching. It never
--     invents a position and refuses to revive anything older than
--     `matching.location_heartbeat_max_minutes` (default 60, capped at 24 h).
--
-- Additive and idempotent; no rides, payments, earnings or existing rows are
-- changed. Existing set_driver_availability/update_driver_location remain.
-- ===========================================================================

create or replace function public.go_online(
  p_lat double precision default null,
  p_lng double precision default null,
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
  v_max_age interval := make_interval(
    mins => greatest(
      5,
      least(
        1440,
        private.setting_numeric('matching.location_heartbeat_max_minutes', 60)::integer
      )
    )
  );
  v_point extensions.geography;
  v_source text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_driver from public.driver_profiles where user_id = v_uid for update;
  if not found then
    raise exception 'Driver profile not found' using errcode = 'P0001';
  end if;

  if v_driver.approval_status <> 'approved' then
    raise exception 'Driver is not approved' using errcode = '42501';
  end if;

  if v_driver.location_consent_at is null then
    raise exception 'Location consent is required before going online' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.vehicles
    where driver_id = v_uid and active and verification_status = 'approved'
  ) then
    raise exception 'No approved active vehicle' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.rides
    where driver_id = v_uid
      and status in ('accepted', 'driver_arriving', 'driver_arrived', 'in_progress')
  ) then
    raise exception 'Complete or cancel your active ride before changing availability' using errcode = 'P0001';
  end if;

  if p_lat is not null or p_lng is not null then
    if p_lat is null or p_lng is null
      or p_lat not between -90 and 90
      or p_lng not between -180 and 180 then
      raise exception 'Invalid coordinates' using errcode = '22023';
    end if;

    v_point := extensions.ST_SetSRID(
      extensions.ST_MakePoint(p_lng, p_lat),
      4326
    )::extensions.geography;
    v_source := 'device';

    insert into public.driver_locations (
      driver_id, location, heading, speed_mps, accuracy_m, recorded_at
    )
    values (v_uid, v_point, p_heading, p_speed_mps, p_accuracy_m, now())
    on conflict (driver_id) do update
    set location = excluded.location,
        heading = excluded.heading,
        speed_mps = excluded.speed_mps,
        accuracy_m = excluded.accuracy_m,
        recorded_at = excluded.recorded_at,
        updated_at = now();
  else
    -- No device fix. Fall back to the last point we were allowed to keep, but
    -- only while it is recent enough to be believable.
    if v_driver.current_location is null
      or v_driver.location_updated_at is null
      or v_driver.location_updated_at < now() - v_max_age then
      raise exception 'Location is required to go online' using errcode = 'P0001';
    end if;

    v_point := v_driver.current_location;
    v_source := 'last_known';
  end if;

  update public.driver_profiles
  set availability = 'online',
      last_online_at = now(),
      current_location = v_point,
      location_updated_at = now()
  where user_id = v_uid;

  return jsonb_build_object(
    'availability', 'online',
    'location', jsonb_build_object(
      'source', v_source,
      'lat', extensions.ST_Y(v_point::extensions.geometry),
      'lng', extensions.ST_X(v_point::extensions.geometry)
    )
  );
end;
$$;

revoke all on function public.go_online(
  double precision, double precision, numeric, numeric, numeric
) from public;
grant execute on function public.go_online(
  double precision, double precision, numeric, numeric, numeric
) to authenticated;

create or replace function public.refresh_driver_location()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_driver public.driver_profiles%rowtype;
  v_max_age interval := make_interval(
    mins => greatest(
      5,
      least(
        1440,
        private.setting_numeric('matching.location_heartbeat_max_minutes', 60)::integer
      )
    )
  );
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_driver from public.driver_profiles where user_id = v_uid for update;
  if not found then
    raise exception 'Driver profile not found' using errcode = 'P0001';
  end if;

  if v_driver.availability not in ('online', 'busy') then
    raise exception 'Location heartbeat requires online availability' using errcode = 'P0001';
  end if;

  if v_driver.current_location is null
    or v_driver.location_updated_at is null
    or v_driver.location_updated_at < now() - v_max_age then
    return jsonb_build_object('refreshed', false);
  end if;

  update public.driver_profiles
  set location_updated_at = now()
  where user_id = v_uid;

  return jsonb_build_object(
    'refreshed', true,
    'lat', extensions.ST_Y(v_driver.current_location::extensions.geometry),
    'lng', extensions.ST_X(v_driver.current_location::extensions.geometry),
    'lastLocatedAt', v_driver.location_updated_at
  );
end;
$$;

revoke all on function public.refresh_driver_location() from public;
grant execute on function public.refresh_driver_location() to authenticated;
