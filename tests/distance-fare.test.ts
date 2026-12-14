import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(repoRoot, "supabase", "migrations");

const read = (name: string) =>
  readFileSync(join(migrationsDir, name), "utf8");

const normalize = (sql: string) =>
  sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ");

const seed = normalize(read("20261214120000_distance_fare_2000_per_km.sql"));
const areaFix = normalize(
  read("20261214121000_quote_ride_geography_area_fix.sql"),
);
const distanceFix = normalize(
  read("20261214122000_quote_ride_numeric_distance_fix.sql"),
);
const tiers = normalize(read("20261214123000_per_service_fare_tiers.sql"));

/**
 * Contract tests for the distance-based Chunya fare. They prove the SQL text,
 * not runtime PL/pgSQL; the live DEV checks covered:
 *   0.40 km -> TZS 2,000 (minimum)
 *   4.11 km -> TZS 8,250
 *   7.61 km -> TZS 15,250
 */
describe("distance fare seed", () => {
  it("prices boda, bajaji and car at 2000 per km with no base or time charge", () => {
    expect(seed).toMatch(/where code in \('boda_boda', 'bajaji', 'car'\)/i);
    expect(seed).toMatch(/per_km <> 2000/i);
    expect(seed).toMatch(/or base_fare <> 0/i);
    expect(seed).toMatch(/minimum_fare <> 2000/i);
    expect(seed).toMatch(/insert into public\.fare_rules/i);
    expect(seed).toMatch(/2000, 0, 2000/i);
    expect(seed).toMatch(/0\.15,\s*50,/i);
  });

  it("is idempotent and never duplicates an active rule", () => {
    expect(seed).toMatch(/if not exists \(\s*select 1\s*from public\.fare_rules/i);
    expect(seed).toMatch(/set active = false,\s*effective_to = now\(\)/i);
  });

  it("exposes the per-km rate and minimum in the quote payload", () => {
    expect(seed).toMatch(/'perKm', v_rule\.per_km/i);
    expect(seed).toMatch(/'minimumFare', v_rule\.minimum_fare/i);
  });
});

describe("per-service fare tiers", () => {
  it("prices boda at 2000, bajaji at 3000 and car at 4000 per km", () => {
    expect(tiers).toMatch(/when 'boda_boda' then 2000/i);
    expect(tiers).toMatch(/when 'bajaji' then 3000/i);
    expect(tiers).toMatch(/when 'car' then 4000/i);
    expect(tiers).toMatch(/where code in \('boda_boda', 'bajaji', 'car'\)/i);
  });

  it("sets each minimum to its own one-kilometre rate", () => {
    expect(tiers).toMatch(/minimum_fare <> v_per_km/i);
    expect(tiers).toMatch(/per_km,\s*per_minute,\s*minimum_fare/i);
    expect(tiers).toMatch(/v_per_km,\s*0,\s*v_per_km/i);
  });

  it("keeps commission at 15% and rounding at 50", () => {
    expect(tiers).toMatch(/commission_rate <> 0\.15/i);
    expect(tiers).toMatch(/0\.15,\s*50,/i);
  });

  it("is versioned and idempotent", () => {
    expect(tiers).toMatch(/select coalesce\(max\(version\), 0\) \+ 1 into v_version/i);
    expect(tiers).toMatch(/set active = false,\s*effective_to = now\(\)/i);
    expect(tiers).toMatch(/if not exists \(\s*select 1\s*from public\.fare_rules/i);
  });

  it("exposes a public, read-only fare catalogue for anonymous pricing", () => {
    expect(tiers).toMatch(/create or replace function public\.fare_catalogue\(\)/i);
    expect(tiers).toMatch(/security definer/i);
    expect(tiers).toMatch(/where fr\.active/i);
    expect(tiers).toMatch(/and st\.active/i);
    expect(tiers).toMatch(/and oa\.active/i);
    expect(tiers).toMatch(
      /grant execute on function public\.fare_catalogue\(\) to anon, authenticated, service_role/i,
    );
  });
});

describe("quote_ride runtime fixes", () => {
  it("uses ST_Covers for geography operating-area boundaries", () => {
    expect(areaFix).toMatch(/ST_Covers\(oa\.boundary, v_pickup\)/i);
    expect(areaFix).not.toMatch(/ST_Contains\(oa\.boundary/i);
  });

  it("casts the haversine distance to numeric before round(..., 2)", () => {
    expect(distanceFix).toMatch(/round\( \(\s*\(extensions\.ST_Distance/i);
    expect(distanceFix).toMatch(/\)::numeric, 2\s*\)/i);
    expect(distanceFix).not.toMatch(/round\(\(extensions\.ST_Distance[^)]*\) \* v_road_factor, 2\)/i);
  });

  it("keeps anonymous pricing available", () => {
    expect(distanceFix).toMatch(
      /grant execute on function public\.quote_ride\([^)]*\) to anon, authenticated, service_role/i,
    );
  });
});
