import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(repoRoot, "supabase", "migrations");

const normalize = (sql: string) =>
  sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ");

const sql = normalize(
  readFileSync(join(migrationsDir, "20261215120000_road_distance_fares.sql"), "utf8"),
);

const routeHandler = readFileSync(
  join(repoRoot, "apps", "web", "app", "api", "route-distance", "route.ts"),
  "utf8",
);

const plannerSource = readFileSync(
  join(repoRoot, "apps", "web", "components", "ride", "ride-planner.tsx"),
  "utf8",
);

describe("road-distance fares", () => {
  it("replaces the displacement-only quote_ride overload", () => {
    expect(sql).toMatch(
      /drop function if exists public\.quote_ride\( uuid, double precision, double precision, double precision, double precision \)/i,
    );
    expect(sql).toMatch(
      /create or replace function public\.quote_ride\( p_service_type_id uuid, p_pickup_lat double precision, p_pickup_lng double precision, p_dropoff_lat double precision, p_dropoff_lng double precision, p_route_distance_km numeric, p_route_duration_min numeric \)/i,
    );
    expect(sql).toMatch(/raise exception 'Routed road distance is required'/i);
  });

  it("prices the routed distance and keeps displacement only as a bound", () => {
    expect(sql).toMatch(/v_distance := round\(p_route_distance_km, 2\)/i);
    expect(sql).toMatch(/p_route_distance_km < v_straight \* 0\.98/i);
    expect(sql).toMatch(
      /p_route_distance_km > v_straight \* greatest\(v_max_road_factor, 1\.0\)/i,
    );
    expect(sql).toMatch(/private\.setting_numeric\('pricing\.max_road_factor', 4\.0\)/i);
    expect(sql).toMatch(/'estimateSource', 'routed_road_distance'/i);
    expect(sql).not.toMatch(/ST_Distance\(v_pickup, v_dropoff\) \/ 1000\.0\) \* v_road_factor/i);
  });

  it("uses the routed duration when provided", () => {
    expect(sql).toMatch(
      /when p_route_duration_min is not null and p_route_duration_min > 0 then greatest\(1, least\(1440, round\(p_route_duration_min\)::integer\)\)/i,
    );
  });

  it("forwards routed distance and duration from request_ride", () => {
    expect(sql).toMatch(
      /create or replace function public\.request_ride\( p_service_type_id uuid,[\s\S]*?p_dropoff_address text, p_route_distance_km numeric, p_route_duration_min numeric, p_payment_method public\.payment_method default 'cash'/i,
    );
    expect(sql).toMatch(
      /v_quote := public\.quote_ride\( p_service_type_id, p_pickup_lat, p_pickup_lng, p_dropoff_lat, p_dropoff_lng, p_route_distance_km, p_route_duration_min \)/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.request_ride\( uuid, double precision, double precision, text, double precision, double precision, text, numeric, numeric, public\.payment_method, uuid, text, uuid \)/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.quote_ride\( uuid, double precision, double precision, double precision, double precision, numeric, numeric \) to anon, authenticated, service_role/i,
    );
  });

  it("serves the distance from a server route, not the browser", () => {
    expect(routeHandler).toMatch(/process\.env\.ROUTING_BASE_URL/);
    expect(routeHandler).not.toMatch(/NEXT_PUBLIC_ROUTING/);
    expect(routeHandler).toMatch(/\/route\/v1\/driving\//);
    expect(routeHandler).toMatch(/AbortSignal\.timeout/);
    expect(routeHandler).toMatch(/source: "osrm"/);
  });

  it("races routing providers and keeps a stale route when all are down", () => {
    expect(routeHandler).toMatch(/process\.env\.ROUTING_FALLBACK_URLS/);
    expect(routeHandler).toMatch(/https:\/\/routing\.openstreetmap\.de\/routed-car/);
    expect(routeHandler).toMatch(/Promise\.any/);
    expect(routeHandler).toMatch(/setDefaultResultOrder\("ipv4first"\)/);
    expect(routeHandler).toMatch(/"X-Route-Cache": "stale"/);
  });

  it("retries the route once and offers a manual retry in the planner", () => {
    expect(plannerSource).toMatch(/setQuoteAttempt\(\(attempt\) => attempt \+ 1\)/);
    expect(plannerSource).toMatch(/language, quoteAttempt\]\)/);
    expect(plannerSource).toMatch(/let route = await loadRoute\(\);/);
    expect(plannerSource).toMatch(/\{t\.retryQuote\}/);
  });
});
