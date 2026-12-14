# LENZI — Environment Safety and Target Verification

**Last updated:** 2026-12-13
**Status:** Canonical environment reference. Read this before any migration,
`supabase link`, `supabase db push`, SQL Editor session, or security test.

---

## 1. Canonical environment mapping

| Role | Project name | Project ref | Use |
|---|---|---|---|
| **Development** | **LENZI-DEV** | `ediknwhkkiupzjjdeoof` | All local development, linking, migration review, dry-runs, tests and security work |
| **Production** | **lenzi** | `hzpaxwnswiokkpxurlro` | Live service. Never used for development, migrations, or security testing |

> **STOP — Production warning**
>
> `hzpaxwnswiokkpxurlro` is **Production**. Do **not** run `supabase link`,
> `supabase db push`, `supabase migration up`, `APPLY_ALL.sql`, ad-hoc SQL, or
> any security test against it. A development migration applied to Production
> can alter live data, grants, policies and availability.

The local CLI link state (`supabase/.temp/project-ref`) and the local web
environment (`apps/web/.env.local`) must point to **LENZI-DEV**. Both are
git-ignored and must never contain the Production ref.

---

## 2. Pre-apply target guard

A read-only guard is provided at:

```text
scripts/verify-supabase-target.ps1
```

It reads `supabase/.temp/project-ref`, requires exactly
`ediknwhkkiupzjjdeoof`, explicitly rejects `hzpaxwnswiokkpxurlro`, and exits
non-zero on any mismatch, missing file, unreadable file or empty value.

### Run it

From the repository root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/verify-supabase-target.ps1
```

or, where PowerShell 7 is installed:

```powershell
pwsh -File scripts/verify-supabase-target.ps1
```

Expected success output:

```text
OK: environment      = Development
OK: project name     = LENZI-DEV
OK: project ref      = ediknwhkkiupzjjdeoof
OK: Production ref 'hzpaxwnswiokkpxurlro' was rejected if present.

This check is read-only. No migration was applied and no database connection was made.
```

### What the guard does not do

- It does **not** connect to Supabase.
- It does **not** run a migration, `db push`, `migration up`, or SQL.
- It does **not** create users, data, fares, rides or payments.
- It does **not** print secrets. It prints only the project ref.
- It is **not** wired into any automatic deployment or migration workflow.

It is a pre-flight check, not an authorization to apply anything.

### Failure behaviour

| Condition | Result |
|---|---|
| File missing | Exit 1 |
| File unreadable | Exit 1 |
| File empty / whitespace | Exit 1 |
| Ref is Production `hzpaxwnswiokkpxurlro` | Exit 1 with explicit Production warning |
| Ref is any other value | Exit 1 |
| Ref is `ediknwhkkiupzjjdeoof` | Exit 0 |

The optional `-ProjectRefFile` parameter exists only so the guard itself can be
tested with temporary files. Do not use it to bypass the check in normal
operation.

---

## 3. Required pre-apply checklist

Before any future migration apply (separate approval required):

1. Run `scripts/verify-supabase-target.ps1` and confirm exit code 0.
2. Confirm `supabase/.temp/project-ref` is `ediknwhkkiupzjjdeoof`.
3. Confirm `supabase/.temp/linked-project.json` names **LENZI-DEV**.
4. Confirm `apps/web/.env.local` uses
   `https://ediknwhkkiupzjjdeoof.supabase.co` and no Production ref.
5. Confirm the migration set is reviewed and the only pending files are the
   intended prepared migrations.
6. Take a LENZI-DEV snapshot/backup.
7. Apply only through the approved `supabase db push` path. Never run
   `APPLY_ALL.sql` or manual remote SQL.
8. Re-run the security advisor and the authorization matrix after apply.

If any check fails, stop and request clarification. Do not “try it and see”.

---

## 4. Documentation reconciliation note

`docs/GATE2_PREFLIGHT.md` is a **historical** document from 2026-12-03. It
records an earlier attempt that treated `hzpaxwnswiokkpxurlro` as DEV. That
classification was wrong. The document now carries a correction banner and must
not be used to choose a target. The canonical mapping is the table in section 1
of this file.

The same correction banner and target fixes were applied to the other
pre-split documents:

- `docs/PRE_APPLY_VERIFICATION.md`
- `docs/DATABASE_IMPLEMENTATION_REPORT.md`
- `docs/SCHEMA_INVENTORY.md`
- `docs/APPLY_ALL_REVIEW.md`
- `docs/LENZI_AUDIT_REPORT.md`

`supabase/APPLY_ALL.sql` is a generated convenience file. It is **not** an
approved execution path. Its header now warns that the target must be verified
and that Production must never be used. Prefer `supabase db push` against the
verified DEV project so migration history is recorded.

One historical comment remains in the already-applied migration
`supabase/migrations/20261203120100_platform_reconciliation.sql` (line 5). The
file is not edited after apply. Treat that comment as stale; the table in
section 1 is authoritative.

---

## 5. Current safety state

- On **2026-12-13** the five pending migrations were applied to **LENZI-DEV
  only** through `supabase db push`, and all are recorded in migration history:
  `20261203233752_security_remediation.sql`,
  `20261204090000_driver_document_vehicle_required.sql`,
  `20261204091000_ride_transition_and_driver_counters.sql`,
  `20261204092000_expire_stale_offers_scheduler.sql`,
  `20261204093000_refund_earning_reversal.sql`.
- The `lenzi-expire-stale-offers` `pg_cron` job runs
  `public.expire_stale_offers()` every minute on LENZI-DEV.
- Refund reversal and the driver recovery ledger are applied on LENZI-DEV and
  passed a rolled-back transactional test.
- Production was not contacted or modified.
- No users, fares, rides, payments, payouts or test data were created. The
  refund test fixtures were created inside a transaction that was rolled back.
