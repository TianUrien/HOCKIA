/** The "site" catalog: the public pages About, Questions and Developers.
 * Nothing runs at import: the catalog is added the first time `tSite` or
 * `useSiteT` is used (see ensureNamespace in i18n/index.ts).
 */
import { useTranslation } from 'react-i18next'
import en from '@/locales/en/site.json'
import { ensureNamespace } from '@/i18n'

/** For components: re-renders when the language changes. */
export function useSiteT() {
  ensureNamespace('site', en)
  return useTranslation('site').t
}
