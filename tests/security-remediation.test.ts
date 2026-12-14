import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(repoRoot, "supabase", "migrations");
const migrationFile = "20261203233752_security_remediation.sql";
const migrationPath = join(migrationsDir, migrationFile);

const sql = readFileSync(migrationPath, "utf8");
const normalized = sql.replace(/\s+/g, " ");
// Strip line comments so explanatory text cannot satisfy or trip a code check.
const code = sql
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ");

const adminMigration = readFileSync(
  join(migrationsDir, "20261125120400_admin.sql"),
  "utf8",
);
const reconciliationMigration = readFileSync(
  join(migrationsDir, "20261203120100_platform_reconciliation.sql"),
  "utf8",
);

/**
 * These are SQL contract tests. They prove that the remediation migration
 * contains the required authorization predicates and grant matrix. They do not
 * execute PL/pgSQL; the live authorization matrix is documented in
 * docs/SECURITY_REMEDIATION_REPORT.md and must be re-run against a disposable
 * database when the migration is applied.
 */

const authenticatedRpcSignatures = [
  "accept_ride_offer(uuid)",
  "decline_ride_offer(uuid, text)",
  "get_driver_offers()",
  "get_driver_summary()",
  "get_nearby_driver_counts(double precision, double precision)",
  "get_ride_detail(uuid)",
  "rate_ride(uuid, smallint, text, text[])",
  "request_ride(uuid, double precision, double precision, text, double precision, double precision, text, public.payment_method, uuid, text)",
  "set_driver_availability(public.driver_availability)",
  "set_location_consent(boolean)",
  "submit_driver_application()",
  "update_driver_location(double precision, double precision, numeric, numeric, numeric)",
  "mark_driver_arriving(uuid)",
  "mark_driver_arrived(uuid)",
  "start_ride(uuid)",
  "complete_ride(uuid)",
  "confirm_cash_payment(uuid)",
  "cancel_ride(uuid, text)",
];

const adminRpcSignatures = [
  "admin_dashboard_metrics()",
  "admin_publish_fare_rule(uuid, uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, integer)",
  "admin_refund_payment(uuid, numeric, text)",
  "admin_revenue_series(integer)",
  "admin_review_driver(uuid, text, text)",
  "admin_review_payout(uuid, text, text, text)",
];

const lifecycleSignatures = [
  "mark_driver_arriving(uuid)",
  "mark_driver_arrived(uuid)",
  "start_ride(uuid)",
  "complete_ride(uuid)",
  "confirm_cash_payment(uuid)",
];

const quoteRideSignature =
  "quote_ride(uuid, double precision, double precision, double precision, double precision)";

function revokesAnon(signature: string): boolean {
  return normalized.includes(
    `revoke all on function public.${signature} from public, anon;`,
  );
}

function grantsAuthenticated(signature: string): boolean {
  return normalized.includes(
    `grant execute on function public.${signature} to authenticated, service_role;`,
  );
}

describe("Gate 2.6 security remediation migration", () => {
  it("is a new migration after all previously applied migrations", () => {
    const files = readdirSync(migrationsDir)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    // The nine applied migrations sort before the remediation migration.
    expect(files).toContain(migrationFile);
    expect(files.indexOf(migrationFile)).toBeGreaterThanOrEqual(9);

    // Later prepared-only migrations may exist, but must not rewrite the
    // remediation file or an applied file.
    for (const later of files.filter((file) => file > migrationFile)) {
      expect(later).not.toMatch(/^2026112512/);
      expect(later).not.toMatch(/^2026120312/);
    }
  });

  it("is additive: no destructive table, schema, data or function SQL", () => {
    const destructivePatterns = [
      /\bdrop\s+table\b/i,
      /\bdrop\s+schema\b/i,
      /\btruncate\b/i,
      /\bdelete\s+from\b/i,
      /\balter\s+table\b[^;]*\bdrop\s+column\b/i,
      /\bdrop\s+function\b/i,
    ];

    for (const pattern of destructivePatterns) {
      expect(sql).not.toMatch(pattern);
    }
  });

  it("does not rewrite a previously applied migration", () => {
    expect(migrationFile).not.toMatch(/^2026112512/);
    expect(migrationFile).not.toMatch(/^2026120312/);
  });

  describe("authorization predicates", () => {
    it("passenger A cannot cancel passenger B's searching ride: cancel_ride uses NULL-safe participant checks", () => {
      expect(code).toContain(
        "if not v_is_owner and v_uid is distinct from v_ride.passenger_id and v_uid is distinct from v_ride.driver_id then",
      );
      expect(code).not.toContain("v_uid <> v_ride.passenger_id");
      expect(code).not.toContain("v_uid <> v_ride.driver_id");
    });

    it("NULL driver_id does not bypass the passenger ownership check", () => {
      // `IS DISTINCT FROM` treats NULL as a value, so an unrelated caller
      // still fails the participant check when driver_id is NULL.
      expect(code).toContain("v_uid is distinct from v_ride.driver_id");
      expect(code).not.toMatch(/driver_id\s*<>\s*v_uid/);
    });

    it("the assigned driver can perform lifecycle transitions: every lifecycle RPC rejects NULL and compares with IS DISTINCT FROM", () => {
      for (const signature of lifecycleSignatures) {
        const functionName = signature.slice(0, signature.indexOf("("));
        expect(code).toContain(
          `create or replace function public.${functionName}(`,
        );
      }

      const nullGuards =
        code.match(
          /if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;/g,
        ) ?? [];
      // Five lifecycle RPCs plus cancel_ride.
      expect(nullGuards).toHaveLength(6);

      const driverChecks =
        code.match(/v_ride\.driver_id is distinct from v_uid/g) ?? [];
      expect(driverChecks).toHaveLength(5);
    });

    it("an unrelated driver cannot manipulate another driver's ride: no NULL-unsafe driver comparison remains", () => {
      expect(code).not.toMatch(/v_ride\.driver_id\s*<>\s*v_uid/);
      expect(code).not.toMatch(/v_ride\.driver_id\s*=\s*v_uid/);
    });
  });

  describe("execution grants", () => {
    it("anonymous users cannot execute restricted RPCs: anon EXECUTE is revoked from all 25 non-public RPCs", () => {
      for (const signature of [
        ...authenticatedRpcSignatures,
        ...adminRpcSignatures,
      ]) {
        expect(revokesAnon(signature), signature).toBe(true);
        expect(grantsAuthenticated(signature), signature).toBe(true);
      }
    });

    it("authenticated users cannot execute service-role-only maintenance: expire_stale_offers is service_role only", () => {
      expect(normalized).toContain(
        "revoke all on function public.expire_stale_offers() from public, anon, authenticated;",
      );
      expect(normalized).toContain(
        "grant execute on function public.expire_stale_offers() to service_role;",
      );
      expect(normalized).not.toContain(
        "grant execute on function public.expire_stale_offers() to authenticated",
      );
      expect(normalized).not.toContain(
        "grant execute on function public.expire_stale_offers() to anon",
      );
    });

    it("platform owners retain legitimate admin RPC access: admin RPCs keep authenticated and service_role EXECUTE", () => {
      for (const signature of adminRpcSignatures) {
        expect(revokesAnon(signature), signature).toBe(true);
        expect(grantsAuthenticated(signature), signature).toBe(true);
      }

      // The migration does not recreate admin bodies, so the existing
      // private.is_platform_owner() guards remain in force.
      expect(code).not.toContain("create or replace function public.admin_");
      expect(
        (adminMigration.match(/private\.is_platform_owner\(/g) ?? []).length,
      ).toBeGreaterThanOrEqual(6);
    });

    it("quote_ride remains available to anonymous users", () => {
      expect(normalized).toContain(
        `grant execute on function public.${quoteRideSignature} to anon, authenticated, service_role;`,
      );
      expect(normalized).not.toContain(
        `revoke all on function public.${quoteRideSignature} from public, anon;`,
      );
    });

    it("explicitly revokes the owner-bootstrap helper from API roles", () => {
      // Defense in depth for M3: the reconciliation migration redefined the
      // function with CREATE OR REPLACE and relied on preserved ACLs. The
      // remediation restates the revoke so it is explicit and testable.
      expect(normalized).toContain(
        "revoke all on function private.bootstrap_platform_owner(uuid) from public, anon, authenticated;",
      );
      expect(normalized).toContain(
        "grant execute on function private.bootstrap_platform_owner(uuid) to service_role;",
      );
      expect(normalized).not.toContain(
        "grant execute on function private.bootstrap_platform_owner(uuid) to anon",
      );
      expect(normalized).not.toContain(
        "grant execute on function private.bootstrap_platform_owner(uuid) to authenticated",
      );
    });

    it("valid authenticated and backend workflows remain functional: no client RPC loses authenticated EXECUTE", () => {
      for (const signature of authenticatedRpcSignatures) {
        expect(grantsAuthenticated(signature), signature).toBe(true);
      }
      // Every restricted function keeps service_role EXECUTE.
      const serviceRoleGrants =
        normalized.match(/to (?:anon, )?authenticated, service_role;/g) ?? [];
      expect(serviceRoleGrants.length).toBeGreaterThanOrEqual(25);
    });
  });

  describe("business-logic review", () => {
    it("request_ride payment methods are already enforced by the rides trigger; no new rule is invented", () => {
      const reconciliation = reconciliationMigration.replace(/\s+/g, " ");
      expect(reconciliation).toContain(
        "create trigger validate_ride_payment_method before insert on public.rides",
      );
      expect(reconciliation).toContain(
        "if not jsonb_exists(v_enabled, new.payment_method::text) then",
      );
      // request_ride relies on the trigger; the remediation migration must not
      // replace it and accidentally bypass the check.
      expect(code).not.toContain(
        "create or replace function public.request_ride(",
      );
    });

    it("admin refund and payout rules remain unchanged pending an explicit product decision", () => {
      // Reversing driver_earnings/payouts and enforcing payout state
      // transitions are product decisions, not safe to infer from code.
      expect(code).not.toContain(
        "create or replace function public.admin_refund_payment(",
      );
      expect(code).not.toContain(
        "create or replace function public.admin_review_payout(",
      );
    });
  });
});
