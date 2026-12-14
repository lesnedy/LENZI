# LENZI — Pre-Apply Verification Report

> **Environment correction (2026-12-13):** This document predates the DEV/PROD
> split. Its references to `hzpaxwnswiokkpxurlro` as the development project are
> wrong: that ref is **Production**. The approved development project is
> **LENZI-DEV** `ediknwhkkiupzjjdeoof`. Follow `docs/ENVIRONMENT_SAFETY.md`; never
> link to or apply anything against `hzpaxwnswiokkpxurlro`.

**Date:** 2026-12-03
**Scope:** Read-only verification before any DEV database operation.
**Status:** No database write, auth user, owner bootstrap, fare publication or
deployment has been performed.

Official product name: **LENZI**. Technical identifiers (`lenzi_mobile`,
`tz.lenzi.lenzi_mobile`, repository directory) are unchanged.

---

## 1. Supabase project identity

### What was verified directly

| Item | Evidence | Result |
|---|---|---|
| Project reference | HTTP response header `sb-project-ref` from `https://hzpaxwnswiokkpxurlro.supabase.co/auth/v1/settings` | **`hzpaxwnswiokkpxurlro`** |
| Project display name | Operator confirmation recorded 2026-12-03 | **LENZI** |
| API reachability | `GET /auth/v1/health` | `200`, GoTrue `v2.199.0` |
| Database state | `GET /rest/v1/service_types?select=code` | `404` / `PGRST205` — table absent, project schema not applied |
| Other tables | `profiles`, `rides`, `fare_rules`, `platform_settings`, `operating_areas` | all `404` / `PGRST205` — none exist |
| Storage | `GET /storage/v1/bucket` | `200` / `[]` — no buckets configured |
| Email auth | `GET /auth/v1/settings` | `email: true`, `disable_signup: false`, `mailer_autoconfirm: false` |
| Phone auth | same | `phone: false` |
| Anonymous auth | same | `anonymous_users: false` |

### What could **not** be verified

| Item | Status | Reason |
|---|---|---|
| Organization | **Unverified** | `api.supabase.com/v1/organizations` returns `401` without a token; operator has not supplied the organization name |
| Environment label (DEV/PROD) | **Unverified** | Not stored in the repository; operator confirmed the target project name/reference but has not explicitly labelled it DEV/PROD |

The project display name **LENZI** and reference
`hzpaxwnswiokkpxurlro` are now operator-confirmed. The organization and
DEV/PROD label remain open.

Additional evidence:

- The only hosted project URL in the repository is
  `https://hzpaxwnswiokkpxurlro.supabase.co` in `apps/web/.env.local`.
- `supabase/config.toml` contains `project_id = "lenzi"`. This is the **local
  CLI project name**, not a hosted environment label.
- `supabase/.temp/project-ref` does not exist; the CLI is **not linked** to a
  hosted project.
- `supabase projects list` fails with `AccessTokenRequiredError`.
- No `SUPABASE_*` environment variables are set. `~/.supabase` contains only
  `telemetry.json`; there is no `access-token` file.
- `GET https://api.supabase.com/v1/projects/hzpaxwnswiokkpxurlro` returns
  `401 Unauthorized` without a personal access token.
- DNS resolves the project hostname to Cloudflare addresses; it does not reveal
  a project or organization name.

### Classification

Supabase does not attach a built-in `DEV`/`PROD` label to a project. The
classification is organizational, so it must come from the Dashboard or the
account owner. The project is **empty and reachable**, which is consistent with
a fresh development project, but **empty does not prove DEV**. It could be a
production project before setup. Therefore the environment is classified as
**UNCONFIRMED — do not treat as DEV until confirmed in the Supabase Dashboard**.

---

## 2. `supabase/APPLY_ALL.sql` inspection

File: 4,549 lines, 4,035 non-empty, 169,318 bytes, generated from 9 migrations
and wrapped in `BEGIN; ... COMMIT;`. **Not executed.**

### 2.1 Migration order

1. `20261125120000_extensions.sql` — extensions, `private` schema, 18 enums.
2. `20261125120100_schema.sql` — 26 tables, 32 indexes, constraints.
3. `20261125120200_security.sql` — helper functions, guards, RLS, policies,
   audit triggers, profile backfill.
4. `20261125120300_ride_engine.sql` — quote, dispatch, ride lifecycle, money,
   ratings, driver location.
5. `20261125120400_admin.sql` — owner bootstrap and admin RPCs.
6. `20261125120500_storage.sql` — 4 buckets and 13 object policies.
7. `20261125120600_reference_data.sql` — 3 service types, 1 area, 10 settings.

Phase 2 migrations are also included in the regenerated `APPLY_ALL.sql`, in
this order:

8. `20261203120000_super_admin_role.sql` — adds the `super_admin` enum value.
9. `20261203120100_platform_reconciliation.sql` — adds `complaints` and
   `ride_locations`, five compatibility views, the `vehicle_id` document link,
   payment/assignment validation, and verification hardening.

The complete post-Phase-2 inventory is in `docs/SCHEMA_INVENTORY.md`; the
implementation report is `docs/DATABASE_IMPLEMENTATION_REPORT.md`.

### 2.2 Tables (26 base; 28 after Phase 2)

| Table | Cols | Purpose |
|---|---:|---|
| `profiles` | 17 | One row per auth user; role, status, language, contact |
| `driver_profiles` | 23 | Driver approval, availability, rating, location, vehicle link |
| `vehicles` | 18 | Driver vehicles, category, plate, verification |
| `driver_documents` | 12 | Licence, ID, insurance, registration, photos |
| `service_types` | 11 | Boda, Bajaji, Car definitions |
| `operating_areas` | 15 | Chunya boundary/center |
| `fare_rules` | 21 | Versioned fares per service/area |
| `platform_settings` | 7 | Matching, pricing, payments, support settings |
| `promotions` | 21 | Discount codes and limits |
| `rides` | 41 | Ride request, status, fare, timestamps, participants |
| `ride_offers` | 11 | Driver offers and expiry |
| `ride_events` | 9 | Status transition history |
| `ride_messages` | 5 | In-ride messages |
| `driver_locations` | 7 | Latest driver position |
| `payments` | 20 | Cash/mobile-money payment records |
| `driver_earnings` | 12 | Per-ride driver earnings and commission |
| `payouts` | 14 | Driver payout requests |
| `ratings` | 8 | Passenger ratings of drivers |
| `promotion_redemptions` | 7 | Promotion usage |
| `notifications` | 11 | In-app/push/SMS records |
| `notification_deliveries` | 9 | Delivery attempts per channel |
| `device_tokens` | 7 | Push tokens |
| `support_tickets` | 12 | Support cases |
| `support_messages` | 6 | Support thread messages |
| `saved_places` | 8 | Passenger saved addresses |
| `admin_audit_logs` | 11 | Owner/admin audit trail |

All use `CREATE TABLE IF NOT EXISTS`. No table is dropped or altered.

### 2.3 Enums (18)

`user_role`, `account_status`, `driver_approval_status`,
`driver_availability`, `vehicle_category`, `document_type`,
`document_status`, `ride_status`, `ride_offer_status`, `payment_method`,
`payment_provider`, `payment_status`, `earning_status`, `payout_status`,
`notification_channel`, `support_status`, `support_priority`, `discount_type`.

Created inside `DO` blocks that swallow `duplicate_object`. If an enum already
exists with a different value set, it is **not** modified; later statements can
then fail.

### 2.4 Functions (44)

43 are `SECURITY DEFINER` with an explicit `search_path`; only
`public.set_updated_at` is invoker.

| Area | Functions |
|---|---|
| Authorization/guards | `is_platform_owner`, `is_approved_driver`, `is_ride_participant`, `ride_is_active`, `protect_profile_fields`, `protect_driver_fields`, `protect_vehicle_fields`, `prevent_ride_tampering`, `validate_ride_status_transition`, `log_ride_event`, `audit_change` |
| Identity | `handle_new_user` |
| Ride engine | `quote_ride`, `request_ride`, `dispatch_ride`, `get_nearby_driver_counts`, `get_driver_offers`, `accept_ride_offer`, `decline_ride_offer`, `mark_driver_arriving`, `mark_driver_arrived`, `start_ride`, `complete_ride`, `cancel_ride`, `confirm_cash_payment`, `rate_ride`, `get_ride_detail`, `expire_stale_offers` |
| Driver | `set_location_consent`, `set_driver_availability`, `update_driver_location`, `get_driver_summary`, `submit_driver_application` |
| Admin | `bootstrap_platform_owner`, `admin_review_driver`, `admin_publish_fare_rule`, `admin_review_payout`, `admin_refund_payment`, `admin_dashboard_metrics`, `admin_revenue_series` |
| Money | `settle_payment` |
| Utility | `setting_numeric`, `notify_user`, `set_updated_at` |

All are `CREATE OR REPLACE`, so applying to a non-empty project would replace
existing function bodies.

### 2.5 Triggers (7 static + 8 audit)

| Trigger | Table | Timing |
|---|---|---|
| `on_auth_user_created` | `auth.users` | after insert |
| `protect_profile_fields` | `profiles` | before update |
| `protect_driver_fields` | `driver_profiles` | before update |
| `protect_vehicle_fields` | `vehicles` | before insert/update |
| `prevent_ride_tampering` | `rides` | before update |
| `validate_ride_status_transition` | `rides` | before update of status |
| `log_ride_event` | `rides` | after insert/update of status |
| `audit_change` | `profiles`, `driver_profiles`, `vehicles`, `driver_documents`, `fare_rules`, `platform_settings`, `promotions`, `payouts` | after insert/update/delete |

### 2.6 RLS policies (60 = 47 public + 13 storage)

**Public tables (47)**

| Table | Policies |
|---|---|
| `profiles` | select own/owner; update own/owner |
| `driver_profiles` | select own/owner; update own/owner; owner insert |
| `vehicles` | select own/owner; insert own; update own/owner; delete own pending |
| `driver_documents` | select own/owner; insert own; owner update |
| `service_types` | public read; owner write |
| `operating_areas` | public read; owner write |
| `fare_rules` | owner all (not exposed to passengers/drivers) |
| `platform_settings` | public read; owner write |
| `promotions` | public read active; owner write |
| `rides` | participant read; owner update |
| `ride_offers` | driver/owner read |
| `ride_events` | participant read |
| `ride_messages` | participant read/insert |
| `driver_locations` | authorized read; own insert/update |
| `payments` | authorized read |
| `driver_earnings` | own/owner read |
| `payouts` | own/owner read; owner write |
| `ratings` | involved read |
| `promotion_redemptions` | own read |
| `notifications` | own read; own update read flag |
| `notification_deliveries` | owner all |
| `device_tokens` | own all |
| `support_tickets` | own/owner read; own insert; owner update |
| `support_messages` | participant read/insert |
| `saved_places` | own all |
| `admin_audit_logs` | owner read |

**Storage objects (13)**

| Bucket | Policies |
|---|---|
| `avatars` | public read; owner insert/update/delete |
| `driver-documents` | owner read/insert; owner-admin all |
| `vehicle-photos` | owner read/insert; owner-admin all |
| `support-attachments` | owner read/insert; owner-admin all |

Owner-write policies use `private.is_platform_owner()` in both `USING` and
`WITH CHECK`. `is_platform_owner` is `SECURITY DEFINER`, `stable`, with
`search_path = public, pg_temp`, and checks
`profiles.role = 'platform_owner' AND profiles.status = 'active'`.

### 2.7 Indexes (32)

Unique guards:

- `fare_rules_one_active_per_service_area`
- `rides_one_active_per_driver`
- `rides_one_active_per_passenger`

Lookup/performance: `profiles_role_status_idx`, `driver_profiles_approval_idx`,
`driver_profiles_location_gix`, `vehicles_driver_idx`,
`driver_documents_driver_idx`, `operating_areas_center_gix`,
`operating_areas_boundary_gix`, `rides_passenger_idx`, `rides_driver_idx`,
`rides_status_idx`, `rides_pickup_gix`, `rides_dropoff_gix`,
`ride_offers_driver_pending_idx`, `ride_offers_ride_idx`,
`ride_events_ride_idx`, `ride_messages_ride_idx`, `driver_locations_gix`,
`payments_ride_idx`, `payments_status_idx`, `driver_earnings_driver_idx`,
`payouts_driver_idx`, `notifications_user_idx`,
`notifications_pending_delivery_idx`, `support_tickets_user_idx`,
`support_tickets_status_idx`, `support_messages_ticket_idx`,
`saved_places_user_idx`, `admin_audit_logs_created_idx`,
`admin_audit_logs_actor_idx`.

### 2.8 Storage buckets (4)

| Bucket | Public | Limit | MIME |
|---|---|---:|---|
| `avatars` | yes | 2 MB | jpeg/png/webp |
| `driver-documents` | no | 10 MB | jpeg/png/webp/pdf |
| `vehicle-photos` | no | 10 MB | jpeg/png/webp |
| `support-attachments` | no | 10 MB | jpeg/png/webp/pdf |

Created with `ON CONFLICT (id) DO UPDATE`, so an existing bucket's public flag,
size limit and MIME list would be overwritten.

### 2.9 Seed data

- 3 service types: `boda_boda`, `bajaji`, `car`.
- 1 operating area: `Chunya mjini`, Chunya, Mbeya; center `33.4167, -8.5333`;
  radius 20,000 m.
- 10 platform settings: `matching.radius_km=7`, `matching.offer_limit=5`,
  `matching.offer_ttl_seconds=45`, `pricing.road_factor=1.35`,
  `pricing.average_speed_kmh=28`, `pricing.free_waiting_minutes=3`,
  `payments.enabled_methods=["cash"]`,
  `payments.mobile_money_configured=false`, `support.email=null`,
  `app.operating_status="pilot"`.
- **No fare rules, no demo accounts, no rides, no payments.**

### 2.10 Destructive / overwrite analysis

**No data-destructive top-level statement:**

- No `DROP TABLE`, `TRUNCATE`, `DROP SCHEMA`, `DROP DATABASE`.
- No top-level `DELETE` or `UPDATE`.
- `DELETE FROM public.driver_locations` appears 4 times, but only inside
  runtime functions (driver offline, consent revoked, driver
  rejected/suspended). It does not run during migration.

**Idempotent cleanup:**

- `DROP POLICY IF EXISTS` × 60.
- `DROP TRIGGER IF EXISTS` × 7.

On a fresh database these are no-ops. On an existing database they replace
access rules with the same names.

**Logical overwrites:**

| Operation | Effect | Risk |
|---|---|---|
| `CREATE OR REPLACE FUNCTION` × 44 | Replaces existing bodies | Behaviour change on a non-empty DB |
| `CREATE TABLE IF NOT EXISTS` × 26 | Does not alter existing tables | Shape mismatch can fail later |
| `CREATE INDEX IF NOT EXISTS` × 32 | Keeps an existing same-name index | No rebuild |
| `CREATE TYPE` in `DO` blocks | Does not modify existing enums | Value mismatch can fail later |
| `service_types ON CONFLICT DO UPDATE` | Overwrites names, descriptions, seats, sort order | Does not change `id`/`active` |
| `operating_areas ON CONFLICT DO UPDATE` | Overwrites name, district, region, center | Does not change `radius_m`/`active` |
| `storage.buckets ON CONFLICT DO UPDATE` | Overwrites public flag, limit, MIME | Can change visibility/limits |
| `platform_settings ON CONFLICT DO NOTHING` | Preserves existing settings | Safe |
| `profiles`/`driver_profiles` backfill | Inserts missing rows only | Safe |

**Main operational risk:** the file has **no `BEGIN; ... COMMIT;`**. If the SQL
Editor does not run the whole script atomically, a mid-script failure can leave
a partial schema. Recommended: run inside a transaction, or confirm the editor
executes the whole script as one transaction.

**Extension privilege:** `CREATE EXTENSION postgis` / `pgcrypto` needs an
elevated role. Supabase's `postgres` role can install them.

### 2.11 Verification after apply

A read-only check script is provided at `supabase/verify_schema.sql`. It counts
objects, lists seed rows, confirms critical functions/triggers/indexes, and
shows the expected empty state. It performs no writes.

---

## 3. Test-account creation plan (not executed)

### 3.1 Owner

1. Dashboard → Authentication → Users → create user (dev-only email, strong
   password, auto-confirm in DEV).
2. Confirm `public.profiles` exists for that UUID (created by
   `on_auth_user_created` → `handle_new_user`).
3. In SQL Editor as `postgres`:
   `select private.bootstrap_platform_owner('<auth-user-uuid>');`
4. Verify `profiles.role = 'platform_owner'` and `status = 'active'`.
5. The function writes `admin_audit_logs` and refuses if any owner already
   exists.

### 3.2 Passenger

1. Sign up at `/auth/login` with account type **passenger**.
2. Confirm email (Dashboard auto-confirm in DEV, or real email).
3. `handle_new_user` creates `profiles` with role `passenger`, status `active`.

### 3.3 Driver

1. Sign up at `/auth/login` with account type **driver**.
2. This sets `raw_user_meta_data.role = 'driver'`.
3. `handle_new_user` creates `profiles` + `driver_profiles`
   (`approval_status = 'draft'`, `availability = 'offline'`).
4. Confirm email.
5. Complete the application in `/driver` (vehicle + documents).
6. Approve from `/admin` (`admin_review_driver`).

### 3.4 Security rules

- Use dev-only email addresses and strong unique passwords.
- Never commit credentials or paste them into chat.
- Never put the service-role key in client-visible env.
- Auto-confirm only in DEV; production needs real SMTP and confirmation.
- Do not insert directly into `auth.users`; use Supabase Auth so passwords are
  hashed and triggers fire.
- Do not set `profiles.role = 'platform_owner'` manually; use the audited
  bootstrap function.
- Signup metadata is **client-controlled**. `handle_new_user` maps
  `role = 'driver'` to a driver profile, but a driver still needs approval;
  any other value (including `platform_owner`) becomes `passenger`.

**Status: no account has been created.**

---

## 4. `private.bootstrap_platform_owner(uuid)` review

### 4.1 Behaviour

```
1. Require auth.users row with p_user_id, else 'Auth user not found'.
2. Require no existing profiles.role = 'platform_owner', else
   'A platform owner already exists'.
3. UPDATE profiles SET role='platform_owner', status='active' WHERE id=p_user_id.
4. If no row updated: 'Profile not found. Sign the user up first.'
5. INSERT admin_audit_logs (actor_id=p_user_id, actor_role='platform_owner',
   action='owner.bootstrapped', after_data includes method=service_role_bootstrap).
6. Return {ok:true, ownerId}.
```

### 4.2 Security properties

| Property | Finding |
|---|---|
| Language | `plpgsql` |
| Security | `SECURITY DEFINER` (runs as function owner, bypasses RLS) |
| `search_path` | Pinned to `public, pg_temp` — good, blocks search-path hijack |
| Execute grants | `REVOKE ALL` from `public`, `anon`, `authenticated`; `GRANT EXECUTE` to `service_role` only |
| Schema | `private` — not exposed by PostgREST by default |
| Audit | Writes `admin_audit_logs` |
| Singleton | Refuses if any `platform_owner` exists |

### 4.3 Authorization requirements

- Must run as `service_role` or `postgres` (SQL Editor / service key).
- **Cannot** be called from the web or mobile app with a normal user JWT.
- The target auth user must already exist.
- The matching `profiles` row must already exist (normally via the auth
  trigger).

### 4.4 Risks and caveats

1. **Global singleton, no race guard.** The `exists` check and `UPDATE` are not
   protected by an advisory lock or a unique constraint on
   `profiles.role = 'platform_owner'`. Two concurrent service-role calls could
   both pass the check and create two owners. Low likelihood (service-role
   only), but real.
2. **No confirmation/eligibility check.** It does not verify the target user's
   email is confirmed or that the account is otherwise trusted. The operator
   must pick the right UUID.
3. **Self-attributed audit.** `actor_id` is the new owner, not the operator.
   The audit trail shows *who became owner*, not *who ran the bootstrap*.
4. **Status forced to active.** Any suspended/deactivated target becomes active
   owner.
5. **Irreversible by design.** There is no `demote`/`transfer ownership` RPC;
   changing owner later requires manual SQL.
6. **`SECURITY DEFINER` blast radius.** If the function owner is changed or the
   body is edited without review, it can promote arbitrary users.
7. **No idempotency.** Re-running after success raises
   `A platform owner already exists`.

**Status: not executed.**

---

## 5. Proposed development fares (not published)

### 5.1 Values

| Service | Base | Per km | Per min | Minimum | Waiting/min | Cancellation | Commission | Rounding |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Boda Boda | 1,000 | 800 | 0 | 1,000 | 0 | 0 | 15% | 50 |
| Bajaji | 2,000 | 1,200 | 0 | 2,000 | 0 | 0 | 15% | 50 |
| Car | 5,000 | 2,000 | 0 | 5,000 | 0 | 0 | 15% | 50 |

### 5.2 How `quote_ride` computes a fare

1. Validate coordinates and find the active service type.
2. Find the active operating area containing the pickup (boundary or radius).
3. Find the newest active `fare_rules` row for that service + area.
4. `distance = round(straight_line_km * pricing.road_factor, 2)` — road factor
   is `1.35`.
5. `duration = max(1, ceil(distance / max(avg_speed, 5) * 60))` — average speed
   is `28 km/h`.
6. `subtotal = round(base) + round(distance * per_km) + round(duration * per_minute)`.
7. `before_discount = max(subtotal, minimum_fare)`.
8. `total = ceil(before_discount / rounding_increment) * rounding_increment`.
9. `commission = round(total * commission_rate)`.
10. `driver_earnings = total - commission`.

Waiting is **0 in the quote**; it is added by `complete_ride` using
`pricing.free_waiting_minutes = 3` and `fare_rules.waiting_per_minute`.

### 5.3 Worked example (Boda, 3.2 km straight line)

- Distance with road factor: `3.2 × 1.35 = 4.32 km`.
- Duration: `ceil(4.32 / 28 × 60) = 10 min`.
- Base `1,000`; distance `round(4.32 × 800) = 3,456`; time `0`.
- Subtotal `4,456`; minimum `1,000` not applied.
- Total `ceil(4,456 / 50) × 50 = 4,500 TZS`.
- Commission `round(4,500 × 0.15) = 675`; driver earnings `3,825 TZS`.

### 5.4 Contract checks

`admin_publish_fare_rule` accepts:

```
p_service_type_id, p_operating_area_id,
p_base_fare, p_per_km, p_per_minute, p_minimum_fare,
p_waiting_per_minute, p_cancellation_fee,
p_commission_rate, p_rounding_increment default 50
```

Validations:

- Caller must be an active `platform_owner`.
- Service type and operating area must exist and be active.
- All fare fields must be `>= 0`.
- `commission_rate` must be between `0` and `1` (so `0.15`, not `15`).
- `rounding_increment` must be `> 0` and `<= 10000`.

Side effects:

- Deactivates the previous active rule for the same service + area and stamps
  `effective_to = now()`.
- Inserts a new version (`max(version) + 1`).
- Writes an audit row.

### 5.5 Risks / notes

1. **`per_minute = 0`** means trip duration does not affect price; only
   distance does. Acceptable for a pilot, but it ignores traffic.
2. **`minimum_fare = base`** means very short trips are charged the base fare.
3. **`rounding_increment = 50`** rounds **up** to the next 50 TZS.
4. **`commission_rate = 0.15`** is 15% of the rounded total, rounded to whole
   TZS.
5. **`cancellation_fee = 0`** means cancelling is free; the state machine still
   records the cancellation.
6. **`waiting_per_minute = 0`** means waiting is free even after the 3 free
   minutes.
7. **Distance is straight-line × 1.35**, not a routed distance. Fares are
   estimates and can differ from real road distance.
8. These are **development values only**, not final production pricing.

**Status: not published. `fare_rules` is expected to be empty after apply.**

---

## 6. Read-only findings and local preparation

### 6.1 Known defects (unchanged, need approval to fix)

| # | Severity | Finding |
|---|---|---|
| 1 | P0 | `request_ride` does not validate `p_payment_method` against `payments.enabled_methods` (`["cash"]`). Any enum value (`mpesa`, `airtel_money`, `mixx_by_yas`) is accepted even though mobile money is not configured. |
| 2 | P0 | `expire_stale_offers()` has no scheduler. Expired offers can leave rides in `searching` indefinitely. |
| 3 | P1 | `admin_refund_payment` updates `payments` and audit only; it does not reverse `driver_earnings` or `payouts`. |
| 4 | P1 | `/admin` has a client-side guard only; the real protection is the `is_platform_owner` check inside each RPC. Direct RPC calls are still safe, but the page shell is not server-guarded. |
| 5 | P2 | `handle_new_user` creates a profile before email confirmation. Supabase still blocks login until confirmed, but the row exists. |
| 6 | P2 | `bootstrap_platform_owner` has a theoretical double-owner race (no advisory lock / unique constraint). |
| 7 | P3 | Flutter app is still a counter scaffold; `flutter analyze` reports 2 info-level `material.dart` deprecation warnings. |

### 6.2 Local preparation completed

- `supabase/verify_schema.sql` — read-only post-apply verification script.
- `docs/APPLY_ALL_REVIEW.md` — detailed inventory.
- `docs/PRE_APPLY_VERIFICATION.md` — this report.
- LENZI branding applied to Android label, Flutter web manifest/title, app
  title, `pubspec.yaml` description and mobile README.
- LENZI palette applied to the web design tokens and illustrations:
  Navy `#101B2D`, Electric Lime `#B7F34A`, White `#FFFFFF`, Slate `#64748B`,
  Light background `#F4F7F9`.
- Git repository on `main`; `apps/web/.env.local` ignored.

### 6.3 Checks

| Check | Result |
|---|---|
| `npm run check` | pass — 18/18 tests, lint clean, typecheck clean, build success |
| `flutter test` | 1/1 passed |
| `flutter analyze` | 2 info-level deprecation warnings, exit 1 |
| `git status` | clean |

---

## 7. Approval gates

Nothing below is authorized yet:

1. Confirm `ediknwhkkiupzjjdeoof` is the **DEV** project (LENZI-DEV). The
   historical `hzpaxwnswiokkpxurlro` reference in this document is Production.
2. Approve applying `APPLY_ALL.sql`.
3. Approve creating the three auth users.
4. Approve `bootstrap_platform_owner`.
5. Approve publishing the three dev fare rules.
6. Approve any deployment.
