/**
 * AuthScreen — Log in (Figma "Landing v3" Log in 127:2141 desktop /
 * 127:2204 phone, approved 6 Oct 2026). OAuth first (Apple top per HIG),
 * then the email form as the fallback — visible immediately, because a
 * returning member with a password wants the field without an extra tap —
 * with "Forgot password?" and the magic-link alternative.
 *
 * Behaviour, copy and the auth flows (OAuth round-trip, password, magic
 * link, `?next=` preservation, errors) are unchanged from the 04 Player
 * screen; only the layout and styling follow the web spec (AuthPage).
 *
 * Sign-up no longer lives here: the account-first flow (founder rulings
 * 2026-10-03) is /signup (First run) → /signup/email (Create with email) →
 * Choose your role → Set up. This screen is sign-in only.
 */

import { accountUnavailableMessage, isAccountUnavailable } from '@/lib/oauthErrorMessage'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { networkErrorCopy } from '@/lib/networkCopy'
import { useNavigate, useLocation, Link } from 'react-router-dom'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { Trans } from 'react-i18next'
import { PageLoader } from '@/components/PageLoader'
import { OAuthButtons } from '@/components/auth/OAuthButtons'
import { detectInAppBrowser } from '@/lib/inAppBrowser'
import { AuthHeading, AuthPage, FormError, OrDivider } from '@/components/auth/authUi'
import { switchLink, webFieldInput, webFieldLabel } from '@/components/auth/authClasses'
import { webButtonClassName } from '@/components/ui/buttonClasses'
import { supabase } from '@/lib/supabase'
import { sendMagicLink } from '@/lib/magicLink'
import { checkLoginRateLimit, formatRateLimitError } from '@/lib/rateLimit'
import { guardCheck, guardReportFailedSignIn, rateLimitedCopy } from '@/lib/authGuard'
import { useAuthStore } from '@/lib/auth'
import { trackLogin, trackLoginFailed } from '@/lib/analytics'
import { isNetworkFailureError, reportAuthFlowError } from '@/lib/sentryHelpers'

/** Same words as Community's "Couldn't load members" state: the problem is the connection, not the member. */
import { isSafeRedirectPath } from '@/lib/safeRedirect'
import { SIGNED_IN_START, clearRedirectIntent, stashRedirectIntent } from '@/lib/redirectIntent'
import { captchaFailedCopy, captchaErrorMessage, getCaptchaToken, reportCaptchaCoverage, resetCaptcha, stopWarmCaptcha, warmCaptcha } from '@/lib/captcha'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { useAuthT } from '@/i18n/ns/auth'
import { enterMovesTo } from '@/lib/enterMovesTo'

const RESEND_COOLDOWN_SECONDS = 60

const PRIMARY_L = webButtonClassName({ variant: 'primary', size: 'large', block: true })
const LINK_M = webButtonClassName({ variant: 'link', size: 'medium' })

export default function AuthScreen() {
  const navigate = useNavigate()
  const location = useLocation()
  const t = useAuthT()
  const { user, profile, profileStatus, loading: authLoading } = useAuthStore()
  // Get the bot check ready while the member types (lib/captcha).
  useEffect(() => { warmCaptcha('login'); return () => stopWarmCaptcha('login') }, [])

  // `?next=` preservation — passed through OAuth + magic link so members who
  // clicked "Apply to Opportunity X" return where they started.
  const nextParam = new URLSearchParams(location.search).get('next')
  const next = nextParam && isSafeRedirectPath(nextParam) ? nextParam : null
  const search = next ? `?next=${encodeURIComponent(next)}` : ''

  const [email, setEmail] = useState('')
  const [passwordMode, setPasswordMode] = useState(true)
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  // The Show/Hide label is text, so its width changes with the language and
  // the text size. Reserve the button's measured width (it already holds 12 px
  // of its own padding before the label) so the password never runs under it.
  const toggleRef = useRef<HTMLButtonElement>(null)
  const [toggleSpace, setToggleSpace] = useState<number | null>(null)
  useLayoutEffect(() => {
    const button = toggleRef.current
    if (!button) return
    // Not laid out yet (width 0): keep the pr-16 fallback.
    const measure = () => setToggleSpace(button.offsetWidth > 0 ? button.offsetWidth + 4 : null)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(button)
    return () => observer.disconnect()
  }, [passwordMode])
  const [loading, setLoading] = useState(false)
  // Signed out by the server because the account was closed (lib/accountBlocked).
  const [error, setError] = useState<string | null>(() => (new URLSearchParams(location.search).get('closed') ? accountUnavailableMessage() : null))
  const [userNotFound, setUserNotFound] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [inApp] = useState(() => detectInAppBrowser().isInAppBrowser)
  const [cooldown, setCooldown] = useState(0)
  /** The bot check could not be completed: show the retry card instead of a dead end. */
  const [captchaFailed, setCaptchaFailed] = useState(false)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown((s) => Math.max(0, s - 1)), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  // ── Already signed in → destination ──
  useEffect(() => {
    if (authLoading || !user) return
    if (profile && profile.full_name) {
      clearRedirectIntent()
      navigate(next || SIGNED_IN_START, { replace: true })
      return
    }
    if (profileStatus === 'missing' || profileStatus === 'loaded' || profileStatus === 'error') {
      stashRedirectIntent(next)
      navigate('/complete-profile', { replace: true })
    }
  }, [user, profile, profileStatus, authLoading, navigate, next])

  // ── Magic link ──
  const handleSendMagicLink = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (loading || cooldown > 0) return
    setError(null)
    setUserNotFound(false)
    setCaptchaFailed(false)
    setLoading(true)
    try {
      const result = await sendMagicLink({ email, intent: 'signin' })
      if (!result.ok) {
        if (result.captchaFailed) { setCaptchaFailed(true); return }
        setError(result.error ?? t('signIn.sendFailed'))
        if (result.userNotFound) setUserNotFound(true)
        return
      }
      // Stash AFTER the send succeeds: a failed send must not leave a stale
      // redirect intent for a later unrelated login.
      stashRedirectIntent(next)
      setSentTo(email.trim().toLowerCase())
      setCooldown(RESEND_COOLDOWN_SECONDS)
      trackLogin('magic_link')
    } finally {
      setLoading(false)
    }
  }

  const handleResendLink = async () => {
    if (!sentTo || cooldown > 0 || loading) return
    setError(null)
    setLoading(true)
    try {
      const result = await sendMagicLink({ email: sentTo, intent: 'signin' })
      if (!result.ok) {
        setError(result.error ?? t('signIn.resendFailed'))
        return
      }
      setCooldown(RESEND_COOLDOWN_SECONDS)
    } finally {
      setLoading(false)
    }
  }

  // ── Password ──
  const handlePasswordSignIn = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (loading) return
    setError(null)
    setCaptchaFailed(false)
    setLoading(true)
    try {
      const [rateLimit, guard] = await Promise.all([checkLoginRateLimit(email), guardCheck('password_signin')])
      if (rateLimit && !rateLimit.allowed) {
        setError(formatRateLimitError(rateLimit))
        return
      }
      if (!guard.allowed) {
        trackLoginFailed('password', guard.reason === 'captcha_failed' ? 'captcha' : 'rate_limited')
        if (guard.reason === 'captcha_failed') setCaptchaFailed(true)
        else setError(guard.message ?? rateLimitedCopy(null))
        return
      }
      const captchaToken = await getCaptchaToken('login')
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken } })
      if (signInError) {
        // Supabase refused the bot check (no token, or an expired one):
        // offer "Try again" with a fresh widget and the OAuth buttons above.
        if (captchaErrorMessage(signInError.message)) {
          trackLoginFailed('password', 'captcha')
          setCaptchaFailed(true)
          return
        }
        // Access is closed (frozen under-18 or blocked): the password is not
        // the problem, so don't say it is, and don't count a failed attempt.
        if (isAccountUnavailable(signInError.message) || isAccountUnavailable(signInError.code)) {
          trackLoginFailed('password', 'account_unavailable')
          setError(accountUnavailableMessage())
          return
        }
        reportAuthFlowError('password_signin', signInError, { emailDomain: email.split('@')[1] ?? null })
        // The request never reached Supabase (offline, dropped cellular):
        // say so, instead of blaming the password.
        if (isNetworkFailureError(signInError)) {
          trackLoginFailed('password', 'network')
          setError(networkErrorCopy())
          return
        }
        if (signInError.message.toLowerCase().includes('email not confirmed')) {
          trackLoginFailed('password', 'unverified')
          navigate('/verify-email?reason=unverified_signin', { state: { email } })
          return
        }
        trackLoginFailed('password', 'bad_credentials')
        guardReportFailedSignIn()
        setError(t('signIn.badCredentials'))
        return
      }
      if (!data.user) {
        trackLoginFailed('password', 'no_user')
        setError(t('signIn.generic'))
        return
      }
      reportCaptchaCoverage('login')
      stashRedirectIntent(next)
      trackLogin('password')
      // The auth store's onAuthStateChange redirects via the effect above.
    } catch (err) {
      const network = isNetworkFailureError(err)
      trackLoginFailed('password', network ? 'network' : 'exception')
      reportAuthFlowError('password_signin.catch', err, { emailDomain: email.split('@')[1] ?? null })
      setError(network ? networkErrorCopy() : err instanceof Error ? err.message : t('signIn.failed'))
    } finally {
      setLoading(false)
    }
  }

  /** "Try again" after a failed bot check: drop the old widget and token, then resend. */
  const retryAfterCaptcha = () => {
    resetCaptcha()
    if (passwordMode) void handlePasswordSignIn()
    else void handleSendMagicLink()
  }

  const onBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) navigate(-1)
    else navigate('/')
  }

  const switchLine = (
    <Trans t={t} i18nKey="signIn.switchLine" components={{ a: <Link to={`/signup${search}`} className={switchLink} /> }} />
  )
  // English / Español, in the footer above the switch line: found before any form is read.
  const languageSwitch = <LanguageSwitch />

  // Signed in, and the effect above is about to leave. The Terms check mounts
  // this screen again at that moment, so the form would come back empty.
  if (user) return <PageLoader />

  // ── Sent state ──
  if (sentTo) {
    return (
      <AuthPage onBack={onBack} backLabel={t('signIn.backLabel')} footerNote={languageSwitch} switchLine={switchLine}>
        <div className="flex flex-1 flex-col items-center pt-6 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-positive-soft text-positive">
            <CheckCircle2 className="h-7 w-7" />
          </span>
          <h1 className="mt-5 text-web3-title text-ink-1">{t('signIn.sentTitle')}</h1>
          <p className="mt-2 text-[15px] leading-[21px] text-ink-2">{t('signIn.sentIntro')}</p>
          <p className="mt-0.5 break-all text-[15px] font-semibold leading-[21px] text-ink-1">{sentTo}</p>
          <p className="mt-4 text-[13px] leading-[18px] text-ink-3">{t('signIn.sentHint')}</p>
          {/* Inside Instagram / Facebook the link opens in the phone's browser,
              not back in this webview — the member is signed in there. */}
          {inApp && (
            <p className="mt-2 text-[13px] leading-[18px] text-ink-3">{t('signIn.sentInApp')}</p>
          )}
          <div className="mt-4 w-full"><FormError>{error}</FormError></div>
          <div className="mt-6 flex items-center gap-6 text-[15px] leading-[21px]">
            <button type="button" onClick={handleResendLink} disabled={cooldown > 0 || loading} className="h-11 font-semibold text-brand-primary disabled:opacity-40">
              {cooldown > 0 ? t('signIn.resendIn', { seconds: cooldown }) : loading ? t('signIn.resending') : t('signIn.resend')}
            </button>
            {' '}
            <button type="button" onClick={() => { setSentTo(null); setCooldown(0); setError(null) }} className="h-11 font-medium text-ink-2">
              {t('signIn.differentEmail')}
            </button>
          </div>
        </div>
      </AuthPage>
    )
  }

  return (
    <AuthPage onBack={onBack} backLabel={t('signIn.backLabel')} footerNote={languageSwitch} switchLine={switchLine}>
      {/* Rebrand page 26 · Log in: title, providers (platform order), or, email. */}
      <AuthHeading title={t('signIn.title')} />

      <div className="mt-8">
        <OAuthButtons intent="signin" next={next} onError={setError} appearance="web" />
      </div>

      <div className="my-4"><OrDivider /></div>

      <form onSubmit={passwordMode ? handlePasswordSignIn : handleSendMagicLink} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="auth-email" className={webFieldLabel}>{t('fields.email')}</label>
          <input
            id="auth-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('fields.emailPlaceholder')}
            className={webFieldInput}
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            enterKeyHint={passwordMode ? 'next' : 'go'}
            onKeyDown={passwordMode ? enterMovesTo('auth-password') : undefined}
            required
          />
        </div>

        {passwordMode && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label htmlFor="auth-password" className={webFieldLabel}>{t('fields.password')}</label>
              <Link to="/forgot-password" className={`${LINK_M} h-5`}>{t('signIn.forgot')}</Link>
            </div>
            <div className="relative">
              <input
                id="auth-password"
                type={shown ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${webFieldInput} pr-16`}
                style={toggleSpace ? { paddingRight: toggleSpace } : undefined}
                autoComplete="current-password"
                enterKeyHint="go"
                required
              />
              <button
                ref={toggleRef}
                type="button"
                onClick={() => setShown((v) => !v)}
                aria-label={shown ? t('fields.hidePassword') : t('fields.showPassword')}
                className="absolute right-1 top-1/2 flex h-11 -translate-y-1/2 items-center rounded-lg px-3 text-[14px] font-semibold text-ink-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                {shown ? t('signIn.hideToggle') : t('signIn.showToggle')}
              </button>
            </div>
          </div>
        )}

        {error && !userNotFound && <FormError>{error}</FormError>}
        {captchaFailed && (
          <div className="rounded-[12px] bg-status-danger-soft px-3.5 py-3" role="alert" data-testid="captcha-failed">
            <p className="text-secondary text-status-danger">{captchaFailedCopy()}</p>
            <p className="mt-1 text-secondary text-ink-2">{t('signIn.captchaAlternative')}</p>
            <button
              type="button"
              onClick={retryAfterCaptcha}
              disabled={loading}
              className="mt-1 h-11 text-secondary font-semibold text-brand-primary disabled:opacity-40"
            >
              {t('signIn.tryAgain')}
            </button>
          </div>
        )}
        {userNotFound && (
          <div className="rounded-[12px] bg-surface-grouped px-3.5 py-3" role="alert">
            <p className="text-secondary font-semibold text-ink-1">{t('signIn.notFound')}</p>
            <Link to={`/signup${search}`} className="mt-1 inline-block text-secondary font-semibold text-brand-primary">{t('signIn.createAccount')}</Link>
          </div>
        )}

        <button
          type="submit"
          disabled={loading || !email.trim() || (passwordMode && !password)}
          aria-busy={loading || undefined}
          className={PRIMARY_L}
        >
          {loading && <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" />}
          {passwordMode ? t('signIn.submit') : t('signIn.submitMagic')}
        </button>

        <button
          type="button"
          onClick={() => { setPasswordMode((m) => !m); setError(null); setUserNotFound(false) }}
          className={webButtonClassName({ variant: 'secondary', size: 'large', block: true })}
        >
          {passwordMode ? t('signIn.useMagic') : t('signIn.usePassword')}
        </button>
      </form>
    </AuthPage>
  )
}
