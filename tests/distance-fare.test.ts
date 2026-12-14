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
