import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(repoRoot, "supabase", "migrations");

const normalize = (sql: string) =>
  sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ");

const sql = normalize(
  readFileSync(
    join(migrationsDir, "20261214125000_driver_self_service_profile.sql"),
    "utf8",
  ),
);

/**
 * Contract tests for the driver self-service provisioning migration. They prove
 * SQL text, not runtime PL/pgSQL; the DEV check covered the real flow:
 *   passenger -> ensure_driver_profile() -> vehicle insert succeeds.
 */
describe("driver self-service profile", () => {
  it("provisions the missing profile and driver profile for the caller", () => {
    expect(sql).toMatch(
      /create or replace function public\.ensure_driver_profile\(\)/i,
    );
    expect(sql).toMatch(/v_uid uuid := auth\.uid\(\)/i);
    expect(sql).toMatch(/if v_uid is null then\s*raise exception 'Authentication required'/i);
    expect(sql).toMatch(
      /insert into public\.profiles \(id\)\s*values \(v_uid\)\s*on conflict \(id\) do nothing/i,
    );
    expect(sql).toMatch(
      /insert into public\.driver_profiles \(user_id\)\s*values \(v_uid\)\s*on conflict \(user_id\) do nothing/i,
    );
  });

  it("is authenticated-only and never exposed to anon", () => {
    expect(sql).toMatch(
      /grant execute on function public\.ensure_driver_profile\(\) to authenticated/i,
    );
    expect(sql).not.toMatch(
      /grant execute on function public\.ensure_driver_profile\(\) to[^;]*anon/i,
    );
  });

  it("only allows a passenger -> driver self-upgrade in the profile guard", () => {
    expect(sql).toMatch(
      /if not \(old\.role = 'passenger' and new\.role = 'driver'\) then\s*new\.role := old\.role/i,
    );
    expect(sql).not.toMatch(/new\.role := 'platform_owner'/i);
    expect(sql).toMatch(/new\.status := old\.status/i);
    expect(sql).toMatch(/new\.email := old\.email/i);
  });

  it("promotes the role only after the application requirements pass", () => {
    const vehicleCheck = sql.indexOf("if v_vehicle_count = 0 then");
    const docCheck = sql.indexOf("if v_doc_count < 3 then");
    const promotion = sql.indexOf("set role = 'driver'");
    expect(vehicleCheck).toBeGreaterThan(-1);
    expect(docCheck).toBeGreaterThan(vehicleCheck);
    expect(promotion).toBeGreaterThan(docCheck);
    expect(sql).toMatch(/where id = v_uid\s*and role = 'passenger'/i);
  });
});
