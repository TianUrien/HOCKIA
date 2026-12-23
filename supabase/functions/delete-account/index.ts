// deno-lint-ignore-file no-explicit-any
import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getServiceClient } from '../_shared/supabase-client.ts'
import { getCorsHeaders } from '../_shared/cors.ts'
import { captureException, captureMessage } from '../_shared/sentry.ts'
import { stageDeletedAccountIdentity } from '../_shared/identity-hash.ts'
import { deleteStreamAssets } from '../_shared/cloudflare-stream.ts'

// Rate limiting for delete-account endpoint (database-backed, survives cold starts)
const MAX_DELETE_ATTEMPTS = 3
const DELETE_WINDOW_SECONDS = 3600 // 1 hour

async function checkDeleteRateLimit(
  supabase: SupabaseClient<any, any, any>,
  userId: string
): Promise<{ allowed: boolean; retryAfter?: number }> {
  try {
    const { data, error } = await supabase.rpc('check_rate_limit', {
      p_identifier: userId,
      p_action_type: 'delete_account',
      p_max_requests: MAX_DELETE_ATTEMPTS,
      p_window_seconds: DELETE_WINDOW_SECONDS,
    })

    if (error) {
      console.error('[DELETE_ACCOUNT] Rate limit RPC error:', error)
      // Fail-closed for destructive operation
      return { allowed: false, retryAfter: 60 }
    }

    const result = data as { allowed: boolean; remaining: number; reset_at: string; limit: number }
    if (!result.allowed) {
      const resetAt = new Date(result.reset_at).getTime()
      const retryAfter = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))
      return { allowed: false, retryAfter }
    }

    return { allowed: true }
  } catch (err) {
    console.error('[DELETE_ACCOUNT] Rate limit check failed:', err)
    // Fail-closed for destructive operation
    return { allowed: false, retryAfter: 60 }
  }
}

interface DeleteAccountResponse {
  success: boolean
  error?: string
  correlationId?: string
  durationMs?: number
  status?: 'complete' | 'partial'
  warnings?: string[]
  deletedData?: {
    profiles: number
    messages: number
    archivedMessages?: number
    conversations: number
    applications: number
    playerMedia: number
    opportunityInboxState?: number
    clubMedia: number
    playingHistory: number
    vacancies: number
    storageFiles: number
    notifications?: number
    friendships?: number
    unreadCounters?: number
    references?: number
  }
}

type LogMeta = Record<string, unknown>

type SupabaseServerClient = SupabaseClient<any, any, any>

type StorageTarget = {
  bucket: string
  prefix: string
  label: string
}

const STORAGE_BUCKETS = ['avatars', 'gallery', 'club-media', 'player-media', 'journey', 'user-posts', 'brand-posts', 'brand-products'] as const
const STORAGE_PAGE_SIZE = 100
const DB_BATCH_SIZE = 2000
const DELETE_RELATIONS_FUNCTION = 'hard_delete_profile_relations'

const createLogger = (correlationId: string) => ({
  info: (message: string, meta?: LogMeta) => console.log(`[DELETE_ACCOUNT][${correlationId}] ${message}`, meta ?? ''),
  warn: (message: string, meta?: LogMeta) => console.warn(`[DELETE_ACCOUNT][${correlationId}] ${message}`, meta ?? ''),
  error: (message: string, meta?: LogMeta) => console.error(`[DELETE_ACCOUNT][${correlationId}] ${message}`, meta ?? ''),
})

// Sanitize error messages for client - don't leak internal implementation details
const sanitizeErrorMessage = (message?: string): string => {
  const knownErrors: Record<string, string> = {
    'Invalid or expired token': 'Session expired. Please log in again.',
    'Missing authorization header': 'Authentication required.',
    'Invalid authorization token': 'Authentication required.',
    'Supabase credentials are not configured': 'Service temporarily unavailable. Please try again later.',
    'Failed to delete profile data': 'Unable to complete deletion. Please try again.',
    'Failed to delete auth user': 'Unable to complete deletion. Please try again.',
  }

  return knownErrors[message || ''] || 'An unexpected error occurred. Please try again.'
}

const sanitizeBearerToken = (authHeader: string | null): string => {
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    throw new Error('Missing authorization header')
  }

  const token = authHeader.slice(7).trim()
  if (!token) {
    throw new Error('Invalid authorization token')
  }

  return token
}

const normalizePrefix = (prefix: string): string => prefix.replace(/^\/+/, '').replace(/\/+$/, '')

const getStorageTargets = (userId: string): StorageTarget[] =>
  STORAGE_BUCKETS.map((bucket) => ({
    bucket,
    prefix: userId,
    label: bucket,
  }))

const deleteStoragePrefix = async (client: SupabaseServerClient, target: StorageTarget): Promise<number> => {
  const normalizedPrefix = normalizePrefix(target.prefix)
  if (!normalizedPrefix) {
    return 0
  }

  const objectsToDelete: string[] = []

  const collectObjects = async (path: string) => {
    let offset = 0

    while (true) {
      const { data, error } = await client.storage.from(target.bucket).list(path, {
        limit: STORAGE_PAGE_SIZE,
        offset,
      })

      if (error) {
        if (isMissingStorageFolder(error)) {
          return
        }
        throw error
      }

      if (!data || data.length === 0) {
        break
      }

      for (const entry of data) {
        const nextPath = path ? `${path}/${entry.name}` : entry.name
        if ((entry as { id?: string | null }).id) {
          objectsToDelete.push(nextPath)
        } else {
          await collectObjects(nextPath)
        }
      }

      if (data.length < STORAGE_PAGE_SIZE) {
        break
      }

      offset += STORAGE_PAGE_SIZE
    }
  }

  await collectObjects(normalizedPrefix)

  if (objectsToDelete.length === 0) {
    return 0
  }

  let removed = 0
  for (let index = 0; index < objectsToDelete.length; index += STORAGE_PAGE_SIZE) {
    const chunk = objectsToDelete.slice(index, index + STORAGE_PAGE_SIZE)
    const { error: removeError } = await client.storage.from(target.bucket).remove(chunk)
    if (removeError) {
      throw removeError
    }
    removed += chunk.length
  }

  return removed
}

const isMissingStorageFolder = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false
  }

  const maybeError = error as { message?: string; statusCode?: number | string }
  if (maybeError.statusCode === 404 || maybeError.statusCode === '404') {
    return true
  }

  return Boolean(maybeError.message?.toLowerCase().includes('not found'))
}

const applyDeletionSummary = (
  deletedData: NonNullable<DeleteAccountResponse['deletedData']>,
  summary?: Record<string, number | null>
) => {
  if (!summary) {
    return
  }

  const pick = (key: string): number => Number(summary[key] ?? 0)

  deletedData.applications = pick('applications')
  deletedData.vacancies = pick('vacancies')
  deletedData.playingHistory = pick('playingHistory')
  deletedData.playerMedia = pick('galleryPhotos')
  deletedData.clubMedia = pick('clubMedia')
  deletedData.messages = pick('messages')
  deletedData.conversations = pick('conversations')
  deletedData.profiles = pick('profiles')

  const archived = pick('archivedMessages')
  if (archived > 0) {
    deletedData.archivedMessages = archived
  }

  const notifications = pick('profileNotifications')
  if (notifications > 0) {
    deletedData.notifications = notifications
  }

  const friendships = pick('friendships')
  if (friendships > 0) {
    deletedData.friendships = friendships
  }

  const references = pick('profileReferences')
  if (references > 0) {
    deletedData.references = references
  }

  const unreadCounters = pick('unreadCounters')
  if (unreadCounters > 0) {
    deletedData.unreadCounters = unreadCounters
  }

  const opportunityInboxState = pick('opportunityInboxState')
  if (opportunityInboxState > 0) {
    deletedData.opportunityInboxState = opportunityInboxState
  }
}

const enqueueStorageCleanupFallback = async (
  client: SupabaseServerClient,
  bucket: string,
  prefix: string,
  logger: ReturnType<typeof createLogger>
) => {
  try {
    const { data, error } = await client.rpc('enqueue_storage_objects_for_prefix', {
      p_bucket: bucket,
      p_prefix: prefix,
      p_reason: 'delete_account_fallback'
    })

    if (error) {
      throw error
    }

    return Number(data ?? 0)
  } catch (error) {
    logger.warn('Failed to enqueue storage cleanup fallback', { bucket, prefix, error })
    return 0
  }
}

const DELETION_REASONS = [
  'not_found',
  'not_enough_activity',
  'too_many_notifications',
  'bad_experience',
  'privacy',
  'mistake_or_duplicate',
  'other',
] as const

/** The member's optional answer. Older app builds send no body: both null. */
const readDeletionFeedback = async (req: Request): Promise<{ reason: string | null; comment: string | null }> => {
  try {
    const body = await req.json()
    const reason =
      typeof body?.reason === 'string' && (DELETION_REASONS as readonly string[]).includes(body.reason)
        ? body.reason
        : null
    const comment = typeof body?.comment === 'string' ? body.comment.trim().slice(0, 500) : ''
    return { reason, comment: comment.length > 0 ? comment : null }
  } catch {
    return { reason: null, comment: null }
  }
}

/** Role, country and account age of the leaving member. No id, name or email. */
const readLeaverSnapshot = async (
  client: SupabaseServerClient,
  userId: string,
  logger: ReturnType<typeof createLogger>
): Promise<{ role: string | null; country: string | null; account_age_days: number | null; is_test_account: boolean }> => {
  const empty = { role: null, country: null, account_age_days: null, is_test_account: false }
  try {
    const { data: profile, error } = await client
      .from('profiles')
      .select('role, created_at, is_test_account, base_country_id, nationality_country_id')
      .eq('id', userId)
      .maybeSingle()
    if (error) throw error
    if (!profile) return empty

    let country: string | null = null
    const countryId = profile.base_country_id ?? profile.nationality_country_id
    if (countryId != null) {
      const { data: row } = await client.from('countries').select('name').eq('id', countryId).maybeSingle()
      country = row?.name ?? null
    }
    const ageMs = Date.now() - new Date(profile.created_at).getTime()
    return {
      role: profile.role ?? null,
      country,
      account_age_days: Number.isFinite(ageMs) ? Math.max(0, Math.floor(ageMs / 86_400_000)) : null,
      is_test_account: profile.is_test_account === true,
    }
  } catch (error) {
    logger.warn('Could not read the leaver snapshot', { error })
    return empty
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin')
  const headers = getCorsHeaders(origin)

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers })
  }

  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', {
      headers,
      status: 405,
    })
  }

  const correlationId = crypto.randomUUID()
  const logger = createLogger(correlationId)
  const startedAt = performance.now()

  try {
    const token = sanitizeBearerToken(req.headers.get('Authorization'))

    const supabase = getServiceClient()

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token)

    if (authError || !user) {
      throw new Error('Invalid or expired token')
    }

    // Rate limiting check (database-backed, survives cold starts)
    const rateCheck = await checkDeleteRateLimit(supabase, user.id)
    if (!rateCheck.allowed) {
      logger.warn('Rate limit exceeded for delete-account', { userId: user.id })
      const response: DeleteAccountResponse = {
        success: false,
        error: 'Too many delete attempts. Please try again later.',
        correlationId,
      }
      return new Response(JSON.stringify(response), {
        headers: { ...headers, 'Content-Type': 'application/json', 'Retry-After': String(rateCheck.retryAfter) },
        status: 429,
      })
    }

    logger.info('Beginning account deletion', { userId: user.id })

    // Optional "why are you leaving?" answer plus an anonymous snapshot
    // (role, country, account age). Read now, while the profile still exists;
    // written only after the account is really gone. Never blocks deletion.
    const feedback = await readDeletionFeedback(req)
    const snapshot = await readLeaverSnapshot(supabase, user.id, logger)

    const deletedData: NonNullable<DeleteAccountResponse['deletedData']> = {
      profiles: 0,
      messages: 0,
      conversations: 0,
      applications: 0,
      playerMedia: 0,
      clubMedia: 0,
      playingHistory: 0,
      vacancies: 0,
      storageFiles: 0,
    }

    const warnings: string[] = []

    for (const target of getStorageTargets(user.id)) {
      try {
        const removed = await deleteStoragePrefix(supabase, target)
        if (removed > 0) {
          deletedData.storageFiles += removed
          logger.info('Removed storage files', { bucket: target.bucket, removed })
        }
      } catch (storageError) {
        logger.warn('Storage cleanup failed', { bucket: target.bucket, error: storageError })
        const normalizedPrefix = normalizePrefix(target.prefix)
        const queued = await enqueueStorageCleanupFallback(supabase, target.bucket, normalizedPrefix, logger)
        if (queued > 0) {
          warnings.push(`Queued ${queued} ${target.bucket}/${normalizedPrefix} objects for async cleanup`)
        } else {
          warnings.push(`Failed to purge ${target.bucket}/${target.prefix}`)
        }
      }
    }

    // Cloudflare Stream assets (player_videos.cf_uid — the only table holding
    // Stream uids). Must run BEFORE the relational cleanup removes the rows
    // that carry the uids. Best-effort: failures are logged as orphans and
    // never block the deletion.
    try {
      const { data: videos, error: videosError } = await supabase
        .from('player_videos')
        .select('cf_uid')
        .eq('user_id', user.id)
        .not('cf_uid', 'is', null)
      if (videosError) throw videosError
      const uids = (videos ?? []).map((v: { cf_uid: string | null }) => v.cf_uid)
      if (uids.length > 0) {
        const counts = await deleteStreamAssets(uids, `[DELETE_ACCOUNT][${correlationId}]`)
        logger.info('Cloudflare Stream cleanup', counts)
        if (counts.failed > 0) warnings.push(`Failed to remove ${counts.failed} video asset(s)`)
      }
    } catch (streamError) {
      logger.warn('Cloudflare Stream cleanup failed', { error: streamError })
      warnings.push('Video asset cleanup failed')
    }

    // Reports against this account are kept for 12 months after it is deleted
    // (migration 20261223220000). The keyed hash of the email is all that lets
    // an admin recognise the same person later. Never blocks the deletion.
    const staged = await stageDeletedAccountIdentity(supabase, user.id, user.email)
    if (staged === 'staged_without_hash' || staged === 'failed') {
      logger.warn('Reported account deleted without an identity hash', { outcome: staged })
      captureMessage('delete-account: reported account deleted without an identity hash', 'error', {
        functionName: 'delete-account', correlationId, extra: { outcome: staged },
      })
    }

    try {
      const { data, error } = await supabase.rpc(DELETE_RELATIONS_FUNCTION, {
        p_user_id: user.id,
        p_batch: DB_BATCH_SIZE,
      })

      if (error) {
        throw error
      }

      // hard_delete_profile_relations returns a jsonb object of per-table
      // delete counts (all numeric); the generated RPC type is the opaque
      // `Json`, so narrow to the real flat count-map shape it produces.
      const summary =
        data && typeof data === 'object' && !Array.isArray(data)
          ? (data as Record<string, number | null>)
          : undefined
      applyDeletionSummary(deletedData, summary)
      logger.info('Relational cleanup complete', { counts: summary })
    } catch (dbError) {
      logger.error('Database cleanup failed', { error: dbError })
      throw new Error('Failed to delete profile data')
    }

    const { error: deleteUserError } = await supabase.auth.admin.deleteUser(user.id)
    if (deleteUserError) {
      logger.error('Auth deletion failed', { error: deleteUserError })
      throw new Error('Failed to delete auth user')
    }

    try {
      const { error: feedbackError } = await supabase
        .from('account_deletion_feedback')
        .insert({ ...feedback, ...snapshot })
      if (feedbackError) throw feedbackError
    } catch (feedbackError) {
      logger.warn('Could not record deletion feedback', { error: feedbackError })
    }

    const durationMs = Math.round(performance.now() - startedAt)
    logger.info('Account deletion completed', { durationMs, warnings })

    // Reaching here means relational cleanup AND auth-user deletion both
    // succeeded (each throws above on failure) — the account itself is gone.
    // Leftover storage objects are best-effort: they're re-queued for async
    // cleanup, so they must NOT flip the result to success:false, which the
    // client surfaces as "deletion failed" while the user is already signed
    // out of a now-deleted account (stranded, unable to retry). Report the
    // storage shortfall via status:'partial' + warnings instead.
    const status: 'complete' | 'partial' = warnings.length === 0 ? 'complete' : 'partial'

    const response: DeleteAccountResponse = {
      success: true,
      correlationId,
      durationMs,
      status,
      warnings: warnings.length ? warnings : undefined,
      deletedData,
    }

    return new Response(JSON.stringify(response), {
      headers: { ...headers, 'Content-Type': 'application/json', 'X-Correlation-Id': correlationId },
      status: 200,
    })
  } catch (error: any) {
    logger.error('Delete-account error', { error })
    captureException(error, { functionName: 'delete-account', correlationId })

    // Sanitize error messages for client - don't leak internal details
    const sanitizedError = sanitizeErrorMessage(error?.message)

    const response: DeleteAccountResponse = {
      success: false,
      error: sanitizedError,
      correlationId,
    }

    return new Response(JSON.stringify(response), {
      headers: { ...headers, 'Content-Type': 'application/json', 'X-Correlation-Id': correlationId },
      status: 400,
    })
  }
})
