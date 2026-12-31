# Security

This document describes trust boundaries, controls and policies. It
deliberately contains no exploitable detail, no credentials, no user data and
no identifiers of real users. The repository is public. Verified on
2026-10-02 unless marked **assumption**.

## 1. Trust boundaries

```
untrusted            |  semi-trusted            |  trusted
---------------------+--------------------------+-----------------------------
browser / WebView    |  PostgREST with user JWT |  SECURITY DEFINER functions
anon key (public)    |  RLS policies            |  service-role client in edge fns
third-party webhooks |  gateway verify_jwt      |  pg_cron, database webhooks
logged-out email     |  in-handler getUser      |  Supabase platform (auth, storage)
links                |  signature checks        |
```

Principles the code follows:

1. **RLS is the gate on every public table**; grants are the outer fence.
2. **Rules that decide who may do what live in SQL functions**, not in the
   client. Direct client writes to rule-bearing tables are blocked or
   constrained by guard triggers that act only when `current_user =
   'authenticated'`, so server paths are untouched.
3. **The anon key and `verify_jwt = true` are not authorization.** Anything a
   browser could call must authenticate the actor itself.
4. **Service-role code bypasses RLS**, so every service-role or
   SECURITY DEFINER read that returns people must apply the hidden-profile
   predicate itself.
5. **Test accounts are fenced** from real users for counts, notifications and
   emails.

## 2. Authentication

- Supabase Auth. Sign-in methods (updated 2026-10-21, source: the auth
  screens in code): email and password (default), Apple, Google, Facebook
  (behind a feature flag) and magic link (secondary). The client uses the
  implicit flow with a project-specific storage key
  (`client/src/lib/supabase.ts`).
- Bot check: an invisible Cloudflare Turnstile widget (`client/src/lib/captcha.ts`)
  sends a single-use token with email and password sign-in, sign-up, password
  reset and magic-link requests (PRs #370, #371, #373, #374). Supabase Auth
  rejects those requests without a valid token once captcha is enforced, so
  there is no client-side bypass. OAuth sign-in does not need a token.
  Fallback (2026-10-21): the widget host stays rendered, a failed token is
  retried once with a fresh widget and script tag, and a refusal on sign-in
  shows a "Try again" card plus the Apple and Google buttons. Failures that
  survive the retry are reported to Sentry once per request (action, reason,
  attempt count); a check left unanswered or the app going to the background
  is not reported.
  Coverage (2026-10-28, source: production auth and edge logs, Sentry): every
  request Supabase accepts reports to Sentry whether it carried a token
  (`captcha coverage (<action>: token|missing)`, unsampled, with the reason).
  Enforcement waits until accepted password sign-ins without a token are near
  zero: on 2026-10-27 a member on Chrome for iPhone signed in twice without one.
  Captcha is NOT enforced in production yet. The 2026-10-28 sign-in surge was
  automated: 79 identical password attempts in 4 minutes from two emulated
  Android devices (Turnstile error 200100), and none succeeded.
- Sign-in protection (2026-11-11, source: this repository, Supabase Auth docs
  "Rate limits" and "Before User Created Hook", production auth logs of
  2026-11-10): Supabase Auth has no per-address limit on the OAuth start
  (`/auth/v1/authorize`), and the project has nothing in front of it, so the
  app measures and limits its own attempts:
  - `auth-guard` (edge function, no session needed, fails open) is called by
    the app before an OAuth start, a password sign-in, a sign-up, a magic link
    and a password reset, and after a failed password sign-in
    (`client/src/lib/authGuard.ts`). Each attempt is a row in `auth_attempts`
    (server-only) with the network and the device as keyed hashes; the address
    and the user agent are never stored. Rows are kept 30 days.
  - `hook_before_user_created` is a Supabase Auth hook that counts new
    accounts per network for every client, old store builds included. It runs
    only once it is selected in the dashboard (Authentication > Hooks).
  - Two switches in `app_settings`, both OFF (absent row):
    `auth_rate_limit_enabled` (10 attempts per device and 40 per network per
    kind every 5 minutes in `auth-guard`; 30 new accounts per network per hour
    in the hook) and `auth_turnstile_enforced` (`auth-guard` asks for a
    Turnstile token of its own and verifies it with the function secret
    `TURNSTILE_SECRET_KEY`). With the limit off, attempts over a threshold are
    recorded as `would_limit`; read that on Admin > Sign-in traffic before
    turning it on. Thresholds can be changed without a deploy
    (`auth_limit_device_max`, `auth_limit_ip_max`, `auth_limit_window_seconds`,
    `auth_limit_signups_per_hour`).
  - Which address `auth-guard` trusts (2026-11-11, source: measurement on the
    staging project with the deployed `age-gate` function, its `rate_limits`
    rows and the `function_edge_logs` of the same requests; Supabase's
    documentation does not state it). `clientIp()` in `_shared/auth-guard.ts`
    takes `cf-connecting-ip` first, then the first `x-forwarded-for` entry.
    Measured: (a) 13 requests, each with a different forged `X-Forwarded-For`
    and `X-Real-IP`, were all counted by the function under one identifier,
    equal to the `cf-connecting-ip` Cloudflare logged, and the limit tripped
    on the 11th; the forged value is visible in the gateway log but never
    reached the function. (b) The same held for a forged two-entry
    `X-Forwarded-For`. (c) A request that carries its own `CF-Connecting-IP`
    is refused at the edge with HTTP 403. So a caller cannot rotate addresses
    or spend another network's ceiling through these headers. Not observed:
    the value of `cf-connecting-ip` as seen inside the function (no deployed
    function reads it first); if the platform does not pass it, the code falls
    back to the measured `x-forwarded-for` entry. Condition for turning
    `auth_rate_limit_enabled` on: after `auth-guard` is deployed, repeat (a)
    against it and confirm on Admin > Sign-in traffic that the forged
    requests appear as one network. `age-gate`, `application-action` and
    `public-opportunities` read the first `x-forwarded-for` entry, which the
    same measurement covers; this is platform behaviour, not a documented
    guarantee, so re-measure if Supabase changes its gateway.
  - Limits of this design: `auth-guard` binds only clients that call it. Store
    builds from before 2026-11-11 do not, so it cannot lock them out and it
    cannot limit them either; a script that talks to Supabase Auth directly
    skips it too. What binds every caller is Supabase Auth's own limits and
    captcha setting (dashboard) and the hook's new-account ceiling.
- Admin access is a JWT `app_metadata` claim checked server-side by
  `is_platform_admin()`; the client only hides UI (`features/admin/README.md`).
- Native apps are first-party clients identified by their WebView origin
  (`https://app.inhockia.com`), which is on the CORS allowlist; CORS is not an
  auth boundary (`_shared/cors.ts`).
- Sign-in attempts are limited only by Supabase Auth's per-IP limits (dashboard:
  Authentication › Rate Limits). `check_login_rate_limit` is a stub that always
  answers "allowed" (`20261006100000_audit_db_hardening.sql`): keyed on a typed
  email, it let anyone lock a member out and never limited direct calls to the
  sign-in endpoint. Do not bring it back as a per-email limiter.
- Signup, password reset and several public endpoints are rate-limited through
  the database-backed `check_rate_limit` RPC. The client pre-checks fail open
  (`client/src/lib/rateLimit.ts`); the edge functions (`public-opportunities`,
  `age-gate`, `application-action`, `nl-search`) enforce it server-side.

## 3. Authorization in the database

### 3.1 RLS and grants

- 100+ migration files create or replace policies; new tables get RLS and
  policies in the same migration as the table.
- Views use `security_invoker = true` (15 files) so RLS applies through them.
- `home_feed_items` is read only by server functions (since `20261231120000`): a
  new card type that names a member under another key must be added to
  `cleanup_feed_on_profile_delete()`.
- Explicit grants on every new object (`REVOKE ALL FROM PUBLIC`, then per-role
  grants). From 2026-10-30 Supabase stops providing default ACLs for new
  objects, which makes this mandatory (see standards.md and the open
  workstream below).
- Service-role-only tables (queues, scheduler state) revoke all access from
  `anon` and `authenticated`.

### 3.2 Column-level grants on `profiles`

`date_of_birth` is owner/admin/server-only. Both `anon` and `authenticated`
hold **column-level** SELECT grants on `public.profiles`
(`20260707180000_age_gate_dob_revoke.sql`). Consequences:

- Every new `profiles` column must ship an explicit column `GRANT SELECT` or
  every `select('*')` on profiles breaks app-wide (PostgREST expands `*`
  literally).
- Owners read their own row through the `profiles_self` view; visitors get a
  server-computed age via `get_profile_ages`. Never re-grant DOB.
- A column `REVOKE` is a silent no-op against a table-level grant; audit with
  `information_schema.column_privileges`.
- **Closed by `20270118100000`** (`email`, `contact_email` and `date_of_birth`,
  SELECT only). The count of 25 December was repeated on 29 December over three
  days: no iOS or Android app sends a request it would break. History:
- **Open from 2026-07-07 until that migration:** the revoke was not in force. The P0 mitigation
  `20260707230000_temp_dob_regrant_native_compat.sql` restored
  `authenticated`'s SELECT and UPDATE on `date_of_birth`, and its revert
  condition (minimum required native build carrying the `profiles_self`
  client) was never met, so signed-in members can still read the raw date of
  birth of visible profiles. `anon` cannot. The account `email` column is
  readable by `authenticated` as well and was never revoked. Order to close
  both: the client stops reading them from `profiles` (done for
  `date_of_birth` on 2026-12-08), store builds ship, `min_version` is
  raised, then the revokes run with the adversarial read and write probes.
  The admin claims list reads claimant emails through
  `admin_get_profile_emails` since `20261208100000` (2026-12-08), so no client
  code reads `profiles.email` any more. Still open: store builds carrying the
  2026-12-08 client, `min_version` raised to them, then the closing migration.
  It is deliberately not in `supabase/migrations/` yet, so that a routine
  `db push` cannot apply it early. Its statements:

  ```sql
  REVOKE SELECT (date_of_birth, email) ON public.profiles FROM anon, authenticated;
  REVOKE UPDATE (date_of_birth) ON public.profiles FROM authenticated;
  ```

  **Measured 2026-12-25 on production's request log** (members' own requests
  only; our functions read as `service_role` and are not affected). Which
  requests would the revoke break? None from the iOS or Android apps, with
  about 250 members a day in them. On 20, 22 and 23 December, two members in
  all, each in a browser that still runs the old PLAYR website from its cache
  (`referer` `https://www.oplayr.com/`, `select=*` on `profiles`); none on the
  24th. `min_version` does not reach them and is not needed for this. The
  rehearsal below passed 8 of 8 on staging the same day. The founder closes it
  at the beginning of January 2027: repeat the count first, on normal days (a
  holiday says less). How to count: the project's unified logs,
  `source='edge_logs'`, JWT role `authenticated`, path `/rest/v1/profiles`,
  query with `select=*`, `email` or `date_of_birth`, grouped by
  `request.headers.referer`; one day per query.

  **Old domain, 2026-12-25:** `oplayr.com` expired in October 2026 and will be
  free to buy. Production's sign-in still accepted `oplayr.com/auth/callback`
  (with and without `www`) as a return address, so a new owner could have
  received a member's session. Both were removed the same day. Sessions have
  no end date, so the 256 still open from that address (all those started
  before the move of 19 March 2026, when no app existed yet, plus one later
  one seen in the request log) were ended too, with the founder's yes. A session
  started later on a cached copy and not used in the week of 18 to 25 December
  would have been missed. Rule: when a domain is given up, take it out of
  Supabase's redirect list and end its sessions first.

  **Found 2026-12-09 (staging trial of the revoke):** with those two
  statements alone every signed-in member loses their own profile (42501),
  because `profiles_self` had been `security_invoker` since `20260827093000`
  and so needed the column grants itself. `get_top_community_members` had
  also lost SECURITY DEFINER in `20261011140100`. Both are fixed by
  `20261209100000_owner_reads_survive_grant_closure.sql`, which must be live
  before the revoke. Standing rules that follow from it:

  - `profiles_self` runs as its owner (`security_invoker = false`,
    `security_barrier = true`, filtered to `auth.uid()`, SELECT-only for
    `authenticated`). The advisor flags it as a SECURITY DEFINER view; that
    is accepted. A migration that recreates the view (for example to add a
    column) must keep `security_invoker = false`.
  - A `CREATE OR REPLACE FUNCTION` silently resets SECURITY DEFINER when the
    new text omits it. Any function that reads `date_of_birth` or `email`
    from `profiles` must be SECURITY DEFINER and apply its own fences.
  - Rehearse the revoke with
    `supabase/tests/security/owner_reads_survive_grant_closure.probe.sql`,
    which applies it inside a rolled-back transaction, before running it for
    real. Never trial it on a shared database outside a transaction.

  The DOB write-guard triggers stay: since `20260711100000` they also enforce
  that a date of birth cannot change once set. After applying, check
  `information_schema.column_privileges` (a column revoke is a silent no-op
  against a table-level grant) and rerun the adversarial read and write
  probes.

### 3.2a An opportunity has no contact email or phone (founder 2026-12-26)

`opportunities.contact_email` and `contact_phone` are retired: anyone could read
them without an account. They stay, always empty, because installed apps read
every column in one request and save into them; `ignore_opportunity_contact()`
keeps nothing of what they send (`20261231100000`). The stored ones were cleared
without waking the table's triggers (`20261231110000`): copy that pattern for
any silent change to `opportunities`, since an ordinary UPDATE calls
`notify-vacancy`. Not to be confused with a profile's own `contact_email`.

### 3.3 SECURITY DEFINER functions

- 404 migration files define SECURITY DEFINER functions; 455 pin
  `search_path`. New functions must pin it.
- Pattern: actor check first (`auth.uid()`, `is_platform_admin()`, ownership),
  rule enforcement, write, history row, return.
- Functions that must not be callable by clients revoke EXECUTE from `anon`
  and `authenticated` and grant it to `service_role` only (example:
  `is_minor`).
- Scheduled jobs (`enqueue_*`, `send_profile_view_notifications`,
  `snapshot_*`) belong to that group since `20270117100000`: pg_cron runs them
  as `postgres`. A new job revokes EXECUTE in the migration that creates it.

- Admin portal safety reads (2026-12-25, `20261225120000_admin_portal_safety.sql`):
  `admin_get_safety` returns counts only (no names, no message text, never
  `spam_signals.sample_text`). Reads that show a person or a report's text are
  separate functions that write to `admin_audit_logs` on every call
  (`admin_get_report_detail`, `admin_get_watch_accounts`), so they are not
  `STABLE`. A decision on a report goes through `admin_act_on_report`, which
  requires a reason and refuses a second decision. A chat report never returns
  chat messages: only the reporter's own words. Probe:
  `supabase/tests/security/admin_portal_safety.probe.sql`.
- Admin portal, Uso (`20270108100000_admin_portal_usage_details.sql`): lists of
  the most active members and of who writes to whom show a name, a role and
  counts, never message text. Hockia's own accounts (`admin_base_own_accounts`)
  are left out of lists of names and still count in totals. Every opening of
  who writes to whom (`admin_get_usage_messages`) is written to
  `admin_audit_logs`, without names (Legal, 2026-12-24). No export. Probe:
  `supabase/tests/security/admin_portal_usage_details.probe.sql`.
- Admin portal, Gastos (`20270109100000_admin_portal_costs.sql`): `admin_costs`,
  `admin_cost_changes` and `admin_cost_limits` have no grants to `anon` or
  `authenticated`; admins reach them only through the functions. **This
  repository is public: never put an amount, a plan or an account detail in a
  migration, a test, a PR or a document.** The list is typed on the page. The
  server refuses text that looks like a card, an invoice or a key. The rollback
  deletes the list. Probe: `supabase/tests/security/admin_portal_costs.probe.sql`.

### 3.4 Hidden, blocked and frozen profiles

`profile_is_hidden(is_blocked, frozen_minor_at)` is true for admin-banned
accounts and frozen minors; `profile_is_uncontactable(...)` additionally
covers person accounts whose DOB-confirmation grace lapsed (organizations are
never uncontactable through that branch). Base RLS applies the predicate only
to direct table reads. **Every RPC, view, edge function or service-role read
that returns or counts people must apply it explicitly** (46 migration files
do). A 2026-07 audit found eight surfaces that leaked by omission; the
invariant is restated in the root `CLAUDE.md`.

**Base RLS uses the stricter predicate since 2026-12-24 (founder decision
2026-12-23, migration `20261224090000_hide_profiles_past_birth_date_deadline`).**
The three SELECT policies on `profiles` (signed-out, signed-in, publisher
reading an applicant) and the publisher's policy on `opportunity_applications`
now test `profile_is_uncontactable`, so a person account past its 14 days
without a birth date cannot be read by visitors; the owner and admins still
read it, and saving the date makes it readable again at once. Policies on
other tables use `profile_id_is_uncontactable(uuid)` (definer): members hold no
column grant on `date_of_birth`, so a policy sub-select naming it cannot run
as the member, and neither can an invoker-rights function
(`fetch_club_opportunities_with_counts` stays on `profile_is_hidden` in its
body and gets the stricter rule through RLS). Probe:
`supabase/tests/security/hide_profiles_past_birth_date_deadline.probe.sql`.

**Definer functions follow (migration
`20261224120000_hide_content_past_birth_date_deadline`).** 58 functions that
show or count people elsewhere (feed, comments, posts, references,
connections, viewers, conversation list, brand followers, search, the digests
and reminders sent to clubs, admin application numbers) were rewritten in
place from `profile_is_hidden(a.is_blocked, a.frozen_minor_at)` to
`profile_is_uncontactable(a...)`. **A new function that returns or counts
people uses `profile_is_uncontactable`**; `profile_is_hidden` is for the few
places listed in that migration's header (the "removed for spam" notice, an
invoker-rights function, narrow row variables). When you replace one of the
58 from an older migration's text, re-apply the swap: the older text carries
the looser predicate. Probes:
`supabase/tests/security/hide_content_past_birth_date_deadline.probe.sql` and
`message_guards_past_birth_date_deadline.probe.sql` (the three triggers on
messages and conversations: past the deadline a chat is refused in both
directions with the neutral sentences; inside the 14 days an existing chat
keeps working).

**Known gap, older than this work: stored counters ignore every hidden
rule.** The unread badge, friend count, comment count and like count are kept
by triggers and never test a predicate, so an account that is blocked, frozen
or past the deadline still counts in them while it is gone from the lists.
Production on 2026-12-24: 68 unread messages and 18 friendships from blocked
or frozen accounts; 0 unread messages and 7 friendships from the 14 accounts
past the deadline. Not fixed here.

**Member blocks and applicants (2026-11-27, founder decision "hide them in
both", migration `20261127120000_applicants_hide_blocked_pairs`).** A club
does not see, or count, an applicant in a block pair with it, whichever side
blocked: the publisher SELECT policy on `opportunity_applications` and
`get_my_roles_health` apply `is_blocked_pair(club, applicant)`;
`fetch_club_opportunities_with_counts` follows through RLS. Removing the block
brings the application back. Probe:
`supabase/tests/security/applicants_hide_blocked_pairs.probe.sql`. The
assistant connector has the same fence (§3.6a).

**Ban evasion (2026-11-10, migration `20261110150000_ban_evasion_guard`).**
An admin block also records the account's email in `banned_emails`
(normalised: lower-case, `+tag` removed, Gmail dots removed) and an unblock
removes it; the table is server-only (RLS on, no policies, no client grants).
A `BEFORE INSERT` guard on `profiles` refuses a new profile whose email, or
whose auth account's email, normalises to a banned one (`42501`,
`email_banned`). The entry has no foreign key, so it survives the account
being deleted. A new mailbox is not stopped by this:
`admin_get_ban_evasion_suspects()` (admin-only, shown on Admin › Member
blocks) lists unblocked accounts that share `events.anonymous_id` (strong) or
`events.ip_hash` (weak) with a blocked account. It never blocks by itself.

**A block closes access (2026-11-30, migration
`20261130120000_admin_block_ends_sessions`).** `admin_block_user` also sets
`auth.users.banned_until` 100 years ahead and deletes the member's
`auth.sessions` (refresh tokens cascade), in the same transaction. Supabase
Auth then refuses sign-in and token refresh with "User is banned", which the
app shows as "this account isn't available"; an access token already issued
lives until it expires (at most an hour). `admin_unblock_user` lifts the ban
unless the account is a frozen minor, whose ban belongs to the age gate. The
migration backfilled members blocked before it. Probe:
`supabase/tests/security/admin_block_ends_sessions.probe.sql`.

### 3.4b The reason for a block, and its email (2026-12-26 migration)

`admin_block_account` is the way in: reason, Terms section, text for the person,
internal note, email on or off, and the report it came from. Everything goes to
`account_block_notices` (server only). Do not put a reason anywhere else:

- `profiles.blocked_reason` is readable through the API, so it only says
  `recorded`; `admin_audit_logs` has who and when, never the reason.
- The club directory (`world_clubs`, `world_leagues`, `world_provinces`) keeps
  its rules on the tables (`20270103100000`): each change by an admin is written
  to `world_directory_changes` (no API access, 12 months), a new name or league
  reaches the linked members, and a row in use cannot be deleted by anyone, jobs
  included (`DETAIL = world_directory_in_use`, counts in `HINT`). Move what
  points to a club before deleting it. Deleting an account clears its id from
  those rows, whatever field it is in. Replaced crests keep their file until the
  change expires, so that it can be undone; the editor can delete it at once
  after a complaint or a rights claim (Legal, 2026-12-26).
- **Admin portal, Clubes** (`20270104100000`, `20270104110000`): every function
  checks `is_platform_admin()`; the inner ones are server only. A crest an admin
  uploaded and only the club's own account shows can be removed for good
  (`admin_remove_crest_for_good`): it leaves the account too, and the club waits in
  `world_crest_notices` (no API access, 12 months from the removal) until an admin
  writes to it. Nothing is sent by itself. With another uploader or another
  account showing it, the file stays. Assigning a league only fills what is empty.
- **Merging two repeated clubs** (`20270105100000`): `admin_merge_clubs` moves
  everything that points to the club that goes, in one transaction; the delete
  guard refuses if something was left. The club with an account always stays,
  and with two accounts it refuses. Nothing is posted and nobody is told:
  `profile_notifications` is never touched, because updating a row there can
  ring a phone again. `world_club_merge_rows` keeps the ids that moved for 12
  months (server only; an account that is deleted leaves at once, by foreign
  key). To put a merge back, as `service_role`, from the last one backwards:
  `SELECT world_club_merge_undo(<world_club_merges.id>);` it returns how many
  rows went back; the ones somebody changed since stay. `world_club_redirects`
  (old id, kept id) is the only part members can read. A crest left without a
  club can be deleted before the 12 months from Cambios, after a complaint. A new column that
  points to `world_clubs` has to be added to both functions.
- `admin_block_user(uuid, text)` stays for older admin pages: its text becomes
  the internal note and the email waits.
- The email is sent by `admin-actions` (`send_block_email`,
  `send_reopen_email`), which takes the row with `claim_block_email` first, so
  two clicks never send two. It uses `accountNotice` in `sendTrackedEmail`: an
  unsubscribe does not stop it, a bounce or a complaint does. A skipped send is
  written down as failed, never as sent.
  Each send carries an idempotency key (notice and text): the mail service
  delivers it once in 24 hours, however often it is retried. When there was no
  clear answer the state is `unknown` and the text can no longer change.
- Only a permanent bounce or a spam complaint stops an email about the person's
  own account (`account_mail_refusal`); a temporary bounce does not. If the email
  bounces after it left, `resend-webhook` puts it back as failed
  (`record_block_email_bounce`).
- The Terms section must fit the reason (`block_reason_fits_section`); section 9
  only goes with a risk to a minor. Keep it in step with `blockReasons.ts`.
- Frozen under-18 accounts never get it.
- Kept while the block is in force, then 12 months after it is lifted or the
  account is deleted (`purge_expired_block_records()`, daily, 03:29 UTC).
  `banned_emails` keeps the address and the date after that, nothing else.
- Client: a 403 `account_blocked` signs the person out (`lib/accountBlocked.ts`).

Probe: `supabase/tests/security/block_reason_and_email.probe.sql`.

### 3.4a A blocked account cannot write (2026-12-25)

An admin block bans the account and ends its sessions, but an access token
already issued stays valid for up to an hour. Two fences close that hour:

- **Data API:** `public.refuse_blocked_account_writes()` is the project's
  pre-request function (`pgrst.db_pre_request` on the `authenticator` role).
  It lets reads through and refuses every POST, PATCH, PUT and DELETE, which
  includes every function call, from a blocked account with HTTP 403 and code
  `account_blocked`. Requests with no signed-in member pass. PostgREST runs
  **one** pre-request function: a new check is called from inside this one,
  never set in its place.
- **Storage:** the pre-request function does not run there, so three
  restrictive policies on `storage.objects` refuse upload, change and delete
  when `public.current_account_is_blocked()` is true.

The error must carry `headers` in its detail or PostgREST answers PGRST121
instead of the 403 (found with real requests on staging; a proof run in SQL
cannot see it, so a change to this function is checked with a real request).

Edge functions that verify the session with the auth server already refuse an
ended session. Probe: `supabase/tests/security/evidence_not_deleted.probe.sql`.

**Held files (2026-12-25).** `held-files` is a private bucket with no access
rule on purpose: only the server's key reaches it. Never write a policy for it,
never sign a link to it, never add it to a deletion list. `file_holds` and
`file_hold_files` are written only by their own functions, and a return is
refused when nothing would show the file any more; `run_file_hold` can be run only by the
database owner. Steps: `operations.md`, "Hold one file". Probe:
`supabase/tests/security/hold_one_file.probe.sql` and `hold_endings.probe.sql`.
`kept_videos` and `reported_profile_photos` are server-only too: nobody is told
that a file is kept because of a report (`reported_files_kept.probe.sql`).

### 3.5 Age gate and 18+ rules

- DOB is captured once and immutable; minors are blocked at signup and
  existing accounts without a known DOB get a grace period before becoming
  uncontactable.
- Club-facing recruiting surfaces are 18+: invites require a known adult DOB
  (`send_invite`), club name search and suggestions are adults-only, youth
  roles are rejected. Minors are never exposed to recruiting.
- `age-gate` is the only anon-facing function for this flow and is IP
  rate-limited, fail-closed.
- Client drafts never store DOB: the autosaved form drafts in
  `localStorage` (set-up flows, the 3-step wizard, Edit profile, a role
  being posted) leave out date of birth, nationalities / passports and a
  role's category through `client/src/lib/draftPrivacy.ts`, on write and on
  read; a restored draft takes them from the profile or asks again
  (2026-10-25, CodeQL js/clear-text-storage-of-sensitive-data #32–#36).

### 3.6 Recruiting pipeline guards

- Clients only read `opportunity_invites`, `opportunity_offers` and the
  recruiting columns on `opportunity_applications`; status changes go through
  the SECURITY DEFINER functions (see architecture.md section 5).
- Guard triggers keep direct client writes inside the review states, keep
  conversation participants immutable, keep references from being flipped
  back to accepted, and prevent spoofed cards in messages and posts
  (`20260926100000_phase1_close_client_write_holes.sql`).
- Withdrawn applications are readable by the publisher but immutable.
- Offer terms are visible only to that club and that player.
- Spam limits on new conversations and invites are founder-specified and
  enforced server-side (daily caps, stricter in the first week).

### 3.6b A second role (player who coaches, coach who plays) (2027-01 migration, door closed)

`profiles.role` is the account's main role and never changes. A second role lives in `profile_extra_roles`, which is **closed to the app** (no grants, RLS on, no policies): it is read through `get_profile_extra_roles(ids)` and `get_my_extra_role()`, and written through `save_extra_role`, `remove_extra_role` and `set_extra_role_open`.

Rules that must hold for every later change:

- **A second role never recruits.** `is_recruiter` reads the MAIN role only. `coach_recruits_for_team` can be written by any member on their own row, so no rule may ever combine "either role is coach" with that flag.
- **Use `has_role(member, kind)`** (internal) or `my_roles_include(kind)` (the caller, for row policies) when a rule means "is a player" or "is a coach" for applying, videos, permits or a protection that depends on being a coach. Rules about recruiting keep `is_recruiter`.
- **Adding needs a confirmed adult**: main role player or coach, not blocked or frozen, birth date on file, 18 or over, and the door open (`app_settings.two_roles_door`: no row or `closed`, `test`, `coaches`, `all`). `two_roles_door()` returns what the caller can add or the reason. Closing the door stops new roles only.
- **Hidden means hidden here too.** The public read returns a role only while it is on, the profile passes `profile_is_uncontactable`, and the two members have not blocked each other. A removed role is returned to its owner only.
- **Applications say which role they were sent with.** `opportunity_applications.applied_as` (NULL = main role) and `role_facts` (a copy of the second role's facts) are written by the `trg_set_application_role` trigger, never by the app. They ride on the row, so the publisher's SELECT policy hides them with a hidden applicant. `get_application_role_facts(ids)` gives the club the live row while the role is on and the copy once it is removed.
- **Who can apply** is `my_roles_include(kind)` in the INSERT policy and `has_role` in `respond_invite`. The team rule of `check_application_eligibility` reads `gender` for main-role players and the player role's category for a second role.
- Probes: `supabase/tests/security/profile_extra_roles.probe.sql`, `application_role.probe.sql`.

### 3.6a Assistant connector functions (2026-11-25, founder decision 2026-11-24)

Migration `20261125100000_mcp_connector_read_functions`. The planned
assistant connector (members connect Claude to their own account) calls only
the eight `mcp_*` functions, as the signed-in member:

- Read only. Each answers for `auth.uid()` alone, returns a fixed field list
  (never date of birth, email, phone, last-active or internal flags) and
  applies the hidden-profile, test-account, block-pair and adult fences
  itself. Lists and counts use the same fence.
- Players get no counts, fit, levels or rankings. Fit (state only) and a
  player's level target go to the recruiter who owns the role; recruiter-only
  tools answer `{"error": "recruiters_only"}` to everyone else.
- `mcp_guard` (server only) checks the caller, the switch and the account
  state, then per-member limits through `check_rate_limit` (`mcp_<tool>` and
  60 calls an hour across tools; member search also 60 a day, ten per page,
  five pages, no total).
- 18+ (migration `20261127100000_mcp_connector_minors_and_blocks`, founder
  decision 2026-11-27): a player, coach or umpire must be adult by
  `profile_is_adult` to use the connector (unknown date of birth = not adult,
  so `account_unavailable`), and `mcp_get_member_profile` never returns a
  minor, even by a known id. Clubs and brands have no date of birth and are
  unaffected.
- Applicants in a block relationship with the club, either side, are left
  out of `mcp_list_applicants` and of the counts in
  `mcp_list_my_opportunities`.
- Switch: `app_settings` key `mcp_connector_enabled`, absent row = off.
- Probe: `supabase/tests/security/mcp_connector_read_functions.probe.sql`
  (31 checks; all passed on staging, rolled back, 2026-11-25; block and age
  cases B4, B5, Y1-Y4 added 2026-11-27; after the 20261127100000 apply, the
  full probe ran on staging 2026-11-27: 38 PASS, 0 FAIL, rolled back).
- The connector itself is `mcp-server/` (Cloudflare Worker, not deployed yet):
  it is the OAuth server the assistants see and keeps the member's Supabase
  session encrypted in the grant, so an assistant never holds a Hockia token.
  Members approve on `/oauth/consent` (client page for the Supabase OAuth 2.1
  server, where the Worker is the only registered client; dynamic
  registration off). Details and setup in `mcp-server/README.md`.

### 3.7 Test-account fencing

`profiles.is_test_account` is referenced by 234 migration files, 22 client
files and 29 edge-function files. Test content is routed to `notify-test-*`
functions that send only to env-configured recipients; analytics and
founder metrics exclude test rows.

## 4. Edge functions

| Concern | Control |
|---|---|
| Caller identity (user-facing) | `auth.getUser` on the bearer token in-handler, then role/ownership checks; 13 functions |
| Caller identity (database webhooks and cron) | `assertServiceRole(req)` requires a service-role JWT; 16 functions; `_shared/webhook-auth.test.ts` fails CI if one stops calling it |
| Third-party webhooks | Signature verification: Svix for Resend, HMAC for Cloudflare Stream |
| Logged-out links | Hashed single-use, expiring capability tokens (`_shared/action-tokens.ts`) |
| Gateway `verify_jwt` | Pinned per function in `supabase/config.toml` so deploys cannot flip it; functions that verify in-handler or receive third-party calls run with it off |
| CORS | Allowlist of app origins, Vercel previews and the native origin; open CORS only for public APIs and webhook handlers |
| Rate limiting | `check_rate_limit` RPC; fail-closed |
| Secrets | Read from `Deno.env`; never logged |
| Errors | Sentry envelope reporter; no PII in messages by convention |

Known gap: `notify-test-vacancy` and `notify-test-application` rely on the
gateway only; their blast radius is the configured test recipients.

## 5. Client-side controls

- Vercel headers (`client/vercel.json`): `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`,
  a restrictive `Permissions-Policy` and a Content-Security-Policy that
  enumerates Supabase, Sentry, PostHog, Google, Cloudflare Stream and video
  embed hosts; `frame-ancestors 'none'`, `object-src 'none'`,
  `base-uri 'self'`, `form-action 'self'`.
- Only `VITE_`-prefixed env vars are inlined into the bundle
  (`envPrefix` in `vite.config.ts`); a production build inlines the production
  URL and anon key so store binaries never carry staging values.
- The service worker never caches `/rest/v1/` responses (user-scoped data on
  shared devices).
- Google Analytics and PostHog are consent-gated, and since 2026-12-21 so are our own statistics on the web (`measurement()`, see `analytics-tracking-plan.md` 1.1); GA and PostHog are off on native and off for automated browsers;
  autocapture is disabled to avoid collecting names and message text.
- Open-redirect protection for auth returns (`lib/safeRedirect.ts`).
- Report and block flows exist for user-generated content
  (`components/ReportUserModal.tsx`, `components/safety/`).

## 6. Secrets: where they live (names only)

| Location | Secret names |
|---|---|
| Supabase function secrets (per project) | `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `CF_ACCOUNT_ID`, `CF_STREAM_API_TOKEN`, `CF_STREAM_WEBHOOK_SECRET`, `CF_STREAM_KEY_ID`, `CF_STREAM_JWK`, `SENTRY_DSN`, `LLM_PROVIDER`, `CLAUDE_MODEL` and the provider API keys, `TEST_NOTIFICATION_RECIPIENTS`, `BLOCKED_NOTIFICATION_RECIPIENTS`; platform-injected `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL` |
| Postgres Vault (production) | Secrets used by `run_storage_cleanup()` to call the cleanup function over `pg_net` |
| GitHub Actions secrets | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `PROD_SUPABASE_ANON_KEY` (manual uptime workflow only), `E2E_*_EMAIL`, `E2E_*_PASSWORD` |
| Vercel environment | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ENVIRONMENT`, `VITE_SENTRY_DSN`, `VITE_GA_MEASUREMENT_ID`, `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` |
| Cloudflare Worker secrets | `SUPABASE_ANON_KEY`, `RESEND_API_KEY`, `ALERT_TO` |
| Local only (gitignored) | `client/.env.local`, root `.env.local`, `~/.config/hockia/cloudflare.env` |

The service-role key must never appear in the client, in CI logs, in the
repository or in trigger definitions that are dumped into migrations.

## 7. Repository and supply chain

- gitleaks runs on every push and PR over full history; the allowlist covers
  only the CI placeholder key and generated types.
- `scripts/audit-check.mjs` fails CI on any high or critical advisory in
  production dependencies unless it is allowlisted with a justification and a
  review-by date; expired or stale entries fail loudly. The allowlist is
  empty.
- CI artifacts expire after 3 days; Playwright reports and build output are
  the only artifacts.
- Commit and PR text is neutral; no vulnerability detail, no user data.
- 2026-09-26 scan: the production service key was found nowhere outside live
  trigger definitions (repo, history, CI artifacts, disk).

## 8. Operational security

- Migrations are applied only via the Supabase CLI after a dry run; prod
  probes are rolled back SQL run by hand (see operations.md).
- Bulk updates on `profiles` must disable the `updated_at` trigger first
  (2026-08-28 incident).
- Breaking API changes (grant revokes, removed columns or RPCs) are gated on
  the oldest native client in the field (`app_version_requirements`).
- Staging and production have separate Supabase projects, separate Resend
  keys and webhooks (production only today), and should have separate
  Cloudflare Stream accounts (**assumption**: the per-account signing host fix
  in September implies staging now has its own; verify the three `CF_*`
  secrets differ between projects).

## 9. Open hardening workstreams

Named only; scope, findings and sequencing are tracked outside the public
repository (founder plan doc + session memory).

1. **Advisor hardening batch** - periodic review of function grants and
   `search_path` pinning against the Supabase advisor output.
2. **Service key off triggers** - move webhook authorization in trigger
   definitions away from embedding the service key.
3. **Oct 30 GRANT template + CI lint** - the CI lint exists since
   2026-10-02 (`scripts/check-migrations.mjs`, tables/views/functions);
   still open: a migration template, and sequences/types in the lint.
4. **Edge-function auth consistency** - one shared service-role assertion on
   every webhook-style function, covered by the source-reading regression test.
5. **`verify_jwt` consolidation** - done 2026-10-02: one source of truth in
   `supabase/config.toml` mirroring live production, guarded by
   `_shared/function-config.test.ts`; the one staging drift fix is listed
   in operations.md 2.3.1.
6. **Staging mail isolation** - staging gets its own transactional-mail key
   and webhook.

## 10. Incident history (what to learn from)

| Date | What happened | Control added |
|---|---|---|
| 2026-07-07 | A grant revoke broke every native client's profile fetch | Gate breaking API changes on `app_version_requirements.min_version` |
| 2026-07 | Eight DEFINER/service-role surfaces leaked hidden profiles | Hidden-predicate invariant on every people-returning surface |
| 2026-08-08 | Webhook functions were callable with the public anon key | `assertServiceRole` + source-reading regression test |
| 2026-08-27 | Analytics events readable by members; a DEFINER view made `profiles_self` writable | Policies fixed; advisor hardening batch |
| 2026-08-28 | Batch update re-stamped `updated_at` on 301 production profiles | Disable trigger for bulk writes; restore recipe |
| 2026-09-25 | Five client write paths exploitable | Guard triggers on direct client writes |
| 2026-11-18 | `create_user_post` had lost its rate limit, its video launch flag and its video kind guard since `20260920180000`, which rewrote it from an older body (found on staging and production with `pg_get_functiondef`) | `20261118170000` restores them, with a probe; rewrite a function from its latest body (standards.md §6 item 13) |
