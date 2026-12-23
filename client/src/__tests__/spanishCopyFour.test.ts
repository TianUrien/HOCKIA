/**
 * Four Spanish copy fixes found on staging (founder go 2026-12-12):
 * the picker's "Full season" / "Permanent" read in the reader's language,
 * one Spanish wording for "Starts immediately", "integrantes" in brand
 * campaign rows, and the still-open card's date never breaks inside.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { formatDurationText } from '@/lib/opportunityCopy'

const json = (p: string) => JSON.parse(readFileSync(resolve(__dirname, '..', p), 'utf8'))

describe('Spanish copy fixes', () => {
  it('Full season and Permanent are translated; other club text stays as written', () => {
    expect(formatDurationText('Full season')).toBe('Full season')
    expect(formatDurationText('Permanent')).toBe('Permanent')
    expect(formatDurationText('1 season')).toBe('1 season')
    const es = json('locales/es/opportunities.json').dates
    expect(es.fullSeason).toBe('Temporada completa')
    expect(es.permanent).toBe('Permanente')
    expect(json('locales/en/opportunities.core.json').dates.fullSeason).toBe('Full season')
  })

  it('"Starts immediately" has one Spanish wording', () => {
    expect(json('locales/es/club.json').clubRoles.startsNow).toBe('Empieza de inmediato')
    const all = ['club', 'opportunities', 'brands', 'home'].map((n) => readFileSync(resolve(__dirname, `../locales/es/${n}.json`), 'utf8')).join('\n')
    expect(all).not.toContain('Inicio inmediato')
  })

  it('brand campaign rows say "integrante", never "miembro"', () => {
    const hub = json('locales/es/brands.json').campaignsHub
    expect(hub.noneLive).toBe('Ningún integrante la vio todavía')
    expect(hub.noneEnded).toBe('Ningún integrante la vio')
  })

  it('the still-open card keeps the posted date on one line', () => {
    const src = readFileSync(resolve(__dirname, '../components/club/StillOpenPrompt.tsx'), 'utf8')
    expect(src).toContain("postedOn.replace(/ /g, '\\u00a0')")
  })
})
