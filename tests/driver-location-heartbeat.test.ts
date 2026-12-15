import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const normalize = (sql: string) =>
  sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ");

const sql = normalize(
  readFileSync(
    join(
      repoRoot,
      "supabase",
      "migrations",
      "20261215130000_driver_online_location_heartbeat.sql",
    ),
    "utf8",
  ),
);

const consoleSource = readFileSync(
  join(repoRoot, "apps", "web", "components", "driver", "driver-console.tsx"),
  "utf8",
);

describe("driver online location and heartbeat", () => {
  it("turns online and stores the device position in one call", () => {
    expect(sql).toMatch(
      /create or replace function public\.go_online\( p_lat double precision default null, p_lng double precision default null, p_heading numeric default null, p_speed_mps numeric default null, p_accuracy_m numeric default null \)/i,
    );
    expect(sql).toMatch(/v_source := 'device'/i);
    expect(sql).toMatch(/insert into public\.driver_locations/i);
    expect(sql).toMatch(/set availability = 'online'/i);
    expect(sql).toMatch(
      /grant execute on function public\.go_online\( double precision, double precision, numeric, numeric, numeric \)/i,
    );
  });

  it("falls back to a recent last-known point, never an invented one", () => {
    expect(sql).toMatch(/v_source := 'last_known'/i);
    expect(sql).toMatch(/raise exception 'Location is required to go online'/i);
    expect(sql).toMatch(
      /private\.setting_numeric\('matching\.location_heartbeat_max_minutes', 60\)/i,
    );
  });

  it("keeps the stored location fresh while online", () => {
    expect(sql).toMatch(
      /create or replace function public\.refresh_driver_location\(\)/i,
    );
    expect(sql).toMatch(
      /if v_driver\.availability not in \('online', 'busy'\) then raise exception 'Location heartbeat requires online availability'/i,
    );
    expect(sql).toMatch(/return jsonb_build_object\('refreshed', false\)/i);
    expect(sql).toMatch(/set location_updated_at = now\(\)/i);
    expect(sql).toMatch(
      /grant execute on function public\.refresh_driver_location\(\)/i,
    );
  });

  it("makes the console go online atomically and heartbeat afterwards", () => {
    expect(consoleSource).toMatch(/\.rpc\("go_online", \{/);
    expect(consoleSource).toMatch(/\.rpc\("refresh_driver_location"\)/);
    expect(consoleSource).toMatch(/setInterval\(\(\) => void refreshLocation\(\), 120_000\)/);
    expect(consoleSource).toMatch(/return "unavailable"/);
    // The old order used update_driver_location before availability changed,
    // which the RPC rejects while the driver is offline.
    expect(consoleSource).not.toMatch(
      /\.rpc\("update_driver_location"[\s\S]{0,600}?\.rpc\("set_driver_availability"/,
    );
  });
});
