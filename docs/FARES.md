# Fares — per-service distance pricing

Applied to **LENZI-DEV** (`ediknwhkkiupzjjdeoof`) on 2026-12-14. Production is
unchanged; these migrations travel with the normal release.

Each vehicle class has its own per-kilometre rate. The passenger app shows the
rate on every service card and in the fare summary; the database is the only
source of truth.

## Active rates

One rule per service type in operating area **Chunya mjini**:

| Service | Base | Per km | Per minute | Minimum | Rounding | Commission |
| --- | --- | --- | --- | --- | --- | --- |
| Boda Boda | TZS 0 | **TZS 2,000** | TZS 0 | TZS 2,000 | TZS 50 | 15% |
| Bajaji | TZS 0 | **TZS 3,000** | TZS 0 | TZS 3,000 | TZS 50 | 15% |
| Magari / Cars | TZS 0 | **TZS 4,000** | TZS 0 | TZS 4,000 | TZS 50 | 15% |

The minimum equals that service's one-kilometre rate, so a very short trip
never costs less than a kilometre in that vehicle.

## Formula (`public.quote_ride`)

```text
distanceKm   = round(haversine_km(pickup, dropoff) × road_factor, 2)
distanceFare = round(distanceKm × per_km)
subtotal     = base_fare + distanceFare + timeFare
total        = ceil(max(subtotal, minimum_fare) / rounding_increment) × rounding_increment
commission   = round(total × commission_rate)
driverNet    = total − commission
```

- `road_factor` is `pricing.road_factor = 1.35` in `platform_settings`, an
  estimate of real road distance versus straight-line distance. The quoted
  `distanceKm` already includes it, so the shown km and the charged km match.
- `quote_ride` is callable before login (anonymous pricing) and writes nothing.

## Examples from the live DEV check

Same trip, billed at 4.11 km:

| Service | Distance fare | Total |
| --- | --- | --- |
| Boda Boda | 4.11 × 2,000 = 8,220 | **TZS 8,250** |
| Bajaji | 4.11 × 3,000 = 12,330 | **TZS 12,350** |
| Magari | 4.11 × 4,000 = 16,440 | **TZS 16,450** |

Short 0.40 km trip, where each minimum applies:

| Service | Distance fare | Total |
| --- | --- | --- |
| Boda Boda | 800 | **TZS 2,000** (minimum) |
| Bajaji | 1,200 | **TZS 3,000** (minimum) |
| Magari | 1,600 | **TZS 4,000** (minimum) |

## Rate catalogue

`fare_rules` is readable only by the platform owner, so the web app reads public
pricing through:

```sql
select * from public.fare_catalogue();
```

It is `stable`, `security definer` and returns only active rules in active
areas: service code, name, seats, operating area, currency, base, per km, per
minute, minimum and rounding. It is granted to `anon`, `authenticated` and
`service_role`, which lets the landing page and ride planner show
`TZS 2,000 / km`, `TZS 3,000 / km` and `TZS 4,000 / km` without exposing the
`fare_rules` table.

## Migrations

| File | Purpose |
| --- | --- |
| `20261214120000_distance_fare_2000_per_km.sql` | Seeds the first Chunya fare rules, exposes `perKm` / `minimumFare` in the quote. |
| `20261214121000_quote_ride_geography_area_fix.sql` | Replaces `ST_Contains(geography, geography)` with `ST_Covers`. |
| `20261214122000_quote_ride_numeric_distance_fix.sql` | Casts the haversine result to `numeric` before `round(..., 2)`. |
| `20261214123000_per_service_fare_tiers.sql` | Applies 2,000 / 3,000 / 4,000 per km per service and adds `fare_catalogue()`. |

The two `quote_ride` fixes were required: without them every quote raised an
exception, which is why no fare could be shown before.

## Changing a rate

Use the existing admin RPC (platform owner / super admin) rather than editing
an applied migration:

```sql
select public.set_fare_rule(
  p_service_type_id => '00000000-0000-4000-8000-000000000103', -- car
  p_operating_area_id => '00000000-0000-4000-8000-000000000201', -- Chunya mjini
  p_base_fare => 0,
  p_per_km => 4500,
  p_per_minute => 0,
  p_minimum_fare => 4500
);
```

The RPC versions the rule and closes the previous active row. Re-running
`20261214123000` only keeps an active rule that already matches the tier for
that service; it never duplicates a correct rule.

## Verifying

```bash
curl -s "$SUPABASE_URL/rest/v1/rpc/quote_ride" \
  -H "apikey: $PUBLISHABLE_KEY" -H "Content-Type: application/json" \
  -d '{"p_service_type_id":"00000000-0000-4000-8000-000000000102",
       "p_pickup_lat":-8.5333,"p_pickup_lng":33.4167,
       "p_dropoff_lat":-8.5530,"p_dropoff_lng":33.4360}'

curl -s -X POST "$SUPABASE_URL/rest/v1/rpc/fare_catalogue" \
  -H "apikey: $PUBLISHABLE_KEY" -H "Content-Type: application/json" -d '{}'
```

Expect `fareBreakdown.perKm` 2000 / 3000 / 4000 by service and
`distanceFare ≈ distanceKm × perKm`.
