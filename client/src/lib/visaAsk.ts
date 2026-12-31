import { format } from 'date-fns'
import { getDateFnsLocale } from '@/i18n/format'
import { countryLabel } from '@/i18n/countryNames'
import type { Country } from '@/hooks/useCountries'
import { viewerEuPassport } from '@/lib/opportunityEligibility'
import { workPermitStatus, workPermitTypeLabel, type WorkPermitRow } from '@/lib/workPermits'
import { tOpportunities } from '@/i18n/ns/opportunities.core'

type AskedVacancy = { work_visa_ok?: boolean | null; location_country?: string | null }
type Applicant = { nationality_country_id?: number | null; nationality2_country_id?: number | null } | null | undefined

/**
 * The applicant's own permit that is valid today for the opportunity's
 * country, if they saved one. The opportunity stores its country as a name,
 * the permit as a country id: they meet through the countries list.
 */
export function permitForVacancy(vacancy: AskedVacancy, permits: WorkPermitRow[] | null | undefined, countries: Country[], today: Date = new Date()): WorkPermitRow | null {
  const wanted = (vacancy.location_country ?? '').trim().toLowerCase()
  if (!wanted || !permits?.length) return null
  const country = countries.find((c) => [c.name, c.common_name].some((n) => (n ?? '').trim().toLowerCase() === wanted))
  if (!country) return null
  return permits.find((p) => {
    if (p.country_id !== country.id) return false
    const status = workPermitStatus(p.valid_from, p.expires_on, today)
    return status === 'valid' || status === 'expiring_soon'
  }) ?? null
}

/** "Visa, Belgium, until Jun 2028": what the club reads on the applicant's profile. */
export function permitLine(permit: WorkPermitRow, countries: Country[]): string {
  const country = countries.find((c) => c.id === permit.country_id)
  return [workPermitTypeLabel(permit.type), country ? countryLabel(country.common_name || country.name) : null, permitUntil(permit)].filter(Boolean).join(', ')
}

/** "until Jun 2028", or null for a permit with no end date. */
export function permitUntil(permit: Pick<WorkPermitRow, 'expires_on'>): string | null {
  if (!permit.expires_on) return null
  return tOpportunities('visaAsk.until', { date: format(new Date(`${permit.expires_on}T12:00:00`), 'MMM yyyy', { locale: getDateFnsLocale() }) })
}

/**
 * The neutral note on the apply sheet for an opportunity that takes "an EU
 * passport or a visa" (design 2026-12-30). Shown to somebody with no EU
 * passport on file, also when no nationality is on file. It asks, it never
 * blocks. null when there is nothing to say.
 */
export function visaAskNote(vacancy: AskedVacancy, applicant: Applicant, countries: Country[], permits?: WorkPermitRow[] | null, today: Date = new Date()): string | null {
  if (vacancy.work_visa_ok !== true) return null
  if (viewerEuPassport(applicant, countries) === 'eu') return null
  const permit = permitForVacancy(vacancy, permits, countries, today)
  return `${tOpportunities('visaAsk.asks')} ${permit ? tOpportunities('visaAsk.onProfile', { permit: permitLine(permit, countries) }) : tOpportunities('visaAsk.sayWhich')}`
}
