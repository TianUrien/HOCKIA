import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.inhockia.app',
  appName: 'Hockia',
  webDir: 'dist',
  // Capacitor's default WebView origin on Android is https://localhost.
  // Google Places (and any other HTTP-referrer-restricted API key) rejects
  // that origin because it isn't in our *.inhockia.com allowlist. Setting a
  // custom hostname makes the WebView serve from https://app.inhockia.com
  // (intercepted locally by Capacitor — never actually resolved by DNS), so
  // the Referer header matches the existing allowlist. Cloud Console must
  // also include https://app.inhockia.com/* in the Places key's allowed
  // referrers — without that, this change does nothing.
  android: {
    hostname: 'app.inhockia.com',
    // WebView canvas before the first web paint = the launch artwork's bottom
    // colour, so the hand-off from the native splash can never flash white.
    // Once the page paints, html/body (white in the app) cover it.
    backgroundColor: '#fbfafd',
  },
  ios: {
    scheme: 'HOCKIA',
    // Device lab only (tools/devicelab/build.mjs sets HOCKIA_LAB=1 at `cap
    // sync`): lets Appium reach the WKWebView DOM. Store builds never set it,
    // so the shipped WebView stays non-inspectable.
    webContentsDebuggingEnabled: process.env.HOCKIA_LAB === '1',
    // Mirror the android.hostname above so the iOS WKWebView serves from
    // https://app.inhockia.com instead of the default https://localhost.
    // Without this, the Places API key (HTTP-referrer restricted to
    // *.inhockia.com) would reject every autocomplete request from iOS
    // — same Vincent-style symptom we hit on Android. iOS isn't live yet,
    // so there are no installed users to silently sign out.
    hostname: 'app.inhockia.com',
    // 'never': the page handles the safe areas itself (viewport-fit=cover +
    // env(safe-area-inset-*), see globals.css). 'automatic' made the scroll
    // view add its own top inset on top of that: measured on an iPhone 16
    // (2026-10-11), the web viewport shrank from 852 to 793 pt after the
    // first navigation, pushing every screen 59 pt further down.
    contentInset: 'never',
    // WKWebView + scroll-view colour before the first web paint. Was #ffffff,
    // which is what showed in the home-indicator band under the launch
    // artwork. Now the launch canvas (#fbfafd, rebrand 2026-10-25; was the violet
    // artwork's bottom row, #7b39ec).
    // After the page paints, WebKit repaints the scroll view with the
    // document's own background (white in the app; violet while the in-app
    // splash holds the launch canvas — src/lib/launchSplash.ts).
    backgroundColor: '#fbfafd',
    preferredContentMode: 'mobile',
  },
  plugins: {
    Keyboard: {
      // The web view keeps its full height under the keyboard: the app
      // lifts sheets and composers itself, with the keyboard, from the
      // plugin's will-show height (hooks/useKeyboardInset). 'native' shrank
      // the web view instead, and WebKit painted a stale frame of the page
      // over every sheet closing with the keyboard (issue 841, 2026-12-14).
      resize: 'none',
      resizeOnFullScreen: true,
    },
    SplashScreen: {
      // The native launch artwork (01-E · Violet editorial) stays up until the
      // web app reports its first frame is painted (src/lib/launchSplash.ts) —
      // no fixed duration, no artificial delay, and the in-app splash is the
      // same artwork so the hand-off is invisible.
      launchAutoHide: false,
      launchFadeOutDuration: 0,
      backgroundColor: '#fbfafd',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
      splashFullScreen: true,
      splashImmersive: false,
    },
    // Both plugins that paint the clock and the Android navigation buttons
    // follow the phone's dark mode by default and only hear from the page
    // later: in dark mode the icons turned white on the light launch artwork
    // (2026-12-17). The app is light only, so: LIGHT = dark icons, always.
    // Dark covers still ask for white ones (components/ui/CoverStatusBar).
    SystemBars: { style: 'LIGHT' },
    StatusBar: { style: 'LIGHT' },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
}

export default config
