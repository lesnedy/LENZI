const FALLBACK_SITE_URL = "http://localhost:3000";

function normalizeSiteUrl(value: string) {
  const trimmed = value.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withProtocol);
    return `${url.protocol}//${url.host}`.replace(/\/+$/, "");
  } catch {
    return FALLBACK_SITE_URL;
  }
}

/**
 * Canonical public origin for metadata, sitemap, robots and llms.txt.
 * Set NEXT_PUBLIC_SITE_URL in production; Vercel's system variables cover
 * preview deployments automatically.
 */
export function getSiteUrl() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) return normalizeSiteUrl(configured);

  const vercelProduction = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProduction) return normalizeSiteUrl(vercelProduction);

  const vercelPreview = process.env.VERCEL_URL?.trim();
  if (vercelPreview) return normalizeSiteUrl(vercelPreview);

  return FALLBACK_SITE_URL;
}

export const SITE_NAME = "LENZI";
export const SITE_DESCRIPTION =
  "LENZI is a locally operated ride-hailing platform for Chunya, Mbeya. Boda, bajaji and cars with clear pricing, verified drivers and support in Kiswahili and English.";
