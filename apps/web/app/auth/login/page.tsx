import type { Metadata } from "next";
import { AuthPanel, type DemoAccount } from "@/components/auth/auth-panel";
import { SiteHeader } from "@/components/site/header";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to LENZI to book a ride or manage your driver account.",
  robots: { index: false, follow: false },
};

/**
 * Development-only shortcuts. They are compiled out of production builds unless
 * NEXT_PUBLIC_DEMO_MODE is explicitly enabled, so released builds never render
 * a password in the login form.
 */
const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    label: "Abiria · Passenger",
    description: "Book a ride from Chunya town",
    email: "abiria@lenzi.co.tz",
    password: "LenziDemo2026!",
  },
  {
    label: "Dereva · Driver",
    description: "Approved driver console with a verified car",
    email: "dereva@lenzi.co.tz",
    password: "LenziDemo2026!",
  },
  {
    label: "Msimamizi · Admin",
    description: "Verify drivers, pricing and platform health",
    email: "admin@lenzi.co.tz",
    password: "LenziDemo2026!",
  },
];

export default function LoginPage() {
  const showDemo =
    process.env.NODE_ENV !== "production" ||
    process.env.NEXT_PUBLIC_DEMO_MODE === "true";

  return (
    <>
      <SiteHeader variant="light" />
      <main id="main" className="pt-[76px]">
        <AuthPanel demoAccounts={showDemo ? DEMO_ACCOUNTS : []} />
      </main>
    </>
  );
}
