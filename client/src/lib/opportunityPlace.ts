import type { Country } from '@/hooks/useCountries'

/** The flag of a country as stored on an opportunity (location_country holds the country's name). */
export function flagForCountryName(countries: Pick<Country, 'name' | 'common_name' | 'flag_emoji'>[], name: string | null | undefined): string | null {
  const wanted = name?.trim().toLowerCase()
  if (!wanted) return null
  return countries.find((c) => c.name.toLowerCase() === wanted || c.common_name?.toLowerCase() === wanted)?.flag_emoji ?? null
}

/**
 * Where an opportunity is: "🇦🇺 Perth, Australia" (fault 58: the page showed
 * a bare city on 40 of 51 open opportunities). Flag and country come from
 * the opportunity itself, never from the club. With no city, the flag and
 * the country; a city named like its country (Singapore) is said once.
 * `country` is the localized country name.
 */
export function opportunityPlace(flag: string | null | undefined, city: string | null | undefined, country: string | null | undefined): string {
  const c = city?.trim() ?? ''
  const k = country?.trim() ?? ''
  const text = c && k && c.toLowerCase() !== k.toLowerCase() ? `${c}, ${k}` : k || c
  return text && flag ? `${flag} ${text}` : text
}
