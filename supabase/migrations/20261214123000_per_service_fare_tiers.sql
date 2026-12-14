-- ===========================================================================
-- LENZI - per-service Chunya fares (boda 2000, bajaji 3000, car 4000 / km)
-- ---------------------------------------------------------------------------
-- The first distance rollout used one 2,000/km rate for every service. The
-- product now prices each vehicle class separately:
--
--   boda_boda : TZS 2,000 per km, minimum TZS 2,000
--   bajaji    : TZS 3,000 per km, minimum TZS 3,000
--   car       : TZS 4,000 per km, minimum TZS 4,000
--
-- Base fare, per-minute and waiting stay at zero; commission stays 15% and
-- rounding stays TZS 50. The minimum equals the one-kilometre rate so a very
-- short trip never costs less than a kilometre.
--
-- Versioned and idempotent: a correct active rule is kept, a stale one is
-- closed, then the next version is inserted. quote_ride already picks the
-- highest active version, so no function change is needed. No rides, payments
-- or earnings are touched.
-- ===========================================================================

do $$
declare
  v_area public.operating_areas%rowtype;
  v_service public.service_types%rowtype;
  v_per_km numeric;
  v_version integer;
begin
  select * into v_area
  from public.operating_areas
  where name = 'Chunya mjini'
    and active
  order by created_at
  limit 1;

  if v_area.id is null then
    raise exception 'Chunya mjini operating area is missing; fare tiers were not seeded';
  end if;

  for v_service in
    select * from public.service_types
    where code in ('boda_boda', 'bajaji', 'car')
      and active
    order by code
  loop
    v_per_km := case v_service.code
      when 'boda_boda' then 2000
      when 'bajaji' then 3000
      when 'car' then 4000
    end;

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
        per_km <> v_per_km
        or base_fare <> 0
        or per_minute <> 0
        or minimum_fare <> v_per_km
        or waiting_per_minute <> 0
        or cancellation_fee <> 0
        or commission_rate <> 0.15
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
        v_per_km,
        0,
        v_per_km,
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
-- Public rate catalogue.
-- fare_rules is readable only by the platform owner, so the passenger UI
-- cannot show "TZS X / km" per service from the table directly. This RPC
-- returns only public pricing fields for active rules in active areas.
-- ---------------------------------------------------------------------------
create or replace function public.fare_catalogue()
returns table (
  service_type_id uuid,
  service_code text,
  name_sw text,
  name_en text,
  seats smallint,
  operating_area_id uuid,
  operating_area_name text,
  currency text,
  base_fare numeric,
  per_km numeric,
  per_minute numeric,
  minimum_fare numeric,
  rounding_increment integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    st.id,
    st.code::text,
    st.name_sw,
    st.name_en,
    st.seats,
    oa.id,
    oa.name,
    fr.currency::text,
    fr.base_fare,
    fr.per_km,
    fr.per_minute,
    fr.minimum_fare,
    fr.rounding_increment
  from public.fare_rules fr
  join public.service_types st
    on st.id = fr.service_type_id
   and st.active
  join public.operating_areas oa
    on oa.id = fr.operating_area_id
   and oa.active
  where fr.active
    and fr.effective_from <= now()
    and (fr.effective_to is null or fr.effective_to > now())
  order by st.sort_order, st.code;
$$;

revoke all on function public.fare_catalogue() from public;
grant execute on function public.fare_catalogue() to anon, authenticated, service_role;
