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
 * "and" / "y" may be part of a name ("Trinidad and Tobago"), so each piece
 * between commas is read longest name first and only split on those words
 * when the whole is not a country.
 * Null when any part is not a country we know: the caller then asks Hockia AI
 * as before. Where members live, never nationality, so demonyms do not match.
 * (iPhone check of 1.3.30, fault 37.)
 */
export async function countriesFromText(text: string, countries: Country[]): Promise<number[] | null> {
  // "Spain, the Netherlands, and Belgium": the joiner after a comma is not part of a name.
  const pieces = text.split(/,|;|\/|\+/)
    .map((piece) => piece.trim().replace(/^(?:&\s*|(?:y|e|and|und|et)\s+)/i, '').trim())
    .filter(Boolean)
  if (pieces.length === 0 || pieces.length > 20) return null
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
  for (const piece of pieces) {
    // Words and the joiners between them: [name, joiner, name, joiner, name].
    const tokens = piece.split(/(\s*&\s*|\s+(?:y|e|and|und|et)\s+)/i)
    const names = tokens.filter((_, at) => at % 2 === 0)
    const joiners = tokens.filter((_, at) => at % 2 === 1).map((j) => (j.includes('&') ? ' and ' : j))
    if (names.length > 20) return null
    let from = 0
    while (from < names.length) {
      let found: { id: number; next: number } | null = null
      for (let to = names.length - 1; to >= from && !found; to--) {
        let candidate = names[from]
        for (let at = from; at < to; at++) candidate += joiners[at] + names[at + 1]
        const id = byName.get(plain(candidate))
        if (id != null) found = { id, next: to + 1 }
      }
      if (!found) return null
      if (!ids.includes(found.id)) ids.push(found.id)
      from = found.next
    }
  }
  return ids
}
