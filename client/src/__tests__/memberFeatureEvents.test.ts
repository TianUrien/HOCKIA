/**
 * Without cookie consent only MEMBER_FEATURE_EVENTS are sent. A database function
 * that shows members something built from another event would silently miss every
 * web member who declined, so this reads the newest version of each function.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn(), auth: { getSession: vi.fn() } } }))
import { MEMBER_FEATURE_EVENTS } from '@/lib/trackDbEvent'

const DIR = resolve(process.cwd(), '../supabase/migrations')
/** Reports for the admin and investors, not for members. */
const REPORTS = /^(admin_|_admin|public_get_investor|get_investor|refresh_|analytics_)/

function newestFunctions(): Map<string, string> {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.split('_')[0].padEnd(14, '0').localeCompare(b.split('_')[0].padEnd(14, '0')))
  const found = new Map<string, string>()
  for (const file of files) {
    const sql = readFileSync(resolve(DIR, file), 'utf8').replace(/--.*$/gm, '')
    for (const m of sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION\s+(?:public\.)?"?(\w+)"?[\s\S]*?AS\s+(\$\w*\$)([\s\S]*?)\2/gi)) found.set(m[1], m[3])
  }
  return found
}

describe('events that members see the result of', () => {
  it('are all sent without cookie consent', () => {
    const readers = [...newestFunctions()].filter(([name, body]) => !REPORTS.test(name) && /\b(FROM|JOIN)\s+(public\.)?(events|analytics_events)\b/i.test(body))
    expect(readers.length).toBeGreaterThan(5) // the scan itself still works
    const missing = readers.flatMap(([name, body]) =>
      [...body.matchAll(/event_name\s*(?:=|IN)\s*(\([^)]*\)|'[^']+')/gi)]
        .flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((e) => e[1]))
        .filter((event) => !MEMBER_FEATURE_EVENTS.has(event))
        .map((event) => `${name}: ${event}`))
    expect(missing).toEqual([])
  })
})
