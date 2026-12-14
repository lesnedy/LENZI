import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { canTransition } from "../packages/shared/src/ride-state";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(repoRoot, "supabase", "migrations");
const migrationFile = "20261204091000_ride_transition_and_driver_counters.sql";
const migrationPath = join(migrationsDir, migrationFile);

const sql = readFileSync(migrationPath, "utf8");
const normalized = sql.replace(/\s+/g, " ");
const code = sql
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ");

/**
 * Contract tests for the H1/M1 integrity migration. They prove the SQL text,
 * not runtime PL/pgSQL. The behavioral matrix is documented in
 * docs/PRODUCTION_READINESS.md.
 */
describe("ride transition and driver counter migration", () => {
  it("is ordered after every previously applied or prepared migration", () => {
    const files = readdirSync(migrationsDir)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    expect(files).toContain(migrationFile);

    // Files that existed when this migration was authored. Later migrations
    // (scheduler, refund reversal) may sort after it.
    const predecessors = [
      "20261203120100_platform_reconciliation.sql",
      "20261203233752_security_remediation.sql",
      "20261204090000_driver_document_vehicle_required.sql",
    ];
    for (const predecessor of predecessors) {
      expect(files).toContain(predecessor);
      expect(files.indexOf(migrationFile)).toBeGreaterThan(
        files.indexOf(predecessor),
      );
    }
  });

  it("is additive: no destructive table, schema, function or data SQL", () => {
    for (const pattern of [
      /\bdrop\s+table\b/i,
      /\bdrop\s+schema\b/i,
      /\btruncate\b/i,
      /\bdelete\s+from\b/i,
      /\balter\s+table\b[^;]*\bdrop\s+column\b/i,
      /\bdrop\s+function\b/i,
    ]) {
      expect(sql).not.toMatch(pattern);
    }
  });

  it("allows a driver to accept an offer (searching -> accepted)", () => {
    expect(code).toContain(
      "new.status = 'accepted' and old.status = 'searching'",
    );
    expect(canTransition("searching", "accepted", "driver").allowed).toBe(true);
  });

  it("allows a driver to decline the last offer (searching -> no_driver_found)", () => {
    expect(code).toContain(
      "new.status = 'no_driver_found' and old.status = 'searching'",
    );
    expect(code).toContain(
      "current_setting('lenzi.allow_no_driver_found', true)",
    );
    expect(code).toContain(
      "perform set_config('lenzi.allow_no_driver_found', 'on', true);",
    );
    expect(code).toContain(
      "create or replace function public.decline_ride_offer(",
    );
    expect(canTransition("searching", "no_driver_found", "driver").allowed).toBe(
      true,
    );
  });

  it("still rejects illegal and unauthorized transitions", () => {
    // The transition table still forbids resurrection and the trigger keeps
    // the actor check for unrelated users.
    expect(code).toContain("when 'no_driver_found' then false");
    expect(code).toContain(
      "You are not allowed to perform this ride transition",
    );
    expect(canTransition("completed", "in_progress", "driver").allowed).toBe(
      false,
    );
    expect(canTransition("searching", "accepted", "passenger").allowed).toBe(
      false,
    );
  });

  it("keeps driver counters protected from direct client writes", () => {
    expect(code).toContain(
      "current_setting('lenzi.driver_counters', true)",
    );
    expect(code).toContain("new.total_trips := old.total_trips");
    expect(code).toContain("new.total_offers := old.total_offers");
    expect(code).toContain("new.accepted_offers := old.accepted_offers");
    // Counters are only skipped when the transaction-local flag is on.
    expect(code).toContain("if not v_allow_counters then");
  });

  it("lets accept_ride_offer and complete_ride maintain their counters", () => {
    const acceptStart = code.indexOf(
      "create or replace function public.accept_ride_offer(",
    );
    const completeStart = code.indexOf(
      "create or replace function public.complete_ride(",
    );
    expect(acceptStart).toBeGreaterThanOrEqual(0);
    expect(completeStart).toBeGreaterThan(acceptStart);

    const acceptBody = code.slice(acceptStart, completeStart);
    const completeBody = code.slice(completeStart);

    expect(acceptBody).toContain(
      "perform set_config('lenzi.driver_counters', 'on', true);",
    );
    expect(acceptBody).toContain("accepted_offers = accepted_offers + 1");

    expect(completeBody).toContain(
      "perform set_config('lenzi.driver_counters', 'on', true);",
    );
    expect(completeBody).toContain("total_trips = total_trips + 1");
  });

  it("keeps the NULL-safe complete_ride ownership check", () => {
    expect(code).toContain("v_ride.driver_id is distinct from v_uid");
    expect(code).not.toMatch(/v_ride\.driver_id\s*<>\s*v_uid/);
  });

  it("keeps client grants restricted", () => {
    for (const signature of [
      "accept_ride_offer(uuid)",
      "decline_ride_offer(uuid, text)",
      "complete_ride(uuid)",
    ]) {
      expect(normalized).toContain(
        `revoke all on function public.${signature} from public, anon;`,
      );
      expect(normalized).toContain(
        `grant execute on function public.${signature} to authenticated, service_role;`,
      );
    }
  });
});
