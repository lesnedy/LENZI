-- ===========================================================================
-- LENZI - offer expiry scheduler
--
-- STATUS: APPLIED to LENZI-DEV on 2026-12-13. NOT applied to Production.
--
-- `public.expire_stale_offers()` marks expired pending offers, re-dispatches
-- affected rides and moves a ride to `no_driver_found` when no offer remains.
-- Nothing called it automatically, so a ride could stay in `searching` after
-- every offer expired.
--
-- This migration enables pg_cron and schedules the service-role-only function
-- once per minute. The job runs as the migration role, which is allowed to
-- execute the SECURITY DEFINER function. The function itself is not exposed to
-- clients.
-- ===========================================================================

create extension if not exists pg_cron;

-- Re-running this migration must not create duplicate jobs.
do $$
begin
  if exists (
    select 1
    from cron.job
    where jobname = 'lenzi-expire-stale-offers'
  ) then
    perform cron.unschedule('lenzi-expire-stale-offers');
  end if;
end;
$$;

select cron.schedule(
  'lenzi-expire-stale-offers',
  '* * * * *',
  $job$select public.expire_stale_offers();$job$
);

comment on extension pg_cron is
  'LENZI: schedules expire_stale_offers() every minute.';
