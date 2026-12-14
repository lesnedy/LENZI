/**
 * Pure, testable platform-administrator authorization logic.
 *
 * This module deliberately has no Next.js or Supabase runtime imports so it can
 * be exercised by unit tests. The server-only wrapper lives in
 * `require-platform-admin.ts`.
 */

export const PLATFORM_ADMIN_ROLES = ["platform_owner", "super_admin"] as const;

export type PlatformAdminRole = (typeof PLATFORM_ADMIN_ROLES)[number];

export function isPlatformAdminRole(
  role: string | null | undefined,
): role is PlatformAdminRole {
  return role === "platform_owner" || role === "super_admin";
}

export interface AdminAuthUser {
  id: string;
}

export interface AdminProfileRow {
  role: string | null;
  status: string | null;
}

/**
 * The minimal Supabase client surface used by the resolver. Keeping it narrow
 * makes the authorization decision straightforward to test without a live
 * database or a Next.js request context.
 */
export interface AdminAuthClient {
  auth: {
    getUser(): Promise<{
      data: { user: AdminAuthUser | null };
      error?: unknown;
    }>;
  };
  from(table: "profiles"): {
    select(columns: string): {
      eq(
        column: string,
        value: string,
      ): {
        maybeSingle(): Promise<{
          data: AdminProfileRow | null;
          error?: unknown;
        }>;
      };
    };
  };
}

export type PlatformAdminResolution =
  | { kind: "unauthenticated" }
  | {
      kind: "forbidden";
      userId: string;
      role: string | null;
      status: string | null;
    }
  | { kind: "authorized"; userId: string; role: PlatformAdminRole };

/**
 * Resolve the caller's platform role from trusted server-side data.
 *
 * A caller is authorized only when:
 *  - a Supabase session user exists;
 *  - their `profiles` row is readable;
 *  - `profiles.status` is `active`; and
 *  - `profiles.role` is `platform_owner` or `super_admin`.
 *
 * Client-provided roles, metadata, localStorage and URL parameters are never
 * consulted.
 */
export async function resolvePlatformAdmin(
  client: AdminAuthClient,
): Promise<PlatformAdminResolution> {
  const { data, error } = await client.auth.getUser();

  if (error || !data.user) {
    return { kind: "unauthenticated" };
  }

  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("role, status")
    .eq("id", data.user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return {
      kind: "forbidden",
      userId: data.user.id,
      role: null,
      status: null,
    };
  }

  if (profile.status !== "active" || !isPlatformAdminRole(profile.role)) {
    return {
      kind: "forbidden",
      userId: data.user.id,
      role: profile.role,
      status: profile.status,
    };
  }

  return {
    kind: "authorized",
    userId: data.user.id,
    role: profile.role,
  };
}
