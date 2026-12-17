import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(repoRoot, "supabase", "migrations");
const migrationFile = "20261217120000_cash_payment_confirmation.sql";
const migrationPath = join(migrationsDir, migrationFile);

const sql = readFileSync(migrationPath, "utf8");
const code = sql
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ");

const ridePlanner = readFileSync(
  join(repoRoot, "apps", "web", "components", "ride", "ride-planner.tsx"),
  "utf8",
);
const driverConsole = readFileSync(
  join(repoRoot, "apps", "web", "components", "driver", "driver-console.tsx"),
  "utf8",
);
const adminConsole = readFileSync(
  join(repoRoot, "apps", "web", "components", "admin", "admin-console.tsx"),
  "utf8",
);

describe("cash payment confirmation migration", () => {
  it("is ordered after the latest applied migration", () => {
    const files = readdirSync(migrationsDir)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    expect(files).toContain(migrationFile);
    expect(files.indexOf(migrationFile)).toBeGreaterThan(
      files.indexOf("20261215130000_driver_online_location_heartbeat.sql"),
    );
  });

  it("allows the passenger or assigned driver to confirm a cash ride only after completion", () => {
    expect(code).toContain("create or replace function public.confirm_cash_payment(p_ride_id uuid)");
    expect(code).toContain("v_ride.passenger_id is distinct from v_uid");
    expect(code).toContain("v_ride.driver_id is distinct from v_uid");
    expect(code).toContain("if v_ride.status <> 'completed' then");
    expect(code).toContain("raise exception 'Ride is not completed' using errcode = 'P0001';");
    expect(code).toContain("if v_ride.payment_method <> 'cash' then");
    expect(code).toContain("'Payment has already been refunded'");
    expect(code).toContain("status = 'paid'");
    expect(code).toContain("paid_at = now()");
    expect(code).toContain("'amount', v_payment.amount");
  });

  it("keeps the restricted execution grants", () => {
    expect(code).toContain(
      "revoke all on function public.confirm_cash_payment(uuid) from public, anon;",
    );
    expect(code).toContain(
      "grant execute on function public.confirm_cash_payment(uuid) to authenticated, service_role;",
    );
    expect(code).toContain(
      "revoke all on function public.get_ride_detail(uuid) from public, anon;",
    );
    expect(code).toContain(
      "grant execute on function public.get_ride_detail(uuid) to authenticated, service_role;",
    );
    expect(code).toContain(
      "revoke all on function public.admin_dashboard_metrics() from public, anon;",
    );
    expect(code).toContain(
      "grant execute on function public.admin_dashboard_metrics() to authenticated, service_role;",
    );
  });

  it("exposes payment amount and paid time on ride detail", () => {
    expect(code).toContain("create or replace function public.get_ride_detail(p_ride_id uuid)");
    expect(code).toContain("'paymentAmount'");
    expect(code).toContain("'paymentPaidAt'");
    expect(code).toContain("select pm.amount from public.payments pm");
    expect(code).toContain("select pm.paid_at from public.payments pm");
  });

  it("adds confirmed and pending payment totals to admin dashboard metrics", () => {
    expect(code).toContain("create or replace function public.admin_dashboard_metrics()");
    expect(code).toContain("private.is_platform_owner(auth.uid())");
    expect(code).toContain("'confirmedPaymentAmount'");
    expect(code).toContain("'confirmedPaymentsCount'");
    expect(code).toContain("'pendingPaymentAmount'");
    expect(code).toContain("'pendingPaymentsCount'");
    expect(code).toContain("sum(amount - refunded_amount)");
    expect(code).toContain("where status in ('paid', 'partially_refunded')");
    expect(code).toContain("where status in ('pending', 'processing')");
  });
});

describe("cash payment UI contracts", () => {
  it("lets the passenger confirm payment after completion and refresh that state", () => {
    expect(ridePlanner).toContain('supabase.rpc("confirm_cash_payment"');
    expect(ridePlanner).toContain("confirmPaidDriver");
    expect(ridePlanner).toContain("paymentAmount");
    expect(ridePlanner).toContain("refreshing");
    // The refresh button must stay visible on completed/cancelled rides.
    expect(ridePlanner).not.toMatch(/\{active && \(\s*<button[\s\S]*?onClick=\{onRefresh\}/);
    expect(ridePlanner).toContain("onClick={onRefresh}");
  });

  it("keeps driver confirmation and adds a working dashboard refresh button", () => {
    expect(driverConsole).toContain('"confirm_cash_payment"');
    expect(driverConsole).toContain("refreshDashboard");
    expect(driverConsole).toContain("onClick={() => void refreshDashboard()}");
    expect(driverConsole).toContain("paymentAmount");
  });

  it("loads payments for the admin dashboard and renders payment amounts", () => {
    expect(adminConsole).toContain('.from("payments")');
    expect(adminConsole).toContain("confirmedPaymentAmount");
    expect(adminConsole).toContain("pendingPaymentAmount");
    expect(adminConsole).toContain("paymentAmount");
    expect(adminConsole).toContain("recentPayments");
  });
});
