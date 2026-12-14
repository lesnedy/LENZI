# APPLY_ALL.sql — Review & Inventory

> **Environment correction (2026-12-13):** This document predates the DEV/PROD
> split. Its references to `hzpaxwnswiokkpxurlro` as the development project are
> wrong: that ref is **Production**. The approved development project is
> **LENZI-DEV** `ediknwhkkiupzjjdeoof`. Follow `docs/ENVIRONMENT_SAFETY.md`; never
> link to or apply anything against `hzpaxwnswiokkpxurlro`.

> **Status: NOT APPLIED.** This document is a read-only review of
> `supabase/APPLY_ALL.sql`. No SQL in this file has been executed against any
> Supabase project. No tables, auth users, fares or policies were created.

> **Phase 2 addendum (2026-12-03):** the regenerated `APPLY_ALL.sql` includes
> all nine migrations, including
> `20261203120000_super_admin_role.sql` and
> `20261203120100_platform_reconciliation.sql`. They add `complaints`,
> `ride_locations`, five compatibility views, a nullable
> `driver_documents.vehicle_id`, payment/assignment validation triggers, and
> verification hardening. The complete post-Phase-2 inventory is
> `docs/SCHEMA_INVENTORY.md`; the implementation report is
> `docs/DATABASE_IMPLEMENTATION_REPORT.md`. Nothing has been applied.

## 1. File metadata

| Item | Value |
|---|---:|
| Source | `supabase/APPLY_ALL.sql` |
| Generated from | **9** files in `supabase/migrations/` (filename order) |
| Total lines | 4,549 |
| Non-empty lines | 4,035 |
| Size | 169,318 bytes |
| Transaction wrapper | **`BEGIN; ... COMMIT;`** |
| Base tables (migrations 1–7) | 26 |
| Phase 2 tables (migrations 8–9) | 2 (`complaints`, `ride_locations`) |
| **Total physical tables** | **28** |
| Compatibility views | 5 |
| Enums | 18 |
| Base functions | 44 |
| Phase 2 new functions | 3 |
| **Total functions** | **47** |
| Policies | 60 base + 5 Phase 2 = **65** (52 public + 13 storage) |
| Indexes | 32 base + 7 Phase 2 = **39** |
| Storage buckets | 4 |
| Base guard triggers | 7 |
| Phase 2 validation triggers | 3 |
| `updated_at` triggers | 17 |
| Audit triggers | 9 |
| **Total triggers** | **36** |

The file is a concatenation of:

1. `20261125120000_extensions.sql` — extensions, `private` schema, enums.
2. `20261125120100_schema.sql` — relational tables and indexes.
3. `20261125120200_security.sql` — helpers, guards, RLS, policies, audit.
4. `20261125120300_ride_engine.sql` — quote, dispatch, ride lifecycle, money.
5. `20261125120400_admin.sql` — owner bootstrap and admin RPCs.
6. `20261125120500_storage.sql` — storage buckets and object policies.
7. `20261125120600_reference_data.sql` — service types, area, settings.
8. `20261203120000_super_admin_role.sql` — adds the `super_admin` enum label.
9. `20261203120100_platform_reconciliation.sql` — missing modules, compatibility
   views, `driver_documents.vehicle_id`, payment/assignment validation and
   verification hardening.

---

## 2. Per-file operation summary

### 2.1 `20261125120000_extensions.sql` (source: 105 lines)

- `CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions`
- `CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions`
- `CREATE SCHEMA IF NOT EXISTS private`
- `REVOKE ALL ON SCHEMA private FROM public`
- `GRANT USAGE ON SCHEMA private TO postgres, service_role`
- Creates 18 enums inside `DO` blocks with `duplicate_object` handling.

**Note:** assumes the `extensions` schema exists. Supabase projects have it by
default; plain PostgreSQL may not.

### 2.2 `20261125120100_schema.sql` (source: 488 lines)

- Creates 26 tables with `CREATE TABLE IF NOT EXISTS`.
- Creates 32 indexes with `CREATE INDEX IF NOT EXISTS` / `CREATE UNIQUE INDEX IF NOT EXISTS`.
- Adds primary keys, foreign keys, check constraints, defaults and generated
  columns.
- No top-level data writes.
- No `DROP`, `TRUNCATE` or `DELETE`.

### 2.3 `20261125120200_security.sql` (source: 637 lines)

- Creates helper functions:
  `is_platform_owner`, `is_approved_driver`, `is_ride_participant`,
  `ride_is_active`, `handle_new_user`, `protect_profile_fields`,
  `protect_driver_fields`, `protect_vehicle_fields`,
  `prevent_ride_tampering`, `audit_change`.
- Creates the `on_auth_user_created` trigger on `auth.users`.
- Backfills `profiles` for pre-existing auth users (`ON CONFLICT DO NOTHING`).
- Backfills `driver_profiles` for existing driver profiles
  (`ON CONFLICT DO NOTHING`).
- Enables RLS on 26 tables.
- Creates 47 public policies (all preceded by `DROP POLICY IF EXISTS`).
- Grants/revokes table and function privileges.
- Creates audit triggers on 8 tables.

### 2.4 `20261125120300_ride_engine.sql` (source: 1,383 lines)

- `setting_numeric`, `notify_user`, `quote_ride`, `dispatch_ride`,
  `request_ride`, `get_nearby_driver_counts`.
- Ride state machine:
  `validate_ride_status_transition`, `log_ride_event`,
  `mark_driver_arriving`, `mark_driver_arrived`, `start_ride`,
  `complete_ride`, `cancel_ride`.
- Driver operations:
  `set_location_consent`, `set_driver_availability`,
  `update_driver_location`, `get_driver_offers`, `accept_ride_offer`,
  `decline_ride_offer`.
- Money and ratings:
  `confirm_cash_payment`, `rate_ride`, `get_ride_detail`,
  `expire_stale_offers`.
- Creates ride offers, ride events, payments, earnings and notifications.
- `DELETE FROM public.driver_locations` appears 4 times, but only **inside
  functions** (driver goes offline, consent revoked, driver rejected/suspended).
  It does not run during the migration.
- Grants execute on the public RPCs; `dispatch_ride` and
  `expire_stale_offers` are `service_role`-only.

### 2.5 `20261125120400_admin.sql` (source: 582 lines)

- `bootstrap_platform_owner(uuid)` — promotes an existing auth user/profile to
  `platform_owner`; writes an audit log; refuses if an owner already exists.
- `admin_review_driver`, `admin_publish_fare_rule`,
  `admin_review_payout`, `admin_refund_payment`,
  `admin_dashboard_metrics`, `admin_revenue_series`.
- `settle_payment(...)` — `service_role`-only payment settlement.
- All admin RPCs check `private.is_platform_owner(auth.uid())`.
- `admin_publish_fare_rule` deactivates the previous active rule for the same
  service/area and inserts a new version.
- Grants/revokes execute privileges.

### 2.6 `20261125120500_storage.sql` (source: 111 lines)

- Creates 4 storage buckets with `ON CONFLICT (id) DO UPDATE`:
  `avatars`, `driver-documents`, `vehicle-photos`, `support-attachments`.
- Creates 13 storage object policies (all preceded by `DROP POLICY IF EXISTS`).
- Path convention: `<bucket>/<auth.uid()>/<file>`.

### 2.7 `20261125120600_reference_data.sql` (source: 65 lines)

- Inserts 3 service types (`boda_boda`, `bajaji`, `car`) with
  `ON CONFLICT (code) DO UPDATE`.
- Inserts 1 operating area (`Chunya mjini`) with
  `ON CONFLICT (id) DO UPDATE`.
- Inserts 10 platform settings with `ON CONFLICT (key) DO NOTHING`.
- **No fare rules.**
- **No demo accounts.**
- **No rides, payments or test data.**

### 2.8 `20261203120000_super_admin_role.sql` and `20261203120100_platform_reconciliation.sql`

- Adds `super_admin` to the `user_role` enum while retaining `platform_owner`.
- Adds two physical tables: `complaints` and `ride_locations`.
- Adds five `security_invoker` compatibility views: `user_roles`,
  `driver_vehicles`, `vehicle_documents`, `ride_status_history`, `transactions`.
- Adds nullable `driver_documents.vehicle_id` with a foreign key and index.
- Adds payment-method, ride-assignment and document-vehicle validation.
- Replaces `is_platform_owner`, `update_driver_location`,
  `protect_driver_fields`, `protect_vehicle_fields` and
  `bootstrap_platform_owner` with hardened versions.
- Adds 3 new functions, 5 policies, 7 indexes and 5 triggers.
- Grants `USAGE` on schema `private` to `anon`/`authenticated` so RLS and
  storage policies can call the helper functions, while function `EXECUTE`
  remains individually granted.
- Revokes `EXECUTE` from `PUBLIC`, `anon` and `authenticated` on all trigger
  functions.
- No data is deleted or truncated.

Full post-Phase-2 inventory: `docs/SCHEMA_INVENTORY.md`.

---

## 3. Base object inventory (migrations 1–7)

> The counts below describe the base schema. Phase 2 additions are summarized
> in §2.8; use `docs/SCHEMA_INVENTORY.md` for the full post-Phase-2 inventory.

### 3.1 Tables (26 base)

| Table | Columns | Purpose |
|---|---:|---|
| `profiles` | 17 | One row per auth user; role, status, language, contact |
| `driver_profiles` | 23 | Driver approval, availability, rating, location, vehicle link |
| `vehicles` | 18 | Driver vehicles, category, plate, verification |
| `driver_documents` | 12 | Licence, ID, insurance, registration, photos |
| `service_types` | 11 | Boda, Bajaji, Car definitions |
| `operating_areas` | 15 | Chunya service boundary/center |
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
| `notifications` | 11 | In-app/push/SMS notification records |
| `notification_deliveries` | 9 | Delivery attempts per channel |
| `device_tokens` | 7 | Push tokens |
| `support_tickets` | 12 | Support cases |
| `support_messages` | 6 | Support thread messages |
| `saved_places` | 8 | Passenger saved addresses |
| `admin_audit_logs` | 11 | Owner/admin audit trail |

### 3.2 Enums (18)

`user_role`, `account_status`, `driver_approval_status`,
`driver_availability`, `vehicle_category`, `document_type`,
`document_status`, `ride_status`, `ride_offer_status`, `payment_method`,
`payment_provider`, `payment_status`, `earning_status`, `payout_status`,
`notification_channel`, `support_status`, `support_priority`, `discount_type`.

### 3.3 Functions (44 base; 47 total)

All functions except `public.set_updated_at` are `SECURITY DEFINER` and set
`search_path` explicitly.

| Area | Functions |
|---|---|
| Authorization/guards | `is_platform_owner`, `is_approved_driver`, `is_ride_participant`, `ride_is_active`, `protect_profile_fields`, `protect_driver_fields`, `protect_vehicle_fields`, `prevent_ride_tampering`, `validate_ride_status_transition`, `log_ride_event`, `audit_change` |
| Identity | `handle_new_user` |
| Ride engine | `quote_ride`, `request_ride`, `dispatch_ride`, `get_nearby_driver_counts`, `get_driver_offers`, `accept_ride_offer`, `decline_ride_offer`, `mark_driver_arriving`, `mark_driver_arrived`, `start_ride`, `complete_ride`, `cancel_ride`, `confirm_cash_payment`, `rate_ride`, `get_ride_detail`, `expire_stale_offers` |
| Driver | `set_location_consent`, `set_driver_availability`, `update_driver_location`, `get_driver_summary`, `submit_driver_application` |
| Admin | `bootstrap_platform_owner`, `admin_review_driver`, `admin_publish_fare_rule`, `admin_review_payout`, `admin_refund_payment`, `admin_dashboard_metrics`, `admin_revenue_series` |
| Money | `settle_payment` |
| Utility | `setting_numeric`, `notify_user`, `set_updated_at` |

### 3.4 Triggers (7 guard + 8 audit base; 36 total)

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

### 3.5 Policies (60 base; 65 total)

**Public tables (47):**

- `profiles`: select own/owner, update own/owner.
- `driver_profiles`: select own/owner, update own/owner, owner insert.
- `vehicles`: select own/owner, insert own, update own/owner, delete own pending.
- `driver_documents`: select own/owner, insert own, owner update.
- `service_types`: public read, owner write.
- `operating_areas`: public read, owner write.
- `fare_rules`: owner all (not exposed to passengers/drivers).
- `platform_settings`: public read, owner write.
- `promotions`: public read active, owner write.
- `rides`: participant read, owner update.
- `ride_offers`: driver/owner read.
- `ride_events`: participant read.
- `ride_messages`: participant read/insert.
- `driver_locations`: authorized read, own insert/update.
- `payments`: authorized read.
- `driver_earnings`: own/owner read.
- `payouts`: own/owner read, owner write.
- `ratings`: involved read.
- `promotion_redemptions`: own read.
- `notifications`: own read, own update read flag.
- `notification_deliveries`: owner all.
- `device_tokens`: own all.
- `support_tickets`: own/owner read, own insert, owner update.
- `support_messages`: participant read/insert.
- `saved_places`: own all.
- `admin_audit_logs`: owner read.

**Storage objects (13):**

- `avatars`: public read; owner insert/update/delete.
- `driver-documents`: owner read/insert; owner admin all.
- `vehicle-photos`: owner read/insert; owner admin all.
- `support-attachments`: owner read/insert; owner admin all.

### 3.6 Indexes (32 base; 39 total)

Unique/active-ride guards:

- `fare_rules_one_active_per_service_area`
- `rides_one_active_per_driver`
- `rides_one_active_per_passenger`

Lookup/performance indexes:

- `profiles_role_status_idx`
- `driver_profiles_approval_idx`
- `driver_profiles_location_gix`
- `vehicles_driver_idx`
- `driver_documents_driver_idx`
- `operating_areas_center_gix`
- `operating_areas_boundary_gix`
- `rides_passenger_idx`
- `rides_driver_idx`
- `rides_status_idx`
- `rides_pickup_gix`
- `rides_dropoff_gix`
- `ride_offers_driver_pending_idx`
- `ride_offers_ride_idx`
- `ride_events_ride_idx`
- `ride_messages_ride_idx`
- `driver_locations_gix`
- `payments_ride_idx`
- `payments_status_idx`
- `driver_earnings_driver_idx`
- `payouts_driver_idx`
- `notifications_user_idx`
- `notifications_pending_delivery_idx`
- `support_tickets_user_idx`
- `support_tickets_status_idx`
- `support_messages_ticket_idx`
- `saved_places_user_idx`
- `admin_audit_logs_created_idx`
- `admin_audit_logs_actor_idx`

### 3.7 Storage buckets (4)

| Bucket | Public | Limit | MIME |
|---|---|---:|---|
| `avatars` | yes | 2 MB | jpeg/png/webp |
| `driver-documents` | no | 10 MB | jpeg/png/webp/pdf |
| `vehicle-photos` | no | 10 MB | jpeg/png/webp |
| `support-attachments` | no | 10 MB | jpeg/png/webp/pdf |

### 3.8 Seed data

- 3 service types: `boda_boda`, `bajaji`, `car`.
- 1 operating area: `Chunya mjini`, Chunya, Mbeya; center
  `33.4167, -8.5333`; radius 20,000 m.
- 10 platform settings:
  `matching.radius_km=7`, `matching.offer_limit=5`,
  `matching.offer_ttl_seconds=45`, `pricing.road_factor=1.35`,
  `pricing.average_speed_kmh=28`, `pricing.free_waiting_minutes=3`,
  `payments.enabled_methods=["cash"]`,
  `payments.mobile_money_configured=false`, `support.email=null`,
  `app.operating_status="pilot"`.
- No fares, no demo accounts, no rides, no payments.

---

## 4. Destructive / overwrite analysis

### 4.1 No data-destructive top-level statements

- No `DROP TABLE`, `TRUNCATE`, `DROP SCHEMA`, `DROP DATABASE`.
- No top-level `DELETE` or `UPDATE`.
- The only `DELETE FROM public.driver_locations` statements are inside
  functions and run at runtime, not during migration.

### 4.2 Idempotent cleanup

- Every policy is preceded by `DROP POLICY IF EXISTS` (60 base, 65 total).
- Every trigger is preceded by `DROP TRIGGER IF EXISTS` (base guards plus the
  Phase 2 validation triggers).
- On a fresh database these are no-ops. On an existing database they replace
  access rules, so review before applying to a non-empty project.

### 4.3 Logical overwrites to review

| Operation | Effect | Risk |
|---|---|---|
| `CREATE OR REPLACE FUNCTION` (47) | Replaces existing function bodies | Could change behavior on an existing DB |
| `CREATE TABLE IF NOT EXISTS` (28) | Does not alter existing tables | If a table exists with a different shape, later SQL may fail |
| `CREATE INDEX IF NOT EXISTS` (39) | Does not replace an index with the same name | If a different index exists, it is kept |
| `CREATE TYPE` in `DO` blocks | Does not modify an existing enum | If an enum exists with different values, later SQL may fail |
| `service_types ON CONFLICT (code) DO UPDATE` | Overwrites names, descriptions, seats, sort order | Does not update `active` or `id` |
| `operating_areas ON CONFLICT (id) DO UPDATE` | Overwrites name, district, region, center | Does not update `radius_m` or `active` |
| `storage.buckets ON CONFLICT (id) DO UPDATE` | Overwrites public flag, size limit, MIME types | Could change bucket visibility/limits |
| `platform_settings ON CONFLICT (key) DO NOTHING` | Preserves existing settings | Safe |
| `profiles` / `driver_profiles` backfill | Inserts missing rows only | Safe |

### 4.4 Transaction wrapper

The regenerated `APPLY_ALL.sql` is wrapped in `BEGIN; ... COMMIT;`, so a
failure rolls back the whole script when it is executed in one session. The
preferred path remains `supabase db push --remote`, which applies each migration
file in filename order. If the SQL Editor splits statements into separate
transactions, stop and use the CLI instead.

The Phase 2 files are also included in the regenerated `APPLY_ALL.sql`.
`ALTER TYPE ... ADD VALUE` is inside the transaction; the script only compares
the new label as text, so it does not use the new enum value before commit.

### 4.5 Extension privilege

`CREATE EXTENSION postgis` / `pgcrypto` may require elevated privileges.
Supabase's `postgres` role can install them; a restricted role may not.

### 4.6 `APPLY_ALL.sql` vs `supabase db push` — overlap and double application

These are two alternative delivery paths for the **same** nine migrations, not
two independent change sets.

| Question | Answer |
|---|---|
| Does `supabase db push` read `APPLY_ALL.sql`? | **No.** It only reads `supabase/migrations/*.sql`. `APPLY_ALL.sql` is outside that directory. |
| Does `APPLY_ALL.sql` record migration versions? | **No.** A manual SQL Editor run does not write to `supabase_migrations.schema_migrations`. |
| Can both paths apply the same DDL? | **Yes.** They contain the same statements, so using both applies them twice. |
| Will the second run create duplicate rows? | Not normally. Seeds use `ON CONFLICT`, the profile backfill uses `ON CONFLICT DO NOTHING`, and the tables are guarded by `IF NOT EXISTS`. |
| Is the second run guaranteed harmless? | **No.** It re-runs seed upserts (which can overwrite edited names/centre), replaces functions/views/policies/triggers, and resets grants. Treat it as a repeat DDL application, not a no-op. |
| Does `db push` target the hosted project automatically? | **No, not in CLI 3.x.** It targets the local database by default; pass `--remote` (or `--remote=<ref>`). |

**Recommended rule:** choose exactly one path.

- **CLI path:** `supabase link --project-ref ediknwhkkiupzjjdeoof`, review with
  `supabase db push --remote --dry-run`, then `supabase db push --remote`.
  This records all nine versions and future pushes apply only new files.
  (`hzpaxwnswiokkpxurlro` is Production; never link to it.)
- **SQL Editor path:** run `APPLY_ALL.sql` once and do not run `db push` after
  it. If CLI history is needed later, record the nine versions with
  `supabase migration repair --status applied <version>` (a database write
  requiring separate approval) before using `db push` again.

Never use `db push --include-all` after a manual apply: it explicitly forces
every migration not present in the history table to run again.

---

## 5. Configured Supabase project — can we confirm it is DEV?

### What the repository shows

- The only hosted project URL in the repository is in
  `apps/web/.env.local`:
  `https://hzpaxwnswiokkpxurlro.supabase.co`.
- `supabase/config.toml` has `project_id = "lenzi"` — this is the **local CLI
  project name**, not the hosted environment label.
- There is no `supabase/.temp/project-ref`; the CLI is **not linked** to a
  hosted project.
- No other Supabase project URL exists in the repository.

### What the project itself shows (read-only)

- `GET /rest/v1/service_types` returns `404` / `PGRST205`:
  `Could not find the table 'public.service_types'`.
- Auth settings: email signup enabled, `mailer_autoconfirm: false`
  (email confirmation required), phone disabled.
- The project is reachable with the publishable key.

### What we cannot confirm

The repository does not contain an environment label (`DEV`/`PROD`) or a
Supabase Management API token. An empty project is consistent with a fresh dev
project, but **empty does not prove DEV**. It could also be a production
project before setup.

**Required confirmation:** in the Supabase Dashboard, confirm that project
`ediknwhkkiupzjjdeoof` is the **DEV** project (LENZI-DEV).
`hzpaxwnswiokkpxurlro` is Production. Do not apply the schema to Production.

---

## 6. Pre-apply checklist

- [ ] User confirms `ediknwhkkiupzjjdeoof` is the DEV project (LENZI-DEV).
- [ ] User confirms `hzpaxwnswiokkpxurlro` is Production and is not linked.
- [ ] User approves applying `APPLY_ALL.sql` to that project.
- [ ] Script is wrapped in `BEGIN; ... COMMIT;` (or atomic execution is
      confirmed).
- [ ] A database backup/snapshot exists (even for an empty project).
- [ ] No production credentials are used.
- [ ] After apply: verify 28 tables, 5 compatibility views, 3 service types,
      1 area, 10 settings, 0 fares.
- [ ] After apply and with **separate approval**: create test users.
- [ ] After apply and with **separate approval**: bootstrap the owner.
- [ ] After apply and with **separate approval**: publish dev fares.

---

## 7. Test account creation plan (not executed)

### Owner

1. Create the owner auth user in Supabase Dashboard → Authentication → Users
   (email/password, auto-confirm for DEV).
2. Confirm `public.profiles` exists for that UUID.
3. Run in SQL Editor as `postgres`:
   `select private.bootstrap_platform_owner('<auth-user-uuid>');`
4. Verify `profiles.role = 'platform_owner'` and `status = 'active'`.
5. The function writes an `admin_audit_logs` entry and refuses if an owner
   already exists.

This is a DB write and requires explicit approval.

### Passenger

1. Sign up through `/auth/login` with account type **passenger**.
2. Confirm the email (Dashboard auto-confirm in DEV, or real email).
3. `handle_new_user` creates `profiles` with role `passenger`.

### Driver

1. Sign up through `/auth/login` with account type **driver**.
2. This sets `raw_user_meta_data.role = 'driver'`.
3. `handle_new_user` creates `profiles` + `driver_profiles`.
4. Confirm the email.
5. Complete the driver application in `/driver` (vehicle + documents).
6. Approve the driver from `/admin`.

### Security rules

- Use dev-only email addresses and strong unique passwords.
- Never commit credentials or paste them into chat.
- Do not put the service-role key in client-visible env.
- Use Dashboard auto-confirm only in DEV; production requires real SMTP and
  email confirmation.
- Do not insert directly into `auth.users`; use Supabase Auth so passwords are
  hashed and triggers fire.
- Do not manually set `profiles.role = 'platform_owner'`; use the audited
  bootstrap function.

---

## 8. Dev fare values (approved, not published)

| Service | Base | Per km | Per min | Minimum | Waiting/min | Cancellation | Commission | Rounding |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Boda Boda | 1,000 | 800 | 0 | 1,000 | 0 | 0 | 15% | 50 |
| Bajaji | 2,000 | 1,200 | 0 | 2,000 | 0 | 0 | 15% | 50 |
| Car | 5,000 | 2,000 | 0 | 5,000 | 0 | 0 | 15% | 50 |

These are **development-only** values. They will be published only after:

1. Schema applied.
2. Owner bootstrapped.
3. Explicit approval to publish fares.

Publication uses `admin_publish_fare_rule`, which deactivates the previous
active rule for the same service/area and inserts a new version. That is a DB
write and must be approved separately.

---

## 9. Git status

- Git 2.56.1 installed.
- No `.git` directory existed before setup; no existing history to overwrite.
- Initialized `main` and created commit `b973f7f`
  (`chore: initial project snapshot`), 120 files, 31,288 insertions.
- `apps/web/.env.local` is ignored (confirmed with `git check-ignore`).
- `supabase/.temp/` added to `.gitignore`.
- No remote configured.
- Line-ending warnings (LF → CRLF) are normal on Windows and do not change file
  content.

---

## 10. Approval gates

Nothing below will be executed without explicit approval:

1. Apply `APPLY_ALL.sql` to the DEV project.
2. Bootstrap the platform owner.
3. Publish the three dev fare rules.
4. Create the three test auth users.
5. Run the E2E ride lifecycle.
6. Any production deployment.
