import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  resolvePlatformAdmin,
  type AdminAuthClient,
  type PlatformAdminRole,
} from "./platform-admin";

export interface PlatformAdminSession {
  userId: string;
  role: PlatformAdminRole;
}

/**
 * Server-side guard for admin-only pages.
 *
 * It uses the cookie-bound Supabase client (never a service-role key), resolves
 * the caller's role from the `profiles` table on the server, and redirects
 * unauthenticated or unauthorized visitors before the admin console renders.
 *
 * This is defense in depth: the database RLS policies and `admin_*` RPCs remain
 * the authoritative boundary.
 */
export async function requirePlatformAdmin(): Promise<PlatformAdminSession> {
  const supabase = await createSupabaseServerClient();
  const result = await resolvePlatformAdmin(
    supabase as unknown as AdminAuthClient,
  );

  if (result.kind === "unauthenticated") {
    redirect("/auth/login?next=/admin");
  }

  if (result.kind === "forbidden") {
    redirect("/ride?error=admin_forbidden");
  }

  return { userId: result.userId, role: result.role };
}
