import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  isPlatformAdminRole,
  resolvePlatformAdmin,
  type AdminAuthClient,
  type AdminProfileRow,
} from "../apps/web/lib/auth/platform-admin";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function mockClient(
  userId: string | null,
  profile: AdminProfileRow | null,
  options: { profileError?: boolean; authError?: boolean } = {},
): AdminAuthClient {
  return {
    auth: {
      getUser: async () => ({
        data: { user: userId ? { id: userId } : null },
        error: options.authError ? new Error("auth unavailable") : null,
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: options.profileError ? null : profile,
            error: options.profileError ? new Error("profile unavailable") : null,
          }),
        }),
      }),
    }),
  };
}

describe("platform admin authorization", () => {
  it("recognises both platform-wide roles", () => {
    expect(isPlatformAdminRole("platform_owner")).toBe(true);
    expect(isPlatformAdminRole("super_admin")).toBe(true);
    expect(isPlatformAdminRole("passenger")).toBe(false);
    expect(isPlatformAdminRole("driver")).toBe(false);
    expect(isPlatformAdminRole(null)).toBe(false);
    expect(isPlatformAdminRole(undefined)).toBe(false);
  });

  it("rejects unauthenticated visitors", async () => {
    const result = await resolvePlatformAdmin(mockClient(null, null));
    expect(result).toEqual({ kind: "unauthenticated" });
  });

  it("rejects a failed session lookup", async () => {
    const result = await resolvePlatformAdmin(
      mockClient("user-1", { role: "platform_owner", status: "active" }, {
        authError: true,
      }),
    );
    expect(result).toEqual({ kind: "unauthenticated" });
  });

  it("rejects a passenger", async () => {
    const result = await resolvePlatformAdmin(
      mockClient("user-passenger", { role: "passenger", status: "active" }),
    );
    expect(result.kind).toBe("forbidden");
  });

  it("rejects a driver", async () => {
    const result = await resolvePlatformAdmin(
      mockClient("user-driver", { role: "driver", status: "active" }),
    );
    expect(result.kind).toBe("forbidden");
  });

  it("rejects an inactive owner", async () => {
    const result = await resolvePlatformAdmin(
      mockClient("user-owner", { role: "platform_owner", status: "suspended" }),
    );
    expect(result.kind).toBe("forbidden");
  });

  it("rejects a missing profile", async () => {
    const result = await resolvePlatformAdmin(mockClient("user-1", null));
    expect(result.kind).toBe("forbidden");
  });

  it("rejects a profile lookup error", async () => {
    const result = await resolvePlatformAdmin(
      mockClient("user-1", null, { profileError: true }),
    );
    expect(result.kind).toBe("forbidden");
  });

  it("authorizes an active platform_owner", async () => {
    const result = await resolvePlatformAdmin(
      mockClient("user-owner", { role: "platform_owner", status: "active" }),
    );
    expect(result).toEqual({
      kind: "authorized",
      userId: "user-owner",
      role: "platform_owner",
    });
  });

  it("authorizes an active super_admin", async () => {
    const result = await resolvePlatformAdmin(
      mockClient("user-super", { role: "super_admin", status: "active" }),
    );
    expect(result).toEqual({
      kind: "authorized",
      userId: "user-super",
      role: "super_admin",
    });
  });

  it("does not trust client-side role values: only the server profile row is consulted", async () => {
    // A caller cannot influence the result by supplying a role; the resolver
    // only reads auth.getUser() and profiles.role/status.
    const result = await resolvePlatformAdmin(
      mockClient("user-passenger", { role: "passenger", status: "active" }),
    );
    expect(result.kind).toBe("forbidden");
  });
});

describe("admin route and API protection", () => {
  it("the /admin server page calls the server-side guard before rendering", () => {
    const page = readFileSync(
      join(repoRoot, "apps/web/app/admin/page.tsx"),
      "utf8",
    );
    expect(page).toContain("requirePlatformAdmin");
    expect(page).toContain("await requirePlatformAdmin()");
    expect(page).toContain("<AdminConsole />");
  });

  it("the admin console uses the shared role helper and accepts super_admin", () => {
    const consoleSource = readFileSync(
      join(repoRoot, "apps/web/components/admin/admin-console.tsx"),
      "utf8",
    );
    expect(consoleSource).toContain("isPlatformAdminRole");
    expect(consoleSource).not.toContain('profile.role !== "platform_owner"');
  });

  it("every admin RPC keeps its internal platform-owner guard", () => {
    const adminMigration = readFileSync(
      join(repoRoot, "supabase/migrations/20261125120400_admin.sql"),
      "utf8",
    );

    const adminFunctions = [
      "admin_dashboard_metrics",
      "admin_publish_fare_rule",
      "admin_refund_payment",
      "admin_revenue_series",
      "admin_review_driver",
      "admin_review_payout",
    ];

    for (const functionName of adminFunctions) {
      const start = adminMigration.indexOf(
        `create or replace function public.${functionName}(`,
      );
      expect(start, functionName).toBeGreaterThanOrEqual(0);
      const next = adminMigration.indexOf(
        "create or replace function public.",
        start + 1,
      );
      const body = adminMigration.slice(
        start,
        next === -1 ? undefined : next,
      );
      expect(body, functionName).toContain("private.is_platform_owner(");
      expect(body, functionName).toContain("Owner access required");
    }
  });

  it("the remediation migration removes anon EXECUTE from admin RPCs", () => {
    const remediation = readFileSync(
      join(
        repoRoot,
        "supabase/migrations/20261203233752_security_remediation.sql",
      ),
      "utf8",
    );

    const adminSignatures = [
      "admin_dashboard_metrics()",
      "admin_publish_fare_rule(uuid, uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, integer)",
      "admin_refund_payment(uuid, numeric, text)",
      "admin_revenue_series(integer)",
      "admin_review_driver(uuid, text, text)",
      "admin_review_payout(uuid, text, text, text)",
    ];

    for (const signature of adminSignatures) {
      expect(remediation, signature).toContain(
        `revoke all on function public.${signature} from public, anon;`,
      );
      expect(remediation, signature).not.toContain(
        `grant execute on function public.${signature} to anon`,
      );
    }
  });
});
