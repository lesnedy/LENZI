# Vercel hosting, AI discoverability and SEO

This guide prepares the LENZI web app (`apps/web`) for Vercel hosting and makes
its public pages easy for search engines and AI agents to understand. Production
still follows the change-window and approval rules in
`docs/PRODUCTION_DEPLOYMENT_RUNBOOK.md`.

## 1. What is already in the repository

- `apps/web/vercel.json` pins the Vercel region to `jnb1` (Johannesburg), the
  closest region to Tanzania, and declares the Next.js framework.
- `apps/web/next.config.ts` adds security headers and disables the
  `X-Powered-By` header.
- `apps/web/app/robots.ts` serves `/robots.txt`, allowing public pages and
  explicitly welcoming Google, Bing, OpenAI, Anthropic, Perplexity, Apple,
  Amazon, Meta, Cohere, Mistral and DuckDuckGo agents while blocking `/admin`,
  `/auth` and `/api`.
- `apps/web/app/sitemap.ts` serves `/sitemap.xml` for all public pages.
- `apps/web/app/llms.txt/route.ts` and `apps/web/app/llms-full.txt/route.ts`
  serve concise and full Markdown context for LLM-based agents (the `llms.txt`
  convention). Both use the request origin, so preview and production URLs are
  correct automatically.
- `apps/web/app/page.tsx` emits JSON-LD for the `TaxiService` and `WebSite`.
- `apps/web/app/support/page.tsx` emits `FAQPage` JSON-LD from the visible FAQ.
- `apps/web/app/layout.tsx` and every public page set canonical URLs using
  `NEXT_PUBLIC_SITE_URL` (falling back to Vercel's system URL).

## 2. Create the Vercel project

You need a Vercel account and this repository pushed to GitHub/GitLab/Bitbucket.
Local commits are not visible to Vercel until they are pushed.

1. In Vercel, choose **Add New → Project** and import the repository.
2. Set **Root Directory** to `apps/web`.
3. Enable **Include source files outside of the Root Directory in the Build
   Step** so the workspace package `@lenzi/shared` is available.
4. Framework preset: **Next.js**. Install command: `npm install` (run from the
   repository root by Vercel's workspace detection). Build command:
   `npm run build` in `apps/web`.
5. Region: `jnb1` is already set in `apps/web/vercel.json`.
6. Add environment variables for the target environment:
   - `NEXT_PUBLIC_SUPABASE_URL` — the DEV Supabase URL for preview deployments.
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — the publishable key.
   - `NEXT_PUBLIC_SITE_URL` — the final public origin, for example
     `https://lenzi.co.tz` or the `*.vercel.app` URL for preview.
   - `NEXT_PUBLIC_DEFAULT_LANGUAGE` — `sw`.
   - `NEXT_PUBLIC_DEMO_MODE` — `false` unless the demo is intended.
   - Server-only routing overrides if needed: `ROUTING_BASE_URL`,
     `ROUTING_FALLBACK_URLS`.
   - Do **not** expose `SUPABASE_SERVICE_ROLE_KEY` or
     `LENZI_ADMIN_BOOTSTRAP_SECRET` as `NEXT_PUBLIC_*` variables.
7. Deploy a **Preview** first and test it against DEV Supabase. Do not connect
   the production Supabase project until the production change window is
   approved.

### CLI alternative

```powershell
npx vercel login
npx vercel link --cwd apps/web
npx vercel env add NEXT_PUBLIC_SUPABASE_URL preview
npx vercel env add NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY preview
npx vercel env add NEXT_PUBLIC_SITE_URL preview
npx vercel --cwd apps/web
```

Use `--prod` only after approval. Vercel login cannot be completed by an AI
agent on your behalf.

## 3. Verify the deployment

After deploying, check:

- `https://<domain>/robots.txt` — allows `/`, blocks `/admin`, `/auth`, `/api`,
  lists the sitemap and AI agents.
- `https://<domain>/sitemap.xml` — lists `/`, `/ride`, `/driver`, `/support`,
  `/legal/terms`, `/legal/privacy`.
- `https://<domain>/llms.txt` and `https://<domain>/llms-full.txt` — return
  `text/plain` Markdown using the deployed origin.
- Page source on `/` includes `TaxiService` and `WebSite` JSON-LD.
- Page source on `/support` includes `FAQPage` JSON-LD.
- Response headers include security headers and no `X-Powered-By`.

## 4. Register with search and AI services

Adding `llms.txt`, `robots.txt`, structured data and a sitemap makes the site
discoverable; no provider guarantees inclusion or ranking.

- **Google Search / Google agents**: add the domain to Google Search Console and
  submit `https://<domain>/sitemap.xml`. `Googlebot` and `Google-Extended` are
  allowed in `robots.txt`. Validate structured data with the Rich Results Test.
- **Bing / Microsoft Copilot / ChatGPT search**: add the domain to Bing Webmaster
  Tools and submit the sitemap. Bing's index feeds several assistant search
  experiences.
- **OpenAI, Anthropic, Perplexity and other agents**: they can read
  `/robots.txt`, `/llms.txt` and public pages when a user asks them to look up
  or cite LENZI. Submit the URL to agent browsing tools or knowledge bases when
  those products offer a submission flow; no single universal registration
  exists.

## 5. Performance notes

- Fonts are loaded with `next/font`, so they are self-hosted and swapped
  without layout shift.
- Images use `next/image` with responsive `sizes`; Vercel serves optimized
  formats automatically.
- The routing API caches results for 30 minutes and races providers so a slow
  upstream does not delay a quote.
- `compress` is enabled and `X-Powered-By` is disabled.
- The app is pinned to `jnb1` to reduce latency for Tanzanian users.
