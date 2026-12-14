import type { Metadata } from "next";
import { AdminConsole } from "@/components/admin/admin-console";
import { PageShell } from "@/components/site/page-shell";
import { requirePlatformAdmin } from "@/lib/auth/require-platform-admin";

export const metadata: Metadata = {
  title: "Administrator",
  description: "LENZI platform administration for Chunya.",
  robots: { index: false, follow: false },
};

// Admin access depends on the request session and must never be prerendered.
// Next.js 16 cacheComponents rejects `dynamic = "force-dynamic"`; `instant =
// false` is the supported way to allow a blocking, request-dependent route.
export const instant = false;

export default async function AdminPage() {
  await requirePlatformAdmin();

  return (
    <PageShell wide>
      <AdminConsole />
    </PageShell>
  );
}
