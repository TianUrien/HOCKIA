import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useBackGuard } from '@/hooks/useBackGuard'
import { Check, ChevronRight, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { logger } from '@/lib/logger'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { Button } from '@/components/ui/Button'
import { BackGlyph } from '@/components/ui/BackGlyph'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { chipTone } from '@/components/ui/chipClasses'
import { fieldInput, fieldLabel, fieldLabelRow, fieldOptionalTag } from '@/components/ui/fieldClasses'
import { BodyField } from './BodyField'
import { HockiaAiButton } from '@/components/hockiaAi/HockiaAiButton'
import { useAiScreen } from '@/components/hockiaAi/useAiScreen'
import { useHockiaAiSheet, type AiFillResult } from '@/components/hockiaAi/hockiaAiSheetStore'
import { useToastStore } from '@/lib/toast'
import { useCountryNames } from '@/hooks/useCountryNames'
import { useBrandsT } from '@/i18n/ns/brands'
import {
  OFFER_BODY_MAX_DRAFT,
  offerBodyMax,
  OFFER_OBJECTIVES,
  OFFER_PERK_MAX,
  OFFER_ROLES,
  OFFER_TITLE_MAX,
  campaignStart,
  freshWindow,
  linkOptional,
  normalizeOfferLink,
  unprovableClaim,
  type BrandOffer,
  type OfferFields,
  type OfferObjective,
  type OfferRole,
  campaignSubmitCopy,
} from '@/lib/brandOffers'
import { draftCampaign } from '@/lib/campaignDraft'
import { formFillToast } from '@/lib/postRoleAi'
import { KindPicker } from '@/components/camps/KindPicker'
import { editorTexts, kindProblem, needByKind, type KindState, type PostKind } from '@/lib/campsAndBrands'
import { NEEDS, needLabel, type Need } from '@/lib/marketplace'
import {
  audienceEmpty,
  cardSummary,
  endForRun,
  fillEmptyCampaign,
  inferCampaignNeed,
  lastAudience,
  applyRevisedCampaign,
  placeMode,
  reviseCampaign,
  runsFor,
  stepProblems,
  type CampaignStep,
  type PlaceMode,
  type RunsFor,
  type StepField,
  type StepProblem,
} from '@/lib/campaignSteps'
import { OfferThumb } from './OfferParts'
import { PhotoField, PlaceField, ReachLine } from './OfferEditor'
import { ReviseBar, type ReviseResult } from '@/components/hockiaAi/ReviseBar'
import { AiQuestionCard, type AnswerResult } from '@/components/hockiaAi/AiQuestionCard'
import { answerInstruction, campaignQuestions, takeCampaignAnswer, type CampaignQuestionKey } from '@/lib/aiQuestions'
import { countriesFromText } from '@/lib/countriesFromText'
import { useCountries } from '@/hooks/useCountries'
import { AiFilledBanner, AiFilledMark } from '@/components/hockiaAi/AiFilledMark'
import { stillFilled } from '@/lib/aiFilled'
import { tHockiaAi } from '@/i18n/ns/hockiaAi'

type SaveState = 'idle' | 'saving' | 'saved' | 'failed'
type NeedState = { status: 'idle' | 'finding' | 'done'; need: Need | null; byBrand: boolean; text: string }

interface CampaignStepsProps {
  /** The campaign being edited; null for a new one. */
  offer: BrandOffer | null
  initial: OfferFields
  brandCountryId: number | null
  openToPartners: boolean
  userId: string
  /** The brand's campaigns, for "Same as your last campaign". */
  offers: BrandOffer[]
  /** The need saved for this campaign, if any. */
  savedNeed: Need | null
  publishing: boolean
  /** Saves a draft without leaving (autosave); returns the campaign's id. */
  saveDraft: (id: string | null, fields: OfferFields) => Promise<string>
  /** Publish (or publish changes); the page shows the limit sheet and the toast. */
  onPublish: (id: string | null, fields: OfferFields, need: Need | null) => void
  onCancel: () => void
  /** What it promotes. */
  kind: KindState
  onKindChange: (kind: PostKind, draftId: string | null) => void
  /** A campaign Hockia AI drafted: opens on "Check your campaign" (slice 6, export 7). */
  aiCheck?: boolean
}

const AUTOSAVE_MS = 1200

/**
 * Create with Hockia AI, slice 3 (exports 25 to 27, 35, 36, 38, 39): the
 * phone campaign editor in three steps. Step 1 the goal, step 2 what members
 * see, step 3 who sees it. Every missing item of a step shows at once on
 * Continue or Publish; helpers show only on focus or error; a draft saves by
 * itself. A live or paused campaign keeps "Publish changes" and saves nothing
 * until then. Desktop keeps OfferEditor.
 */
const CAMPAIGN_STEP_OF: Partial<Record<keyof OfferFields, CampaignStep>> = { objective: 1, title: 2, body: 2, perk: 2, promo_code: 2, roles: 3, everywhere: 3, country_ids: 3 }
const CAMPAIGN_FILL_KEYS: (keyof OfferFields)[] = ['objective', 'title', 'body', 'perk', 'promo_code', 'roles', 'everywhere', 'country_ids']

export function CampaignSteps({ offer, initial, brandCountryId, openToPartners, userId, offers, savedNeed, publishing, saveDraft, onPublish, onCancel, kind, onKindChange, aiCheck = false }: CampaignStepsProps) {
  const t = useBrandsT()
  const addToast = useToastStore((s) => s.addToast)
  const showAi = useHockiaAiSheet((s) => s.show)
  const names = useCountryNames()
  const { countries } = useCountries()
  const isChange = offer?.status === 'live' || offer?.status === 'paused'
  const anchor = isChange && offer?.ends_at ? offer.starts_at ?? offer.live_at : null

  const [f, setF] = useState<OfferFields>(() => freshWindow(initial, isChange))
  const [step, setStep] = useState<CampaignStep>(() => (offer ? 3 : 1))
  const [shown, setShown] = useState<Record<CampaignStep, boolean>>({ 1: false, 2: false, 3: false })
  const [focus, setFocus] = useState<string | null>(null)
  const [needOpen, setNeedOpen] = useState(false)
  const [need, setNeed] = useState<NeedState>(() => ({ status: savedNeed ? 'done' : 'idle', need: savedNeed, byBrand: Boolean(savedNeed), text: '' }))
  const [place, setPlace] = useState<PlaceMode | null>(() => placeMode(initial, brandCountryId))
  const set = <K extends keyof OfferFields>(key: K, value: OfferFields[K]) => setF((prev) => ({ ...prev, [key]: value }))
  // Check your campaign: until the brand taps Edit on a card.
  const [checking, setChecking] = useState(aiCheck && !isChange)
  const checkView = checking && step === 3
  const [aiWritten, setAiWritten] = useState<Partial<Record<keyof OfferFields, string>>>({})
  const [aiBanner, setAiBanner] = useState<{ count: number; step: CampaignStep; here: boolean; kept: boolean } | null>(null)
  useEffect(() => { setAiBanner((b) => (b && b.step !== step ? null : b)) }, [step])
  const filledNow = stillFilled(f, aiWritten)
  const markFor = (...keys: (keyof OfferFields)[]) => (keys.some((k) => filledNow.has(k)) ? <AiFilledMark className="ml-2 align-middle" /> : null)

  // ── Autosave (drafts only) ────────────────────────────────────────────────
  const [draftId, setDraftId] = useState<string | null>(offer?.id ?? null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const lastSaved = useRef(JSON.stringify(initial))
  const saving = useRef(false)
  const autosave = useCallback(async (fields: OfferFields) => {
    if (isChange || !fields.objective || saving.current) return
    const snapshot = JSON.stringify(fields)
    if (snapshot === lastSaved.current) return
    // More than a draft can hold: the box says so, and it saves again once shortened.
    if ((fields.body ?? '').trim().length > OFFER_BODY_MAX_DRAFT) { setSaveState('idle'); return }
    saving.current = true
    setSaveState('saving')
    try {
      const id = await saveDraft(draftId, fields)
      setDraftId(id)
      lastSaved.current = snapshot
      setSaveState('saved')
    } catch (err) {
      logger.error('[CampaignSteps] autosave failed', err)
      setSaveState('failed')
    } finally {
      saving.current = false
    }
  }, [isChange, saveDraft, draftId])
  useEffect(() => {
    if (isChange) return
    const timer = window.setTimeout(() => { void autosave(f) }, AUTOSAVE_MS)
    return () => window.clearTimeout(timer)
  }, [f, autosave, isChange])

  // ── Where members find it (need inference, founder decision 2) ───────────
  const needText = `${(f.title ?? '').trim()}\n${(f.body ?? '').trim()}`
  const findNeed = useCallback(async () => {
    if (need.byBrand || needByKind(kind.value) || need.text === needText || needText.trim().length < 3) return
    setNeed((n) => ({ ...n, status: 'finding', text: needText }))
    const res = await inferCampaignNeed(f.title ?? '', f.body ?? '').catch(() => ({ need: null }))
    trackDbEvent('hockia_ai_campaign_need', undefined, undefined, { result: res.need ? 'need' : 'none' })
    setNeed((n) => (n.byBrand ? n : { status: 'done', need: res.need, byBrand: false, text: needText }))
  }, [need.byBrand, need.text, needText, f.title, f.body, kind.value])
  // Each arrival at step 3 asks again while the need is still Hockia's, so it follows the latest words (UX 2026-12-12).
  useEffect(() => { if (step === 3) void findNeed() }, [step]) // eslint-disable-line react-hooks/exhaustive-deps
  // What it is decides before Hockia AI's guess; the brand's own choice, before both.
  const byKind = needByKind(kind.value)
  const shownNeed = need.byBrand ? need.need : byKind ?? need.need
  const pickKind = (k: PostKind) => {
    // A saved section that only followed the old kind follows the new one ('' = saved, not chosen here).
    if (need.byBrand && need.text === '' && need.need === byKind) setNeed({ status: 'idle', need: null, byBrand: false, text: '' })
    onKindChange(k, isChange ? null : draftId)
  }
  const pickNeed = (n: Need) => { setNeed({ status: 'done', need: n, byBrand: true, text: needText }); setNeedOpen(false) }

  // ── Steps and what is missing ─────────────────────────────────────────────
  // Waiting or failed counts as missing: Publish lists it with the rest (UX 2026-12-12).
  const needForCheck = shownNeed
  const kindMissing = kindProblem(kind)
  const bodyMax = offerBodyMax(f.objective, kind.value)
  const problems = useMemo(() => stepProblems(f, step, { liveAt: anchor, openToPartners, need: needForCheck, kind: kindMissing, bodyMax }), [f, step, anchor, openToPartners, needForCheck, kindMissing, bodyMax])
  const shownProblems: StepProblem[] = shown[step] ? problems : []
  // A kind that could not be read is not something to add: its own box says it.
  const listed = shownProblems.filter((p) => p.field !== 'kind' || kind.status === 'ok')
  const errorFor = (field: StepField) => shownProblems.filter((p) => p.field === field).map((p) => p.message)
  const next = () => {
    if (problems.length) { setShown((s) => ({ ...s, [step]: true })); window.scrollTo({ top: 0, behavior: 'smooth' }); return }
    setStep((s) => (s < 3 ? ((s + 1) as CampaignStep) : s))
    window.scrollTo({ top: 0 })
  }
  const back = () => (step === 1 || (offer && step === 3) ? onCancel() : setStep((s) => (s - 1) as CampaignStep))
  useBackGuard(step > 1 && !(offer && step === 3), back)
  const publish = () => {
    // Every step, so an Edit from the summary that broke step 2 is caught too.
    for (const s of [1, 2, 3] as CampaignStep[]) {
      if (stepProblems(f, s, { liveAt: anchor, openToPartners, need: needForCheck, kind: kindMissing, bodyMax }).length) {
        setShown((x) => ({ ...x, [s]: true }))
        setChecking(false)
        setStep(s)
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
    }
    // A draft goes live now: its window starts today (the server's rule).
    const days = runsFor(f, anchor) ?? 14
    const fields = isChange ? f : { ...f, starts_at: null, ends_at: endForRun(new Date(), days) }
    onPublish(draftId, fields, shownNeed)
  }

  const kindQuestion = (legend: 'section' | 'hidden') => <KindPicker kind={kind} legend={legend} invalid={errorFor('kind').length > 0} onChange={pickKind} />

  // ── Fields ────────────────────────────────────────────────────────────────
  const pickObjective = (o: OfferObjective) => setF((prev) => ({
    ...prev,
    objective: o,
    roles: o === 'ambassador' ? ['player'] : prev.roles,
    perk: o === 'offer' ? prev.perk : '',
    promo_code: o === 'offer' ? prev.promo_code : '',
    ends_at: prev.ends_at ?? endForRun(campaignStart({ starts_at: null }), 14),
  }))
  const runs = runsFor(f, anchor)
  const setRuns = (d: RunsFor) => set('ends_at', endForRun(campaignStart({ starts_at: isChange ? f.starts_at : null }, anchor), d))
  const setPlaceMode = (m: PlaceMode) => {
    setPlace(m)
    if (m === 'everywhere') setF((p) => ({ ...p, everywhere: true, country_ids: [], regions: [] }))
    else if (m === 'my_country' && brandCountryId != null) setF((p) => ({ ...p, everywhere: false, country_ids: [brandCountryId], regions: [] }))
    else setF((p) => ({ ...p, everywhere: false, country_ids: p.country_ids.filter((id) => id !== brandCountryId || (p.regions ?? []).length > 0) }))
  }
  const previous = useMemo(() => lastAudience(offers, offer?.id), [offers, offer?.id])
  const samePrevious = previous && [...previous.roles].sort().join() === [...f.roles].sort().join()
    && previous.everywhere === (f.everywhere ?? false)
    && [...previous.country_ids].sort().join() === [...f.country_ids].sort().join()
    && [...(previous.regions ?? [])].sort().join() === [...(f.regions ?? [])].sort().join()
  const applyPrevious = () => {
    if (!previous) return
    const roles = f.objective === 'ambassador' ? ['player' as OfferRole] : previous.roles
    setF((p) => ({ ...p, ...previous, roles }))
    setPlace(placeMode(previous, brandCountryId))
  }
  // A new campaign starts with the audience of the last one (spec rule).
  const seeded = useRef(false)
  useEffect(() => {
    if (seeded.current || offer || !previous || step !== 3) return
    seeded.current = true
    if (audienceEmpty(f)) applyPrevious()
    // applyPrevious only reads state that this effect is gated on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, offer, previous])

  // ── Hockia AI: "Fill this in from my words" (empty fields only) ───────────
  const fill = useCallback(async (text: string): Promise<AiFillResult> => {
    try {
      const res = await draftCampaign(text)
      if (!res.draft) return res.reason === 'limit' ? 'limit' : 'failed'
      const out = fillEmptyCampaign(f, res.draft, brandCountryId)
      trackDbEvent('hockia_ai_form_fill', undefined, undefined, { screen: 'newCampaign', filled: out.filled, kept: out.kept })
      if (!out.filled && !(res.draft.need && !need.need)) return 'nothing'
      setF(out.fields)
      setPlace(placeMode(out.fields, brandCountryId))
      // "Filled by Hockia AI" marks and the banner (slice 6, export 17).
      setAiWritten((prev) => {
        const next = { ...prev }
        for (const k of CAMPAIGN_FILL_KEYS) if (JSON.stringify(out.fields[k]) !== JSON.stringify(f[k])) next[k] = JSON.stringify(out.fields[k])
        return next
      })
      const here = CAMPAIGN_FILL_KEYS.every((k) => JSON.stringify(out.fields[k]) === JSON.stringify(f[k]) || CAMPAIGN_STEP_OF[k] === step)
      setAiBanner({ count: out.filled, step, here, kept: out.kept > 0 })
      if (res.draft.need && !need.need) setNeed({ status: 'done', need: res.draft.need, byBrand: false, text: '' })
      // The banner is the one message for this fill (UX 2026-12-12).
      if (checkView) addToast(formFillToast(out.filled, out.kept), 'success')
      return 'filled'
    } catch (err) {
      logger.error('[CampaignSteps] fill failed', err)
      return 'failed'
    }
  }, [f, brandCountryId, need.need, addToast, step, checkView])
  useAiScreen(isChange ? null : 'newCampaign', null, fill)

  // ── Check your campaign: "Tell Hockia AI what to change" ─────────────────
  const revise = async (instruction: string): Promise<ReviseResult> => {
    try {
      const res = await reviseCampaign(f, need.need, brandCountryId, instruction)
      trackDbEvent('hockia_ai_revise', 'brand_offer', draftId ?? undefined, { result: res.draft ? 'draft' : res.reason })
      if (!res.draft) return res.reason === 'limit' ? 'limit' : 'failed'
      const next = applyRevisedCampaign(f, res.draft, res.sentPlace, brandCountryId)
      // Nothing changed: say so, never "Changed" (UX 2026-12-12).
      if (JSON.stringify(next) === JSON.stringify(f) && !(res.draft.need && res.draft.need !== need.need && !need.byBrand)) return 'failed'
      setF(next)
      setPlace(placeMode(next, brandCountryId))
      if (res.draft.need && !need.byBrand) setNeed({ status: 'done', need: res.draft.need, byBrand: false, text: '' })
      addToast(tHockiaAi('revise.done'), 'success')
      return 'done'
    } catch (err) {
      logger.error('[CampaignSteps] revise failed', err)
      return 'failed'
    }
  }
  // Hockia AI asks (slice 7, export 9): worked out once from the drafted campaign.
  const [questions] = useState(() => (aiCheck && !isChange ? campaignQuestions(initial, brandCountryId) : []))
  const [doneQuestions, setDoneQuestions] = useState<CampaignQuestionKey[]>([])
  const openQuestion = questions.find((q) => !doneQuestions.includes(q.key) && (q.key !== 'who' || f.roles.length === 0)) ?? null
  const answered = (key: CampaignQuestionKey, how: 'chip' | 'typed' | 'skip') => {
    setDoneQuestions((xs) => [...xs, key])
    trackDbEvent('hockia_ai_question', 'brand_offer', draftId ?? undefined, { key, how })
  }
  // A typed answer keeps only the asked field from the revised draft (UX 2026-12-12).
  const answerTyped = async (key: CampaignQuestionKey, question: string, text: string): Promise<AnswerResult> => {
    try {
      // "Where do they live?" answered with country names: taken as written,
      // no AI call. Anything else goes to Hockia AI as before (fault 37).
      if (key === 'where') {
        const ids = await countriesFromText(text, countries).catch(() => null)
        if (ids?.length) {
          const next = { ...f, everywhere: false, country_ids: ids, regions: [] }
          setF(next)
          setPlace(placeMode(next, brandCountryId))
          answered(key, 'typed')
          return 'done'
        }
      }
      const instruction = answerInstruction(question, text)
      const res = await reviseCampaign(f, need.need, brandCountryId, instruction)
      trackDbEvent('hockia_ai_revise', 'brand_offer', draftId ?? undefined, { result: res.draft ? 'draft' : res.reason, question: key })
      if (!res.draft) return res.reason === 'limit' ? 'limit' : 'failed'
      const next = takeCampaignAnswer(f, key, res.draft, res.sentPlace, brandCountryId)
      if (!next) return 'unusable'
      setF(next)
      setPlace(placeMode(next, brandCountryId))
      answered(key, 'typed')
      return 'done'
    } catch (err) {
      logger.error('[CampaignSteps] answer failed', err)
      return 'failed'
    }
  }
  const answerChip = (key: CampaignQuestionKey, value: string) => {
    if (key === 'who') set('roles', value === 'all' ? OFFER_ROLES.map((r) => r.value) : [value as OfferRole])
    else if (value === 'choose') { setChecking(false); setPlaceMode('choose') }
    else setPlaceMode(value as PlaceMode)
    answered(key, 'chip')
  }
  const panelRef = useRef<HTMLDivElement>(null)
  const [panelHeight, setPanelHeight] = useState(0)
  useLayoutEffect(() => {
    const el = panelRef.current
    if (!el) return
    const read = () => setPanelHeight(el.offsetHeight)
    read()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const needsLink = !linkOptional(f.objective)
  const photoMissing = !f.image_url
  const linkMissing = needsLink && !normalizeOfferLink(f.link_url)
  const ownMissing = photoMissing || linkMissing
  // Amber while something only the brand can add is missing; a plain "Photo and link" section after (UX review 2026-12-12).
  const ownRef = useRef<HTMLElement>(null)
  // The caption under the disabled Publish takes the brand to what blocks it.
  const showMissing = () => {
    const box = ownRef.current
    if (!box) return
    box.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const target = photoMissing ? box.querySelector<HTMLElement>('button') : box.querySelector<HTMLElement>('#campaign-check-link')
    target?.focus({ preventScroll: true })
  }
  const missingCaption = photoMissing && linkMissing ? t('campaignSteps.check.missingBoth') : photoMissing ? t('campaignSteps.check.missingPhoto') : t('campaignSteps.check.missingLink')
  const roleNames = f.objective === 'ambassador' ? [OFFER_ROLES.find((r) => r.value === 'player')?.label ?? ''] : OFFER_ROLES.filter((r) => f.roles.includes(r.value)).map((r) => r.label)
  const placeText = !f.everywhere && f.country_ids.length ? names(f.country_ids).join(', ') : t('offerEditor.everywhere')

  const claim = unprovableClaim(`${f.title ?? ''} ${f.body ?? ''}`)
  const texts = editorTexts(f.objective, kind.value)
  const hint = (id: string, text: string, errors: string[] = []) => (
    errors.length
      ? <p className="mt-1.5 text-caption text-status-danger">{errors.join(' ')}</p>
      : focus === id ? <p className="mt-1.5 text-caption text-ink-3">{text}</p> : null
  )
  const focusProps = (id: string) => ({ onFocus: () => setFocus(id), onBlur: () => setFocus((x) => (x === id ? null : x)) })
  const headTitle = isChange ? t('offerEditor.titleEdit') : t('offerEditor.titleNew')
  const stepTitle = checkView ? t('campaignSteps.check.title') : { 1: t('camps.kindLegend'), 2: t('campaignSteps.step2Title'), 3: t('campaignSteps.step3Title') }[step]
  const countryNames = names(f.country_ids)

  return (
    <div className="flex min-h-screen flex-col bg-white" data-testid="campaign-steps" data-step={step}>
      {/* The header's own background runs up behind the clock: the page used to show through that strip (fault 39). */}
      <header className="sticky top-0 z-10 shrink-0 bg-white pt-[env(safe-area-inset-top)]">
        <div className="relative flex h-11 items-center justify-between px-4">
          <button type="button" onClick={back} className="flex h-11 items-center gap-0.5 text-body text-brand-primary" data-testid="campaign-steps-back">
            {step > 1 && !(offer && step === 3) ? <BackGlyph className="-ml-1.5 h-6 w-6" strokeWidth={2} /> : null}
            {step > 1 && !(offer && step === 3) ? t('campaignSteps.back') : t('offerEditor.cancel')}
          </button>
          <span className="pointer-events-none absolute inset-x-[5.5rem] truncate whitespace-nowrap text-center text-body font-semibold text-ink-1">{headTitle}</span>
          {isChange ? <span aria-hidden="true" className="w-8" /> : (
            <HockiaAiButton onClick={() => showAi('header')} hasSuggestion={false} className="-mr-1.5" testId="campaign-hockia-ai" />
          )}
        </div>
        <div className="flex gap-1.5 px-5 pb-1 pt-1" aria-hidden="true">
          {[1, 2, 3].map((n) => <span key={n} className={cn('h-[3px] flex-1 rounded-full', n <= step ? 'bg-brand-primary' : 'bg-line')} />)}
        </div>
        <div className="flex h-5 items-center justify-end px-5">
          {saveState === 'failed' ? (
            <button type="button" onClick={() => { lastSaved.current = ''; void autosave(f) }} className="relative text-caption text-status-danger before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']" data-testid="campaign-save-state" data-state="failed">
              {t('campaignSteps.saveFailed')}
            </button>
          ) : (
            <span role="status" aria-live="polite" className="text-caption text-ink-2" data-testid="campaign-save-state" data-state={saveState}>
              {saveState === 'saving' ? t('offerEditor.saving') : saveState === 'saved' ? t('campaignSteps.saved') : null}
            </span>
          )}
        </div>
      </header>

      {/* Room for the bottom panel as tall as it really is: with a question open it outgrew a fixed space and covered "Add photo" (fault 38). */}
      <main className={cn('flex-1 space-y-6 px-5 pt-2', checkView ? 'pb-64' : 'pb-44')} style={panelHeight ? { paddingBottom: panelHeight + 24 } : undefined}>
        <h1 className="font-display text-[28px] font-bold leading-[1.15] tracking-[-0.02em] text-ink-1">{stepTitle}</h1>

        {aiBanner && aiBanner.step === step && !checkView ? <AiFilledBanner count={aiBanner.count} here={aiBanner.here} kept={aiBanner.kept} /> : null}

        {listed.length ? (
          <div role="alert" className="rounded-[14px] bg-status-danger-soft px-4 py-3" data-testid="campaign-missing">
            <p className="text-row font-semibold text-status-danger">{t('campaignSteps.missingTitle', { count: listed.length })}</p>
            <ul className="mt-1 list-disc pl-5 text-row text-ink-1">
              {listed.map((p) => <li key={p.message}>{p.message}</li>)}
            </ul>
          </div>
        ) : null}

        {checkView ? (
          <div className="space-y-4" data-testid="campaign-check">
            <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-brand-soft px-3 text-caption font-semibold text-brand-primary">
              <Sparkles className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />
              {t('campaignSteps.check.pill')}
            </span>
            {kindQuestion('section')}
            <CheckCard title={t('campaignSteps.check.campaignCard')} edit={t('campaignSteps.edit')} onEdit={() => { setChecking(false); setStep(2) }} testId="campaign-check-campaign">
              <CheckRow label={t('campaignSteps.check.goal')} value={cardSummary(f)} />
              <CheckRow label={t('offerEditor.titleLabel')} value={f.title ?? ''} />
              <CheckRow label={texts.bodyLabel} value={f.body ?? ''} />
              {f.objective === 'offer' && (f.perk ?? '').trim() ? <CheckRow label={t('campaignSteps.check.perk')} value={(f.perk ?? '').trim()} /> : null}
            </CheckCard>
            <CheckCard title={t('campaignSteps.check.whoCard')} edit={t('campaignSteps.edit')} onEdit={() => setChecking(false)} testId="campaign-check-who">
              <CheckRow label={t('campaignSteps.check.where')} value={placeText} />
              <CheckRow label={t('campaignSteps.check.who')} value={roleNames.join(', ')} />
              <CheckRow label={t('campaignSteps.runsFor')} value={runs === 7 ? t('campaignSteps.oneWeek') : t('campaignSteps.twoWeeks')} />
              {shownNeed ? <CheckRow label={t('campaignSteps.check.foundIn')} value={needLabel(shownNeed)} /> : null}
            </CheckCard>
            <section ref={ownRef} className={cn('scroll-mt-24 space-y-3 rounded-[20px] p-4', ownMissing ? 'bg-status-warning-soft' : 'bg-surface-subtle')} data-testid="campaign-check-own" data-state={ownMissing ? 'missing' : 'done'}>
              {ownMissing ? (
                <div>
                  <p className="text-body font-semibold text-ink-1">{needsLink ? t('campaignSteps.check.ownTitleTwo') : t('campaignSteps.check.ownTitleOne')}</p>
                  <p className="mt-0.5 text-row text-ink-2">{t('campaignSteps.check.ownHint')}</p>
                </div>
              ) : (
                <p className="text-body font-semibold text-ink-1">{needsLink ? t('campaignSteps.check.ownDoneTwo') : t('campaignSteps.check.ownDoneOne')}</p>
              )}
              <PhotoField hint={texts.photoHint} url={f.image_url} userId={userId} onChange={(url) => set('image_url', url)} />
              {needsLink ? (
                <div>
                  <label htmlFor="campaign-check-link" className={fieldLabel}>{byKind ? t('campaignSteps.websiteLabel') : t('campaignSteps.linkLabel')}</label>
                  <input id="campaign-check-link" type="url" inputMode="url" autoCapitalize="none" value={f.link_url ?? ''} placeholder={t('offerEditor.linkPlaceholder')} onChange={(e) => set('link_url', e.target.value)} className={cn(fieldInput, 'bg-white')} data-testid="campaign-check-link" />
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="space-y-3">
            {kindQuestion('hidden')}
            <h2 className="pt-5 font-display text-[28px] font-bold leading-[1.15] tracking-[-0.02em] text-ink-1">{t('campaignSteps.step1Title')}</h2>
            {filledNow.has('objective') ? <AiFilledMark /> : null}
            <div role="radiogroup" aria-label={t('offerEditor.objectiveLabel')} className="space-y-3">
              {OFFER_OBJECTIVES.map((o) => {
                const on = f.objective === o.value
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => pickObjective(o.value)}
                    className={cn('flex w-full items-center gap-3 rounded-[18px] px-4 py-3.5 text-left ring-1 ring-inset', on ? 'bg-brand-soft ring-brand-primary' : 'bg-white ring-line')}
                    data-testid={`campaign-goal-${o.value}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-body font-semibold', on ? 'text-brand-primary' : 'text-ink-1')}>{o.label}</span>
                      <span className="mt-0.5 block text-row text-ink-2">{o.hint}</span>
                    </span>
                    {on ? <Check className="h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" /> : null}
                  </button>
                )
              })}
            </div>
            {isChange ? null : (
              <button type="button" onClick={() => showAi('header')} className="flex h-12 w-full items-center justify-between rounded-[14px] px-1 text-body font-semibold text-brand-primary" data-testid="campaign-tell-ai">
                {t('campaignSteps.tellAi')}
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-6">
            <div>
              <PhotoField hint={texts.photoHint} url={f.image_url} userId={userId} onChange={(url) => set('image_url', url)} />
            </div>
            <div>
              <label htmlFor="campaign-title" className={fieldLabel}>{t('offerEditor.titleLabel')}{markFor('title')}</label>
              <input id="campaign-title" value={f.title ?? ''} maxLength={OFFER_TITLE_MAX + 20} placeholder={texts.title} onChange={(e) => set('title', e.target.value)} className={cn(fieldInput, errorFor('card').length && !(f.title ?? '').trim() ? 'ring-status-danger' : '')} {...focusProps('title')} data-testid="campaign-title" />
            </div>
            <div>
              <label htmlFor="campaign-body" className={fieldLabel}>{texts.bodyLabel}{markFor('body')}</label>
              <BodyField
                id="campaign-body"
                value={f.body ?? ''}
                max={bodyMax}
                placeholder={texts.body}
                onChange={(e) => set('body', e.target.value)}
                {...focusProps('body')}
                data-testid="campaign-body"
                note={claim ? <p className="mt-1.5 text-caption text-status-warning" data-testid="campaign-claim">{t('offerEditor.claimWarning', { claim })}</p> : hint('body', texts.bodyHint, errorFor('card'))}
              />
            </div>
            {f.objective === 'offer' ? (
              <div className="space-y-4">
                <div>
                  <div className={fieldLabelRow}><label htmlFor="campaign-perk">{t('offerEditor.perkLabel')}{markFor('perk')}</label><span className={fieldOptionalTag}>{t('offerEditor.optional')}</span></div>
                  <input id="campaign-perk" value={f.perk ?? ''} maxLength={OFFER_PERK_MAX + 10} placeholder={t('offerEditor.perkPlaceholder')} onChange={(e) => set('perk', e.target.value)} className={fieldInput} {...focusProps('perk')} />
                  {hint('perk', t('offerEditor.perkHint'), errorFor('perk'))}
                </div>
                <div>
                  <div className={fieldLabelRow}><label htmlFor="campaign-code">{t('offerEditor.codeLabel')}{markFor('promo_code')}</label><span className={fieldOptionalTag}>{t('offerEditor.optional')}</span></div>
                  <input id="campaign-code" value={f.promo_code ?? ''} autoCapitalize="characters" onChange={(e) => set('promo_code', e.target.value)} className={fieldInput} {...focusProps('code')} />
                  {hint('code', t('offerEditor.codeHint'), errorFor('code'))}
                </div>
              </div>
            ) : null}
            <div>
              <div className={fieldLabelRow}>
                <label htmlFor="campaign-link">{byKind ? t('campaignSteps.websiteLabel') : linkOptional(f.objective) ? t('campaignSteps.linkLabelOptional') : t('campaignSteps.linkLabel')}</label>
                {linkOptional(f.objective) ? <span className={fieldOptionalTag}>{t('offerEditor.optional')}</span> : null}
              </div>
              <input id="campaign-link" type="url" inputMode="url" autoCapitalize="none" value={f.link_url ?? ''} placeholder={t('offerEditor.linkPlaceholder')} onChange={(e) => set('link_url', e.target.value)} className={fieldInput} {...focusProps('link')} data-testid="campaign-link" />
              {hint('link', linkOptional(f.objective) ? t('offerEditor.linkHintOptional') : t('offerEditor.linkHint'), errorFor('link'))}
            </div>
          </div>
        ) : null}

        {step === 3 && !checkView ? (
          <div className="space-y-7">
            <section className="rounded-[20px] bg-surface-subtle p-3" data-testid="campaign-summary">
              <div className="flex items-start gap-3">
                <OfferThumb url={f.image_url} className="h-16 w-16 shrink-0 rounded-[14px]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-semibold text-ink-1">{f.title}</p>
                  <p className="line-clamp-2 text-row text-ink-2">{f.body}</p>
                  <p className="mt-1 text-caption text-ink-3">{cardSummary(f)}</p>
                </div>
                <button type="button" onClick={() => setStep(2)} className="flex h-11 shrink-0 items-center px-2 text-row font-semibold text-brand-primary" data-testid="campaign-summary-edit">{t('campaignSteps.edit')}</button>
              </div>
            </section>
            <div className="-mt-4 flex min-h-11 items-center justify-between gap-3 px-1" data-testid="campaign-need" data-state={byKind ? 'done' : need.status}>
              <p className={cn('text-row', errorFor('need').length ? 'text-status-danger' : 'text-ink-2')}>
                {shownNeed ? t('campaignSteps.needLine', { need: needLabel(shownNeed) }) : t('campaignSteps.needChoose')}
              </p>
              <button type="button" onClick={() => setNeedOpen(true)} className="flex h-11 shrink-0 items-center px-1 text-row font-semibold text-brand-primary" data-testid="campaign-need-change">
                {shownNeed ? t('campaignSteps.change') : t('campaignSteps.choose')}
              </button>
            </div>

            <fieldset>
              <div className="mb-2 flex items-center justify-between gap-3">
                <legend className="text-body font-semibold text-ink-1">{t('offerEditor.whoFor')}{markFor('roles')}</legend>
                {previous && !samePrevious && f.objective !== 'ambassador' ? (
                  <button type="button" onClick={applyPrevious} className="flex h-11 items-center text-row font-semibold text-brand-primary" data-testid="campaign-same-as-last">{t('campaignSteps.sameAsLast')}</button>
                ) : null}
              </div>
              {f.objective === 'ambassador' ? (
                <p className={cn('text-row', errorFor('partners').length ? 'text-status-danger' : 'text-ink-2')} data-testid="offer-ambassador-note">
                  {openToPartners ? t('offerEditor.ambassadorPlayersOnly') : t('offerEditor.ambassadorNeedsOpen')}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {OFFER_ROLES.map((r) => {
                    const on = f.roles.includes(r.value)
                    return (
                      <button key={r.value} type="button" aria-pressed={on} onClick={() => set('roles', on ? f.roles.filter((x) => x !== r.value) : [...f.roles, r.value])} className={cn('h-11 rounded-full px-4 text-row font-semibold', chipTone(on))} data-testid={`campaign-role-${r.value}`}>
                        {r.label}
                      </button>
                    )
                  })}
                </div>
              )}
              {errorFor('who').length ? <p className="mt-1.5 text-caption text-status-danger">{errorFor('who').join(' ')}</p> : null}
            </fieldset>

            <div>
              <p className="mb-2 text-body font-semibold text-ink-1">{t('offerEditor.placeLabel')}{markFor('everywhere', 'country_ids')}</p>
              <Choice
                label={t('offerEditor.placeLabel')}
                value={place}
                options={[
                  // Its own text: three segments share a phone's width, and Spanish needs a short word here.
                  { value: 'everywhere', label: t('campaignSteps.everywhere') },
                  ...(brandCountryId != null ? [{ value: 'my_country' as PlaceMode, label: t('campaignSteps.myCountry') }] : []),
                  { value: 'choose', label: t('campaignSteps.choosePlace') },
                ]}
                onChange={setPlaceMode}
                testId="campaign-place"
              />
              {place === 'choose' ? (
                <div className="mt-3 space-y-3">
                  <PlaceField
                    everywhere={false}
                    regions={f.regions ?? []}
                    countryIds={f.country_ids}
                    names={countryNames}
                    onEverywhere={() => setPlaceMode('everywhere')}
                    onRegions={(regions) => set('regions', regions)}
                    onCountries={(ids) => set('country_ids', ids)}
                    hideEverywhere
                    hint={t('campaignSteps.placeHint')}
                  />
                  <div>
                    <div className={fieldLabelRow}><label htmlFor="campaign-area">{t('campaignSteps.areaLabel')}</label><span className={fieldOptionalTag}>{t('offerEditor.optional')}</span></div>
                    <input id="campaign-area" value={f.area ?? ''} placeholder={t('offerEditor.areaPlaceholder')} onChange={(e) => set('area', e.target.value)} className={fieldInput} />
                  </div>
                </div>
              ) : place ? (
                <p className="mt-1.5 text-caption text-ink-3">{t('campaignSteps.placeHint')}</p>
              ) : null}
              {errorFor('where').length ? <p className="mt-1.5 text-caption text-status-danger">{errorFor('where').join(' ')}</p> : null}
            </div>

            <div>
              <p className="mb-2 text-body font-semibold text-ink-1">{t('campaignSteps.runsFor')}</p>
              <Choice
                label={t('campaignSteps.runsFor')}
                value={runs === 7 ? '7' : runs === 14 ? '14' : null}
                options={[{ value: '7', label: t('campaignSteps.oneWeek') }, { value: '14', label: t('campaignSteps.twoWeeks') }]}
                onChange={(v) => setRuns(v === '7' ? 7 : 14)}
                testId="campaign-runs"
              />
              <p className={cn('mt-1.5 text-caption', errorFor('runs').length ? 'text-status-danger' : 'text-ink-3')}>
                {errorFor('runs').length ? errorFor('runs').join(' ') : isChange ? t('campaignSteps.runsHintLive') : t('campaignSteps.runsHint')}
              </p>
            </div>

            <ReachLine fields={f} className="mt-0" />
          </div>
        ) : null}
      </main>

      <div ref={panelRef} data-testid="campaign-bottom-panel" className="fixed inset-x-0 bottom-[var(--app-keyboard-inset,0px)] z-20 border-t border-line bg-white/95 px-5 pb-[max(calc(env(safe-area-inset-bottom)_-_var(--app-keyboard-inset,0px)),12px)] pt-3 backdrop-blur">
        {checkView ? (
          <>
            {openQuestion ? (
              <AiQuestionCard
                question={openQuestion}
                index={questions.indexOf(openQuestion)}
                total={questions.length}
                onChip={(v) => answerChip(openQuestion.key, v)}
                onTyped={(text) => answerTyped(openQuestion.key, openQuestion.text, text)}
                onSkip={() => answered(openQuestion.key, 'skip')}
              />
            ) : <ReviseBar onRevise={revise} testId="campaign-revise" />}
            <p className="mb-2.5 text-caption text-ink-2" data-testid="campaign-rules">{t('offerEditor.rules')}</p>
            <Button className="h-[52px] w-full rounded-full" onClick={publish} loading={publishing} disabled={publishing || ownMissing} data-testid="offer-send">
              {t('offerEditor.publish')}
            </Button>
            {ownMissing ? (
              <button type="button" onClick={showMissing} className="mt-1 flex min-h-11 w-full items-center justify-center text-caption font-semibold text-brand-primary underline underline-offset-2" data-testid="campaign-check-missing">{missingCaption}</button>
            ) : (
              <p className="mt-2 text-center text-caption text-ink-3">{t('campaignSteps.noteNew')}</p>
            )}
          </>
        ) : step < 3 ? (
          <Button className="h-[52px] w-full rounded-full" onClick={next} data-testid="campaign-continue">{t('campaignSteps.continue')}</Button>
        ) : (
          <>
            <p className="mb-2.5 text-caption text-ink-2" data-testid="campaign-rules">{t('offerEditor.rules')}</p>
            <Button className="h-[52px] w-full rounded-full" onClick={publish} loading={publishing} disabled={publishing} data-testid="offer-send">
              {campaignSubmitCopy(offer?.status).button}
            </Button>
            <p className="mt-2 text-center text-caption text-ink-3">{isChange ? campaignSubmitCopy(offer?.status).notePhone : t('campaignSteps.noteNew')}</p>
          </>
        )}
      </div>

      <BottomSheet open={needOpen} onClose={() => setNeedOpen(false)} ariaLabel={t('campaignSteps.needSheetTitle')}>
        <div className="px-5 pb-2 pt-1">
          <h2 className="text-title text-ink-1">{t('campaignSteps.needSheetTitle')}</h2>
          <p className="mt-1 text-row text-ink-2">{t('campaignSteps.needSheetHint')}</p>
        </div>
        <ul className="px-2 pb-[max(env(safe-area-inset-bottom),12px)]" role="radiogroup" aria-label={t('campaignSteps.needSheetTitle')}>
          {NEEDS.map((n) => {
            const on = shownNeed === n.key
            return (
              <li key={n.key}>
                <button type="button" role="radio" aria-checked={on} onClick={() => pickNeed(n.key)} className={cn('flex min-h-14 w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left', on ? 'bg-brand-soft' : 'active:bg-surface-muted')} data-testid={`campaign-need-${n.key}`}>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block text-body font-semibold', on ? 'text-brand-primary' : 'text-ink-1')}>{n.label}</span>
                    <span className="block text-row text-ink-2">{n.subtitle}</span>
                  </span>
                  {on ? <Check className="h-5 w-5 text-brand-primary" aria-hidden="true" /> : null}
                </button>
              </li>
            )
          })}
        </ul>
      </BottomSheet>
    </div>
  )
}

/** Segments with 44 pt targets (export 27). */
function Choice<T extends string>({ label, value, options, onChange, testId }: { label: string; value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void; testId: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-[14px] bg-surface-subtle p-1" data-testid={testId}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)} className={cn('flex h-11 min-w-0 flex-1 items-center justify-center rounded-[10px] px-2 text-row', on ? 'bg-white font-semibold text-ink-1 shadow-[0_1px_3px_rgba(0,0,0,0.10)]' : 'text-ink-2')} data-testid={`${testId}-${o.value}`}>
            <span className="truncate">{o.label}</span>
          </button>
        )
      })}
    </div>
  )
}

function CheckCard({ title, edit, onEdit, testId, children }: { title: string; edit: string; onEdit: () => void; testId: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[20px] bg-surface-subtle px-4 py-3" data-testid={testId}>
      <div className="flex items-center">
        <h2 className="flex-1 text-caption font-semibold uppercase tracking-[0.48px] text-ink-2">{title}</h2>
        <button type="button" onClick={onEdit} className="-my-2 flex min-h-11 items-center pl-3 text-row font-semibold text-brand-primary" data-testid={`${testId}-edit`}>{edit}</button>
      </div>
      <dl className="mt-1 space-y-2">{children}</dl>
    </section>
  )
}

function CheckRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-caption text-ink-3">{label}</dt>
      <dd className="text-body text-ink-1">{value}</dd>
    </div>
  )
}
