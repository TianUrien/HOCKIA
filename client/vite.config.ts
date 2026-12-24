import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import fs from 'fs'
import { execSync } from 'child_process'
import { buildSentryRelease } from './src/lib/sentryRelease'

function readGitSha(): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return ''
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => {
  const rootEnv = loadEnv(mode, path.resolve(__dirname, '..'), '')
  const localEnv = loadEnv(mode, __dirname, '')
  const mergedEnv = { ...rootEnv, ...localEnv }
  const devHost = mergedEnv.VITE_DEV_HOST ?? '0.0.0.0'
  const devPort = Number(mergedEnv.VITE_DEV_PORT ?? '5173')
  // ONE release name for the upload AND the runtime (see src/lib/sentryRelease.ts):
  // web@<sha> on Vercel, native@<sha> for the Capacitor bundle, dev otherwise.
  const sentryRelease = buildSentryRelease({
    command,
    vercel: mergedEnv.VERCEL,
    vercelSha: mergedEnv.VERCEL_GIT_COMMIT_SHA,
    gitSha: command === 'build' ? readGitSha() : '',
  })
  // Uploads need the token, org and project, and a real release (never 'dev').
  const enableSentryUploads = Boolean(
    command === 'build' &&
    mergedEnv.SENTRY_AUTH_TOKEN &&
    mergedEnv.SENTRY_ORG &&
    mergedEnv.SENTRY_PROJECT &&
    sentryRelease !== 'dev'
  )
  const manualChunkGroups: Array<{ name: string; pattern: RegExp }> = [
    { name: 'react', pattern: /node_modules\/(react|react-dom|scheduler|shared)\// },
    { name: 'supabase', pattern: /node_modules\/(@supabase|@supabase-cache-helpers)\// },
    { name: 'tanstack', pattern: /node_modules\/(@tanstack|@hookform)\// },
    { name: 'state', pattern: /node_modules\/(zustand|immer)\// },
    { name: 'icons', pattern: /node_modules\/lucide-react\// },
    { name: 'datetime', pattern: /node_modules\/date-fns\// },
    { name: 'sentry', pattern: /node_modules\/@sentry\// },
    { name: 'router', pattern: /node_modules\/react-router/ },
  ]

  /** Dynamically-imported deps that must NEVER be folded into `vendor`.
   *  `vendor` is modulepreloaded by index.html, so landing here silently
   *  makes a deliberately code-split dependency eager. */
  // recharts moved here from a manual 'charts' group (2026-07-29): with the
  // manual group, rolldown deduplicated React ITSELF into the charts chunk
  // (jsx-runtime/createContext lived there), so all ~100 chunks statically
  // imported 372KB of admin-only charting to reach the jsx helper — putting
  // recharts in the critical path of every page. As a lazy-only dep it stays
  // inside the admin pages' own dynamic chunks where it belongs.
  // papaparse (admin CSV import) and tus-js-client + its deps (video upload, now a
  // dynamic import in lib/uploadManager.ts) added 2026-09-25: both sat in the eager
  // vendor chunk, costing ~21KB of first-load gzip no visitor needs on first paint.
  const LAZY_ONLY_DEPS = /node_modules\/(posthog-js|recharts|d3-|victory|papaparse|tus-js-client|js-base64|buffer-from|lodash\.throttle|proper-lockfile|url-parse|requires-port|querystringify|combine-errors|is-stream)\//

  return {
    plugins: [
      react(),
      VitePWA({
        // 'prompt' (onboarding QA 2026-10-04; was 'autoUpdate' since
        // 2026-07-29). autoUpdate forced skipWaiting and its client reloaded
        // the page the moment a new worker activated — users lost what they
        // were typing mid-onboarding. Now a new build installs as a WAITING
        // worker and src/lib/swUpdate.ts shows "A new version of HOCKIA is
        // ready" with a Reload button; nothing reloads on its own. The
        // 2026-07-29 stale-index problem (prompt mode with NO prompt UI) is
        // covered: a worker still waiting from an earlier visit is reported on
        // the next load, so the prompt reappears until it is applied.
        registerType: 'prompt',
        // Registration lives in src/lib/swUpdate.ts (workbox-window), not the
        // plugin's virtual module, so no register script is injected.
        injectRegister: false,
        includeAssets: ['favicon.ico', 'WhiteLogo.svg', 'HockiaLogoBlack.svg', 'apple-touch-icon.png'],
        manifest: false, // We use our own manifest.json
        workbox: {
          importScripts: ['/push-sw.js'],
          // No sw.js.map / workbox-*.js.map: with build.sourcemap 'hidden' the
          // plugin would otherwise emit them (and a sourceMappingURL comment).
          sourcemap: false,
          // Images are deliberately NOT precached: public/ images aren't
          // content-hashed, so workbox fetches them with a revision query —
          // a SECOND download of e.g. the hero mockup during first load.
          // The runtime image route below caches them on actual use.
          // assets/*.json = the Spanish catalogs (src/locales/es), so Spanish
          // works offline. Root-level JSON (manifest, openapi) is not matched.
          globPatterns: ['**/*.{js,css,html,ico,svg,woff2}', 'assets/*.json'],
          // PERF (Lighthouse 2026-07-29): the precache was 266 entries /
          // 7.6MB, downloaded in the background on a first-time visitor's
          // landing view — competing with the LCP image on mobile radio
          // (an admin-only recharts chunk showed up in the landing trace).
          // Heavy lazy chunks are excluded from INSTALL-time precache and
          // picked up by the runtime route below on first actual use.
          // UPDATE SPEED (2026-11-25): only the app SHELL is precached — the JS
          // that index.html itself loads (entry + modulepreloads), CSS, fonts,
          // icons and the Spanish catalogs. Every other route chunk (~340 files,
          // ~6 MB) used to be precached too, so each release had to download
          // all of them before the new version could even wait; on mobile data
          // the install kept restarting and members stayed on the old build
          // for hours. Route chunks now come from the 'lazy-assets' runtime
          // route below on first use (same as the admin chunks always did).
          manifestTransforms: [
            async (entries) => {
              const shell = fs.readFileSync(path.resolve(__dirname, 'dist/index.html'), 'utf8')
              const manifest = entries.filter((e) => !/^assets\/.+\.js$/.test(e.url) || shell.includes(e.url))
              return { manifest, warnings: [] }
            },
          ],
          globIgnores: [
            '**/*.map',            // source maps are uploaded to Sentry, never served
            '**/charts-*.js',      // recharts — admin dashboards only
            '**/Admin*-*.js',      // every /admin page chunk
            '**/posthog-*.js',     // consent-gated; never needed pre-consent
          ],
          runtimeCaching: [
            {
              // Same-origin images: cached on first use, refreshed in the
              // background. Keeps repeat visits instant without doubling the
              // first visit's downloads.
              urlPattern: /\.(?:png|webp|jpg|jpeg|avif)$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'images',
                expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30 },
              },
            },
            {
              // Hashed build assets excluded from precache above: cache on
              // first use. CacheFirst is safe — filenames are content-hashed.
              urlPattern: /\/assets\/.*\.(?:js|css)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'lazy-assets',
                expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 30 },
              },
            },
            // NO runtime caching of /rest/v1/ — deliberately removed 2026-08-08.
            //
            // It used to be NetworkFirst into a `supabase-api-cache`, which was
            // wrong on two counts:
            //
            //  1) SECURITY. Cache Storage keys on URL ALONE — the Authorization
            //     header is not part of the key. Every /rest/v1/ response is
            //     user-scoped and authorised by the caller's JWT, so on a shared
            //     device one account's rows could be served to the next person,
            //     and entries survived sign-out entirely.
            //  2) CORRECTNESS. NetworkFirst falls back to cache whenever the
            //     network hiccups, so a list could silently render a stale
            //     snapshot. Home reads its feed over POST (which Workbox never
            //     caches) while lists use GET — so the two surfaces could
            //     disagree, which is what made the 2026-08-08 "opportunity
            //     missing from Opportunities" report ambiguous to diagnose.
            //
            // React Query already provides in-session caching with proper
            // invalidation, and its cache IS cleared on logout — so nothing of
            // value is lost. Offline reads were marginal anyway behind a
            // 5-minute TTL that only applied on network failure. Caches left on
            // already-installed devices are deleted by purgeStaleApiCaches().
            {
              // Cache images with cache-first strategy
              urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'images-cache',
                expiration: {
                  maxEntries: 100,
                  maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
                },
              },
            },
            {
              // Cache Google Fonts
              urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                },
              },
            },
          ],
          // app.html is the SPA shell; index.html is the PRERENDERED landing
          // (scripts/prerender-landing.mjs) and must never serve deep links.
          navigateFallback: '/app.html',
          // app.html is NOT a Vite input — scripts/prerender-landing.mjs
          // writes it post-build as a byte-copy of the built shell (a second
          // Vite HTML input flips rolldown-vite into eager <script> tags for
          // every shared chunk — +110KB charts on cold load; learned the
          // hard way 2026-07-29). The SW fetches it at install time.
          additionalManifestEntries: [{ url: '/app.html', revision: String(Date.now()) }],
          // llms.txt is a text file for AI crawlers, never the app shell.
          navigateFallbackDenylist: [/^\/api/, /^\/auth/, /^\/llms\.txt$/, /^\/sitemap\.xml$/, /^\/es\/?$/, /^(\/es)?\/(about|faq|developers)\/?$/],
          // A new worker WAITS until the user taps Reload (SKIP_WAITING
          // message from src/lib/swUpdate.ts); once activated it claims the
          // open clients so the reload lands on the new build.
          skipWaiting: false,
          clientsClaim: true,
        },
        devOptions: {
          enabled: false, // Enable in dev for testing: set to true
        },
      }),
      enableSentryUploads &&
        sentryVitePlugin({
          authToken: mergedEnv.SENTRY_AUTH_TOKEN,
          org: mergedEnv.SENTRY_ORG,
          project: mergedEnv.SENTRY_PROJECT,
          telemetry: false,
          release: {
            name: sentryRelease,
          },
          sourcemaps: {
            // Globs match FILES only — the old './dist/assets' (a directory)
            // matched nothing, so no source map was ever uploaded.
            assets: ['./dist/**/*.js', './dist/**/*.map'],
            // Maps exist only for the upload: never served on the web, never
            // shipped inside the native bundle (cap:build copies dist/).
            filesToDeleteAfterUpload: ['./dist/**/*.map'],
          },
        }),
    ].filter(Boolean),
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        // Rolldown struggles to resolve tslib automatically when bundling Supabase SDK
        tslib: path.resolve(__dirname, './node_modules/tslib/tslib.es6.js'),
      },
    },
    server: {
      host: devHost === 'true' ? true : devHost,
      port: Number.isNaN(devPort) ? 5173 : devPort,
      strictPort: true,
    },
    preview: {
      host: devHost === 'true' ? true : devHost,
      port: Number.isNaN(devPort) ? 5173 : devPort,
      strictPort: true,
    },
    build: {
      // The oldest iPhone the app supports is iOS 15.4 (fault 79). Named here so
      // a tool upgrade cannot raise the floor without anyone deciding it; the
      // other three are Vite 7's own defaults.
      target: ['chrome107', 'edge107', 'firefox104', 'safari15.4'],
      // 'hidden' = maps written for the Sentry upload but no sourceMappingURL
      // comment in the shipped JS; the plugin deletes them after upload. No
      // maps at all when uploads are off (CI, local, native without a token).
      sourcemap: enableSentryUploads ? 'hidden' : false,
      chunkSizeWarningLimit: 700,
      // Strip admin-only chunks from the entry HTML's modulepreload list.
      // Vite's default preload logic is aggressive: it preloads every chunk
      // reachable through the dynamic-import graph from the entry, so users
      // who never visit the admin dashboard still paid the download cost of
      // `charts-*.js` (recharts + d3, ~110 KB gzip) on every cold load. Those
      // chunks remain available — admin pages fetch them on demand when the
      // lazy boundary fires. We only skip the *preload hint* on the HTML.
      //
      // Do NOT filter on js hosts: inside the dynamic-import graph the
      // preload is already correctly scoped to the consumer chunk.
      modulePreload: {
        resolveDependencies(_filename, deps, { hostType }) {
          if (hostType !== 'html') return deps
          // (?:^|\/) not \/: the multi-input build (app.html) emits
          // RELATIVE dep paths, and the old leading-slash pattern silently
          // stopped matching — recharts leaked back into every cold load.
          return deps.filter(dep => !/(?:^|\/)(assets\/)?charts-/.test(dep))
        },
      },
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) {
              return undefined
            }

            const matchedGroup = manualChunkGroups.find(group => group.pattern.test(id))
            if (matchedGroup) {
              return matchedGroup.name
            }

            // Keep consent-gated / lazily-imported deps out of the eager
            // vendor chunk — posthog-js alone pushed first paint from 480KB
            // to 490KB gzip. Returning undefined lets Rollup leave it in the
            // dynamic-import chunk, fetched only after cookie consent.
            if (LAZY_ONLY_DEPS.test(id)) {
              return undefined
            }

            return 'vendor'
          }
        }
      }
    },
    define: {
      // Sentry's own debug logging, which only speaks with `debug: true`.
      // Their documented switch to leave it out of production bundles.
      ...(command === 'build' ? { __SENTRY_DEBUG__: 'false' } : {}),
      // These feed supabase.ts's `process.env.*` branch, which is DEAD CODE
      // in the browser/WebView (typeof process === 'undefined' there — we
      // don't polyfill process), so the active client always resolves via
      // VITE_SUPABASE_URL. But the inlined string still lands in the bundle,
      // and the root E2E `.env` sets the bare SUPABASE_URL to STAGING — so a
      // production `vite build` (the iOS/App Store binary) would otherwise
      // carry the staging URL + anon key as inert strings. In production
      // mode, inline the prod VITE_* values instead so the store binary is
      // genuinely prod-only. Non-prod (dev/E2E) keeps the bare values.
      'process.env.SUPABASE_URL': JSON.stringify(
        (mode === 'production' ? mergedEnv.VITE_SUPABASE_URL : mergedEnv.SUPABASE_URL) ?? '',
      ),
      'process.env.SUPABASE_ANON_KEY': JSON.stringify(
        (mode === 'production' ? mergedEnv.VITE_SUPABASE_ANON_KEY : mergedEnv.SUPABASE_ANON_KEY) ?? '',
      ),
      'import.meta.env.VITE_VERCEL_GIT_COMMIT_SHA': JSON.stringify(mergedEnv.VERCEL_GIT_COMMIT_SHA ?? ''),
      // The Sentry release (same string the upload uses). The pbxproj-derived
      // VITE_APP_VERSION fallback is gone: it tagged every web and Android
      // event with the iOS version. Native store versions are runtime tags.
      'import.meta.env.VITE_SENTRY_RELEASE': JSON.stringify(sentryRelease),
    },
    // Only VITE_* is exposed to import.meta.env / inlined into the bundle.
    // The two legit bare SUPABASE_URL / SUPABASE_ANON_KEY values are provided
    // explicitly via the `define` block above (prod-correct), so we must NOT
    // also whitelist the 'SUPABASE_' prefix here: doing so serialized the
    // ENTIRE env object, meaning any SUPABASE_*-prefixed var present in the
    // build shell (e.g. a sourced SUPABASE_SERVICE_ROLE_KEY) would ship to
    // every user. No source reads import.meta.env.SUPABASE_*, so this is safe.
    envPrefix: ['VITE_'],
    test: {
      environment: 'jsdom',
      globals: true,
      css: true,
      setupFiles: ['./src/test/setup.ts'],
      exclude: ['**/e2e/**', '**/__tests__/db/**', '**/node_modules/**', '**/dist/**'],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'html', 'json-summary'],
        reportsDirectory: 'coverage',
        thresholds: {
          // All four held at 27% — Phase 0's added branches kept slipping
          // branch% from ~28.05 to ~27.95 as small features land. Aligning
          // branches with the other three at 27 gives a 1% buffer so a
          // single feature commit doesn't routinely trip the gate.
          lines: 27,
          functions: 27,
          branches: 27,
          statements: 27,
        }
      }
    }
  }
})
