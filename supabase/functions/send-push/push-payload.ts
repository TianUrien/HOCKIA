/**
 * Maps notification kind + metadata to a push notification payload.
 * Mirrors the client-side config at client/src/components/notifications/config.ts.
 */

import {
  newApplicationsCopyFromMetadata,
  reminderCopyFromMetadata,
  reminderRouteFromMetadata,
} from '../_shared/club-reminders.ts'
import { spanishPositionLabel } from '../_shared/member-language.ts'

export interface PushPayload {
  title: string
  body: string
  url: string
  /**
   * Pushes with the same tag replace each other on the phone (iPhone, Android
   * and web). Founder rule, 2026-12-17: one notice per person, so a second
   * applicant never hides the first. Only a chat, the daily profile views,
   * likes, congrats and reminders share one. No tag = always its own notice.
   */
  tag?: string
  /** OS app-icon badge count (recipient's unread total). Falls back to 1. */
  badge?: number
}

// deno-lint-ignore no-explicit-any
type Metadata = Record<string, any>

function getString(metadata: Metadata, key: string): string | null {
  const value = metadata?.[key]
  return typeof value === 'string' ? value : null
}

/**
 * A tag for something one person did. Ids are cut short where needed: Apple
 * keeps 64 bytes, and a cut tag would make two people share a notice again.
 */
function personTag(base: string, actorId: string | null, thing: string | null = null): string | undefined {
  if (!actorId) return undefined
  return [base, thing?.slice(0, 8), actorId].filter(Boolean).join('-')
}

/** The team words the client's generated headline starts with (lib/opportunityCopy genderPill). */
const TEAM_PREFIX = /^(?:men[’']s|women[’']s|boys|girls|mixed)\s+/i

/**
 * A role posted without a typed title is stored under the client's generated
 * headline — "<Team> <position>" ("Men's midfielder", "Women's head coach")
 * or the bare position (client lib/postRole defaultTitle). Recognised by
 * shape against the structured position so the push can name the position
 * instead (founder: the position, not the generated headline).
 */
export function isGeneratedHeadline(title: string, humanPosition: string | null): boolean {
  if (!humanPosition) return false
  const rest = title.trim().replace(TEAM_PREFIX, '').trim().toLowerCase()
  return rest === humanPosition.trim().toLowerCase()
}

/**
 * Per-type preference column for each notification kind, matching what the
 * settings screens promise (client components/settings/SettingsMobile.tsx and
 * pages/SettingsPage.tsx) and the columns the matching emails respect.
 * Kinds not listed are governed by notify_push (the master switch) alone.
 */
export type PushPreferenceColumn =
  | 'notify_messages'
  | 'notify_applications'
  | 'notify_opportunities'
  | 'notify_friends'
  | 'notify_references'
  | 'notify_profile_views'

const PREFERENCE_BY_KIND: Record<string, PushPreferenceColumn> = {
  message_received: 'notify_messages',
  conversation_started: 'notify_messages',
  vacancy_application_status: 'notify_applications',
  vacancy_application_received: 'notify_applications',
  applications_expired: 'notify_applications',
  applicants_closing_soon: 'notify_applications',
  applicant_last_call: 'notify_applications',
  opportunity_published: 'notify_opportunities',
  friend_request_received: 'notify_friends',
  friend_request_accepted: 'notify_friends',
  reference_request_received: 'notify_references',
  reference_request_accepted: 'notify_references',
  reference_request_rejected: 'notify_references',
  reference_updated: 'notify_references',
  profile_viewed: 'notify_profile_views',
}

export const PUSH_PREFERENCE_COLUMNS: PushPreferenceColumn[] = [
  'notify_messages', 'notify_applications', 'notify_opportunities',
  'notify_friends', 'notify_references', 'notify_profile_views',
]

export function pushPreferenceColumn(kind: string): PushPreferenceColumn | null {
  return PREFERENCE_BY_KIND[kind] ?? null
}

/**
 * Whether this kind may be pushed to a member with these settings.
 * notify_push is the master switch (off → nothing); a per-type column that is
 * explicitly false blocks its kinds. NULL/missing counts as on (the columns
 * default to true, and the settings screens read them with `?? true`).
 */
export function pushAllowed(kind: string, prefs: Partial<Record<'notify_push' | PushPreferenceColumn, boolean | null>>): boolean {
  if (!prefs.notify_push) return false
  const column = pushPreferenceColumn(kind)
  return column ? prefs[column] !== false : true
}

/** An in-app relative path ("/x"), never a protocol-relative "//host" or absolute URL. */
export function safeInternalPath(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null
  return value
}

/**
 * Whether a database-webhook event on profile_notifications should push.
 * INSERT → yes. UPDATE → only when created_at changed, which is what
 * enqueue_notification's upsert does when the same source fires again;
 * read/seen/cleared updates leave created_at alone. Anything else → no.
 * A bare record (no webhook envelope) is treated as an INSERT.
 */
// deno-lint-ignore no-explicit-any
export function shouldPushWebhookEvent(payload: any): boolean {
  if (!payload || typeof payload !== 'object') return false
  const type = payload.type
  if (type === undefined) return true
  if (type === 'INSERT') return true
  if (type === 'UPDATE') {
    const before = payload.old_record?.created_at
    const after = payload.record?.created_at
    return typeof before === 'string' && typeof after === 'string' && before !== after
  }
  return false
}

// Mirrors client components/notifications/config.ts referencesRoute.
const REFERENCES_ROUTE = '/dashboard/profile?tab=references'

/** Interface languages a push can be written in (client i18n/languages.ts). */
export type PushLanguage = 'en' | 'es'

/** The recipient's stored interface language; anything else reads as English. */
export function pushLanguageOf(value: unknown): PushLanguage {
  return value === 'es' ? 'es' : 'en'
}

/** Fallback actor name when the actor has no name (send-push/index.ts). */
export function unnamedActor(lang: PushLanguage): string {
  return lang === 'es' ? 'Alguien de Hockia' : 'A Hockia member'
}

/**
 * Spanish follows the client catalogs' rules (client/src/locales/glossary.md):
 * neutral Latin American Spanish that speaks to the member in tú (founder
 * decision 2026-11-16), no generic masculine for people. English is unchanged. Text the server stored on the
 * notification (club reminder titles, announcements) is shown as stored: club
 * reminders are already written in the publisher's language. A
 * recruiting_update title is rebuilt in Spanish from its event when the stored
 * English title is recognised (recruitingTitleEs); its summary (the role
 * title) is data and stays as stored.
 */
export function buildPushPayload(
  kind: string,
  metadata: Metadata,
  actorName: string,
  actorId: string | null = null,
  lang: PushLanguage = 'en',
): PushPayload {
  const es = lang === 'es'
  switch (kind) {
    // ── Friends ──
    case 'friend_request_received':
      return {
        title: es ? 'Solicitud de conexión' : 'Friend Request',
        body: es ? `${actorName} te envió una solicitud de conexión` : `${actorName} wants to connect`,
        // section=incoming scrolls to the incoming-requests block in
        // FriendsTab. section=requests was the old name (removed 2026-05-09)
        // and silently no-ops, leaving the user at the top of the Friends
        // tab with no idea where their request went.
        url: '/dashboard/profile?tab=friends&section=incoming',
        tag: personTag('friend-request', actorId),
      }
    case 'friend_request_accepted':
      return {
        title: es ? 'Conexión aceptada' : 'Friend Accepted',
        body: es ? `${actorName} aceptó tu solicitud de conexión` : `${actorName} accepted your friend request`,
        url: '/dashboard/profile?tab=friends',
        tag: personTag('friend-accepted', actorId),
      }

    // ── References ──
    case 'reference_request_received':
      return {
        title: es ? 'Solicitud de referencia' : 'Reference Request',
        body: es ? `${actorName} te pidió una referencia` : `${actorName} requested a reference`,
        url: REFERENCES_ROUTE,
        tag: personTag('reference-request', actorId),
      }
    case 'reference_request_accepted':
      return {
        title: es ? 'Referencia aceptada' : 'Reference Accepted',
        body: es ? `${actorName} aceptó tu solicitud de referencia` : `${actorName} accepted your reference request`,
        // Reference responses live on the dedicated References tab
        // (config.ts referenceAcceptedRoute).
        url: `${REFERENCES_ROUTE}&section=accepted`,
        tag: personTag('reference-accepted', actorId),
      }
    case 'reference_updated':
      return {
        title: es ? 'Referencia actualizada' : 'Reference Updated',
        body: es ? `${actorName} actualizó su referencia` : `${actorName} updated their reference`,
        url: REFERENCES_ROUTE,
        tag: personTag('reference-updated', actorId),
      }
    case 'reference_request_rejected':
      return {
        title: es ? 'Novedad de referencia' : 'Reference Update',
        body: es ? `${actorName} no aceptó tu solicitud de referencia` : `${actorName} declined your reference request`,
        url: REFERENCES_ROUTE,
        tag: personTag('reference-rejected', actorId),
      }

    // ── Ambassador (brand role) ──
    case 'ambassador_request_received': {
      const brandName = getString(metadata, 'brand_name')
      return {
        title: es ? 'Invitación para ser embajador/a' : 'Ambassador Invite',
        body: es
          ? `${brandName ?? actorName} te invitó a ser embajador/a de la marca`
          : brandName
            ? `${brandName} invited you to become a brand ambassador`
            : `${actorName} invited you to become a brand ambassador`,
        url: '/dashboard/profile',
        tag: personTag('ambassador-invite', actorId),
      }
    }
    case 'ambassador_request_accepted':
      return {
        title: es ? 'Invitación aceptada' : 'Ambassador Accepted',
        body: es ? `${actorName} aceptó tu invitación para ser embajador/a` : `${actorName} accepted your ambassador invitation`,
        url: '/dashboard/profile?tab=ambassadors',
        tag: personTag('ambassador-accepted', actorId),
      }

    // ── Brand offers (Phase 1; mirrors config.ts) ──
    case 'brand_offer_approved': {
      const offerTitle = getString(metadata, 'offer_title')
      return {
        title: es
          ? (metadata?.change === true ? 'Tus cambios ya están publicados' : 'Tu campaña ya está publicada')
          : (metadata?.change === true ? 'Your changes are live' : 'Your campaign is live'),
        body: es
          ? (offerTitle ? `${offerTitle} ya está visible para integrantes de Hockia.` : 'Tu campaña ya está visible para integrantes de Hockia.')
          : (offerTitle ? `${offerTitle} is now shown to members.` : 'Your campaign is now shown to members.'),
        url: '/dashboard/offers',
        tag: 'brand-offer-review',
      }
    }
    case 'brand_offer_not_approved': {
      const offerTitle = getString(metadata, 'offer_title')
      const takedown = metadata?.takedown === true
      return {
        title: es
          ? (takedown ? 'Tu campaña se dio de baja' : 'Tu campaña necesita un cambio')
          : (takedown ? 'Your campaign was taken down' : 'Your campaign needs a change'),
        body: es
          ? (offerTitle ? `${offerTitle}: revisa el motivo, edita tu campaña y publícala de nuevo.` : 'Revisa el motivo, edita tu campaña y publícala de nuevo.')
          : (offerTitle ? `${offerTitle}: see the reason, then edit and publish again.` : 'See the reason, then edit and publish again.'),
        url: '/dashboard/offers',
        tag: 'brand-offer-review',
      }
    }

    // ── Club membership (mirrors config.ts) ──
    case 'club_invitation_received':
      return {
        title: es ? 'Invitación de club' : 'Club Invite',
        body: es ? `${actorName} te invitó a sumarte al club` : `${actorName} invited you to join their club`,
        // The inviting club's profile, so the invitee can see who it is.
        url: actorId ? `/clubs/id/${encodeURIComponent(actorId)}` : '/home',
        tag: personTag('club-invite', actorId),
      }
    case 'club_invitation_accepted':
      return {
        title: es ? 'Novedad del club' : 'Club Update',
        body: es ? `${actorName} se sumó a tu club` : `${actorName} joined your club`,
        url: '/dashboard/profile',
        tag: personTag('club-joined', actorId),
      }

    // ── Profile views (aggregated daily) ──
    case 'profile_viewed': {
      const uniqueViewers = typeof metadata?.unique_viewers === 'number' ? metadata.unique_viewers : 1
      return {
        title: es ? 'Visitas al perfil' : 'Profile Views',
        body: es
          ? (uniqueViewers === 1 ? `${actorName} vio tu perfil` : `${uniqueViewers} personas vieron tu perfil hoy`)
          : uniqueViewers === 1
            ? `${actorName} viewed your profile`
            : `${uniqueViewers} people viewed your profile today`,
        url: '/dashboard/profile?tab=profile&section=viewers',
        // Single tag — daily aggregate, replace prior day's push if any.
        tag: 'profile-viewed',
      }
    }

    // ── Comments ──
    case 'profile_comment_created':
      return {
        title: es ? 'Nuevo comentario' : 'New Comment',
        body: es ? `${actorName} comentó en tu perfil` : `${actorName} commented on your profile`,
        url: '/dashboard/profile?tab=comments',
        tag: personTag('comment', actorId),
      }
    case 'profile_comment_reply':
      return {
        title: es ? 'Respuesta a un comentario' : 'Comment Reply',
        body: es ? `${actorName} respondió a un comentario de tu perfil` : `${actorName} replied to a profile comment`,
        url: '/dashboard/profile?tab=comments',
        tag: personTag('comment-reply', actorId),
      }
    case 'profile_comment_like':
      return {
        title: es ? 'Me gusta en tu comentario' : 'Comment Liked',
        body: es ? `A ${actorName} le gustó tu comentario` : `${actorName} liked your comment`,
        url: '/dashboard/profile?tab=comments',
        tag: 'comment-like',
      }
    case 'user_post_comment_received': {
      const snippet = getString(metadata, 'snippet')
      const postId = getString(metadata, 'post_id')
      return {
        title: es ? 'Nuevo comentario en tu publicación' : 'New Post Comment',
        body: snippet
          ? `${actorName}: ${snippet}`
          : es ? `${actorName} comentó tu publicación` : `${actorName} commented on your post`,
        url: '/home',
        // One notice per person and post.
        tag: personTag('post-comment', actorId, postId),
      }
    }

    case 'feed_item_comment_received': {
      const snippet = getString(metadata, 'snippet')
      const itemId = getString(metadata, 'feed_item_id')
      return {
        title: es ? 'Nuevo comentario' : 'New Comment',
        body: snippet ? `${actorName}: ${snippet}` : es ? `${actorName} comentó tu referencia` : `${actorName} commented on your reference`,
        url: '/home',
        tag: personTag('feed-comment', actorId, itemId),
      }
    }
    case 'congrats_received': {
      const count = typeof metadata?.count === 'number' ? metadata.count : 1
      const targetId = getString(metadata, 'target_id')
      const others = count - 1
      return {
        title: es ? 'Felicitaciones 👏' : 'Congrats 👏',
        body: es
          ? (others > 0
            ? `${actorName} y ${others} ${others === 1 ? 'persona más te felicitaron' : 'personas más te felicitaron'}`
            : `${actorName} te felicitó`)
          : others > 0
            ? `${actorName} and ${others} ${others === 1 ? 'other' : 'others'} congratulated you`
            : `${actorName} congratulated you`,
        url: '/home',
        // One push per item, updated as more people tap Congrats.
        tag: targetId ? `congrats-${targetId}` : 'congrats',
      }
    }
    case 'signing_tagged': {
      const club = getString(metadata, 'club_name') ?? actorName
      const postId = getString(metadata, 'post_id')
      return {
        title: es ? 'Nueva incorporación 🎉' : 'New signing 🎉',
        body: es ? `${club} publicó tu incorporación` : `${club} posted your signing`,
        url: '/home',
        tag: postId ? `signing-${postId}` : 'signing',
      }
    }

    case 'content_removed': {
      // Neutral notice (admin takedown, Figma A1): no reporter, no admin.
      const type = getString(metadata, 'content_type')
      const what = type === 'post' ? 'post' : type === 'video' ? 'video' : type === 'feed_item' ? 'post' : 'comment'
      const whatEs = what === 'post' ? 'Tu publicación se eliminó' : what === 'video' ? 'Tu video se eliminó' : 'Tu comentario se eliminó'
      return {
        title: 'Hockia',
        body: es ? `${whatEs} por no cumplir las reglas de la comunidad` : `Your ${what} was removed for breaking the community rules`,
        url: '/home',
        tag: 'removed',
      }
    }

    // ── Messages ──
    case 'message_received': {
      const conversationId = getString(metadata, 'conversation_id')
      const snippet = getString(metadata, 'snippet')
      const count = typeof metadata?.message_count === 'number' ? metadata.message_count : 1
      return {
        title: es ? 'Nuevo mensaje' : 'New Message',
        body: count > 1
          ? es ? `${actorName} te envió ${count} mensajes nuevos` : `${actorName} sent ${count} new messages`
          : snippet
            ? `${actorName}: ${snippet}`
            : es ? `${actorName} te envió un mensaje` : `${actorName} sent you a message`,
        url: conversationId ? `/messages/${conversationId}` : '/messages',
        tag: conversationId ? `msg-${conversationId}` : 'message',
      }
    }
    case 'conversation_started': {
      const conversationId = getString(metadata, 'conversation_id')
      return {
        title: es ? 'Nueva conversación' : 'New Conversation',
        body: es ? `${actorName} inició una conversación` : `${actorName} started a conversation`,
        url: conversationId ? `/messages/${conversationId}` : '/messages',
        tag: conversationId ? `msg-${conversationId}` : 'conversation',
      }
    }

    // ── Opportunities ──
    case 'opportunity_published': {
      const title = getString(metadata, 'opportunity_title')
      const clubName = getString(metadata, 'club_name')
      const opportunityId = getString(metadata, 'opportunity_id')
      return {
        title: es ? 'Nueva oportunidad' : 'New Opportunity',
        body: es
          ? (title ? `${clubName || 'Un club'} publicó: ${title}` : 'Se publicó una nueva oportunidad')
          : title
            ? `${clubName || 'A club'} published: ${title}`
            : 'A new opportunity was published',
        url: getString(metadata, 'opportunity_id')
          ? `/opportunities/${metadata.opportunity_id}`
          : '/opportunities',
        tag: opportunityId ? `opportunity-${opportunityId}` : undefined,
      }
    }
    case 'vacancy_application_received': {
      // Grouped push from club-reminders (20261021160000): one per publisher
      // per hour; the server wrote the copy and the tap target.
      if (metadata?.batched === true) {
        const copy = newApplicationsCopyFromMetadata(metadata, lang)
        return {
          title: copy.title,
          body: copy.body,
          url: safeInternalPath(getString(metadata, 'target_url')) ?? reminderRouteFromMetadata(metadata),
          // No tag: the next hour's group is about other people.
        }
      }
      // Producer emits 'opportunity_title' (not 'vacancy_title'), and the
      // applicant's name arrives as the notification ACTOR — there is no
      // applicant_name metadata key. Reading the wrong keys made every
      // applicant push read "New applicant for your opportunity".
      const vacancyTitle = getString(metadata, 'opportunity_title')
      const oppId = getString(metadata, 'opportunity_id')
      return {
        title: es ? 'Nueva postulación' : 'New Applicant',
        body: es
          ? `${actorName} se postuló a ${vacancyTitle || 'tu oportunidad'}`
          : `${actorName} applied for ${vacancyTitle || 'your opportunity'}`,
        url: oppId
          ? `/dashboard/opportunities/${oppId}/applicants`
          : '/dashboard?tab=vacancies',
        tag: personTag('application', actorId, oppId),
      }
    }
    case 'vacancy_application_status': {
      const status = getString(metadata, 'status')
      const club = getString(metadata, 'club_name') ?? (es ? 'El club' : 'The club')
      const vacancyTitle = getString(metadata, 'vacancy_title')
      const opportunityId = getString(metadata, 'opportunity_id')
      // Prefer the structured position enum ('head_coach' -> 'Head Coach'); the
      // title split is a last resort and only when the title has a real
      // "Position — Club" separator (most titles are free text where the whole
      // string is NOT a position). Mirrors client config.ts applicationStatusCopy.
      const positionEnum = getString(metadata, 'position')
      const humanPos = positionEnum
        ? positionEnum.split('_').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ')
        : null
      const titleParts = vacancyTitle ? vacancyTitle.split(/\s+[—–-]\s+/) : []
      const titleHead = titleParts.length >= 2 ? (titleParts[0]?.trim() || null) : null
      // Spanish shows the agreed position word ("Volante"); the English one is
      // still what the generated-headline check below compares against.
      const displayPos = es && positionEnum ? (spanishPositionLabel(positionEnum) ?? humanPos) : humanPos
      const position = displayPos ?? titleHead ?? (es ? 'la oportunidad' : 'the opportunity')
      // Shortlisted names the role by its title (QA 2 Oct: "considered for
      // Midfielder" named no role), falling back to the position. A role
      // posted without a typed title is stored under its generated headline
      // ("Men's midfielder" — client lib/postRole defaultTitle); the founder
      // wants the bare position there (QA round 7 re-check, item 18).
      const typedTitle = vacancyTitle && !isGeneratedHeadline(vacancyTitle, humanPos) ? vacancyTitle.trim() : null
      const role = typedTitle || position
      // Human, player-facing copy — MIRRORS client config.ts applicationStatusCopy.
      let title: string
      let body: string
      if (es) {
        switch (status) {
          case 'shortlisted':
            title = `${club} te sumó a su preselección`
            body = `Estás en consideración para ${role}.`
            break
          case 'maybe':
            title = `${club} respondió tu postulación`
            body = `Hay una novedad en tu postulación para ${position}. Ábrela para verla.`
            break
          case 'rejected':
            title = `${club} actualizó tu postulación`
            body = `Esta vez no: tu postulación para ${position} no avanzó.`
            break
          case 'filled':
            title = `${club} cubrió la oportunidad`
            body = `${typedTitle ?? displayPos ?? 'La oportunidad'} ya se cubrió. Gracias por postularte. Hay nuevas oportunidades abiertas.`
            break
          default:
            title = `${club} actualizó tu postulación`
            body = `Tu postulación para ${position} se actualizó.`
        }
      } else switch (status) {
        case 'shortlisted':
          title = `${club} shortlisted you`
          body = `You're being considered for ${role}.`
          break
        case 'maybe':
          title = `${club} replied to your application`
          body = `Open your application for ${position} to see the update.`
          break
        case 'rejected':
          title = `${club} updated your application`
          body = `Not this time for ${position}.`
          break
        case 'filled':
          // Founder copy 2026-09-26; names the role by its title; mirrors client config.ts.
          title = `${club} filled the opportunity`
          body = `${typedTitle ?? humanPos ?? 'The opportunity'} has been filled. Thanks for applying. New opportunities are open.`
          break
        default:
          title = `${club} updated your application`
          body = `Your application for ${position} was updated.`
      }
      return {
        title,
        body,
        // Deep-link to the specific opportunity (applicant's view), not
        // the listing page. Falls back to the listing if metadata is missing.
        url: opportunityId ? `/opportunities/${opportunityId}` : '/opportunities',
        // Keyed by the opportunity id, never its title: the tag travels as
        // the apns-collapse-id HTTP header, and a title with a dash like
        // "—" or an emoji made the whole iOS request fail.
        tag: opportunityId ? `app-${opportunityId}` : 'application-status',
      }
    }

    // ── Invite / offer / signing steps (server writes title + summary) ──
    case 'recruiting_update': {
      const targetUrl = getString(metadata, 'target_url')
      const event = getString(metadata, 'event')
      const storedTitle = getString(metadata, 'title')
      // Spanish: rebuilt from the event and the name the SQL wrote into the
      // stored English title; anything unrecognised gets the generic Spanish title
      // (an unrecognised English title must not reach a Spanish member).
      const spanishTitle = es ? recruitingTitleEs(event, storedTitle) : null
      return {
        title: es ? (spanishTitle || 'Novedad de incorporación') : (storedTitle || 'Recruiting update'),
        body: getString(metadata, 'summary') || (es ? 'Abre Hockia para ver qué cambió.' : 'Open Hockia to see what changed.'),
        url: safeInternalPath(targetUrl) ?? '/messages',
        // The person comes first: a long event name may be cut, the id not.
        tag: actorId ? `recruiting-${actorId}-${event ?? 'update'}` : undefined,
      }
    }

    // ── Application auto-expiry (per-player aggregate from the daily sweep) ──
    case 'applications_expired': {
      const count = typeof metadata?.count === 'number' ? metadata.count : 1
      return {
        title: es ? 'Novedad de postulaciones' : 'Application update',
        // Neutral about the club (teams often answer off-platform).
        body: es
          ? (count === 1
            ? 'Una de tus postulaciones ya no está activa en Hockia. Hay nuevas oportunidades abiertas.'
            : `${count} de tus postulaciones ya no están activas en Hockia. Hay nuevas oportunidades abiertas.`)
          : count === 1
            ? 'An application is no longer active on Hockia. Fresh opportunities are open.'
            : `${count} applications are no longer active on Hockia. Fresh opportunities are open.`,
        url: '/opportunities',
        // one per sweep day; replace any prior unread expiry push
        tag: 'applications-expired',
      }
    }

    // ── B2 · publisher reminders (club-reminders, 20261009100000) ──
    // The server writes the copy (title / summary, first names only) and the
    // ids; the tap opens the applicant (one), the role's Applicants (one
    // role), else Opportunities. Mirrors client config.ts.
    case 'applicant_last_call':
    case 'applicants_closing_soon': {
      const copy = reminderCopyFromMetadata(kind, metadata, lang)
      return {
        title: copy.title,
        body: copy.body,
        url: reminderRouteFromMetadata(metadata),
        // One reminder push per publisher per day; a newer one replaces it.
        tag: kind === 'applicant_last_call' ? 'club-reminder-last-call' : 'club-reminder-closing-soon',
      }
    }

    // ── Opportunity freshness (20261211100000) ──
    // The publisher is asked whether an opportunity is still open, reminded on
    // day 6 and told when it closed by itself. All three open the publisher's
    // Opportunities. Mirrors client components/notifications/config.ts. The
    // tag is keyed by the opportunity id, never its title (see above).
    case 'opportunity_still_open_prompt':
    case 'opportunity_still_open_last_call':
    case 'opportunity_closed_unconfirmed': {
      const title = getString(metadata, 'opportunity_title')
      const opportunityId = getString(metadata, 'opportunity_id')
      const tag = opportunityId ? `opportunity-freshness-${opportunityId}` : 'opportunity-freshness'
      if (kind === 'opportunity_still_open_prompt') {
        return {
          title: es
            ? (title ? `¿${title} sigue abierta?` : '¿Tu oportunidad sigue abierta?')
            : (title ? `Is ${title} still open?` : 'Is your opportunity still open?'),
          body: es ? 'Responde en 7 días o se cierra sola.' : 'Answer in 7 days or it closes by itself.',
          url: '/opportunities',
          tag,
        }
      }
      if (kind === 'opportunity_still_open_last_call') {
        return {
          title: es
            ? (title ? `Último día para confirmar ${title}` : 'Último día para confirmar tu oportunidad')
            : (title ? `Last day to confirm ${title}` : 'Last day to confirm your opportunity'),
          body: es ? 'Se cierra mañana si no dices que sigue abierta.' : 'It closes tomorrow unless you say it is still open.',
          url: '/opportunities',
          tag,
        }
      }
      return {
        title: es
          ? (title ? `${title} se cerró` : 'Tu oportunidad se cerró')
          : (title ? `${title} was closed` : 'Your opportunity was closed'),
        body: es
          ? 'No hubo respuesta en 7 días. Puedes publicarla de nuevo cuando quieras.'
          : 'There was no answer in 7 days. You can post it again any time.',
        url: '/opportunities',
        tag,
      }
    }

    // ── Milestones ──
    case 'profile_completed':
      return {
        title: es ? 'Perfil completo' : 'Profile Complete',
        body: es ? '¡Buen trabajo! Mantenlo al día para que quienes buscan talento puedan encontrarte.' : 'Great work! Keep it fresh so scouts can find you.',
        url: '/dashboard/profile',
        tag: 'profile-complete',
      }
    case 'account_verified':
      return {
        title: es ? 'Cuenta verificada' : 'Account Verified',
        body: es ? 'Ya tienes acceso completo a Hockia.' : 'You now have full access to Hockia.',
        url: '/settings',
        tag: 'verified',
      }

    // ── System ──
    case 'system_announcement':
      // The safety notice about a removed account opens the notification list,
      // where the full text is; its conversation is no longer listed.
      if (getString(metadata, 'notice') === 'removed_account') {
        return {
          title: getString(metadata, 'title') || (es ? 'Un mensaje sobre tu seguridad' : 'A message about your safety'),
          body: getString(metadata, 'summary') || (es ? 'Abre Hockia para leerlo.' : 'Open Hockia to read it.'),
          url: '/notifications',
          tag: 'safety-notice',
        }
      }
      return {
        title: getString(metadata, 'title') || (es ? 'Novedad de Hockia' : 'Hockia update'),
        body: getString(metadata, 'summary') || (es ? 'Tienes una novedad' : 'You have a new update'),
        url: '/home',
        tag: 'announcement',
      }

    // ── Fallback ──
    default:
      return {
        title: 'Hockia',
        body: es ? 'Tienes una notificación nueva' : 'You have a new notification',
        url: '/home',
      }
  }
}

// ── recruiting_update in Spanish (Stage 3) ──────────────────────────────────
// The SQL functions (migrations 20260928120000_recruiting_server_functions.sql
// and later redefinitions) store an English title built as
// format('<pattern>', <name>). The name is read back out of that title with
// the same pattern and the Spanish line rebuilt; the SQL is unchanged.

/** The English fallbacks the SQL uses when a name is missing. */
const FALLBACK_NAME_ES: Record<string, string> = {
  'A club': 'Un club',
  'The club': 'El club',
  'the club': 'el club',
}

/** The SQL's player fallbacks: a nameless Spanish title is used instead of "La persona …" (mirrors client lib/recruitingTitles.ts). */
const PLAYER_FALLBACK_NAMES = new Set(['A player', 'a player', 'The player'])

const RECRUITING_TITLES: Record<string, { re: RegExp; es: (name: string) => string; nameless: string }[]> = {
  invite_received: [{ re: /^(.+) invited you to apply$/, es: (n) => `${n} te invitó a postularte`, nameless: 'Te invitaron a postularte' }],
  invite_declined: [{ re: /^(.+) passed on your invite$/, es: (n) => `${n} no aceptó tu invitación`, nameless: 'No aceptaron tu invitación' }],
  offer_received: [
    { re: /^(.+) sent you an offer$/, es: (n) => `${n} te envió una oferta`, nameless: 'Recibiste una oferta' },
    { re: /^(.+) updated its offer$/, es: (n) => `${n} actualizó su oferta`, nameless: 'Se actualizó la oferta que recibiste' },
  ],
  offer_withdrawn: [{ re: /^(.+) withdrew its offer$/, es: (n) => `${n} retiró su oferta`, nameless: 'Se retiró la oferta' }],
  offer_accepted: [{ re: /^(.+) accepted your offer$/, es: (n) => `${n} aceptó tu oferta`, nameless: 'Aceptaron tu oferta' }],
  offer_declined: [{ re: /^(.+) declined your offer$/, es: (n) => `${n} no aceptó tu oferta`, nameless: 'No aceptaron tu oferta' }],
  application_withdrawn: [{ re: /^(.+) withdrew their application$/, es: (n) => `${n} retiró su postulación`, nameless: 'Se retiró una postulación' }],
  signing_marked: [{ re: /^Confirm your signing with (.+)$/, es: (n) => `Confirma tu incorporación con ${n}`, nameless: 'Confirma tu incorporación' }],
  signing_undone: [{ re: /^(.+) undid the signing$/, es: (n) => `${n} deshizo la incorporación`, nameless: 'Se deshizo la incorporación' }],
  signing_confirmed: [{ re: /^(.+) confirmed the signing$/, es: (n) => `${n} confirmó la incorporación`, nameless: 'Se confirmó la incorporación' }],
  offer_expired: [{ re: /^Your offer to (.+) expired$/, es: (n) => `Venció tu oferta a ${n}`, nameless: 'Venció tu oferta' }],
  signing_expired: [{ re: /^(.+) didn[’']t confirm the signing in 14 days$/, es: (n) => `${n} no confirmó la incorporación en 14 días`, nameless: 'La incorporación no se confirmó en 14 días' }],
}

/** The Spanish recruiting_update title, or null when the stored one is not recognised. */
export function recruitingTitleEs(event: string | null, storedTitle: string | null): string | null {
  if (!event || !storedTitle) return null
  for (const t of RECRUITING_TITLES[event] ?? []) {
    const m = storedTitle.trim().match(t.re)
    if (m && m[1].trim()) {
      const name = m[1].trim()
      if (PLAYER_FALLBACK_NAMES.has(name)) return t.nameless
      return t.es(FALLBACK_NAME_ES[name] ?? name)
    }
  }
  return null
}
