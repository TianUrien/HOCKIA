import type { Country } from '@/hooks/useCountries'

/** Lower case, no accents, no surrounding punctuation or article. */
function plain(value: string): string {
  return value
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.!?¡¿"'’]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(in|en|the|el|la|los|las) /, '')
    .replace(/^(the|el|la|los|las) /, '')
}

/**
 * The countries a typed answer names, when the answer is nothing but country
 * names: "Argentina", "Argentina y Chile", "Spain, the Netherlands and
 * Belgium". English and Spanish names, any case, with or without accents.
 * Null when any part is not a country we know: the caller then asks Hockia AI
 * as before. Where members live, never nationality, so demonyms do not match.
 * (iPhone check of 1.3.30, fault 37.)
 */
export async function countriesFromText(text: string, countries: Country[]): Promise<number[] | null> {
  const parts = text.split(/,|;|\/|&|\+|\s+(?:y|e|and|und|et)\s+/i).map(plain).filter(Boolean)
  if (parts.length === 0 || parts.length > 20) return null
  const byName = new Map<string, number>()
  const idByEnglish = new Map<string, number>()
  for (const c of countries) {
    for (const n of [c.name, c.common_name]) if (n) { byName.set(plain(n), c.id); idByEnglish.set(n.trim().toLowerCase(), c.id) }
  }
  // The Spanish table is its own chunk; it is small and only fetched here on a typed answer.
  const { COUNTRY_ROWS, COUNTRY_ALIASES } = await import('@/i18n/countryNamesEs')
  for (const line of COUNTRY_ROWS.trim().split('\n')) {
    const [, english, , spanish] = line.split('|')
    const id = idByEnglish.get((english ?? '').trim().toLowerCase())
    if (id != null && spanish) byName.set(plain(spanish), id)
  }
  for (const line of COUNTRY_ALIASES.trim().split('\n')) {
    const [alias, english] = line.split('|')
    const id = idByEnglish.get((english ?? '').trim().toLowerCase())
    if (id != null && alias) byName.set(plain(alias), id)
  }
  const ids: number[] = []
  for (const part of parts) {
    const id = byName.get(part)
    if (id == null) return null
    if (!ids.includes(id)) ids.push(id)
  }
  return ids
}
