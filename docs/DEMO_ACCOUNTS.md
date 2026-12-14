# Local demo accounts (LENZI-DEV only)

Created 2026-12-14 on request, against **LENZI-DEV** (`ediknwhkkiupzjjdeoof`).
Production (`hzpaxwnswiokkpxurlro`) was not contacted.

| Role | Email | Password | Profile |
| --- | --- | --- | --- |
| Passenger (abiria) | `abiria@lenzi.co.tz` | `LenziDemo2026!` | Asha Mwakyusa, `+255754000111` |
| Driver (dereva) | `dereva@lenzi.co.tz` | `LenziDemo2026!` | Juma Mwinyi, `+255754000222` |

The driver profile is `approved`, holds licence `DL-CHUNYA-4471`, and owns one
verified vehicle: Toyota IST 2016, white, plate `MC 447 DEF`, 4 seats.

## How they were created

- Supabase Auth Admin API (`POST /auth/v1/admin/users`) with
  `email_confirm: true`; no confirmation email was sent.
- `raw_user_meta_data` sets `full_name`, `role` (`passenger` or `driver`) and
  `language` (`sw`), so the existing `handle_new_user` trigger provisioned
  `profiles` and `driver_profiles`.
- Approval fields and the vehicle row were written with the service role. The
  driver profile is the only row whose `approval_status` is not `draft`.
- Sign-in was verified with the password grant for both accounts; each returned
  a valid session.

No fares, rides, payments, payouts, documents or balance entries were created.
The accounts contain no trip history.

## Where they appear in the UI

`/auth/login` renders a quick-sign-in card when the app runs outside a
production build. Clicking a card fills and submits the credentials.

Gate:

```ts
process.env.NODE_ENV !== "production" ||
  process.env.NEXT_PUBLIC_DEMO_MODE === "true";
```

A production build is therefore clean by default. `NEXT_PUBLIC_DEMO_MODE` is
`false` in `apps/web/.env.local`, which was not modified.

## Removing the demo accounts

Run against LENZI-DEV only:

```sql
delete from auth.users
where email in ('abiria@lenzi.co.tz', 'dereva@lenzi.co.tz');
```

`profiles`, `driver_profiles` and `vehicles` cascade from `auth.users`, so the
vehicle `MC 447 DEF` disappears with the driver. Verify afterwards:

```sql
select count(*) from auth.users;
select count(*) from public.driver_profiles;
select count(*) from public.vehicles;
```

The demo password is printed in the development login form and must not be
reused for a real user. Delete or rotate these accounts before any public
deployment:

- The login form hides the card in production builds.
- The password itself is not a secret in DEV, but it is weak by design.

## Related changes in this pass

- Real Tanzanian vehicle photos replace the SVG art in
  `components/landing/vehicles-section.tsx`; credits are in
  `apps/web/public/vehicles/CREDITS.md`.
- `components/ride/chunya-map.tsx` now renders live OpenStreetMap tiles for
  Chunya instead of the illustrative SVG. Tiles require an internet connection;
  the component shows a notice if they cannot load. Tile usage follows the
  [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/);
  a production deployment should use a paid tile provider or self-hosted tiles.
