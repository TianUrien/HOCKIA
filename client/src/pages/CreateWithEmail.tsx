import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import * as Sentry from '@sentry/react'
import { Eye, EyeOff } from 'lucide-react'
import { AuthShell, FormError, TermsLine } from '@/components/auth/authUi'
import { Button } from '@/components/ui/Button'
import { fieldInput, fieldLabel } from '@/components/ui/fieldClasses'
import { supabase } from '@/lib/supabase'
import { getAuthRedirectUrl } from '@/lib/siteUrl'
import { getAttributionSnapshot } from '@/lib/attribution'
import { checkSignupRateLimit, formatRateLimitError } from '@/lib/rateLimit'
import { guardCheck, rateLimitedCopy } from '@/lib/authGuard'
import { trackSignUp, trackSignUpStart } from '@/lib/analytics'
import { POST_AUTH_NEXT_KEY, pendingRedirectIntent, stashRedirectIntent } from '@/lib/redirectIntent'
import { isSafeRedirectPath } from '@/lib/safeRedirect'
import { extractErrorMessage } from '@/lib/utils'
import { logger } from '@/lib/logger'
import { passwordHelp, PASSWORD_MIN_LENGTH, passwordPolicyMessage, passwordProblem } from '@/lib/onboardingV2'
import { captchaErrorMessage, getCaptchaToken, reportCaptchaCoverage, stopWarmCaptcha, warmCaptcha } from '@/lib/captcha'
import { useAuthT } from '@/i18n/ns/auth'
import { currentLanguage } from '@/i18n'
import { enterMovesTo } from '@/lib/enterMovesTo'

/**
 * Create with email (Figma 04 Player 114:434): email, password ("At least 8
 * characters"), Continue, Terms line. The role is NOT chosen here — it comes
 * after the account exists ("Choose your role"), and the date of birth is
 * asked in Set up step 1 where the existing server gate
 * (declare_date_of_birth) decides. The auth metadata therefore carries only
 * the attribution snapshot.
 *
 * Funnel (unchanged semantic points): `sign_up_start` (label "email") when
 * the form is submitted, `sign_up` once the account exists. The label of
 * `sign_up` used to be the role; it is "pending_role" now because the role is
 * chosen later (`role_selected` fires for every account at that point).
 */
export default function CreateWithEmail() {
  const navigate = useNavigate()
  const t = useAuthT()
  // Get the bot check ready while the member types (lib/captcha).
  useEffect(() => { warmCaptcha('signup'); return () => stopWarmCaptcha('signup') }, [])
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const nextParam = new URLSearchParams(location.search).get('next')
  const next = nextParam && isSafeRedirectPath(nextParam) ? nextParam : null
  const search = next ? `?next=${encodeURIComponent(next)}` : ''

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return
    setError(null)
    const trimmed = email.trim()
    if (!trimmed) {
      setError(t('createAccount.emailMissing'))
      return
    }
    const problem = passwordProblem(password)
    if (problem) {
      setError(problem)
      return
    }
    setLoading(true)
    try {
      const [rateLimit, guard] = await Promise.all([checkSignupRateLimit(trimmed), guardCheck('signup')])
      if (rateLimit && !rateLimit.allowed) {
        setError(formatRateLimitError(rateLimit))
        return
      }
      if (!guard.allowed) {
        setError(guard.message ?? rateLimitedCopy(null))
        return
      }
      trackSignUpStart('email')
      const acq = getAttributionSnapshot()
      const intent = pendingRedirectIntent(next)
      const captchaToken = await getCaptchaToken('signup')
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: trimmed,
        password,
        options: {
          captchaToken,
          emailRedirectTo: getAuthRedirectUrl(),
          // The confirmation link may open in another browser (in-app → Safari),
          // so the destination travels with the account, not only this tab.
          // ui_language: the confirmation email is written in it (supabase/templates).
          data: { ...(acq ? { acq } : {}), ...(intent ? { [POST_AUTH_NEXT_KEY]: intent } : {}), ui_language: currentLanguage() },
        },
      })
      if (signUpError) {
        // Password policy refusals are user input, shown in plain words — not reported.
        const policy = passwordPolicyMessage(signUpError.message) ?? captchaErrorMessage(signUpError.message)
        if (policy) { setError(policy); return }
        Sentry.captureException(signUpError, {
          tags: { feature: 'auth_flow' },
          extra: { payload: { emailDomain: trimmed.split('@')[1] ?? null } },
        })
        if (/already.registered|already.exists/i.test(signUpError.message)) {
          setError(t('createAccount.alreadyRegistered'))
          return
        }
        if (/validate email|invalid format|invalid email/i.test(signUpError.message)) {
          setError(t('createAccount.emailInvalid'))
          return
        }
        setError(extractErrorMessage(signUpError, t('createAccount.failed')))
        return
      }
      reportCaptchaCoverage('signup')
      if (!data.user) {
        setError(t('createAccount.noUser'))
        return
      }
      trackSignUp('pending_role')
      // VerifyEmail reads the address back to say where the link went.
      try {
        localStorage.setItem('pending_email', trimmed)
      } catch {
        /* noop */
      }
      stashRedirectIntent(next)
      navigate('/verify-email')
    } catch (err) {
      logger.error('Sign up error:', err)
      setError(extractErrorMessage(err, t('createAccount.failed')))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell back={{ parent: t('shell.parentJoin'), onBack: () => navigate(`/signup${search}`) }}>
      <form onSubmit={submit} noValidate className="flex flex-1 flex-col pt-2">
        {/* Rebrand page 26 · Create with email */}
        <h1 className="text-title text-ink-1">{t('createAccount.title')}</h1>
        <p className="mt-2 text-[17px] leading-[22px] text-ink-2">{t('createAccount.subtitle')}</p>
        <div className="mt-6 space-y-4">
          <div>
            <label htmlFor="signup-email" className={fieldLabel}>{t('fields.email')}</label>
            <input
              id="signup-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('fields.emailPlaceholder')}
              className={fieldInput}
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              autoFocus
              enterKeyHint="next"
              onKeyDown={enterMovesTo('signup-password')}
              required
            />
          </div>
          <div>
            <label htmlFor="signup-password" className={fieldLabel}>{t('fields.password')}</label>
            <div className="relative">
              <input
                id="signup-password"
                type={shown ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${fieldInput} pr-12`}
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                aria-describedby="signup-password-help"
                enterKeyHint="go"
                required
              />
              <button
                type="button"
                onClick={() => setShown((v) => !v)}
                aria-label={shown ? t('fields.hidePassword') : t('fields.showPassword')}
                className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-ink-3"
              >
                {shown ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
            <p id="signup-password-help" className="mt-1.5 text-caption text-ink-3">{passwordHelp()}</p>
          </div>
          <FormError>{error}</FormError>
        </div>
        <div className="mt-auto space-y-3 pt-8">
          <Button type="submit" block loading={loading} disabled={!email.trim() || !password}>
            {t('createAccount.continue')}
          </Button>
          <TermsLine />
        </div>
      </form>
    </AuthShell>
  )
}
