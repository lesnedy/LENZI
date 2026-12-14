# LENZI — Database Implementation Report

> **Environment correction (2026-12-13):** This document predates the DEV/PROD
> split. Its references to `hzpaxwnswiokkpxurlro` as the development project are
> wrong: that ref is **Production**. The approved development project is
> **LENZI-DEV** `ediknwhkkiupzjjdeoof`. Follow `docs/ENVIRONMENT_SAFETY.md`; never
> link to or apply anything against `hzpaxwnswiokkpxurlro`.

**Date:** 2026-12-03
**Target project:** LENZI
**Project reference:** `hzpaxwnswiokkpxurlro`
**Status:** Prepared and reviewed. **Nothing applied.**
**Official product name:** LENZI

---

## 1. Executive summary

The target Supabase project is **empty**: no LENZI tables, no storage buckets,
no fares, no users and no audit rows. Read-only probes returned
`PGRST205` (“table does not exist”) for every core table and `[]` for storage.

Because there is no existing schema, there is nothing to migrate or preserve in
the target yet. The implementation is delivered as an ordered migration set:

- **Base schema** — migrations 1–7.
- **Phase 2 additions and hardening** — migrations 8–9.
- **`supabase/APPLY_ALL.sql`** — generated concatenation of all nine
  migrations in order, wrapped in one transaction.

The base schema already covers 26 tables. The requested modules
`user_roles`, `driver_vehicles`, `vehicle_documents`, `ride_status_history`
and `transactions` are implemented as **compatibility views** over canonical
tables, not duplicate storage. Two genuinely missing physical tables were
added: `complaints` and `ride_locations`.

No SQL has been executed. No auth user, owner, fare or deployment exists.

---

## 2. What already exists

### In the target Supabase project

| Object | State |
|---|---|
| LENZI tables | **None** — `PGRST205` on every probe |
| Storage buckets | **None** — `GET /storage/v1/bucket` returned `[]` |
| Auth users | Not inspected beyond settings; no users created by this work |
| Fares | **None** |
| Owner | **None** |
| Schema migrations recorded | Not applied; CLI is not linked |

### In the repository

| Artifact | State |
|---|---|
| `supabase/migrations/20261125120000_extensions.sql` | Prepared, not applied |
| `supabase/migrations/20261125120100_schema.sql` | Prepared, not applied |
| `supabase/migrations/20261125120200_security.sql` | Prepared, not applied |
| `supabase/migrations/20261125120300_ride_engine.sql` | Prepared, not applied |
| `supabase/migrations/20261125120400_admin.sql` | Prepared, not applied |
| `supabase/migrations/20261125120500_storage.sql` | Prepared, not applied |
| `supabase/migrations/20261125120600_reference_data.sql` | Prepared, not applied |
| `supabase/migrations/20261203120000_super_admin_role.sql` | Prepared, not applied |
| `supabase/migrations/20261203120100_platform_reconciliation.sql` | Prepared, not applied |
| `supabase/APPLY_ALL.sql` | Generated base-schema review artifact |
| `supabase/verify_schema.sql` | Read-only post-apply verification |

---

## 3. Proposed database objects

### 3.1 Physical tables (28)

| Group | Tables |
|---|---|
| Identity and verification | `profiles`, `driver_profiles`, `vehicles`, `driver_documents`, `service_types`, `operating_areas`, `fare_rules`, `platform_settings` |
| Ride, money and history | `rides`, `ride_offers`, `ride_events`, `ride_messages`, `ride_locations`, `driver_locations`, `payments`, `driver_earnings`, `payouts`, `ratings`, `promotions`, `promotion_redemptions` |
| Support, notifications and audit | `notifications`, `notification_deliveries`, `device_tokens`, `support_tickets`, `support_messages`, `complaints`, `saved_places`, `admin_audit_logs` |

New physical tables in Phase 2:

- **`complaints`** — ride/conduct complaints with status, priority, assignee,
  resolution and timestamps. General help-desk cases remain in
  `support_tickets`.
- **`ride_locations`** — append-only GPS points for an active ride.
  `driver_locations` remains the single latest position per driver.

### 3.2 Compatibility views (5)

| View | Source | Reason |
|---|---|---|
| `user_roles` | `profiles.role` | Exposes the requested `super_admin` label while preserving the stored `platform_owner` role |
| `driver_vehicles` | `vehicles` | Requested module name without duplicating vehicle storage |
| `vehicle_documents` | `driver_documents` | Vehicle document projection; new `vehicle_id` link |
| `ride_status_history` | `ride_events` | Requested history module without duplicating events |
| `transactions` | `payments` | Requested ledger module without duplicating payments |

All views use `security_invoker = true`, so underlying RLS applies.

### 3.3 Additive column

`driver_documents.vehicle_id uuid` — nullable foreign key to `vehicles(id)`.
This links registration, insurance, photo and roadworthiness documents to a
specific vehicle without creating a duplicate `vehicle_documents` table.
Existing rows remain valid with `NULL`.

### 3.4 Enums

18 enums. `user_role` gains `super_admin`; `platform_owner` remains valid and
is treated as equivalent. No existing enum value is removed.

### 3.5 Functions, triggers and policies

| Object | Count |
|---|---:|
| Functions | 47 |
| Policies | 65 (52 public + 13 storage) |
| Triggers | 36 |
| Indexes | 39 |
| Storage buckets | 4 |

New functions in Phase 2:

- `private.validate_ride_payment_method()` — rejects a ride whose
  `payment_method` is not in `platform_settings.payments.enabled_methods`.
- `private.validate_ride_driver_assignment()` — re-checks driver approval and
  vehicle ownership/approval when a ride is assigned.
- `private.validate_document_vehicle()` — ensures a document’s `vehicle_id`
  belongs to the same driver.

Replaced functions in Phase 2:

- `private.is_platform_owner()` — accepts both owner labels.
- `public.update_driver_location()` — writes the active ride’s GPS track.
- `private.protect_driver_fields()` — allows draft/rejected re-submission,
  blocks self-approval, and invalidates approval on identity/licence changes.
- `private.protect_vehicle_fields()` — invalidates approval on material vehicle
  changes or reactivation.
- `private.bootstrap_platform_owner()` — advisory-lock serialization and
  both-owner-label check.

---

## 4. Security review

### 4.1 Role model

- **passenger** — own profile, own rides, own payments/notifications, complaints
  about own rides, support tickets.
- **driver** — own profile and driver profile, own vehicles/documents, assigned
  rides, own offers/earnings/payouts, active-ride location writes.
- **platform_owner / super_admin** — administrative read/write access, driver
  review, fare publication, area/settings management, audit logs.

### 4.2 Enforced controls

- `profiles.role` cannot be self-escalated: `protect_profile_fields` restores
  the stored role/status/email for non-owners.
- `handle_new_user` maps only `driver` or default `passenger` from signup
  metadata. A signup cannot request `platform_owner` or `super_admin`.
- Driver self-approval is blocked. A driver may only move a `draft` or
  `rejected` application to `pending`; approval remains an owner action.
- Driver acceptance requires `approval_status = 'approved'`,
  `availability = 'online'`, and an approved active vehicle.
- New assignment trigger re-checks the active account, driver approval and an
  approved active vehicle whose category matches the ride's service type at the
  moment `rides.driver_id` / `vehicle_id` are written.
- Material identity/licence or vehicle changes reset approval to `pending`
  (or leave a suspension in place), so edits cannot preserve a stale approval.
- Payment methods are checked server-side against the enabled-method list.
- Fare quotes are computed server-side in `quote_ride`; `request_ride` stores
  that server quote; `complete_ride` computes waiting time from `arrived_at` /
  `started_at` timestamps, not client input.
- Payment rows and driver earnings are created by security-definer functions,
  not by browser inserts.
- Service-role functions (`bootstrap_platform_owner`, `dispatch_ride`,
  `settle_payment`, `expire_stale_offers`) are not granted to browsers.
- RLS and storage policies can resolve `private.is_platform_owner()` because
  `USAGE` on the `private` schema is granted to `anon`/`authenticated`; function
  execution remains individually granted.
- `EXECUTE` is revoked from `PUBLIC`, `anon` and `authenticated` on every
  trigger function.
- `apps/web/.env.local` contains only the publishable key; no service-role key
  is present in client code.

### 4.3 RLS coverage

All 28 physical tables have RLS enabled. Five compatibility views are
`security_invoker` and read-only. Storage has 13 policies across four buckets.

### 4.4 Known residual gaps

1. `admin_refund_payment` does not reverse `driver_earnings` or adjust paid
   `payouts`. `admin_review_payout` changes payout status only; it does not
   allocate earnings rows or mark them `paid`/`reversed`, so the same available
   earnings could be counted in multiple payouts. This needs a product decision
   before production.
2. `expire_stale_offers()` has no scheduler; rides can stay `searching`.
3. `ride_locations` trusts driver-supplied coordinates; device integrity and
   rate limiting are outside the database.
4. The web upload form does not yet set `driver_documents.vehicle_id`; the view
   still exposes legacy vehicle document types.
5. Admin UI authorization is client-side only; database RLS/RPCs are the real
   boundary. A server-side admin guard is still needed.
6. No DB-level single-owner unique constraint; the advisory lock prevents
   bootstrap races, and an existing owner can intentionally promote another
   `super_admin`.
7. The Flutter app is still the default counter scaffold.

---

## 5. Destructive and irreversible analysis

### Phase 2 (migrations 8–9)

- No `DROP TABLE`, `TRUNCATE`, `DROP SCHEMA`, `DELETE` or data-destroying
  `UPDATE`.
- `ALTER TYPE ... ADD VALUE` is additive but effectively irreversible without
  recreating the enum type.
- `ALTER TABLE driver_documents ADD COLUMN IF NOT EXISTS vehicle_id` is
  additive.
- `CREATE OR REPLACE FUNCTION` changes five function bodies; no data loss.
- `CREATE OR REPLACE VIEW` creates/replaces five views; no data loss.
- `DROP POLICY IF EXISTS` / `DROP TRIGGER IF EXISTS` replace only named
  access/trigger objects.
- `CREATE INDEX` is non-concurrent. On the empty target it is immediate; on a
  large database it can block writes.
- No seed data is written by Phase 2.

### Base schema (migrations 1–7)

- No top-level data deletion; `DELETE FROM driver_locations` exists only inside
  runtime functions.
- `service_types` / `operating_areas` upserts can overwrite names on a
  non-empty database.
- `storage.buckets` upsert can change bucket visibility and limits.
- The regenerated `APPLY_ALL.sql` is wrapped in `BEGIN; ... COMMIT;`; the
  preferred path is still `supabase db push --remote`, which applies each file
  in order. If the SQL Editor splits statements into separate transactions,
  stop and use the CLI.
- PostGIS/pgcrypto installation requires elevated privileges; Supabase’s
  `postgres` role can install them.

### Data protection

- Back up/snapshot before applying to any non-empty project.
- Apply in migration order.
- Verify with `supabase/verify_schema.sql` before creating users, bootstrapping
  the owner or publishing fares.
- Do not run Phase 2 before the base tables exist.

---

## 6. Exact execution procedure (not executed)

### Step A — confirm target

1. Dashboard: project `ediknwhkkiupzjjdeoof` is named **LENZI-DEV**.
2. Dashboard: confirm it is the **DEV** project and record the organization.
   (`hzpaxwnswiokkpxurlro` is Production and must not be used.)
3. Update `docs/PRE_APPLY_VERIFICATION.md`.

### Step B — backup

Create a database backup/snapshot, or confirm the project is disposable.

### Step C — apply

Preferred:

```powershell
supabase link --project-ref ediknwhkkiupzjjdeoof
supabase db push --remote --dry-run
supabase db push --remote
```

**Do not substitute `hzpaxwnswiokkpxurlro`; it is Production.**

`--remote` is required in CLI 3.x, which otherwise targets the local database.
`--dry-run` lists pending migrations without applying them. The real push
applies all nine migrations in filename order and records their versions. It
requires a Supabase access token and database credentials.

SQL Editor fallback:

1. `supabase/APPLY_ALL.sql` — all nine migrations in order, in one transaction.
2. Confirm it ended with `COMMIT` and no error.

If the SQL Editor splits statements into separate transactions, stop and use
the CLI instead. `APPLY_ALL.sql` covers approval gates 2 and 3 together.

### Step D — verify

Run `supabase/verify_schema.sql`. Expected: 28 tables, 28 with RLS, 18 enums,
47 functions, 65 policies, 5 views, 4 buckets, 3 service types, 1 area,
10 settings, 0 fares, 0 complaints, 0 ride locations, 0 privileged profiles.

### Step E — stop

Do not create users, bootstrap the owner, publish fares or deploy. Those are
separate approval gates.

---

## 7. Tests performed

| Test | Result |
|---|---|
| Read-only Supabase Auth settings | `200`; email enabled, signup enabled, auto-confirm off, phone/anonymous off |
| Read-only REST probes (6 core tables) | `404` / `PGRST205` — all absent |
| Read-only storage probe | `200`, `[]` — no buckets |
| Project reference header | `hzpaxwnswiokkpxurlro` confirmed |
| Management API without token | `401` — cannot read name/org |
| `APPLY_ALL.sql` review | Complete inventory and destructive analysis in `docs/APPLY_ALL_REVIEW.md` |
| Migration static checks | Balanced dollar quotes; 9 function bodies; statement/object inventory |
| `npm run check` (web) | 18/18 shared tests, lint clean, typecheck clean, production build succeeds |
| `flutter test` | Passes |
| Database execution tests | **Not run** — no migration has been applied |

---

## 8. Missing dependencies and blockers

### Credentials/access

- No Supabase access token, so `supabase projects list` and `supabase link`
  cannot run.
- No database password or service-role key in the workspace.
- No Management API token to read the organization name.

### Environment

- `supabase/config.toml` uses local `project_id = "lenzi"`; the CLI is not
  linked to the hosted project.
- DEV/PROD classification is organizational and still unconfirmed.

### Runtime

- `expire_stale_offers()` needs a scheduler (cron/edge function).
- SMTP/email confirmation is disabled; test users will need Dashboard
  auto-confirm or real email.
- Admin route protection is client-side only.
- Flutter app is still the default scaffold.

---

## 9. Remaining approval requirements

| # | Operation | Requires |
|---:|---|---|
| 1 | Confirm DEV project and organization | Operator reply |
| 2 | Apply base migrations 1–7 | Explicit approval |
| 3 | Apply migrations 8–9 | Explicit approval |
| 4 | Run post-apply verification | After 2 and 3 |
| 5 | Create owner/passenger/driver auth users | Separate explicit approval |
| 6 | Bootstrap platform owner | Separate explicit approval |
| 7 | Publish dev fares | Separate explicit approval |
| 8 | Run E2E ride lifecycle | Separate explicit approval |
| 9 | Deploy web/mobile | Separate explicit approval |

`supabase/APPLY_ALL.sql` covers items 2 and 3 together; do not run it unless
both are approved. No operation above is implicitly approved by this report.

---

## 10. Recommended next action

Reply with:

1. Explicit confirmation that `ediknwhkkiupzjjdeoof` is the **DEV** project
   (LENZI-DEV). `hzpaxwnswiokkpxurlro` is Production.
2. The organization name (optional but useful for the record).
3. Approval, or a request for changes, for the base schema and the Phase 2
   reconciliation.

Until then, the database remains untouched.
