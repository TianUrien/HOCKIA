/**
 * Opportunities, fault 56: the load error and the empty list use the shared
 * message pattern (title, body, at most one Primary), with tokens only.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import en from '@/locales/en/opportunities.json'
import es from '@/locales/es/opportunities.json'

const src = readFileSync(resolve(__dirname, '../pages/OpportunitiesPage.tsx'), 'utf8')
const from = src.indexOf('data-testid="opportunities-load-error"')
const to = src.indexOf('Flat newest-first feed', from)
const states = src.slice(from, to)

describe('Opportunities · error and empty states', () => {
  it('both are the shared message, with no old greys, red box or emoji', () => {
    expect(from).toBeGreaterThan(0)
    expect(to).toBeGreaterThan(from)
    expect(states).toContain('data-testid="opportunities-empty"')
    expect(states.match(/<WorldMessage/g)).toHaveLength(2)
    expect(states).not.toMatch(/gray-|red-|bg-gradient|rounded-xl/)
    expect(states).not.toMatch(/\p{Extended_Pictographic}/u)
  })

  it('one Primary at most: retry and clear filters are ink, only the post action is Primary', () => {
    const buttons = states.split('<UiButton').slice(1).map((b) => b.slice(0, b.indexOf('</UiButton>')))
    expect(buttons).toHaveLength(3)
    const primary = buttons.filter((b) => !b.includes('variant="ink"'))
    expect(primary).toHaveLength(1)
    expect(primary[0]).toContain('onClick={postNew}')
  })

  it('the words, in English and Spanish, sentence case', () => {
    expect(en.list).toMatchObject({
      errorTitle: "Couldn’t load opportunities", errorBody: 'Check your connection and try again.', tryAgain: 'Try again',
      emptyNoneTitle: 'No opportunities open right now', emptyBody: 'New ones will show here.', postOpportunityButton: 'Post an opportunity', clearFiltersButton: 'Clear filters',
    })
    expect(es.list).toMatchObject({
      errorTitle: 'No se pudieron cargar las oportunidades', errorBody: 'Revisa tu conexión e intenta de nuevo.', tryAgain: 'Reintentar',
      emptyNoneTitle: 'No hay oportunidades abiertas en este momento', emptyBody: 'Las nuevas aparecerán aquí.', postOpportunityButton: 'Publicar una oportunidad',
    })
  })
})
