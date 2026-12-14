-- ===========================================================================
-- LENZI - refund / driver earnings reversal
--
-- STATUS: APPLIED to LENZI-DEV on 2026-12-13. NOT applied to Production.
--
-- Approved policy: "Reverse earnings before payout".
--   * A refund reverses the matching driver earning proportionally to the
--     cumulative refunded amount.
--   * Unpaid earnings reduce the driver's available balance.
--   * A fully refunded unpaid earning becomes `reversed`.
--   * If the earning was already paid, the refund records a negative balance
--     adjustment so the driver can repay it from future earnings.
--
-- The existing `driver_earnings` row is never deleted and its gross,
-- commission and net amounts are never rewritten. Reversal is tracked
-- separately so the original trip economics remain auditable.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Reversal columns
-- ---------------------------------------------------------------------------
alter table public.driver_earnings
  add column if not exists reversed_amount numeric(12,2) not null default 0,
  add column if not exists reversal_reason text,
  add column if not exists reversed_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'driver_earnings_reversed_bounds'
      and conrelid = 'public.driver_earnings'::regclass
  ) then
    alter table public.driver_earnings
      add constraint driver_earnings_reversed_bounds
      check (reversed_amount >= 0 and reversed_amount <= net_amount);
  end if;
end;
$$;

comment on column public.driver_earnings.reversed_amount is
  'Portion of net_amount reversed by refunds. Never exceeds net_amount.';
comment on column public.driver_earnings.reversal_reason is
  'Reason for the most recent refund reversal.';
comment on column public.driver_earnings.reversed_at is
  'When the most recent refund reversal was recorded.';

-- ---------------------------------------------------------------------------
-- 2. Recovery ledger for already-paid earnings
-- ---------------------------------------------------------------------------
create table if not exists public.driver_balance_adjustments (
  id uuid primary key default extensions.gen_random_uuid(),
  driver_id uuid not null references public.driver_profiles (user_id) on delete restrict,
  ride_id uuid references public.rides (id) on delete set null,
  payment_id uuid references public.payments (id) on delete set null,
  amount numeric(12,2) not null check (amount <> 0),
  currency char(3) not null default 'TZS' check (currency = 'TZS'),
  reason text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists driver_balance_adjustments_driver_idx
  on public.driver_balance_adjustments (driver_id, created_at desc);

alter table public.driver_balance_adjustments enable row level security;

drop policy if exists driver_balance_adjustments_select_own_or_owner
  on public.driver_balance_adjustments;
create policy driver_balance_adjustments_select_own_or_owner
  on public.driver_balance_adjustments
  for select to authenticated
  using (driver_id = auth.uid() or private.is_platform_owner());

revoke all on table public.driver_balance_adjustments from public, anon, authenticated;
grant select on table public.driver_balance_adjustments to authenticated;
grant all on table public.driver_balance_adjustments to service_role;

comment on table public.driver_balance_adjustments is
  'Append-only recovery ledger. Negative amounts reduce a driver balance after a refunded paid trip.';

-- ---------------------------------------------------------------------------
-- 3. Refund with earning reversal
-- ---------------------------------------------------------------------------
create or replace function public.admin_refund_payment(
  p_payment_id uuid,
  p_amount numeric,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid := auth.uid();
  v_payment public.payments%rowtype;
  v_earning public.driver_earnings%rowtype;
  v_total_refund numeric;
  v_status public.payment_status;
  v_target_reversal numeric := 0;
  v_reversal_delta numeric := 0;
  v_recovery numeric := 0;
  v_earning_status public.earning_status;
begin
  if not private.is_platform_owner(v_owner) then
    raise exception 'Owner access required' using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Refund amount must be positive' using errcode = '22023';
  end if;

  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'Payment not found' using errcode = 'P0001';
  end if;

  if v_payment.status not in ('paid', 'partially_refunded') then
    raise exception 'Only paid payments can be refunded' using errcode = 'P0001';
  end if;

  if v_payment.amount <= 0 then
    raise exception 'Payment amount must be positive' using errcode = '22023';
  end if;

  v_total_refund := v_payment.refunded_amount + p_amount;
  if v_total_refund > v_payment.amount then
    raise exception 'Refund exceeds payment amount' using errcode = '22023';
  end if;

  -- Lock and reverse the matching earning. Payments are unique per ride in
  -- the cash flow, and driver_earnings.ride_id is unique.
  select * into v_earning
  from public.driver_earnings
  where ride_id = v_payment.ride_id
  for update;

  if found then
    v_earning_status := v_earning.status;
    v_target_reversal := round(
      v_earning.net_amount * (v_total_refund / v_payment.amount),
      2
    );
    if v_target_reversal > v_earning.net_amount then
      v_target_reversal := v_earning.net_amount;
    end if;

    v_reversal_delta := greatest(0, v_target_reversal - v_earning.reversed_amount);

    if v_reversal_delta > 0 then
      update public.driver_earnings
      set reversed_amount = v_target_reversal,
          reversal_reason = left(coalesce(p_reason, 'Refund'), 1000),
          reversed_at = now(),
          status = case
            when v_target_reversal >= v_earning.net_amount and v_earning.status <> 'paid'
              then 'reversed'::public.earning_status
            else v_earning.status
          end,
          available_at = case
            when v_target_reversal >= v_earning.net_amount and v_earning.status <> 'paid'
              then null
            else v_earning.available_at
          end
      where id = v_earning.id;

      -- The earning was already paid out, so the reversal cannot be netted
      -- against an unpaid balance. Record a recovery entry instead.
      if v_earning_status = 'paid' then
        v_recovery := v_reversal_delta;
        insert into public.driver_balance_adjustments (
          driver_id, ride_id, payment_id, amount, reason, created_by
        )
        values (
          v_earning.driver_id,
          v_earning.ride_id,
          p_payment_id,
          -v_recovery,
          left('Refund recovery: ' || coalesce(p_reason, 'refund'), 1000),
          v_owner
        );
      end if;
    end if;
  end if;

  v_status := case
    when v_total_refund = v_payment.amount then 'refunded'
    else 'partially_refunded'
  end;

  update public.payments
  set refunded_amount = v_total_refund,
      status = v_status
  where id = p_payment_id;

  insert into public.admin_audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, before_data, after_data
  )
  values (
    v_owner,
    'platform_owner',
    'payment.refunded',
    'payments',
    p_payment_id::text,
    to_jsonb(v_payment),
    jsonb_build_object(
      'refundedAmount', v_total_refund,
      'reason', left(p_reason, 1000),
      'status', v_status,
      'driverEarningReversed', v_reversal_delta,
      'driverRecovery', v_recovery
    )
  );

  return jsonb_build_object(
    'paymentId', p_payment_id,
    'refundedAmount', v_total_refund,
    'status', v_status,
    'driverEarningReversed', v_reversal_delta,
    'driverRecovery', v_recovery
  );
end;
$$;

revoke all on function public.admin_refund_payment(uuid, numeric, text) from public, anon;
grant execute on function public.admin_refund_payment(uuid, numeric, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Do not resurrect a fully reversed earning on cash confirmation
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
    where id = v_payment.id;

    update public.driver_earnings
    set status = 'available', available_at = now()
    where ride_id = p_ride_id
      and status <> 'reversed';
  end if;

  return jsonb_build_object('paymentId', v_payment.id, 'status', 'paid');
end;
$$;

revoke all on function public.confirm_cash_payment(uuid) from public, anon;
grant execute on function public.confirm_cash_payment(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Driver summary reflects reversals and recovery adjustments
-- ---------------------------------------------------------------------------
create or replace function public.get_driver_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_driver public.driver_profiles%rowtype;
  v_today date := (now() at time zone 'Africa/Dar_es_Salaam')::date;
  v_acceptance numeric;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_driver from public.driver_profiles where user_id = v_uid;
  if not found then
    raise exception 'Driver profile not found' using errcode = '42501';
  end if;

  v_acceptance := case
    when v_driver.total_offers = 0 then null
    else round(v_driver.accepted_offers::numeric / v_driver.total_offers * 100, 1)
  end;

  return jsonb_build_object(
    'availability', v_driver.availability,
    'approvalStatus', v_driver.approval_status,
    'rating', v_driver.rating,
    'totalTrips', v_driver.total_trips,
    'acceptanceRate', v_acceptance,
    'todayEarnings', coalesce((
      select sum(net_amount - reversed_amount) from public.driver_earnings
      where driver_id = v_uid
        and status in ('pending', 'available', 'paid')
        and (created_at at time zone 'Africa/Dar_es_Salaam')::date = v_today
    ), 0),
    'weekEarnings', coalesce((
      select sum(net_amount - reversed_amount) from public.driver_earnings
      where driver_id = v_uid
        and status in ('pending', 'available', 'paid')
        and created_at >= now() - interval '7 days'
    ), 0),
    'availableBalance', (
      coalesce((
        select sum(net_amount - reversed_amount) from public.driver_earnings
        where driver_id = v_uid and status = 'available'
      ), 0)
      +
      coalesce((
        select sum(amount) from public.driver_balance_adjustments
        where driver_id = v_uid
      ), 0)
    ),
    'pendingPayouts', coalesce((
      select sum(amount) from public.payouts
      where driver_id = v_uid and status in ('requested', 'processing')
    ), 0),
    'completedTrips', (
      select count(*) from public.rides
      where driver_id = v_uid and status = 'completed'
    )
  );
end;
$$;

revoke all on function public.get_driver_summary() from public, anon;
grant execute on function public.get_driver_summary() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Admin metrics use the post-reversal earning total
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
    'pendingPayouts', coalesce((select sum(amount) from public.payouts where status in ('requested', 'processing')), 0)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_dashboard_metrics() from public, anon;
grant execute on function public.admin_dashboard_metrics() to authenticated, service_role;
