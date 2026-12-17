import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const webRoot = join(repoRoot, "apps", "web");

const read = (...parts: string[]) => readFileSync(join(...parts), "utf8");

const robots = read(webRoot, "app", "robots.ts");
const sitemap = read(webRoot, "app", "sitemap.ts");
const llmsRoute = read(webRoot, "app", "llms.txt", "route.ts");
const llmsFullRoute = read(webRoot, "app", "llms-full.txt", "route.ts");
const llmsBuilder = read(webRoot, "lib", "ai", "llms.ts");
const homePage = read(webRoot, "app", "page.tsx");
const supportPage = read(webRoot, "app", "support", "page.tsx");
const layout = read(webRoot, "app", "layout.tsx");
const nextConfig = read(webRoot, "next.config.ts");
const proxy = read(webRoot, "proxy.ts");

describe("AI discoverability and SEO", () => {
  it("publishes robots.txt with AI crawlers allowed and private paths blocked", () => {
    for (const agent of [
      "Googlebot",
      "Google-Extended",
      "GPTBot",
      "OAI-SearchBot",
      "ClaudeBot",
      "PerplexityBot",
      "Bingbot",
    ]) {
      expect(robots).toContain(`"${agent}"`);
    }
    expect(robots).toMatch(/disallow: PRIVATE_PATHS/);
    expect(robots).toContain('"/admin"');
    expect(robots).toContain('"/auth"');
    expect(robots).toContain('"/api"');
    expect(robots).toContain("sitemap:");
  });

  it("publishes a sitemap covering every public page", () => {
    for (const path of [
      '""',
      '"/ride"',
      '"/driver"',
      '"/support"',
      '"/legal/terms"',
      '"/legal/privacy"',
    ]) {
      expect(sitemap).toContain(`path: ${path}`);
    }
  });

  it("serves llms.txt and llms-full.txt as crawler-friendly text", () => {
    expect(llmsRoute).toContain("buildLlmsTxt");
    expect(llmsFullRoute).toContain("buildLlmsFullTxt");
    expect(llmsRoute).toContain("text/plain; charset=utf-8");
    expect(llmsBuilder).toContain("# LENZI");
    expect(llmsBuilder).toContain("/llms-full.txt");
    expect(llmsBuilder).toContain("/sitemap.xml");
    expect(llmsBuilder).toContain("Chunya");
    expect(llmsBuilder).toContain("Do not access /admin, /auth or /api");
  });

  it("emits structured data for the business and support FAQ", () => {
    expect(homePage).toContain('"@type": "TaxiService"');
    expect(homePage).toContain('"@type": "WebSite"');
    expect(homePage).toContain("serializeJsonLd");
    expect(supportPage).toContain('"@type": "FAQPage"');
    expect(supportPage).toContain("serializeJsonLd");
    expect(supportPage).toContain("OpenStreetMap");
    expect(supportPage).not.toContain("illustrative map");
  });

  it("sets canonical metadata and uses the shared site URL", () => {
    expect(layout).toContain("new URL(getSiteUrl())");
    for (const page of [homePage, supportPage]) {
      expect(page).toContain("canonical:");
    }
    for (const page of [
      read(webRoot, "app", "ride", "page.tsx"),
      read(webRoot, "app", "driver", "page.tsx"),
      read(webRoot, "app", "legal", "terms", "page.tsx"),
      read(webRoot, "app", "legal", "privacy", "page.tsx"),
    ]) {
      expect(page).toContain("canonical:");
    }
  });

  it("configures Vercel hosting and performance/security headers", () => {
    const vercelConfigPath = join(webRoot, "vercel.json");
    expect(existsSync(vercelConfigPath)).toBe(true);
    const vercelConfig = JSON.parse(readFileSync(vercelConfigPath, "utf8")) as {
      framework?: string;
      regions?: string[];
    };
    expect(vercelConfig.framework).toBe("nextjs");
    expect(vercelConfig.regions).toEqual(["jnb1"]);

    expect(nextConfig).toContain("poweredByHeader: false");
    expect(nextConfig).toContain("compress: true");
    expect(nextConfig).toContain("X-Content-Type-Options");
    expect(nextConfig).toContain("Referrer-Policy");
    expect(nextConfig).toContain("Permissions-Policy");
  });

  it("does not run auth middleware on crawler and metadata routes", () => {
    expect(proxy).toContain("robots\\\\.txt");
    expect(proxy).toContain("sitemap\\\\.xml");
    expect(proxy).toContain("llms\\\\.txt");
    expect(proxy).toContain("llms-full\\\\.txt");
  });
});
