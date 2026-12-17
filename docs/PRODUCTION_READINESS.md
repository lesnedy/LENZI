# LENZI — Production Readiness Assessment

**Prepared:** 2026-12-13
**Repository:** `C:\Users\BEN\Desktop\LENZI-main`
**Branch:** `main`
**Mode:** Local preparation and review only
**Development:** LENZI-DEV — `ediknwhkkiupzjjdeoof`
**Production:** lenzi — `hzpaxwnswiokkpxurlro` — **not contacted**

> **Verdict: NOT PRODUCTION READY.** The schema, security remediation,
> offer-expiry scheduler and refund/earnings reversal are implemented and
> applied on LENZI-DEV. No fare rules are published, no live E2E or DB/RLS test
> has run, and Production has not been contacted. Production deployment still
> requires an exact change window and explicit approval.

---

## 1. Readiness summary

| Area | State | Ready? |
|---|---|---|
| Environment separation (DEV/PROD) | Canonical mapping and read-only guard in place | Yes |
| Schema on LENZI-DEV | Twenty-two migrations applied and verified | Yes (DEV only) |
| Security remediation migration | Applied to DEV, verified | Yes (DEV only) |
| Driver document integrity migration | Applied to DEV | Yes (DEV only) |
| Ride transition/counter migration | Applied to DEV | Yes (DEV only) |
| Server-side admin authorization | Implemented in the web app | Yes |
| `super_admin` support | Implemented in app and DB helpers | Yes |
| Driver document upload validation | Implemented and unit-tested | Yes |
| Fare rules | Published for all three services on DEV | Yes (DEV only) |
| Offer-expiry scheduler | `pg_cron` job every minute on DEV | Yes (DEV only) |
| Refund/earnings/payout reconciliation | Refund reversal + recovery ledger applied to DEV; payout request/state rules still manual | Partial |
| Live DB/RLS authorization tests | Not run | No |
| Production deployment | Not performed | No |

**Bottom line:** the repository and LENZI-DEV are ready for Gate 3 data/flow
testing. They are not ready for Production traffic until live E2E tests, the
payout-request flow and an explicit change window are in place.

---

## 2. Environment and target safety

The canonical mapping is maintained in `docs/ENVIRONMENT_SAFETY.md`:

| Role | Project | Ref |
|---|---|---|
| Development | LENZI-DEV | `ediknwhkkiupzjjdeoof` |
| Production | lenzi | `hzpaxwnswiokkpxurlro` |

Guard:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/verify-supabase-target.ps1
```

The guard is read-only, requires exactly the DEV ref, rejects the Production
ref, and exits non-zero on any mismatch. It does not connect to Supabase.

Pre-split documents were reconciled with correction banners:
`GATE2_PREFLIGHT.md`, `PRE_APPLY_VERIFICATION.md`,
`DATABASE_IMPLEMENTATION_REPORT.md`, `SCHEMA_INVENTORY.md`,
`APPLY_ALL_REVIEW.md` and `LENZI_AUDIT_REPORT.md`. The generated
`supabase/APPLY_ALL.sql` header now warns that it is not an approved execution
path.

---

## 3. Security remediation status

### 3.1 Migrations applied to LENZI-DEV

Five were applied on **2026-12-13**, six on **2026-12-14/15** and one on
**2026-12-17** through `supabase db push`; all are recorded in
`supabase_migrations.schema_migrations`. None is applied to Production.

| File | Purpose | Status |
|---|---|---|
| `20261203233752_security_remediation.sql` | NULL-safe ownership checks, `expire_stale_offers` restricted to `service_role`, `anon` EXECUTE removed from 25 RPCs | Applied to DEV |
| `20261204090000_driver_document_vehicle_required.sql` | Require `vehicle_id` for vehicle-scoped driver documents | Applied to DEV |
| `20261204091000_ride_transition_and_driver_counters.sql` | Allow driver `searching → accepted` and last-offer `searching → no_driver_found`; stop the driver-field trigger resetting counters | Applied to DEV |
| `20261204092000_expire_stale_offers_scheduler.sql` | Enable `pg_cron` and schedule `expire_stale_offers()` every minute | Applied to DEV |
| `20261204093000_refund_earning_reversal.sql` | Reverse matching driver earnings on refund; recovery ledger for already-paid earnings | Applied to DEV |
| `20261214120000_distance_fare_2000_per_km.sql` | Seed Chunya fare rules at TZS 2,000/km; expose `perKm` and `minimumFare` in the quote | Applied to DEV |
| `20261214121000_quote_ride_geography_area_fix.sql` | Use `ST_Covers` for geography boundaries instead of the non-existent `ST_Contains(geography, geography)` | Applied to DEV |
| `20261214122000_quote_ride_numeric_distance_fix.sql` | Cast the haversine distance to `numeric` before `round(..., 2)` | Applied to DEV |
| `20261214123000_per_service_fare_tiers.sql` | Price boda at 2,000, bajaji at 3,000 and car at 4,000 per km; add the public `fare_catalogue()` RPC | Applied to DEV |
| `20261214125000_driver_self_service_profile.sql` | Add `ensure_driver_profile()` so a passenger choosing "Become a driver" gets a driver profile before saving vehicles/documents; promote to driver on application submit | Applied to DEV |
| `20261214130000_nearby_drivers_and_preferred_booking.sql` | Add the sanitised `get_nearby_drivers()` RPC, an optional preferred driver on `request_ride`, vehicle category in `get_ride_detail`, and automatic document approval when a driver is approved | Applied to DEV |
| `20261215120000_road_distance_fares.sql` | Price rides from routed road distance and duration, keep displacement only as a sanity bound, and add the server-side OSRM distance proxy | Applied to DEV |
| `20261215130000_driver_online_location_heartbeat.sql` | Add atomic `go_online()` with a last-known fallback and `refresh_driver_location()` so an online driver stays discoverable when geolocation is blocked | Applied to DEV |
| `20261217120000_cash_payment_confirmation.sql` | Let the passenger or assigned driver confirm a cash payment after completion, expose payment amount/paid time on ride detail, and add confirmed/pending payment totals to admin metrics | Applied to DEV |

All fourteen are additive or `create or replace` and change no table row (except
the intended fare-rule rows), policy, storage object or enum. Migration
history on DEV now records **23 versions, 0 pending**.

### 3.2 ACL matrix (after the security remediation)

| Caller | Application RPCs | Admin RPCs | `expire_stale_offers` | `quote_ride` |
|---|---|---|---|---|
| `anon` | Denied | Denied | Denied | Allowed |
| `authenticated` | Allowed (ownership enforced inside) | Allowed (owner guard inside) | Denied | Allowed |
| Platform owner / `super_admin` | Allowed | Allowed | Denied | Allowed |
| `service_role` | Allowed | Allowed | Allowed | Allowed |

Security Advisor after apply (2026-12-13): **26 `SECURITY DEFINER` warnings**
(1 `anon` for `quote_ride`, 25 `authenticated`), down from 52. The 25
`authenticated` warnings are the intended application boundary. There is also
one unrelated `auth_leaked_password_protection` warning; enabling HaveIBeenPwned
password checks is a dashboard/Auth setting, not a migration. Full before/after
detail is in `docs/SECURITY_REMEDIATION_REPORT.md` §6.

### 3.3 Admin authorization

`/admin` now calls `requirePlatformAdmin()` on the server before rendering. The
resolver reads the caller's `profiles.role` and `profiles.status` through the
cookie-bound Supabase client and accepts only an active `platform_owner` or
`super_admin`. Unauthenticated visitors are redirected to login; authenticated
non-admins are redirected away. Database RLS and the `private.is_platform_owner`
guard inside every admin RPC remain authoritative.

The client console and post-login routing use the same shared
`isPlatformAdminRole()` helper, so the `super_admin` mismatch is closed.

### 3.4 Driver documents

Uploads validate size (10 MiB), MIME type (JPEG/PNG/WebP/PDF), session identity,
and a required owned vehicle for `vehicle_registration`, `vehicle_insurance`,
`vehicle_photo` and `roadworthiness`. The storage bucket and the prepared
`20261204090000` trigger remain the server-side enforcement points.

### 3.5 Residual security risks

- The applied migrations have static contract tests and a rolled-back refund
  test, but the full cross-user RLS/RPC matrix still needs a disposable database
  with seeded users.
- Live cross-user RLS/RPC tests still require a disposable database with seeded
  users.
- `expire_stale_offers` stays in `public` with `service_role`-only EXECUTE;
  moving it to `private` is a defense-in-depth follow-up that depends on the
  scheduler's role.
- The `private` schema still grants USAGE to `anon`/`authenticated` (not
  directly API-reachable through PostgREST, but worth tightening later).

---

## 4. Ride expiry and scheduler analysis

### 4.1 Current behavior

- `request_ride` creates a `searching` ride and dispatches offers with a TTL.
- `accept_ride_offer` accepts a live offer and assigns the driver.
- `decline_ride_offer` declines the driver's offer and re-dispatches.
- `expire_stale_offers()` marks expired pending offers, re-dispatches each
  affected ride, and sets `no_driver_found` when no offer remains.
- Since 2026-12-13 a `pg_cron` job (`lenzi-expire-stale-offers`) calls
  `public.expire_stale_offers()` every minute on LENZI-DEV.

The prepared `20261204091000` migration fixes the transition trigger so a driver
declining the **last** live offer can move the ride to `no_driver_found`. Because
a declining driver is not yet a participant (`rides.driver_id` is still NULL),
`decline_ride_offer` sets a transaction-local flag immediately before the
transition; direct ride updates remain platform-owner-only under RLS. Before
that fix, that transition raised `42501`, so a last-offer decline could strand
the ride in `searching` even if a scheduler existed.

### 4.2 Why a scheduler is still required

The trigger fix only makes the transition legal; it does not fire on a timer.
Without a scheduler, an offer that expires while no driver acts leaves the ride
in `searching` until the passenger cancels or another driver happens to act.
This is a customer-facing availability and dispatch-latency defect.

### 4.3 Options

| Option | Fit | Notes |
|---|---|---|
| Supabase `pg_cron` | Best for a database-only deployment | Minimum one-minute granularity; runs as the job owner; requires enabling the extension and a separate approved migration |
| Scheduled Edge Function | Good for sub-minute or multi-step work | Uses the service role; must be deployed and kept out of the browser; needs secrets management |
| External cron/worker | Acceptable if infrastructure already exists | Must authenticate with the service role and never expose the key |
| Client polling fallback | Not sufficient alone | Can show expiry but cannot reliably transition every ride |

**Recommendation:** enable `pg_cron` on LENZI-DEV and schedule
`public.expire_stale_offers()` every minute. Keep the Edge Function option for
sub-minute SLA or for providers that cannot use `pg_cron`.

### 4.4 Applied schedule on LENZI-DEV

`supabase/migrations/20261204092000_expire_stale_offers_scheduler.sql` enables
`pg_cron` and creates the job:

```sql
select cron.schedule(
  'lenzi-expire-stale-offers',
  '* * * * *',
  $$select public.expire_stale_offers();$$
);
```

Verification on DEV: `cron.job` has one active row, schedule `* * * * *`,
command `select public.expire_stale_offers();`, owner `postgres`.

Production still needs the extension enabled, the migration applied inside the
approved change window, and job monitoring.

Considerations before enabling:

1. `expire_stale_offers()` is `SECURITY DEFINER`, owned by the migration role,
   and granted to `service_role`. The `pg_cron` job owner must be allowed to
   execute it.
2. If more than one scheduler or worker can run concurrently, wrap the call in a
   `pg_try_advisory_lock` to prevent two dispatches for the same ride.
3. Monitor the returned count and alert when it is consistently high (offer
   starvation) or zero while many rides are `searching`.
4. Add a retention/cleanup policy for old `ride_offers` and `ride_events`.

### 4.5 Acceptance criteria

- An offer that expires with no replacement moves the ride to
  `no_driver_found` within one scheduler interval.
- A ride with a replacement offer stays `searching` and shows the new offer.
- Concurrent scheduler runs do not double-dispatch or double-notify.
- A driver declining the last offer transitions the ride immediately.

---

## 5. Finance and refund analysis

### 5.1 Current cash flow

1. `complete_ride` computes the final fare, commission and driver earnings,
   writes them to `rides`, creates a `pending` `payments` row and a `pending`
   `driver_earnings` row.
2. `confirm_cash_payment` (passenger or assigned driver) marks the cash payment
   paid and makes the earning `available`; it is accepted only after the ride is
   `completed`. Both parties and the admin dashboard see the payment amount and
   status.
3. `get_driver_summary` reports `availableBalance` as the sum of `available`
   earnings.
4. `admin_review_payout` moves an existing payout between `processing`, `paid`,
   `rejected` and `failed`.
5. `admin_refund_payment` increments `payments.refunded_amount`, updates the
   payment status, writes an audit row, and (since 2026-12-13) reverses the
   matching `driver_earnings` proportionally. Unpaid earnings are reduced and
   become `reversed` when fully refunded; already-paid earnings create a negative
   `driver_balance_adjustments` recovery entry.

### 5.2 Gaps

| Gap | Effect | Owner |
|---|---|---|
| ~~Refund does not reverse `driver_earnings`~~ | Resolved on DEV: `reversed_amount` + recovery ledger | Done |
| Refund does not adjust `rides.commission_amount` or `rides.driver_earnings` | Platform revenue and trip totals still show the original trip economics; `driver_earnings` table is authoritative | Product + finance |
| Refund does not reverse or block an existing payout row | A refund after payout leaves the payout intact and records a driver recovery instead | Product + finance |
| No driver payout request RPC | Payout rows can only be created manually or by service role | Product |
| `admin_review_payout` accepts any action from any state | A `paid` payout can move back to `processing` or `paid` again | Engineering + product |
| No reference requirement for `paid` | No provider/bank reference is captured by the current UI | Engineering + product |
| `settle_payment` accepts `refunded`/`partially_refunded` | Provider settlement can change status without the same earnings reconciliation | Engineering |

### 5.3 Approved rules applied on DEV

The operator approved **"reverse earnings before payout"**. The implementation
in `20261204093000_refund_earning_reversal.sql` follows these rules:

1. **Refund before payout:** the matching `driver_earnings` row is reduced by the
   proportional refund; a fully refunded unpaid earning becomes `reversed` and
   loses its `available_at`.
2. **Refund after payout:** the earning stays `paid` but records
   `reversed_amount`; the negative `driver_balance_adjustments` entry offsets
   future earnings through `get_driver_summary().availableBalance`.
3. **Commission:** the platform commission is **not** rewritten; the original
   trip economics stay auditable. This remains a product decision.
4. **Payout state machine:** unchanged in this increment; still needs terminal
   state enforcement.
5. **Paid reference:** unchanged; still needs a required reference for `paid`.
6. **Idempotency:** `refunded_amount` is the running total and the proportional
   reversal is computed from it, so re-running the same refund cannot double
   reverse. `confirm_cash_payment` refuses payments already marked
   `refunded`/`partially_refunded` so a refund is not resurrected.
7. **Provider boundary:** `private.settle_payment` remains service-role only.

The transactional DEV test covered: 50% refund of an unpaid earning (4250 of
8500), full refund (earning `reversed`), full refund of a paid earning
(`-8500` recovery), and `availableBalance = -8500`. The test transaction was
rolled back, so no business rows remain.

The payout request flow, commission reversal and payout state machine were not
changed; those remain separate product decisions.

### 5.4 Reconciliation query for a future gate

```sql
select p.id,
       p.status,
       p.amount,
       p.refunded_amount,
       e.net_amount,
       e.status as earning_status,
       pay.status as payout_status
from public.payments p
left join public.driver_earnings e on e.ride_id = p.ride_id
left join public.payouts pay on pay.driver_id = e.driver_id
where p.refunded_amount > 0
order by p.created_at desc;
```

Run read-only on LENZI-DEV after test fixtures exist. Do not run against
Production.

---

## 6. Data, RLS and storage readiness

- Twenty-two migrations are applied on LENZI-DEV; **29 public tables, all 29 with
  RLS enabled**. `driver_balance_adjustments` is the new recovery-ledger table.
- DEV holds only demo and verification data: 4 profiles (three demo accounts
  and one draft driver), 2 vehicles (one approved demo car and one pending
  vehicle), and 3 historical `no_driver_found` test rides. There are no
  payments, payouts, earnings or ride messages.
- Storage buckets: `avatars` (public, 2 MiB), `driver-documents` (private,
  10 MiB, JPEG/PNG/WebP/PDF), `vehicle-photos` (private, 10 MiB, JPEG/PNG/WebP),
  `support-attachments` (private, 10 MiB, JPEG/PNG/WebP/PDF).
- RLS policies cover owner, participant and platform-owner access; the
  `driver-documents` bucket is not public.
- No service-role key is present in the web runtime or `.env.example`.

---

## 7. Go-live checklist

### Before the DEV apply — done 2026-12-13

- [x] Explicit approval to apply the pending migrations to LENZI-DEV.
- [x] `scripts/verify-supabase-target.ps1` exits 0.
- [x] No Production ref in `supabase/.temp`, `supabase/config.jsonc` or
      `apps/web/.env.local`.
- [ ] Automated snapshot/backup: no local Docker/pg_dump was available. DEV was
      empty of business data, so the rollback path is a function/grant restore
      or project restore, not data recovery.

### After the DEV apply — done 2026-12-13

- [x] `supabase db push` completed with exit 0.
- [x] `supabase migration list --remote` shows all 22 versions recorded and none
      pending.
- [x] Post-apply ACL query: `anon` EXECUTE only on `quote_ride`,
      `authenticated` EXECUTE on 25 (not `expire_stale_offers`), and
      `service_role` EXECUTE on all 26.
- [x] Security Advisor: 26 `SECURITY DEFINER` warnings, no `ERROR`; plus one
      leaked-password Auth warning.
- [x] Refund reversal transactional test passed and was rolled back.
- [ ] Run the behavioral authorization matrix from
      `docs/SECURITY_REMEDIATION_REPORT.md` §10.4 on a disposable database.
- [ ] Verify `accept_ride_offer` succeeds and increments `accepted_offers`.
- [ ] Verify `complete_ride` increments `total_trips` and does not get reset.
- [ ] Verify a last-offer decline moves the ride to `no_driver_found`.

### Before Production

- [ ] Obtain the exact Production change window and explicit approval.
- [ ] Take a Production snapshot/backup before applying.
- [ ] Apply the same 22 migrations to Production in filename order.
- [ ] Publish the production fare rules for all three services and the
      operating area.
- [ ] Enable and monitor the offer-expiry scheduler on Production.
- [ ] Run a full E2E cash ride lifecycle with test accounts.
- [ ] Resolve the payout request flow, payout state machine and paid reference.
- [ ] Review storage policies and file retention.
- [ ] Deploy web and mobile through the approved pipeline.
- [ ] Confirm Production remains untouched until the change window.

---

## 8. Test and verification status

| Check | Result |
|---|---|
| ESLint | Clean |
| Vitest (shared + app + tests) | **9 files, 88 tests passed** |
| TypeScript typecheck | Clean |
| Production build | Success |
| CLI target guard | Passes against LENZI-DEV |
| Live DB/RLS tests | Not run (no disposable database) |
| Security Advisor re-run | Run on DEV: 26 `SECURITY DEFINER` warnings + 1 leaked-password warning, no `ERROR` |
| Refund reversal test | Passed inside a rolled-back DEV transaction |

The static tests prove SQL text and TypeScript behavior, not runtime PL/pgSQL.
The live matrix remains a hard gate before Production.

---

## 9. Explicit safety confirmation

- Production `hzpaxwnswiokkpxurlro` was not contacted or modified.
- The 22 migrations were applied to **LENZI-DEV only** through
  `supabase db push`; none is applied to Production.
- No `APPLY_ALL.sql` or manual migration SQL was run.
- The only business rows on DEV are the demo accounts, their two vehicles and
  three historical no-driver test rides; there are no payments, payouts,
  earnings or ride messages. The refund test rows were created inside a
  transaction that was rolled back.
- No deployment or remote push was performed. The local commit contains the
  remediation, scheduler, refund rule and documentation.
- `.env.local` was not modified.
