/**
 * Spanish words of the campaign editor (iPhone review 2026-12-21, fault 50).
 * The place segment showed "En todo el ..." cut on a phone, and the screen
 * said "los miembros" where the rest of the app says "la comunidad".
 * The Spanish catalog loads on demand in the app, so this reads the files.
 */
import { describe, expect, it } from 'vitest'
import es from '@/locales/es/brands.json'
import en from '@/locales/en/brands.json'
import esAi from '@/locales/es/hockiaAi.json'
import enAi from '@/locales/en/hockiaAi.json'

describe('campaign editor in Spanish', () => {
  it('the place segment has its own short word; the summary keeps the full phrase', () => {
    expect(es.campaignSteps.everywhere).toBe('Global')
    expect(en.campaignSteps.everywhere).toBe('Everywhere')
    expect(es.offerEditor.everywhere).toBe('En todo el mundo')
    // Three segments share a 320 px phone: none longer than the longest that fits.
    for (const word of [es.campaignSteps.everywhere, es.campaignSteps.myCountry, es.campaignSteps.choosePlace]) expect(word.length).toBeLessThanOrEqual(8)
  })

  it('the Hockia AI field has a short placeholder that fits a 320 px phone, and keeps its full name for a screen reader', () => {
    expect(esAi.revise.placeholder).toBe('Dile qué cambiar')
    expect(esAi.revise.label).toBe('Dile a Hockia AI qué cambiar')
    // English was cut at 320 too (224 px of text in 212 px of field).
    expect(enAi.revise.placeholder).toBe('Say what to change')
    expect(enAi.revise.label).toBe('Tell Hockia AI what to change')
  })

  it('says "la comunidad" or "integrantes", never "miembros"', () => {
    expect(JSON.stringify(es)).not.toMatch(/miembros/i)
    expect(es.campaignSteps).toMatchObject({
      step1Title: '¿Qué debería hacer la comunidad?',
      step2Title: 'Lo que ve la comunidad',
      step3Title: 'Quién la ve',
      needLine: 'La comunidad la encuentra en {{need}}.',
      placeHint: 'Según dónde vive cada integrante, nunca por nacionalidad.',
      noteNew: 'La comunidad la ve enseguida.',
    })
  })
})
