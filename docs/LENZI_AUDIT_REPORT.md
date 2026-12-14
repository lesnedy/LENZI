# LENZI — Ripoti ya Ukaguzi na Hali ya Maendeleo

> **Marekebisho ya mazingira (2026-12-13):** Nyaraka hii iliandikwa kabla ya
> kutenganisha DEV na Production. Marejeo yake kwa `hzpaxwnswiokkpxurlro` kama
> DEV si sahihi: ref hiyo ni **Production**. Project ya maendeleo ni
> **LENZI-DEV** `ediknwhkkiupzjjdeoof`. Fuata `docs/ENVIRONMENT_SAFETY.md`;
> usi-link au kuapply kitu chochote kwenye `hzpaxwnswiokkpxurlro`.

**Tarehe:** 2026-12-03
**Eneo:** Chunya, Mbeya — Tanzania
**Sarafu:** TZS
**Huduma:** Boda Boda, Bajaji, Magari
**Lugha:** Kiswahili (msingi), Kiingereza (pili)

> **Jina:** Jina rasmi ni **LENZI**. Msimbo, UI, metadata na nyaraka zote
> zinatumia LENZI. Uamuzi umethibitishwa (2026-12-03).

---

## Sasisho la Utekelezaji (2026-12-03)

### Kilichofanyika baada ya ukaguzi
- Node.js 26.14.0 + npm 11.21.3 zimewekwa; `npm install` imekamilika (packages 411).
- **Bug ya state machine imerekebishwa:** dereva hakuwezi tena kuhamisha
  `disputed → completed` (`packages/shared/src/ride-state.ts`). Trigger ya DB
  ilikuwa na upungufu huo huo; imerekebishwa kwenye migration
  `20261125120300_ride_engine.sql`.
- Typecheck ilikuwa inashindwa kwa `LayoutProps`; script sasa inatumia
  `next typegen && tsc --noEmit` (`apps/web/package.json`).
- `vitest.config.ts` → `vitest.config.mts` (kuondoa warning ya ESM/CJS).
- `apps/web/.env.local` imeundwa na URL + publishable key ya hosted Supabase
  (haijawekwa kwenye Git; `.env.*` imo kwenye `.gitignore`).
- `supabase/config.toml`: email signup + confirmations zimewashwa.
- `supabase/APPLY_ALL.sql` imetengenezwa (migrations 9 zote kwa mpangilio,
  ndani ya transaction moja).
- `docs/APPLY_ALL_REVIEW.md` imeundwa: uchambuzi wa kila operation, destructive
  changes na uthibitisho wa project.
- Supabase CLI 3.5.0 imewekwa.
- Git 2.56.1 imewekwa; repo `main` imeanzishwa, commit `b973f7f` (120 files).
  `.env.local` haimo kwenye Git.
- Jina rasmi **LENZI** limethibitishwa; Android label, Flutter web manifest na
  title zimewekwa LENZI. Technical IDs (`lenzi_mobile`, `tz.lenzi.lenzi_mobile`)
  hazijabadilishwa.

### Matokeo ya checks (yametekelezwa kweli)
| Check | Amri | Matokeo |
|---|---|---|
| Unit tests | `npm run test:shared` | **18/18 passed** |
| Lint | `npm run lint:web` | **clean** |
| Typecheck | `npm run typecheck:web` | **clean** |
| Build | `npm run build:web` | **success** (routes 13) |
| Full check | `npm run check` | **success** |
| Production smoke | `next start` + HTTP | **10/10 routes HTTP 200** |
| Browser `/ride` | in-app browser | **404 kwa `service_types`** |
| Flutter analyze | `flutter analyze` | **2 info** (deprecation), exit 1 |
| Flutter test | `flutter test` | **1/1 passed** |

### Kizuizi kipya kilichogundulika
Hosted Supabase (`hzpaxwnswiokkpxurlro`) **haina meza yoyote**:
`GET /rest/v1/service_types` inarudisha `PGRST205` ("Could not find the table").
Kwa hiyo migrations **hazijatumika** kwenye project hiyo. Web app inaonyesha
fallback services, lakini booking haiwezi kufanya kazi.

### Kinachohitajika sasa
1. **Tumia LENZI-DEV `ediknwhkkiupzjjdeoof`.** `hzpaxwnswiokkpxurlro` ni
   **Production**; usi-link, usi-apply na usifanye test yoyote dhidi yake.
   (Tarakibu ya awali hapa ilikuwa kosa.)
2. **Idhini ya kuapply `supabase/APPLY_ALL.sql`** (hakuna DB password inayohitajika
   kwenye chat; endesha SQL Editor mwenyewe au toa idhini ya njia salama).
3. **Fare za production** bado zinahitajika; dev defaults zimeidhinishwa tu.
4. **Test accounts** hazijaundwa; mpango wa usalama uko kwenye
   `docs/APPLY_ALL_REVIEW.md`.
5. Flutter SDK 3.50.1 imewekwa; `flutter analyze` ina info 2 za deprecation,
   `flutter test` imepita (counter test).

---

## A. Muhtasari na Mahali Maendeleo Yalipoishia

### Hali kwa ufupi
Mradi ulifikia hatua ya **msingi imara wa backend + web app**, lakini **haujafikia hatua ya
"inayofanya kazi kwa mtumiaji halisi" (end-to-end)**. Hakuna fare rule iliyochapishwa,
kwa hiyo mfumo **hauwezi kutoa bei wala kupokea safari** mara moja.

### Mahali maendeleo yalipoishia (last code milestone)
1. Migrations 9 za Supabase zimekamilika: schema (meza 28), RLS, ride engine,
   admin RPCs, storage (buckets 4), reference data na reconciliation.
2. Web app (Next.js) ina kurasa za: landing, `/ride` (abiria), `/driver` (dereva),
   `/admin` (mmiliki), `/auth/login`, `/support`, `/legal/*`, `/admin/preview`.
3. Shared package ina types, pricing, ride-state, formatting + unit tests 18.
4. **Flutter app bado ni default counter scaffold** — hakuna kazi ya LENZI ndani yake.

### Kile ambacho hakijafanyika
- Hakuna fare rule iliyochapishwa → `quote_ride` inarusha kosa.
- Hakuna scheduler ya `expire_stale_offers()` → safari zinaweza kukwama `searching`.
- Hakuna uthibitisho wa runtime (build/lint/typecheck/tests) — toolchain haipo kwenye mazingira.
- Hakuna Git history / repo → hakuna rollback wala audit trail ya maendeleo.
- Hakuna mobile app, malipo ya mobile money, push/SMS worker, wala payout request flow.

### Ukweli wa uaminifu (honesty statement)
Hakuna hatua inayoweza kuitwa **"verified milestone"** kwa maana ya kupimwa runtime, kwa sababu:
- `node`, `npm`, `flutter`, `dart` hazipo kwenye PATH.
- `node_modules` haipo (haijafanywa `npm install`).
- Hakuna `.git`, na `git` haipo.
Kwa hiyo ripoti hii inatokana na **uchambuzi wa msimbo kwa kina**, si matokeo ya build/test.

---

## B. Stack na Usanifu (Architecture)

| Tabaka | Teknolojia | Hali |
|---|---|---|
| Web | Next.js 16.4.6 (App Router), React 19.3, TypeScript 5.9 | Ipo |
| Styling | Tailwind CSS v4.3.3, lucide-react | Ipo |
| Backend | Supabase (PostgreSQL 17, PostGIS, pgcrypto) | Ipo |
| Auth | Supabase Auth (email/password) | Ipo kwa sehemu |
| Storage | Supabase Storage (buckets 4) | Ipo |
| Mobile | Flutter (Dart SDK ^3.13.7) | Default scaffold pekee |
| Monorepo | npm workspaces: `apps/web`, `packages/shared` | Ipo |
| Tests | Vitest (shared package) | Plumbed, haijajalibiwa |
| Deploy | Vercel-oriented (`next build`), Supabase hosted | Haijasanidiwa |

### Kanuni za usalama zilizopo
- **Server-authoritative pricing:** bei na umbali huhesabiwa DB (`quote_ride`), si client.
- **Atomic matching:** `ride_offers` + TTL + `FOR UPDATE` locks.
- **Ride state machine:** trigger `validate_ride_status_transition`.
- **RLS on 28 tables** + column-level guards (`protect_profile_fields`, n.k.).
- **Audit logs** kwa mabadiliko nyeti.
- **Owner-only RPCs** kwa `private.is_platform_owner()`.
- **Storage policies** zilizowekwa kwa `<bucket>/<auth.uid()>/...`.

### Roles
DB enum: `platform_owner`, `passenger`, `driver`.
Reconciliation migration adds `super_admin` as an enum label while retaining
`platform_owner` for backward compatibility. Both resolve to the same
authorization category. `platform_owner` remains the stored bootstrap role and
is created only by `private.bootstrap_platform_owner(uuid)` (service_role).

---

## C. Vipengele Vilivyokamilika (Completed)

### 1. Database (90%)
- Meza 26: profiles, driver_profiles, vehicles, driver_documents, service_types,
  operating_areas, fare_rules, platform_settings, promotions, rides, ride_offers,
  ride_events, ride_messages, driver_locations, payments, driver_earnings, payouts,
  ratings, promotion_redemptions, notifications, notification_deliveries, device_tokens,
  support_tickets, support_messages, saved_places, admin_audit_logs.
- Indexes, constraints, enums, triggers, audit.
- PostGIS geography kwa pickup/dropoff na driver locations.

### 2. Ride engine (85%)
- `quote_ride`: fare breakdown, minimum fare, rounding, commission.
- `request_ride`: idempotency (`client_request_id`), active-ride guard, promotions.
- `dispatch_ride`: nearby approved/online drivers, vehicle category match, offer limit/TTL.
- `accept_ride_offer` / `decline_ride_offer`: atomic, expiry check.
- State transitions: arriving → arrived → in_progress → completed.
- `cancel_ride`, `rate_ride`, `get_ride_detail`, `get_driver_offers`.
- Cash settlement: `complete_ride` → payment pending → `confirm_cash_payment`.
- `expire_stale_offers` (ipo, lakini **haiitwi**).

### 3. Security/RLS (80%)
- RLS imewashwa kwa meza zote.
- Guards: role/status/email fields hazibadilishwi na mtumiaji.
- Driver/vehicle fields zinalindwa.
- Ride tampering prevention.
- Audit triggers.

### 4. Passenger web (75%)
- `/ride`: chaguo la huduma, pickup/dropoff (GPS + map picker), quote, request, cancel.
- Fare breakdown, driver info, ride status, rating.
- Polling kila sekunde 6 kwa `get_ride_detail`.
- Inashughulikia "Supabase not configured" na "fare not configured" kwa heshima.

### 5. Driver web (80%)
- Usajili wa dereva, vehicle, documents upload.
- `submit_driver_application`, approval status, rejection reason.
- Online/offline + location consent + `watchPosition`.
- Offer inbox, accept/decline, ride actions, earnings summary.
- Cash confirmation.

### 6. Admin web (65%)
- Dashboard metrics, revenue series.
- Driver review (approve/reject/suspend/reinstate).
- Fare publishing (`admin_publish_fare_rule`).
- Rides list, finance (payout review), support tickets list, audit logs.
- `/admin/preview` ni sample data tu, imewekwa `noindex` — si production data.

### 7. Auth (65%)
- Email/password signup + signin.
- Role selection (passenger/driver) kwa metadata.
- Profile role routing (`/admin`, `/driver`, `/ride`).
- Phone captured, SMS not enabled.

### 8. Support / Legal / i18n (50–70%)
- Support ticket creation + own tickets list.
- Terms, privacy, FAQ.
- Kiswahili/English copy kubwa.
- Landing page na branding.

---

## D. Vipengele Visivyokamilika (Incomplete)

| # | Kipengele | Hali | Athari |
|---|---|---|---|
| D1 | Fare rules za Chunya | **Hakuna** | Hakuna booking |
| D2 | Scheduler ya offer expiry | **Hakuna** | Safari inakwama `searching` |
| D3 | Flutter mobile app | **Default counter** | Hakuna bidhaa ya mobile |
| D4 | Mobile money (M-Pesa/Airtel/Mixx) | DB tu, hakuna provider | Malipo ya kidijitali hayapo |
| D5 | Push/SMS notifications | Rows tu, hakuna worker | Watumiaji hawatapata taarifa |
| D6 | Payout request flow | **Hakuna RPC/UI** | Dereva hawezi kudai malipo |
| D7 | Admin refunds UI | RPC ipo, UI haipo | Marejesho hufanywa DB pekee |
| D8 | Support replies/status | UI read-only | Support haijakamilika |
| D9 | Promotions/settings admin | DB ipo, UI haipo | Mmiliki hawezi kusimamia |
| D10 | Live map (OSM tiles/routing) | SVG ya mfano | Hakuna uelekezaji halisi |
| D11 | Server-side route guards | Client + RLS pekee | `/admin` inaonekana hadharani |
| D12 | Password reset | Note tu | Mtumiaji hawezi kujirudishia |
| D13 | CI/CD | Hakuna | Hakuna ubora wa kiotomatiki |
| D14 | README/DEPLOYMENT docs | README = "# LENZI" | Ugumu wa kuanzisha mradi |

---

## E. Matatizo Muhimu (Critical Problems)

### P0 — Yanazuia uzinduzi
1. **Hosted database haina meza.** `GET /rest/v1/service_types` inarudisha
   `PGRST205`. Migrations 9 hazijatumika kwenye project
   `hzpaxwnswiokkpxurlro`. Web app inaonyesha fallback services tu.
2. **Hakuna fare rule.** `quote_ride` inarusha:
   `Fare is not configured for this service in <area>`.
   Hii inazuia **quote na request** kwa huduma zote tatu. Ni blocker #2.
3. **Hakuna scheduler ya `expire_stale_offers()`.** Offer ikishaisha muda, hakuna
   anayeirudisha kwenye dispatch wala kuweka ride `no_driver_found`.
   Ride inabaki `searching` milele (mpaka abiria afute kughairi).
4. **Flutter app bado ni counter scaffold.** Title/AppBar sasa ni **LENZI**,
   lakini `main.dart` bado ina counter; `pubspec.yaml` haina Supabase/geo/map
   deps; Android manifest haina INTERNET/location permissions.
   `android:label` sasa ni **LENZI** (technical package ID haijabadilishwa).
5. **Git repo sasa imeanzishwa** (`main`, commit `b973f7f`) lakini bado hakuna
   remote, CI, wala history ya maendeleo ya awali.

> **Iliyorekebishwa:** `supabase/config.toml` email signup/confirmations
> (ilikuwa `enable_signup = false`); sasa `true`. Hosted auth settings zina
> `email: true`, `disable_signup: false`, `mailer_autoconfirm: false` — sawa na UI.

### P1 — Muhimu kabla ya pilot
6. **Payment method haijathibitishwa server-side.** `request_ride` inapokea
   `p_payment_method` bila kuangalia `payments.enabled_methods` (`["cash"]`).
   Client anaweza kuunda ride ya `mpesa` ingawa mobile money haijawezeshwa.
7. **Hakuna payout request flow.** Dereva hana RPC/UI ya kuomba malipo;
   `payouts` inaweza kuandikwa na owner pekee. `admin_review_payout` haina cha kukagua
   isipokuwa owner aandike manually.
8. **Refund hairekebishi earnings.** `admin_refund_payment` inabadilisha `payments` tu;
   `driver_earnings` na `payouts` hazirekebishwi → hesabu haziendani.
9. **Admin UI haina:** refunds, support reply/status, promotions, platform settings,
   ride detail actions. RPC nyingine zipo lakini hazitumiki.
10. **Hakuna server-side route guards.** `/admin`, `/driver`, `/ride` zinafunguliwa
    kwa mtu yeyote; ukaguzi ni client-side + RLS. Data iko salama, lakini UX/security
    surface si nzuri.
11. **Cash confirmation ni upande wa dereva pekee.** Hakuna uthibitisho wa abiria
    wala dirisha la dispute; dereva anaweza kusema "paid" bila abiria kuthibitisha.

### P2 — Muhimu kwa uzinduzi kamili
12. **Mobile money haijasanidiwa.** `private.settle_payment` ipo kwa service_role,
    lakini hakuna Edge Function/webhook/provider integration.
13. **Push/SMS hazipo.** `notification_deliveries` ina `queued`, lakini hakuna worker.
    `device_tokens` haina usajili wa token.
14. **Ramani ni ya mfano.** `chunya-map.tsx` ni SVG inayokadiria; hakuna OSM tiles,
    geocoding, wala routing. Umbali ni haversine × `pricing.road_factor` (1.35).
15. **Support email ni placeholder:** `support@lenzi.example`; support hours
    "not yet published". `docs/DEPLOYMENT.md` sasa imeundwa.
16. **`NEXT_PUBLIC_DEMO_MODE` / `demoMode`** haitumiwi popote (dead config).
17. **Hakuna mojibake halisi:** faili zilizochunguzwa ni UTF-8 safi (em dash
    `—`); console ya PowerShell ilionyesha vibaya tu. `README.md` ilikuwa na
    U+FFFD mbili na imerekebishwa.

---

## F. Asilimia ya Ukamilifu kwa Moduli

> Vigezo: uwepo wa msimbo, wiring halisi, na ukamilifu wa mtiririko.
> **Siyo** kipimo cha build/test (hakuna runtime verification).

| Moduli | % | Maelezo |
|---|---:|---|
| Database schema & migrations | 90% | 28 tables, indexes, constraints; hakuna CI/seed fares |
| Security / RLS / audit | 80% | RLS kamili; hakuna server route guards; hakuna tests |
| Auth & roles | 65% | Email/password; SMS haipo; local signup config inakinzana |
| Passenger web | 75% | Booking + tracking (polling); inategemea fare rules |
| Driver web | 80% | Onboarding, docs, offers, ride actions, earnings |
| Admin web | 65% | Metrics, drivers, pricing, payouts; refunds/support/promotions haipo |
| Booking & matching engine | 80% | Atomic + TTL; **scheduler haipo** |
| Fares & pricing | 65% | Engine kamili; **hakuna fare rules** |
| Live tracking & maps | 35% | Polling 6s; SVG mock; hakuna OSM/routing |
| Payments & commissions | 40% | Cash pekee; mobile money haipo; refunds haziendani |
| Payouts | 25% | Table + admin review; hakuna request flow |
| Notifications | 35% | In-app rows; push/SMS worker haipo |
| Support | 50% | Ticket creation; reply/status UI haipo |
| Reporting & analytics | 60% | Admin metrics + revenue series; hakuna exports |
| Flutter mobile | 3% | Default counter scaffold |
| i18n / legal | 70% | SW/EN copy; contact placeholders |
| Testing / QA | 10% | Unit tests 18; hazijajalibiwa; hakuna E2E |
| DevOps / deployment | 15% | Vercel-oriented; hakuna CI/CD, env, monitoring |

**Jumla ya makadirio: ≈55%** (msimbo umewekwa; 0% imethibitishwa runtime hapa).

---

## G. Hatua Inayofuata (Next Milestone)

### Milestone 1 — "Chunya Pilot End-to-End"
Lengo: safari moja kamili ifanye kazi kwa abiria, dereva, na mmiliki.

**Hatua za kiufundi (kwa mpangilio):**
1. **Weka toolchain:** Node.js 20+/npm, Flutter SDK, Supabase CLI. *(Idhini J1)*
2. **Anzisha Supabase local**, tumia migrations 9. *(Idhini J2)*
3. **Rekebisha `config.toml`:** `[auth.email] enable_signup = true` (au uamuzi wa
   auth), na `enable_confirmations` ilingane na UI. *(Idhini J5)*
4. **Bootstrap `platform_owner`** kwa service_role.
5. **Chapisha fare rules 3** (Boda, Bajaji, Car) kwa Chunya mjini. *(Thamani J3)*
6. **Ongeza scheduler** ya `expire_stale_offers()` (pg_cron au Edge Function). *(Idhini J4)*
7. **Endesha:** `npm run test:shared`, `npm run lint:web`, `npm run typecheck:web`,
   `npm run build:web`; kisha `flutter analyze`, `flutter test`.
8. **Jaribio la E2E:** signup abiria → quote → request → dereva accept → arriving →
   arrived → start → complete → cash confirm → rating → admin metrics.
9. **Rekebisha makosa yaliyogundulika** na kurudia hatua 7–8.

**Baada ya Milestone 1 (unaopendekezwa):**
- Milestone 2: Flutter app (auth, booking, tracking, driver mode).
- Milestone 3: Malipo ya mobile money + payouts + refunds UI.
- Milestone 4: Push/SMS + support replies + admin promotions/settings.
- Milestone 5: OSM routing, production hardening, CI/CD, monitoring.

---

## H. Mabadiliko ya Faili (Files Changed)

| Faili | Aina | Maelezo |
|---|---|---|
| `packages/shared/src/ride-state.ts` | Msimbo | Dereva hawezi `disputed → completed` |
| `apps/web/package.json` | Msimbo | `typecheck` = `next typegen && tsc --noEmit` |
| `vitest.config.ts` → `vitest.config.mts` | Msimbo | Ondoa warning ya ESM/CJS |
| `apps/web/.env.local` | Usanidi (gitignored) | Hosted Supabase URL + publishable key |
| `supabase/config.toml` | Usanidi | Email signup + confirmations = true |
| `supabase/migrations/20261125120300_ride_engine.sql` | Msimbo | Trigger guard ya dereva |
| `supabase/APPLY_ALL.sql` | Mpya (generated) | Migrations 9 zote kwa mpangilio |
| `docs/DEPLOYMENT.md` | Mpya | Mwongozo wa kusimika na kuendesha |
| `README.md` | Imebadilishwa | Muhtasari + quick start + tahadhari |
| `docs/LENZI_AUDIT_REPORT.md` | Mpya | Ripoti hii |
| `package-lock.json` | Lockfile | `npm install` |

**Hakuna DB write, deletion, wala deploy.** Migration file ilirekebishwa kabla
ya kutumika; hakuna database iliyoguswa.

---

## I. Matokeo ya Majaribio (Test Results)

### Hali: **IMETEKELEZWA (RUN) — 2026-12-03**
| Jaribio | Amri | Matokeo |
|---|---|---|
| Shared unit tests | `npm run test:shared` | **18/18 passed** |
| Web lint | `npm run lint:web` | **clean (exit 0)** |
| Web typecheck | `npm run typecheck:web` | **clean (exit 0)** |
| Web build | `npm run build:web` | **success (13 routes)** |
| Full check | `npm run check` | **success** |
| Production smoke | `next start` + HTTP | **10/10 routes HTTP 200** |
| Browser `/ride` | in-app browser | **404 `service_types` (DB empty)** |
| Flutter analyze | `flutter analyze` | Inaendelea (SDK download) |
| Flutter test | `flutter test` | Inaendelea (SDK download) |
| SQL/RLS tests | — | Hakuna |
| E2E tests | — | Hakuna |

### Kilichogundulika na kurekebishwa
- Test 1 ilishindwa: `canTransition("disputed","completed","driver")` iliruhusiwa.
  Sababu: `actorMayTransition` haikuangalia `from` kwa dereva. Imerekebishwa.
- Typecheck ilishindwa: `Cannot find name 'LayoutProps'`. Sababu: `next typegen`
  haikuwa imeendeshwa. Script imerekebishwa.
- Vite warning ya ESM/CJS: config imehamishwa kuwa `.mts`.

### Kilichopo tayari
- Vitest config: `vitest.config.mts`.
- Test files 3: `pricing.test.ts` (6), `ride-state.test.ts` (6), `format.test.ts` (6)
  = **18 test cases**.
- Hakuna web component tests, hakuna API tests, hakuna migration tests.

---

## J. Maombi ya Idhini (Approvals Needed)

> Nitasimama hapa hadi idhini itolewe. Sitaandika DB, sitaweka fares, wala
> sitafanya deploy bila idhini.

| # | Ombi | Kinachohitajika |
|---|---|---|
| J1 | **Weka toolchain** | Idhini ya `winget install OpenJS.NodeJS.LTS` na Flutter SDK; au nipe njia ya binaries zilizopo |
| J2 | **Supabase env** | URL + publishable key ya project (au idhini ya kutumia local Supabase) |
| J3 | **Fare values** | Thamani halisi za TZS kwa Boda/Bajaji/Car: base, per_km, per_minute, minimum, waiting/min, cancellation, commission %, rounding |
| J4 | **DB migrations mpya** | Idhini ya: payment-method validation, offer-expiry scheduler, payout request RPC, refund reversal |
| J5 | **Auth config** | Idhini ya kubadilisha `supabase/config.toml` email signup/confirmations |
| J6 | **Git** | **Imekamilika:** Git 2.56.1 + repo `main` + commit `b973f7f`. |
| J7 | **Jina** | **Imethibitishwa: LENZI.** Hakuna renaming inayohitajika. |
| J8 | **Mawasiliano** | Support email/phone halisi, jina la kampuni, namba ya leseni |

### Mapendekezo yangu (Recommended)
1. Anzisha na **J1 + J2 + J5** ili tuweze kupima msimbo uliopo kwanza (bila kuandika DB).
2. Kisha **J3 + J4** kwa fare moja ya majaribio (Boda) ili kupima E2E.
3. Usikimbilie mobile money/push hadi Milestone 1 ikamilike.

---

## Kiambatisho: Namba za Msingi

- Source files: **60** (`.ts/.tsx/.sql/.dart/.css`), **11,595 lines**.
- Migrations: **7**; tables: **26**; storage buckets: **4**.
- Service types: **3** (boda_boda, bajaji, car).
- Operating area: **1** (Chunya mjini, radius 20 km).
- Roles: **3** (platform_owner, passenger, driver).
- Payment methods zilizowezeshwa: **1** (cash).
- Unit tests: **18** (shared package).
