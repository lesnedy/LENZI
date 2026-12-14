import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(repoRoot, "supabase", "migrations");

const schedulerSql = readFileSync(
  join(migrationsDir, "20261204092000_expire_stale_offers_scheduler.sql"),
  "utf8",
);
const refundSql = readFileSync(
  join(migrationsDir, "20261204093000_refund_earning_reversal.sql"),
  "utf8",
);

const normalize = (sql: string) =>
  sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ");

const scheduler = normalize(schedulerSql);
const refund = normalize(refundSql);

/**
 * Contract tests for the offer-expiry scheduler and the refund/earning
 * reversal migration. They prove SQL text, not runtime PL/pgSQL; the
 * rolled-back DEV test covered the runtime behavior.
 */
describe("offer expiry scheduler migration", () => {
  it("enables pg_cron and schedules expire_stale_offers every minute", () => {
    expect(scheduler).toMatch(/create extension if not exists pg_cron/i);
    expect(scheduler).toContain("'lenzi-expire-stale-offers'");
    expect(scheduler).toContain("'* * * * *'");
    expect(scheduler).toMatch(/select public\.expire_stale_offers\(\)/i);
  });

  it("is idempotent by unscheduling an existing job first", () => {
    expect(scheduler).toMatch(/cron\.unschedule\('lenzi-expire-stale-offers'\)/i);
  });
});

describe("refund earning reversal migration", () => {
  it("adds reversal tracking without rewriting the original amounts", () => {
    expect(refund).toMatch(/add column if not exists reversed_amount/i);
    expect(refund).toMatch(/add column if not exists reversal_reason/i);
    expect(refund).toMatch(/add column if not exists reversed_at/i);
    expect(refund).not.toMatch(/set\s+net_amount\s*=/i);
    expect(refund).not.toMatch(/delete from public\.driver_earnings/i);
  });

  it("creates the recovery ledger with RLS", () => {
    expect(refund).toMatch(/create table if not exists public\.driver_balance_adjustments/i);
    expect(refund).toMatch(
      /alter table public\.driver_balance_adjustments enable row level security/i,
    );
    expect(refund).toMatch(/amount numeric\(12,2\) not null check \(amount <> 0\)/i);
  });

  it("reverses earnings proportionally and terminalises a full unpaid reversal", () => {
    expect(refund).toMatch(
      /v_earning\.net_amount \* \(v_total_refund \/ v_payment\.amount\)/i,
    );
    expect(refund).toMatch(/then 'reversed'::public\.earning_status/i);
  });

  it("records a negative recovery only when the earning was already paid", () => {
    expect(refund).toMatch(/if v_earning_status = 'paid' then/i);
    expect(refund).toMatch(/values \(\s*v_earning\.driver_id/i);
    expect(refund).toMatch(/-v_recovery/i);
  });

  it("does not resurrect a reversed earning when cash is confirmed", () => {
    expect(refund).toMatch(
      /if v_payment\.status in \('refunded', 'partially_refunded'\) then/i,
    );
    expect(refund).toMatch(/and status <> 'reversed'/i);
  });

  it("nets reversals and recoveries into the driver balance", () => {
    expect(refund).toMatch(/sum\(net_amount - reversed_amount\)/i);
    expect(refund).toMatch(
      /select sum\(amount\) from public\.driver_balance_adjustments/i,
    );
  });
});
