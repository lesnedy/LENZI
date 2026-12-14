# LENZI — Gate 2 preflight and execution blocker

> **Environment correction (2026-12-13):** This document predates the DEV/PROD
> split. Its references to `hzpaxwnswiokkpxurlro` as the development project are
> wrong: that ref is **Production**. The approved development project is
> **LENZI-DEV** `ediknwhkkiupzjjdeoof`. Follow `docs/ENVIRONMENT_SAFETY.md`; never
> link to or apply anything against `hzpaxwnswiokkpxurlro`.

**Date:** 2026-12-03
**Status:** **STOPPED BEFORE EXECUTION.** No migration, DDL, DML, user, owner,
fare or deployment action was performed.
**Brand:** LENZI (unchanged).

---

## 1. Target identity

| Check | Evidence | Result |
|---|---|---|
| Project URL | `apps/web/.env.local` and operator instruction | `https://hzpaxwnswiokkpxurlro.supabase.co` |
| Project reference | `sb-project-ref` response header from `/auth/v1/settings` | `hzpaxwnswiokkpxurlro` |
| Project name | Operator instruction | **LENZI** |
| Application schema | `GET /rest/v1/service_types?select=code` | `404` — table absent |
| Auth settings | `GET /auth/v1/settings` | email enabled, signup enabled, auto-confirm off, phone/anonymous off |

The reference ID matches the operator-authorized project. No other project was
contacted with a write request.

---

## 2. DEV classification

**Recorded at the time:** the operator's Gate 2 authorization stated that
`hzpaxwnswiokkpxurlro` was the **confirmed LENZI DEV project**. **That
attestation is now known to be wrong.** `hzpaxwnswiokkpxurlro` is Production.
The approved development project is **LENZI-DEV** `ediknwhkkiupzjjdeoof`; see
`docs/ENVIRONMENT_SAFETY.md`.

**Independent verification:** **not possible in this environment.**

- Supabase has no built-in DEV/PROD project label.
- The Management API requires `SUPABASE_ACCESS_TOKEN`; none is set or stored.
- The Supabase dashboard in the in-app browser is **signed out**.
- Organization name cannot be read without the Management API or dashboard.

Per the Gate 2 instruction ("If the target project cannot be positively verified
as DEV, STOP and request clarification"), execution is stopped. The operator
attestation is recorded, but it is not an independent verification.

---

## 3. Migration set and order

Nine files, filename order:

| # | File | SHA-256 (first 16) |
|---:|---|---|
| 1 | `20261125120000_extensions.sql` | `7F21AE05153915A8` |
| 2 | `20261125120100_schema.sql` | `482E790529E9C2B8` |
| 3 | `20261125120200_security.sql` | `D415FC361BB262F8` |
| 4 | `20261125120300_ride_engine.sql` | `61D022B036D7914E` |
| 5 | `20261125120400_admin.sql` | `C093207CAC51EE22` |
| 6 | `20261125120500_storage.sql` | `112CCF23B3B8AF73` |
| 7 | `20261125120600_reference_data.sql` | `5817FC43571A29F2` |
| 8 | `20261203120000_super_admin_role.sql` | `9C4D38F6A693E762` |
| 9 | `20261203120100_platform_reconciliation.sql` | `4DEAB33FDD096626` |

`supabase/APPLY_ALL.sql` was regenerated from these files and is byte-identical
to the current file (SHA-256 `50010ECD793AE466F5904AE17C24F01AEFADC55BC74396FB5546417FF3BD3AFD`).
It contains exactly one `BEGIN;`, one `COMMIT;` and nine `-- FILE:` markers.

---

## 4. Destructive-operation scan

A top-level AST parse (`pgsql-parser`) of each migration found:

- **No** `DROP TABLE`, `DROP SCHEMA`, `DROP DATABASE`, `DROP COLUMN`,
  `TRUNCATE`, top-level `DELETE FROM`, or top-level `UPDATE ... SET`.
- `DROP` statements are limited to `DROP TRIGGER IF EXISTS` and
  `DROP POLICY IF EXISTS` before recreation.
- `ALTER TABLE` statements are `ENABLE ROW LEVEL SECURITY`, `ADD COLUMN`
  (nullable), or policy-related; none drop a column.
- `INSERT` statements are reference data, storage buckets, or guarded
  `ON CONFLICT` profile backfills.
- `ALTER TYPE ... ADD VALUE 'super_admin'` is additive but effectively
  irreversible.

Runtime `UPDATE`/`DELETE` statements exist only **inside function bodies** and
do not execute during migration.

---

## 5. Duplicate / history check

**Cannot be completed without database access.**

- The project is empty at the REST layer (`service_types` returns `404`).
- `supabase_migrations.schema_migrations` cannot be queried because the CLI is
  not linked and no database password is available.
- No migration history was bypassed or modified.

Because execution will use `supabase db push --remote`, the CLI will check and
record history atomically. The manual `APPLY_ALL.sql` path will **not** be used,
because it would bypass migration history.

---

## 6. Execution blocker

| Requirement | State |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | **Not set** |
| Stored CLI token (`~/.supabase/access-token`) | **Absent** |
| `SUPABASE_DB_PASSWORD` | **Not set** |
| `pgpass` / saved connection | **Absent** |
| `supabase link` project ref | **Not linked** |
| Dashboard session | **Signed out** |
| `psql` client | **Not installed** |

`supabase projects list` fails with `AccessTokenRequiredError`.
`supabase migration list --linked` fails with `ProjectRefNotLinkedError`.
There is therefore no authorized path to execute the migrations from this
session.

### Re-check after operator login/link (2026-12-03 09:28 +03:00)

The operator reported that CLI login and project linking were completed.
Re-checking the environment that runs OpenCode found:

- `C:\Users\BEN\.supabase\profile` — **absent** (CLI debug says "using the
  default profile").
- `C:\Users\BEN\.supabase` contains only `telemetry.json`.
- No `access-token` file under the user profile.
- Windows Credential Manager has no Supabase entry.
- `supabase/.temp/project-ref` — **absent**.
- `supabase projects list` — still `AccessTokenRequiredError`.
- `supabase migration list --remote` — still `ProjectRefNotLinkedError`.
- The in-app Supabase dashboard is still signed out.

The login/link state therefore exists in a different environment (for example,
the operator's local terminal or browser) and is not visible to the OpenCode
execution environment. The read-only migration checks cannot run until the CLI
is authenticated and linked **on the machine that runs OpenCode**.

---

## 7. Recovery procedure

The target is empty, so there is no application data to back up. Recovery after
a failed first apply is:

1. Inspect the error and the transaction state reported by `db push`.
2. Because all DDL is additive and guarded, re-running `db push --remote` is
   normally safe; it will skip versions already recorded.
3. If a partially applied state must be discarded, restore the project from the
   Supabase backup/snapshot for the pre-apply point. Do not run a force reset.

No backup was taken because no write was attempted.

---

## 8. Gate 3

**Not performed.** No platform owner user, `bootstrap_platform_owner`, test
users, fares, E2E tests or deployment. Gate 3 remains unauthorized.

---

## 9. To proceed

The operator must provide one of:

- **Preferred:** run `supabase login` and
  `supabase link --project-ref ediknwhkkiupzjjdeoof` on this machine, so the CLI
  has an access token and database credentials. **Do not use
  `hzpaxwnswiokkpxurlro`; it is Production.** Alternatively,
- set `SUPABASE_ACCESS_TOKEN` and the database password in the execution
  environment.

Also confirm the organization name and that the organization is the LENZI
**DEV** organization. After that, the sequence is:

```powershell
supabase migration list --remote
supabase db push --remote --dry-run
supabase db push --remote
```

Then run `supabase/verify_schema.sql` and report the results.
