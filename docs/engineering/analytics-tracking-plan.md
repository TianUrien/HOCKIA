# Analytics audit and tracking plan

Written 2026-10-15 from the production database (read-only), `client/src/lib/analytics.ts`,
`client/src/lib/trackDbEvent.ts`, `client/src/lib/attribution.ts`, the `ga4-funnel` edge
function and the admin Overview. Audience: the founder reading the admin portal. Every
number below is a query result over the stated window, not an estimate.

## 1. What is measured today

| Layer | What it is | Where it lands | Coverage | Gating |
|---|---|---|---|---|
| **Supabase events** (first party) | `trackDbEvent(name, …)` → RPC `track_event` → table `events`; the admin reads the view `analytics_events` (drops Playwright rows and test accounts) | Postgres, 52,713 rows all-time, 20,321 in the last 30 days | Web, PWA, iOS and Android, signed-in and anonymous | Web: cookie consent since 2026-12-21 (see 1.1). Apps: none. IP stored only as a salted hash; no PII in properties |
| **GA4** (`G-NE620GQKTX`) | `trackEvent({action, …})` → `gtag`; 42 actions defined | Google Analytics | Web only, and only after cookie consent | Consent; also blocked by ad blockers |
| **Attribution v2** | First touch captured on first visit, written at registration (`signup_attribution`), rules in `attribution_channel_rules` (web: only with cookie consent since 2026-12-21); short links `/l/<code>` log `short_link_clicks`; Play Install Referrer on Android | Postgres | Every registration | None |
| **PostHog** | SDK installed and consent-gated, mirrored from `trackDbEvent` | Nowhere: no production key | 0 | — |
| **Sentry** | Errors and performance | Sentry `playr-6m` | All platforms | — |

Supabase is the system of record for product decisions. GA4 is a consent-limited sample of
the anonymous web top-of-funnel and should be read as such.

### 1.1 Web numbers from 2026-12-21 are consent-limited

`measurement()` in `client/src/lib/cookieConsent.ts` decides: `on` (accepted, or a native app),
`held` (not answered: events wait in memory, nothing stored) or `off` (declined). It gates
`track_event`, time in the app, signup attribution and Sentry replay. So web visits, sessions,
retention, time in the app and signup sources drop when this ships, without any change in real
use: do not compare them with earlier weeks. A person who signs up without accepting has no
measured source.

`MEMBER_FEATURE_EVENTS` in `trackDbEvent.ts` are the exception, because members see them
(viewers, opportunity views, brand results): sent for signed-in members only, without session id,
visitor id, device or source. A new event that feeds a member-facing screen must be added there.
Presence is the other exception: a signed-in web member without consent calls `record_presence`
every 2 minutes, because `enqueue_message_digests` skips members seen in the last 5 minutes. It
overwrites one timestamp per member in `message_presence`, deleted once it is an hour old: no history, no session, no statistics.
No report may read it. These members are absent from the engagement tables, so investor and admin
engagement numbers for the web drop accordingly.

Sign-up source: people whose first page is a sign-up page are never asked before signing up, so
their source is lost even if they accept later (10 of the 149 web sign-ups with a known source,
90 days to 2026-12-21). Links in campaigns should point at the home page or an opportunity.

The admin's "same device" ban signal does not cover web members who decline; the network one does.

## 2. Findings

### 2.1 GA4 sees less than half of what happens
Last 30 days, same window: GA4 counted 8 "Sign-up CTA clicked" and 2 "Wall → clicked to
join"; Supabase counted 26 `registration_started`, 26 new auth users and 22 new real
profiles. Native apps never load GA4, and on the web consent plus ad blockers remove more.
**Decision:** keep GA4 only for landing-page reach (195 landing views / 30 d) and never put a
GA4 number next to a Supabase number without saying which is which. The admin already labels
the GA4 funnel "estimate"; keep it that way.

### 2.2 The recruiting loop is only half instrumented
Last 30 days: 3 roles posted · 295 role views by 113 people · 42 applications by 27 people ·
status mix `no_response 27, pending 11, shortlisted 2, maybe 1, rejected 1` · 2 invites and 0
offers all-time · 0 signings. The loop is the product's reason to exist and today only
`vacancy_view`, `application_submit`, `applicant_status_change` (5 events) and `invite_sent`
are events. Shortlisting, offers, decline reasons and signings are state in tables, with
timestamps, so they can be charted without new client events — but the admin does not chart
them yet. **Decision:** build the loop as one funnel from tables (section 4) and add
server-side events for the three transitions that have no timestamp of their own.

### 2.3 Attribution: most sign-ups are inferred, not measured
Last 90 days by method: `backfilled 54, none 23, referrer 16, install_referrer 5, snapshot 4,
migrated 2, legacy_client 1, utm 1`. Only 22 of 106 (referrer + install referrer + utm) were
measured at the moment of first contact; "none" (23) are app installs with no prior web
visit, which iOS cannot attribute. Short links exist for 9 placements and had 9 clicks in
30 days. **Decision:** bio/story/DM links must point at the web (`/l/ig`, `/l/ig-story`, …),
not straight at the stores, until Apple gives an install referrer; report the Instagram share
from `first_touch_source = instagram` only, and label app-store-only installs as unmeasured.

### 2.4 Naming and dead code
- `quick_action.message_clicked` (dot-separated, last seen 2026-09-19) is a legacy name
  next to `message_send` / `conversation_start`. Retire it.
- `profile_preview` (730) and `profile_view` (723) are two surfaces (Community preview card
  vs full profile). Keep both, document both.
- GA4 trackers `trackProfileUpdate`, `trackProfileStrengthMilestone`, `trackMediaUpload`
  are exported and never called; the Supabase `profile_edit` event (28 / 30 d) is the one
  the dashboards use. Delete the three GA4 ones.
- `page_view` + `session_start` are 69% of all rows (13,943 of 20,321 / 30 d). Fine at this
  size; revisit retention of `events` when it passes ~1 M rows.

### 2.5 Things that are healthy
- Onboarding: 26 started → 22 profiles → 18 `onboarding_completed` (82%), consistent across
  events, `profiles` and the admin funnel.
- Engagement: MAU 149 (command centre) vs 146 profiles with `last_active_at` in 30 d.
- Notifications: 509 `notification_click` by 85 people; CTR per kind is on the Overview.
- Privacy: no PII in event properties, IP hashed with a salt, GA4 behind consent.

## 3. Event dictionary (Supabase, in use)

Names are `object_action`, lowercase with underscores. Properties are event-specific; the
RPC promotes `session_id`, `anonymous_id`, `device`, `browser`, `referrer_source`, `utm` to
columns.

| Event | Fires when | Key properties | Informs | 30 d |
|---|---|---|---|---|
| `page_view` | Route change | path | Reach per screen | 11,823 |
| `session_start` | App/tab opens | platform | DAU/WAU/MAU, sessions | 2,120 |
| `registration_started` / `registration_from_wall` | Sign-up form opened / from a sign-up wall | wall kind | Funnel top | 26 / 2 |
| `onboarding_step` / `onboarding_completed` | Each onboarding step / finish | step, role | Onboarding completion by role | 84 / 18 |
| `login` / `login_wall_shown` | Sign-in / wall shown to a guest | method | Guest friction | 106 / 15 |
| `profile_view` / `profile_preview` / `profile_edit` | Full profile / Community preview / own edit | target role | Profile demand, completion | 723 / 730 / 28 |
| `vacancy_view` / `opportunity_create` / `application_submit` / `applicant_status_change` / `invite_sent` / `invite_declined` | Recruiting loop | opportunity_id, status | North star | 295 / 3 / 42 / 5 / 2 / 0 |
| `conversation_start` / `message_send` | Messaging | — | Connections | 162 / 253 |
| `friend_request_send` / `friend_request_update` | Friends | — | Network | 238 / 16 |
| `post_impression` / `post_create` / `post_like` / `post_comment_create` / `post_delete` | Feed | kind | Content | 392 / 3 / 4 / 0 / 0 |
| `notification_click` | Push or in-app notification tapped | kind | Notification CTR | 509 |
| `search` / `search_result_click` | Hockia AI search | intent | AI usage (1 query / 30 d in `discovery_events`) | 24 / 3 |
| `hockia_ai_answer_rated` | Thumbs up / down under a Hockia AI answer (2026-12-02) | rating | Answer quality. The rating itself, with reason, note, question and answer, is in `hockia_ai_feedback`; read it at `/admin/hockia-ai-feedback` | new |
| `cta_click` / `home_module_click` / `landing_scroll_depth` | Landing and Home | placement | Landing conversion | 56 / 37 / 270 |
| `home_card_impression` / `home_card_click` / `home_feed_scroll` / `next_step_impression` / `next_step_action` / `profile_viewers_view` / `congrats_toggle` / `feed_item_comment_create` | Home v1 (§4.6, 2026-10-19) | module_id, position, item_type, destination, source, surface | Home rethink | new |
| `app_rating_prompt_*` | Rating prompt | — | Store ratings | 66 / 35 / 2 |
| `reference_request` / `reference_respond` / `reference_*` | References | — | Trust loop (1 request / 30 d) | 1 / 0 |
| `product_view` / `brand_product_click` | Brand pages | — | Brand value | 6 / — |
| `quick_action.message_clicked` | Legacy, retire | — | — | 26 |

GA4 mirrors a subset under its own names (`sign_up`, `sign_up_start`, `onboarding_complete`,
`vacancy_view`, `application_submit`, `message_send`, …); see `lib/analytics.ts`.

## 4. Plan

### 4.1 Admin: recruiting-loop funnel from tables (no client change)
One admin RPC `admin_get_recruiting_funnel(p_days)` built from `opportunities`,
`analytics_events.vacancy_view`, `opportunity_applications` (`applied_at`, `status`,
`signed_at`), `opportunity_invites` (`sent_at`, `responded_at`) and `opportunity_offers`
(`sent_at`, `responded_at`): roles posted → viewed → applied → shortlisted → invited →
offered → signed, with people counts and median time between steps. Shown on the Overview as
a funnel chart in place of the six North Star tiles. This is the one chart that answers
"is the product working".

### 4.2 Server-side events for transitions without a timestamp
Triggers on `opportunity_applications` (status change → `application_status_changed` with
`from`, `to`), on `opportunity_offers` (insert → `offer_sent`, response → `offer_responded`)
and on the signing confirmation (`signing_confirmed`). Written into `events` by the database
so they cannot be lost to a closed tab, and the client `applicant_status_change` event is
then removed. Admin-gated reads only.

### 4.3 Attribution
- Instagram and other placements: web landing links only (done for `ig`, `ig-story`, `ig-dm`,
  `ig-reel`, `ig-app` exists for the stores when needed).
- Add "attribution method" (measured vs inferred vs unmeasured) as a small donut on the
  Attribution page so the share of guessing is visible.
- Weekly query for the Instagram agent: `signup_attribution` where
  `first_touch_source = 'instagram'` grouped by `link_id`, `first_touch_campaign`, joined to
  `profiles.role` and `onboarding_completed`.

### 4.4 Clean-up
- Delete `trackProfileUpdate`, `trackProfileStrengthMilestone`, `trackMediaUpload` (GA4).
- Remove the `quick_action.message_clicked` emitter.
- Mark GA4 conversions: `sign_up`, `onboarding_complete`, `application_submit`,
  `message_send` (Admin → Events in GA4; no code).

### 4.5 PostHog
Not switched on. GA4 + Supabase already cover reach and product events; PostHog would add
session replay and funnels on the same events at the cost of a second consent-gated SDK and
another place to look. Decision deferred until there is a question the admin cannot answer.

### 4.6 Home v1 instrumentation — added 2026-10-19
Source: `docs/product/user-research.md` › Gaps 1–8 (Home usage analytics, 2026-10-19) and
the founder's choices the same day: events land in Supabase `events` (mirrored to PostHog
when it has a key), GA4 untouched; feed depth as 25/50/75/100 % milestones plus the last
card seen; the "New signing" item type stays until two weeks of data say otherwise.
Code: `client/src/lib/homeInstrumentation.ts`, `client/src/lib/navSource.ts`, the Home v1
components, `OpportunityDetailPage`, `submitApplication`, push tap handlers.

| Gap | Event / field | Fires when | Properties |
|---|---|---|---|
| 1 | `home_card_impression` (entity `feed_item`) | A feed card nears the viewport, once per card per session | `module_id` = `v1_feed`, `position` (0-based index), `item_type` |
| 2 | `home_module_impressions` rows (table) | A Home v1 module nears the viewport, once per hour | `module_id` ∈ `v1_next_step` 0 · `v1_people_new` / `v1_people_available` 1 · `v1_feed` 2 · `v1_roles_rail` 3 · `v1_end_of_feed` 4 · `v1_people_pymk` 5 · `v1_roles_rail_end` / `v1_people_available_end` 6 |
| 3 | `home_feed_scroll` | The member's deepest visible card crosses 25/50/75/100 % of the cards loaded so far (each once per Home visit) | `milestone`, `last_index`, `loaded`, `has_more` — 100 % means the last loaded card, not the end of the feed; `v1_end_of_feed` in the impressions table is the true end |
| 4 | `surface` on `post_impression`, `post_like`, `post_comment_create`, new `congrats_toggle`, new `feed_item_comment_create` | As before; `surface` is derived from the route (`home_v1`, `community`, `profile`, `pulse`, …) | `surface`; `congrats_toggle` adds `has` |
| 5 | `destination` on `home_module_click`; new `home_card_click` | A module or feed card tap that leaves Home or opens a sheet | `destination` with ids replaced by `:id` (`/opportunities/:id`, `/community`, `member_deck`, `compose`) |
| 6 | `source` on `vacancy_view` and `application_submit` (+ `via`) | Role page open / application sent | `source` ∈ `home_role_card`, `home_feed_card`, `home_next_step`, `opportunities`, `inbox`, `hockia_ai`, `push`, `direct`; `via` ∈ `apply_sheet`, `hockia_ai`. Carried by router state (`navState`) or `?src=` (push taps, web and native) |
| 7 | `profile_viewers_view` (entity `profile`) | "Who viewed you" opens on Your activity or the brand profile | `source` ∈ `home` (from the views card), `pulse`, `profile` |
| 8 | `next_step_impression`, `next_step_action` | The Next step card on screen / acted on | `key` = step family only (`photo`, `roles`, `views`, `quiet`, `checkin`, …), `action` ∈ `open`, `compose`, `confirm_availability`, `dismiss`, `surface` |

Why gap 8 is an event and not `pulse_items.seen_at`: since Home v1 (11 Oct) players, coaches
and clubs never see the Pulse item list — the Next step card and Your activity replaced it —
so `seen_at` is only stamped on the brand and umpire dashboards (`PulseSection`, which stamps
every loaded item whether or not it was scrolled to). The card impression is what members
actually saw. Dismissals still reach `mark_pulse_dismissed` for the check-in.

Questions these answer: which Home cards get seen and tapped, how far people scroll, which
surface starts role views and applications, and whether "who viewed you" is a reason to open
the app. First read after two weeks of data (≈ 2 Nov 2026).

### 4.7 Community vertical deck on phones (added 2026-10-21)

Source: founder ruling 2026-10-21, Figma 01 Community · "Vertical deck on phones" (notes card).
All five go to the DB event log through `trackDbEvent`, because GA4 is skipped inside the
native apps and the vertical deck only exists on phones. The classic deck (wider screens)
keeps its GA4 events (`community_deck_swipe`, `community_preview_open`).

| Event | When | Properties |
|---|---|---|
| `member_preview_open` | The deck opens from the grid (entity: the first member) | `source: grid`, `context` (list label) |
| `member_preview_swipe` | A page lands on another member (entity: that member) | `direction: next \| prev` |
| `member_preview_more_open` | "More" opens the details panel | `viewed_role` |
| `member_preview_action` | Message, Add friend, Shortlist or See full profile from the deck | `action`, `viewed_role`, `surface: photo \| details` |
| `member_preview_depth` | The deck closes | `members_seen` (distinct members shown in that open) |

Questions these answer: how many members a phone visitor sees per open, whether "More" is
used, and which surface (photo or details) starts a message or a friend request.

### 4.8 Ecosystem reach and relevant traffic (added 2026-11-10)

Source: founder 2026-11-10 ("HOCKIA is only for the field hockey ecosystem"). Admin page
`/admin/ecosystem`, RPC `admin_get_ecosystem_reach(p_days)` (admin-only, counts only).

- **Reach by country**: members by role (country = base country, else nationality) against
  the clubs in the world directory (`world_clubs`: total and claimed) and leagues known.
  The directory is what HOCKIA knows, not every club that exists; England and the United
  Kingdom are separate rows in `countries`.
- **Traffic by relevance** (sessions from `analytics_events`, 13 weeks):
  - `member`: a signed-in member was in the session.
  - `visitor_hockey_intent`: a visitor opened roles, profiles, Community, the world
    directory, sign-up or a tagged link, or took an action (CTA, search, registration).
  - `not_relevant`: crawler paths (`/apple-app-site-association`, `.well-known`, broken
    sitemap URLs) or a single legal-page view (store review, crawlers).
  - `unclear`: everything else (home only, one page and no action).
- First read (prod, 13 Oct to 9 Nov): 1,905 member sessions, 416 visitor sessions with
  field hockey intent, 444 unclear, 128 not relevant.

SEO for the same audience (same date): `/world/:code` and `/world/clubs/:id` are served by
`client/api/world-page.ts` with field hockey titles, descriptions and JSON-LD
(CollectionPage, SportsOrganization, BreadcrumbList); `/opportunities` leads with "Field
Hockey Jobs" (the top non-brand query in Search Console); the sitemap lists claimed clubs
and unclaimed clubs placed in a league.

### 4.9 Hockia AI profile builder ("Fill my profile") funnel (added 2026-11-15)

Source: production on 2026-11-15 (read-only). Since 2026-10-24 the builder had 7 reads by
5 members (5 with a CV) and 6 saves; 77 of 349 onboarded players and coaches had a career
on their profile. Reads and saves were tracked; how many members saw or opened the builder
was not. The founder chose to work on discovery and measurement first.

| Step | Event | Properties |
|---|---|---|
| Home / Your activity card on screen | `next_step_impression` | `key` = `career` |
| Card tapped | `next_step_action` | `key` = `career`, `action` = `open`, `surface` = `home_v1` or `pulse` |
| Own-profile Career card tapped | `profile_builder_entry_click` | `surface` = `profile_career` |
| Builder opened | `profile_builder_open` | `entry` (`home`, `profile`, or the surface Hockia AI was opened from) |
| Something attached | `profile_builder_attach` | `kind` ∈ `cv`, `photos`, `link`; `count` |
| Sent to be read | `profile_builder_read` (existing) | `has_text`, `cv`, `photos`, `links` |
| Proposal shown | `profile_builder_proposed` | `items`, `career`, `career_matched`, `cv` |
| Read failed | `profile_builder_read_failed` | `reason` ∈ `limit`, `unavailable`, `cv_too_large`, `nothing`, `error`; `cv` |
| Saved | `profile_builder_saved` (existing) | `saved`, `failed`, `career` (new) |

The Home card ("Add your clubs", "From your CV or a few lines") shows to players and
non-recruiting coaches whose `career_entry_count` is 0, after the views card and before the
"Complete your profile" tip. No file name, text or extracted content is ever sent as a property.

### 4.10 Members without an email (added 2026-12-25)

Apple can sign a person in without giving an email (2 of 1,290 accounts on 2026-12-25).
Decision it informs: whether asking on Home is enough, or those members stay out of reach.

| Step | Where | Properties |
|---|---|---|
| Accounts without an email | `auth.users` with no `email` (query, not an event) | |
| Card on screen / tapped / "Not now" | `next_step_impression`, `next_step_action` | `key` = `email`, `action` ∈ `open`, `dismiss` |
| Link sent | `account_email_link_sent` | `surface` ∈ `home`, `activity`, `settings` |
| Confirmed | `auth.users`: members with the event above who now have an `email` | |

The address is never in an event.

## 5. Conventions and QA
- Names: `object_action`, lowercase, underscores; context in properties, not in the name.
- Every new event lands in this file with the decision it informs; an event nobody reads is
  removed.
- Never put PII in properties (names, emails, free text). The RPC hashes IPs.
- Test accounts (`profiles.is_test_account`) and Playwright (`properties.is_automated`) are
  excluded by the `analytics_events` view; new admin queries must read the view, not `events`.
- Rates divide a numerator and denominator over the same closed window; cohorts still inside
  their window are "pending", not failed (the retention service already does this).
- Check after a release: `select event_name, count(*) from analytics_events where created_at >
  now() - interval '1 day' group by 1` must still list the events the release touched.

## Home module positions after 2026-11-18

Source: Home layout change of 2026-11-18 (goal, gear and people moved after the first feed
item). Module ids and their `position` values are unchanged so earlier numbers stay
comparable by id; from this date `v1_people_new` and `v1_people_available` are seen after
the first feed card, so their impressions depend on the feed having at least one item
scrolled past. Compare them by date, not across it.

## Share on Home prompt (added 2026-11-18)

Source: production on 2026-11-18 (read-only). In the 8 days after the 2026-11-10 "facts only"
ruling members wrote 1 post and added 18 photos and 17 videos to their profiles. The founder
chose to offer a Home post at the moment of the upload. Opening the post composer from Home
is still not tracked; closing it with photos is (next section).

| Step | Event | Properties |
|---|---|---|
| Prompt on screen after the owner adds photos to their profile | `share_to_home_prompt` | `action` = `view`, `media_type` = `photo`, `count` |
| "Share" tapped (composer opens with the photos) | `share_to_home_prompt` | `action` = `accept` |
| "Not now" tapped | `share_to_home_prompt` | `action` = `dismiss` |
| Post created from the prompt | `share_to_home_prompt` | `action` = `posted` (the usual `post_create` fires too) |

Videos (added 2026-11-18, same event with `media_type` = `video`, `count` = 1). The prompt
appears after the owner uploads a highlight they made public, never for a video limited to
clubs and coaches or for a full match. It also needs video posts switched on
(`video_posts_enabled()`, an `app_settings` row) and a file that fits a post (100 MB, 3
minutes; a profile highlight may be 1 GB and 10 minutes). The file is uploaded a second time
as a Home video post (`player_videos.kind = 'post'`), because a post cannot reference a
profile highlight.

Source: production on 2026-11-18 (read-only, hidden and test profiles excluded). The
`video_posts_enabled` row is absent, so video posts are off and this prompt does not appear
there yet; staging has it on. 77 public highlights are ready (33 members), 17 of them added
since 2026-11-10, and 74 of the 77 are 3 minutes or shorter (length only; file size was not
measured). 43 more highlights are limited to clubs and coaches and are never offered.

## Recruiter outcome and problem reports (added 2026-11-21)

Source: `docs/product/proposals/recruiter-satisfaction.md`, phase 2 (founder ruling 2026-11-21). Supabase `events` through `trackDbEvent`.

| Event | Entity | Properties | Fired when |
|---|---|---|---|
| `role_outcome_asked` | opportunity | `via: close \| expiry` | The close sheet opens, or the "Closed. Did you fill it?" banner is shown for a role that closed on its own |
| `role_outcome_answered` | opportunity | `via`, `outcome: filled_hockia \| filled_elsewhere \| still_looking \| stopped_looking \| skipped`, `named_person: boolean`, `dismiss_count: 0 \| 1 \| 2` | The answer is saved, or the banner is closed with the X (`outcome: skipped`, `dismiss_count` 1 or 2) |
| `report_problem_open` | none | `surface: recruiter_roles \| applicants` | "Report a problem" is tapped on a recruiting screen |
| `help_moment_shown` | none | `moment: error_screen \| route_error \| search_empty \| ai_no_result \| settings_help \| feedback_form`, `screen` (the route pattern: only the fixed words of the route table, every other segment as `:id`, so no id, username, slug or token) | The "Ask Hockia" line is on screen; once per moment and screen per page load. Only fires when the member can open that chat (added 2026-11-21) |
| `help_moment_open` | none | `moment`, `screen` | "Ask Hockia" is tapped and the chat with the Hockia account opens |

The answer itself lives in `role_outcome_answers` (one row per role; recruiter and admins only). The event never carries who was signed, only whether a person was named. Answer rate = `role_outcome_answered` with an outcome other than `skipped`, over `role_outcome_asked`, per `via`.

## Hockia AI opens and suggestions (added 2026-11-21)

Founder ruling 2026-11-21: count the members who reach Hockia AI at all, and let Hockia AI start the conversation only when it has something real and new. Supabase `events` through `trackDbEvent`. Baseline before this (production, 30 days): about 7 of 210 active members used any Hockia AI action, and opening the sheet was not recorded.

| Event | Properties | Fired when |
|---|---|---|
| `hockia_ai_open` | `entry` (header, home, opportunities, profile, role, search, link), `mode` (chat, builder, apply, history, steps), `suggestion` (the kind that lit the dot, or null) | The sheet opens, from any entry point (one place: `GlobalHockiaAiSheet`) |
| `hockia_ai_suggestion_shown` | `kind: applicants_waiting \| profile_step \| new_opportunities \| campaign_ended` | The dot lights for a suggestion, once per member, kind and fact per app load |
| `hockia_ai_suggestion_click` | `kind` | The member taps the "New for you" row inside the sheet |
| `hockia_ai_campaigns_view` | `cards` (how many campaign cards were shown, 1 to 3) | A brand opened "How are my campaigns doing?" in Hockia AI and at least one campaign card was shown; once per opening, never for the empty or failed state (added 2026-11-21). The suggestion events above also carry `kind: campaign_ended` for brands |
| `hockia_ai_campaign_draft` | `result: draft \| unavailable \| limit`, `objective` (when a draft came back) | A brand sent its sentence to "Write a new campaign" in Hockia AI (added 2026-11-21). The sentence itself is never sent |
| `hockia_ai_campaign_draft_continue` | `brand_offer` (the saved draft), `objective` | "Continue in the editor": the draft was saved and the editor opens |

Reads: unique openers = distinct `user_id` on `hockia_ai_open`; by entry point = the same split by `entry`; dot effect = opens with a non-null `suggestion` over `hockia_ai_suggestion_shown`; follow-through = `hockia_ai_suggestion_click` over those opens.

The dot's rules live in `client/src/lib/hockiaAiSuggestion.ts`: recruiters, pending applications on their open roles (a new applicant is news; an answered one is not); players and coaches, a profile without a photo or a bio, then opportunities for their role published since they last looked (seven days for a first look). Opening Hockia AI marks the fact seen on that device, so the same fact never lights the dot twice. No timer, no invented reason.

## Device recording (`user_devices`), 2026-12-24

Source: design's audit of the admin portal the same day, confirmed in code;
125 of 685 members active in 30 days had no device row in production.

- One row per member, platform (`ios`, `android`, `desktop`) and surface
  (`app`, `browser`, `installed_web`; NULL = an older client that does not
  say). Migration `20261224150000_device_recording_by_surface`.
- The client (`lib/trackUserDevice.ts`) names the surface from
  `getRuntimePlatform()`, never from the user agent: in-app browsers look like
  the native shell. It is called from `runSessionEffects` only once the
  profile row exists (the table references `profiles`), and it marks the
  session as recorded only when the call returned no error. supabase-js
  resolves with `{ error }`; it does not throw.
- Installed apps keep calling with three arguments; the fourth has a default.
  Web gets the fix at release, phones with the next store build.
- Do not use `profiles.last_platform` for retention: members with one visit
  often have no device, which inflates the result.
- Probe: `supabase/tests/security/device_recording_by_surface.probe.sql`.

## Unfinished post (added 2026-12-25, fault 82)

Source: production on 2026-12-25 (read-only). In 30 days 27 members picked photos in the post
composer and published nothing in the next hour; closing it dropped the photos. Now text,
photos and finished videos stay on the device for 7 days. These events carry no text.

| Step | Event | Properties |
|---|---|---|
| New-post composer closed with photos or videos in it | `post_composer_close` | `has_text`, `media_count` |
| Composer opened on a saved draft | `post_draft_restored` | `has_text`, `media_count` |

Read them as: closed with photos and restored later = a pause; closed and never restored = a
change of mind. Success is the share of accounts that pick photos and publish within a day.
Both follow the cookie answer, so on the web they count only members who accepted.
