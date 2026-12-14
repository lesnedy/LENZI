# LENZI - Gate 2.6 Security Remediation Report

**Prepared:** 2026-12-04
**Last updated:** 2026-12-13
**Mode:** Local code and migration preparation only
**Development project:** LENZI-DEV - `ediknwhkkiupzjjdeoof`
**Production project:** lenzi - `hzpaxwnswiokkpxurlro`
**Repository:** `C:\Users\BEN\Desktop\LENZI-main`
**Branch:** `main`

> **Status:** Gate 2.6 and Gate 2.7 implementations were **APPLIED to LENZI-DEV
> on 2026-12-13** through `supabase db push`. Production was not contacted.
> No Auth user, platform owner, fare, ride, payout or test data was created; the
> refund test fixtures ran inside a rolled-back transaction. Gate 3 remains
> **CLOSED / NOT APPROVED**.

---

## 1. Executive summary

A new, additive remediation migration was prepared:

```text
supabase/migrations/20261203233752_security_remediation.sql
```

It addresses the findings in `docs/SECURITY_HARDENING_REVIEW.md`:

| Area | Result |
|---|---|
| `cancel_ride` NULL-safe participant check | Fixed in migration |
| Five driver lifecycle RPC NULL-safe ownership checks | Fixed in migration |
| `expire_stale_offers` client access | Restricted to `service_role` |
| Incidental `anon` EXECUTE on 25 RPCs | Revoked |
| `quote_ride` anonymous pricing | Preserved |
| Admin internal owner guards | Preserved |
| Admin refund/payout business rules | **Not changed**; documented as unresolved |
| `request_ride` payment-method validation | Already enforced by an existing trigger; not changed |

The migration recreates **6 functions**, changes grants on **26 functions**, and
performs no table, data, RLS, storage or enum changes.

### Expected residual advisor findings

After the migration is applied, the expected Security Advisor result is:

| Lint | Before | Expected after |
|---|---:|---:|
| `anon_security_definer_function_executable` | 26 | **1** (`quote_ride`) |
| `authenticated_security_definer_function_executable` | 26 | **25** |
| **Total** | **52** | **26** |

The 25 remaining `authenticated` warnings are expected: authenticated RPCs are
part of the application boundary and each function enforces ownership or the
platform-owner guard internally. They are not silently suppressed.

> Correction to `docs/SECURITY_HARDENING_REVIEW.md` section 7: revoking `anon`
> alone does not reduce the total to 2. The 26 `authenticated` findings remain
> unless the functions are also made `service_role`-only or moved behind a
> server-side boundary.

---

## 2. Scope and target safety

The local link was verified before migration creation:

```text
supabase/.temp/project-ref         = ediknwhkkiupzjjdeoof
supabase/.temp/linked-project.json = LENZI-DEV / ediknwhkkiupzjjdeoof
```

Production `hzpaxwnswiokkpxurlro` was not contacted. The only CLI command used
for this gate was `supabase migration new security_remediation`, which creates a
local file and does not connect to a database. No `db push`, `db query`,
`apply_migration`, `APPLY_ALL.sql` or remote SQL was run.

The migration is written for the current LENZI-DEV schema, which already has the
nine applied migrations. It assumes the functions and signatures documented in
`docs/SECURITY_HARDENING_REVIEW.md` exist.

---

## 3. Findings addressed

### F-1: `cancel_ride` NULL-unsafe participant check (authorization bypass)

**Before:**

```sql
if not v_is_owner
   and v_uid <> v_ride.passenger_id
   and v_uid <> v_ride.driver_id then
  raise exception 'Ride not found';
end if;
```

For a `searching` ride, `driver_id` is NULL. PostgreSQL evaluates
`v_uid <> NULL` as NULL, and an `IF` condition that is NULL does not execute the
branch. An unrelated authenticated user who knows a searching ride UUID could
therefore cancel another passenger's ride.

**After:**

```sql
if not v_is_owner
   and v_uid is distinct from v_ride.passenger_id
   and v_uid is distinct from v_ride.driver_id then
  raise exception 'Ride not found';
end if;
```

`IS DISTINCT FROM` treats NULL as a real value, so the participant check now
raises for unrelated users whether or not a driver is assigned.

### F-2: Five driver lifecycle RPCs NULL-unsafe ownership checks

Affected: `mark_driver_arriving`, `mark_driver_arrived`, `start_ride`,
`complete_ride`, `confirm_cash_payment`.

**Before:** each function used:

```sql
if not found or v_ride.driver_id <> v_uid then
```

**After:** each function now has an explicit authentication guard and a
NULL-safe ownership comparison:

```sql
if v_uid is null then
  raise exception 'Authentication required' using errcode = '42501';
end if;

select * into v_ride from public.rides where id = p_ride_id for update;
if not found or v_ride.driver_id is distinct from v_uid then
  raise exception 'Ride not found' using errcode = '42501';
end if;
```

All existing status-transition checks and downstream fare/payment logic are
unchanged.

### F-3: `expire_stale_offers` exposed to clients

**Before:** `anon` and `authenticated` had EXECUTE. The function has no internal
auth check.

**After:**

```sql
revoke all on function public.expire_stale_offers() from public, anon, authenticated;
grant execute on function public.expire_stale_offers() to service_role;
```

The body is intentionally unchanged. A scheduler or Edge Function using the
service role continues to work. The function remains in the `public` schema for
now because no scheduler was found in the repository and moving it would require
confirming the scheduler's schema/role configuration. Moving it to `private`
remains a recommended defense-in-depth follow-up.

### F-4: Incidental `anon` EXECUTE on 25 public RPCs

Supabase default privileges grant EXECUTE on new public functions to `anon`,
`authenticated` and `service_role`. The earlier migrations removed `PUBLIC` but
not the separate `anon` grant.

**After:** the migration explicitly revokes `anon` from every flagged function
except the intentionally anonymous `quote_ride`, then re-grants the intended
roles:

```sql
revoke all on function public.example(uuid) from public, anon;
grant execute on function public.example(uuid) to authenticated, service_role;
```

`PUBLIC` remains revoked everywhere.

### F-5: `request_ride` payment-method validation

The Gate 2.5 review flagged that `request_ride` accepts any `payment_method`.
The later reconciliation migration already added
`private.validate_ride_payment_method()` and a `BEFORE INSERT` trigger on
`public.rides` that rejects any method not present in
`platform_settings.payments.enabled_methods` (currently `["cash"]`).

**Decision:** no change was made. Re-implementing the rule inside
`request_ride` would duplicate an existing database control and could diverge
from it. The remediation test asserts the trigger still exists and that the new
migration does not replace `request_ride`.

### F-6: Admin financial business logic

`admin_refund_payment` and `admin_review_payout` were reviewed again. Their
authorization is already correct (platform-owner guard), and this migration only
removes their `anon` grant. The business-logic gaps are documented in section 9
and intentionally not changed because the required rules are product decisions.

---

## 4. Exact functions changed

### 4.1 Function bodies recreated (6)

| Function | Change |
|---|---|
| `cancel_ride(uuid, text)` | NULL-safe participant check with `IS DISTINCT FROM` |
| `mark_driver_arriving(uuid)` | Explicit NULL guard + `IS DISTINCT FROM` |
| `mark_driver_arrived(uuid)` | Explicit NULL guard + `IS DISTINCT FROM` |
| `start_ride(uuid)` | Explicit NULL guard + `IS DISTINCT FROM` |
| `complete_ride(uuid)` | Explicit NULL guard + `IS DISTINCT FROM` |
| `confirm_cash_payment(uuid)` | Explicit NULL guard + `IS DISTINCT FROM` |

### 4.2 Grant-only changes (20)

| Group | Functions |
|---|---|
| Authenticated application RPCs (12) | `accept_ride_offer`, `decline_ride_offer`, `get_driver_offers`, `get_driver_summary`, `get_nearby_driver_counts`, `get_ride_detail`, `rate_ride`, `request_ride`, `set_driver_availability`, `set_location_consent`, `submit_driver_application`, `update_driver_location` |
| Admin RPCs (6) | `admin_dashboard_metrics`, `admin_publish_fare_rule`, `admin_refund_payment`, `admin_revenue_series`, `admin_review_driver`, `admin_review_payout` |
| Internal maintenance (1) | `expire_stale_offers` |
| Intentional anonymous pricing (1) | `quote_ride` |

No other function body was touched. `private` helpers, trigger functions, RLS
policies, tables and data were not modified.

---

## 5. Before/after authorization behavior

### 5.1 `cancel_ride`

| Caller | Ride state | Driver assigned | Before | After |
|---|---|---|---|---|
| Passenger (owner of ride) | searching | No | Allowed | Allowed |
| Passenger (owner of ride) | accepted / arriving / arrived | Yes | Allowed, subject to fee rules | Allowed, subject to fee rules |
| Assigned driver | accepted / arriving / arrived | Yes | Allowed | Allowed |
| Unrelated authenticated user | searching | No | **Bypassed the participant check** | **Rejected** `Ride not found` |
| Unrelated authenticated user | accepted | Yes | Rejected | Rejected |
| Platform owner | any non-terminal | Any | Allowed | Allowed |
| Anonymous | any | Any | Rejected at null guard | Rejected at null guard |

The platform-owner ability to cancel an `in_progress` ride is an existing
business rule and was preserved.

### 5.2 Driver lifecycle RPCs

| Caller | Before | After |
|---|---|---|
| Assigned driver | Allowed at the permitted state | Allowed at the permitted state |
| Unrelated authenticated driver | Rejected when `driver_id` is non-NULL; NULL comparison was unsafe in edge states | Always rejected by `IS DISTINCT FROM` |
| Anonymous | NULL comparisons could skip the ownership raise; depended on state | Rejected immediately by the null guard |
| Platform owner who is not the assigned driver | Rejected by the driver-id check | Rejected by the driver-id check |

The state gates and fare/payment side effects are unchanged.

### 5.3 `expire_stale_offers`

| Caller | Before | After |
|---|---|---|
| `anon` | Allowed | Denied (no EXECUTE) |
| `authenticated` | Allowed | Denied (no EXECUTE) |
| `service_role` | Allowed | Allowed |

### 5.4 Admin RPCs

| Caller | Before | After |
|---|---|---|
| `anon` | EXECUTE granted, denied at runtime by `is_platform_owner(NULL)` | Denied at the grant layer |
| Authenticated non-owner | EXECUTE granted, denied at runtime with `42501` | Same runtime denial |
| Authenticated platform owner | Allowed | Allowed |
| `service_role` | Allowed | Allowed |

The internal `private.is_platform_owner(auth.uid())` guard is unchanged.

### 5.5 `quote_ride`

| Caller | Before | After |
|---|---|---|
| `anon` | Allowed | Allowed |
| `authenticated` | Allowed | Allowed |
| `service_role` | Allowed | Allowed |

Anonymous pre-login fare quotation is an intentional product requirement in
`apps/web/components/ride/ride-planner.tsx`.

---

## 6. Grant changes proposed

Live "before" ACL for all 26 functions:

```text
{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
```

`PUBLIC` was not granted before or after.

| # | Function | anon before | anon after | auth before | auth after | service_role after |
|---:|---|---|---|---|---|---|
| 1 | `accept_ride_offer` | Yes | No | Yes | Yes | Yes |
| 2 | `admin_dashboard_metrics` | Yes | No | Yes | Yes | Yes |
| 3 | `admin_publish_fare_rule` | Yes | No | Yes | Yes | Yes |
| 4 | `admin_refund_payment` | Yes | No | Yes | Yes | Yes |
| 5 | `admin_revenue_series` | Yes | No | Yes | Yes | Yes |
| 6 | `admin_review_driver` | Yes | No | Yes | Yes | Yes |
| 7 | `admin_review_payout` | Yes | No | Yes | Yes | Yes |
| 8 | `cancel_ride` | Yes | No | Yes | Yes | Yes |
| 9 | `complete_ride` | Yes | No | Yes | Yes | Yes |
| 10 | `confirm_cash_payment` | Yes | No | Yes | Yes | Yes |
| 11 | `decline_ride_offer` | Yes | No | Yes | Yes | Yes |
| 12 | `expire_stale_offers` | Yes | No | Yes | **No** | Yes |
| 13 | `get_driver_offers` | Yes | No | Yes | Yes | Yes |
| 14 | `get_driver_summary` | Yes | No | Yes | Yes | Yes |
| 15 | `get_nearby_driver_counts` | Yes | No | Yes | Yes | Yes |
| 16 | `get_ride_detail` | Yes | No | Yes | Yes | Yes |
| 17 | `mark_driver_arrived` | Yes | No | Yes | Yes | Yes |
| 18 | `mark_driver_arriving` | Yes | No | Yes | Yes | Yes |
| 19 | `quote_ride` | Yes | **Yes** | Yes | Yes | Yes |
| 20 | `rate_ride` | Yes | No | Yes | Yes | Yes |
| 21 | `request_ride` | Yes | No | Yes | Yes | Yes |
| 22 | `set_driver_availability` | Yes | No | Yes | Yes | Yes |
| 23 | `set_location_consent` | Yes | No | Yes | Yes | Yes |
| 24 | `start_ride` | Yes | No | Yes | Yes | Yes |
| 25 | `submit_driver_application` | Yes | No | Yes | Yes | Yes |
| 26 | `update_driver_location` | Yes | No | Yes | Yes | Yes |

Totals after migration:

- `anon` EXECUTE: **1** (`quote_ride`).
- `authenticated` EXECUTE: **25**.
- `service_role` EXECUTE: **26**.
- `PUBLIC` EXECUTE: **0**.

---

## 7. Migration details

**File:**

```text
supabase/migrations/20261203233752_security_remediation.sql
```

Created with:

```text
supabase migration new security_remediation
```

The CLI created `20261203233752_security_remediation.sql` locally. No remote
operation was performed.

The migration contains:

- 6 `create or replace function` statements.
- 26 `revoke all on function ...` statements.
- 26 `grant execute on function ...` statements.
- No `drop table`, `drop schema`, `truncate`, `delete from`, `drop column` or
  `drop function`.
- No `begin`/`commit` transaction wrapper; the Supabase migration runner owns
  the transaction.
- No changes to previously applied migration files.

Static checks performed:

- 26 of 26 live flagged functions are covered by a revoke/grant; no missing or
  extra function name.
- All function signatures match the live catalog.
- 12 `$$` markers, 6 complete function blocks.
- No remaining `driver_id <> v_uid` comparison in the migration.

---

## 8. Tests and verification

### 8.1 Tests run successfully

| Check | Result |
|---|---|
| `npm test` | **8 test files, 80 tests passed** |
| `npm run lint:web` | Passed (exit 0, no output) |
| `npm run typecheck:web` | Passed (`next typegen` + `tsc --noEmit`) |
| `npm run build:web` | Passed; Next.js production build, `/admin` is dynamic |
| Migration contract tests | **15 passed** |
| Ride-integrity contract tests | **9 passed** |
| Admin authorization tests | **15 passed** |
| Driver document validation tests | **12 passed** |
| Authorization model tests | **10 passed** |
| Shared package tests | **19 passed** |

New test files:

```text
tests/security-remediation.test.ts
tests/authorization-logic.test.ts
tests/admin-authorization.test.ts
tests/document-validation.test.ts
tests/ride-integrity.test.ts
```

Vitest config updated to include `tests/**/*.test.ts`.

The 15 contract tests assert:

1. The migration is a new migration and does not rewrite an applied one.
2. No destructive table/schema/data/function SQL is present.
3. `cancel_ride` contains the NULL-safe participant predicate.
4. No `v_uid <> v_ride.driver_id` or equivalent remains.
5. All five lifecycle functions have a null guard and `IS DISTINCT FROM`.
6. All 25 non-public RPCs revoke `anon` and keep `authenticated` +
   `service_role`.
7. `expire_stale_offers` is `service_role`-only.
8. Admin RPCs keep `authenticated` + `service_role`, and their existing owner
   guard is untouched.
9. `quote_ride` keeps `anon`.
10. The payment-method trigger still exists and `request_ride` is not replaced.
11. Admin refund/payout functions are not silently rewritten.
12. The owner-bootstrap helper is explicitly revoked from API roles.
13. Service-role grants remain for all restricted functions.
14. The grant matrix covers all 26 functions.
15. The migration is additive.

Gate 2.7 added five focused suites:

- **Admin authorization (15):** both platform roles, inactive/missing profiles,
  server-page guard wiring, shared role helper, internal admin RPC guards and
  `anon` removal.
- **Driver documents (12):** bucket limits, MIME allowlist, empty/oversize
  files, required owned vehicle and vehicle-independent documents.
- **Ride integrity (9):** `searching → accepted`, last-offer
  `searching → no_driver_found`, counter protection, NULL-safe completion and
  client grant restrictions.

The 10 authorization-model tests implement PostgreSQL three-valued logic in
TypeScript and exercise the exact scenarios that cannot be run live in this
gate:

- The old `cancel_ride` predicate reproduces the searching-ride bypass.
- Passenger A cannot cancel Passenger B's searching ride.
- A NULL `driver_id` does not bypass passenger ownership.
- Passenger and assigned driver keep legitimate cancellation access.
- Platform owners keep cancellation access.
- Anonymous callers are rejected.
- The old lifecycle predicate can allow an unrelated caller when `driver_id`
  is NULL.
- The assigned driver can act; unrelated drivers cannot.
- A NULL `driver_id` never authorizes an unrelated caller.
- Anonymous callers are rejected before the ride comparison.

These model tests are backed by the contract tests that assert the migration
contains the matching SQL predicates. They still do not replace a live
authorization run on a disposable database.

### 8.2 Tests not run

The following could not be run in this gate:

1. **Applying the migration to a database.** Prohibited by the task. No local
   Supabase/Postgres instance is installed, and no remote apply was allowed.
2. **Live authorization tests as `anon` / `authenticated` / owner.** These
   require a disposable database with seeded users and rides. They were not run
   against LENZI-DEV or Production.
3. **Security Advisor re-run.** This requires applying the migration first.
4. **Post-apply ACL assertions.** The query is provided below for the future
   apply gate.

The contract tests prove the migration text and grant matrix, not runtime
behavior. The behavioral matrix in section 10 must be executed on a disposable
database before the migration is considered verified.

---

## 9. Remaining risks and unresolved decisions

### 9.1 Expected residual advisor warnings (accepted)

After apply, **26 warnings are expected**:

- 1 `anon` warning for `quote_ride` (intentional anonymous pricing).
- 25 `authenticated` warnings.

The `authenticated` warnings are the intended application boundary. Each
function except `quote_ride` enforces ownership or `is_platform_owner()` inside
the body. Removing `authenticated` would break the passenger, driver and admin
consoles.

### 9.2 `admin_refund_payment` reconciliation (product decision required)

Current behavior:

- Requires owner, positive amount, a `paid` payment, and cumulative refund not
  exceeding the payment amount.
- Updates `payments.refunded_amount/status` and writes an audit row.
- Does **not** reverse `driver_earnings`.
- Does **not** adjust paid or pending `payouts`.
- Does **not** call a payment provider.

A correct reversal rule depends on whether the refund is cash, whether the
driver has already been paid, and how negative earnings should be represented.
These are product/finance decisions. No change was made.

### 9.3 `admin_review_payout` state machine (product decision required)

Current behavior:

- Owner-only.
- Accepts `processing`, `paid`, `rejected`, `failed` from any prior state.
- Does not require a reference for `paid`.
- The web UI currently passes `p_reference: null` when marking paid.

Adding a transition allowlist or requiring a reference would be reasonable, but
it would change the existing admin flow and needs explicit approval. No change
was made.

### 9.4 `request_ride` payment method

Already enforced by `private.validate_ride_payment_method()` on
`BEFORE INSERT` to `public.rides`. No duplicate client-side rule was added.

### 9.5 `expire_stale_offers` placement

It remains in `public` with `service_role`-only EXECUTE. Moving it to `private`
is still recommended, but requires confirming the future scheduler's role and
schema access. No scheduler exists in this repository today.

### 9.6 `private` schema grants

`20261203120100_platform_reconciliation.sql` grants `private` schema USAGE to
`anon` and `authenticated`. The schema is not normally exposed through
PostgREST, so this is not directly API-reachable now. Tightening it is a
defense-in-depth follow-up, not part of the 26 public-function findings.

### 9.7 `cancel_ride` owner cancellation of in-progress rides

The platform owner can cancel an `in_progress` ride. This is existing behavior
and was preserved. If the product wants owners to use a separate dispute flow,
that is a separate decision.

### 9.8 Live exploit verification

The `cancel_ride` bypass is proven by SQL semantics and code inspection, not by
a live cross-user request. The behavioral matrix below is the required proof
when a disposable database is available.

---

## 10. Safe review and apply instructions for a later gate

Do not apply this migration without separate explicit approval.

### 10.1 Review

1. Read each prepared migration diff:

   ```text
   supabase/migrations/20261203233752_security_remediation.sql
   supabase/migrations/20261204090000_driver_document_vehicle_required.sql
   supabase/migrations/20261204091000_ride_transition_and_driver_counters.sql
   ```

2. Confirm the linked project is LENZI-DEV:

   ```text
   supabase/.temp/project-ref = ediknwhkkiupzjjdeoof
   supabase/.temp/linked-project.json = LENZI-DEV
   ```

3. Confirm Production `hzpaxwnswiokkpxurlro` is not linked.

4. Confirm exactly the three prepared migrations are pending:

   ```text
   supabase migration list --linked
   ```

   Expected: 9 applied on LENZI-DEV, 12 local files, exactly 3 pending (the
   security remediation, vehicle-document and ride-integrity migrations).

5. Take a LENZI-DEV snapshot/backup before apply.

### 10.2 Apply (future approval only)

```text
supabase db push --remote
```

or the approved equivalent. Do not run `APPLY_ALL.sql` or manual remote SQL.

### 10.3 Post-apply ACL verification

```sql
select p.proname,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as svc_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
order by p.proname;
```

Expected:

- `anon_exec = true` only for `quote_ride`.
- `auth_exec = false` only for `expire_stale_offers`.
- `svc_exec = true` for all 26.

Also re-run:

```text
supabase db advisors --type security
```

Expected: 26 warnings (1 anon + 25 authenticated), not 52.

### 10.4 Behavioral matrix to run on a disposable database

| Caller | `quote_ride` | `request_ride` | `get_ride_detail` | `cancel_ride` | Driver lifecycle | Admin RPCs | `expire_stale_offers` |
|---|---|---|---|---|---|---|---|
| Anonymous | Allowed | Denied | Denied | Denied | Denied | Denied | Denied |
| Authenticated passenger | Allowed | Allowed | Own rides | Own rides | Denied | Denied | Denied |
| Assigned driver | Allowed | Allowed | Assigned rides | Assigned rides | Own transitions | Denied | Denied |
| Unrelated authenticated user | Allowed | Allowed | Denied | **Denied** | Denied | Denied | Denied |
| Platform owner | Allowed | Allowed | Any ride | Any ride | Denied unless assigned | Allowed | Denied |
| `super_admin` (equivalent) | Allowed | Allowed | Any ride | Any ride | Denied unless assigned | Allowed | Denied |
| `service_role` | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed |

Specific tests:

1. Passenger B cannot cancel Passenger A's `searching` ride; expect
   `Ride not found` and no status change.
2. Assigned driver can run the permitted lifecycle transitions in order.
3. Unrelated driver cannot mark arriving/arrived, start, complete or confirm
   cash for another driver's ride.
4. `driver_id = NULL` on a searching ride does not let a third party cancel.
5. Anonymous caller cannot execute any restricted RPC; `quote_ride` still works.
6. Authenticated caller cannot execute `expire_stale_offers`.
7. Platform owner and `super_admin` can execute all six admin RPCs; other
   callers get `42501`.
8. Existing passenger request/cancel/poll flow still works.
9. Existing cash completion and confirmation flow still works.
10. Driver availability, location and application flows still work.

### 10.5 Rollback

The safest rollback is to restore the pre-apply LENZI-DEV snapshot. Function
bodies can also be restored from the applied migrations, but the grant changes
require explicit reverse `grant`/`revoke` statements. No down migration was
created because the task prohibited destructive or unrelated SQL.

---

## 11. Files created and modified

| File | Change |
|---|---|
| `supabase/migrations/20261203233752_security_remediation.sql` | **Created**; remediation migration, applied to DEV |
| `supabase/migrations/20261204090000_driver_document_vehicle_required.sql` | **Created**; vehicle-document trigger, applied to DEV |
| `supabase/migrations/20261204091000_ride_transition_and_driver_counters.sql` | **Created**; transition/counter integrity, applied to DEV |
| `supabase/migrations/20261204092000_expire_stale_offers_scheduler.sql` | **Created**; `pg_cron` job every minute, applied to DEV |
| `supabase/migrations/20261204093000_refund_earning_reversal.sql` | **Created**; refund/earning reversal and recovery ledger, applied to DEV |
| `apps/web/lib/auth/platform-admin.ts` | **Created**; shared admin role resolver |
| `apps/web/lib/auth/require-platform-admin.ts` | **Created**; server-side `/admin` guard |
| `apps/web/lib/documents/validation.ts` | **Created**; driver document validation |
| `apps/web/app/admin/page.tsx` | **Modified**; server guard and dynamic rendering |
| `apps/web/components/admin/admin-console.tsx` | **Modified**; shared role helper |
| `apps/web/components/auth/auth-panel.tsx` | **Modified**; `super_admin` routing |
| `apps/web/components/driver/driver-console.tsx` | **Modified**; document validation and vehicle selector |
| `packages/shared/src/types.ts` | **Modified**; `UserRole` includes `super_admin` |
| `packages/shared/src/ride-state.ts` | **Modified**; driver last-offer decline |
| `packages/shared/src/ride-state.test.ts` | **Modified**; covers the driver terminal transition |
| `tests/security-remediation.test.ts` | **Created**; 15 migration contract tests |
| `tests/authorization-logic.test.ts` | **Created**; 10 SQL three-valued-logic model tests |
| `tests/admin-authorization.test.ts` | **Created**; 15 admin authorization tests |
| `tests/document-validation.test.ts` | **Created**; 12 document validation tests |
| `tests/ride-integrity.test.ts` | **Created**; 9 ride integrity tests |
| `scripts/verify-supabase-target.ps1` | **Created**; read-only DEV/PROD guard |
| `vitest.config.mts` | **Modified**; includes `tests/**/*.test.ts` |
| `docs/ENVIRONMENT_SAFETY.md` | **Created**; canonical environment reference |
| `docs/PRODUCTION_READINESS.md` | **Created**; readiness, scheduler and finance analysis |
| `docs/SECURITY_REMEDIATION_REPORT.md` | **Created**; this report |
| `docs/PROJECT_STATUS.md` | **Modified**; records Gate 2.6/2.7 and the follow-up migrations as applied to DEV |
| `docs/GATE2_PREFLIGHT.md` | **Modified**; correction banner and Production target warning |
| `docs/PRE_APPLY_VERIFICATION.md` | **Modified**; correction banner and DEV target warning |
| `docs/DATABASE_IMPLEMENTATION_REPORT.md` | **Modified**; correction banner and DEV target warning |
| `docs/SCHEMA_INVENTORY.md` | **Modified**; correction banner and DEV target warning |
| `docs/APPLY_ALL_REVIEW.md` | **Modified**; correction banner and DEV link command |
| `docs/LENZI_AUDIT_REPORT.md` | **Modified**; correction banner and Swahili target warning |
| `docs/DEPLOYMENT.md` | **Modified**; warns that `APPLY_ALL.sql` is not approved |
| `supabase/APPLY_ALL.sql` | **Modified**; comment-only target correction |
| `supabase/config.jsonc` / `supabase/config.toml` | **Created / deleted**; CLI 3.5 configuration migration already present in the working tree |

No previously applied migration was edited. `supabase/APPLY_ALL.sql` received a
comment-only target correction and remains unapproved for execution.

---

## 12. Gate status

- **Gate 2:** complete on LENZI-DEV.
- **Gate 2.5:** complete (read-only review).
- **Gate 2.6:** **APPLIED to LENZI-DEV on 2026-12-13**.
- **Gate 2.7:** **APPLIED to LENZI-DEV on 2026-12-13** (admin guard, document
  validation, ride transition/counter migration).
- **Scheduler and refund reversal:** **APPLIED to LENZI-DEV on 2026-12-13**.
- **Gate 3:** **CLOSED / NOT APPROVED**.
- **Production:** not contacted or modified.

**Explicit confirmation:** the DEV migrations were applied through
`supabase db push`; no Production database was contacted or written to, no Auth
user or platform owner was created, no fare/ride/payment/payout was created, and
no deployment or live cross-user test was run. The refund behavioral test ran in
a transaction that was rolled back. Production deployment still requires an
exact change window and explicit approval.
