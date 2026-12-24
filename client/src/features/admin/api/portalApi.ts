/**
 * New admin portal: one server function per page (admin_get_today for Hoy),
 * all built on the same base sets so a number is the same everywhere.
 */
import { supabase } from '@/lib/supabase'
import { reportSupabaseError } from '@/lib/sentryHelpers'
import type { TodayData } from '../lib/portal'

let cached: { at: number; value: Promise<TodayData> } | null = null

/**
 * Hoy's numbers. The menu badge and the page ask in the same second, so one
 * answer serves both for a minute; a failure is never kept.
 */
export function getToday(fresh = false): Promise<TodayData> {
  if (!fresh && cached && Date.now() - cached.at < 60_000) return cached.value
  const value = fetchToday()
  cached = { at: Date.now(), value }
  value.catch(() => { if (cached?.value === value) cached = null })
  return value
}

async function fetchToday(): Promise<TodayData> {
  // The generated types do not list this function until they are regenerated.
  const { data, error } = await (supabase.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: unknown }>)('admin_get_today')
  if (error || !data) {
    reportSupabaseError('admin.today.fetch', error ?? new Error('Empty response from admin_get_today'), {}, { feature: 'admin_portal', rpc: 'admin_get_today' })
    throw new Error('admin_get_today failed')
  }
  return data as TodayData
}
