# LENZI — Production Deployment Runbook

**Prepared:** 2026-12-14
**Status:** **NOT EXECUTED.** This is a plan only.
**Development:** LENZI-DEV — `ediknwhkkiupzjjdeoof`
**Production:** lenzi — `hzpaxwnswiokkpxurlro`
**Change window:** _not supplied_
**Approval:** _not supplied_

> **Hard gate:** do not run any command in this document until the exact
> Production change window and explicit approval are supplied. Nothing in this
> file authorizes contact with Production by itself.

---

## 1. Scope

Apply the 22 migrations in `supabase/migrations/` to Production in filename
order, enable the offer-expiry scheduler, then deploy the web app.

The thirteen newest migrations are:

| Version | File |
|---|---|
| `20261203233752` | `20261203233752_security_remediation.sql` |
| `20261204090000` | `20261204090000_driver_document_vehicle_required.sql` |
| `20261204091000` | `20261204091000_ride_transition_and_driver_counters.sql` |
| `20261204092000` | `20261204092000_expire_stale_offers_scheduler.sql` |
| `20261204093000` | `20261204093000_refund_earning_reversal.sql` |
| `20261214120000` | `20261214120000_distance_fare_2000_per_km.sql` |
| `20261214121000` | `20261214121000_quote_ride_geography_area_fix.sql` |
| `20261214122000` | `20261214122000_quote_ride_numeric_distance_fix.sql` |
| `20261214123000` | `20261214123000_per_service_fare_tiers.sql` |
| `20261214125000` | `20261214125000_driver_self_service_profile.sql` |
| `20261214130000` | `20261214130000_nearby_drivers_and_preferred_booking.sql` |
| `20261215120000` | `20261215120000_road_distance_fares.sql` |
| `20261215130000` | `20261215130000_driver_online_location_heartbeat.sql` |

All 22 are already applied and verified on LENZI-DEV.

## 2. Preconditions

- [ ] Exact change window supplied in writing.
- [ ] Explicit Production approval supplied in writing.
- [ ] Production backup/snapshot confirmed immediately before the window.
- [ ] `git status` is clean and the intended commit is checked out.
- [ ] `npm run check` and `npm test` pass on that commit.
- [ ] `scripts/verify-supabase-target.ps1` exits 0 (local link is still DEV).
- [ ] The operator has the Production database password available without
      pasting it into shell history or a shared transcript.
- [ ] The web hosting project's `NEXT_PUBLIC_*` values are known and correct.
- [ ] A named rollback owner and communication channel are set.

The repository's local CLI link must stay on **LENZI-DEV**. Do not run
`supabase link` against Production inside this workspace.

## 3. Backup

Preferred, in order:

1. Confirm the Production dashboard shows a recent automatic backup and, if
   enabled, point-in-time recovery coverage for the change window.
2. Run a logical dump from a machine with Docker/Podman:

   ```bash
   supabase db dump --remote=<production-ref-or-url> -f prod-pre-apply.sql
   ```

   Store the dump outside the repository and never commit it.

3. If neither is available, **stop**. Do not apply without a rollback point.

## 4. Apply in an isolated directory

Use a temporary directory so the repository link never points at Production.
Copy only the migrations and the CLI config.

```powershell
$temp = Join-Path $env:TEMP "lenzi-prod-apply-<window>"
New-Item -ItemType Directory -Force $temp | Out-Null
Copy-Item -Recurse supabase $temp
Copy-Item package.json,package-lock.json $temp
Set-Location $temp

npx supabase link --project-ref hzpaxwnswiokkpxurlro
npx supabase migration list --remote
npx supabase db push --remote --dry-run
```

Confirm the dry-run lists exactly the expected pending files, then apply:

```powershell
npx supabase db push --remote --yes
```

Do not use `--include-all`, `APPLY_ALL.sql`, or manual SQL for the schema
migrations. `db push` records history and is the only approved schema path.

After the apply:

```powershell
npx supabase migration list --remote
```

Expected: all 22 versions recorded, 0 pending.

Then leave the temporary directory and delete it so its `.temp` link state does
not persist:

```powershell
Set-Location $env:USERPROFILE
Remove-Item -Recurse -Force $temp
```

## 5. Post-apply verification (read-only)

Run against Production only inside the approved window. Replace
`<production-ref>` with `hzpaxwnswiokkpxurlro`.

```bash
npx supabase db query --remote=<production-ref> --read-only \
  "select version, name from supabase_migrations.schema_migrations order by version;"
```

```bash
npx supabase db query --remote=<production-ref> --read-only \
  "select jobid, schedule, command, active from cron.job where jobname = 'lenzi-expire-stale-offers';"
```

Expected: one active job, `* * * * *`, `select public.expire_stale_offers();`.

```bash
npx supabase db query --remote=<production-ref> --read-only \
  "select column_name from information_schema.columns where table_schema='public' and table_name='driver_earnings' and column_name in ('reversed_amount','reversal_reason','reversed_at');"
```

```bash
npx supabase db query --remote=<production-ref> --read-only \
  "select count(*) filter (where has_function_privilege('anon', p.oid, 'EXECUTE')) as anon_exec, count(*) filter (where has_function_privilege('authenticated', p.oid, 'EXECUTE')) as auth_exec, count(*) filter (where has_function_privilege('service_role', p.oid, 'EXECUTE')) as svc_exec, count(*) as total from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='public' and p.prosecdef;"
```

Expected: `anon_exec = 1`, `auth_exec = 25`, `svc_exec = 26`, `total = 26`.

```bash
npx supabase db advisors --remote=<production-ref> --type security
```

Expected: no `ERROR`; the same 26 `SECURITY DEFINER` warnings as DEV plus the
leaked-password Auth warning.

```bash
npx supabase db query --remote=<production-ref> --read-only \
  "select count(*) as public_tables, count(*) filter (where c.relrowsecurity) as rls_enabled from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r';"
```

Expected: equal table and RLS counts.

### Behavior smoke test

Use only approved Production test accounts. Do not create ad-hoc users or fares
in this step.

- [ ] A passenger can quote and request a ride for a published fare.
- [ ] A driver can accept, arrive, start and complete a ride.
- [ ] Cash confirmation makes the earning available.
- [ ] A last-offer decline moves the ride to `no_driver_found`.
- [ ] The scheduler leaves no ride stuck in `searching` after offer expiry.
- [ ] A test refund reverses the driver earning and does not overstate the
      available balance; refund after payout records a recovery entry.

## 6. Web deployment

Only after the database verification passes.

- Build command: `npm run build:web`.
- Output: Next.js (Vercel detects it).
- Set the Production `NEXT_PUBLIC_SUPABASE_URL` and
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the hosting project.
- Never set `SUPABASE_SERVICE_ROLE_KEY` in a client-visible environment.
- Do not reuse the DEV environment.
- Smoke test `/`, `/auth/login`, `/ride`, `/driver`, `/admin` and
  `/admin/preview`.
- Confirm `/admin` redirects unauthenticated and non-admin visitors.
- Confirm the browser bundle does not contain a service-role key.

## 7. Rollback

There is no down migration for the eight new files.

1. If the schema apply fails mid-way, stop. Do not re-run blindly.
2. Restore the pre-window backup/snapshot if verification fails or the app is
   unsafe. This reverts data and schema together.
3. If only the scheduler is wrong, unschedule the job and correct it in a small
   follow-up migration:

   ```sql
   select cron.unschedule('lenzi-expire-stale-offers');
   ```

4. If only the web deploy is wrong, roll the hosting project back to the prior
   deployment. The database can stay at the applied version.
5. Record the failure, the exact migration versions reached, and the restore
   point used.

## 8. Stop conditions

Stop and escalate if any of these occurs:

- The dry-run lists an unexpected migration or skips one.
- Migration history on Production does not match the expected 22.
- Any advisor `ERROR` appears.
- `pg_cron` is unavailable or the job does not become active.
- A business table is unexpectedly non-empty in a way that suggests the wrong
  project.
- Any command reports `hzpaxwnswiokkpxurlro` while the operator expected DEV, or
  the reverse.
- The backup/restore point is missing.

## 9. Execution record

Fill in only during the approved window.

| Item | Value |
|---|---|
| Change window start | |
| Change window end | |
| Approver | |
| Operator | |
| Commit deployed | |
| Dry-run result | |
| Applied versions | |
| Migration history after | |
| Advisor result | |
| Scheduler job id | |
| Web deployment id | |
| Rollback point | |
| Outcome | |
