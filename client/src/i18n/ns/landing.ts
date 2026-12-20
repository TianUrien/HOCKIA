/** The "landing" catalog: the public home page, its top bar and its footer.
 * Nothing runs at import: the catalog is added the first time `tLanding` or
 * `useLandingT` is used (see ensureNamespace in i18n/index.ts).
 */
import { useTranslation } from 'react-i18next'
import en from '@/locales/en/landing.json'
import { ensureNamespace, lazyFixedT } from '@/i18n'

/** For plain functions (lib helpers). Follows the active language. */
export const tLanding = /* @__PURE__ */ lazyFixedT('landing', en)

/** For components: re-renders when the language changes. */
export function useLandingT() {
  ensureNamespace('landing', en)
  return useTranslation('landing').t
}
