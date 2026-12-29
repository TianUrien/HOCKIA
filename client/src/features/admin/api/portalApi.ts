/**
 * New admin portal: one server function per page (admin_get_today for Hoy),
 * all built on the same base sets so a number is the same everywhere.
 */
import { supabase } from '@/lib/supabase'
import { reportSupabaseError } from '@/lib/sentryHelpers'
import type { DirectoryChanges } from '../lib/clubs'
import type { GoalsData } from '../lib/goals'
import type { OpportunitiesData } from '../lib/opportunitiesPage'
import type { UsageData } from '../lib/usagePage'
import type { ActiveData, MessagesData, RetentionData } from '../lib/usageDetails'
import type { TodayData } from '../lib/portal'
import type { CountriesData, GenderData, UsersData } from '../lib/people'
import type { FileHolds, ReportAction, ReportDetail, SafetyData, SharedDevices, WatchAccount } from '../lib/safety'

let cached: { at: number; value: Promise<TodayData> } | null = null
const watchers = new Set<() => void>()

/** A decision changed what the menu badge counts: whoever shows it reads again. */
export function clearTodayCache(): void {
  cached = null
  watchers.forEach((read) => read())
}

/** Calls `read` after each decision, until the returned function is called. */
export function onTodayChanged(read: () => void): () => void {
  watchers.add(read)
  return () => { watchers.delete(read) }
}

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

type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>

/** One call to a portal function; a failure is reported once and thrown. */
export async function call<T>(fn: string, args?: Record<string, unknown>, allowEmpty = false): Promise<T> {
  const rpc = supabase.rpc.bind(supabase) as unknown as Rpc
  const { data, error } = await rpc(fn, args)
  if (error || (!allowEmpty && !data)) {
    reportSupabaseError(`admin.${fn}`, error ?? new Error(`Empty response from ${fn}`), {}, { feature: 'admin_portal', rpc: fn })
    throw new Error(`${fn} failed`)
  }
  return data as T
}

/** Objetivos: its charts and the publishing goal. The other headlines come from getToday. */
export const getGoals = () => call<GoalsData>('admin_get_goals')

/** Usuarios and its two detail pages. */
export const getUsers = () => call<UsersData>('admin_get_users')
export const getUsersCountries = () => call<CountriesData>('admin_get_users_countries')
export const getUsersGender = () => call<GenderData>('admin_get_users_gender')

/** Oportunidades: its summary. Always read fresh: who waits changes by the hour. */
export const getOpportunitiesSummary = () => call<OpportunitiesData>('admin_get_opportunities_summary')

/** Uso: counts only. */
export const getUsage = () => call<UsageData>('admin_get_usage_summary')
/** The three pages behind Uso. */
export const getUsageRetention = () => call<RetentionData>('admin_get_usage_retention')
export const getUsageActive = () => call<ActiveData>('admin_get_usage_active')
export const getUsageMessages = () => call<MessagesData>('admin_get_usage_messages')

/** Clubes: what was corrected in the directory. */
export const getDirectoryChanges = (clubId: string | null, limit: number, offset: number) => call<DirectoryChanges>('admin_get_world_changes', { p_club_id: clubId, p_limit: limit, p_offset: offset })
export const undoDirectoryChange = (id: number) => call<{ done: boolean; block?: string }>('admin_undo_world_change', { p_change_id: id })

/** Seguridad. Always read fresh: a decision changes it. */
export const getSafety = () => call<SafetyData>('admin_get_safety')

/** Accounts sharing a device or a network with a blocked one. Its own call: it reads the events table. */
/** The slowest figure on Seguridad: past this the card says it could not be read. */
export const SHARED_DEVICES_LIMIT_MS = 4_000

export function getSharedDevices(): Promise<SharedDevices> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('admin_get_shared_devices took too long')), SHARED_DEVICES_LIMIT_MS) })
  return Promise.race([call<SharedDevices>('admin_get_shared_devices'), late]).finally(() => clearTimeout(timer))
}

/** How many cases have files held, and since when. Its own call: a failure must not hide the page. */
export const getFileHolds = () => call<FileHolds>('admin_get_file_holds')

/** The accounts behind "Conviene mirar". Each opening is logged by the server. */
export const getWatchAccounts = () => call<{ read_at: string; rows: WatchAccount[] }>('admin_get_watch_accounts')

/** One report. Each opening is logged by the server. */
export const getReportDetail = (reportId: string) => call<ReportDetail>('admin_get_report_detail', { p_report_id: reportId })

export async function actOnReport(reportId: string, action: ReportAction, reason: string): Promise<void> {
  await call('admin_act_on_report', { p_report_id: reportId, p_action: action, p_reason: reason })
  clearTodayCache() // the menu badge counts waiting reports
}

export const markWatchAccount = (profileId: string, verdict: 'not_spam' | 'looked', note: string) =>
  call('admin_mark_watch_account', { p_user_id: profileId, p_verdict: verdict, p_note: note })

export const logSafetyCopy = () => call('admin_log_safety_copy', undefined, true)
