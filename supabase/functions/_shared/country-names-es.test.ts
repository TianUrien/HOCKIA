import { assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts'
import { SPANISH_COUNTRY_NAMES, plainText, spanishCountryName, spanishPlaceName } from './country-names-es.ts'

Deno.test('matches the table the app shows', async () => {
  const src = await Deno.readTextFile(new URL('../../../client/src/i18n/countryNamesEs.ts', import.meta.url))
  const body = src.split('COUNTRY_ROWS = `')[1].split('`')[0]
  const expected: Record<string, string> = {}
  for (const line of body.trim().split('\n')) {
    const parts = line.split('|')
    if (parts.length === 4 && parts[1] !== parts[3]) expected[parts[1].toLowerCase()] = parts[3]
  }
  assertEquals(SPANISH_COUNTRY_NAMES, expected)
})

Deno.test('names a country in Spanish and compares without accents', () => {
  assertEquals(spanishCountryName('England'), 'Inglaterra')
  assertEquals(spanishCountryName('Argentina'), 'Argentina')
  assertEquals(plainText('Países Bajos'), 'paises bajos')
  assertEquals(spanishPlaceName('Europe'), 'Europa')
  assertEquals(spanishPlaceName('South America'), 'América del Sur')
  assertEquals(spanishPlaceName('Spain, Germany'), 'España, Alemania')
  assertEquals(spanishPlaceName('Inglaterra'), 'Inglaterra')
  assertEquals(spanishPlaceName('Atlantis'), 'Atlantis')
})

Deno.test('the name from an ISO code agrees with the app where the runtime differs', async () => {
  const { countryNameEs } = await import('./nl-search-es.ts')
  // The runtime's own list says "Chequia" and has no England; the app says these.
  assertEquals(countryNameEs('CZ', 'Czech Republic'), 'República Checa')
  assertEquals(countryNameEs('GB-ENG', 'England'), 'Inglaterra')
  assertEquals(countryNameEs('NL', 'Netherlands'), 'Países Bajos')
  // A stored name the table does not know still gets the runtime's name.
  assertEquals(countryNameEs('ES', 'Kingdom of Spain'), 'España')
})

Deno.test('a place in a composed Spanish sentence: only countries and regions change', () => {
  assertEquals(spanishPlaceName('Spain'), 'España')
  assertEquals(spanishPlaceName('Madrid, Spain'), 'Madrid, España')
  assertEquals(spanishPlaceName('Rosario'), 'Rosario')
})
