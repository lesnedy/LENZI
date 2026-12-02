# LENZI

Locally operated ride-hailing for **Chunya, Mbeya — Tanzania**. Boda Boda,
Bajaji and Cars. Prices in **TZS**. Kiswahili first, English second.

> **Status:** backend + web are implemented; the database schema still has to be
> applied to the target Supabase project, fares must be published, and the
> Flutter app is still the default scaffold. See
> [`docs/LENZI_AUDIT_REPORT.md`](docs/LENZI_AUDIT_REPORT.md) for the full audit.

## Stack

- **Web:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Backend:** Supabase (PostgreSQL 17, PostGIS, Auth, Storage, RLS)
- **Shared:** `packages/shared` — types, pricing, ride-state, formatting
- **Mobile:** Flutter (scaffold only — not feature-complete)
- **Tests:** Vitest for the shared package

## Repository layout

```
apps/web          Next.js web app (passenger, driver, admin, auth, support)
apps/mobile       Flutter app (default scaffold)
packages/shared   Shared types, pricing and ride-state logic
supabase          Migrations, config and generated APPLY_ALL.sql
docs              Audit report and deployment guide
```

## Quick start

```bash
npm install
cp .env.example apps/web/.env.local   # then fill in Supabase values
npm run dev:web                       # http://localhost:3000
```

The database must be migrated and fares published before booking works. Follow
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Checks

```bash
npm run check          # tests + lint + typecheck + build
npm run test:shared
npm run lint:web
npm run typecheck:web
npm run build:web
```

## Roles

`platform_owner` (super admin), `passenger`, `driver`. The owner is bootstrapped
out-of-band with the service role; it can never be self-assigned from client
metadata.

## Important

- No fares are seeded. `quote_ride` fails until an owner publishes fare rules.
- Only cash is enabled. Mobile money, push/SMS and payouts are not production-ready.
- `supabase/APPLY_ALL.sql` is generated from the migrations; edit the migrations,
  not the generated file.
- Never commit real credentials. `apps/web/.env.local` is gitignored.
