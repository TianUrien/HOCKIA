/**
 * Fault 79: Hockia did not open on iPhones before iOS 16.4. One regular
 * expression with lookbehind in the first-load file made the whole file fail
 * to parse. These tests keep the rewritten expressions giving the same
 * results, and stop the things old phones cannot run from coming back.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatSummary } from '@/lib/aiChats'
import { stripRankingLines } from '@/lib/hockiaAi'
import { uuid } from '@/lib/uuid'
import type { DiscoverChatMessage } from '@/hooks/useDiscover'

// The two libraries only import the database client; nothing here calls it.
// Without this the file needs the database settings, which CI's unit job lacks.
vi.mock('@/lib/supabase', () => ({ supabase: {} }))

// The old expressions, built from strings so this file itself holds no
// lookbehind literal. Node runs them; they are only the reference here.
const AFTER_END = '(?<=[.!?])'
const oldSentences = (line: string) => line.split(new RegExp(AFTER_END + '\\s+'))
const oldFirstSentence = (line: string) => line.split(new RegExp(AFTER_END + '\\s'))[0] ?? ''

const RANKING = /\b(rank(?:ed|ing|s)?|outrank\w*|ahead of (?:other|most|the)|behind (?:other|most)|better than (?:other|most)|top \d+ ?%|percentile|compared (?:to|with) other|stronger than other|more competitive than|your (?:fit|match) (?:score|level)|fit score|match score|(?:strong|possible|good) match)\b/i
const oldStrip = (text: string) => text
  .split('\n')
  .map((line) => oldSentences(line).filter((sentence) => !RANKING.test(sentence)).join(' '))
  .filter((line, i, all) => line.trim() !== '' || (i > 0 && i < all.length - 1))
  .join('\n').replace(/\n{3,}/g, '\n\n').trim()

// A small generator with a fixed seed: the same texts on every run.
let seed = 79
const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
const PARTS = ['You are a strong match', 'ranked', 'top 5%', 'Good fit', 'Ask the club', 'e.g', 'U.S', '3.5', 'Dr', 'wait', 'ok', '', ' ', '  ', '\t', '.', '!', '?', '..', '?!', '. ', '! ', '? ', '.  ', '\n', '\n\n', '\n\n\n', ':', ',', '…', 'ahead of most', 'your fit score', 'percentile', 'a', 'B', '1']
const text = () => Array.from({ length: 1 + rnd(14) }, () => PARTS[rnd(PARTS.length)]).join(rnd(3) === 0 ? '' : ' ')

const message = (content: string): DiscoverChatMessage => ({ id: 'a', role: 'assistant', content, timestamp: 1, status: 'complete' }) as DiscoverChatMessage

describe('the two expressions give the same results without lookbehind', () => {
  it('hiding ranking sentences from players: 20,000 texts', () => {
    let different = 0
    for (let i = 0; i < 20000; i++) { const t = text(); if (stripRankingLines(t) !== oldStrip(t)) different++ }
    expect(different).toBe(0)
  })

  it('hiding ranking sentences: written cases', () => {
    expect(stripRankingLines('You fit well. You are ranked in the top 5%. Ask the club.')).toBe('You fit well. Ask the club.')
    expect(stripRankingLines('Good.  Better than most!   Next?')).toBe('Good. Next?')
    expect(stripRankingLines('No end mark at all')).toBe('No end mark at all')
    expect(stripRankingLines('a.b is not two sentences')).toBe('a.b is not two sentences')
    expect(stripRankingLines('')).toBe('')
    expect(stripRankingLines(null)).toBe('')
  })

  it('the first sentence of a chat summary: 20,000 lines', () => {
    let different = 0
    for (let i = 0; i < 20000; i++) {
      const line = text().split('\n')[0].trim()
      const now = (line.match(/^[\s\S]*?[.!?](?=\s)/) ?? [line])[0]
      if (now !== oldFirstSentence(line)) different++
    }
    expect(different).toBe(0)
  })

  it('the chat summary still reads as before', () => {
    expect(chatSummary([message('Here is a plan. Second sentence.\nA second line')])).toBe('Here is a plan.')
    expect(chatSummary([message('You could ask a lot:\n- one\n- two')])).toBe('You could ask a lot')
    expect(chatSummary([message('No end mark')])).toBe('No end mark')
  })
})

describe('an id where crypto.randomUUID does not exist (before iOS 15.4)', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

  it('is still a valid, different v4 id each time', () => {
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); return bytes } })
    const ids = new Set(Array.from({ length: 200 }, () => uuid()))
    expect(ids.size).toBe(200)
    for (const id of ids) expect(id).toMatch(V4)
  })

  it('and with no crypto at all', () => {
    vi.stubGlobal('crypto', undefined)
    expect(uuid()).toMatch(V4)
  })

  it('uses the real one where it exists', () => {
    expect(uuid()).toMatch(V4)
  })
})

describe('nothing in client/src needs more than the oldest supported iPhone', () => {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) { if (name !== '__tests__') walk(path) }
      else if (/\.tsx?$/.test(name)) files.push(path)
    }
  }
  walk(join(process.cwd(), 'src'))
  const using = (pattern: RegExp, except: string[] = []) => files
    .filter((path) => !except.some((name) => path.endsWith(name)) && pattern.test(readFileSync(path, 'utf8')))
    .map((path) => path.split('/src/')[1])

  it('no regular expression lookbehind (iOS 16.4): the file does not even parse', () => {
    expect(using(/\(\?<[=!]/)).toEqual([])
  })

  it('no Object.hasOwn (iOS 15.4): the website still opens in older Safari', () => {
    expect(using(/Object\.hasOwn\(/)).toEqual([])
  })

  it('crypto.randomUUID only through lib/uuid or behind a check', () => {
    // A call with no "randomUUID" test before it on the same line.
    const bare = /^(?!.*(randomUUID\s*===?\s*'function'|'randomUUID' in crypto|crypto\.randomUUID\)|typeof crypto)).*crypto\.randomUUID\(\)/m
    expect(using(bare, ['lib/uuid.ts'])).toEqual([])
  })

  it('no class static block (iOS 16.4)', () => {
    expect(using(/^\s*static\s*\{/m)).toEqual([])
  })

  it('the built files are checked too, in CI and before a store build', () => {
    const ci = readFileSync(join(process.cwd(), '..', '.github/workflows/ci.yml'), 'utf8')
    expect(ci).toContain('node scripts/check-old-safari.mjs')
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts['cap:build']).toContain('check-old-safari.mjs')
  })
})
