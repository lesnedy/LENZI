# LENZI — Database Schema Inventory

> **Environment correction (2026-12-13):** This document predates the DEV/PROD
> split. Its references to `hzpaxwnswiokkpxurlro` as the development project are
> wrong: that ref is **Production**. The approved development project is
> **LENZI-DEV** `ediknwhkkiupzjjdeoof`. Follow `docs/ENVIRONMENT_SAFETY.md`; never
> link to or apply anything against `hzpaxwnswiokkpxurlro`.

**Status:** Prepared, reviewed, **not applied**.
**Target project:** LENZI
**Project reference:** `hzpaxwnswiokkpxurlro`
**Official product name:** LENZI

No database write, auth-user creation, owner bootstrap, fare publication or
deployment has been performed. This document is the inventory used for the
Phase 4 approval gate.

---

## 1. Target project state (read-only evidence)

| Check | Evidence | Result |
|---|---|---|
| Project reference | `sb-project-ref` response header from `https://hzpaxwnswiokkpxurlro.supabase.co/auth/v1/settings` | `hzpaxwnswiokkpxurlro` |
| Project name | Operator-confirmed | **LENZI** |
| Database schema | `GET /rest/v1/service_types?select=code` | `404` / `PGRST205` — table absent |
| Other core tables | `profiles`, `rides`, `fare_rules`, `platform_settings`, `operating_areas` | all `404` / `PGRST205` — absent |
| Storage | `GET /storage/v1/bucket` | `200`, `[]` — no buckets |
| Auth | `GET /auth/v1/settings` | email enabled, signup enabled, auto-confirm off, phone/anonymous off |
| Organization | Management API | **not verified** — no access token on this machine |
| DEV/PROD label | Dashboard/organizational | **not verified** — Supabase has no built-in per-project environment tag |

**Conclusion:** the target project is empty. There is no existing schema to
reconcile, so the migration set below is the source of truth. The environment
is still classified **UNCONFIRMED** until the operator explicitly confirms it
is the DEV project.

---

## 2. Migration set

`supabase/APPLY_ALL.sql` is a generated concatenation of **all nine**
migrations in filename order, wrapped in `BEGIN; ... COMMIT;`. It is useful for
review and as a single SQL Editor fallback but is **not** a migration itself.
The ordered migration files are:

| # | File | Purpose | Applied |
|---:|---|---|---|
| 1 | `20261125120000_extensions.sql` | PostGIS, pgcrypto, `private` schema, 18 enums | No |
| 2 | `20261125120100_schema.sql` | 26 relational tables, constraints, 32 indexes | No |
| 3 | `20261125120200_security.sql` | helper functions, guards, RLS, 47 public policies, audit triggers | No |
| 4 | `20261125120300_ride_engine.sql` | quote/dispatch/ride lifecycle/payments/ratings RPCs | No |
| 5 | `20261125120400_admin.sql` | owner bootstrap, driver/fare/payout/refund/admin RPCs | No |
| 6 | `20261125120500_storage.sql` | 4 storage buckets, 13 storage policies | No |
| 7 | `20261125120600_reference_data.sql` | 3 service types, 1 operating area, 10 settings | No |
| 8 | `20261203120000_super_admin_role.sql` | adds `super_admin` to `public.user_role` | No |
| 9 | `20261203120100_platform_reconciliation.sql` | missing modules, compatibility views, security hardening | No |

---

## 3. Object summary after migrations 1–9

| Object type | Count | Notes |
|---|---:|---|
| Physical tables | 28 | 26 base + `complaints` + `ride_locations` |
| Compatibility views | 5 | no duplicate storage |
| Enums | 18 | `user_role` gains `super_admin` |
| Functions | 47 | 44 base + 3 new validation/trigger functions; 5 replaced |
| Policies | 65 | 52 public + 13 storage |
| Indexes | 39 | 32 base + 7 new |
| Triggers | 36 | 7 guards + 17 `updated_at` + 9 audit + 3 validation |
| Storage buckets | 4 | avatars, driver-documents, vehicle-photos, support-attachments |

No table, column or row is dropped, truncated or deleted by migrations 8–9.

---

## 4. Physical tables

### 4.1 Identity and verification

| Table | PK | Key foreign keys / uniqueness | Purpose |
|---|---|---|---|
| `profiles` | `id` | `id → auth.users(id)` cascade | One row per auth user; role, status, language, contact |
| `driver_profiles` | `user_id` | `user_id → profiles(id)` cascade; `approved_by → profiles(id)` | Driver approval, availability, rating, latest location |
| `vehicles` | `id` | `driver_id → driver_profiles(user_id)` cascade; unique `plate_number` | Driver vehicles; category, plate, verification |
| `driver_documents` | `id` | `driver_id → driver_profiles(user_id)` cascade; **new** `vehicle_id → vehicles(id)` cascade; unique `storage_path` | Identity and vehicle documents |
| `service_types` | `id` | unique `code` (`boda_boda`, `bajaji`, `car`) | Service catalogue and seat counts |
| `operating_areas` | `id` | unique `(name, district, region)`; `created_by → profiles(id)` | Chunya service boundary, centre and radius |
| `fare_rules` | `id` | `service_type_id`, `operating_area_id`, `created_by`; unique `(service_type_id, operating_area_id, version)` | Versioned fares per service/area |
| `platform_settings` | `key` | `updated_by → profiles(id)` | Matching, pricing, payments, support and app settings |

### 4.2 Ride, money and history

| Table | PK | Key foreign keys / uniqueness | Purpose |
|---|---|---|---|
| `rides` | `id` | passenger, driver, vehicle, service type, area, fare rule, promotion; unique `(passenger_id, client_request_id)` | Ride request, status, fare and timestamps |
| `ride_offers` | `id` | `ride_id`, `driver_id`, `vehicle_id`; unique `(ride_id, driver_id)` | Driver offers with expiry |
| `ride_events` | `id` | `ride_id`, `actor_id` | Status and event history |
| `ride_messages` | `id` | `ride_id`, `sender_id` | In-ride messages |
| `ride_locations` | `id` | `ride_id`, `driver_id` | **New** append-only GPS track for an active ride |
| `driver_locations` | `driver_id` | `driver_id → driver_profiles(user_id)` cascade | Latest position only; cleared when offline |
| `payments` | `id` | `ride_id`, `payer_id`; unique `idempotency_key` | Cash/mobile-money payment ledger |
| `driver_earnings` | `id` | `driver_id`, unique `ride_id` | Gross, commission and net earnings |
| `payouts` | `id` | `driver_id`, `processed_by` | Driver payout requests and processing |
| `ratings` | `id` | unique `ride_id`; passenger and driver | Passenger rating of a driver |
| `promotions` | `id` | service type, area, creator; unique `code` | Discount codes and limits |
| `promotion_redemptions` | `id` | promotion, user, unique `ride_id`; unique `(promotion_id, user_id, ride_id)` | Promotion usage ledger |

### 4.3 Support, notifications and audit

| Table | PK | Key foreign keys / uniqueness | Purpose |
|---|---|---|---|
| `notifications` | `id` | `user_id → profiles(id)` cascade | In-app/push notification records |
| `notification_deliveries` | `id` | `notification_id → notifications(id)` cascade | Per-channel delivery attempts |
| `device_tokens` | `id` | `user_id → profiles(id)` cascade; unique `token` | Push tokens |
| `support_tickets` | `id` | `user_id`, `ride_id`, `assigned_to` | General help-desk cases |
| `support_messages` | `id` | `ticket_id`, `sender_id` | Support thread messages |
| `complaints` | `id` | `ride_id`, `complainant_id`, `against_id`, `assigned_to` | **New** ride/conduct complaints |
| `saved_places` | `id` | `user_id → profiles(id)` cascade | Passenger saved addresses |
| `admin_audit_logs` | `id` | `actor_id → profiles(id)` set null | Append-only owner/admin audit trail |

---

## 5. Compatibility views (no duplicate storage)

| View | Canonical source | Mapping |
|---|---|---|
| `user_roles` | `profiles.role` | One row per profile; `platform_owner` and `super_admin` both expose `role = 'super_admin'`; `db_role` shows the stored label |
| `driver_vehicles` | `vehicles` | Direct projection |
| `vehicle_documents` | `driver_documents` | Projection of vehicle-linked documents plus legacy vehicle document types |
| `ride_status_history` | `ride_events` | Status/event history projection |
| `transactions` | `payments` | Payment ledger projection, including failure and idempotency fields |

All five use `security_invoker = true`, so the underlying table RLS remains in
force. They are read-only in practice: only `SELECT` is granted.

**Important reconciliation notes**

- `user_roles` is a **view**, not a many-to-many join table. LENZI currently
  stores one role per profile. If multi-role membership is required, that is a
  separate schema change and must be approved separately.
- `driver_vehicles` and `vehicle_documents` are projections over the canonical
  `vehicles` and `driver_documents` tables. Creating physical duplicates would
  split the source of truth, so they are intentionally views.
- `ride_status_history` and `transactions` are projections over the existing
  event and payment ledgers.
- `vehicle_documents` links to a specific vehicle through the new nullable
  `driver_documents.vehicle_id`; legacy vehicle document rows without a link
  are still visible when their `document_type` is a vehicle type.

---

## 6. Enums

`user_role`, `account_status`, `driver_approval_status`, `driver_availability`,
`vehicle_category`, `document_type`, `document_status`, `ride_status`,
`ride_offer_status`, `payment_method`, `payment_provider`, `payment_status`,
`earning_status`, `payout_status`, `notification_channel`, `support_status`,
`support_priority`, `discount_type`.

`user_role` values after migration 8:
`platform_owner`, `passenger`, `driver`, `super_admin`.

`platform_owner` remains the stored bootstrap label. `super_admin` is treated
as equivalent by `private.is_platform_owner` and is exposed by the `user_roles`
view. This preserves existing rows, functions and audit records.

---

## 7. Functions (47)

### Authorization and guards (14)

`private.is_platform_owner`, `private.is_approved_driver`,
`private.is_ride_participant`, `private.ride_is_active`,
`private.protect_profile_fields`, `private.protect_driver_fields`,
`private.protect_vehicle_fields`, `private.prevent_ride_tampering`,
`private.validate_ride_status_transition`, `private.log_ride_event`,
`private.audit_change`, `private.validate_ride_payment_method`,
`private.validate_ride_driver_assignment`, `private.validate_document_vehicle`.

### Identity (1)

`private.handle_new_user` — creates `profiles`, and `driver_profiles` for
driver signups. It only accepts `driver` or the default `passenger` from auth
metadata, so a signup cannot self-assign an admin role.

### Ride engine (16)

`public.quote_ride`, `private.dispatch_ride`, `public.request_ride`,
`public.get_nearby_driver_counts`, `public.get_driver_offers`,
`public.accept_ride_offer`, `public.decline_ride_offer`,
`public.mark_driver_arriving`, `public.mark_driver_arrived`,
`public.start_ride`, `public.complete_ride`, `public.cancel_ride`,
`public.confirm_cash_payment`, `public.rate_ride`, `public.get_ride_detail`,
`public.expire_stale_offers`.

### Driver operations (5)

`public.set_location_consent`, `public.set_driver_availability`,
`public.update_driver_location`, `public.get_driver_summary`,
`public.submit_driver_application`.

### Admin and money (8)

`private.bootstrap_platform_owner`, `public.admin_review_driver`,
`public.admin_publish_fare_rule`, `public.admin_review_payout`,
`public.admin_refund_payment`, `public.admin_dashboard_metrics`,
`public.admin_revenue_series`, `private.settle_payment`.

### Utility (3)

`private.setting_numeric`, `private.notify_user`, `public.set_updated_at`.

### Replaced by migration 9

- `private.is_platform_owner` — accepts `platform_owner` and `super_admin`.
- `public.update_driver_location` — also writes `ride_locations` for the active ride.
- `private.protect_driver_fields` — allows draft/rejected re-submission, blocks self-approval, invalidates approval on identity/licence changes.
- `private.protect_vehicle_fields` — invalidates approval on material vehicle changes or reactivation.
- `private.bootstrap_platform_owner` — advisory-lock serialization and both-owner-label check.

---

## 8. Triggers (36)

| Group | Trigger | Table(s) | Timing |
|---|---|---|---|
| Identity | `on_auth_user_created` | `auth.users` | after insert |
| Guard | `protect_profile_fields` | `profiles` | before update |
| Guard | `protect_driver_fields` | `driver_profiles` | before update |
| Guard | `protect_vehicle_fields` | `vehicles` | before insert/update |
| Guard | `prevent_ride_tampering` | `rides` | before update |
| Guard | `validate_ride_status_transition` | `rides` | before update of status |
| Guard | `log_ride_event` | `rides` | after insert/update of status |
| Validation | `validate_ride_payment_method` | `rides` | before insert |
| Validation | `validate_ride_driver_assignment` | `rides` | before update of driver/vehicle |
| Validation | `validate_document_vehicle` | `driver_documents` | before insert/update |
| `updated_at` | `set_updated_at` | 17 tables, including `complaints` | before update |
| Audit | `audit_change` | 9 tables, including `complaints` | after insert/update/delete |

---

## 9. RLS policy matrix

### Passenger

- Read/update own `profiles`.
- Read own rides, ride offers they are party to, ride events/messages/locations for their rides.
- Insert support tickets/messages and complaints about their own rides.
- Read own payments, notifications, saved places, device tokens, ratings they are involved in.
- Cannot read another passenger's profile, ride, payment or location.
- Cannot assign roles, approve drivers, change fares, areas or settings.

### Driver

- Read/update own `profiles` and `driver_profiles` (privileged fields protected by trigger).
- Read/insert own vehicles and documents; material changes require re-review.
- Read assigned rides, own offers, earnings, payouts and ride locations for assigned rides.
- Insert location updates only while approved, online and consented.
- Must be approved, have an approved active vehicle and be online to accept.
- Cannot self-approve driver status or self-assign `super_admin`.

### Administrator (`platform_owner` / `super_admin`)

- Read all profiles, driver profiles, vehicles, documents, rides, payments, earnings, payouts, complaints, audit logs.
- Review drivers/documents/vehicles, publish fare rules, manage operating areas and platform settings.
- Read/write admin audit logs indirectly through audited functions/triggers.
- Owner bootstrap is service-role only; no browser path.

### Storage

- `avatars`: public read; owner write under `<auth.uid()>/`.
- `driver-documents`, `vehicle-photos`, `support-attachments`: owner read/write under own path; admin read/write.
- 13 storage policies total.

---

## 10. Indexes

39 total. Key guards:

- `fare_rules_one_active_per_service_area`
- `rides_one_active_per_driver`
- `rides_one_active_per_passenger`
- `vehicles_plate_unique`
- `rides_client_request_unique`
- `payments_idempotency_unique`
- `driver_earnings.ride_id` unique
- `ratings.ride_id` unique

New in migration 9:

- `complaints_complainant_idx`
- `complaints_status_idx`
- `complaints_ride_idx` (partial)
- `ride_locations_ride_recorded_idx`
- `ride_locations_driver_idx`
- `ride_locations_gix` (GiST)
- `driver_documents_vehicle_idx` (partial)

The base schema also has lookup and geospatial indexes on profiles, driver
approval, vehicle drivers, document drivers, area centres/boundaries, ride
passenger/driver/status/pickup/dropoff, offers, events, messages, payments,
earnings, payouts, notifications, support and audit logs.

---

## 11. Seed data

- 3 service types: `boda_boda`, `bajaji`, `car`.
- 1 operating area: Chunya mjini, Chunya, Mbeya; centre `33.4167, -8.5333`;
  radius 20,000 m.
- 10 platform settings: matching radius/limit/TTL, pricing road factor/average
  speed/free waiting, `payments.enabled_methods=["cash"]`,
  mobile-money-configured false, support email null, app status `pilot`.
- **No fare rules.**
- **No demo accounts, rides, payments or test data.**

Dev fares (approved for testing, not published):

| Service | Base | Per km | Per min | Minimum | Waiting/min | Cancellation | Commission | Rounding |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Boda Boda | 1,000 | 800 | 0 | 1,000 | 0 | 0 | 15% | 50 |
| Bajaji | 2,000 | 1,200 | 0 | 2,000 | 0 | 0 | 15% | 50 |
| Car | 5,000 | 2,000 | 0 | 5,000 | 0 | 0 | 15% | 50 |

---

## 12. Security validation

| Requirement | Implementation |
|---|---|
| Passengers only own profiles/rides | `profiles_select_own_or_owner`, `profiles_update_own_or_owner`, `rides_select_participant` |
| Drivers only authorized profiles/rides/earnings | driver/vehicle/document/offer/earning policies; `is_ride_participant`; assignment checks |
| Only admins manage drivers/fares/areas/settings | owner-only policies on `driver_profiles`, `fare_rules`, `operating_areas`, `platform_settings`; audited admin RPCs |
| Drivers verified before accepting | `accept_ride_offer` checks approved + online; `set_driver_availability` checks approved vehicle and consent; `validate_ride_driver_assignment` re-checks the active account, approved driver, approved active vehicle and matching vehicle category at assignment |
| Users cannot modify privileged roles | `protect_profile_fields`; `handle_new_user` accepts only driver/passenger; `protect_driver_fields` blocks self-approval |
| Service-role key never in browser | `apps/web/.env.local` contains only the publishable key; service-role functions are server-side |
| Fare calculations server-side | `quote_ride` computes distance/duration/fare/minimum/rounding; `request_ride` recomputes and stores the server quote; `complete_ride` computes wait charge from timestamps |
| Payment amounts server-side | `complete_ride` inserts the payment from the server-calculated final fare; `confirm_cash_payment` updates that record; `settle_payment` is service-role only |
| Payment method allow-list | new `validate_ride_payment_method` trigger checks `payments.enabled_methods` |
| Owner bootstrap race | advisory transaction lock plus both-owner-label check |
| RLS helper resolution | `USAGE` on schema `private` granted to `anon` and `authenticated`; each helper still has its own `EXECUTE` grant |
| Trigger-function exposure | `EXECUTE` revoked from `PUBLIC`/`anon`/`authenticated` on all trigger functions |

### Residual security/functional gaps

1. `admin_refund_payment` updates `payments` but does not reverse
   `driver_earnings` or handle already-paid `payouts`. `admin_review_payout`
   only changes payout status; it does not allocate specific earnings rows or
   move `driver_earnings` to `paid`/`reversed`. The same available earnings can
   therefore be counted in more than one payout until this is modelled. This
   needs a product decision before production.
2. `expire_stale_offers()` has no scheduler. Rides can remain `searching`
   until the next call; a cron/edge function is required.
3. `ride_locations` accepts driver-supplied GPS points; device trust is outside
   the database. No rate limit beyond the 4-second/25-metre throttle on
   `driver_locations`.
4. `driver_documents.vehicle_id` linkage is available, but the current web
   upload form does not yet populate it. The view still exposes legacy vehicle
   document types.
5. Admin UI authorization is client-side only; database RLS/RPC checks are the
   real enforcement boundary. A server-side admin route guard should be added.
6. No DB-level single-owner unique constraint. The advisory lock prevents
   bootstrap races; an existing owner can still intentionally promote another
   `super_admin`.
7. Mobile app is still the default Flutter counter scaffold.

---

## 13. Destructive / irreversible analysis

### Migration 8

- `ALTER TYPE ... ADD VALUE IF NOT EXISTS 'super_admin'` is additive. Removing
  an enum value requires recreating the type; treat it as irreversible without
  a new migration.

### Migration 9

- No `DROP TABLE`, `TRUNCATE`, `DROP SCHEMA`, `DELETE` or data-destroying
  `UPDATE`.
- `ALTER TABLE driver_documents ADD COLUMN IF NOT EXISTS vehicle_id` is
  additive; existing rows keep `NULL`.
- `CREATE OR REPLACE FUNCTION` replaces five function bodies. This changes
  runtime behavior but does not delete data.
- `CREATE OR REPLACE VIEW` replaces five view definitions. The views are new in
  this migration, so on a fresh database this is a create.
- `DROP POLICY IF EXISTS` / `DROP TRIGGER IF EXISTS` remove and recreate only
  the named objects; no table data is touched.
- `CREATE INDEX` is non-concurrent. On a large existing database it can block
  writes; on the empty target it is immediate. For production, use
  `CREATE INDEX CONCURRENTLY` in a separate migration.
- No seed data is written by migration 9.

### Base migrations 1–7

- No top-level `DELETE`/`UPDATE`; `DELETE FROM driver_locations` exists only
  inside runtime functions.
- `service_types` and `operating_areas` use `ON CONFLICT DO UPDATE`, which can
  overwrite names/descriptions on a non-empty database.
- `storage.buckets` uses `ON CONFLICT (id) DO UPDATE`, which can change bucket
  visibility and limits.
- `APPLY_ALL.sql` is wrapped in `BEGIN`/`COMMIT`. Apply it in one session, or
  use `supabase db push --remote`, which applies one migration at a time.
- `CREATE EXTENSION postgis` / `pgcrypto` requires elevated privileges;
  Supabase's `postgres` role can install them.

### Data protection

- Take a project snapshot/backup before applying to any non-empty project.
- On the confirmed empty target, the main risk is partial application, not
  data loss.
- Apply in migration order; do not run migration 9 before the base tables
  exist.
- Verify with `supabase/verify_schema.sql` after both steps.
- Do not create users, bootstrap the owner or publish fares until verification
  passes.

---

## 14. Exact execution procedure (not executed)

### Step A — confirm the target

1. Confirm in the Supabase Dashboard that project `ediknwhkkiupzjjdeoof` is
   named **LENZI-DEV**.
2. Confirm it is the **DEV** project. If the organization uses separate
   projects, record the organization name. (`hzpaxwnswiokkpxurlro` is
   Production and must not be used.)
3. Record the confirmation in `docs/PRE_APPLY_VERIFICATION.md`.

### Step B — backup

Create a Supabase database backup/snapshot (even for an empty project) or
confirm the project is disposable.

### Step C — apply

Preferred, ordered CLI path:

```powershell
supabase link --project-ref ediknwhkkiupzjjdeoof
supabase db push --remote --dry-run
supabase db push --remote
```

**Do not substitute `hzpaxwnswiokkpxurlro`; it is Production.**

`--remote` is required in CLI 3.x, which otherwise targets the local database.
`--dry-run` lists pending migrations without applying them. The real push
applies all pending files in filename order and records their versions.

SQL Editor path, only if the CLI is unavailable:

1. Run `supabase/APPLY_ALL.sql` once. It contains all nine migrations in
   filename order inside one transaction.
2. Confirm the script finished without error and ended with `COMMIT`.

If the SQL Editor splits the script into separate transactions, stop and use
the CLI; otherwise a partial failure could leave a partial schema. Do not run
the Phase 2 files before the base schema exists.

### Step D — verify (read-only)

Run `supabase/verify_schema.sql` in the SQL Editor. Expected:

- 28 public tables, 28 with RLS.
- 18 enums.
- 47 functions.
- 65 policies.
- 5 compatibility views.
- 4 storage buckets.
- 3 service types, 1 area, 10 settings, 0 fares.
- 0 complaints, 0 ride locations.
- 0 privileged profiles before bootstrap.

### Step E — stop

Do not create auth users, bootstrap the owner, publish fares or deploy. Those
are separate approval gates.

---

## 15. Approval gates

| Gate | Operation | Status |
|---:|---|---|
| 1 | Confirm DEV project + organization | Waiting for operator |
| 2 | Apply base migrations 1–7 | Not approved |
| 3 | Apply migrations 8–9 (`super_admin`, reconciliation) | Not approved |
| 4 | Run post-apply verification | Not run |
| 5 | Create test auth users (owner, passenger, driver) | Not approved |
| 6 | Bootstrap platform owner | Not approved |
| 7 | Publish dev fare rules | Not approved |
| 8 | Run E2E ride lifecycle | Not approved |
| 9 | Deploy web/mobile | Not approved |

`supabase/APPLY_ALL.sql` covers gates 2 **and** 3 together. Do not run it
unless both gates are approved.

No gate is implicitly approved by this document.
