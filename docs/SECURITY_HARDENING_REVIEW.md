# LENZI - Gate 2.5 Security Hardening Review

**Review date:** 2026-12-04
**Mode:** Read-only
**Target:** LENZI-DEV - `ediknwhkkiupzjjdeoof`
**Production:** lenzi - `hzpaxwnswiokkpxurlro` - **not contacted or modified**
**Repository:** `C:\Users\BEN\Desktop\LENZI-main`
**Branch:** `main`

> **Status:** Gate 2.5 review is complete. No function, grant, policy, migration,
> user, fare, storage object or deployment was changed. Gate 3 remains
> **CLOSED / NOT APPROVED**.

---

## 1. Executive summary

The Supabase Security Advisor returned **52 findings, all `WARN`, zero `ERROR`**:

| Lint | Count |
|---|---:|
| `anon_security_definer_function_executable` | 26 |
| `authenticated_security_definer_function_executable` | 26 |

The 52 findings are **26 public `SECURITY DEFINER` functions x 2 role findings**.
They are not 52 independent vulnerabilities.

The dominant cause is a **privilege-default gap**: Supabase's default privileges
for new `public` functions grant `EXECUTE` to `anon`, `authenticated` and
`service_role`. The migrations run `revoke all ... from public` and then grant
`EXECUTE` to `authenticated`, but that does **not** remove the `anon` default
grant. Every one of the 26 functions therefore has an explicit `anon=X` ACL
entry.

The review found:

- **1 function safe to keep publicly exposed:** `quote_ride` (read-only pricing
  used before login).
- **6 admin RPCs** that should lose `anon` EXECUTE but keep `authenticated`
  EXECUTE behind their internal owner guard.
- **12 authenticated-user RPCs** that should lose `anon` EXECUTE.
- **1 internal maintenance RPC** (`expire_stale_offers`) that should be
  service-role only and preferably moved to the private schema.
- **6 functions requiring code fixes**: `cancel_ride` has a real NULL-unsafe
  participant check; five driver lifecycle functions have NULL-unsafe ownership
  checks that are currently mitigated by their state guards.
- **2 admin financial functions** need manual business-logic review beyond the
  ACL fix (`admin_refund_payment`, `admin_review_payout`).
- **1 passenger RPC** needs manual review for payment-method validation
  (`request_ride`).

Primary classification totals:

| Classification | Count |
|---|---:|
| SAFE TO KEEP EXPOSED | 1 |
| SHOULD REVOKE PUBLIC/ANON | 6 |
| SHOULD BE RESTRICTED TO AUTHENTICATED | 12 |
| SHOULD BE MOVED TO PRIVATE SCHEMA | 1 |
| REQUIRES CODE FIX | 6 |
| NEEDS MANUAL REVIEW | 0 primary; 3 secondary |
| **Total** | **26** |

No warning was silenced. No grant, definition, policy or migration was changed.

---

## 2. Target verification and limitations

Before every remote read, the linked ref was asserted as:

```text
supabase/.temp/project-ref        = ediknwhkkiupzjjdeoof
supabase/.temp/linked-project.json = LENZI-DEV / ediknwhkkiupzjjdeoof
```

Every CLI call used `--remote=ediknwhkkiupzjjdeoof`. The Production ref
`hzpaxwnswiokkpxurlro` appears in no local link state, environment file, config
file or Gate 2.5 command log.

### Read-only limitations

- Privilege checks use the live catalog (`pg_proc`, `pg_default_acl`,
  `has_function_privilege`, schema privileges), not destructive calls.
- The reviewer did **not** execute functions as `anon` or `authenticated`
  because that requires role switching and would exceed a strictly read-only
  `--read-only` session. The ACL and body analysis is static.
- The reviewer did **not** create users, rides, fares, payments or test data.
- No live cross-user IDOR test was run; the `cancel_ride` finding is proven by
  code inspection and PostgreSQL NULL-comparison semantics.

---

## 3. Root cause: default privileges and the `anon` ACL

Live ACL for all 26 flagged functions:

```text
{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
```

- `PUBLIC` is **not** granted on the 26 flagged functions.
- `anon`, `authenticated` and `service_role` are all explicitly granted.
- The migration pattern is:

```sql
revoke all on function public.example(...) from public;
grant execute on function public.example(...) to authenticated;
```

That removes the pseudo-role `PUBLIC` but leaves the separate `anon` grant that
came from Supabase's default privileges.

Live default ACL evidence:

```text
public | grantor=postgres | type=f |
{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}

public | grantor=supabase_admin | type=f |
{postgres=X/supabase_admin,anon=X/supabase_admin,
 authenticated=X/supabase_admin,service_role=X/supabase_admin}
```

Consequences:

- Every new `public` function is callable by `anon` unless the migration
  explicitly revokes `anon`.
- `has_function_privilege('anon', p.oid, 'EXECUTE')` is true for all 26.
- The advisor's "Public Can Execute" label is accurate in effect, even though
  the SQL privilege is attached to `anon` rather than `PUBLIC`.

**Fix direction:** explicitly `revoke execute ... from anon` on every function
that does not need anonymous access, and explicitly `revoke execute ... from
anon, authenticated` on service-role-only functions. Do not rely on
`revoke ... from public` alone.

---

## 4. Current grant and hardening matrix

All 26 functions are owned by `postgres`, are `SECURITY DEFINER`, and have an
explicit `search_path`. All 26 currently have:

| Grantee | EXECUTE |
|---|---|
| `PUBLIC` | No |
| `anon` | **Yes** |
| `authenticated` | **Yes** |
| `service_role` | **Yes** |

`search_path` values:

- `public, pg_temp` for most functions.
- `public, extensions, pg_temp` for functions using PostGIS.

`anon` and `authenticated` have **no `CREATE` privilege** on `public`,
`extensions`, `private`, `auth` or `storage`. `pg_temp` is last. The explicit
`search_path` settings are therefore safe against object-shadowing by normal API
roles.

### Summary table

| # | Function | Signature | Primary classification | Risk | Web frontend uses it |
|---:|---|---|---|---|---|
| 1 | `accept_ride_offer` | `(p_ride_id uuid)` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | Yes |
| 2 | `admin_dashboard_metrics` | `()` | SHOULD REVOKE PUBLIC/ANON | Low | Yes |
| 3 | `admin_publish_fare_rule` | `(uuid, uuid, numeric x7, integer)` | SHOULD REVOKE PUBLIC/ANON | Medium | Yes |
| 4 | `admin_refund_payment` | `(uuid, numeric, text)` | SHOULD REVOKE PUBLIC/ANON | Medium | No |
| 5 | `admin_revenue_series` | `(integer)` | SHOULD REVOKE PUBLIC/ANON | Low | Yes |
| 6 | `admin_review_driver` | `(uuid, text, text)` | SHOULD REVOKE PUBLIC/ANON | Medium | Yes |
| 7 | `admin_review_payout` | `(uuid, text, text, text)` | SHOULD REVOKE PUBLIC/ANON | Medium | Yes |
| 8 | `cancel_ride` | `(uuid, text)` | REQUIRES CODE FIX | Medium | Yes |
| 9 | `complete_ride` | `(uuid)` | REQUIRES CODE FIX | Low | Yes |
| 10 | `confirm_cash_payment` | `(uuid)` | REQUIRES CODE FIX | Low | Yes |
| 11 | `decline_ride_offer` | `(uuid, text)` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | Yes |
| 12 | `expire_stale_offers` | `()` | SHOULD BE MOVED TO PRIVATE SCHEMA | Medium | No |
| 13 | `get_driver_offers` | `()` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | Yes |
| 14 | `get_driver_summary` | `()` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | Yes |
| 15 | `get_nearby_driver_counts` | `(double precision, double precision)` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | No |
| 16 | `get_ride_detail` | `(uuid)` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | Yes |
| 17 | `mark_driver_arrived` | `(uuid)` | REQUIRES CODE FIX | Low | Yes |
| 18 | `mark_driver_arriving` | `(uuid)` | REQUIRES CODE FIX | Low | Yes |
| 19 | `quote_ride` | `(uuid, double precision x4)` | SAFE TO KEEP EXPOSED | Low | Yes |
| 20 | `rate_ride` | `(uuid, smallint, text, text[])` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | No |
| 21 | `request_ride` | `(uuid, double precision x4, text x2, payment_method, uuid, text)` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low-Medium | Yes |
| 22 | `set_driver_availability` | `(driver_availability)` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | Yes |
| 23 | `set_location_consent` | `(boolean)` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | Yes |
| 24 | `start_ride` | `(uuid)` | REQUIRES CODE FIX | Low | Yes |
| 25 | `submit_driver_application` | `()` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | Yes |
| 26 | `update_driver_location` | `(double precision, double precision, numeric x3)` | SHOULD BE RESTRICTED TO AUTHENTICATED | Low | Yes |

### All 52 advisor findings

Each row below represents exactly two findings: the `anon_...` and
`authenticated_...` executable-security-definer lints for the same function.

| Finding range | Function | Advisor findings |
|---|---|---|
| F01-F02 | `accept_ride_offer` | anon + authenticated SECURITY DEFINER |
| F03-F04 | `admin_dashboard_metrics` | anon + authenticated SECURITY DEFINER |
| F05-F06 | `admin_publish_fare_rule` | anon + authenticated SECURITY DEFINER |
| F07-F08 | `admin_refund_payment` | anon + authenticated SECURITY DEFINER |
| F09-F10 | `admin_revenue_series` | anon + authenticated SECURITY DEFINER |
| F11-F12 | `admin_review_driver` | anon + authenticated SECURITY DEFINER |
| F13-F14 | `admin_review_payout` | anon + authenticated SECURITY DEFINER |
| F15-F16 | `cancel_ride` | anon + authenticated SECURITY DEFINER |
| F17-F18 | `complete_ride` | anon + authenticated SECURITY DEFINER |
| F19-F20 | `confirm_cash_payment` | anon + authenticated SECURITY DEFINER |
| F21-F22 | `decline_ride_offer` | anon + authenticated SECURITY DEFINER |
| F23-F24 | `expire_stale_offers` | anon + authenticated SECURITY DEFINER |
| F25-F26 | `get_driver_offers` | anon + authenticated SECURITY DEFINER |
| F27-F28 | `get_driver_summary` | anon + authenticated SECURITY DEFINER |
| F29-F30 | `get_nearby_driver_counts` | anon + authenticated SECURITY DEFINER |
| F31-F32 | `get_ride_detail` | anon + authenticated SECURITY DEFINER |
| F33-F34 | `mark_driver_arrived` | anon + authenticated SECURITY DEFINER |
| F35-F36 | `mark_driver_arriving` | anon + authenticated SECURITY DEFINER |
| F37-F38 | `quote_ride` | anon + authenticated SECURITY DEFINER |
| F39-F40 | `rate_ride` | anon + authenticated SECURITY DEFINER |
| F41-F42 | `request_ride` | anon + authenticated SECURITY DEFINER |
| F43-F44 | `set_driver_availability` | anon + authenticated SECURITY DEFINER |
| F45-F46 | `set_location_consent` | anon + authenticated SECURITY DEFINER |
| F47-F48 | `start_ride` | anon + authenticated SECURITY DEFINER |
| F49-F50 | `submit_driver_application` | anon + authenticated SECURITY DEFINER |
| F51-F52 | `update_driver_location` | anon + authenticated SECURITY DEFINER |

---

## 5. Detailed findings by function

### 5.1 Pricing and passenger functions

#### `quote_ride(p_service_type_id uuid, p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng)`

- **Security:** `SECURITY DEFINER`, `STABLE`, `search_path=public, extensions, pg_temp`.
- **Grants:** anon, authenticated, service_role; PUBLIC no.
- **Findings:** F37 anon, F38 authenticated.
- **Authorization:** none by design. The function reads active service types,
  operating areas and fare rules, validates coordinate ranges, and computes a
  quote. It does not read or write user data.
- **Bypass analysis:** callers can choose arbitrary coordinates and service IDs,
  but only receive a price. They cannot select another user's data, mutate
  rides, or read PII. The fare rule id/version and commission rate are exposed,
  which is business-sensitive but not personal data.
- **Frontend:** `apps/web/components/ride/ride-planner.tsx` calls `quote_ride`
  without a login check, so anonymous pricing is an intentional product path.
- **Risk:** Low.
- **Classification:** **SAFE TO KEEP EXPOSED**.
- **Remediation:** keep `anon` EXECUTE while the pre-login quote UI exists. Add
  edge/network rate limiting and monitor quote volume. If product later
  requires login before pricing, revoke `anon` and update the UI. The advisor
  will continue to report this function by design.

#### `get_nearby_driver_counts(p_lat double precision, p_lng double precision)`

- **Security:** `SECURITY DEFINER`, `STABLE`, `search_path=public, extensions, pg_temp`.
- **Findings:** F29 anon, F30 authenticated.
- **Authorization:** explicit `auth.uid() is null` rejection. No role-specific
  check beyond authentication.
- **Data:** returns only aggregate available-driver counts per vehicle category
  within the configured radius. No driver IDs, names, phones or exact
  locations.
- **Bypass analysis:** arbitrary coordinates can be probed, but results are
  counts only. The function does not validate coordinate ranges, so invalid
  values can produce a PostGIS error; that is a robustness issue, not an
  authorization bypass.
- **Frontend:** no current web call site found.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`. Add coordinate range
  validation in the same hardening migration if the function is retained.

#### `request_ride(...)`

- **Signature:** `(p_service_type_id uuid, p_pickup_lat, p_pickup_lng,
  p_pickup_address text, p_dropoff_lat, p_dropoff_lng, p_dropoff_address text,
  p_payment_method payment_method, p_client_request_id uuid,
  p_promotion_code text)`.
- **Security:** `SECURITY DEFINER`, `search_path=public, extensions, pg_temp`.
- **Findings:** F41 anon, F42 authenticated.
- **Authorization:** explicit `auth.uid() is null`; active profile check; active
  ride check; idempotency by `client_request_id`; promotion validation.
- **Bypass analysis:** a caller cannot request a ride as another user; the
  passenger id is always `auth.uid()`. Promotion codes are validated against
  service/area/usage/per-user limits. The known gap is that `p_payment_method`
  is accepted as any enum value and is not checked against
  `payments.enabled_methods` (currently cash only). That is a business/financial
  validation gap, not an identity bypass.
- **Frontend:** `ride-planner.tsx` calls it for the signed-in passenger.
- **Risk:** Low security; Medium business risk from unconfigured payment
  methods.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`. Separately validate
  `p_payment_method` against enabled methods (manual review, not part of the
  ACL-only fix).

#### `get_ride_detail(p_ride_id uuid)`

- **Security:** `SECURITY DEFINER`, `STABLE`, `search_path=public, extensions, pg_temp`.
- **Findings:** F31 anon, F32 authenticated.
- **Authorization:** explicit `auth.uid() is null`; then passenger, assigned
  driver, or platform owner only. Driver id is compared with
  `coalesce(..., zero-uuid)`, so the null case is safe.
- **Data:** returns ride addresses, fare, counterpart name/phone/avatar, driver
  location for the passenger while the ride is active, and event history.
- **Bypass analysis:** no arbitrary ride read was found. A non-participant gets
  the same `Ride not found` error as a nonexistent ride.
- **Frontend:** used by passenger and driver consoles.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `cancel_ride(p_ride_id uuid, p_reason text)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F15 anon, F16 authenticated.
- **Authorization:** explicit `auth.uid() is null`; owner bypass; then:

```sql
if not v_is_owner
   and v_uid <> v_ride.passenger_id
   and v_uid <> v_ride.driver_id then
  raise exception 'Ride not found';
end if;
```

- **Bypass analysis — real finding:** `rides.driver_id` is NULL while a ride is
  `searching`. For an authenticated non-participant, the final comparison
  `v_uid <> NULL` evaluates to NULL, so the whole `IF` condition is NULL and
  the exception is **not raised**. Any authenticated user who knows a
  `searching` ride UUID can cancel another passenger's ride. The UUID is
  unguessable, so practical exploitability depends on ride-ID disclosure, but
  this is a genuine authorization bug.
- **Frontend:** passenger cancellation in `ride-planner.tsx`.
- **Risk:** Medium (conditional on ride-ID disclosure).
- **Classification:** **REQUIRES CODE FIX**.
- **Remediation:** use `is distinct from` or an explicit null-safe check, for
  example:

```sql
if not v_is_owner
   and v_uid is distinct from v_ride.passenger_id
   and v_uid is distinct from v_ride.driver_id then
  raise exception 'Ride not found';
end if;
```

  Also revoke `anon` immediately as defense in depth.

#### `rate_ride(p_ride_id uuid, p_stars smallint, p_comment text, p_tags text[])`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F39 anon, F40 authenticated.
- **Authorization:** explicit `auth.uid() is null`; passenger of the completed
  ride only; stars 1-5; unique rating per ride.
- **Bypass analysis:** `passenger_id` is non-null and compared directly, so no
  NULL bypass. Drivers cannot rate their own ride through this function.
- **Frontend:** no current web call site found.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`.

### 5.2 Driver offer and ride-lifecycle functions

#### `get_driver_offers()`

- **Security:** `SECURITY DEFINER`, `STABLE`, `search_path=public, extensions, pg_temp`.
- **Findings:** F25 anon, F26 authenticated.
- **Authorization:** explicit `auth.uid() is null`; approved driver check.
- **Data:** only offers where `driver_id = auth.uid()`, joined to the ride and
  service type.
- **Bypass analysis:** no driver-id parameter; cannot read another driver's
  offers.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `accept_ride_offer(p_ride_id uuid)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F01 anon, F02 authenticated.
- **Authorization:** explicit `auth.uid() is null`; approved and online driver;
  ride must be `searching`; the pending offer must belong to the caller; expiry
  checked.
- **Bypass analysis:** no argument allows accepting another driver's offer.
  Row locks make the acceptance atomic.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `decline_ride_offer(p_ride_id uuid, p_reason text)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F21 anon, F22 authenticated.
- **Authorization:** explicit `auth.uid() is null`; update is restricted to the
  caller's own pending offer via `driver_id = v_uid`.
- **Bypass analysis:** cannot decline another driver's offer. The `p_reason`
  argument is currently unused in the update; no injection path.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `mark_driver_arriving(p_ride_id uuid)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F35 anon, F36 authenticated.
- **Authorization:** `not found or v_ride.driver_id <> v_uid`; status must be
  `accepted`.
- **Bypass analysis:** NULL-unsafe when `driver_id` is NULL, but an
  `accepted` ride is assigned a driver by `accept_ride_offer` in the same update
  that sets the status, so a NULL driver with `accepted` status is not a normal
  state. The missing explicit `v_uid is null` check is still a defense-in-depth
  defect.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **REQUIRES CODE FIX**.
- **Remediation:** add `if v_uid is null then raise ...` and use
  `v_ride.driver_id is distinct from v_uid`; revoke `anon`.

#### `mark_driver_arrived(p_ride_id uuid)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F33 anon, F34 authenticated.
- **Authorization:** same driver-id comparison; status must be
  `driver_arriving`.
- **Bypass analysis:** same NULL-unsafe ownership comparison, gated by a state
  that is only reachable after assignment.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **REQUIRES CODE FIX**.
- **Remediation:** explicit null auth guard and `is distinct from`; revoke
  `anon`.

#### `start_ride(p_ride_id uuid)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F47 anon, F48 authenticated.
- **Authorization:** driver-id comparison; status must be `driver_arrived`.
- **Bypass analysis:** same NULL-unsafe comparison, gated by a state that
  requires an assigned driver.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **REQUIRES CODE FIX**.
- **Remediation:** explicit null auth guard and `is distinct from`; revoke
  `anon`.

#### `complete_ride(p_ride_id uuid)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F17 anon, F18 authenticated.
- **Authorization:** driver-id comparison; status must be `in_progress`.
- **Bypass analysis:** same NULL-unsafe comparison, gated by an in-progress ride
  with an assigned driver. The function calculates the final fare and creates
  payment/earnings rows after the check.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **REQUIRES CODE FIX**.
- **Remediation:** explicit null auth guard and `is distinct from`; revoke
  `anon`.

#### `confirm_cash_payment(p_ride_id uuid)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F19 anon, F20 authenticated.
- **Authorization:** driver-id comparison; ride must be `completed`; payment
  method must be cash.
- **Bypass analysis:** same NULL-unsafe comparison, gated by completion. If the
  check were bypassed, the function marks cash payment paid and releases driver
  earnings.
- **Frontend:** driver console.
- **Risk:** Low (state gate), but financially sensitive.
- **Classification:** **REQUIRES CODE FIX**.
- **Remediation:** explicit null auth guard and `is distinct from`; revoke
  `anon`.

### 5.3 Driver profile, consent and location functions

#### `set_location_consent(p_consent boolean)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F45 anon, F46 authenticated.
- **Authorization:** explicit `auth.uid() is null`; caller must have a driver
  profile; updates only `user_id = v_uid`; revoking consent deletes only the
  caller's location.
- **Bypass analysis:** no user-id parameter; cannot change another driver.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `set_driver_availability(p_availability driver_availability)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F43 anon, F44 authenticated.
- **Authorization:** explicit `auth.uid() is null`; own driver profile row;
  rejects `busy`; blocks changes during an active ride; requires approval,
  location consent and an approved active vehicle before `online`.
- **Bypass analysis:** no arbitrary driver id. The state checks prevent an
  unapproved driver from going online.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `update_driver_location(...)`

- **Signature:** `(p_lat double precision, p_lng double precision,
  p_heading numeric, p_speed_mps numeric, p_accuracy_m numeric)`.
- **Security:** `SECURITY DEFINER`, `search_path=public, extensions, pg_temp`.
- **Findings:** F51 anon, F52 authenticated.
- **Authorization:** explicit `auth.uid() is null`; approved driver; consent
  present; availability must be `online` or `busy`; updates only the caller's
  location and active ride track.
- **Bypass analysis:** no driver-id parameter; coordinates validated for range.
  A driver cannot write another driver's location. The 4-second/25-metre
  throttle is a rate limit, not an authorization control.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `get_driver_summary()`

- **Security:** `SECURITY DEFINER`, `STABLE`, `search_path=public, pg_temp`.
- **Findings:** F27 anon, F28 authenticated.
- **Authorization:** explicit `auth.uid() is null`; own driver profile only.
- **Data:** own rating, trips, acceptance rate, earnings, balance and payouts.
- **Bypass analysis:** no user-id parameter.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `submit_driver_application()`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F49 anon, F50 authenticated.
- **Authorization:** explicit `auth.uid() is null`; own driver profile; rejects
  already approved/suspended; requires an active vehicle and three document
  types.
- **Bypass analysis:** no arbitrary driver id. A user cannot submit another
  driver's application.
- **Frontend:** driver console.
- **Risk:** Low.
- **Classification:** **SHOULD BE RESTRICTED TO AUTHENTICATED**.
- **Remediation:** revoke `anon`; keep `authenticated`.

### 5.4 Admin functions

All six admin functions begin with:

```sql
if not private.is_platform_owner(auth.uid()) then
  raise exception 'Owner access required' using errcode = '42501';
end if;
```

`private.is_platform_owner` returns false for NULL and only accepts active
`platform_owner` or `super_admin` profiles. Therefore `anon` calls are denied
at runtime even though EXECUTE is granted. The grant is still unnecessary and
should be removed.

#### `admin_dashboard_metrics()`

- **Security:** `SECURITY DEFINER`, `STABLE`, `search_path=public, pg_temp`.
- **Findings:** F03 anon, F04 authenticated.
- **Authorization:** owner guard.
- **Data:** aggregate passenger/driver/ride/revenue metrics.
- **Frontend:** admin console.
- **Risk:** Low.
- **Classification:** **SHOULD REVOKE PUBLIC/ANON**.
- **Remediation:** revoke `anon`; keep `authenticated` so the admin console can
  call it through the owner's session.

#### `admin_revenue_series(p_days integer)`

- **Security:** `SECURITY DEFINER`, `STABLE`, `search_path=public, pg_temp`.
- **Findings:** F09 anon, F10 authenticated.
- **Authorization:** owner guard; `p_days` restricted to 1-365.
- **Data:** daily gross and commission series.
- **Frontend:** admin console.
- **Risk:** Low.
- **Classification:** **SHOULD REVOKE PUBLIC/ANON**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `admin_review_driver(p_driver_id uuid, p_action text, p_reason text)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F11 anon, F12 authenticated.
- **Authorization:** owner guard; action allowlist; driver row lock; approve
  requires active vehicle and three document types.
- **Data modification:** approval/rejection/suspension/reinstatement, document
  and vehicle status updates, notifications.
- **Frontend:** admin console.
- **Risk:** Medium (account-state changes), but owner-only.
- **Classification:** **SHOULD REVOKE PUBLIC/ANON**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `admin_publish_fare_rule(...)`

- **Signature:** `(p_service_type_id uuid, p_operating_area_id uuid,
  p_base_fare numeric, p_per_km numeric, p_per_minute numeric,
  p_minimum_fare numeric, p_waiting_per_minute numeric, p_cancellation_fee
  numeric, p_commission_rate numeric, p_rounding_increment integer)`.
- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F05 anon, F06 authenticated.
- **Authorization:** owner guard; active service/area checks; non-negative
  fares; commission 0-1; rounding increment bounds.
- **Data modification:** deactivates the prior active rule and inserts a new
  version.
- **Frontend:** admin console.
- **Risk:** Medium (pricing/financial), but owner-only.
- **Classification:** **SHOULD REVOKE PUBLIC/ANON**.
- **Remediation:** revoke `anon`; keep `authenticated`.

#### `admin_review_payout(p_payout_id uuid, p_action text, p_reference text, p_notes text)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F13 anon, F14 authenticated.
- **Authorization:** owner guard; action allowlist
  (`processing|paid|rejected|failed`); payout row lock.
- **Data modification:** payout status, reference, notes, processed timestamp
  and actor; notifies the driver.
- **Business-logic gap:** no state-transition validation. An owner can move a
  payout to `paid` from any prior state and without a reference. That is
  owner-authorized but should be reviewed for financial controls.
- **Frontend:** admin console.
- **Risk:** Medium (financial correctness).
- **Classification:** **SHOULD REVOKE PUBLIC/ANON**.
- **Secondary classification:** NEEDS MANUAL REVIEW (payout state machine).
- **Remediation:** revoke `anon`; keep `authenticated`; separately enforce
  allowed prior states and require a reference for `paid`.

#### `admin_refund_payment(p_payment_id uuid, p_amount numeric, p_reason text)`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F07 anon, F08 authenticated.
- **Authorization:** owner guard; positive amount; payment row lock; only paid
  payments; cumulative refund cannot exceed payment amount.
- **Data modification:** updates `payments.refunded_amount/status` and writes an
  audit row.
- **Business-logic gap:** does not reverse `driver_earnings`, does not adjust
  paid `payouts`, and does not call a payment provider. This is a financial
  reconciliation gap, already noted in the project audit.
- **Frontend:** no current web call site found.
- **Risk:** Medium (financial correctness).
- **Classification:** **SHOULD REVOKE PUBLIC/ANON**.
- **Secondary classification:** NEEDS MANUAL REVIEW (refund/earnings
  reconciliation).
- **Remediation:** revoke `anon`; keep `authenticated`; separately design the
  refund/earnings/payout reversal flow.

### 5.5 Internal maintenance function

#### `expire_stale_offers()`

- **Security:** `SECURITY DEFINER`, `search_path=public, pg_temp`.
- **Findings:** F23 anon, F24 authenticated.
- **Authorization:** **none**. The function has no `auth.uid()` check and no
  role check.
- **Data modification:** expires all stale pending offers, re-dispatches rides
  with no remaining offers, and sets `no_driver_found` when dispatch returns 0.
- **Bypass analysis:** any `anon` or `authenticated` caller can invoke it. It
  only expires offers whose `expires_at <= now()`, so it cannot expire a live
  offer early, but it can force dispatch churn and state transitions on other
  users' rides. It is intended to be a scheduled service-role task.
- **Frontend:** no web call site; no scheduler found in this repository.
- **Risk:** Medium.
- **Classification:** **SHOULD BE MOVED TO PRIVATE SCHEMA**.
- **Secondary classification:** REQUIRES CODE FIX (explicit service-role guard).
- **Remediation:** immediately revoke `anon` and `authenticated`, keep
  `service_role`; preferably move the function to `private` and grant only
  `service_role`. Add an explicit guard if it remains in `public`.

---

## 6. Cross-cutting observations

### 6.1 Positive controls already present

- All 46 `SECURITY DEFINER` functions are owned by `postgres`, not an API role.
- Every flagged function sets an explicit `search_path`; none relies on the
  caller's path.
- `anon` and `authenticated` have no `CREATE` on `public`, `extensions`,
  `private`, `auth` or `storage`, so schema shadowing is not available.
- No dynamic SQL, `EXECUTE format(...)`, `quote_ident` or `quote_literal` was
  found in any of the 26 flagged bodies.
- Admin RPCs consistently call `private.is_platform_owner(auth.uid())`, which
  rejects NULL and non-owner roles.
- Row-level ownership checks are present in the driver, passenger and ride
  functions; the main exceptions are the NULL-unsafe comparisons noted above.

### 6.2 Additional observation outside the 52 findings

`private` schema `USAGE` is granted to `anon` and `authenticated` by
`20261203120100_platform_reconciliation.sql`. The `private` schema is not
normally exposed through PostgREST, so this is not directly API-reachable, but
the grant is broader than necessary. If the API schema configuration ever
changes, private helpers such as `is_platform_owner`, `is_approved_driver`,
`ride_is_active` and `setting_numeric` would become reachable. Consider granting
`private` usage only to `service_role` and the specific roles that need it.

### 6.3 Why the 26 `authenticated` findings are not all defects

For most application RPCs, `authenticated` EXECUTE is the intended boundary;
the function then checks ownership/role internally. Removing `authenticated`
would break the passenger/driver/admin consoles. The advisor finding is a
warning about `SECURITY DEFINER` plus broad EXECUTE, not proof of a bypass. The
review therefore distinguishes:

- functions where `authenticated` is correct but `anon` is not;
- admin functions where `authenticated` is acceptable only because of the
  internal owner guard;
- `expire_stale_offers`, where even `authenticated` is wrong;
- `quote_ride`, where both roles are intentional.

---

## 7. Suggested migration plan (NOT created, NOT applied)

This is a proposed sequence only. No migration file was created and no SQL was
executed.

### M1 - Revoke `anon` from non-public RPCs

For every flagged function except `quote_ride`:

```sql
revoke execute on function public.<function>(<signature>) from anon;
```

Keep `authenticated` and `service_role` where the current application needs
them. This removes 25 of the 26 `anon` findings but leaves the 25
`authenticated` findings, because authenticated EXECUTE is the intended
application boundary. Combined with M2, the expected residual is 26 warnings:
one `anon` warning for `quote_ride` and 25 `authenticated` warnings.

### M2 - Restrict `expire_stale_offers`

```sql
revoke execute on function public.expire_stale_offers() from anon, authenticated;
grant execute on function public.expire_stale_offers() to service_role;
```

If the function is moved to `private`, grant schema usage and function EXECUTE
only to `service_role`, and update the scheduler/caller.

### M3 - Fix NULL-unsafe authorization

- `cancel_ride`: replace `v_uid <> v_ride.driver_id` with
  `v_uid is distinct from v_ride.driver_id` (and the passenger comparison for
  consistency).
- `mark_driver_arriving`, `mark_driver_arrived`, `start_ride`, `complete_ride`,
  `confirm_cash_payment`: add an explicit `v_uid is null` rejection and use
  `is distinct from` for the driver ownership check.
- Consider a shared helper such as `private.require_user()` in a future
  migration, but do not create it without review.

### M4 - Harden future function defaults

Add an explicit migration that revokes `anon` EXECUTE from every new public
function, or alter the relevant default privileges after confirming which
grantor owns future migrations. Do not change default privileges blindly:
Supabase's `postgres` and `supabase_admin` defaults both apply, and changing
one may not cover objects created by the other.

### M5 - Admin/financial follow-up

- Keep admin RPCs on `authenticated` behind the owner guard, or move the admin
  operations to server-side `service_role` calls if the console can be
  refactored.
- Review `admin_refund_payment` and `admin_review_payout` state machines and
  financial reconciliation.
- Review `request_ride` payment-method validation against
  `platform_settings.payments.enabled_methods`.

### M6 - Re-run verification

- Re-run `supabase db advisors --type security`.
- Re-run the ACL assertions and the RPC authorization test matrix in section 8.
- Confirm no frontend flow regressed.

---

## 8. Tests required after remediation

These tests are proposed; none were run in this read-only review.

### ACL and catalog tests

1. For every non-public RPC, assert
   `has_function_privilege('anon', oid, 'EXECUTE') = false`.
2. Assert `quote_ride` remains executable by `anon` if the anonymous pricing
   path is retained.
3. Assert `expire_stale_offers` is executable by `service_role` only.
4. Assert no flagged function has `PUBLIC` EXECUTE.
5. Assert every `SECURITY DEFINER` function still has an explicit
   `search_path`.
6. Re-run the security advisor and record the remaining findings as accepted
   exceptions, with reasons.

### Authorization matrix

| Caller | `quote_ride` | `request_ride` | `get_ride_detail` | `cancel_ride` | Driver RPCs | Admin RPCs | `expire_stale_offers` |
|---|---|---|---|---|---|---|---|
| Anonymous | Allowed (quote only) | Denied | Denied | Denied | Denied | Denied | Denied |
| Authenticated passenger | Allowed | Allowed | Own rides only | Own rides only | Denied | Denied | Denied |
| Authenticated driver | Allowed | Allowed | Assigned rides only | Assigned rides only | Own driver actions | Denied | Denied |
| Authenticated non-participant | Allowed | Allowed | Denied | Denied (after fix) | Denied | Denied | Denied |
| Platform owner | Allowed | Allowed | Any ride | Any ride | Allowed as owner | Allowed | Denied |
| `service_role` | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed |

Specific regression tests:

1. **`cancel_ride` IDOR:** authenticated user B must not cancel user A's
   `searching` ride; expect `Ride not found` and no status change.
2. **Admin guard:** authenticated non-owner must receive `42501` from all six
   admin RPCs.
3. **Driver ownership:** driver B must not mark driver A's ride arriving,
   arrived, started, completed or cash-confirmed.
4. **Ride detail privacy:** non-participant must not read counterpart phone,
   addresses or driver location.
5. **Driver application:** unapproved driver cannot go online or update
   location; approved driver with consent and vehicle can.
6. **Quote compatibility:** anonymous quote still returns the same shape and
   values for a valid service/area.
7. **Request compatibility:** signed-in passenger can still request, cancel and
   poll a ride.
8. **Admin console compatibility:** dashboard, revenue, driver review, payout
   review and fare publication still work for an owner.
9. **Financial regression:** cash completion, payment confirmation, refund and
   payout transitions still behave as designed after any business-logic fix.
10. **Advisor regression:** the expected remaining warnings are only the
    documented `quote_ride` exceptions.

---

## 9. Remaining uncertainties

1. **Anonymous quote policy:** the web UI currently quotes before login. If the
   product wants login-first pricing, `quote_ride` should also lose `anon`.
   This is a product decision, not a security requirement.
2. **Admin console reachability:** database owner guards protect the admin
   RPCs, but the client-side route protection was not re-audited here. A
   non-owner who reaches `/admin` should still be denied by the database.
3. **`expire_stale_offers` scheduler:** no scheduler was found in the
   repository. Moving the function to `private` requires confirming the future
   scheduler's role and schema access.
4. **Mobile client:** the Flutter app is still a scaffold and shows no RPC
   calls. Future mobile RPC usage may change which functions need
   `authenticated` or `anon`.
5. **`get_nearby_driver_counts`:** no current web caller was found. If it is
   removed, the corresponding finding disappears; if retained, add coordinate
   validation.
6. **`private` schema exposure:** PostgREST schema configuration was not
   queried. The default assumption is that only `public` and
   `graphql_public` are exposed, so `private` grants are not directly
   API-reachable today.
7. **Live role execution:** the review proves grants and code paths from the
   catalog, but did not execute calls as `anon`/`authenticated` because that
   would require role switching outside a read-only session.

---

## 10. Gate status

- **Gate 2:** complete on LENZI-DEV.
- **Gate 2.5:** complete; this document is the deliverable.
- **Gate 3:** **CLOSED / NOT APPROVED**. No owner, Auth users, test users,
  fares, rides, E2E tests, storage changes or deployment were performed.
- **Production:** not contacted or modified.

**No changes were made.** The next action is separate approval for any
remediation migration.
