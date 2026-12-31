# Operations

Environments, release runbook, rollback paths, backups, monitoring and known
traps. Verified on 2026-10-02 from `scripts/`, `RELEASE_CHECKLIST.md`,
`docs/ENVIRONMENT_SETUP.md`, `supabase/config.toml`, `ops/uptime-worker/` and
the workflows; practice notes come from the project memory and are marked.

## 1. Environments

| | Production | Staging |
|---|---|---|
| Supabase project ref | `xtertgftujnebubxgqit` | `ivjkdaylalhsteyyclvl` |
| Git branch | `main` | `staging` |
| Web | inhockia.com (Vercel Production, auto-deploy on merge) | staging.inhockia.com / Vercel Preview (auto-deploy on push) |
| Who writes to it | real users, native apps, cron, webhooks | CI (DB tests, E2E smoke), QA, probes |
| Resend | own key + webhook | disabled today (own key + webhook planned) |
| Cloudflare Stream | own account | should be separate; verify `CF_*` secrets differ |

The CLI link is global state: `cat supabase/.temp/project-ref` tells you which
project `db push` and `functions deploy` will hit. Always check before a push.

Local development: `supabase start` (Docker) or point `client/.env.local` at
staging (`docs/ENVIRONMENT_SETUP.md`). Never point local tooling at
production for E2E or writes.

## 2. Release runbook (as practised)

This section is the release runbook. It reconciles the former
`RELEASE_CHECKLIST.md` (2026-02, folded in here on 2026-10-02 and now a
pointer), `docs/ENVIRONMENT_SETUP.md`, and
`scripts/promote-to-production.sh` with the sequence actually followed in
2026-09/10 (project memory).

### 2.1 Before merging

1. Branch parity: `git log --oneline origin/main..origin/staging` shows only
   the intended commits; `origin/staging..origin/main` is empty.
2. CI green on the PR `staging -> main`: Security, Lint & Type Check, Edge
   Function Tests, Unit Tests, Build, Migration Validation, DB Integration
   Tests, E2E Tests, plus the Vercel preview check.
3. Staging verified by the founder (visual approval on the preview for UI
   work; QA agent loop; `[QA]` fixtures kept).
4. If an edge function changed: it is already deployed to staging and
   exercised there.
5. No competing PR into `main` (`gh pr list --state open --base main`), or
   coordinate the order.
6. Review greps over the release's new migration files (each hit must be
   intentional):
   - seed or fixture data: `grep -ril 'INSERT INTO.*test\|is_test_account.*true\|seed' <files>`
   - destructive statements: `grep -Ein 'DROP TABLE|DROP COLUMN|TRUNCATE|DELETE FROM' <files>`
   - policy changes: `grep -l 'security_invoker\|SECURITY DEFINER\|CREATE POLICY\|DROP POLICY' <files>`
     (views must use `security_invoker = true`)
   - staging identifiers in app code: `grep -r 'ivjkdaylalhsteyyclvl' client/src/` must be empty.
7. Environment parity (once per quarter or when something changed): Vercel
   production env vars present (security.md section 6), Supabase Auth
   redirect URLs include `https://www.inhockia.com/**`, and the CSP in
   `client/vercel.json` allows both Supabase projects.

### 2.2 Database

1. **Backup**: confirm the latest Supabase daily backup in the dashboard. For
   a destructive migration, take a manual dump as well (requires Docker for
   `supabase db dump`).
2. **Dry run**: `supabase link --project-ref xtertgftujnebubxgqit` then
   `supabase db push --linked --dry-run --include-all`; the list must contain
   only the expected versions. If the history has drifted, reconcile with
   `supabase migration repair` first (never by editing files already applied).
3. **Push**: `supabase db push --linked --include-all`.
4. **Probes**: run the migration's `supabase/tests/security/*.probe.sql`
   on production through a SQL session; each probe prints PASS/FAIL lines and
   rolls itself back. Fix forward or roll back on any FAIL.
5. **Re-link to staging** so the next habitual command does not hit
   production.

Rules: migrations are applied **only** with `supabase db push --linked`; not
with a dashboard editor and not with an MCP `apply_migration` tool
(decisions/ADR-0001). Bulk `UPDATE` on `profiles` must disable the
`set_profiles_updated_at` trigger first.

### 2.3 Edge functions

**Email images: the web goes first.** Emails load their logos from the website
(`/brand/email/`). An address that does not exist there yet answers 200 with the
web page, so the image is broken in every email already sent. When a function
uses a new image, publish the web first, open the image's address, then deploy
the function. Staging and production alike (2026-12-25, block emails).

Deploy only the functions whose source changed, with the correct gateway
flag:

```sh
supabase functions deploy <name> --project-ref xtertgftujnebubxgqit [--no-verify-jwt]
```

`--no-verify-jwt` is required for functions that verify auth in-handler or
receive third-party calls. **The single source of truth is
`[functions.<name>] verify_jwt` in `supabase/config.toml`** (consolidated
2026-10-02): every function folder has an entry, the per-function
`supabase/functions/<name>/config.toml` files are gone, the deploy scripts
read the root file and refuse an unpinned function, and
`_shared/function-config.test.ts` fails CI when a folder has no entry. The
CLI also reads the root entry on `functions deploy`; passing the flag as well
is harmless and keeps the intent visible in shell history.

Off (`--no-verify-jwt`, 11): `health`, `sitemap`, `nl-search`,
`resend-webhook`, `video-create-upload`, `video-webhook`,
`video-playback-token`, `application-action`, `age-gate`, `video-delete`,
`auth-guard` (added 2026-11-11; not live on production until it is deployed
there).
On (29): everything else, including `delete-account`, `admin-actions`,
`admin-send-campaign`, `admin-send-test-email`, `ga4-funnel`,
`public-opportunities` and `notify-feedback-submitted` (whose removed
per-function files wrongly said `false`).

**Rule**: `supabase/config.toml` must always mirror what is live on
production (verified with the platform's function listing). When they
differ, live is changed to match the file, and only after an explicit
founder OK; never edit the file to paper over a drift you have not
understood.

**Trap**: before the consolidation a plain `supabase functions deploy`
reset an unpinned function to the platform default, which 401'd legitimate
traffic twice (nl-search, resend-webhook). After deploying, confirm the
setting in the dashboard (Edge Functions -> function -> Details) and with a
request from the app.

#### 2.3.1 Follow-up to the 2026-10-02 consolidation

The file was written from the live production values, so **no production
redeploy** results from this change. The only action is a one-off
**staging-only** redeploy to fix the single drift found (`admin-actions` was
`false` on staging, `true` on production):

```sh
supabase functions deploy admin-actions --project-ref ivjkdaylalhsteyyclvl --use-api
```

No flag, so the gateway check comes on. Afterwards confirm with the
function listing that staging `admin-actions` shows `verify_jwt = true` and
that an admin action still works on the staging preview. Delete this
subsection once done.

Shared code lives in `_shared/`; deploying one function bundles the shared
modules it imports, so a `_shared` change needs every dependent function
redeployed.

### 2.4 Web and native

1. Merge the PR `staging -> main` (founder does this). Vercel builds and
   promotes production automatically.
2. Smoke on production: landing, sign-in as a test role, feed, opportunities,
   a message, a profile with media. `curl -sI https://www.inhockia.com`
   returns 200; `/functions/v1/health` returns `healthy`. The full manual
   flow, run on the staging preview before the merge and repeated in part
   after it: landing loads without console errors; signup form validates;
   player and club sign-in reach their dashboards; club posts a role (draft
   then publish) and it appears in the feed; player applies with a note;
   club sets and clears applicant tiers; a profile with highlights and
   references renders; a message between two accounts arrives in real time;
   the same at a 375 px viewport without overflow.
3. Watch Supabase logs and Sentry for 15-30 minutes.
4. Native: the SPA inside the store binaries does not change until a new build
   ships. Before any breaking server change, raise
   `app_version_requirements.min_version` and wait for adoption. Native
   builds use `npm run cap:build` (asserts a production bundle, copies
   `app.html` to `index.html`, syncs iOS and Android); versions live in the
   Xcode project (`MARKETING_VERSION`, `CURRENT_PROJECT_VERSION`) and
   `android/app/build.gradle`. The full native procedure (versions, crash
   reporting, symbols, device checks, Sentry verification) is in
   [native-release.md](native-release.md).

### 2.5 After the release

- Tag (`git tag -a v<YYYY.MM.DD> -m "Release: <summary>"`, push the tag,
  publish a GitHub Release with the summary) and sync branches so
  `origin/main..origin/staging` is empty.
- Record rollback notes for any irreversible migration.
- Update the docs changed by the release (this directory included).

## 3. Rollback paths

| Component | Path | Time |
|---|---|---|
| Web | Vercel dashboard -> Deployments -> Instant Rollback (or `vercel rollback --prod`) | under a minute |
| Edge function | Redeploy the previous source: `git checkout <sha> -- supabase/functions/<name>` then deploy with the right flag; or redeploy a previous version from the dashboard | minutes |
| Migration since 2026-09-26 | Apply `supabase/rollbacks/<version>.down.sql` as a **new forward migration** (copy it into `supabase/migrations/` with a new timestamp, dry-run, push) so the migration history stays linear | 5-10 minutes |
| Older migration | Write a reverse migration by hand (forward fix) | varies |
| Data damage | Supabase point-in-time recovery, or the 2026-08-28 pattern: "Restore to new project" into a temporary copy, read the good values, write them back with the trigger disabled, delete the copy | 30-90 minutes |
| Feature flags | `video_posts_enabled`, `VITE_ENABLE_AI_OPINION`, `LLM_PROVIDER` (unset to return to the default provider) | immediate |
| Sign-in protection switches | `app_settings` rows `auth_rate_limit_enabled`, `auth_turnstile_enforced`: delete the row (or set any value other than `true`) to turn one off; no deploy. The Auth hook is turned off in the dashboard (Authentication > Hooks) | immediate |
| Native | No rollback; ship a new build or raise `min_version` to force an update | days |

## 4. Backups

- Supabase daily physical backups on both projects (**assumption**: retention
  per plan; verify in the dashboard).
- Point-in-time recovery availability depends on the plan (**to verify**).
- A logical dump via `supabase db dump` needs Docker locally; it is optional
  before destructive migrations.
- Storage objects are not covered by database backups; the
  `storage-cleanup` queue deletes orphaned objects after a 7-day grace
  measured from first sighting. Since 2026-12-25 the database decides which
  queued files may go (`storage_cleanup_eligible`): a post's photo is kept
  while the post is live, while an admin takedown of it can still be undone
  (30 days) and while a report about it is open or closed less than 7 days
  ago. A restored post drops its
  queue rows. If that function cannot be read the run deletes nothing, so
  deploy the migration before the function, and on rollback the function
  before the migration.

## 5. Monitoring

| Signal | Where | Notes |
|---|---|---|
| Production health, every 5 min | Cloudflare Worker `hockia-uptime-monitor` (`ops/uptime-worker`) | `GET /functions/v1/health`, then warms `nl-search`, `notify-vacancy`, `notify-application`, `send-push`, `delete-account`, `public-opportunities` with CORS preflights. Email on failure and on recovery via Resend; state in KV; no public URL |
| Key pages and public APIs, every 6 h | same worker | home, `/opportunities`, `public-opportunities`, `sitemap` |
| Browser smoke on production | `.github/workflows/synthetic.yml` (manual) | Playwright `@smoke`, opens a GitHub issue on failure |
| Client errors, traces, replays | Sentry (`@sentry/react`), release tagged with the Vercel SHA or the native version; traces 30 % in production | `isNetworkFailureMessage` and auth-lifecycle filters keep noise down |
| Edge function errors | Sentry via `_shared/sentry.ts` | fire-and-forget envelope |
| Android push taps | By hand, with the app closed: `send-push/fcm-message.ts` must not name a `click_action` | With one the app does not declare, the tap removes the notice and opens nothing (2026-03-23 to the fix of 2026-12-17). `am start` with push extras does not catch this; send a real push. Production has run the fix since 2026-12-17 (`send-push` version 63, ahead of `main`): do not redeploy `send-push` from `main` until a release brings PR 867 there, or the fault returns |
| Database and function logs | Supabase dashboard logs (also via the Supabase MCP) | first stop after a deploy |
| Product funnels | PostHog (consent-gated), GA4, first-party `events` table, founder dashboard at `/admin` | |
| AI spend | Founder alert threshold USD 50 (ruling) | **assumption**: alert configured at the provider; verify |
| Client-side error budget | `lib/errorBudget.ts` (1 % budget, warning at 70 %) | in-app signal only |

Alert recipients are configured in the worker's `ALERT_TO` secret.

## 6. Scheduled work

`pg_cron` jobs (names): `application_expiry_daily`,
`application_status_emails`, `archive_messages_daily`,
`expire_stale_open_to_play_cards`, `prune_profile_notifications_daily`,
`publisher_responsiveness_daily`, `recruiting_expiry_daily`,
`storage_cleanup_enqueue`, `storage_cleanup_process`. Email digests and
reminders are dispatched through database webhooks to the `notify-*`
functions. A cron that invokes an HTTP function must use a cooldown shorter
than its cadence or it will skip runs (2026-07 recap fix).

**Application emails refused for speed** (2026-12-29, source: production, a
batch of 43): the provider answers 429 past its requests per second. Since
`20270111100000` the next `application_status_emails` run takes a refused one
again, up to three tries in a day, and closes finished rows; `last_error` stays
on the row. Only a 429 is sent again, because any other failure may have left.
An open row holds its notifications, so a row left open also stops later emails
about the same application.
The same migration leaves blocked and frozen accounts out of this batch and of
`enqueue_onboarding_reminders()`, so a person frozen for their age keeps their
three setup reminders for when they turn 18.

`opportunity_freshness_daily` (07:45 UTC, added 2026-12-11) runs
`run_opportunity_freshness()`. It does nothing until
`application_response_settings.freshness_enabled` is true (ships false).
When on: a publisher is asked "is this one still open?" about one open
opportunity at a time, the oldest first, when its start date has passed or
60 days have gone by since it was published or last confirmed; a reminder
goes on day 6 and the opportunity closes by itself on day 7
(`closed_reason = 'expired'`, `auto_closed_at` set). In-app and push only,
no email. Arming it is a founder decision per project: on the first run
every publisher with a due opportunity gets one question (7 publishers in
production when measured 2026-12-11). Turn off by setting the switch back
to false; pending questions then stay as they are and nothing closes.
Push texts live in `send-push`, which must be deployed with the migration.

## 7. Known traps

- **A Vercel build that stands still** (2026-12-20): the browser that prerenders the home page started and never answered, and the build held the queue for 25 minutes. `prerender-landing.mjs` now limits each attempt and tries once more, then ships the plain shell. If a build passes 5 minutes, read its last log line and cancel it: a normal one takes about 40 seconds.
- **Wrong project linked**: check `supabase/.temp/project-ref` before every
  `db push` or `functions deploy`.
- **verify_jwt drift**: see 2.3.
- **Native clients pin old bundles**: gate breaking server changes on
  `min_version`.
- **`profiles` column grants**: a new column without a column grant breaks
  every `select('*')` on profiles.
- **Hidden-profile predicate**: not inherited by DEFINER functions or
  service-role reads.
- **`updated_at` trigger on bulk writes**: disable it first.
- **Migration history drift**: `migration repair` before `db push`.
- **Deleted storage objects** can keep serving from CDN cache for a long
  time; swap the DB reference before deleting the old object.
- **Bounced addresses kept being mailed** (2026-12-23, source: production
  `email_sends`, `email_events` and function logs, read only). The batch
  suppression lookup put every address in one URL; with a full audience the
  request failed and the code allowed everyone, so 2,176 opportunity emails
  went out after a first bounce. `getSuppressedSet` (now in
  `_shared/suppression.ts`) reads in chunks and pages, and a failed chunk
  reaches Sentry. It is used by `notify-vacancy` and `admin-send-campaign`.
  Measured the same day: production's API answers that lookup for 400
  addresses and refuses it for 600, so it failed for the old audiences of
  about 640 and works for the audiences of slice 1.
- **A member may have no email** (2026-12-25). Apple can sign a person in without
  giving one; the profile then holds `''`, never NULL. `profiles_email_unique`
  covers real addresses only, so any number of such members can exist. They get
  no email at all: every sender must skip an empty address, and the shared
  sender does. In a batch, one empty recipient would make Resend refuse all.
- **`profiles.email` follows the account's email** (2026-12-25). A trigger on
  `auth.users`, `trg_sync_profile_email_from_auth`, copies a confirmed change to
  the profile, which is what every sender reads. It never blocks the change; if
  it cannot copy, Postgres logs a warning that starts with
  `sync_profile_email_from_auth`. It is our only trigger on `auth.users`.
- **Apple private relay needs the sender registered** (2026-12-23, same
  source). Mail to `@privaterelay.appleid.com` bounced with `550 5.1.1
  unauthorized sender`, on days with one send as on days with hundreds, so
  volume is not the cause. The sending domain and address (`inhockia.com`,
  `team@inhockia.com`, and the return-path domain `send.inhockia.com`) must be
  listed in the Apple Developer account under Certificates, Identifiers &
  Profiles, Services, Sign in with Apple for Email Communication. Resend calls
  this bounce transient, but it repeats until Apple accepts the sender. The SPF, DKIM and
  DMARC records were present in DNS that day. The founder's account registered
  the domains and the address at Apple on 2026-12-23 at about 16:02 UTC. One
  relay email was delivered at 17:47 UTC and none bounced after the
  registration; that is one email, so read the next sends before calling it
  fixed.
  Two days later, production showed 20 relay emails delivered after the
  registration and none bounced (counts only, 2026-12-25).
- **Which bounces stop an address** (founder, 2026-12-25). A spam complaint, an
  unsubscribe or a permanent bounce stops it at once. 3 temporary bounces in a
  row, by send date, pause it for 30 days from the last one; then it is tried
  again, and one more bounce pauses it again. An email that arrives starts the
  count again. The rule is one database function, `email_stopped_addresses`, asked by
  `_shared/suppression.ts` for single sends and batches; addresses travel in the
  request body. No answer after a second try: the email goes and Sentry hears.
  Before this, any bounce stopped an address for good. On that day 134 of 136
  bounced addresses on production had only temporary bounces.
- **Spam samples are cleared at 90 days** (2026-12-24). `spam_signals.sample_text`
  holds up to 300 characters of a first message sent to many people. The
  Privacy Policy says it is kept for up to 90 days: `clear_expired_spam_samples()`
  (daily, 03:29 UTC) sets it to NULL once `first_seen_at`, the day the sample
  was stored (repeats do not rewrite it), is 89 days old, and keeps the row and
  its counts. It is 89 and not 90 because the job runs once a day: clearing at
  90 would let a sample live up to a day past the promise. Cron or an admin may run it. Deleting a sample sooner when a signal
  turns out not to be spam does not exist yet, and the policy does not promise it.
- **Hockia AI conversations are deleted at 89 days** (2026-12-24). The Privacy
  Policy says up to 90 days from the last message. `prune_hockia_ai_chats`
  runs once a day (04:05 UTC), so its schedule passes 89: deleting at 90 let a
  conversation live up to a day past the promise.
- **Old iPhones: nothing newer than iOS 15.4 in the shipped files** (2026-12-24,
  fault 79). A regular expression with lookbehind (iOS 16.4) sat in the first
  file the app opens from 1.3.24 to 1.3.30: on older iPhones the whole file
  failed to parse, the screen stayed blank and no error was reported, because
  the reporter is in that file. Rules now: no lookbehind, no class static
  block, no `Object.hasOwn` (use `Object.prototype.hasOwnProperty.call`), ids
  only through `lib/uuid` (never a bare `crypto.randomUUID()`).
  `oldIphones.test.ts` scans `client/src`; `scripts/check-old-safari.mjs` scans
  the built files in CI and in `npm run cap:build`. `build.target` in
  `vite.config.ts` names Safari 15.4 so a tool upgrade cannot raise the floor
  unnoticed. `overflow-x: clip` (iOS 16) falls back to `hidden` in
  `globals.css`. Not covered: `inert` (15.5) and `:has()`, which fail softly.
  No simulator below iOS 26 exists on the build Mac and Playwright's old
  WebKit builds do not start on it, so this was proven from the files only.
- **Sentry removes typed text on arrival** (2026-12-24, design, founder's yes).
  Four Advanced Data Scrubbing rules in the `javascript-react` project drop
  `extra.query`, `extra.email` and everything after `?` in addresses
  (breadcrumbs, the event's own address, requests, navigation spans). When a
  report lacks a request's parameters, this is why. The client already sends
  none of it (fault 78); the rules cover app builds from before that.
- **Typed text never sits in the page address** (2026-12-24, fault 78).
  Google Analytics builds its own events from the address and Sentry's visit
  recordings store it, with no hook for either. So what is typed in Search,
  Community, the old `/discover?q=` link and the admin directory travels in
  the history entry's state (`lib/typedText`): back, forward and reload keep
  it, a copied address does not carry it. Tabs, filters and sort stay in the
  address. `lib/typedTextBoot` (first import of `main.tsx`) moves an incoming
  `?q=` or `?query=` before anything reads it; `TypedTextOutOfAddress` does
  the same for navigations inside the app. A screen with a search box uses
  `useSearchParamsWithTypedText`, never `useSearchParams`, and opens another
  screen with `navigate(...toWithTypedText(path, text))`. A test fails if any
  file builds `?q=<value>` again. Screen-only helpers live in
  `lib/typedTextParams` so they stay out of the first-load file.
- **No admin report returns what members typed in Search** (2026-12-24).
  `admin_get_search_quality` was removed: no page called it, it listed the
  typed search terms, and its click figures were counted from that text, so
  they moved when the text is cleared at 89 days. Search figures, if wanted,
  are designed without the text.
- **Deleting an account empties `user_id` on all its events** (2026-12-24,
  read on staging and production). The foreign key does it row by row: a
  staging test account with 537,491 events could not be deleted inside the
  120 s statement limit. Production's largest member had 8,110 events that
  day (99th percentile 2,278, median 128), so real deletions are far from
  it. Look again if events per member grow by an order of magnitude.
- **Typed text never goes to an outside provider** (2026-12-24, fault 78).
  What a member types in Search or asks Hockia AI stays in our database, on
  its own clock. `trackSearch` sends the kind of search only; `sanitizePath`
  drops `q`, `query`, `search`, `search_term` and `term` from addresses;
  `phCapture` and PostHog's `before_send` clean every event
  (`providerSafeProperties`); Sentry's `scrubUrl` drops the same parameters
  and error reports carry no question text. Sentry also gets addresses
  through performance reports, spans, breadcrumbs and replay events: all are
  cleaned (`scrubText`, `scrubReplayEvent`, `scrubReplayRecordingEvent`), and
  only a page of our own app keeps parameter values: an address of our
  database or of any other service keeps the names and loses every value (a
  database filter can be what a member typed, and Google's own request repeats
  the page address and the search term). PostHog's flags request is
  off (`advanced_disable_flags`; no flag is in use, and that request skips
  `before_send` and carries the first address of the visit). Every
  `gtag('config')` passes `send_page_view: false`. A new event property or error
  extra that holds typed text must be added to those lists, not sent.
- **The stored text of Hockia AI questions is cleared, the rows stay** (2026-12-24,
  fault 77). `discovery_events` keeps each question for the admin quality
  reports. Its free text (`query_text`, `parsed_filters.text_query` and
  `.summary`, the router's matched words in `_meta`, `error_message`) is
  cleared by `clear_expired_ai_question_text()` (daily, 03:41 UTC) once the row
  is 89 days old, or at any age when it has no member (the same run clears
  what members typed in Search, `search_term` and `query`, at 89 days, while
  `prune_old_logs` still deletes the events at 90); by a trigger when the
  account is deleted, before `user_id` is emptied, together with the typed
  text of that member's `search` and `search_result_click` events; and by a
  trigger when a chat is deleted, matched by member and the chat's time span
  (it can clear another chat's copy inside that span: sooner, never later).
  `hockia_ai_feedback` loses question, answer and comment the same way.
  Cleared rows keep `query_text = ''` and `text_cleared_at`; markers
  `(cleared)` stand in for `text_query` and `error_message` so the admin
  counts do not move. A new free-text field logged by nl-search must be added
  to `discovery_filters_without_text` or to the three UPDATEs.
- **Reports kept after an account is deleted** (2026-12-23; founder decisions
  of that day, recorded in `docs/design-handoff/decisions.md`). A report
  survives the deletion of either account for 12 months from the first of the
  two deletions, then `purge_expired_reports()` (daily, 03:17 UTC) deletes it.
  A deleted reporter leaves no name or id. A deleted reported account leaves
  display name, role and a keyed hash of its email in
  `deleted_reported_accounts`, which nothing can read through the API. The
  hash is computed by `delete-account` and `admin-actions` with the secret
  `HOCKIA_IDENTITY_HMAC_KEY` (32 characters or more, set per project in the
  functions' secrets, never in the database or the repository). Without the
  secret the deletion still goes through and Sentry gets an error for each
  reported account deleted without a hash. Never rotate the secret while
  kept hashes exist: old hashes would stop matching. An account removed from
  the Supabase dashboard by hand, or with `admin_delete_orphan_profile`,
  keeps its reports but gets no hash.
  **Production order, each step with its own yes:** 1) the Privacy Policy
  sentences live on the web, 2) the notice to members, 3) the secret, the
  migration, then `delete-account` and `admin-actions`. Not before 1 and 2.
- **Telling members the Privacy Policy changed** (2026-12-28). Section 11
  promises a notice before a material change. It is a quiet Activity notice,
  `supabase/ops/policy_notice_2026_12_28.sql`: the policy goes live on the
  web first, then the notice, then the database. Blocked and frozen accounts
  do not get it; whoever opens one of them again adds its row by hand.
- **Taking a whole opportunity down** (2026-12-23; founder decisions of that
  day). Admin, on the opportunity's page: a reason is required, telling the
  publisher is a tick box, applicants are never told. The role becomes closed
  and is marked (`taken_down_at`): only its publisher, its applicants and
  admins can read it, and its publisher cannot reopen it. Closing has its
  usual effects (feed item removed, sent invites expired, no new
  applications); applications are untouched. Undo is possible for 30 days and
  gives the role back as closed (or as a draft if it was one); it is never
  reopened by the undo, because reopening announces it to members again, so
  the publisher reopens it. Sent invites that expired are not brought back.
  The publisher's notice is a `system_announcement` with its own words
  (installed apps would show `content_removed` as "your comment was removed").
  When the publisher is told, the admin writes a second text, the reason the
  publisher reads; the internal reason stays in the audit log. Undoing a
  takedown of a role that was open can tell its publisher it is theirs to
  reopen (ticked by default). The takedown record keeps a copy of what the
  listing said (`content_takedowns.prior.snapshot`), because the publisher can
  still edit or delete the row; how long that copy is kept is legal's call,
  planned as 12 months, and no purge exists yet. A publisher who tries to
  reopen reads a clear line (web now, phones from the next build).
  The older `opportunity` takedown type still removes only the cover photo.
  A takedown that hides nothing no longer resolves the reports on it.
  Trap found while building it: recreating an RLS policy with DROP and CREATE
  loses its `TO authenticated`; signed-out reads then evaluate a function they
  may not execute and every public read of the table fails. Use ALTER POLICY.
- **Email quota guard** (2026-12-23; source: the sending account's usage page
  read that day, 15,872 of 50,000 with the cycle resetting on the 16th at
  15:21 UTC). One account sends everything, sign-in, confirmation and password
  emails included, so bulk email can lock members out by using the allowance.
  `email_quota_status()` counts the current cycle (our sends plus the sign-in
  emails we only see as provider events). At 80% the founder gets one email;
  at 95% a second one, and from then until the reset the senders drop bulk
  email: opening emails, campaigns (every batch), `profile_view_digest`,
  `application_digest`, `admin_market_digest`, `onboarding_reminder`,
  `reference_reminder`, `club_reminder`. Everything else goes, and so do
  in-app notices and pushes. Dropped email is not queued. The lists are in
  `_shared/email-quota.ts`; an unplaced template is treated as essential, and
  a status that cannot be read holds nothing. Limit, reset moment and levels
  are `app_settings` keys starting with `email_quota_`; when the plan changes,
  update `email_quota_monthly_limit`. To lift a hold early, raise
  `email_quota_hold_pct`; the senders pick it up within a minute. Not known on
  that date: whether the provider refuses or bills sends above the allowance.
  A held email returns `held: true` from the sender: callers answer 200,
  report nothing to Sentry and record no send, so it is never counted as
  delivered (club reminders release their claim and look again next hour).
  **The count reads `email_sends` rows and `email_events.resend_email_id` of
  the current cycle. Any clean-up of those tables (account deletion, the
  90-day and 12-month periods) must not remove or blank rows of the open
  cycle, or the guard reads too low:** keep the row or an anonymous count
  until the cycle closes. New templates: block email, opportunity review
  emails and birth date emails are essential; sign-up reminders are bulk.
- **Releasing an address from a bounce** (2026-12-23): insert one row in
  `email_suppression_releases` (lowercased address, the member's profile,
  `released_at`, reason), service role only, with the founder's OK.
  `released_at` has no default: set it to the moment the cause was fixed (for
  the Apple relay addresses, 2026-12-23 16:02 UTC), never to the time of the
  insert, or a bounce that proves the fix failed would be forgiven too. Only a
  member's address can be released, and the row is deleted with the account.
  Bounces of sends made up to `released_at` stop
  counting; `email_sends` is not changed, so the admin's bounce numbers stay
  exact. A send after the release that bounces suppresses the address again by
  itself, and there is no second release: one row per address, no update, no
  delete. Complaints and unsubscribes are never released. The rule is
  `email_stopped_addresses` (see "Which bounces stop an address"). Every
  function that sends tracked email reads it, so all of these are deployed
  together: admin-market-digest, admin-send-campaign, club-reminders,
  notify-age-gate, notify-application, notify-application-digest,
  notify-application-expiry, notify-application-status, notify-friend-request,
  notify-message-digest, notify-onboarding-reminder,
  notify-opportunity-renewal, notify-profile-views, notify-reference-reminder,
  notify-reference-request, notify-reference-response, notify-vacancy (and admin-send-test-email,
  notify-feedback-submitted, notify-test-application, notify-test-vacancy).
  Production order, all in one release: 1) the migrations
  `20261223200000_email_suppression_releases` and
  `20261226130000_email_stopped_addresses`; 2) these functions, because without
  the migration their check gets no answer and lets every email go; 3) the
  Apple release below. Never the batch fix alone: it would also stop members who
  do receive our email today. Then read the first single email and the first
  batch to a released address. The Apple release (83 members counted on
  2026-12-25; run it once, with the founder's OK, and compare the count first):

  ```sql
  INSERT INTO email_suppression_releases (email, profile_id, released_at, reason)
  SELECT lower(p.email), p.id, '2026-12-23T16:02:00Z', 'Apple relay: our sender was not registered'
    FROM profiles p
   WHERE lower(p.email) LIKE '%@privaterelay.appleid.com'
     AND EXISTS (SELECT 1 FROM email_sends s
                  WHERE lower(s.recipient_email) = lower(p.email)
                    AND s.status = 'bounced' AND s.created_at <= '2026-12-23T16:02:00Z')
  ON CONFLICT (email) DO NOTHING;
  ```
- **Cloudflare delivery host**: signed Stream URLs must use the customer
  subdomain, never `videodelivery.net` (ISP blocking; ADR-0005).
- **Stream signing secrets**: a trailing newline in the JWK secret makes
  signing fail with 401; probe before enabling.
- **CORS for native**: `curl` bypasses CORS, so it cannot reproduce a WebView
  origin problem; test from the app.
- **GitHub Actions minutes**: the repository is public to stay within the
  free Actions allowance; scheduled monitoring runs on Cloudflare for the same
  reason.
- **Supabase CLI version**: CI pins 2.67.1; keep local in step when migration
  behaviour matters.
- **Disk IO Budget warning and `pg_stat_statements`** (2026-12-01, source:
  production diagnosis): the database fits in memory, so a "running out of
  Disk IO Budget" email is almost never the app's writes. Supabase's metrics
  exporter (`supabase_admin` / `postgres_exporter`) reads
  `pg_stat_statements` about once a minute; when the view is near its
  5,000-entry limit that query spills ~5 MB to temporary files each time
  (about 11 GB a day, and 11 to 17 s per run under load). Ad hoc diagnostic
  queries on production add entries. Check with
  `select count(*) from extensions.pg_stat_statements` and the growth of
  `pg_stat_database.temp_bytes`; `pg_ls_tmpdir()` joined to
  `pg_stat_activity` names the query. Fix:
  `select extensions.pg_stat_statements_reset()` (clears query statistics
  only; needs the founder's OK on production).

## 8. Access and accounts (names only)

Supabase (two projects), Vercel team, Cloudflare account (Stream + Workers),
Resend, Sentry, Google Cloud (Maps/Places, GA4), PostHog, Apple App Store
Connect, Google Play Console, GitHub. Credentials are held by the founder;
agent tooling uses the connectors and the local secret files listed in
security.md section 6.

## Auth email templates are applied by hand (2026-11-18)

`supabase/templates/confirmation.html`, `recovery.html`, `email_change.html` (since 2026-12-25: adding a first email, or changing it) and their subjects in `supabase/config.toml` are the source of truth for the sign-up confirmation, password reset and email change emails, but no deploy applies them to a hosted project. After changing them, copy the subject and body into the project's Authentication, Emails settings (dashboard, or the Management API's `mailer_subjects_*` and `mailer_templates_*_content` fields only). Staging was updated on 2026-11-18 and verified with a real reset email read in Resend; check production before a release.

Never run `supabase config push` against a hosted project: `config.toml` holds local-development values, and the push would replace the hosted auth settings with them (site URL, redirect URLs, password rules, email confirmation, MFA, Apple sign-in). Source: its own diff against staging, 2026-11-18, declined before anything changed.

`email_change.html` is on staging since 2026-12-25 and on production since 2026-12-28 (saved by hand, read back identical). Its two logos are asked for on the project's own Site URL: publish the web first and check both answer `image/png`. Its text "Open the link in both emails" depends on "Secure email change", which was on in production on 2026-12-25.

A saved template takes minutes to be used: the auth server kept sending the previous one for at least a minute after the save and its own reload (staging, 2026-12-25). Check a real email about ten minutes later, in Resend, before calling it done.

Gmail joins emails with the same subject and hides the end of a message when it repeats the one before. An auth email that can be asked for twice needs something unique in its last lines, hidden or not: `email_change.html` ends with a hidden piece of the token, `confirmation.html` shows its link (both seen in Gmail, 2026-12-25). `recovery.html` was not tested.

The sender name of these emails is in the project's SMTP settings, not in the repo: "Hockia" on staging and production since 2026-12-25.

Asking again, or for another address, cancels the link sent before, but only once a minute has passed: before that the server answers `over_email_send_rate_limit` and the first link keeps working (staging, 2026-12-25).

The link in these emails lasts as long as the project's email OTP expiry (3600 seconds on staging), so the templates say one hour.

## IndexNow pings for role pages (2026-11-18)

Source: the AI search visibility audit of 2026-11-18. IndexNow tells Bing
(and through it ChatGPT search and Copilot) that a URL changed.

- `notify-vacancy` (the database webhook on `opportunities`) sends the
  role's URL and `/opportunities` when a role becomes open or stops being
  open (`supabase/functions/_shared/indexnow.ts`). Only public URLs are
  sent. A failed ping is logged and never fails the webhook.
- It is off until `INDEXNOW_KEY` is set. To turn it on in production:
  1. Generate a key of 32 lowercase hex characters (`openssl rand -hex 16`).
     The key is not a secret, but it is set per environment, not committed.
  2. Set `INDEXNOW_KEY` in the Vercel project (production) and redeploy.
     `https://inhockia.com/<key>.txt` must then return the key
     (`client/api/indexnow-key.ts`).
  3. Set the same `INDEXNOW_KEY` as a secret of the production Supabase
     project and deploy `notify-vacancy`.
  4. Verify the site in Bing Webmaster Tools; its IndexNow page lists the
     received URLs. The import from Search Console failed for this domain
     property (2026-11-20), so the site is verified with the file
     `client/public/BingSiteAuth.xml`. Keep that file: Bing re-checks it.
- Leave it unset on staging: staging pages are noindex.
- Not verified from the repository: that the webhook also fires for updates
  that close a role. It is configured in the Supabase dashboard; if it is
  filtered to publishes, closes are not pinged (the role page still turns
  noindex and the sitemap drops it).

## Checking that staging and production have the same functions (2026-11-20)

Source: verification pass after the v2026.11.20 releases. The two databases
can record the same migrations and still differ, because a migration marked
as applied is not proof that its SQL ran.

- Compare per function, ignoring comments and whitespace (both differ between
  the two for harmless reasons: 33 functions differed by raw text, 1 by
  content):
  `md5(regexp_replace(regexp_replace(pg_get_functiondef(oid), '--[^\n]*', '', 'g'), '\s+', '', 'g'))`
  over `pg_proc` in schema `public`, `prokind = 'f'`.
- Found that day: `edit_endorsement` cut at 1200 characters on staging and
  at 800 on production and in the repo. Fixed by
  `20261120100000_restate_edit_endorsement.sql`.
- Also compared that day, identical on both: row-level security flags, all
  223 policies, table, column and function grants, constraints, indexes and
  the 32 scheduled jobs. Same columns on every table.
- Differences that are expected or harmless: the 18 webhook triggers (each
  points at its own project); the column order of `profiles` and
  `career_history`, which also changes the stored text of the `profiles_self`
  view; on production the trigger on `reference_reminder_queue` is named with
  a leading tab character.
- One gap on staging, not fixed: the webhook trigger
  `profile_references."notify-reference-response"` exists on production and
  not on staging, so the reference-response email is never sent from staging.
  Webhook triggers are created in the Supabase dashboard (they carry the
  project's own secret header), not by a migration.

## Hockia help account (added 2026-11-21, source: migration 20261121130000)

"Ask Hockia" (the help line on error screens, empty search, Settings and the feedback form) opens a chat with the profile named in `app_settings` key `hockia_help_profile_id`. No row means the line is not shown anywhere. Set it per environment, by someone allowed to write there:

```sql
INSERT INTO public.app_settings (key, value) VALUES ('hockia_help_profile_id', '<profile uuid>')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
```

Delete the row to turn the line off. The value is a profile uuid in either case. The function behind it (`hockia_help_profile_id()`) answers per member: it returns nothing, and the line is hidden, when the account is missing, hidden or not onboarded; when the member is not onboarded or cannot be contacted; or when either side has blocked the other. The daily allowance of new conversations does not apply to this chat (founder, 2026-11-21): a conversation a member starts with the help account is neither refused at the limit nor counted toward it. Whoever is named in the setting gets that exemption, so name only the Hockia account. Before turning it on in production, make sure someone reads that account's inbox: a member who asks and hears nothing is worse than no line.

## `campaign-draft` edge function (added 2026-11-21, source: `supabase/functions/campaign-draft/index.ts`)

"Write a new campaign for members" in Hockia AI calls this function. It must be deployed (`verify_jwt = true`, pinned in `supabase/config.toml`) before the client that uses it reaches members; until then the composer answers "I couldn't write a draft from that right now" and offers the editor, so nothing breaks. It reads the same secrets as `role-description-draft` (`ANTHROPIC_API_KEY`, optional `CLAUDE_MODEL`) and writes spend to `ai_usage_log` under the function name `campaign-draft`. Its limit is 15 drafts per brand per day (rate limit action `campaign_draft_text`), separate from the 30 daily Hockia AI questions; the check fails closed, so if `check_rate_limit` errors the brand reads "I couldn't write a draft" and no model call is made. It needs no migration.

The request (`_shared/campaign-draft-handler.ts`) sends `max_tokens` 2000 and `output_config: { effort: 'low' }`, the same pair as `role-ask.ts` and `nl-search`, because reasoning counts toward `max_tokens` on the newer models. Known limits (2026-11-21, source: engineering review of #632): the model call has not been exercised against the API; spend is logged only when the model's reply could be read, so a call that times out after 20 s or returns an error leaves no `ai_usage_log` row even if the provider bills it; a failed draft still uses one of the 15. Deploying it and sending a real sentence costs money: the founder decides.

Reading a refused or thinned draft (added 2026-11-22, source: pre-production test of the campaign flow). The function logs one line per request that left something out, with field and check names only, never the brand's sentence or the model's text: `[campaign-draft] no draft: <names>` when nothing usable came back, `[campaign-draft] dropped: <names>` when a draft was returned without a line, a perk or a code. The names are `objective:unknown`, `title|body:empty`, `:placeholder`, `:unprovable`, `:number`, `:address`, `:statement:<kind>`, `:unnamed-code`, `:unnamed-code-clause`, `perk:not-in-sentence`, `perk:not-an-offer`, `code:not-in-sentence`, `code:not-an-offer`. A reply with no tool call logs its `stop_reason` and block types. Query them in the project's function logs by `[campaign-draft]`. No line at all means a draft was returned whole.

Testing it from a browser (2026-11-22): `_shared/cors.ts` allows `localhost:5173`, `localhost:3000` and `127.0.0.1:5173` for local work. A local app on any other port gets every function response blocked by the browser, the composer shows "I couldn't write a draft" although the function answered 200, and each such call still bills the model and uses one of the brand's 15 daily drafts. Serve the local app on an allowed origin before sending a real sentence. The 15 are a rolling 24 hours (`rate_limits`, action `campaign_draft_text`).

First real run (2026-11-22, source: staging test with the E2E brand, four model calls, 0.0094 USD in `ai_usage_log`): the function is deployed on staging only. Two defects found and fixed the same day: a perk over 24 characters was cut in the middle of the code ("20% off with code HOCKIA"), and a country named in the sentence became the brand's own country. Since then the code has its own field (`promo_code`, kept only when it is in the sentence character for character and in the editor's format) and leaves the perk; a perk over the limit is cut at a word; and `my_country` is kept only when the sentence says it is the brand's own country in words (English and Spanish word list), because the request never knows which country the brand is in. A brand that names its own country by name gets "everywhere" and narrows it in the editor.

## Photo speed: the wait is the cold CDN fetch, not the resize (2026-12-02, source: staging and production measurements)

Founder request 2026-12-01: opening a member in Community must not wait for the photo. In the live app a photo opened for the first time took 1.9 to 3.0 s; one already seen took 2 to 4 ms.

Storing each photo at the sizes the app shows was built, tested on staging and removed the same day (TianUrien/HOCKIA#748, reverted), because it does not help. Measured first-request times, file not yet cached at the caller's CDN location:

| First request | Staging (eu-west-3) | Production (eu-north-1) |
|---|---|---|
| Resized on demand (`/render/image/`) | 1.4 to 1.7 s | 1.7 to 2.0 s |
| Plain stored file (`/object/public/`) | 1.3 to 1.7 s | 1.7 to 3.0 s |
| Either one, second request | 0.1 to 0.2 s | 0.1 to 0.2 s |

Measured from Argentina. The cost is the first trip from the CDN location to Supabase Storage, whatever the file is. When checking a "cold" request, read `cf-cache-status`: `HIT` means it was not cold (a first test on 2026-12-01 compared a cached file with an uncached resize and drew the wrong conclusion).

What works is having the photo in the browser before the tap: the Community grid downloads the full-screen photo of each card on screen (`lib/imageWarm.ts` `preloadAhead`, `lib/memberAhead.ts`). The next step, if the first photo of a session still matters, is serving photos from storage that is distributed worldwide instead of one European region; that has a monthly cost and needs the founder's decision.

## Reported files, and videos that must go (2026-12-25, source: migration 20261228120000)

What was reported stays while the report is open and 7 days after it closes;
nothing else a person has is frozen by a report. "Open" is `report_still_open()`.

| What | Kept by | Goes |
|---|---|---|
| Photos of a reported post | the post itself | `storage-cleanup`, by night |
| Profile photo of a report about a member, even if changed since | `reported_profile_photos`, written when the report is made | same |
| Reported video its owner deletes | `kept_videos`; the video's own row goes at once, so no list and no new link | same job, from Cloudflare |
| Video we took down, alone or in a post | its takedown | 30 days after it |
| Video of a post its owner deleted | nothing | the next night |
| Video whose file never arrived | a report or a hold | two days after it was started, if Cloudflare says it has nothing (`uploads`, see `supabase/functions/CLOUDFLARE_STREAM.md`) |

`storage-cleanup` answers with `videos: { eligible, removed, failed, skipped }`.
`failed` is tried again the next night (`kept_videos.attempts`, `last_error`);
`skipped` means held, or no Cloudflare keys in that environment. Deleting an
account waits for nothing except a hold. A permit already given plays for up to
an hour. A held file is never deleted from here.

**Release order: the migration before `video-delete`, `storage-cleanup`,
`delete-account` and `admin-actions`.** Before it, `video-delete` refuses every
deletion, on purpose.

## Hold one file (2026-12-25, source: migrations 20261227100000, 20261228100000 and 20261229100000)

Hides what was reported without deleting it, for a serious case. First
version: suspected sexual content of a minor only; any other use, ask the
founder first. The founder decides and gives the report number; engineering
runs it. **Nobody opens, downloads, copies or sends a file**, and the steps
below never need it. There is no button in the portal, on purpose.

One hold is one case: a post, one photo, a video or an opportunity cover. One
photo can be several files (large, small, the original of a crest), found from
the report and held together, all or nothing.

**Order: block the account first**, from Seguridad. Until the block, the person
can still delete the file. Do not take the post down.

1. Hold: `select run_file_hold('{"action":"hold","admin_id":"<founder id>","report_id":"<report id>"}');`
   **A report about a profile does not say which photo or video.** The answer is
   409 and lists what the profile has: kind, position, upload date and id, never
   an address. Send the founder that list. They say which one, by kind and
   position ("la tercera foto de la galería"; each kind is counted apart, in the
   order the profile shows it). Engineering does not look. The founder counts
   from the profile's own gallery, not from a card in Home, which shows the
   photos of one day oldest first. In doubt between two, hold both: the wrong
   one goes back as `wrong_file`.
   Then add `"subject":"gallery_photo"` and `"subject_id":"<id>"`. Subjects:
   `post`, `profile_photo` (id of the profile), `reported_photo` (id of the report: the
   photo it was about, when the list says `changed_since_the_report`), `gallery_photo`, `club_photo`,
   `journey_photo`, `video`, `opportunity_cover`.
   Last resort, exact addresses: `"files":[{"bucket":"user-posts","path":"<path>"}]`.
2. Read the answer by the number it returned:
   `select status_code, content from net._http_response where id = <number>;`
   - `ok: true`, state `held`: every file is in the private bucket.
   - state `failed`: nothing is held, `error` names the file. Ask again.
   - state `holding`: some files moved and some did not. They stay protected.
     Ask again: it moves only what is missing.
3. **Not finished until `complete` is true**, which takes at least two minutes.
   Supabase keeps copies in servers around the world; the function tells them to
   go, which takes up to 60 seconds, and asks from our server only
   (`checked_from`). `copies_elsewhere` says whether that was accepted; asking
   again repeats it for whatever still opens. `still_public` names any file of
   the same content that was left out: hold it too. `copies` lists, for each file, the
   original and the resized copies that still open (`open`), that our storage no
   longer has (`not_in_our_storage`) or that gave no answer (`unknown`), and
   `seconds` since the hold. The answer never says "closed": our storage lets go
   of a file at once, and the provider's own copy was seen to open for about 4
   seconds more, which HEAD does not show (measured on staging, 2026-12-25). Ask
   again with `select run_file_hold('{"action":"check","hold_id":"<hold id>"}');`
   and give the founder `note` word for word: it is the sentence they can pass on
   to the authority, and it says what we cannot check. A video may be open for
   an hour, the life of a permit already given (`permits_may_be_open`). The addresses are asked for
   with HEAD, which sends no content. **Never open one in a browser and never
   GET it**: that downloads the material.
4. Tell the founder that copies already saved in someone's phone or browser
   cannot be recalled, and cannot be checked from here.

A photo moves to the private bucket `held-files`, under the hold's own id. A
video stays in Cloudflare: no new link is issued and no deletion path removes
it. The nightly clean-up, account deletion and the report's 12-month purge all
leave held files and their reports alone. The **case** stays open, not the
report: the hold has its own state and does not touch the report's.

**Ending a hold.** Only these, refused by the database otherwise:

| `reason` | `result` | Needs |
|---|---|---|
| `authority_says_delete` | `delete` | `answer_date` of the written answer |
| `authority_says_not_illegal` | `return` | `answer_date`, and `"breaks_rules":false`: the founder's own answer |
| `wrong_file` | `return` | ids and paths compared, never the file |
| `authority_says_not_illegal` or `wrong_file` | `delete` | nowhere to return it (below), and the founder's yes for that case |
| `authority_says_not_illegal` | `delete` | `answer_date`, and `"breaks_rules":true`: not illegal, but it breaks our rules (below) |

`select run_file_hold('{"action":"release","admin_id":"<founder id>","report_id":"<report id>","hold_id":"<hold id>","result":"return","reason":"wrong_file"}');`
`case_number` is optional. No free text, and no document is uploaded.

A return is never automatic, because it makes the file public again at its old
address. It is refused, and the file stays held, when the content breaks our
rules or when nothing shows every one of its files any more.

**Nowhere to return it.** If the owner removed the post, photo or video while it
was held, or the account is gone, a refused return says so. Ask the founder; on
their yes, ask again with `"result":"delete"`. The record says why
(`original_gone`). Deleting is refused when some of its files are still shown,
and when the database cannot tell that the owner removed it: who did is written
at that moment (`file_hold_files.owner_removed_at`), never guessed. A reported
video or profile photo its owner removed before the hold is known from the start. Our own
takedown does not count as the owner's.

A takedown cannot be undone in the portal while its files are held, and the
report's sheet offers neither to take the content down nor to open it.

**How long the record is kept:** 12 months from the authority's answer (a wrong
file, from the decision; an attempt that held nothing, from the attempt), then
`purge_file_hold_records()` deletes it every night with its lines in
`admin_audit_logs`. Never while a held copy exists. The report is kept as long
as its record, except for a wrong file, where it keeps its own date.

**Not illegal, but it breaks our rules.** The founder's decision starts 30 days.
That day everything that shows the files comes down and **its author is told by
email** (next paragraph): a post, a video or a cover with its usual takedown; a profile, gallery, club or
journey photo by leaving its place. The answer says `waiting` and the day
(`delete_on`); the report's sheet says it too. From that day `storage-cleanup`
deletes the files, a video in Cloudflare as well, and answers with
`holds: { due, deleted, failed }`. `failed` is tried again the next night.
Posting `{"only":"holds"}` to it runs just this part, for a test. A body it
cannot read answers 400; an empty body or `{}` is the whole nightly job.
Until then: `select run_file_hold('{"action":"undo","admin_id":"<founder id>","report_id":"<report id>","hold_id":"<hold id>"}');`
It goes back to `held` and **publishes nothing**: the content stays down until
the hold ends with `return`, which puts back what was taken down (not over a
newer profile photo). No reminder is sent while the days run.
If its owner had already removed it (`place: gone`), there is nothing to undo:
it is deleted in the same request, with no 30 days.

**Telling its author** (`content-removed-email.ts`, founder 2026-12-26). The
founder gives the reason with the decision, and the release needs it:
`"notice":{"reason":"violence"}`. Reasons: `sexual`, `violence`, `hate`,
`harassment` (section 5), `offensive` (section 4), or `other` with `"text"` (in
the person's language; the refusal says which) and `"section"`. `sexual` only
when it is sexually explicit: **an ordinary photo of a minor never gets it**. If
no reason fits, use `other` with concrete words, or it does not break the rules
and goes back. Check the sections again when the Terms are renumbered.
- The email goes out in the same request, with the exact day. A blocked account
  that was not told yet gets one email about both.
- The 30 days count from the email. Nothing is deleted while it is still to be
  sent: `storage-cleanup` tries again every night (`holds.told`), up to 7 days.
  An address that refuses it is written down (`refused`) and the days count from
  the attempt, or from the decision if it was already stopped. If the account is
  open, the same words go to Activity.
- Later only for two reasons, with no day running and the case still in
  "Conviene mirar": `"later":"authority_silence","asked_on":"YYYY-MM-DD"` or
  `"later":"risk","note":"…"` (internal). When it can go:
  `select run_file_hold('{"action":"notify","admin_id":"<founder id>","report_id":"<report id>","hold_id":"<hold id>"}');`
- **If the person writes before that day, undo it that same day.** Nothing is
  deleted until the founder answers. A new decision writes to them again, with
  the new day.
- Nobody is written to when its owner had already removed it.
- `check` says beforehand which email goes: about the content, about both, or
  none. One about both only when the account was closed without telling them.
- **An author who may be under 18 is never written to**, by email or in Activity
  (account frozen, or hidden without a birth date; Legal, 2026-12-26). And the
  authority must know it before "not illegal" can be used, because it can change
  its answer. Ask the founder "¿La autoridad sabe que quien lo publicó puede ser
  menor?"; only with a yes, and an answer given after that, add
  `"authority_told_on":"YYYY-MM-DD"` to `notice`: it stays with the case. The 30
  days count from the decision. If the authority also asked for silence, add
  `later` as usual: it is kept, and still holds if they turn out to be an adult. Found out later: the deletion stops by itself, the case is back in
  "Conviene mirar", and it needs `undo` and a new decision. Confirmed as an adult
  later: the normal email goes that night, or at once with `notify`, with its 30
  days. An answer from before the account was frozen does not count. Nobody looks
  for a guardian or writes to one; if one writes, tell the founder, who asks
  Legal before answering.
- If it goes back (`return`) after the person was told, no email goes: the
  founder writes to them.

**The database cannot tell who removed it** (`place: unclear` in the answer to
`check`): ask the founder. If they say to delete it, add `"founder_decided":true`;
the record keeps that mark.

**Only some files are still shown** (some `there`, some not, in `files`): end each
group by its own rule, naming it with `"file_ids":["<id>", …]`. The named files
become a hold of their own, with the same report and date.

No date ends a hold. The founder gets an email after 30 days and every 30 days
(`admin_digest_email`), which says how many days, and whose button opens the report. Seguridad says how many
cases there are and since when.

**Release order: the migration before the functions, and the web before the first
reminder (its button needs the new page).**
`video-playback-token` reads `file_hold_files`; deployed first, it would issue
no video link to anyone. Functions: `file-hold`, `video-playback-token`,
`video-delete`, `delete-account`, `admin-actions`, `admin-market-digest`,
`storage-cleanup`, `resend-webhook` (deployed with `--no-verify-jwt`).
Rollback is the reverse, and refuses to run while a file is held or once a hold used one of the newer endings. On staging,
2026-12-25: an invented video was held (a permit given before the hold stopped
at 60 minutes) and a report about a test profile answered with its list. The
nightly deletion has not run live yet; see it work before production. Before the first real hold, the Privacy
Policy needs its line about held files.

## Camps & brands (the page and its switch)

Added 2026-12-29 (source: founder approval 2026-12-28, migration
`20270113100000_camps_and_brands.sql`). Phones only. On, the fourth place of the
bottom menu is Camps & brands (`/marketplace`), Notifications is a bell in the
top bar of the five main pages, and Activity is an inner page with an arrow
back. Off, or with no row, the menu is the one with Activity.

    -- on
    INSERT INTO app_settings (key, value) VALUES ('camps_page_enabled', 'true')
    ON CONFLICT (key) DO UPDATE SET value = 'true';
    -- off
    UPDATE app_settings SET value = 'false' WHERE key = 'camps_page_enabled';

The app remembers the answer (`lib/campsSwitch.ts`) and applies it from the next
time it opens, never in the middle of a visit, so allow two openings. Installed
versions from before this one do not know the switch and keep `/marketplace` on
Community, Brands.

Before turning it on in production (Legal, 2026-12-28): the policy sentence on
campaigns is live, the rules line above Publish and the campaign alert are live,
and the App Store submission that carries the page declares third-party
advertising.

A camp's or a scholarship's text holds 600 characters, everything else 140
(founder 2026-12-29, migration `20270116100000_camp_text_longer.sql`). The limit
is checked when a campaign goes live; a draft holds up to 2,000 whatever it
promotes, so a pasted text is not lost. Its rollback refuses to run while a longer text exists.

`brand_offers.kind` is what a campaign promotes: camp, scholarship,
scholarship_advice, or empty for a brand. The editor saves it before the campaign
goes live; if that fails nothing is published. It decides the label ("Camp,
promoted"), the chip and the safety line on the detail. If the kind cannot be
read, the detail keeps the safety line. The word "promoted" lives in one place,
`camps.promoted` in the brands catalog. Totals to read later: events
`camps_page_view`, `camps_chip`, `bell_open` (with the page), and the campaign
events with surface `camps_page`.

## Brand campaigns to look at

Added 2026-12-29. A brand's campaign is live the moment it is published. Hoy
shows a row until an administrator looks at it in `/admin/offers`; the row turns
red when the oldest has waited more than 24 hours.

- `brand_offers.needs_look_since` is the queue. The trigger
  `brand_offers_needs_look` fills it when a campaign is published, when its text,
  photo, link, perk, code, places, roles or goal change after somebody looked at
  it, and when it is published again after a take-down. Pausing, resuming and
  changing dates do not count. A new content column must be added to that trigger.
- `brand_offers_to_look()` is the only definition of what waits: live, not over,
  from a visible brand that is neither Hockia's own nor a test account.
- "Está bien" sends back the version that was read and is refused when the brand
  changed the campaign meanwhile.
- Members cannot read the five columns: `brand_offers` has grants per column.
- Probe: `supabase/tests/security/admin_brand_campaigns.probe.sql`.

## Counting members per app version (2026-12-31)

Source: migration `20270123100000_device_app_version.sql`. From the January 2027
app on, the native app sends its marketing version with the device record it
already makes once per app start (`track_user_device`, `user_devices.app_version`).
The web has no version and stays NULL; so do apps older than that build. The
value is readable by the member and by a platform admin only.

Use it before opening something that an installed app shows badly: count the
people who matter (for example clubs active in 30 days) whose latest app row
carries the version you need or a later one, and compare with those whose
latest app row has an older version or none. A member with only browser rows
is always on the current web. Compare versions part by part, never as text
("1.3.9" is older than "1.3.31").
