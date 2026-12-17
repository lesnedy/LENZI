# LENZI - Project Status and Verified Audit

**Date:** 2026-12-14
**Repository:** `C:\Users\BEN\Desktop\LENZI-main`
**Branch:** `main`
**Latest commit at audit time:** `d059cc6 docs(db): record re-check of CLI login state`

> **Safety status:** Gate 2, Gate 2.5, Gate 2.6 and Gate 2.7 are **COMPLETE on
> LENZI-DEV**. The two follow-up migrations (offer-expiry scheduler and
> refund/earnings reversal) are also **APPLIED to LENZI-DEV**. Production has
> **not** been contacted or modified. Gate 3 remains **CLOSED**. On 2026-12-14
> two demo accounts (one passenger, one approved driver) were created on
> LENZI-DEV at explicit request; no fares, rides, payments or payouts were
> created. The earlier refund test ran inside a rolled-back transaction. See
> `docs/DEMO_ACCOUNTS.md`.

---

## 1. Executive summary

LENZI now has two separate Supabase projects:

- **LENZI-DEV** (`ediknwhkkiupzjjdeoof`) - development.
- **lenzi** (`hzpaxwnswiokkpxurlro`) - production; recorded only, untouched.

The local CLI workflow has been moved to **LENZI-DEV**, the local web
environment now points to LENZI-DEV, and the legacy `supabase/config.toml` was
replaced with a CLI 3.5 `supabase/config.jsonc` as an uncommitted, reviewable
local change.

Gate 2 was approved and executed on **2026-12-04**. All nine reviewed migrations
were applied to LENZI-DEV with `supabase db push`. Migration history now records
all nine versions, and none remain pending. Post-apply verification confirms the
expected schema, RLS, policies, functions, triggers, indexes, storage buckets and
reference data, with no Auth users, business owners, fares, rides or seed
records.

Gate 3 remains **CLOSED**. The Gate 2.5 findings have been implemented as a new
local remediation migration, but that migration is **NOT APPLIED**.

### Gate 2.5 security review

A read-only review of all 52 Security Advisor warnings was completed on
2026-12-04. The findings are 26 public `SECURITY DEFINER` functions x 2 role
warnings. Root cause: Supabase default privileges grant `EXECUTE` to `anon` on
new public functions, and the migrations revoked `PUBLIC` but not `anon`.

The review found one real authorization bug (`cancel_ride` NULL-unsafe
participant check), five additional NULL-unsafe driver ownership checks,
one anon-callable internal maintenance RPC (`expire_stale_offers`), six admin
RPCs that should lose `anon`, twelve authenticated RPCs that should lose
`anon`, and one intentional anonymous pricing RPC (`quote_ride`). No change was
made during Gate 2.5. Full findings are in
`docs/SECURITY_HARDENING_REVIEW.md`.

### Gate 2.6 security remediation (applied to DEV)

Gate 2.6 prepared `supabase/migrations/20261203233752_security_remediation.sql`
locally on 2026-12-04 and **applied it to LENZI-DEV on 2026-12-13** together with
the Gate 2.7 files. It fixes the NULL-safe authorization checks in `cancel_ride`
and the five driver lifecycle RPCs, restricts `expire_stale_offers` to
`service_role`, and removes the incidental `anon` EXECUTE grant from 25 of the 26
flagged functions while preserving `quote_ride`, authenticated application RPCs,
admin owner guards and `service_role` access.

Post-apply ACL on DEV: `anon` EXECUTE on 1 function (`quote_ride`),
`authenticated` EXECUTE on 25 (not `expire_stale_offers`), `service_role` on all
26. Security Advisor dropped from 52 to 26 `SECURITY DEFINER` warnings, plus one
unrelated leaked-password Auth warning. Details are in
`docs/SECURITY_REMEDIATION_REPORT.md`.

### Gate 2.7 application and integrity remediation (applied to DEV)

Gate 2.7 added three local changes on 2026-12-13 and applied them to DEV the same
day:

- Server-side `/admin` authorization plus `super_admin` support in the shared
  role helper and post-login routing.
- Browser-side driver document validation (size, MIME type, session identity,
  owned vehicle) backed by a DB trigger.
- A ride-integrity migration that fixes the transition trigger
  (`searching → accepted`, last-offer `searching → no_driver_found`) and stops
  the driver-field trigger from resetting `accepted_offers`/`total_trips`.

### Follow-up migrations (applied to DEV)

| File | Purpose |
|---|---|
| `20261204092000_expire_stale_offers_scheduler.sql` | Enable `pg_cron` and call `public.expire_stale_offers()` every minute |
| `20261204093000_refund_earning_reversal.sql` | Reverse matching driver earnings on refund; recovery ledger for already-paid earnings |

Both were applied to LENZI-DEV on 2026-12-13. The scheduler job is active, and
the refund behavior passed a transactional test that was rolled back.

The production-readiness assessment, scheduler analysis and refund/payout
analysis are in `docs/PRODUCTION_READINESS.md`.

---

## 2. Supabase project inventory

| Role | Project name | Project ref | Organization | Region | Status |
|---|---|---|---|---|---|
| **Development** | **LENZI-DEV** | `ediknwhkkiupzjjdeoof` | `lesnedy's Org` (`wapzrahplmmumbufovbl`) | `eu-central-1` | `ACTIVE_HEALTHY` |
| **Production** | **lenzi** | `hzpaxwnswiokkpxurlro` | `lesnedy's Org` (`wapzrahplmmumbufovbl`) | `eu-central-1` | `ACTIVE_HEALTHY` |

### Operating rule

- All local development, linking, migration review and dry-runs target
  **LENZI-DEV only**.
- Production is recorded for identification and must never be linked to the
  local development workflow.
- This task did not run any command against Production. The stale local
  Production link state was removed before linking to LENZI-DEV.

The DEV project was verified read-only through the Management API:

```text
id:              ediknwhkkiupzjjdeoof
name:            LENZI-DEV
organization_id: wapzrahplmmumbufovbl
region:          eu-central-1
status:          ACTIVE_HEALTHY
created_at:      2026-12-03T21:16:12.728321Z
```

---

## 3. Safety state: what was and was not done

### Completed

- All nine original reviewed migrations applied to LENZI-DEV only.
- On 2026-12-13 the three Gate 2.6/2.7 migrations plus the scheduler and refund
  migrations were applied to LENZI-DEV; migration history records **19 versions,
  0 pending**.
- `supabase db push` was the only apply mechanism.
- Read-only post-apply schema, storage, data, history and advisor checks were
  run against LENZI-DEV only.
- Gate 2.5 read-only security review of all 52 advisor findings was completed;
  see `docs/SECURITY_HARDENING_REVIEW.md`.
- Gate 2.6 remediation migration and automated contract tests are applied on DEV;
  see `docs/SECURITY_REMEDIATION_REPORT.md`.
- Gate 2.7 server-side `/admin` authorization, `super_admin` support, driver
  document validation and ride-integrity migration are applied on DEV.
- The offer-expiry `pg_cron` job and refund/earnings reversal are applied on DEV.
- No previously applied migration file was modified.

### Still not done (Gate 3 remains closed)

- No `APPLY_ALL.sql` execution.
- No manual execution of migration SQL.
- No `--include-all`.
- No Auth users, owner accounts or test users created.
- No fare rules published.
- No E2E ride lifecycle executed.
- No deployment.
- No Production database access or modification; the 19 migrations are **not**
  applied to Production.
- No live cross-user RLS/RPC matrix run.
- No commit or push yet (local commit prepared after final verification).

### Local changes made for review

| Path | Change | Status |
|---|---|---|
| `supabase/config.jsonc` | New CLI 3.5 configuration | Untracked, to commit |
| `supabase/config.toml` | Removed (replaced by `config.jsonc`) | Deleted in working tree, to commit |
| `apps/web/.env.local` | URL and publishable key switched to LENZI-DEV | Gitignored, local only |
| `supabase/.temp` | Local CLI link state | Gitignored, points to LENZI-DEV |
| `docs/PROJECT_STATUS.md` | This status document | Updated for the DEV apply |

### Write caveat

The remote read-only commands printed `Initialising login role...`. This is the
CLI's connection bootstrap and may create or rotate a transient Postgres login
role. Before Gate 2, this bootstrap performed no migration SQL or schema change.
The later approved Gate 2 apply intentionally created the reviewed schema
objects. No Auth user, owner, fare, business data or deployment was created.

### Login note

The automatic `supabase login` browser flow cannot run in this execution
environment because it is non-TTY. A stored CLI token already exists at
`C:\Users\BEN\.supabase\access-token` and authenticates successfully. No token
value was printed or exposed.

---

## 4. CLI 3.5 configuration migration

### Problem

The repository used the older `supabase/config.toml` format. CLI 3.5.0 rejected
it with:

```text
DbConfigLoadError: inbucket in supabase/config.toml is no longer supported.
Use local_smtp instead.
```

That blocked repository-based remote commands even when the target was a remote
project.

### Resolution

`supabase/config.jsonc` was created from the official v3 schema
(`https://supabase.com/schemas/config/v1.json`), preserving the LENZI settings.
`supabase/config.toml` was removed. The CLI confirms:

```text
Ignoring supabase/config.toml because supabase/config.jsonc takes precedence.
Delete the file you don't use.
```

The repository now uses one configuration format only.

### Mapping

| Legacy `config.toml` | CLI 3.5 `config.jsonc` | Result |
|---|---|---|
| `project_id = "lenzi"` | `"project_id": "lenzi"` | Preserved |
| `[api]` settings | `"api"` object | Preserved |
| `[db]` settings | `"db"` object | Preserved; major version 17 |
| `[studio]` settings | `"studio"` object | Preserved |
| `[inbucket] enabled/port` | `"local_smtp" enabled/port` | Renamed; blocker fixed |
| `[storage]` settings | `"storage"` object | Preserved |
| `[auth]` settings | `"auth"` object | Preserved |
| `[auth.email] enable_signup = true` | `"auth.email.enabled": true` | Semantic mapping |
| `[auth.email] enable_confirmations = true` | `"auth.email.enable_confirmations": true` | Preserved |
| `[auth.sms] enable_signup = true` | `"auth.sms.enabled": true` | Semantic mapping |
| `[auth.sms] enable_confirmations = true` | `"auth.sms.enable_confirmations": true` | Preserved |

Using `enabled` instead of the deprecated `enable_signup` avoids the CLI 3.5
warnings:

```text
auth.email.enable_signup is deprecated and will be removed in v4
auth.sms.enable_signup is deprecated and will be removed in v4
```

SMS remains enabled in the local configuration, but no SMS provider is
configured, so phone OTP is still not operational.

### Validation

- The proposed configuration parsed successfully in an isolated workdir.
- `supabase link` to LENZI-DEV succeeded.
- `supabase migration list --remote` and `supabase db push --dry-run` ran
  without `DbConfigLoadError`.
- No deprecation warnings remain with the final configuration.

---

## 5. Local link to LENZI-DEV

Before linking:

1. The stale `supabase/.temp` state that pointed at Production was removed.
2. The repository was linked explicitly to the DEV ref:

```text
supabase link --project-ref ediknwhkkiupzjjdeoof
```

Verification:

| Check | Result |
|---|---|
| `supabase/.temp/project-ref` | `ediknwhkkiupzjjdeoof` |
| `supabase/.temp/linked-project.json` ref | `ediknwhkkiupzjjdeoof` |
| Linked project name | `LENZI-DEV` |
| Linked organization | `wapzrahplmmumbufovbl` |

The local web environment was also switched to DEV:

- `apps/web/.env.local` now uses
  `https://ediknwhkkiupzjjdeoof.supabase.co` and the DEV publishable key.
- No Production ref remains in the file.
- The key value was written without being printed. The file is gitignored.

### Remote-command guard

Every remote command was run only after asserting that the linked ref equals
`ediknwhkkiupzjjdeoof`. The DEV ref was also passed explicitly:

```text
supabase migration list --remote=ediknwhkkiupzjjdeoof
supabase db push --dry-run --skip-vault --remote=ediknwhkkiupzjjdeoof
supabase db push --skip-vault --yes --remote=ediknwhkkiupzjjdeoof
supabase db query --read-only --file <verification.sql> --remote=ediknwhkkiupzjjdeoof
supabase db advisors --remote=ediknwhkkiupzjjdeoof --type security --level info
```

The guard was re-asserted before each preflight, apply, history and
verification command. All of them reported:

```text
Target: project LENZI-DEV (ediknwhkkiupzjjdeoof)
```

No command targeted `hzpaxwnswiokkpxurlro`. No Production ref remains in
`supabase/.temp` or `apps/web/.env.local`.

---

## 6. The nine applied migrations

Gate 2 applied all nine local migrations to LENZI-DEV at
**2026-12-04 02:11 (+03:00)** / **2026-12-03 23:11 UTC**. The CLI exited with
code 0.

| # | Migration file | Lines | SHA-256 (first 16) | Remote |
|---:|---|---:|---|---|
| 1 | `20261125120000_extensions.sql` | 105 | `7F21AE05153915A8` | Applied |
| 2 | `20261125120100_schema.sql` | 488 | `482E790529E9C2B8` | Applied |
| 3 | `20261125120200_security.sql` | 637 | `D415FC361BB262F8` | Applied |
| 4 | `20261125120300_ride_engine.sql` | 1,383 | `61D022B036D7914E` | Applied |
| 5 | `20261125120400_admin.sql` | 582 | `C093207CAC51EE22` | Applied |
| 6 | `20261125120500_storage.sql` | 111 | `112CCF23B3B8AF73` | Applied |
| 7 | `20261125120600_reference_data.sql` | 65 | `5817FC43571A29F2` | Applied |
| 8 | `20261203120000_super_admin_role.sql` | 14 | `9C4D38F6A693E762` | Applied |
| 9 | `20261203120100_platform_reconciliation.sql` | 614 | `4DEAB33FDD096626` | Applied |

Immediately before the apply, all nine files were present and all nine checksums
matched `docs/GATE2_PREFLIGHT.md`. No migration file was changed during or after
the operation.

At Gate 2 the generated `supabase/APPLY_ALL.sql` matched:

```text
50010ECD793AE466F5904AE17C24F01AEFADC55BC74396FB5546417FF3BD3AFD
```

Gate 2.7 applied a comment-only target correction to that generated file (it
named Production as the target). Its current SHA-256 is
`96EFDF95709013F9EBAA222626A0DC2C418ED9A208EF0A14C78B83E870A5109A`. The
change is comments only; no SQL statement changed. The file remains
**unapproved for execution**.

`APPLY_ALL.sql` was not used. The approved execution path was
`supabase db push --remote`, so migration history is recorded.

---

## 7. Dry-run result against LENZI-DEV

Command:

```text
supabase db push --dry-run --skip-vault --remote=ediknwhkkiupzjjdeoof
```

Result:

```text
DRY RUN: migrations will *not* be pushed to the database.
Would push these migrations:
 20261125120000_extensions.sql
 20261125120100_schema.sql
 20261125120200_security.sql
 20261125120300_ride_engine.sql
 20261125120400_admin.sql
 20261125120500_storage.sql
 20261125120600_reference_data.sql
 20261203120000_super_admin_role.sql
 20261203120100_platform_reconciliation.sql
```

Machine-readable result:

```json
{
  "upToDate": false,
  "dryRun": true,
  "migrations": [
    "20261125120000_extensions.sql",
    "20261125120100_schema.sql",
    "20261125120200_security.sql",
    "20261125120300_ride_engine.sql",
    "20261125120400_admin.sql",
    "20261125120500_storage.sql",
    "20261125120600_reference_data.sql",
    "20261203120000_super_admin_role.sql",
    "20261203120100_platform_reconciliation.sql"
  ],
  "seeds": [],
  "roles": []
}
```

Exact proposed change: apply the nine migration files above, in filename order.
No seed files and no custom roles would be pushed. This dry-run was the final
pre-apply check. The subsequent Gate 2 apply matched it exactly.

---

## 8. Gate 2 execution and post-apply verification

### Apply result

Command:

```text
supabase db push --skip-vault --yes --remote=ediknwhkkiupzjjdeoof
```

The linked-ref guard passed before execution. The CLI reported:

```text
Target: project LENZI-DEV (ediknwhkkiupzjjdeoof)
Confirmed by --yes: Apply 9 migrations on project LENZI-DEV (ediknwhkkiupzjjdeoof)
Applying migration 20261125120000_extensions.sql...
...
Applying migration 20261203120100_platform_reconciliation.sql...
Finished supabase db push.
```

Exit code: **0**. The machine-readable result listed the same nine migrations,
`seeds: []`, `roles: []`, against `LENZI-DEV` / `ediknwhkkiupzjjdeoof`.

### Migration history

`supabase migration list --remote=ediknwhkkiupzjjdeoof` after the apply:

| Local version | Remote version | Status |
| --- | --- | --- |
| `20261125120000` | `20261125120000` | Recorded |
| `20261125120100` | `20261125120100` | Recorded |
| `20261125120200` | `20261125120200` | Recorded |
| `20261125120300` | `20261125120300` | Recorded |
| `20261125120400` | `20261125120400` | Recorded |
| `20261125120500` | `20261125120500` | Recorded |
| `20261125120600` | `20261125120600` | Recorded |
| `20261203120000` | `20261203120000` | Recorded |
| `20261203120100` | `20261203120100` | Recorded |

Result: **9 recorded, 0 pending**, `supabase_migrations.schema_migrations`
contains 9 rows.

### Schema and security verification

Read-only queries against LENZI-DEV returned:

| Check | Expected | Actual | Result |
| --- | ---: | ---: | --- |
| Public tables | 28 | 28 | OK |
| Public tables with RLS enabled | 28 | 28 | OK |
| Public tables without RLS | 0 | 0 | OK |
| Public enums | 18 | 18 | OK |
| Functions (`public` + `private`) | 47 | 47 | OK |
| Public policies | 52 | 52 | OK |
| Storage policies | 13 | 13 | OK |
| Compatibility views | 5 | 5 | OK |
| Non-internal triggers (`public` + `auth.users`) | 36 | 36 | OK |
| Explicitly created public indexes | 39 | 39 | OK |
| Storage buckets (`avatars`, `driver-documents`, `vehicle-photos`, `support-attachments`) | 4 | 4 | OK |
| `service_types` rows | 3 | 3 | OK |
| `operating_areas` rows | 1 | 1 | OK |
| `platform_settings` rows | 10 | 10 | OK |
| Migration history rows | 9 | 9 | OK |

Enum verification: `public.user_role` contains `platform_owner`, `passenger`,
`driver`, `super_admin`. The irreversible `ADD VALUE 'super_admin'` succeeded.

Data-emptiness verification: `auth.users`, `profiles`, privileged profiles,
`rides`, `fare_rules`, `payments`, `driver_earnings`, `payouts`, `ratings`,
`complaints`, `ride_locations` all contain **0 rows**. No owner, test user,
fare, ride or seed record was created.

One intentional non-zero table is `admin_audit_logs` with **10 rows**. They are
`platform_setting.changed` entries generated by the reference-data migration's
insert trigger for the 10 `platform_settings` rows, with a null actor. They are
not users, owners, fares or business data. The older `verify_schema.sql`
expectation of 0 rows for this table is stale; the database was not changed to
match it.

### Storage verification

| Bucket | Public | Size limit | Allowed MIME types |
| --- | --- | ---: | --- |
| `avatars` | Yes | 2 MiB | JPEG, PNG, WebP |
| `driver-documents` | No | 10 MiB | JPEG, PNG, WebP, PDF |
| `vehicle-photos` | No | 10 MiB | JPEG, PNG, WebP |
| `support-attachments` | No | 10 MiB | JPEG, PNG, WebP, PDF |

All **13** reviewed storage policies are present, including owner-scoped access
and `private.is_platform_owner()` admin access.

### Verification-script note

`supabase/verify_schema.sql` could not run as-is through the CLI:

1. The CLI `db query` session search path did not include `extensions`, so
   `center::geometry` failed with `type "geometry" does not exist`.
2. Under `--read-only`, the CLI rejects a leading `SET search_path`.
3. The CLI returns only the final result set of a multi-statement file.

No repository file was modified. Verification was performed with targeted
read-only `SELECT` queries against LENZI-DEV instead. The single PostGIS cast was
also tested in a temporary copy as `center::extensions.geometry`, which
succeeded. The repo verification script may be updated separately to make it
CLI-compatible.

### Security advisor findings

`supabase db advisors --remote=ediknwhkkiupzjjdeoof --type security --level info`
returned **52 findings, all `WARN`, zero `ERROR`**:

| Lint | Count | Meaning |
| --- | ---: | --- |
| `anon_security_definer_function_executable` | 26 | 26 `SECURITY DEFINER` RPCs are executable by `anon` |
| `authenticated_security_definer_function_executable` | 26 | The same 26 RPCs are executable by `authenticated` |

These are the application RPC surface. The admin RPCs
(`admin_dashboard_metrics`, `admin_publish_fare_rule`, `admin_refund_payment`,
`admin_revenue_series`, `admin_review_driver`, `admin_review_payout`) are
`SECURITY DEFINER` but contain internal `private.is_platform_owner()` guards, as
do the other privileged paths. No advisor-driven change was made; this is
recorded for a later security-hardening review.

### Production safety confirmation

- No command in Gate 2 targeted `hzpaxwnswiokkpxurlro`.
- The Production ref does not appear in any Gate 2 command log, in
  `supabase/.temp`, in `supabase/config.jsonc`, or in `apps/web/.env.local`.
- The linked ref was asserted as `ediknwhkkiupzjjdeoof` / `LENZI-DEV` before
  every remote operation.
- Production was not contacted, queried, linked or modified.

---

## 9. Migration review against LENZI-DEV

The migration set was unchanged and was reviewed and checksum-verified
immediately before the Gate 2 apply:

- **No top-level destructive statements:** zero top-level `DROP TABLE`,
  `DROP SCHEMA`, `DROP DATABASE`, `DROP COLUMN`, or `TRUNCATE`.
- **Conditional cleanup only:** 65 `DROP POLICY IF EXISTS` and 14
  `DROP TRIGGER IF EXISTS` statements, recreated immediately.
- **Runtime DML only:** 4 `DELETE` and 6 `UPDATE` statements, all inside
  function bodies. They do not execute during migration.
- **Additive tables:** 28 `CREATE TABLE IF NOT EXISTS`.
- **Function replacement:** 52 `CREATE OR REPLACE FUNCTION` occurrences. On a
  fresh database these create functions; on a non-empty database they would
  replace existing bodies.
- **Irreversible item:** `ALTER TYPE ... ADD VALUE 'super_admin'` is additive but
  effectively irreversible without recreating the enum type.
- **Reference upserts:** `service_types`, `operating_areas` and storage buckets
  use `ON CONFLICT` upserts. On an empty DEV project these are initial inserts.
- **Indexes:** created non-concurrently. Immediate on the empty DEV project;
  potentially blocking on a large database.
- **Extensions:** `postgis` and `pgcrypto` require elevated privileges;
  Supabase's `postgres` role can install them.

Because LENZI-DEV was empty and all nine migrations were pending, the dry-run
matched the intended first application exactly. No duplicate or conflicting
history existed. The actual apply then matched the dry-run: nine migrations, no
seeds, no roles.

---

## 10. CLI `environment` label clarification

CLI 3.5 reports `environment: production` for both projects, including
LENZI-DEV. This label identifies the project's main branch, not its deployment
lifecycle. It is **not** a DEV/PROD classification.

The development/production roles in this document come from the explicit
project identities and the operator's instruction:

- `LENZI-DEV` / `ediknwhkkiupzjjdeoof` = development.
- `lenzi` / `hzpaxwnswiokkpxurlro` = production.

---

## 11. Application and build status

The last local check on 2026-12-14 passed:

| Check | Result |
|---|---|
| Test suite | **9 files, 88 tests passed** |
| ESLint | Clean |
| TypeScript typecheck | Clean (`next typegen` + `tsc --noEmit`) |
| Production build | Success; `/admin` renders dynamically |
| Build routes | 13 app routes plus proxy/middleware |

The test run includes the admin authorization, document validation,
ride-integrity, scheduler and refund-reversal suites. Live E2E and database/RLS
tests are still not run.

Known incomplete areas remain:

- The hosted LENZI-DEV schema is applied. Gate 3 users, owner and fares are
  still absent.
- No fare rules are published.
- `expire_stale_offers()` now has a `pg_cron` scheduler on DEV (applied
  2026-12-13).
- Refund reversal is implemented and applied on DEV. Payout request flow, payout
  state transitions, paid-reference capture and commission reversal remain
  incomplete.
- Admin route protection is now server-side at `/admin`; the database RLS/RPCs
  remain the authoritative boundary.
- Security advisors originally reported 52 `WARN` findings about
  `SECURITY DEFINER` RPC grants to `anon`/`authenticated`. After the Gate 2.6
  apply on DEV the count is 26 (one intentional `anon` warning for `quote_ride`
  plus 25 `authenticated` warnings), plus one unrelated leaked-password
  Auth warning. `docs/SECURITY_REMEDIATION_REPORT.md` records the detail.
- Mobile money, push/SMS workers, real map routing and password reset are
  incomplete.
- Flutter app is still the default counter scaffold.
- No live E2E or DB/RLS tests. Gates 2.6 and 2.7 added static migration
  contract tests, authorization-model tests, admin tests, document tests and
  ride-integrity tests, but no disposable database was available to execute the
  live matrix.

---

## 12. Git status

The remediation work is committed **locally only** (see the final task report for
the commit hash) and **not pushed**. The working tree also contains pre-existing
user edits that were preserved.

Files added or changed by this work:

```text
 M apps/web/app/admin/page.tsx
 M apps/web/components/admin/admin-console.tsx
 M apps/web/components/auth/auth-panel.tsx
 M apps/web/components/driver/driver-console.tsx
 D supabase/config.toml
 M vitest.config.mts
 M tests/ride-integrity.test.ts
?? apps/web/lib/auth/
?? apps/web/lib/documents/
?? docs/ENVIRONMENT_SAFETY.md
?? docs/PRODUCTION_READINESS.md
?? docs/PROJECT_STATUS.md
?? docs/SECURITY_HARDENING_REVIEW.md
?? docs/SECURITY_REMEDIATION_REPORT.md
?? scripts/
?? supabase/config.jsonc
?? supabase/migrations/20261203233752_security_remediation.sql
?? supabase/migrations/20261204090000_driver_document_vehicle_required.sql
?? supabase/migrations/20261204091000_ride_transition_and_driver_counters.sql
?? supabase/migrations/20261204092000_expire_stale_offers_scheduler.sql
?? supabase/migrations/20261204093000_refund_earning_reversal.sql
?? tests/
```

- The LENZI-DEV database received the 19 migrations; Production received none.
- No migration file that had already been applied was edited.
- `supabase/.temp` is gitignored local link state and points to LENZI-DEV.
- `apps/web/.env.local` is gitignored and points to LENZI-DEV.
- Nothing was pushed to any remote.

---

## 13. Approval gates

### Gate 2 — COMPLETE

Gate 2 was approved and completed on 2026-12-04 against LENZI-DEV only. The nine
migrations are applied and verified. No further Gate 2 action is pending.

### Gate 2.5 — COMPLETE

Gate 2.5 was a read-only security hardening review of all 52 advisor findings.
It completed on 2026-12-04 and made no database or repository changes beyond
adding `docs/SECURITY_HARDENING_REVIEW.md`. See that document for the 26-function
analysis, classifications, remediation plan and test matrix.

### Gate 2.6 — COMPLETE on LENZI-DEV

Gate 2.6 prepared a local remediation migration and automated contract tests on
2026-12-04 and applied it to LENZI-DEV on 2026-12-13. The migration filename is
`supabase/migrations/20261203233752_security_remediation.sql`.

It fixes `cancel_ride`, the five driver lifecycle RPCs, the
`expire_stale_offers` client grant, and the incidental `anon` EXECUTE grants.
See `docs/SECURITY_REMEDIATION_REPORT.md` for the before/after matrix, residual
risks and test results.

### Gate 2.7 — COMPLETE on LENZI-DEV

Gate 2.7 prepared two additional migrations and completed the application-layer
hardening. Both migrations were applied to LENZI-DEV on 2026-12-13:

- `20261204090000_driver_document_vehicle_required.sql` requires `vehicle_id`
  for vehicle-scoped documents.
- `20261204091000_ride_transition_and_driver_counters.sql` fixes the
  `searching → accepted` and last-offer `searching → no_driver_found` driver
  transitions and preserves driver counter increments.
- `/admin` is guarded on the server; `platform_owner` and `super_admin` are both
  accepted.
- Driver document uploads validate size, MIME type, session identity and owned
  vehicle.

### Follow-up migrations — COMPLETE on LENZI-DEV

- `20261204092000_expire_stale_offers_scheduler.sql` — `pg_cron` job every
  minute; verified active in `cron.job`.
- `20261204093000_refund_earning_reversal.sql` — reverse matching earnings and
  record a recovery ledger for paid earnings; transactional test passed and
  rolled back.

See `docs/PRODUCTION_READINESS.md` for the scheduler, refund/payout and go-live
analysis.

### Gate 3 — CLOSED / NOT APPROVED

Gate 3 is not implied by Gate 2 and remains closed. It requires separate explicit
approval before any of the following:

1. Create the owner account.
2. Bootstrap the platform owner.
3. Create passenger and driver test users.
   - Exception: on 2026-12-14 the owner requested one passenger and one approved
     driver demo account. They were created on LENZI-DEV only; see
     `docs/DEMO_ACCOUNTS.md`.
4. Publish fare rules.
5. Create demo or production rides.
6. Run the live E2E visitor-isolation and ride-lifecycle tests.
7. Deploy web or mobile to Vercel or any other platform.
8. Change Production database configuration.

### Follow-ups and remaining gates

- [x] Commit `supabase/config.jsonc` / the `config.toml` removal locally.
- [ ] Apply the 19 migrations to Production inside an explicit change window.
- [ ] Update `supabase/verify_schema.sql` so it runs in one pass through the CLI
      (`extensions.geometry` qualification and a single result set).
- [ ] Run the behavioral authorization matrix in
      `docs/SECURITY_REMEDIATION_REPORT.md` on a disposable database.
- [ ] Resolve the remaining admin finance rules: payout request flow, payout
      state transitions, paid reference and commission reversal.
- [ ] Refresh stale documentation counts in the older audit appendix.
- [ ] Push the local commit only when explicitly requested.
- Take a LENZI-DEV snapshot before Gate 3 data changes.

---

## 14. Recommended next action

1. Review `docs/SECURITY_REMEDIATION_REPORT.md` and
   `docs/PRODUCTION_READINESS.md`.
2. Run the full local check (`npm run check`) and the test suite.
3. Approve Gate 3 separately if users, fares, E2E tests or deployment should
   proceed on DEV.
4. Resolve the remaining payout-request, payout-state and commission-reversal
   product decisions.
5. Confirm the local link should remain on LENZI-DEV.
6. Supply the exact Production change window and explicit approval before any
   Production migration, scheduler or deployment action.
7. Push the local commit only on explicit request.

**Current instruction:** the DEV remediation, scheduler, refund rule, local
commit and deployment preparation are complete. Production remains untouched
until the exact change window and approval are supplied.

---

## 15. Local demo pass (2026-12-14)

Requested: usable login accounts, real vehicle photos and a real Chunya map.

- **Accounts.** One passenger and one approved driver exist on LENZI-DEV.
  Credentials, creation method and removal steps are in
  `docs/DEMO_ACCOUNTS.md`. No rides, payments or payouts were created; fare
  rules were added separately in §16.
- **Login UI.** `/auth/login` shows a quick-sign-in card for those accounts in
  development. The card is excluded from production builds unless
  `NEXT_PUBLIC_DEMO_MODE=true`.
- **Photos.** `apps/web/public/vehicles/` now holds three Wikimedia Commons
  photos (CC BY-SA 4.0). Credits: `apps/web/public/vehicles/CREDITS.md`.
- **Map.** `components/ride/chunya-map.tsx` renders live OpenStreetMap tiles
  centred on Chunya and converts clicks into real coordinates. The SVG mock and
  `components/landing/vehicle-art.tsx` were removed.
- **Checks.** `npm run check` passes (tests, lint, typecheck, production build).
- **Production impact.** None. Production has not been contacted; the 17
  migrations remain unapplied there.

---

## 16. Distance fare and map endpoint picker (2026-12-14)

Requested: fares calculated automatically from distance at TZS 2,000 per km,
and map selection of both the start and the destination.

- **Fare rules.** `20261214120000_distance_fare_2000_per_km.sql` seeds three
  active Chunya rules (boda, bajaji, car): base `0`, per km `2000`, per minute
  `0`, minimum `2000`, rounding `50`, commission `0.15`. The flat rate was
  replaced by per-service tiers in §17. See `docs/FARES.md`.
- **Two live bugs fixed.** `quote_ride` raised
  `st_contains(geography, geography) does not exist` and then
  `round(double precision, integer) does not exist`, so no quote had ever
  succeeded. Fixed in `20261214121000_quote_ride_geography_area_fix.sql` and
  `20261214122000_quote_ride_numeric_distance_fix.sql`.
- **Verified on DEV.** Anonymous `quote_ride` returns `perKm = 2000`:
  0.40 km → TZS 2,000 (minimum), 4.11 km → TZS 8,250, 7.61 km → TZS 15,250.
- **Map picker.** `ChunyaMap` now sets both endpoints: chip A (Kuanzia) then
  chip B (Mwisho), auto-advancing after the start is placed, with A/B markers,
  a dashed route line and automatic fit-to-bounds. Text follows the SW/EN
  toggle.
- **Fare UI.** Zero base/time rows are hidden, the distance row shows the km,
  and the rate line shows `TZS 2,000 / km` plus the minimum.
- **Migration count.** 17 versions were applied to LENZI-DEV at this point
  (18 after §17), 0 pending. Production remains untouched.
- **No rides created.** All checks used `quote_ride`, which is read-only.

---

## 17. Per-service fare tiers and rate catalogue (2026-12-14)

Requested: each vehicle class should have its own per-kilometre price, with an
attractive service picker.

- **Tiers.** `20261214123000_per_service_fare_tiers.sql` sets **boda TZS 2,000**,
  **bajaji TZS 3,000** and **car TZS 4,000** per km. Each minimum equals that
  service's one-kilometre rate; base, per-minute and waiting stay `0`,
  commission `0.15`, rounding `50`. Rules are versioned: bajaji and car moved to
  version 2, boda kept version 1.
- **Public rate catalogue.** New `public.fare_catalogue()` returns active
  pricing for active areas (service code, names, seats, area, base, per km,
  minimum, rounding). It is `stable`, `security definer` and granted to `anon`,
  authenticated and `service_role`; the `fare_rules` table itself stays
  owner-only.
- **Verified on DEV.** Anonymous `quote_ride` on a 4.11 km trip:
  boda TZS 8,250, bajaji TZS 12,350, car TZS 16,450. A 0.40 km trip hits each
  minimum: TZS 2,000 / 3,000 / 4,000.
- **Service picker.** Ride planner cards now show the vehicle photo, seats,
  description and a `TZS X / km` badge, with a lime check and bottom accent for
  the selected card. The landing vehicle cards show the same live rates.
- **Fare summary.** The distance row reads `8.3 km × TZS 4,000` and the service
  chip uses a per-service accent colour.
- **Migration count.** 18 versions were applied to LENZI-DEV at this point
  (19 after §18), 0 pending. Production remains untouched.
- **No rides created.** All checks used `quote_ride` and `fare_catalogue`, both
  read-only.

---

## 18. Driver self-service profile fix (2026-12-14)

Reported: saving a vehicle on `/driver` failed with
`insert or update on table "vehicles" violates foreign key constraint
"vehicles_driver_id_fkey"`.

- **Cause.** Only sign-ups that declared `role=driver` were provisioned with a
  `driver_profiles` row. `vehicles.driver_id` references
  `driver_profiles(user_id)`, so a passenger who chose "Become a driver" had
  nothing to reference and every vehicle or document write failed.
- **Fix.** `20261214125000_driver_self_service_profile.sql` adds the
  idempotent, authenticated RPC `ensure_driver_profile()`, which self-heals the
  `profiles` and `driver_profiles` rows for the caller. The driver console calls
  it on mount, and again before vehicle and document writes.
- **Role.** Submitting a complete application promotes the account from
  `passenger` to `driver`. The profile guard now permits only that one
  self-upgrade; `platform_owner` still cannot be self-assigned.
- **Verified on DEV.** Signed in as the passenger demo account (0 driver
  profiles): ensure created the draft row, a test bajaji inserted as `pending`,
  and a PATCH to `role=platform_owner` returned `passenger`. The test vehicle
  and temporary driver profile were deleted afterwards, restoring the demo
  passenger exactly.
- **Migration count.** 19 versions applied to LENZI-DEV, 0 pending. Production
  remains untouched.

---

## 19. Admin verification account (2026-12-14)

Requested: sign in as the platform administrator to verify drivers.

- **Account.** `admin@lenzi.co.tz` / `LenziDemo2026!` (`LENZI Admin`) exists on
  LENZI-DEV with `profiles.role = 'platform_owner'`, `status = 'active'`. The
  Auth user was created with the service role and the role patched afterwards;
  the sign-up trigger cannot and does not grant `platform_owner`. Added to the
  dev-only quick-sign-in card on `/auth/login` and to `docs/DEMO_ACCOUNTS.md`.
- **Verified on DEV.** A temporary passenger account saved a vehicle and three
  documents and submitted an application; the admin signed in through the card,
  opened **Madereva** and clicked **Idhinisha**. The driver and vehicle became
  `approved`, the role became `driver`, and the driver could consent to
  location and go `online`. The temporary driver, vehicle and documents were
  removed afterwards (0 leftover rows). No rides or payments were created;
  Production was not contacted. Close the admin session before working as a
  driver in another tab.

---

## 20. Nearby drivers, preferred booking and live tracking (2026-12-15)

Requested: let a passenger see nearby drivers, choose one, confirm the booking
and track the driver arriving. Migration
`20261214130000_nearby_drivers_and_preferred_booking.sql` was added and applied
to LENZI-DEV.

- **Nearby drivers.** `get_nearby_drivers(lat, lng, service_type)` returns up
  to 10 approved, online, idle drivers with a fresh location and an approved
  active vehicle of the requested category. It returns first name, vehicle,
  rating, trip count, distance, ETA and coordinates rounded to three decimals;
  it never returns a phone number. `get_nearby_driver_counts` now applies the
  same 10-minute location freshness rule.
- **Preferred booking.** `request_ride` gained an optional
  `p_preferred_driver_id`. When supplied, the ride validates that the driver is
  still eligible and sends the offer only to that driver; on decline or expiry
  the normal nearby dispatch takes over. If the chosen driver went offline,
  the RPC raises `Selected driver is no longer available` before creating a
  ride. The old 10-argument signature was dropped to avoid PostgREST overload
  ambiguity.
- **Live tracking.** `get_ride_detail` now returns the assigned vehicle
  category. The passenger map draws nearby drivers, then replaces them with the
  assigned driver, a dashed approach line, heading and live distance/ETA while
  the ride is `accepted`, `driver_arriving` or `driver_arrived`.
- **Admin queue.** Driver cards now load the vehicles and documents for every
  applicant, show the vehicle, plate, status and a core-document count, link
  the three required documents through short-lived signed URLs, and disable
  **Idhinisha** until an active vehicle and all three core documents exist.
  Approving a driver now also approves their pending documents through a new
  trigger.
- **Verified on DEV.** A temporary driver (vehicle `VRF 900` plus national ID,
  driving licence and vehicle registration) appeared in the admin queue with
  `3/3` core documents; the admin clicked **Idhinisha** and the driver, vehicle
  and all three documents became `approved` (role `driver`, reviewed
  documents). The temporary auth user was then deleted (0 profiles, vehicles,
  documents or rides left).
- **Passenger flow verified.** With the demo driver online near Chunya, the
  passenger saw one nearby car (50 m, ~1 min), selected Juma, confirmed a
  5.2 km / TZS 21,000 ride and observed that only Juma received the offer. After
  acceptance the passenger saw the driver and plate, a live map, `222 m ·
  ~1 min`, then `Dereva anakuja` and `Dereva amefika`. The test ride, its
  notifications and the temporary driver location were deleted, and Juma's
  demo profile was restored exactly.
- **Robustness fix.** The passenger status panel now tolerates the
  driver-facing ride payload, which omits `rating` and `totalTrips`. Without
  the guard, a shared browser session could crash the panel with
  `Cannot read properties of undefined (reading 'toFixed')`.
- **Dev-server crash fix.** On a cold build cache, opening `/admin` logged
  `Next.js encountered the unstable value Date.now() while prerendering` and
  `next dev` exited with code 1. `instant = false` relaxes instant-navigation
  validation but the route still prerenders a static shell, and the Supabase
  browser client created by the client component read `Date.now()` during that
  pass. `apps/web/app/admin/page.tsx` now calls `await connection()` first, so
  prerendering stops at the top of the route and the auth check and console
  render only for a real request. Reproduced on a cleared `.next` cache before
  the change and confirmed fixed after it.
- **Discoverability fix.** The driver console only started `watchPosition`
  after going online and ignored geolocation errors, so a driver could look
  "online" while no location was ever recorded — and matching skips drivers
  without a location fresher than 10 minutes. Going online now requests a
  position first. Refined in §22: going online is atomic with a device fix or a
  recent last-known point, and a heartbeat keeps the driver discoverable when
  the browser denies location.
- **Checks.** `npm test` passes 12 files / 109 tests, and `npm run check`
  (shared tests, lint, typecheck and the production build) passes. Migration
  history on DEV is **20 versions, 0 pending**. Production was not contacted.

> Demo note: two tabs in the same browser share the Supabase auth cookie. To
> demo passenger and driver at the same time, use separate browser profiles or
> windows; otherwise signing in as the driver replaces the passenger session.

---

## 21. Road-distance fares (2026-12-15)

Requested: stop pricing rides from straight-line displacement and charge the
distance the vehicle actually drives. Migration
`20261215120000_road_distance_fares.sql` was added and applied to LENZI-DEV.

- **Why.** `quote_ride` multiplied the haversine (as-the-crow-flies) distance by
  a flat 1.35 road factor. A measured Chunya trip was 7.3 km of road but only
  3.9 km straight-line, so the fare was about 40% too low; other routes were
  overcharged.
- **Engine.** `quote_ride` now requires `p_route_distance_km` and
  `p_route_duration_min` and prices those numbers, reporting
  `estimateSource = routed_road_distance`. Displacement is kept only as a sanity
  bound: a routed distance below 98% of the straight line, or above
  `pricing.max_road_factor` (default 4.0) times it, is rejected with
  `Routed distance is not consistent with the pickup and dropoff`. Journeys
  above 500 km are still rejected.
- **Booking.** `request_ride` gained the same two required arguments and forwards
  them to `quote_ride`, so the authoritative booking quote uses the routed
  numbers too. Both previous signatures were dropped so PostgREST resolves one
  overload.
- **Routing.** New server route
  `apps/web/app/api/route-distance/route.ts` asks an OSRM-compatible engine for
  the route, then the planner passes the result to `quote_ride`. The base URL
  comes from the server-only `ROUTING_BASE_URL`, defaulting to the OSRM public
  demo server; it is never shipped to the browser. A 7 s timeout protects the
  quote, responses are cached in memory for 5 minutes, and a routing failure
  shows a localised "road distance unavailable" message instead of falling back
  to displacement.
- **Verified on DEV.** For the map points used in the UI test, OSRM returned
  12.63 km / 18.5 min and the planner quoted **TZS 25,250** for boda (12.62 km
  × TZS 2,000 → 25,240, rounded to 25,250). The created ride stored
  `estimated_distance_km = 12.62`, `estimated_duration_min = 19`,
  `estimate_source = routed_road_distance`. A forged 0.5 km route and a 200 km
  route on a 9.4 km trip were both rejected. The test ride and its
  notifications were deleted afterwards.
- **Checks.** `npm test` passes 13 files / 114 tests; lint and typecheck pass.
  Migration history on DEV is **21 versions, 0 pending**. Production was not
  contacted.

---

## 22. Driver online presence and location heartbeat (2026-12-15)

Requested: stop the driver dashboard showing "Eneo lako halipatikani" while the
driver is online, and keep visibility working when the browser denies
geolocation. Migration
`20261215130000_driver_online_location_heartbeat.sql` was added and applied to
LENZI-DEV.

- **Ordering regression fixed.** The previous console uploaded a position with
  `update_driver_location()` *before* switching availability, but that RPC
  refuses to run while the driver is offline (`Location updates require online
  availability`). Going online could therefore fail even with location enabled.
- **Atomic online.** New `go_online(lat, lng, ...)` validates the same
  preconditions as `set_driver_availability('online')` (approved, consent,
  approved active vehicle, no active ride), stores the device fix in
  `driver_locations` and `driver_profiles`, and turns availability on in one
  transaction. `set_driver_availability` remains for going offline.
- **Last-known fallback.** With no device position, `go_online` reuses the last
  stored point when it is younger than
  `matching.location_heartbeat_max_minutes` (default 60, capped at 24 h) and
  reports `source = 'last_known'`; otherwise it raises `Location is required to
  go online` and the driver stays offline.
- **Heartbeat.** `refresh_driver_location()` marks the stored point fresh while
  availability is online or busy, but never invents or moves it. The console
  calls it on a permission error, every two minutes, and from **Jaribu tena**.
  This keeps an online driver inside the 10-minute matching window when
  geolocation is blocked.
- **Quiet fallback.** While the last-known point is usable, the dashboard shows
  only a small `ENEO LA MWISHO` chip beside `ONLINE`; the amber warning appears
  only when no usable point exists. The console reads the Permissions API: a
  hard denial explains the site setting and offers **Pakia upya** instead of a
  retry that cannot succeed.
- **Verified on DEV.** Both demo drivers went online with a device fix
  (`source: device`), the heartbeat returned a fresh timestamp, and a second
  `go_online` with no coordinates returned `source: last_known`. The passenger
  RPC then listed `LENZI · TA123` (0.84 km) for bajaji and
  `Juma · MC 447 DEF` (0.56 km) for car. In a browser whose geolocation is
  denied, the card showed **ONLINE** and the `ENEO LA MWISHO` chip with no
  alert and no console errors, and the open dashboard refreshed
  `location_updated_at` through the heartbeat.
- **Checks.** `npm test` passes 14 files / 118 tests; lint, typecheck and
  `npm run check` pass. Migration history on DEV is **22 versions, 0 pending**.
  Production was not contacted.

---

## 23. Reliable road-distance routing (2026-12-17)

Requested: stop the ride planner showing "Umbali wa barabara haupatikani kwa
sasa. Bei haiwezi kuhesabiwa" when a routing request slows down.

- **Cause.** The server route queried only the OSRM public demo with a 7 s
  timeout. Node's fetch intermittently stalled on that host while the FOSSGIS
  OSRM car mirror answered the same route in under a second.
- **Fix.** `apps/web/app/api/route-distance/route.ts` now races the primary
  provider and an OSRM-compatible fallback list (`ROUTING_FALLBACK_URLS`,
  default `https://routing.openstreetmap.de/routed-car`) in parallel, prefers
  IPv4 DNS results, allows 8 s per provider, and caches routes for 30 minutes.
  If every provider fails, a previously cached road distance is served instead
  of blocking the fare. The planner retries once automatically and offers a
  localised **Jaribu tena** / **Try again** button in the fare panel. No
  displacement fallback was added; `quote_ride` remains authoritative.
- **Verified on DEV.** For pickup (-8.52489, 33.39257) to drop-off (-8.5439,
  33.43138), `/api/route-distance` returned `{"distanceKm":6.31,
  "durationMin":7.9,"source":"osrm"}` and the subsequent `quote_ride` for
  bajaji returned TZS 18,950 with `estimateSource = routed_road_distance`.
  In the planner UI, map points quoted TZS 10,100 with no route error or
  console errors.
- **Checks.** `npm test` passes 14 files / 120 tests; lint and typecheck pass.
  Production was not contacted.

---

## 24. Vercel hosting, AI discoverability and SEO (2026-12-17)

Requested: prepare hosting on Vercel, make the platform readable by AI agents
and search assistants (ChatGPT, Claude, Google and others), and improve SEO and
performance.

- **Hosting.** Added `apps/web/vercel.json` (Next.js framework, `jnb1`
  Johannesburg region, closest to Tanzania) and step-by-step instructions in
  `docs/VERCEL_DEPLOYMENT.md`. The actual Vercel import/deploy still requires the
  owner's Vercel login and an approved environment; no deployment was performed.
- **AI discoverability.** `/llms.txt` and `/llms-full.txt` provide concise and
  full Markdown context in Kiswahili/English; `/robots.txt` explicitly allows
  Googlebot, Google-Extended, Bingbot, GPTBot, OAI-SearchBot, ChatGPT-User,
  ClaudeBot, Claude-SearchBot, PerplexityBot and other agents while blocking
  `/admin`, `/auth` and `/api`; `/sitemap.xml` lists all public pages. The auth
  proxy skips these metadata routes.
- **SEO.** Home page emits `TaxiService` + `WebSite` JSON-LD, support page emits
  `FAQPage` JSON-LD from the visible FAQ, every public page has a canonical URL,
  and the stale "illustrative map" FAQ was updated to describe OpenStreetMap
  and road routing. Site origin resolves from `NEXT_PUBLIC_SITE_URL`, then
  Vercel production/preview URLs.
- **Performance/security.** Enabled compression, disabled `X-Powered-By`, and
  added `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy` and HSTS headers; existing `next/font` and `next/image`
  optimizations remain.
- **Checks.** `npm test` passes 15 files / 127 tests; lint, typecheck and build
  pass. No production service was contacted.

---

## 25. Cash payment confirmation, admin payment amount and refresh (2026-12-17)

Requested: activate cash-payment confirmation after the passenger pays the
driver, show the payment amount on the admin dashboard, and make the refresh
button work in every part of the system, especially after a completed journey.
Migration `20261217120000_cash_payment_confirmation.sql` was added and applied
to LENZI-DEV.

- **Cash confirmation.** `confirm_cash_payment` now accepts the ride passenger
  or the assigned driver (NULL-safe participant check) and still refuses any
  ride that is not `completed`, any non-cash ride, and any payment already
  refunded. It writes `paid` / `paid_at` once, keeps the idempotent
  `cash:<ride_id>` reference, makes the matching earning `available` unless
  reversed, and returns the payment id, amount and paid time.
- **Passenger and driver UI.** The passenger panel shows a
  **Thibitisha nimemlipa dereva** / **Confirm I paid the driver** action on a
  completed unpaid cash ride and shows the confirmed amount afterwards. The
  driver keeps **Confirm cash payment** and now sees the amount and payment
  status. `get_ride_detail` exposes `paymentAmount` and `paymentPaidAt`.
- **Admin dashboard.** `admin_dashboard_metrics` adds
  `confirmedPaymentAmount`, `confirmedPaymentsCount`, `pendingPaymentAmount`
  and `pendingPaymentsCount`. The overview and finance tabs show confirmed and
  pending payment cards, the rides table has a payment-amount column with
  payment status, and the finance tab lists recent payments with paid amounts
  and confirmation times.
- **Refresh buttons.** The passenger ride panel now keeps its **Sasisha** /
  **Refresh** button visible on completed, cancelled and `no_driver_found`
  rides and reports refresh errors. The driver console gained a dashboard
  refresh button (header and active-ride card) that reloads offers, profile,
  summary and ride detail. The admin refresh reloads metrics, payments, rides,
  payouts and the other reference data.
- **Verified on DEV.** A transactional test (rolled back) inserted a completed
  test ride: `complete_ride` returned `paymentStatus = pending` and
  `paymentAmount = 25250`; an unrelated user was rejected with `42501`; the
  passenger confirmed payment (`status = paid`, amount `25250`), the driver
  reconfirmed idempotently, `get_ride_detail` returned the paid amount/time,
  the earning became `available` (net `21462`), and admin metrics reported
  `confirmedPaymentAmount = 25250` with `confirmedPaymentsCount = 1` and zero
  pending. No test rows remain on DEV (0 completed rides, 0 payments,
  0 earnings).
- **Checks.** `npm test` passes 16 files / 135 tests; lint, typecheck and
  `npm run check` pass. Migration history on DEV is **23 versions, 0 pending**.
  Production was not contacted.
