import { aiInvoke, ensureAiConsent } from '@/lib/aiConsent'
import { useEffect, useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Loader2 } from 'lucide-react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { MascotAvatar } from '@/components/hockiaAi/mascot'
import { useHockiaAiSheet } from '@/components/hockiaAi/hockiaAiSheetStore'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { useToastStore } from '@/lib/toast'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { useAuthStore } from '@/lib/auth'
import { formatNumber } from '@/i18n/format'
import { fitText, rowsFor } from '@/lib/longText'
import { AI_TEXT_MAX, type AiRoleDraft, type PostRoleStartState } from '@/lib/postRoleAi'
import { CAMPAIGN_SENTENCE_MAX, draftCampaign, keepDraft, keepSentence } from '@/lib/campaignDraft'
import { duplicateOffer, fetchMyOffers } from '@/lib/brandOffers'
import { MY_OFFERS } from '@/hooks/useBrandOffers'
import { genderPill, roleTitle } from '@/lib/opportunityCopy'
import { shortDayOf } from '@/lib/signing'
import { currentLanguage } from '@/i18n'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'
import { NEW_CAMPAIGN_PATH, NEW_OPPORTUNITY_PATH, lastEnded, type CreateKind } from './createStartStore'

/**
 * How do you want to start? (Create with Hockia AI, slice 1; Figma exports 1,
 * 5, 15, 16, 22, 33). One sheet for every create entry:
 * - "Tell Hockia AI": one sentence becomes a draft the member checks. Nothing
 *   is posted or published here. Opportunity: the existing check screen.
 *   Campaign: the existing summary card inside Hockia AI (Addendum 1).
 * - "Post again" / "Run again": the most recent closed opportunity, or ended
 *   campaign, copied into a new draft.
 * - "Start from scratch": the editor, empty.
 * States: drafting, could not fill (the words stay), daily limit (Hockia AI
 * explains; the other two choices still work).
 */
type AiState = 'idle' | 'drafting' | 'failed' | 'limit'

type Again = { id: string; title: string; sub: string } | null

type ClosedRole = { id: string; title: string; position: string | null; opportunity_type: string | null; gender: string | null; closed_at: string | null }

async function lastClosedRole(ownerId: string): Promise<ClosedRole | null> {
  const { data } = await supabase
    .from('opportunities')
    .select('id, title, position, opportunity_type, gender, closed_at')
    .eq('club_id', ownerId)
    .eq('status', 'closed')
    .order('closed_at', { ascending: false, nullsFirst: false })
    .limit(1)
  return ((data as ClosedRole[] | null) ?? [])[0] ?? null
}


export function CreateStartSheet({ kind, onClose }: { kind: CreateKind; onClose: () => void }) {
  const t = useHockiaAiT()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const addToast = useToastStore((s) => s.addToast)
  const ownerId = useAuthStore((s) => s.profile?.id ?? null)
  const authId = useAuthStore((s) => s.user?.id ?? null)
  const showAi = useHockiaAiSheet((s) => s.show)
  const [text, setText] = useState('')
  const [ai, setAi] = useState<AiState>('idle')
  const [again, setAgain] = useState<Again>(null)
  const [busy, setBusy] = useState(false)
  /** Hockia AI was asked with these words, whatever the box shows since. */
  const askedRef = useRef(false)
  const k = kind === 'opportunity' ? 'opportunity' : 'campaign'
  const max = kind === 'opportunity' ? AI_TEXT_MAX : CAMPAIGN_SENTENCE_MAX

  useEffect(() => {
    if (!ownerId) return
    let cancelled = false
    // Best effort: without it the sheet still offers Hockia AI and scratch.
    void (async () => {
      try {
        if (kind === 'opportunity') {
          const r = await lastClosedRole(ownerId)
          if (cancelled || !r) return
          const team = genderPill(r.gender)?.label
          const role = team ? t('createStart.opportunity.againRole', { title: roleTitle(r), team }) : roleTitle(r)
          const date = shortDayOf(r.closed_at)
          setAgain({ id: r.id, title: t('createStart.opportunity.again'), sub: date ? t('createStart.opportunity.againSub', { role, date }) : role })
        } else {
          const o = lastEnded(await qc.fetchQuery({ queryKey: MY_OFFERS, queryFn: fetchMyOffers, staleTime: 30_000 }))
          if (cancelled || !o) return
          const name = o.title?.trim() || t('createStart.campaign.untitled')
          const date = shortDayOf(o.ended_at)
          setAgain({ id: o.id, title: t('createStart.campaign.again'), sub: date ? t('createStart.campaign.againSub', { title: name, date }) : name })
        }
      } catch (err) {
        logger.warn('[CreateStart] last one not loaded', err)
      }
    })()
    return () => { cancelled = true }
  }, [kind, ownerId, t, qc])

  const drafting = ai === 'drafting'
  const locked = drafting || busy
  const sentence = text.trim()
  const close = () => { if (!locked) onClose() }

  const goOpportunity = (state: PostRoleStartState | null, method: 'ai' | 'scratch' | 'ai_fallback' | 'post_again') => {
    onClose()
    if (state) navigate(NEW_OPPORTUNITY_PATH, { state })
    else navigate(NEW_OPPORTUNITY_PATH)
    trackDbEvent('post_role_start', 'vacancy', undefined, { method })
  }

  const fill = async () => {
    if (sentence.length < 3 || locked) return
    if (!(await ensureAiConsent())) return
    setAi('drafting')
    askedRef.current = true
    if (kind === 'opportunity') {
      try {
        const { data, error } = await aiInvoke('role-description-draft', { body: { mode: 'from_text', text: sentence, locale: currentLanguage() } })
        if (error) throw error
        const res = data as { draft?: AiRoleDraft | null; reason?: string } | null
        if (res?.draft) { setAi('idle'); goOpportunity({ ai: { draft: res.draft, text: sentence } }, 'ai'); return }
        setAi(res?.reason === 'limit' ? 'limit' : 'failed')
      } catch (err) {
        logger.error('[CreateStart] opportunity draft failed', err)
        setAi('failed')
      }
      return
    }
    try {
      const res = await draftCampaign(sentence)
      trackDbEvent('hockia_ai_campaign_draft', undefined, undefined, res.draft ? { result: 'draft', objective: res.draft.objective, entry: 'start_sheet' } : { result: res.reason, entry: 'start_sheet' })
      if (!res.draft) { setAi(res.reason === 'limit' ? 'limit' : 'failed'); return }
      // The summary card in Hockia AI picks the draft up (For, Need, Runs, What members do).
      keepSentence(authId, sentence)
      keepDraft(authId, sentence, res.draft)
      setAi('idle')
      onClose()
      showAi('opportunities', 'campaignDraft')
    } catch (err) {
      logger.error('[CreateStart] campaign draft failed', err)
      setAi('failed')
    }
  }

  const runAgain = async () => {
    if (!again || locked) return
    if (kind === 'opportunity') { goOpportunity({ postAgainId: again.id }, 'post_again'); return }
    setBusy(true)
    try {
      const id = await duplicateOffer(again.id)
      trackDbEvent('campaign_start', 'brand_offer', id, { method: 'run_again' })
      try { await qc.refetchQueries({ queryKey: MY_OFFERS }) } catch (err) { logger.error('[CreateStart] list not refreshed', err) }
      onClose()
      navigate(`/dashboard/offers/${id}/edit`)
    } catch (err) {
      logger.error('[CreateStart] run again failed', err)
      addToast(t('createStart.campaign.againFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const scratch = () => {
    if (locked) return
    if (kind === 'opportunity') {
      // Whatever was written goes to "About the opportunity", asked or not: words are never thrown away.
      goOpportunity(sentence ? { scratchText: sentence } : null, sentence && askedRef.current ? 'ai_fallback' : 'scratch')
      return
    }
    trackDbEvent('campaign_start', undefined, undefined, { method: 'scratch' })
    onClose()
    navigate(NEW_CAMPAIGN_PATH)
  }

  const sub = ai === 'drafting' ? t(`createStart.${k}.drafting`) : ai === 'failed' ? t('createStart.failed') : ai === 'limit' ? t('createStart.limitSub') : t('createStart.aiSub')
  const title = t(`createStart.${k}.title`)

  return (
    // The panel takes focus, not the text field: a raised keyboard would hide "Post again" and "Start from scratch".
    <BottomSheet open onClose={close} ariaLabel={title} initialFocus="panel">
      <div className="flex flex-col gap-3 px-4 pb-[max(env(safe-area-inset-bottom),1.5rem)] pt-1" data-testid="create-start" data-kind={kind}>
        <h2 className="text-[22px] font-bold leading-[27px] tracking-[-0.13px] text-ink-1">{title}</h2>
        <section className="flex flex-col gap-3 rounded-[20px] bg-brand-soft p-3.5" data-testid="create-start-ai" data-state={ai}>
          <div className="flex items-center gap-3">
            <MascotAvatar state={drafting ? 'thinking' : 'calm'} size={40} ring />
            <div className="min-w-0 flex-1">
              <p className="text-[17px] font-semibold leading-[22px] text-ink-1">{t('createStart.aiTitle')}</p>
              <p className="text-secondary text-ink-2" data-testid="create-start-ai-sub">{sub}</p>
            </div>
          </div>
          {ai === 'limit' ? (
            <p className="text-body text-ink-1" data-testid="create-start-limit">{t(`createStart.${k}.limitBody`)}</p>
          ) : (
            <>
              <textarea
                value={text}
                onChange={(e) => { setText(fitText(e.target.value, text, max)); if (ai === 'failed') setAi('idle') }}
                rows={rowsFor(text, 38, 3, 8)}
                disabled={drafting}
                placeholder={t(`createStart.${k}.placeholder`)}
                aria-label={t(`createStart.${k}.aria`)}
                className="max-h-[calc(var(--sheet-vh,1dvh)*37)] w-full resize-none rounded-[14px] bg-white px-3.5 py-3 text-body text-ink-1 outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-70"
                data-testid="create-start-text"
              />
              {/* Never cut in silence: the count near the end, then the limit in words. */}
              {text.length >= max
                ? <p className="text-secondary text-ink-2" role="status" data-testid="create-start-max">{t('postDraft.maxReached', { max: formatNumber(max) })}</p>
                : text.length >= max * 0.8 && <p className="text-right text-secondary tabular-nums text-ink-2" data-testid="create-start-count">{formatNumber(text.length)}/{formatNumber(max)}</p>}
              {ai === 'failed' && <p className="text-secondary text-ink-2" data-testid="create-start-failed-note">{t(`createStart.${k}.failedNote`)}</p>}
              <button
                type="button"
                onClick={() => void fill()}
                disabled={locked || sentence.length < 3}
                aria-busy={drafting || undefined}
                aria-label={drafting ? t(`createStart.${k}.drafting`) : undefined}
                className="flex h-[52px] w-full items-center justify-center rounded-full bg-hockia-primary text-[16px] font-semibold text-white disabled:opacity-50 aria-busy:opacity-100"
                data-testid="create-start-fill"
              >
                {drafting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : ai === 'failed' ? t('createStart.tryAgain') : t('createStart.fill')}
              </button>
            </>
          )}
        </section>
        {again && (
          <Row title={again.title} sub={again.sub} onClick={() => void runAgain()} disabled={locked} busy={busy} testId="create-start-again" />
        )}
        <Row title={t('createStart.scratch')} sub={kind === 'opportunity' && sentence ? t('createStart.opportunity.scratchWords') : t(`createStart.${k}.scratchSub`)} onClick={scratch} disabled={locked} testId="create-start-scratch" />
      </div>
    </BottomSheet>
  )
}

function Row({ title, sub, onClick, disabled, busy = false, testId }: { title: string; sub: string; onClick: () => void; disabled: boolean; busy?: boolean; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[64px] items-center gap-3 rounded-[16px] border border-line bg-white px-4 py-3 text-left active:bg-surface-muted-pressed disabled:opacity-50"
      data-testid={testId}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-semibold leading-[22px] text-ink-1">{title}</span>
        <span className="block truncate text-secondary text-ink-2">{sub}</span>
      </span>
      {busy
        ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-ink-3" aria-hidden="true" />
        : <ChevronRight className="h-5 w-5 shrink-0 text-ink-3" strokeWidth={2} aria-hidden="true" />}
    </button>
  )
}
