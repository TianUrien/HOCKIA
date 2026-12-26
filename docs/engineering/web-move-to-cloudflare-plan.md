# Moving the web from Vercel to Cloudflare: plan and risks

Written 2026-12-24. Status: **stage 1 in progress**. The founder approved
stage 1 on 2026-12-24 and its repository part is written (see "Status" under
stage 1). No DNS record, hostname or member-facing answer has changed, and
nothing else described here has been built or configured. Each stage starts
only after the founder's own yes in the session that does the work.

Sources: the design brief of 2026-12-24 (shared notes, not in the repository),
the repository at `origin/staging` commit `5fe922b3`, the public DNS and HTTP
answers of the live hosts on 2026-12-24, a read-only look at the current
host's project settings, and Cloudflare's and Sentry's public documentation
read on 2026-12-24.

How to read the labels:

- **[V]** verified on 2026-12-24, with how in brackets (code = read in the
  repository, outside = DNS or HTTP answer of the live site, console = read
  only in the current host's project settings, docs = current vendor
  documentation).
- **[U]** not verified. Each one names what would verify it. Nothing marked
  [U] may be relied on before that check is done.

This file contains no account identifiers, plan details, amounts or names.
The repository is public.

## 1. Summary

The web is a Vite single-page app with prerendered pages, six small edge
functions and one routing file. Nothing in it is tied to the current host
beyond that routing file, three request headers and four build variables, so
the move is a port, not a rewrite.

Recommended target: **one Cloudflare Worker with static assets per
environment** (staging and production), published from GitHub by Workers
Builds, with a small router in front of the six existing functions. The older
Pages product is not recommended (section 5.1).

Two things in the brief need a decision or a change of order:

1. **Staging cannot move with a CNAME alone** on the recommended product. A
   Worker only accepts a hostname whose DNS zone is on Cloudflare [V docs].
   The plan therefore runs the DNS stage (4) before the staging hostname
   changes, and uses that staging switch as the rehearsal of the production
   cut-over. Section 5.1 gives the alternative and why it is not recommended.
2. **The build needs a headless browser and a private font download**, which
   the brief does not list. Whether Cloudflare's build machine can run that
   browser is the first thing stage 1 has to prove [U]. If it cannot, the
   build runs in GitHub Actions and only the upload goes to Cloudflare
   (section 7.3).

Stages 1 to 3 change nothing for members. Stages 4 and 5 are the only ones
that can affect them, and both have a way back that does not depend on the
new host.

## 2. The brief's claims, checked

| Claim in the brief | Result |
|---|---|
| Vite single-page app plus prerendered pages, no host packages | [V code] `client/package.json` has no host package; `scripts/prerender-landing.mjs` writes `index.html`, `app.html` and `/site/*.html` after the build |
| No use of the host's image service in the code | [V code] image resizing is requested from the database provider's storage (`client/src/lib/imageUrl.ts`). [V outside] the live home page loads no host image or analytics script |
| "182 image transformations: find out what makes them" | **[U] not found.** Nothing in this repository requests them. The current account holds two other projects besides this one [V console]; the usage page does not say which project made them. Verify by opening the usage page filtered by project. They do not affect the move |
| Six functions, all on the edge runtime | [V code] each of `geo`, `indexnow-key`, `opportunities-country`, `opportunity-page`, `page-head`, `world-page` exports `config = { runtime: 'edge' }`. They use only `Request`, `Response`, `URL` and `fetch`. `_publicData.ts` is a shared helper, not a route |
| `geo` reads the host's country header | [V code] `x-vercel-ip-country`. [V outside] `/api/geo` answers with a two-letter country and `cache-control: private, no-store` |
| Environment names: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `INDEXNOW_KEY` at run time; `VERCEL`, `VERCEL_GIT_COMMIT_SHA` at build time | [V code] and incomplete: the build also reads `VERCEL_ENV`, `CI`, `HOCKIA_ASSETS_TOKEN`, the three Sentry upload variables and about a dozen `VITE_*` values (section 7.2) |
| 27 rewrites, 3 redirects, 13 header rules | [V code] counted in `client/vercel.json` |
| Hosts: bare domain, `www`, `app`, `staging` | [V outside, console] bare domain and `app` serve the app; `www` answers 301 to the bare domain (set in the host's domain settings, not in `vercel.json`); `staging` is tied to the `staging` branch. An older brand domain is also attached as a redirect but no longer resolves in public DNS [V outside], so it is out of scope |
| Builds publish on push to `main` and `staging`, one project | [V console] one project, production from `main`, `staging` as a branch domain |
| Nameservers at the registrar's DNS | [V outside] |
| Mail records seen from outside | [V outside] and incomplete: one more record exists that the brief does not list (section 8) |
| Stage 0: a 404 under `/assets/` must not be cached | [V outside] a missing asset answers 404 `text/plain` with `max-age=0`; the catch-all rewrite excludes `assets/`. The new host must keep both. **Since the rule reached `staging` this no longer holds: its 404 answers `max-age=3600` [V measured 2026-12-24].** The Worker does the same, because it reads the same rule. Open for engineering: whether a missing file should stay uncached |

## 3. Findings the brief does not have

1. **Headless browser at build time.** [V code] `npm run build` ends with
   `scripts/prerender-landing.mjs`, which starts Chromium (Playwright, with a
   bundled fallback) to paint the home page and three public pages. If the
   browser cannot start, the script ships the plain shell and the build still
   passes. On a new build machine that failure would be silent, so stage 1
   must check that the published home page is the painted one.
2. **Private font download at build time.** [V code]
   `scripts/fetch-fonts.mjs` needs `HOCKIA_ASSETS_TOKEN` and fails a
   production build without it only when `VERCEL_ENV === 'production'`. On
   another host that guard would not fire, and a production build could ship
   without the brand font. The guard has to become host-neutral.
3. **The functions' answers are cached by the current host.** [V code,
   outside] they send `s-maxage` values; the live answer for `/opportunities`
   comes back with the shared-cache part already consumed. On Cloudflare a
   Worker's own answer is not stored unless the Worker stores it (section
   6.3). Without that, every crawler visit becomes one function call plus two
   to seven calls to the database provider.
4. **Per-visitor rate limit behind the functions.** [V code] the public
   opportunities function limits calls per IP, and the page functions pass
   the visitor's IP on in `x-forwarded-for`. If the new host does not let the
   function pass that header, all visitors count as one address and crawlers
   could be answered 503 (section 6.2).
5. **The functions fetch their own site.** [V code] five functions fetch
   `/app.html` or `/site/*.html` from their own origin and trust
   `x-forwarded-host`. On Cloudflare they must read those files through the
   assets binding instead.
6. **`/app.html` must be served at exactly that address.** [V code] the
   service worker precaches `/app.html` and uses it for every navigation.
   Cloudflare's default HTML handling redirects `.html` addresses (section
   6.1). A redirect there breaks every installed web app.
7. **Strict-Transport-Security is added by the current host** [V outside],
   not by `vercel.json`. It has to be added explicitly on the new host.
8. **`www` to bare-domain redirect** lives in the current host's domain
   settings [V console] and needs its own rule on the new host.
9. **The edge functions of the database provider allow origins by name.**
   [V code] `supabase/functions/_shared/cors.ts` lists the real hosts and the
   current host's preview addresses. A Cloudflare test address is not in that
   list, so most of the signed-in app would fail there until it is added (on
   staging only).
10. **No DNSSEC today** [V outside: no DS record], so the nameserver change
    has no signing step to get wrong.
11. **The privacy policy names the current host as a provider.** [V code]
    `client/src/pages/PrivacyPolicy.tsx`. That text belongs to the Legal work
    in progress; it must change on the day of the cut-over, not before.
12. **A required check comes from the current host.** [V code]
    `operations.md` lists the host's preview check among the checks of a
    release. It disappears when the GitHub integration is disconnected.

## 4. Translation tables

How a request is answered on the new host, in order: (1) a file that exists
in the build output is served directly and costs nothing; (2) anything else
goes to the Worker's router; (3) the router's last rule serves `/app.html`
for any path not under `/assets/`, and 404 for a missing asset.

"Automatic" means rule (1) already does it. "Router" means the Worker
answers it. Cloudflare's `_redirects` file cannot express these rules (no
patterns with character classes, and it does not apply to Worker answers)
[V docs], so all pattern rules are applied by the Worker.

As built (2026-12-24): the Worker does not carry a second, hand-written copy
of the rules. `client/worker/index.ts` imports `client/vercel.json` and
`client/worker/vercelRules.ts` turns its redirects, rewrites and header rules
into matchers, so both hosts read one file while both exist and a rule added
for one cannot be forgotten on the other. `client/src/__tests__/cloudflareWorker.test.ts`
replays every row of this section and fails when a rule uses a pattern the
Worker cannot read.

### 4.1 Rewrites (27)

| # | Today | On Cloudflare |
|---|---|---|
| 1 | `/robots.txt` to itself | Automatic. The rule only shields the file from the catch-all |
| 2 | `/manifest.json` to itself | Automatic |
| 3 | `/llms.txt` to itself | Automatic |
| 4 | `/api/sitemap.xml` to the sitemap function on the database provider | Router: the Worker fetches that address and returns the answer with its content type and cache header |
| 5 | `/opportunities/:id` (UUID) to `opportunity-page?id=` | Router, same UUID pattern |
| 6 | `/opportunities/in/:slug` to `opportunities-country?country=` | Router, same pattern |
| 7 | `/opportunities/:word` except `applications` and `new` to `opportunities-country?word=` | Router, same pattern and the same two exceptions |
| 8 | `/opportunities` to `page-head?path=/opportunities` | Router |
| 9 | `/community` to `page-head` | Router |
| 10 | `/world` to `page-head` | Router |
| 11 | `/world/clubs/:id` (UUID) to `world-page?club=` | Router |
| 12 | `/world/:slug` to `world-page?country=` | Router |
| 13 | `/marketplace` to `page-head` | Router |
| 14 | `/developers` to `page-head` | Router |
| 15 | `/about` to `page-head` | Router |
| 16 | `/faq` to `page-head` | Router |
| 17 | `/es/about` to `page-head` | Router |
| 18 | `/es/faq` to `page-head` | Router |
| 19 | `/es/developers` to `page-head` | Router |
| 20 | `/terms` to `page-head` | Router |
| 21 | `/privacy-policy` to `page-head` | Router |
| 22 | `/signup` to `page-head` | Router |
| 23 | `/signup/email` to `page-head` | Router |
| 24 | `/signin` to `page-head` | Router |
| 25 | `/juniors-waitlist` to `page-head` | Router |
| 26 | `/<32 hex>.txt` to `indexnow-key?key=` | Router, same pattern |
| 27 | Everything not under `assets/` to `/app.html` | Router's last rule, reading `/app.html` through the assets binding. A missing file under `/assets/` answers 404 `text/plain`, never the shell |

The direct addresses `/api/geo`, `/api/opportunity-page` and the other four
exist today because the host maps the `api` folder. The router keeps
`/api/geo` (the native apps call it) and `/api/sitemap.xml`. The other five
are only reached through the rewrites; keeping their `/api/...` addresses is
optional and the plan keeps them so that nothing observable changes.

### 4.2 Redirects (3, plus one from the host settings)

| Today | On Cloudflare |
|---|---|
| `/sitemap.xml` to `/api/sitemap.xml`, 301 | Router, 301 |
| `/brands/playr` to `/brands/hockia`, 301 | Router, 301 |
| `/brands/playr/*` to `/brands/hockia/*`, 301 | Router, 301 |
| `www` host to the bare domain, 301 (host settings) | Router, by host name, 301 with path and query kept. [U] whether the current redirect keeps the path: check with one request before writing the rule |

### 4.3 Headers (13)

Cloudflare's `_headers` file applies only to files served directly, not to
the Worker's answers [V docs]. So the Worker reads the header rules from
`vercel.json` for its own answers, and `client/public/_headers` (committed,
copied into the build) carries the rules that are about files. A unit test
fails when the two disagree or when a new header rule in `vercel.json` is in
neither place. The file allows 100 rules and 2,000 characters per line
[V docs]; the longest line today, the content security policy, is 1,693
characters with its header name [V code], so it fits with little room to
grow.

One header is not in `vercel.json` because the current host adds it by
itself: `Access-Control-Allow-Origin: *` on every file it serves (not on
function answers, redirects or a missing file) [V measured 2026-12-24]. The
Worker and `_headers` reproduce it, so nothing that reads a file from another
origin changes.

| # | Today | On Cloudflare |
|---|---|---|
| 1 | `/robots.txt`: `Content-Type: text/plain` | `_headers`. [U] the default type for `.txt` is probably already right; compare in stage 1 |
| 2 | `/llms.txt`: `text/plain; charset=utf-8` | `_headers` |
| 3 | `/.well-known/apple-app-site-association`: `application/json` | `_headers`. The file has no extension, so this rule is required. [U] that dot folders are uploaded at all: first check of stage 1 |
| 4 | `/.well-known/assetlinks.json`: `application/json` | `_headers` |
| 5 | Any path on the staging host: `X-Robots-Tag: noindex, nofollow` | The staging Worker adds it to every answer, and its `_headers` carries it for `/*`. The same applies to the Cloudflare test addresses of stages 1 and 3 |
| 6 | Private app paths (`/admin`, `/dashboard`, `/settings` and 19 more, with sub-paths): noindex | Router (these paths are answered by the catch-all, so they are Worker answers) |
| 7 | `/site/*`: noindex | `_headers` (these are files) |
| 8 | `/(l\|invite\|investors)/*`: noindex | Router |
| 9 | `/(members\|players\|brands)/id/*`: noindex | Router |
| 10 | `/opportunities/(applications\|new)`: noindex | Router |
| 11 | `/opportunities/:id/applicants`: noindex | Router |
| 12 | `/signup/email`: noindex | Router |
| 13 | Every path: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy` | `_headers` for `/*` and the router for its own answers, same values. The policy text does not change |
| stage 0 | `/assets/*`: browser cache, released by the engineering lead as one hour (`public, max-age=3600`, release v2026.12.24, in review on 2026-12-24); `_headers` carries the same value and a test keeps them equal | `_headers` for `/assets/*`. Not applied to the 404 |
| host | `Strict-Transport-Security: max-age=63072000` (added by the current host) | `_headers` and router, same value. Not the zone-level switch, which would also cover other subdomains |
| host | Files: `Cache-Control: public, max-age=0, must-revalidate` | Same default on Cloudflare [V docs], so `sw.js`, `app.html` and `index.html` keep being revalidated |

## 5. Cloudflare today: product choice and limits

### 5.1 Workers with static assets, not Pages

- Cloudflare's own Pages documentation now says to start new static sites and
  full-stack applications on Workers and links a migration guide [V docs].
- A Worker's custom domain needs an active Cloudflare zone for that domain,
  and cannot be created on a hostname that already has a CNAME record
  [V docs]. Pages is the only one of the two that accepts a subdomain through
  a CNAME at an outside DNS provider [V docs].
- So the brief's question "can staging move with a CNAME and no nameserver
  change?" has two answers: **yes on Pages, no on Workers**.

Recommendation: Workers, and accept that the staging hostname moves after the
DNS stage. Reasons: building staging on Pages would test a different product
from the one production will run on, with different routing and header
rules, which defeats the purpose of staging. The cost is that staging's
requests stay on the current host a few days longer. Stage 4 does not depend
on any code, so it can start as soon as the founder has the DNS export, in
parallel with stage 1.

### 5.2 Limits (read 2026-12-24)

| What | Free plan | Paid plan | Label |
|---|---|---|---|
| Requests for files (static assets) | Free, unlimited | Free, unlimited | [V docs] |
| Requests that run the Worker (function calls) | 100,000 a day, reset at 00:00 UTC; past it those requests answer 429 | 10 million a month included, then billed per million | [V docs] |
| CPU time per call | 10 ms | 30 million ms a month included | [V docs] |
| Files per version | 20,000 | 100,000 | [V docs] |
| Size of one file | 25 MiB | 25 MiB | [V docs] |
| `_headers` | 100 rules, 2,000 characters a line | same | [V docs] |
| Builds from GitHub | 3,000 minutes a month, 1 at a time, 20 minutes each | 6,000 minutes included, 6 at a time, 20 minutes each | [V docs] |

- Which plan the account is on decides which column applies. [U] The founder
  confirms it in the Cloudflare console before stage 1.
- What will count as a function call: page loads of the routes in section 4
  by browsers without the installed service worker, every crawler visit,
  `/api/geo`, the sitemap, and the home page (see 6.1). Files (scripts,
  styles, images, fonts, `sw.js`, `app.html` read by the service worker) do
  not count. [U] the real number; stage 2 measures it for a week on staging
  and stage 3 estimates production from the current host's request log.
- **Do not turn on the "Workers Cache" feature.** It would make every file
  request billable at the function-call rate [V docs]. Section 6.3 uses the
  older Cache API instead.
- A normal build takes about 40 seconds today [V code: `operations.md`]. Both
  branches building on every push stays far inside the build minutes. [U] the
  build time on Cloudflare's machine.

## 6. Target design

One Worker per environment, each with: the build output as static assets, an
entry file with the router of section 4, and the six existing handlers called
through a thin adapter. The handlers' logic and the `src/lib/seo` code they
share with the app do not change.

### 6.1 Static asset settings

- `html_handling: "none"`. With the default, a request for `/app.html` is
  answered with a 307 to `/app` [V docs]; with `"none"` it is served at
  exactly that address [V docs]. This is what keeps installed web apps
  working.
- `not_found_handling: "none"`, so every miss reaches the router. Cloudflare's
  single-page-app option always answers with `/index.html` [V docs], which
  here is the prerendered home page, not the shell.
- With these two settings, `/` itself is probably not matched as a file and
  goes to the router, which then serves `index.html` [U: the documentation's
  table does not state the `/` case; stage 1 checks it]. That makes each home
  visit one function call, which the limits allow.
- No `run_worker_first`: files are always tried first, so they stay free.

### 6.2 What each function needs from the host

| Function | Needs today | On Cloudflare | Label |
|---|---|---|---|
| `geo` | `x-vercel-ip-country` | `request.cf.country`, same two-letter codes, on all plans. It can be `XX` (unknown) or `T1` (Tor); the existing check already turns both into "no country" | [V docs, code] |
| `indexnow-key` | `process.env.INDEXNOW_KEY` | A runtime variable of the Worker. `process.env` is filled from the Worker's variables and secrets for compatibility dates from 2025-04-01 | [V docs] |
| the four page functions | `process.env.VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` | Same two names as **runtime** variables of the Worker. They are also **build** variables; the two lists are separate in Cloudflare and both must be filled | [V docs] |
| the four page functions | fetch of `/app.html` or `/site/*.html` from their own origin | Read through the assets binding (`env.ASSETS.fetch`) | [V docs] |
| the four page functions | `x-forwarded-host` for the site address | `new URL(request.url).host` | [V code] |
| the four page functions | visitor IP from `x-forwarded-for` / `x-real-ip`, passed on as `x-forwarded-for` | Read `CF-Connecting-IP` [V docs]. **[U] whether a Worker may send `x-forwarded-for` to an outside origin**: the documentation has no rule. Stage 1 checks on staging that two visitors are counted as two. If the header is dropped, the fix is on the database provider's function (read another header), which is the engineering lead's file |
| all | shared cache of answers (`s-maxage`, `stale-while-revalidate`) | Section 6.3 | [V docs] |

### 6.3 Caching the functions' answers

Today the host stores the page functions' answers for 1 to 10 minutes. On
Cloudflare the router does it with the Cache API, keyed by host and path,
for the same durations, for GET requests only, and never for `/api/geo`.
The Cache API works only on real hostnames and does nothing on a
`*.workers.dev` address [V docs], so caching can first be checked when the
staging hostname moves (stage 2). `stale-while-revalidate` is not available
this way [V docs]; a stale answer is simply fetched again. Until stage 2
measures it, the cache is treated as [U] and the function-call estimate
assumes no cache.

### 6.4 Zone settings to fix before any hostname is served by Cloudflare

A new zone has defaults that can change what browsers and crawlers get.
Set and record each one in stage 4, before stage 2 uses the zone:

- Browser Cache TTL: default 4 hours, and it overrides shorter
  `Cache-Control` values [V docs]. Set to "respect existing headers". A
  4-hour browser cache on `sw.js` or `app.html` would delay every release.
  [U] whether it applies to a Worker's files at all; stage 2 reads the
  header of `sw.js` on the staging hostname.
- AI crawler blocking and managed `robots.txt`: the documentation is not
  consistent about the default for new zones [U]. The site wants AI crawlers
  (`llms.txt`). Check both switches in the console and leave them off.
- Bot Fight Mode, email address obfuscation, Rocket Loader: defaults not
  documented [U]. All off: the first can block the native apps' call to
  `/api/geo`, Apple's and Google's fetch of the app association files and
  search crawlers; the other two rewrite HTML and break the content security
  policy.
- The zone-level HSTS switch stays off (section 4.3).
- Every mail and verification record is "DNS only", never proxied.

## 7. Build and publish

### 7.1 GitHub integration

- Two Workers connected to the same repository through Cloudflare's GitHub
  app, root directory `client/`, one with production branch `staging`, the
  other with `main` [V docs: supported; the per-Worker branch setting is
  documented, a two-branch example on one repository is not spelled out, so
  [U] until done once].
- Builds for other branches (previews) stay off. Pull-request previews are a
  later decision, not part of the move.
- Each build posts a check on the commit in GitHub [V docs].
- During stages 1 to 5 both hosts build every push. That is expected.
- Build machine: Ubuntu 24.04, Node 22 available and pinned with a version
  file [V docs]. The current host builds on Node 22 [V console].

### 7.2 Variables (names only)

Build variables, per environment: `VITE_SUPABASE_URL`,
`VITE_SUPABASE_ANON_KEY`, `VITE_ENVIRONMENT`, `VITE_SENTRY_DSN`,
`VITE_VAPID_PUBLIC_KEY`, `VITE_GA_MEASUREMENT_ID`, `VITE_POSTHOG_KEY`,
`VITE_POSTHOG_HOST`, `VITE_TURNSTILE_SITE_KEY`, `VITE_GOOGLE_PLACES_API_KEY`,
`VITE_ENABLE_FACEBOOK_LOGIN`, `VITE_ENABLE_APP_RATING`,
`VITE_ENABLE_AI_OPINION`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`,
`SENTRY_PROJECT`, `HOCKIA_ASSETS_TOKEN` [V code: every name the client and
the build scripts read].

Runtime variables of each Worker: `VITE_SUPABASE_URL`,
`VITE_SUPABASE_ANON_KEY`, `INDEXNOW_KEY` (production only).

[U] This list comes from the code. The list of names set in the current
host's project is the reference; the founder (or this session, names only,
never values) compares the two before stage 1 and stage 3. Values are typed
into Cloudflare by the founder or copied by them; they never pass through a
session or the repository.

### 7.3 The headless browser

[U] Cloudflare's build machine has no documented support for a headless
browser, and its package list lacks most of the libraries Chromium needs
[V docs]. The build script's second path uses a Chromium build that ships its
own libraries, written for exactly this kind of machine [V code], so it may
work. Stage 1's first build answers it. If it does not work, the fallback is
to build in GitHub Actions, where the browser already runs in CI [V code],
and upload the result with Cloudflare's command-line tool. That costs GitHub
Actions minutes on every push to two branches, which the runbook already
treats as scarce, so it needs the engineering lead's agreement.

### 7.4 Sentry release names and source maps

- Today: `client/src/lib/sentryRelease.ts` names a web build `web@<commit>`
  when `VERCEL=1` or `VERCEL_GIT_COMMIT_SHA` is set, and the same string is
  used for the upload and at run time [V code].
- Cloudflare's builds set `CI=true`, `WORKERS_CI=1`, `WORKERS_CI_COMMIT_SHA`
  and `WORKERS_CI_BRANCH` [V docs]. Sentry's plugin does not detect them by
  itself [V docs], which does not matter here because the build passes the
  release name explicitly.
- Change needed (small, in stage 1): `buildSentryRelease` and
  `vite.config.ts` accept the Cloudflare variables as well as the current
  ones, so both hosts produce `web@<commit>` for the same commit. The native
  bundle's `native@<commit>` is untouched. The same commit variable feeds the
  version shown in feedback reports.
- Source maps: uploaded by the plugin during the build when the three Sentry
  variables are present, then deleted from the output [V code]. Nothing
  host-specific. Check in stage 2: an error thrown on staging shows readable
  code under release `web@<commit>`.
- Same pattern for the font guard: "production" is decided by a neutral
  variable set in each Worker's build settings, with the current host's
  variable still honoured.
- `vite.config.ts` and the two build scripts are outside the files this
  session owns (`vercel.json`, `client/api`). The engineering lead agrees
  before they are touched.

## 8. DNS records that must exist after the zone moves

The zone today is at the registrar's DNS, without DNSSEC [V outside]. A zone
transfer is refused from outside [V outside], and records with names that
cannot be guessed (for example DKIM selectors) are invisible. **The
registrar's export is the only complete source.** Cloudflare's automatic
scan is documented as not guaranteed to find everything [V docs].

| Name | Type | Points to / contains | Source | Proxy |
|---|---|---|---|---|
| bare domain | A | current host's address | seen from outside | DNS only until stage 5 |
| `www` | CNAME | current host | seen from outside | DNS only until stage 5 |
| `app` | CNAME | current host | seen from outside | DNS only until stage 5 |
| `staging` | CNAME | current host | seen from outside | DNS only until stage 2 |
| bare domain | MX (5 records) | Google mail servers, priorities 1, 5, 5, 10, 10 | seen from outside | never |
| bare domain | TXT | SPF line, which includes Google and a helper name under `_spfm` | seen from outside | never |
| a helper name under `_spfm` | TXT | second SPF line that the first one includes. **Not in the brief.** If it is missing, SPF for the mailbox fails | seen from outside | never |
| bare domain | TXT (2) | two Google site verifications | seen from outside | never |
| `_dmarc` | TXT | DMARC policy (quarantine) | seen from outside | never |
| `send` | MX | bounce host of the email sending service | seen from outside | never |
| `send` | TXT | SPF of the email sending service | seen from outside | never |
| `resend._domainkey` | TXT | signing key of the email sending service | seen from outside | never |
| `_domainconnect` | CNAME | the registrar's own helper | seen from outside | not needed after the move |
| Google mail signing key (a `._domainkey` name) | TXT | the mailbox's DKIM key. The usual name does not answer, so either it has another name or it was never set | **needs the founder's GoDaddy export** | never |
| Any other subdomain, forwarding or verification record | any | unknown | **needs the founder's GoDaddy export** | decided per record |
| CAA | none today | none needed | seen from outside | |

Not DNS, but tied to the domain and to these records: the domain's
registration with Apple for private email relay (it relies on the SPF
records above staying identical), the two Google verifications, and the
`TXT` records the email sending service checks. None of them needs a change
if every record is copied exactly.

Timing facts [V outside]: the registry keeps the nameserver answer for 48
hours and the current records have a one-hour lifetime. So after the
nameserver change both DNS providers answer for up to two days, and going
back takes up to two days too. During that window the two zones must be
identical and nobody edits either.

If the registrar's export shows no Google mail signing key at all, that is
told to the founder and the engineering lead before stage 4 and fixed as its
own piece of work. Otherwise the "DKIM passes" check for team mail in stage
4 fails for a reason that has nothing to do with the move (design review,
2026-12-24).

## 9. Stages

**Calendar rule (design review, 2026-12-24).** No nameserver change (4b) and
no production cut-over (5) between 24 December and 2 January, nor on a
Friday, Saturday or Sunday: going back can take two days and the founder has
to be reachable throughout. If the current host stops the site before then,
that is a separate emergency and the founder's decision, not a reason to
bring these steps forward on their own.

**Pages added while the move is in progress.** A public page that lands on
the current host during the move (first known case: `/delete-account`, linked
from a store listing, so it must open without a sign-in and with its own page
title on both hosts) gets a row in `client/scripts/compare-hosts.mjs` and in
the brief list in the same change. Its routing needs nothing extra on the new
host, because the Worker reads the same `vercel.json`.

Stage 0 is the engineering lead's and is not planned here. Its `/assets/*`
cache rule is carried into the new host's header table (section 4.3).

Order: 1, then 4 as soon as the export exists (it can overlap 1), then 2,
3 and 5. Stage 2 is split: 2a needs no DNS, 2b needs stage 4.

Every stage is checked against the brief's list. "Brief list" below means:
the eleven page kinds; link previews and titles; sign-in by Google, Apple,
Facebook and email; email links (confirm, sign-in link, reset password) on
the web and with the apps installed; the two app association files with the
right type and no redirect; the installed web app (one update prompt, nobody
signed out, no blank screen); robots, `llms.txt`, sitemap, IndexNow key,
noindex pages, security headers; `/api/geo`; Sentry release; the admin
portal; measured speed. Design reviews stages 1, 2, 3 and 5 on phone and
desktop, in English and Spanish.

### Stage 1. The staging build on a Cloudflare address

**What changes.** In the repository, on a branch with a pull request to
`staging`: the Worker entry and router, the adapter for the six functions,
the shared header table and the generated `_headers`, the Cloudflare
configuration file, the two host-neutral build changes (7.4), unit tests
that replay every row of section 4, and a comparison script that requests a
fixed list of addresses on two hosts and reports every difference in status,
redirect target, headers and page head. `vercel.json` and the current
functions keep working unchanged; both hosts build from the same commit.
In Cloudflare: one new Worker for staging on a `workers.dev` address,
connected to the `staging` branch, with staging's variables. Nothing in DNS.

For the signed-in checks to work on that address, three allow-lists on
**staging only** need the test address: the database provider's sign-in
redirect addresses, the origin list of its edge functions (a one-line code
change in `supabase/functions/_shared/cors.ts`, the engineering lead's
file), and the allowed hostnames of the bot-check widget and the maps key.
Without them stage 1 can only compare public pages, and sign-in is first
tested in stage 2b.

**The founder does.** In the Cloudflare console: confirm the plan (5.2),
approve the GitHub app for this one repository, and type the secret
variables. In the database provider's console (staging project): add the
test address to the redirect list. Or authorise this session, in this
session, to do the non-secret parts.

**How it is checked.** First the three unknowns that decide the design: the
headless browser (painted home page present), the `.well-known` files
(served, right type, no redirect), and `/app.html` (200, no redirect). Then
the comparison script against the staging hostname, then the brief list by
hand. Not checkable yet: function caching and the service worker hand-over
(both need the real hostname).

**Way back.** Nothing to go back from: no member-facing host changes. Delete
the Worker (one minute) and close the pull request.

**What members could notice.** Nothing. The test address answers noindex.

**Effort.** Two to three working days for this session, about half a day of
review by the engineering lead and design, 20 to 30 minutes for the founder.

**Status, 2026-12-24.** The repository part is written and runs on a
developer machine (`npx wrangler dev`, nothing published): Worker and rule
reader, the function adapter, `_headers`, `client/wrangler.jsonc`, the unit
tests and `client/scripts/compare-hosts.mjs`. Measured locally against the
staging hostname over 42 addresses: same status, redirect target and headers
everywhere, except (a) the noindex header, which depends on the hostname and
is covered by unit tests, (b) `sw.js` and `push-sw.js` answer
`text/javascript` where the current host says `application/javascript`
(both are valid for a service worker), (c) the `/sitemap.xml` redirect now
carries the security headers and no body. Locally `/app.html`, `/` and the
`.well-known` files answer 200 with the right type and no redirect, and the
headless browser paints the pages; the same three checks still have to pass
on Cloudflare's own build machine and network [U]. Not done yet: the two
host-neutral build changes (7.4), which touch files of the engineering lead,
and everything in a console.

**First build on Cloudflare, 2026-12-24.** With the founder's yes, a staging
test Worker was created from the dashboard, connected to this repository
only, building this branch (to be switched to `staging` after the merge),
with three public build variables and two public runtime variables, no
secret. Previews for other branches are off. Measured on the `workers.dev`
address against the staging hostname over 43 addresses:

- [V] Status, redirect target and every compared header are the same on all
  addresses, apart from the three known differences above. The test address
  answers noindex everywhere.
- [V] `/app.html`, `/` and the three `.well-known` files answer 200 with the
  right type and no redirect. The dot folder is uploaded.
- [V] The page functions reach the database (`/opportunities`, `/world`,
  `/world/argentina` redirecting to `/world/ar`), `/api/geo` returns the
  visitor's country, and function answers are stored (second request is a
  cache hit).
- [V] **The headless browser does not start on Cloudflare's build machine.**
  Both ways the script knows (Playwright's browser and the bundled fallback)
  close at launch, so the build keeps the plain shell: the home page is 8 KB
  instead of 36 KB and the painted `/site/*.html` pages are missing. The
  build still succeeds, which is why this must be checked by size, not by the
  build's colour. This settles the unknown in 7.3: the painted pages cannot
  be built there as the script stands.
- [V] Without the fonts token the build has no licensed fonts, and a font
  address answers the app shell. Expected for a build with no secret; the
  token is the founder's to type.
- [V] The build machine used Node 24, not the 22 the current host uses. Pin
  it (a `.node-version` file or a build variable) before stage 2.

**Decision, 2026-12-24 (founder): build in the repository's CI and publish
the finished folder to Cloudflare.** `.github/workflows/cloudflare-staging.yml`
does it for the staging Worker: Node 22 (the version the current host uses),
the same browser install the E2E jobs use, the staging build variables, then
a check that refuses to publish when the home page or a painted page is
missing, when the licensed fonts are missing, or when `app.html`, `_headers`
or a `.well-known` file is missing, and only then `wrangler deploy`. The
build never fails on its own when painting fails, so this check is what
keeps an unpainted site from going out.

The workflow does nothing, and stays green, until three repository secrets
exist. They are the founder's to create and type:

- `CLOUDFLARE_API_TOKEN`: a Cloudflare token limited to editing Workers
  scripts on the one account. It cannot touch DNS, domains or billing.
- `CLOUDFLARE_ACCOUNT_ID`: the account's id. Not a secret by nature, kept as
  one because this repository is public.
- `HOCKIA_ASSETS_TOKEN`: the read-only token for the private fonts
  repository, the same kind the current host already holds.

**Build variables, compared 2026-12-24 (design's finding: the Facebook
button was missing on the test address).** The current host's list of
variable names could not be read (the connector is refused, and no command
line is signed in), so the comparison was made on what each build actually
published: every script chunk of staging, production and the test address
was downloaded and searched for the shape of each public value.

| Variable | In the current host's build | In the first test build | Without it |
|---|---|---|---|
| `VITE_SENTRY_DSN` | yes [V] | no | no error reports |
| `VITE_GOOGLE_PLACES_API_KEY` | yes [V] | no | address search does not load |
| `VITE_VAPID_PUBLIC_KEY` | yes [V] | no | web push cannot subscribe |
| `VITE_ENABLE_FACEBOOK_LOGIN` | staging: yes [V, button shown] | no | no Facebook button on staging |
| `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST`, `VITE_GA_MEASUREMENT_ID`, `VITE_TURNSTILE_SITE_KEY` | present | present | the code has a default, so nothing breaks |
| `VITE_ENABLE_APP_RATING` | not set [V] | not set | on unless set to `false` |
| `VITE_ENABLE_AI_OPINION` | `true` [V] | not set | AI opinion panel hidden |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | not visible in a build [U] | not set | no source maps uploaded |

**Correction, same day.** The published scripts embed the build's whole list
of public variables, so the names can be read exactly [V], for staging and
production alike. Besides the host's own `VITE_VERCEL_*` names, both carry
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SENTRY_DSN`,
`VITE_SENTRY_RELEASE`, `VITE_GOOGLE_PLACES_API_KEY`, `VITE_VAPID_PUBLIC_KEY`,
`VITE_GA_MEASUREMENT_ID`, `VITE_PUBLIC_SITE_URL` and
`VITE_ENABLE_AI_OPINION` (`true`); staging adds
`VITE_ENABLE_FACEBOOK_LOGIN` (`true`). Neither sets `VITE_ENVIRONMENT`,
`VITE_ENABLE_APP_RATING`, `VITE_POSTHOG_*` or `VITE_TURNSTILE_SITE_KEY`, so
the list in 7.2 was wider than what is really set, and the first test build
was wrong to set `VITE_ENVIRONMENT` (it would show the staging QA reset
card, which staging itself does not show).

With the founder's yes, the staging values were copied from staging's own
published scripts into repository variables named `STAGING_VITE_…` (they
are public by nature; none is a secret). The workflow passes them to the
build, does not set `VITE_ENVIRONMENT`, and refuses to publish while one of
the four whose absence is silent is missing. Still not visible from a
build [U]: `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` (source map
upload) and the `VITE_SENTRY_RELEASE` naming, which belongs to the
host-neutral build change in 7.4. Before stage 2 the same reading is
repeated for production.

Once the first CI publish is verified, Cloudflare's own build of the Worker
is disconnected in the dashboard, so two builders never publish the same
push. Production (stage 2 onward) gets the same workflow with its own
trigger and `--env production`; it is not written yet.

**First publish from CI, verified 2026-12-24.** The three secrets are stored
and the workflow built and published the staging Worker. Measured on the test
address against the staging hostname:

- [V] The home page (English and Spanish), `/about`, `/faq` and
  `/developers` arrive painted, at staging's size give or take the build
  names. The licensed fonts are served as `font/woff2`.
- [V] Both builds embed the same public variable names (the current host's
  own `VITE_VERCEL_*` aside). The Facebook button shows on `/signin`.
- [V] In a clean Chromium the service worker reaches `activated` on both
  hosts.
- [V] Remaining header differences: the service worker files'
  `text/javascript` type, the headers on the `/sitemap.xml` redirect, a
  missing `/assets/` file (the current host caches that 404 for an hour, and
  so does the Worker once it is built with the rule), and `/site/*` carries its noindex twice. None changes what
  a visitor or a crawler gets.
- Not checked: anything signed in (the test address is not in staging's
  allow-lists), email links, an installed app updating, and speed.

Cloudflare's own build of the Worker is turned off in its settings, so only
CI publishes.

**Design review, 2026-12-24: passes signed out** (16 pages, phone and
desktop, English and Spanish, Chrome only), with one fix: Cloudflare sent
HTML, `robots.txt`, the manifest and `assetlinks.json` without
`; charset=utf-8`, and the painted home page declares its charset after the
first 1024 bytes. The Worker and `_headers` now name it, the service worker
files get the current host's type, and `compare-hosts.mjs`, which used to
ignore the charset, reports it. [V] in a local run of Cloudflare's runtime:
15 file and page types equal to staging. To confirm on the test address
after the next publish.

Still open before stage 2: Safari and Firefox, `/delete-account` and the new
policy on the test address (they need the `main` to `staging` sync and a new
publish), and everything signed in.

### Stage 4. The DNS zone moves to Cloudflare, still pointing at the current host

Listed here because it runs before 2b.

**What changes.** 4a: the zone is created in Cloudflare from the registrar's
export, every record "DNS only", web records still pointing at the current
host. The zone is pending and answers nobody [V docs]. The zone settings of
6.4 are set. 4b: the nameservers are changed at the registrar. From then on
Cloudflare answers DNS with the same records. No web or mail traffic changes
path.

**The founder does.** At the registrar: export the zone file and hand it to
this session; confirm DNSSEC is off; later, type the two Cloudflare
nameservers. In Cloudflare: add the domain (or authorise this session to
prepare the pending zone, which is not visible to anyone). A pending zone on
the free zone plan is deleted after 28 days [V docs], so 4a and 4b happen
within the same two weeks.

**How it is checked.** Before 4b: a script asks both DNS providers for every
record of the export and of section 8 and must report zero differences,
including lifetimes that matter and the "DNS only" state. After 4b, for 48
hours: the same script; mail in both directions (a message to the team
mailbox from an outside account, a reply back, and one sign-up email, one
sign-in link and one password reset from production, each checked for SPF,
DKIM and DMARC pass in the received headers); the four web hosts answer as
before with valid certificates.

**Way back.** Type the registrar's nameservers back. Up to 48 hours to take
full effect, and harmless in the meantime because both zones are identical.
The registrar's zone is not deleted or edited at any point. [U] that the
registrar keeps the old zone after the switch: the export file is the
backup, and the founder confirms the zone is still listed before 4b is
called done.

**What members could notice if it goes wrong.** A missing or wrong mail
record: sign-up confirmations, sign-in links and password resets land in
spam or bounce, and mail to the team mailbox is lost or delayed. A missing
web record: that host stops resolving. These are the worst outcomes of the
whole move, which is why the comparison must be zero differences before 4b.

**Effort.** Half a day of work spread over three days of waiting. Founder: 30
to 45 minutes in two sittings.

### Stage 2. Staging moves to Cloudflare

**What changes.** 2a (after stage 1 merges): the staging Worker publishes
every push to `staging` on its Cloudflare address. 2b (after stage 4): the
`staging` DNS record stops pointing at the current host and the hostname is
attached to the staging Worker; the test address is removed from the three
allow-lists; the Cache API of 6.3 is switched on. From here staging's
requests no longer count on the current host.

2b is the rehearsal of stage 5. It decides the exact cut-over method: either
attach the hostname as a custom domain (the old record must be deleted
first [V docs]; [U] how long the hostname is unanswered or without a
certificate in between) or keep the record, switch it to proxied and attach
the Worker as a route. The one with no measurable gap on staging is the one
written into stage 5.

**The founder does.** One yes for 2b. Nothing in a console if this session is
authorised for the staging record and Worker; otherwise two clicks in
Cloudflare.

**How it is checked.** The full brief list on the staging hostname,
including what stage 1 could not: an installed web app from the old host
gets the update prompt once and stays signed in; the email links open
staging with and without the staging apps; `sw.js` and `app.html` still
answer `max-age=0`; a second request for a function page is served from the
cache; an error shows up in Sentry under `web@<commit>` with readable code;
two visitors are rate-limited separately. Then one week of normal staging
use, during which function calls per day are read from Cloudflare's
analytics and compared with the limits.

**Way back.** Point the `staging` record at the current host again, where
the staging domain stays attached. The record's lifetime is lowered to one
minute the day before, so going back takes minutes. The way back is done
once on purpose during 2b and timed.

**What members could notice.** Nothing. Only the team and testers use
staging. The staging test accounts may see one update prompt.

**Effort.** Half a day, plus the week of measuring. Founder: 10 minutes.

### Stage 3. The production build on a Cloudflare address

**What changes.** A second Worker, connected to `main`, with production's
variables, on a `workers.dev` address answering noindex. No DNS, no
allow-list change in production: this stage compares public behaviour only.
Signing in to production from a test address is deliberately not enabled.

**The founder does.** Types production's secret variables into the second
Worker. Confirms the names against the current host's list (7.2).

**How it is checked.** The comparison script against the live site for every
public address of the brief list (pages, previews, titles, association
files, robots, `llms.txt`, sitemap, IndexNow key, noindex pages, security
headers, redirects), plus the painted home page and the brand font. Speed is
measured on both addresses with the same tool and settings. The current
host's request log for one day is replayed through the router's table on
paper to estimate daily function calls.

**Way back.** Delete the Worker. One minute.

**What members could notice.** Nothing.

**Effort.** Half a day. Founder: 15 to 20 minutes.

### Stage 5. Production cut-over

**What changes.** At a quiet hour, with the founder present: the bare
domain, `www` and `app` are moved to the production Worker by the method
proven in 2b. The privacy policy's provider line changes the same day
(Legal's text). Afterwards: the runbook (`operations.md`) is updated, the
current host's check is removed from the release checklist, and the edge
functions' origin list drops the old preview addresses. The current host
keeps its project, domains and GitHub connection for two weeks and keeps
building `main`, so it stays an exact, current copy.

Before the day: the record lifetimes are lowered to one minute 48 hours
ahead; the current host's certificates are checked to be valid well past the
two weeks (today they run into February and March 2027 [V outside]); no
release is planned for that day or the next; the uptime monitor and the
synthetic check are known to be green.

**The founder does.** Gives the yes in the session at the agreed hour and
stays reachable for an hour. Does the phone checks on their own devices
(installed apps, email links). Any console step that this session is not
authorised for.

**How it is checked.** In the first 15 minutes: the comparison script
against the saved answers of the old host; sign-in by all four methods on
the web; one real sign-up email, sign-in link and password reset opened on
the web and on a phone with the app installed; both association files as
Apple and Google fetch them; `/api/geo` from the web and from a native app;
the admin portal; an installed web app from before the cut-over (one prompt,
still signed in, no blank screen). In the first day: Sentry error rate by
release, function calls and 4xx/5xx in Cloudflare's analytics, the uptime
monitor, Search Console fetch of the sitemap and one page. Design reviews
the list on phone and desktop in both languages.

**Way back.** Undo the method of 2b: the three records point at the current
host again, DNS only. Minutes, because the lifetimes are one minute, and it
does not depend on Cloudflare's Worker being healthy. A broken release of
the Worker alone (not the move) is rolled back inside Cloudflare in seconds,
files and code together [V docs]. After two clean weeks the founder decides
to disconnect the current host; this session does not delete it.

**What members could notice if it goes wrong.** A wrong route or header: a
shared link opens without its preview, or a public page shows the generic
title. A broken association file: links from emails open the browser instead
of the app, on new installs first and for everyone after Apple and Google
refresh their copies. A redirect or a cached copy of the shell or service
worker: installed web apps show a blank screen or stay on an old version. A
build difference between the two hosts: a member mid-session asks for a
script file that the new host does not have; the app's existing recovery
reloads the page once [V code]. A gap during the switch: the site does not
load for the length of the gap. Sign-in itself does not depend on the web
host: the providers return to the database provider's address, and only the
final step lands on the site [V code for the app side; [U] for the hosted
sign-in settings, which are not in the repository].

**Effort.** Two hours on the day, with a day of preparation before it and two
weeks of watching after. Founder: about an hour on the day.

## 10. The riskiest steps, plainly

1. **Mail records (stage 4).** One missed record and sign-up emails or the
   team mailbox fail, and the failure is silent for the sender. Mitigation:
   the registrar's export as the only source, a record-by-record comparison
   with zero differences before the nameservers change, real mail tests in
   both directions after it, and a way back that needs no new record. One
   record that is not in the brief has already been found from outside;
   others with unguessable names can only come from the export.
2. **The installed web app's service worker (stages 2b and 5).** It needs
   `/app.html` and `sw.js` at their exact addresses, never redirected and
   never browser-cached. Cloudflare's defaults break both (HTML handling,
   Browser Cache TTL). Mitigation: both settings fixed and tested on the
   staging hostname with a web app installed from the old host, before
   production.
3. **The function ports (stage 1).** Five things differ under the same code:
   country, visitor IP, environment, the shell fetch and caching. The two
   that can fail quietly are the forwarded visitor IP (crawlers rate-limited
   as one visitor, pages answered 503 and dropped from search) and the
   missing cache (function calls and database calls multiply). Mitigation:
   both are named checks in stages 1 and 2, with the fallbacks written down.
4. **Sign-in callbacks and email links (stages 2b and 5).** The paths
   (`/auth/callback`, `/verify-email`, `/reset-password`, `/email-action`)
   are all answered by the router's last rule, so they depend on that one
   rule and on the association files. Mitigation: the staging rehearsal with
   real emails and installed apps. The hosted sign-in settings and email
   templates are not in the repository and are not changed by this move; a
   session must never push the local configuration to them.
5. **The app association files (stages 1 to 5).** A dot folder, one file
   without extension, fetched by Apple's and Google's servers, which cache
   the answer for days. A wrong content type, a redirect or a bot check
   breaks links into the apps and takes days to heal. Mitigation: first check
   of stage 1, compared byte for byte in every later stage, bot features off
   for the zone.
6. **The build (stage 1).** If the headless browser cannot run and nobody
   notices, the home page loses its painted version; if the font guard does
   not fire, production ships without the brand font. Mitigation: both are
   explicit checks, and the guard becomes host-neutral.
7. **The cut-over gap (stage 5).** Unknown until 2b measures it.

## 11. Decisions the founder will be asked for

One at a time, when each is due, never bundled:

1. Go ahead with stage 1 (now).
2. Workers with the DNS stage before the staging hostname (recommended), or
   Pages so that staging can move with a CNAME first.
3. Who creates things in the Cloudflare console: the founder, or this
   session with the founder typing the secrets.
4. Whether the staging allow-lists get the test address in stage 1, or
   signed-in checks wait for stage 2b.
5. The yes for the nameserver change (4b), for the staging switch (2b) and
   for the cut-over (5), each on its day.
6. If the headless browser does not run on Cloudflare's build machine:
   build in GitHub Actions, or change how the pages are painted.

## 12. Not part of this plan

- Stage 0 (the engineering lead's).
- The takedown, privacy policy, spam, admin portal and sign-up changes in
  progress. This plan touches none of their files; the one line of the
  privacy policy that names the host is Legal's to change on cut-over day.
- Pull-request previews on Cloudflare, removing the current host's project,
  and any change to the other projects in the current host's account.
- The source of the image transformations on the current host's usage page
  (section 2), which this repository does not explain.
