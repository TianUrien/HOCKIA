import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { fillPassportSlots, type SlotCountry } from './passport-slots.ts'

const c = (id: number, name: string, code: string): SlotCountry => ({ id, name, common_name: null, code, flag_emoji: null })
const AU = c(185, 'Australia', 'AU'), AR = c(48, 'Argentina', 'AR'), IT = c(20, 'Italy', 'IT')

Deno.test('two free slots take both countries', () => {
  const r = fillPassportSlots([AR, IT], [])
  assertEquals(r.passports.map((x) => x.name), ['Argentina', 'Italy'])
  assertEquals(r.leftOut, [])
})

Deno.test('one free slot takes the first and names the one left out and the one owned', () => {
  const r = fillPassportSlots([AR, IT], [AU])
  assertEquals(r.passports.map((x) => x.name), ['Argentina'])
  assertEquals(r.leftOut, ['Italy'])
  assertEquals(r.owned, ['Australia'])
})

Deno.test('no free slot leaves every new country out; one already owned is not "left out"', () => {
  const r = fillPassportSlots([AR, IT, AU], [AU, c(1, 'Spain', 'ES')])
  assertEquals(r.passports, [])
  assertEquals(r.leftOut, ['Argentina', 'Italy'])
})
