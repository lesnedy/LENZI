# Fares — distance-based pricing

Applied to **LENZI-DEV** (`ediknwhkkiupzjjdeoof`) on 2026-12-14. Production is
unchanged; these migrations travel with the normal release.

## Active rate

One rule per service type in operating area **Chunya mjini**:

| Service | Base | Per km | Per minute | Minimum | Rounding | Commission |
| --- | --- | --- | --- | --- | --- | --- |
| Boda Boda | TZS 0 | **TZS 2,000** | TZS 0 | TZS 2,000 | TZS 50 | 15% |
| Bajaji | TZS 0 | **TZS 2,000** | TZS 0 | TZS 2,000 | TZS 50 | 15% |
| Magari / Cars | TZS 0 | **TZS 2,000** | TZS 0 | TZS 2,000 | TZS 50 | 15% |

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
- `minimum_fare = 2000` means every trip is at least the 1 km rate.
- A 4.11 km trip costs `4.11 × 2000 = 8220`, rounded to **TZS 8,250**.
- `quote_ride` is callable before login (anonymous pricing) and writes nothing.

Examples from the live DEV check:

| Straight-line trip | Quoted km | Distance fare | Total |
| --- | --- | --- | --- |
| 0.40 km | 0.40 km | 800 | 2,000 (minimum) |
| 3.04 km | 4.11 km | 8,220 | 8,250 |
| 5.63 km | 7.61 km | 15,220 | 15,250 |

## Migrations

| File | Purpose |
| --- | --- |
| `20261214120000_distance_fare_2000_per_km.sql` | Seeds the three fare rules, exposes `perKm` / `minimumFare` in the quote. |
| `20261214121000_quote_ride_geography_area_fix.sql` | Replaces `ST_Contains(geography, geography)` with `ST_Covers`. |
| `20261214122000_quote_ride_numeric_distance_fix.sql` | Casts the haversine result to `numeric` before `round(..., 2)`. |

The two `quote_ride` fixes were required: without them every quote raised an
exception, which is why no fare could be shown before.

## Changing the rate

Use the existing admin RPC (platform owner / super admin) rather than editing
an applied migration:

```sql
select public.set_fare_rule(
  p_service_type_id => '00000000-0000-4000-8000-000000000101', -- boda
  p_operating_area_id => '00000000-0000-4000-8000-000000000201', -- Chunya mjini
  p_base_fare => 0,
  p_per_km => 2500,
  p_per_minute => 0,
  p_minimum_fare => 2500
);
```

The RPC versions the rule and closes the previous active row. Re-running
`20261214120000` only keeps an active rule that already matches 2,000/km,
0 base, 0/minute and a 2,000 minimum; it never duplicates a correct rule.

## Verifying

```bash
curl -s "$SUPABASE_URL/rest/v1/rpc/quote_ride" \
  -H "apikey: $PUBLISHABLE_KEY" -H "Content-Type: application/json" \
  -d '{"p_service_type_id":"00000000-0000-4000-8000-000000000101",
       "p_pickup_lat":-8.5333,"p_pickup_lng":33.4167,
       "p_dropoff_lat":-8.5530,"p_dropoff_lng":33.4360}'
```

Expect `fareBreakdown.perKm = 2000` and `distanceFare ≈ distanceKm × 2000`.
