import type { Metadata } from "next";
import { ChunyaSection } from "@/components/landing/chunya-section";
import { DriverCtaSection } from "@/components/landing/driver-cta";
import { Hero } from "@/components/landing/hero";
import { HowItWorksSection } from "@/components/landing/how-it-works";
import { PromiseStrip } from "@/components/landing/promise-strip";
import { SafetySection } from "@/components/landing/safety-section";
import { VehiclesSection } from "@/components/landing/vehicles-section";
import { SiteFooter } from "@/components/site/footer";
import { SiteHeader } from "@/components/site/header";
import { serializeJsonLd } from "@/lib/seo";
import { getSiteUrl } from "@/lib/site";

export const metadata: Metadata = {
  title: "LENZI — Your Ride. Your Way.",
  description:
    "Boda, bajaji and cars in Chunya, Mbeya. See your fare before you confirm, ride with verified drivers and get support in Kiswahili or English.",
  alternates: {
    canonical: "/",
  },
};

export default function HomePage() {
  const siteUrl = getSiteUrl();
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TaxiService",
        "@id": `${siteUrl}/#business`,
        name: "LENZI",
        description:
          "Locally operated ride-hailing platform in Chunya, Mbeya, Tanzania offering boda, bajaji and car rides with fares shown before booking.",
        url: siteUrl,
        logo: `${siteUrl}/icon.svg`,
        image: `${siteUrl}/vehicles/car.jpg`,
        areaServed: {
          "@type": "AdministrativeArea",
          name: "Chunya District, Mbeya Region, Tanzania",
        },
        address: {
          "@type": "PostalAddress",
          addressLocality: "Chunya",
          addressRegion: "Mbeya",
          addressCountry: "TZ",
        },
        knowsLanguage: ["sw", "en"],
        currenciesAccepted: "TZS",
        paymentAccepted: "Cash",
        makesOffer: [
          {
            "@type": "Offer",
            itemOffered: { "@type": "Service", name: "Boda boda rides" },
          },
          {
            "@type": "Offer",
            itemOffered: { "@type": "Service", name: "Bajaji rides" },
          },
          {
            "@type": "Offer",
            itemOffered: { "@type": "Service", name: "Car rides" },
          },
        ],
      },
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        url: siteUrl,
        name: "LENZI",
        description:
          "Ride-hailing for Chunya, Mbeya. Boda, bajaji and cars with clear fares.",
        inLanguage: ["sw", "en"],
        publisher: { "@id": `${siteUrl}/#business` },
      },
    ],
  };

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-lime focus:px-5 focus:py-3 focus:text-sm focus:font-bold focus:text-ink"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <Hero />
        <PromiseStrip />
        <VehiclesSection />
        <ChunyaSection />
        <HowItWorksSection />
        <SafetySection />
        <DriverCtaSection />
      </main>
      <SiteFooter />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
    </>
  );
}
