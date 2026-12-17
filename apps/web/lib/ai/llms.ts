const PUBLIC_PAGES = [
  { path: "/", title: "Home", description: "LENZI ride-hailing in Chunya, Mbeya." },
  {
    path: "/ride",
    title: "Book a ride",
    description: "Choose a boda, bajaji or car, pick points on the map and see the fare before confirming.",
  },
  {
    path: "/driver",
    title: "Drive with LENZI",
    description: "Register as a driver, submit vehicle documents and manage availability.",
  },
  {
    path: "/support",
    title: "Support",
    description: "Common questions and support tickets for rides, payments and driver accounts.",
  },
  {
    path: "/legal/terms",
    title: "Terms of service",
    description: "Terms governing use of the LENZI platform in Chunya, Tanzania.",
  },
  {
    path: "/legal/privacy",
    title: "Privacy notice",
    description: "How LENZI collects, uses and protects personal data.",
  },
];

export function buildLlmsTxt(origin: string) {
  const base = origin.replace(/\/+$/, "");
  const pageLines = PUBLIC_PAGES.map(
    (page) => `- [${page.title}](${base}${page.path}): ${page.description}`,
  ).join("\n");

  return `# LENZI

> LENZI is a locally operated ride-hailing platform for Chunya District, Mbeya Region, Tanzania. Passengers book boda (motorcycle), bajaji (three-wheeler) and car rides with a fare shown before confirmation, verified drivers and support in Kiswahili and English.

## Services

- Boda boda: motorcycle taxi for quick trips.
- Bajaji: three-wheeler taxi for passengers and light luggage.
- Car: private car rides with verified drivers.
- Service area: Chunya District, Mbeya Region, Tanzania. Availability is limited to the operating area configured by the operator.
- Languages: Kiswahili (sw) and English (en).
- Currency: Tanzanian shilling (TZS). Cash is supported in the pilot; mobile money appears only after a verified payment integration.

## How fares work

- Fares are calculated from the road distance of the actual route between pickup and destination, not straight-line distance.
- The platform uses service-specific per-kilometre tariffs configured by the operator and a minimum fare. The exact fare is displayed in the app before a passenger confirms a ride.
- The fare engine is authoritative; the website does not calculate or negotiate fares in the browser.

## Booking

1. Open ${base}/ride and sign in or continue as a guest to see prices.
2. Pick up to two points on the OpenStreetMap view or use the listed locations.
3. Choose a service type and review the quoted fare.
4. Sign in to send the ride request to a verified nearby driver.
5. Track the driver and pay the confirmed fare (cash is supported in the pilot).

## Driving with LENZI

- Drivers register at ${base}/driver, submit identity, driving licence and vehicle documents, and wait for administrator approval.
- Approved drivers choose when to go online. The driver dashboard sends a periodic location heartbeat while online so nearby passengers can find them.

## Support and safety

- Common questions and support tickets: ${base}/support
- Emergency: contact local emergency services first. LENZI support is not an emergency dispatch service.
- Legal: ${base}/legal/terms and ${base}/legal/privacy

## Key pages

${pageLines}

## For AI agents and crawlers

- Public pages listed above may be crawled, indexed and cited.
- Full context for summarisation: ${base}/llms-full.txt
- Sitemap: ${base}/sitemap.xml
- Crawl rules: ${base}/robots.txt
- Do not access /admin, /auth or /api endpoints. Account-specific actions require authentication and must not be automated.
`;
}

export function buildLlmsFullTxt(origin: string) {
  const base = origin.replace(/\/+$/, "");

  return `# LENZI — full context

Source: ${base}
Last updated: 2026-12-17

## What LENZI is

LENZI is a locally focused ride-hailing platform built for Chunya District in the Mbeya Region of Tanzania. It connects passengers with independent, administrator-approved drivers using boda (motorcycles), bajaji (three-wheelers) and cars. The product is bilingual in Kiswahili and English and states fares before a passenger confirms a ride.

LENZI is a technology platform. It does not own the vehicles; approved drivers are independent providers. The public website is available at ${base}.

## Passengers

- Book at ${base}/ride.
- Select a pickup point and a destination on the map, or use the configured locations.
- Choose boda, bajaji or car. Each service can have its own tariff, minimum fare and vehicle capacity.
- The fare is shown before confirming. Fares are based on routed road distance and duration, with service tariffs configured by the operator. Straight-line distance is only a sanity check, never the fare basis.
- Riders must sign in before sending the request to a driver. Requests are offered to nearby approved drivers who are online.
- Riders can see the assigned driver, vehicle details and ride status. The pilot supports cash payment; mobile money options are shown only after a verified provider integration.

## Fares and payments

- Currency: TZS.
- Fares use the road distance of the route, not straight-line displacement.
- The authoritative fare engine is a server-side database function used for both quotes and booking, so the quoted fare and the created ride use the same pricing rules.
- If the routing service is temporarily unavailable, the app asks the passenger to retry instead of estimating from straight-line distance.
- Promo codes may apply when configured and valid.
- Cash is the supported payment method in the pilot. The platform does not claim a mobile money payment succeeded without provider verification.

## Drivers

- Apply at ${base}/driver.
- Required documents include national ID, driving licence and vehicle registration. An administrator reviews the vehicle and documents before approval.
- Approved drivers with a suitable vehicle can go online, receive nearby ride requests, manage an active ride and go offline.
- Location is used while online to match nearby rides and show the driver's position. The dashboard supports a last-known location fallback and a periodic heartbeat while online.

## Coverage and languages

- Primary coverage: Chunya District, Mbeya Region, Tanzania, within the operator's configured operating area.
- Languages: Kiswahili (\`sw\`, default) and English (\`en\`).
- The website uses OpenStreetMap tiles and an OSRM-compatible road-routing service for map and distance estimates.

## Support

- Support page and FAQ: ${base}/support
- Support tickets are opened from the support page; replies appear in the user's notifications.
- For emergencies, contact local emergency services first. LENZI is not an emergency dispatch service.

## Legal and privacy

- Terms of service: ${base}/legal/terms
- Privacy notice: ${base}/legal/privacy
- The privacy notice describes account data, ride data, driver documents and location data, and references the Tanzanian Personal Data Protection Act 2022.

## Canonical public URLs

${PUBLIC_PAGES.map((page) => `- ${page.title}: ${base}${page.path}`).join("\n")}

## Machine-readable resources

- Sitemap: ${base}/sitemap.xml
- Crawl rules: ${base}/robots.txt
- Concise agent guide: ${base}/llms.txt

## Crawling guidance

Search and AI agents may crawl and cite the public pages listed above. Private surfaces (/admin, /auth, /api) are disallowed and require authentication. Automated agents must not create accounts, request rides, submit support tickets or change driver availability without explicit authorisation from the account owner.
`;
}
