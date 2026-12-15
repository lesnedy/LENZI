import type { Metadata } from "next";
import { connection } from "next/server";
import { AdminConsole } from "@/components/admin/admin-console";
import { PageShell } from "@/components/site/page-shell";
import { requirePlatformAdmin } from "@/lib/auth/require-platform-admin";

export const metadata: Metadata = {
  title: "Administrator",
  description: "LENZI platform administration for Chunya.",
  robots: { index: false, follow: false },
};

// Admin access depends on the request session and must never be prerendered.
// `instant = false` only relaxes instant-navigation validation; the route still
// rendered a static shell, and the Supabase browser client created during that
// shell read `Date.now()`, which Cache Components rejects and which crashed
// `next dev`. `await connection()` stops prerendering at the top of the route so
// the auth check and console render only for a real request.
export const instant = false;

export default async function AdminPage() {
  await connection();
  await requirePlatformAdmin();

  return (
    <PageShell wide>
      <AdminConsole />
    </PageShell>
  );
}
