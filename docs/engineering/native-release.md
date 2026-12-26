# Native release runbook (iOS and Android)

How a store build is produced, checked, symbolicated and verified. Written
2026-10-07 from `client/package.json`, `client/scripts/assert-prod-bundle.mjs`,
`client/ios/App`, `client/android`, `client/src/lib/sentryInit.ts` and the
release audit of 2026-10-05/06. The web half of a release is in
[operations.md](operations.md) section 2.4; this document is the native half.

Nothing here contains a credential. The Sentry token, org and project are
read from the environment (`client/.env`, gitignored) and are never printed.

## 1. What a build carries

| Item | iOS | Android |
|---|---|---|
| Version numbers | `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in `client/ios/App/App.xcodeproj/project.pbxproj` — **both** the Debug and the Release configuration | `versionName` and `versionCode` in `client/android/app/build.gradle` |
| Next build | **1.3.29 (43)** (2026-12-09; 1.3.28 (42) built that day) | **1.30 (33)** (2026-12-09; 1.29 (32) built that day) |
| Web bundle | `client/dist` copied by `npx cap sync` to `ios/App/App/public` (gitignored) | same, to `android/app/src/main/assets/public` (gitignored) |
| Native plugins | `client/ios/App/CapApp-SPM/Package.swift` (SPM, no CocoaPods, no `.xcworkspace`) | `client/android/capacitor.settings.gradle` + `app/capacitor.build.gradle` |
| Crash reporting | `SentryCapacitor` product from `@sentry/capacitor` (pulls `getsentry/sentry-cocoa` 9.28.0, exact) | `:sentry-capacitor` project (pulls `io.sentry:sentry-android` 8.50.1) |
| Signing | Team `TXN8KM3Q3B`, automatic signing, archive from Xcode | `client/android/key.properties` is gitignored; founder signs in Android Studio (Build → Generate Signed Bundle, keystore `hockia-release-key.jks`, alias `hockia`) |

One web bundle serves both shells. The shell and store version are therefore
runtime Sentry tags (`platform`, `app_version`, `app_build`), not part of the
release name.

The three Capacitor-generated files (`Package.swift`, `capacitor.settings.gradle`,
`capacitor.build.gradle`) are rewritten by `npx cap sync`; never hand-edit them.
Adding or removing a Capacitor plugin means `npm install`, `npx cap sync` and
committing those three files.

## 2. Crash reporting on native

Verified from `client/src/lib/sentryInit.ts` and `client/src/main.tsx`:

- Web: `@sentry/react` alone, unchanged.
- Native (`Capacitor.isNativePlatform()`): `@sentry/capacitor` wraps the same
  React SDK — `SentryCapacitor.init({ ...options, enableNative: true },
  SentryReact.init)`. The plugin installs the native SDKs (sentry-cocoa on
  iOS, sentry-android on Android) for crashes, app hangs and watchdog
  terminations, sends JS events through the native transport (offline
  caching), and syncs tags set from JS to the native scope.
- The native layer receives `dsn`, `enabled`, `environment`, `release`
  (`native@<git sha>`, the same string the source-map upload uses) and
  `tracesSampleRate`. Callbacks (`beforeSend`, `beforeBreadcrumb`,
  `ignoreErrors`) stay on the JS side; the native crash path has no PII
  scrubber, so keep PII out of tags and breadcrumbs.
- `enabled` is false in development or without a DSN; the native SDK is then
  not initialised either (same silence as the web).
- Session replay is never attached on native (Apple guideline 5.1.2); the
  Capacitor options type has no replay keys at all.
- Bundle cost, measured 2026-10-07 with the CI method (gzip of the eager
  chunks): 472.5 KB before, 478.2 KB with the plugin, against the 480 KB
  budget in standards.md. Loading the plugin lazily on native was measured
  at 476.2 KB — a 2 KB saving, because most of its weight is `@sentry/browser`
  code that lands in the shared `sentry` chunk either way — so it is imported
  statically and the native SDK is armed synchronously at startup. The
  eager set is now within 2 KB of the budget: the next first-load growth
  needs code-splitting, not a bump.

### Version pinning

`@sentry/capacitor` requires `@sentry/react` at **exactly** the version it
was built against (4.4.0 ↔ 10.69.0). `package.json` pins `@sentry/react`
without a caret and the plugin's postinstall (`scripts/check-siblings.js`)
fails `npm ci` if they drift. To bump, update both together:

```
UPDATE_SENTRY_CAPACITOR=1 npm install --save-exact @sentry/capacitor@<x> @sentry/react@<the version @sentry/capacitor@<x> lists in peerDependencies>
npx cap sync
```

then commit `package.json`, `package-lock.json` and the three generated native
files.

## 3. Symbols (readable frames)

| Layer | What Sentry needs | How it gets there |
|---|---|---|
| JavaScript (both shells) | Source maps for release `native@<sha>` | `npm run cap:build` runs `vite build` with `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` in the environment (`client/.env`). The Vite plugin uploads `dist/**/*.map` under `native@<sha>` and deletes the maps before `cap sync` copies `dist/`. With any of the three variables missing, the build succeeds **without** maps and every JS frame is minified: check Sentry → Releases → `native@<sha>` → Artifacts before archiving. |
| iOS native | dSYMs of the archive | The Release configuration uses `DEBUG_INFORMATION_FORMAT = dwarf-with-dsym`, so every archive contains `dSYMs/`. Upload them after archiving (step 7 below). |
| Android native | ProGuard/R8 mapping | Release builds are shrunk by R8. The AAB carries `mapping.txt`, so Play Console reads its own crash reports. Upload it to Sentry as well (`sentry-cli upload-proguard`) for readable Java frames there. |

### Uploading iOS dSYMs

`sentry-cli` is already installed (`client/node_modules/.bin/sentry-cli`, a
dependency of `@sentry/vite-plugin`), and `npm run sentry:dsyms` wraps
`sentry-cli debug-files upload`. It reads the org, project and token from the
environment, exactly like the Vite plugin.

```
cd client
( set -a; . ./.env; set +a; npm run sentry:dsyms -- "<path to>.xcarchive/dSYMs" )
```

The archive path: Xcode → Window → Organizer → right-click the archive → Show
in Finder, normally
`~/Library/Developer/Xcode/Archives/<YYYY-MM-DD>/App <date>, <time>.xcarchive/dSYMs`.
The subshell keeps the sourced variables out of your interactive shell; do not
`echo` or `cat` the file. Expected output ends with the number of debug files
uploaded. Confirm in Sentry → Settings → Projects → the iOS project → Debug
Files, where the app's UUIDs must appear.

Alternatives not configured (and why): the Sentry Xcode build phase would need
the token available to Xcode at archive time, which the repo does not provide;
the App Store Connect integration (Sentry pulls dSYMs automatically) needs an
API key created in App Store Connect — a founder decision.

## 4. Release checklist (ordered)

Run from the repository root unless noted. Every step is a gate: do not
continue past a failure.

1. `cd client && npm ci` — a clean install from the lockfile (also runs the
   Sentry sibling-version check).
2. Clear untracked files from `client/public` — `git status --porcelain
   client/public` must be empty. Anything there ships inside the binary
   (`cap:build` now refuses to package while this list is non-empty; see
   `client/scripts/assert-prod-bundle.mjs`). Move stray mockups and artwork
   out of the tree; do not `git add` them.
   The title font is the opposite case: the three Satoshi files are
   gitignored and must be there. `npm run build` fetches them (`prebuild`,
   `client/scripts/fetch-fonts.mjs`: `HOCKIA_ASSETS_TOKEN`, or off CI the
   GitHub CLI sign-in), and `cap:build` refuses to package without them
   (`client/scripts/assert-brand-fonts.mjs`, 22 Dec 2026: every store build up
   to 1.3.30 had shipped its titles in the fallback font). A script that calls
   `vite build` directly skips `prebuild`: run both scripts yourself, and check
   the native folder too, `node scripts/assert-brand-fonts.mjs ios/App/App/public`.
3. Bump the versions (section 1) in both Xcode configurations and in
   `build.gradle`; commit.
4. `npm run cap:build` with the three `SENTRY_*` variables in the environment.
   It builds, asserts the bundle is production-only (prod Supabase endpoint
   present, staging endpoint absent), copies `app.html` over `index.html` (the
   native entry must not be the prerendered marketing landing) and syncs both
   platforms. Confirm in the output that the Sentry plugin uploaded source maps
   for `native@<sha>` (and in Sentry → Releases).
5. iOS: open `client/ios/App/App.xcodeproj` in Xcode (the project, not a
   workspace — there is no Podfile), select the `App` scheme with "Any iOS
   Device (arm64)", team `TXN8KM3Q3B`, Product → Archive.
6. In the Organizer verify the archive reads version **1.3.17 (28)** before
   distributing.
7. Upload the archive's dSYMs to Sentry (section 3).
8. Distribute to TestFlight (App Store Connect → the build appears after
   processing, usually a few minutes).
9. Device checks on a real iPhone running the TestFlight build:
   - cold start online, then cold start offline (airplane mode) — shell loads,
     no white screen, splash hands off cleanly;
   - Google sign-in and Apple sign-in;
   - email verification link and password reset link opened from Mail land
     in the app;
   - photo, camera, video and "Take Video" on every upload surface (profile
     photo, gallery, highlights, posts, chat attachments);
   - push: received in the foreground, in the background, and a tap opens the
     right screen; signing out stops pushes;
   - safe areas and keyboard on the sign-in screen and in chat (top bar,
     back chevron, password field above the keyboard);
   - keyboard over sheets (since 1.3.24 / 1.25, 2026-11-06): the goal card's
     "Other…", Hockia AI's composer and "Fill my profile", Edit profile ›
     About, Settings › Send feedback. The field, its button and the sheet's
     header stay in view. Since 2026-12-14 (issue 841) `@capacitor/keyboard`
     uses `resize: 'none'`: the web view keeps its full height and the app
     lifts sheets (`useKeyboardInset`), the chat composer (`useSafeArea`)
     and form bottom bars (`--app-keyboard-inset`) with the keyboard, from
     the plugin's will-show height. Check also: closing a sheet with the
     keyboard up shows no frame of the page over the sheet, and the bottom
     nav hides while typing. On the web, `useKeyboardInset` and
     `useRevealFocusedField` (App) use the visual viewport;
   - deep link into the app;
   - report and block a member;
   - delete account;
   - About shows version 1.3.17 (28).
10. Sentry verification (section 5): one JS error and one forced native crash
    must appear under release `native@<sha>` with `platform` and `app_version`
    tags and readable frames.
11. Submit for review. After approval, set the soft update nudge on
    **production**: in the Supabase SQL editor,
    `update public.app_version_requirements set latest_version = '1.3.17', updated_at = now() where platform = 'ios';`
    (`min_version` stays as it is unless the founder decides to force an
    update — see operations.md on native rollback).
12. Android: in Android Studio with `JAVA_HOME` set to Studio's bundled JBR,
    Build → Generate Signed Bundle (release). Verify the AAB before upload:
    `jarsigner -verify` must not say "unsigned", the manifest must read
    `versionCode 20` / `versionName 1.18`, and the entry chunk hash inside the
    AAB must match `client/android/app/src/main/assets/public/index.html`.
    Studio writes to `~/hockia-build/release/`, and its "locate" link has
    opened a stale folder before. Upload to the Play production track, repeat
    the device checks and the Sentry verification on an Android device, then
    `update public.app_version_requirements set latest_version = '1.18', updated_at = now() where platform = 'android';`.
13. Record the release: commit the synced native files, tag per
    operations.md 2.5, and note the build numbers in the release summary.

## 5. Sentry verification

What must be true before the build is considered monitored (release audit,
founder ruling 2026-10-06: an installed SDK proves nothing — the events must
be seen):

1. A JS error from the native shell appears in the web project under release
   `native@<sha>`, environment `production`, tags `platform=ios` (or
   `android`), `app_version=1.3.17`, `app_build=28`, with the stack mapped to
   `src/` files (source maps from step 4).
2. A forced native crash appears under the same release and tags with
   symbolicated frames (dSYMs from step 7 on iOS; readable as built on
   Android).

### Triggering the two events

There is deliberately no UI for this. `src/lib/sentryInit.ts` exposes two
hooks on native builds only, reachable from a debugger attached to the
WebView:

```
window.__hockiaSentry.jsError()      // throws an uncaught Error on the next tick
window.__hockiaSentry.nativeCrash()  // SentryCapacitor.nativeCrash(): kills the process
```

The crash is reported on the **next launch** (native SDKs send crash reports
at startup), so reopen the app and wait a few seconds.

Getting a debugger onto a build that has symbols:

- iOS: the WebView is inspectable only in Debug builds unless
  `ios.webContentsDebuggingEnabled: true` is set in `capacitor.config.ts`,
  and only Release builds produce dSYMs. For the verification run set that
  flag, `npx cap sync ios`, edit the scheme (Product → Scheme → Edit Scheme →
  Run → Build Configuration: Release) and run on the iPhone from Xcode. Safari
  → Develop → the iPhone → HOCKIA opens the console. Upload the run's dSYM
  (`~/Library/Developer/Xcode/DerivedData/App-*/Build/Products/Release-iphoneos/App.app.dSYM`)
  the same way as an archive's. **Revert the flag and re-sync before
  archiving**: a store build must never be inspectable. The release name is
  baked at `cap:build` time, so this run reports under the same `native@<sha>`
  as the TestFlight build.
- Android: a release build is inspectable when `webContentsDebuggingEnabled`
  is true in `capacitor.config.ts` (same caveat: temporary). Chrome →
  `chrome://inspect` → the device → HOCKIA. Frames are readable without
  uploads because the build is not minified.

Then open Sentry → Issues, filter `release:native@<sha>`, and check both
issues: tags, environment, the mapped JS frames and the symbolicated native
frames. If the JS frames are minified, the maps were not uploaded for this
sha (section 3); if the native frames show only addresses, the dSYM upload
did not include this binary's UUID.

## 6. Traps collected from past builds

- Export ONLY the three `SENTRY_*` variables for `cap:build`. Sourcing the whole `client/.env`
  (`set -a; . ./.env`) also exports the staging `VITE_SUPABASE_URL`, and process environment beats
  `.env.production` in Vite — `assert-prod-bundle` then refuses the staging binary (19 Oct 2026).
  Use `export $(grep -E "^SENTRY_(AUTH_TOKEN|ORG|PROJECT)=" .env | xargs)`.
- The device lab syncs with `HOCKIA_LAB=1`, which writes `webContentsDebuggingEnabled: true` into the
  gitignored synced configs. `cap:build` without that variable resets it; confirm `false` in
  `ios/App/App/capacitor.config.json` before archiving.

- `npm run build && npx cap sync` is **not** `cap:build`: without the
  `app.html` → `index.html` swap the native entry is the prerendered landing.
- `assert-prod-bundle` matches the staging **endpoint**; the bare staging
  project ref appears legitimately in the bundle (`getEnvironment()`), that is
  not a leak.
- Gradle does not run on the system JDK here; use Android Studio's bundled
  JBR as `JAVA_HOME`.
- App Store Connect rejects symbols such as "✓" in the What's New field.
- Unsigned simulator builds launch black (-67056); Android 12+ keeps the system
  icon splash regardless of the in-app artwork.
- Installed apps pin their bundle: before any breaking server change, raise
  `app_version_requirements.min_version` and wait for adoption.

## Changes in 1.3.18 (29) / 1.19 (21) — 2026-10-10

Source: PRs #247–#249.

- **Android R8.** Release builds have `minifyEnabled true` and `shrinkResources true`. Rules live in `client/android/app/proguard-rules.pro`; Capacitor's consumer rules keep every plugin.
  - The signed AAB carries `mapping.txt`, so Play Console deobfuscates native crashes.
  - Sentry native Java frames stay obfuscated until a mapping upload is wired.
  - Before uploading, install the signed build on a real Android phone. Check launch, sign-in, the in-app browser (Google), camera upload and push.
  - **Accept an Android build only on the shrunk copy, on Android 13 or newer** (fault 86, 2026-12-26). R8 had removed Capacitor's annotation, so the notification dialog never opened, while every debug build worked. Test the copy from Play's internal test: the ask, Allow, Not now, the dialog closed with Back, and a push that opens its chat. Then once each: choose a photo, share, the back button, the keyboard, the badge.
  - `app/build.gradle` stops the build when that annotation is missing.
- **iOS `MainViewController`.** It replaces `CAPBridgeViewController` in `Main.storyboard` and registers the `AppSurface` plugin. After the native splash hides, the plugin turns the web view surface white.
  - Why: with `contentInset: 'automatic'` the layout viewport is 12 pt shorter than the screen.
- **Safe areas.** The body pads only the top inset. Screen-height layouts use `min-h-app-screen` / `h-app-screen`; see the note in `client/src/globals.css`.
- **Facebook switch.** The button follows `app_settings` key `facebook_login_enabled` at runtime, so no store build is needed to turn it on.

## Changes in iOS 1.3.22 (35) and Android 1.23 (25) — 2026-10-22

Source: main after release PR 407 (web releases v2026.10.21d, v2026.10.22 and PR 403/407). Everything
shipped on the web between 19 and 22 Oct reaches the apps here.

- **Community**: vertical deck on phones (one member per screen, details panel behind "More");
  desktop deck with arrows. Letter-only initials on the role gradient for members without a photo;
  clubs without a crest get a violet square with initials.
- **Design audit A and C**: notification ask once, as a sheet, after a moment of intent; no
  completeness % or tier words; no activity signals in recruiter views; soft-violet selected chips;
  no buttons on role cards; one deadline rule; sentence-case copy; light EU badge on light surfaces;
  role-aware actions (brands: Message + Invite as ambassador; browse-only notes for coaches on player
  roles, brands and umpires) and role-aware Hockia AI greetings; light status bar over photo heroes.
- **Quick wins**: sign-in captcha retry with a "Try again" card (Apple / Google offered); skeletons
  instead of spinners on the role page, profiles, Inbox Activity, the thread and club screens; role
  page preloads from cards and shows "Couldn't load this role" with Try again when offline.
- **Fit**: one "Strong fit / Possible fit" badge, never a percentage; recruiters only.
- Captcha: Turnstile runs on every auth call but is still **not enforced** in production. Decide on
  enforcement only after this build is checked on real phones (sign-in with Apple, Google and email).
- Device lab gate (2026-10-22, report `tools/devicelab/report/2026-10-22T09-32-46` plus the
  community re-run `2026-10-22T09-45-57`): all 8 core journeys pass on iPhone 17 Pro Max and Android
  small phone. Not run: iPhone 17e and iPad (lab WebView attach issue, not the app), Android medium
  phone and tablet (AVD start failure under Appium). The community journey was updated for the
  vertical deck (opens "More" before "See full profile").

## Changes in iOS 1.3.21 (34) and Android 1.22 (24) — 2026-10-19

Source: main 14b53642 (release #379). Everything shipped on the web between 16 and 19 Oct reaches the
apps here. Pre-flight audit and lab runs: docs/engineering/device-lab.md; findings in the 19 Oct memory.

- **Hockia AI**: apply with a drafted note, "Ask Hockia AI about this role", applicant summaries for
  clubs, chat history (90 days), choice cards with a recommended option, and next steps that add a
  photo, write a bio or add links — nothing saved without a tap.
- **Home**: the views cards open who viewed you ("View"); brand card no longer opens the composer.
- **Sign-in and sign-up**: the role step checks the session first (a lost sign-up on 17 Oct); the
  password rule matches production Auth; Turnstile bot check sent on every auth call (not yet enforced
  in production — enforce only after this build is on real phones). Apple sign-in works again
  (expired client secret renewed 19 Oct; renew before 2027-04-20).
- **Android only**: `allowBackup` off; https App Links for inhockia.com (`assetlinks.json` carries the
  Play app-signing certificate, Google verifier `linked: true`).
- **Stale-chunk recovery** after a web release; photo cards on Home fetch lazily (N+1).
- Verified by the device lab on iPhone 17 Pro Max and Android small phone (core, club, Hockia AI
  journeys), deep links on both, before archiving.

## Changes in iOS 1.3.20 (33) and Android 1.21 (23) — 2026-10-16

Source: main after the release of staging on 2026-10-16. Apple approved 1.3.19 (32) the same day; 33 follows with:

- Role page scrolls again on phones (PR #316): the CSS-hidden desktop dialog no longer mounts under the phone layout, so its body scroll lock is gone. Shipped on the web 16 Oct; this build carries it natively.
- Tablets get the phone layout (PR #320, ADR 0008): the WebView is held to 640 pt/dp and centred on iPad and Android tablets; phones unchanged.
- Android only: Material 3 bottom navigation and back arrow (PR #304), first shipped here.
- Android only: crisp launch icon. The Android 12+ system splash draws the launcher's foreground layer at 240 dp; ours was a 192 px bitmap (4x upscale, blurry on Samsung phones). The launcher foreground is regenerated per density from the brand logo (108 dp layer, 432 px at xxxhdpi) and the splash uses its own 288 dp icon (`drawable-*/splash_icon.png`, 1152 px at xxxhdpi), rendered from `public/brand/logo-png/hockia-logo-white-2048w.png` by a Playwright script. Re-render with the script in the PR description if the logo changes.
- Verified by the device lab (`tools/devicelab`) on iPhone 17 Pro Max, iPhone 17e, iPad Air 11, Android medium/small phone, Pixel Tablet before archiving.

## Changes in iOS 1.3.19 (32) — 2026-10-15

Source: main after release #298. iOS only (founder, 2026-10-14); Android stays on 1.19 (21).
Build 30 (main 53037a0d) was uploaded and submitted before the messenger fixes landed; it was pulled
from review and replaced by build 31 (same version — App Store Connect needs a new build number per
upload). Build 31 was then REJECTED by App Review (2.1a): it crashed at launch on iPadOS 27.0 and
iOS 27.0.1. Cause: the archive was made with Xcode 27, and the iOS 27 SDK refuses to launch an app that
still uses the app-delegate-only lifecycle ("Application failed to launch: UIScene lifecycle adoption",
reproduced on an iOS 27 simulator). Build 32 adopts UIScene: `SceneDelegate.swift` forwarding to
Capacitor's `SceneDelegateProxy` (Capacitor ≥ 8.5), `UIApplicationSceneManifest` in Info.plist (replaces
`UIMainStoryboardFile`), and `configurationForConnecting` in AppDelegate. Verified on iOS 27 iPhone 17
Pro Max and iPad Air 11-inch simulators, plus the `hockia://` deep link. **From now on: every archive made
with Xcode 27+ needs this; test a store build on an iOS 27 simulator before uploading.**

- **Messenger (#297).** Scrolling up no longer snaps back to the newest message; older pages load;
  replies arrive live. The last one needed migration `20261014160000` (messages and conversations in
  the `supabase_realtime` publication), applied on staging and production the same day — a realtime
  subscription on a table outside that publication is rejected server-side with "Unable to subscribe
  to changes", silently from the user's point of view.

- **Safe areas (#252).** `ios.contentInset` is `'never'`: the page pads its own safe areas. Fixes the blank band above every screen measured on an iPhone 16.
- **Web code since 1.3.18:** Community redesign, Home v1, Profile v2 and its QA fixes. No native plugin or package changes.

## Changes in Android 1.20 (22) — 2026-10-14

Source: main after #301 (same web code as iOS 1.3.19 build 31). First Android build since 1.19 (21) on
2026-10-10, so it carries everything in between: Community redesign, Home v1, Profile v2 and the
messenger fixes (#297). R8 stays on; the signed AAB carries `mapping.txt`.

## Gate: device lab green (added 2026-10-16)

Before `npm run cap:build` for a store build: `cd tools/devicelab && npm run build && npm run run -- --device all`. Every core journey must pass on all six devices; attach `report/<timestamp>/REPORT.md` to the release notes. A failure on the role page, the thread or a sheet blocks the build (the 15 Oct frozen role page shipped in iOS build 32 for lack of this gate).

## Changes in Android 1.32 (36) — 2026-12-29

Base: the 1.31 (35) store code, nothing from the web since. Branch `release/android-1.32`.

- **Notifications on Android 13+ (fault 86).** Two keep rules in `proguard-rules.pro`, and a build check. Shrunk builds could not open the dialog; R8 is on since 1.19.
- The count of asks starts from zero once on Android: the earlier ones could not open the dialog.
- Closing the system's dialog with Back is no longer read as a refusal (`lib/androidPushPermission.ts`). The app always asks the system; a phone counts as blocked only when the system refuses without its dialog, or after a second refusal.
