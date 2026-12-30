import { ensureAiConsent } from '@/lib/aiConsent'
import { OrgLogo } from '@/components/ui/OrgLogo'
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BetaPill } from './BetaPill'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { ArrowUp, ArrowUpRight, Check, ChevronRight, Flag, History, Loader2, MessageSquare, MoreHorizontal, SquarePen, UserRoundPen, X } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useDiscoverChat } from '@/hooks/useDiscover'
import DiscoverChat from '@/components/DiscoverChat'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock'
import { focusQuietly } from '@/lib/focusQuietly'
import { useAuthStore } from '@/lib/auth'
import { greetingName } from '@/lib/profile'
import { AI_TEXT_MAX } from '@/lib/postRoleAi'
import { formatNumber } from '@/i18n/format'
import { fitText } from '@/lib/longText'
import { COMPOSER_MAX_LENGTH, HOCKIA_AI_TITLE, aiIntroFor, checkProfileAgainstRole, exampleQueriesFor, eyebrowLabel, isRecruiterProfile, postDraftOption, roleOptionsFor, screenOptionsFor, type RoleOption } from '@/lib/hockiaAi'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'
import { useRecruitingContext } from '@/hooks/useRecruitingContext'
import { SPRING, cssSpring, prefersReducedMotion } from '@/lib/spring'
import { hapticLight, hapticSelection } from '@/lib/haptics'
import { cn } from '@/lib/utils'
import { MascotAvatar, MascotClip, MascotHello } from './mascot'
import { useHockiaAiSheet } from './hockiaAiSheetStore'
import { useWordReveal } from './useWordReveal'
import { ProfileBuilder } from './ProfileBuilder'
import { ApplyFlow } from './ApplyFlow'
import { CampaignDesk } from './CampaignDesk'
import { CampaignComposer } from './CampaignComposer'
import { PostDraftComposer } from './PostDraftComposer'
import { usePostDraftHandoff } from '@/lib/postDraft'
import { ChatHistory } from './ChatHistory'
import { NextStepPlan, NextSteps } from './NextSteps'
import { useNextSteps } from './useNextSteps'
import { useHockiaAiSuggestion } from './hockiaAiSuggestionStore'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { useAiContextChip } from './useAiContextChip'
import { aiContextChipLabel, goalIntro } from '@/lib/hockiaAiContext'
import { RoleApplyActionContext } from '@/components/discover/roleApplyAction'
import { applyRoleMismatch } from '@/lib/applyRoleMatch'
import type { DiscoverChatMessage } from '@/hooks/useDiscover'
import type { AiStep } from '@/lib/aiStream'
import { HockiaAiOffer } from '@/components/offers/HockiaAiOffer'
import { AnswerFeedback } from './AnswerFeedback'
import { answerMayCarryOffer, hockiaAiOfferTopic } from '@/lib/memberOffers'
import { useKeyboardInset } from '@/hooks/useKeyboardInset'
import { registerBackOverlay } from '@/lib/nativeBack'
import { useBottomPrompt } from '@/lib/bottomPrompt'
import { HOCKIA_AI_SHEET_OVERLAY } from '@/lib/overlaySequence'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { goOrStartCreate, startCreate } from '@/components/create/createStartStore'

const FeedbackModal = lazyWithRetry(() => import('@/components/FeedbackModal'))

const OPEN_EASE = cssSpring(SPRING.sheetOpen.response, SPRING.sheetOpen.damping)

/** "LEARN" for questions, "FIND" for searches (Figma B2 / A1 eyebrows); read on the English prompt. */
function eyebrowFor(q: string): 'LEARN' | 'FIND' {
  return /^(how|what|when|why|is|can|do|does|should|which)\b/i.test(q.trim()) ? 'LEARN' : 'FIND'
}

/**
 * Hockia AI sheet (handoff 2026-10-16, Figma 06 · B2 178:176, A1 174:117,
 * A2 175:50). A sheet over the current screen — never a tab — with two
 * detents: medium ≈ 62 % (the mascot's hello, what it can do from here,
 * three suggestions, the composer) and large (the conversation). Dragging
 * the grabber changes the detent or closes; tapping the dim closes.
 *
 * PR 1 scope (founder, 16 Oct): the shell on today's Hockia AI answers
 * (useDiscoverChat — same engine, cards and daily limit as /discover). No
 * streaming, no action drafts, no attachments yet, so no "Do it for me"
 * suggestions and no "+" in the composer. Beta everywhere.
 */
export function HockiaAiSheet({ leaving = false }: { leaving?: boolean } = {}) {
  const { open, detent, setDetent, close, mode, setMode, applyTarget, prepareApplication, roleContext, clearRole, step, startStep, seed, takeSeed } = useHockiaAiSheet()
  const { messages, sendMessage, clearChat, openChat, isPending, steps, revealId, finishReveal, contextOff, setContextOff, setGoalOn } = useDiscoverChat()
  const profile = useAuthStore((s) => s.profile)
  const signedIn = useAuthStore((s) => Boolean(s.user))
  const userId = useAuthStore((s) => s.user?.id ?? null)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const entry = useHockiaAiSheet((s) => s.entry)
  // The screen under the sheet (slice 5): "You are on: ...", its rows, its intro.
  const screen = useHockiaAiSheet((s) => s.screen)
  const handPost = usePostDraftHandoff((s) => s.hand)
  const t = useHockiaAiT()
  const [input, setInput] = useState('')
  // Brand offer under a finished answer (Figma 08 · Brands P2 H3): only an
  // answer that just finished in this chat (never one reloaded from history),
  // only on the founder's topics, at most one per chat. An answer with no
  // campaign on its topic draws no card and leaves that one card free.
  const [aiOffer, setAiOffer] = useState<{ answerId: string; topic: string } | null>(null)
  const freeAiOffer = useCallback(() => setAiOffer(null), [])
  const prevReveal = useRef<string | null>(null)
  const firstMessageId = messages[0]?.id ?? null
  useEffect(() => { setAiOffer(null) }, [firstMessageId])
  useEffect(() => {
    const finished = prevReveal.current
    prevReveal.current = revealId
    if (!finished || revealId || isPending || aiOffer) return
    const i = messages.findIndex((m) => m.id === finished)
    const answer = messages[i]
    if (!answer || !answerMayCarryOffer(answer)) return
    const question = messages[i - 1]?.role === 'user' ? messages[i - 1].content : answer.search_query ?? null
    const topic = hockiaAiOfferTopic(question)
    if (topic) setAiOffer({ answerId: answer.id, topic })
  }, [revealId, isPending, messages, aiOffer])
  const [moreOpen, setMoreOpen] = useState(false)
  const [fillState, setFillState] = useState<'idle' | 'drafting' | 'nothing' | 'failed' | 'limit'>('idle')
  useEffect(() => { setFillState('idle') }, [screen])
  // The campaign the dot announced: it must be among the cards when the brand taps through.
  const [deskFocus, setDeskFocus] = useState<string | null>(null)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [drag, setDrag] = useState(0)
  const dragStart = useRef<number | null>(null)
  const mediumScrollRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const [entered, setEntered] = useState(false)
  // The panel starts where the app's fixed header ends (its height changes with the safe area).
  const [panelTop, setPanelTop] = useState(73)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const reduced = prefersReducedMotion()
  // Web ≥1024: a 440 px side panel on the right edge, the page stays visible
  // and usable (HANDOFF-phase1 "Hockia AI", rebrand page 17, 2026-11-06).
  const panel = useMediaQuery('(min-width: 1024px)')
  useBodyScrollLock(open && !panel)
  // The cookie banner steps aside while the sheet covers the bottom of the phone.
  useBottomPrompt(HOCKIA_AI_SHEET_OVERLAY, open && !panel)

  // Recruiters: "Find available players for <role>" names the active recruiting role (audit A7).
  const { active: recruitingRole } = useRecruitingContext()
  const recruiter = isRecruiterProfile(profile ? { role: profile.role, coach_recruits_for_team: profile.coach_recruits_for_team } : null)
  const activeRoleTitle = recruiter ? recruitingRole?.label ?? null : null
  // Shown in the interface language; the English prompt at the same index is what Hockia AI reads.
  const examples = useMemo(() => {
    const viewer = profile ? { role: profile.role, coach_recruits_for_team: profile.coach_recruits_for_team } : null
    const prompts = exampleQueriesFor(viewer, activeRoleTitle, { lng: 'en' })
    return exampleQueriesFor(viewer, activeRoleTitle).map((label, i) => ({ label, query: prompts[i] ?? label }))
  }, [profile, activeRoleTitle])
  // Signed-in members get their role's three choices (rebrand page 17); visitors keep the examples.
  const roleOptions = useMemo(() => (signedIn && profile ? roleOptionsFor({ role: profile.role, coach_recruits_for_team: profile.coach_recruits_for_team }, activeRoleTitle) : null), [signedIn, profile, activeRoleTitle])
  // The screen's own rows (own profile, applicants) replace the role's; null keeps them.
  const screenOptions = useMemo(() => (signedIn && profile && screen ? screenOptionsFor(screen.kind, { role: profile.role, coach_recruits_for_team: profile.coach_recruits_for_team }) : null), [signedIn, profile, screen])
  const firstName = greetingName(profile)
  // "Fill my profile for me" (handoff P0–P3): players and coaches (ruling 2026-10-18).
  const canBuild = profile?.role === 'player' || profile?.role === 'coach'
  const builder = mode === 'builder' && canBuild
  // "Prepare my application" (handoff A4): players and coaches, from a role result.
  const applying = mode === 'apply' && canBuild && applyTarget !== null
  // Saved chats (handoff C2): signed-in members only — chats live on the account.
  const history = mode === 'history' && signedIn
  // Next steps (founder, 2026-10-18): Hockia AI proposes what helps the profile most.
  const { facts, steps: nextSteps } = useNextSteps(open && canBuild)
  const stepping = mode === 'steps' && canBuild && step !== null
  // "Write a post with me" (founder decision 3, 2026-12-11): every role that posts on Home, offered on Home.
  const onHome = pathname === '/home' || entry === 'home'
  // On Home the post row leads (Figma 19): the profile plan waits for the other screens.
  // A screen with its own rows (own profile, applicants) shows them instead of the plan (export 10).
  const plan = canBuild && !roleContext && !onHome && !screenOptions && nextSteps && nextSteps.length > 0 ? nextSteps : null
  const campaigning = mode === 'campaigns' && signedIn && profile?.role === 'brand'
  const composing = mode === 'campaignDraft' && signedIn && profile?.role === 'brand'
  const posting = mode === 'postDraft' && signedIn && Boolean(profile)
  const special = builder || applying || history || stepping || campaigning || composing || posting
  // What lit the dot (founder 2026-11-21): shown first, with the one action that deals with it.
  const news = useHockiaAiSuggestion((s) => s.shown)
  const actOnNews = () => {
    if (!news) return
    void hapticSelection()
    trackDbEvent('hockia_ai_suggestion_click', undefined, undefined, { kind: news.kind })
    if (news.kind === 'profile_step') { startStep(news.step); return }
    if (news.kind === 'campaign_ended') { setDeskFocus(news.id); setMode('campaigns'); return }
    close()
    navigate('/opportunities')
  }
  // A missing photo or bio is already the recommended row of the plan card under it: no second row for the same thing.
  const newsCard = news && !roleContext && !(news.kind === 'profile_step' && plan) ? (
    <button type="button" onClick={actOnNews} className="flex min-h-[56px] w-full items-center gap-3 rounded-[16px] bg-brand-soft px-4 py-3 text-left" data-testid="hockia-ai-news" data-kind={news.kind}>
      <span className="min-w-0 flex-1">
        <span className="block text-caption font-semibold tracking-[0.04em] text-brand-primary">{t('suggestion.eyebrow')}</span>
        <span className="block text-[16px] font-semibold leading-[21px] text-ink-1">
          {news.kind === 'applicants_waiting' ? t('suggestion.applicants', { count: news.count }) : news.kind === 'new_opportunities' ? t('suggestion.opportunities', { count: news.count }) : news.kind === 'campaign_ended' ? t('suggestion.campaignEnded', { title: news.title }) : t(`suggestion.${news.step}`)}
        </span>
      </span>
      <span className="shrink-0 text-[15px] font-semibold text-brand-primary">
        {news.kind === 'applicants_waiting' ? t('suggestion.applicantsCta') : news.kind === 'new_opportunities' ? t('suggestion.opportunitiesCta') : news.kind === 'campaign_ended' ? t('suggestion.campaignEndedCta') : t(`suggestion.${news.step}Cta`)}
      </span>
    </button>
  ) : null
  const startBuilder = () => { void hapticSelection(); setMode('builder') }
  const hasMessages = messages.length > 0
  // Context chip (rebrand page 17): what Hockia AI is looking at; ✕ = this chat only.
  const contextChip = useAiContextChip(open && signedIn)
  // iOS lays the keyboard over the page: lift the sheet so the composer stays in view.
  const kb = useKeyboardInset(open)
  // The server reads the private goal only while the goal chip shows.
  // The screen chip replaces the goal chip (slice 5): the goal is read only while its chip shows.
  // Home keeps the goal chip (design 2026-12-12): the goal belongs there; other declared screens replace it.
  const goalInUse = contextChip?.kind === 'goal' && !contextOff && !roleContext && (!screen || screen.kind === 'home')
  useEffect(() => { setGoalOn(goalInUse) }, [goalInUse, setGoalOn])

  useEffect(() => { if (open) void hapticLight() }, [open])
  // Side panel: slide in from the right, focus moves in, and back to the trigger on close.
  useEffect(() => {
    if (!open || !panel) return
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const headerBottom = document.querySelector('header.fixed')?.getBoundingClientRect().bottom
    if (headerBottom) setPanelTop(Math.round(headerBottom))
    const frame = requestAnimationFrame(() => { setEntered(true); focusQuietly(panelRef.current) })
    return () => { cancelAnimationFrame(frame); setEntered(false); focusQuietly(trigger) }
  }, [open, panel])
  useEffect(() => { if ((hasMessages || special) && open && detent === 'medium') setDetent('large') }, [hasMessages, special, open, detent, setDetent])
  // The view rests on the last question, 8 px under the header, with its
  // answer below: on coming back to a chat (after opening someone from an
  // answer, or from Chats) with no scroll to watch, and after each question
  // sent. An answer arrives short and grows (steps, rows, photos), so the
  // question is put back as the content grows, until the member touches the
  // answers: from then on the view is theirs. Without messages there is
  // nothing to follow: the sheet opens at its top, on the greeting.
  const conversing = open && hasMessages && !special
  const landedRef = useRef(false)
  const followRef = useRef(false)
  const restOnLastQuestion = useCallback((smooth: boolean) => {
    const el = mediumScrollRef.current
    const asked = el?.querySelectorAll('[data-testid="ai-user-bubble"]')
    const last = asked?.[asked.length - 1]
    if (!el || !last) return
    const box = last.getBoundingClientRect()
    const fromTop = box.top - el.getBoundingClientRect().top
    // A question taller than most of the view leaves the lower 40% to its answer.
    const room = el.clientHeight * 0.6
    const top = el.scrollTop + (box.height > room ? fromTop + box.height - room : fromTop - 8)
    if (Math.abs(top - el.scrollTop) < 1) return
    if (smooth && typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: 'smooth' })
    else el.scrollTop = top
  }, [])
  useLayoutEffect(() => {
    if (!conversing) { landedRef.current = false; followRef.current = false; return }
    const arriving = !landedRef.current
    landedRef.current = true
    followRef.current = !arriving
    restOnLastQuestion(!arriving && !reduced)
  }, [conversing, messages, reduced, restOnLastQuestion])
  // Android system Back closes this sheet first (it has no focus trap to be counted by).
  useEffect(() => { if (open) return registerBackOverlay() }, [open])
  useEffect(() => {
    if (!open) return
    // A sheet opened over the builder (attach menu) handles its own Escape.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !moreOpen && !feedbackOpen && !document.querySelector('[data-testid="builder-attach-menu"], [data-testid="ai-consent-sheet"]')) close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close, moreOpen, feedbackOpen])

  const send = useCallback(async (text: string, shown?: string) => {
    const t = text.trim()
    if (!t || isPending) return
    // Asked before anything changes: on "Not now" the words stay in the composer.
    if (!(await ensureAiConsent())) return
    // Opened on a role (handoff B4): questions are about that role.
    // A prepared prompt goes to Hockia AI in English; the bubble shows it as the member read it.
    const shownText = shown && shown.trim() !== t ? shown.trim() : undefined
    const meta = roleContext ? { roleLabel: roleContext.label, ...(shownText ? { shown: shownText } : {}) } : shownText ? { shown: shownText } : undefined
    sendMessage(t, roleContext ? { mode: 'role_ask', opportunity_id: roleContext.id } : undefined, meta)
    setInput('')
    setDetent('large')
    // On the phone the keyboard leaves with the question: it covered the answer (2026-12-20).
    if (!panel) inputRef.current?.blur()
  }, [isPending, sendMessage, setDetent, roleContext, panel])

  // Opened with text (Search, the Home bar, an old /discover?q= link): send
  // what the member already asked, or leave a link's text in the composer.
  // takeSeed clears it, so a Strict-Mode re-run or a reopen never resends.
  useEffect(() => {
    if (!open || !seed || isPending) return
    const s = takeSeed()
    if (!s) return
    if (s.send) send(s.text)
    else { setInput(s.text.slice(0, COMPOSER_MAX_LENGTH)); inputRef.current?.focus() }
  }, [open, seed, isPending, takeSeed, send])

  // Grabber: drag down to step down (large → medium → closed), up to grow.
  const onPointerDown = (e: React.PointerEvent) => {
    dragStart.current = e.clientY
    // A pointer that's already gone (cancelled touch) can't be captured; the drag still works.
    try { (e.target as HTMLElement).setPointerCapture?.(e.pointerId) } catch { /* no active pointer */ }
  }
  const onPointerMove = (e: React.PointerEvent) => { if (dragStart.current !== null) setDrag(Math.max(-120, e.clientY - dragStart.current)) }
  const onPointerUp = () => {
    if (dragStart.current === null) return
    const dy = drag
    dragStart.current = null
    setDrag(0)
    if (dy > 80) { if (detent === 'large') setDetent('medium'); else close() }
    else if (dy < -50 && detent === 'medium') setDetent('large')
    else if (Math.abs(dy) < 6) setDetent(detent === 'large' ? 'medium' : 'large')
  }

  // A chat is always full height: it opens that way instead of growing out of the greeting.
  const large = panel || detent === 'large' || hasMessages
  // The medium sheet scrolls when its cards are taller than it. While there
  // is more below, the last row fades out at the edge instead of ending in a
  // hard cut that reads as a broken layout.
  const [moreBelow, setMoreBelow] = useState(false)
  /** Dragging the answers puts the keyboard away, as in the chats. */
  const dropKeyboard = () => { if (!panel && document.activeElement === inputRef.current) inputRef.current?.blur() }
  const checkMoreBelow = useCallback(() => {
    const el = mediumScrollRef.current
    if (el) setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 8)
  }, [])
  useEffect(() => {
    const el = mediumScrollRef.current
    if (!open || !el) return
    checkMoreBelow()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(checkMoreBelow)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [open, large, mode, checkMoreBelow])
  // The last question is put back under the header while its answer grows.
  useEffect(() => {
    const el = mediumScrollRef.current
    if (!conversing || !el) return
    const mine = () => { followRef.current = false }
    const events = ['touchstart', 'wheel', 'pointerdown', 'keydown'] as const
    for (const e of events) el.addEventListener(e, mine, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (followRef.current) restOnLastQuestion(!reduced) })
    ro?.observe(el)
    if (el.firstElementChild) ro?.observe(el.firstElementChild)
    return () => { for (const e of events) el.removeEventListener(e, mine); ro?.disconnect() }
  }, [conversing, large, mode, reduced, restOnLastQuestion])

  if (!open && !leaving) return null
  const askFromPlan = (text: string, shown?: string) => { setMode('chat'); setTimeout(() => send(text, shown), 0) }
  const planCard = plan ? <NextStepPlan steps={plan} question={t('sheet.planQuestion')} onPick={startStep} onOther={askFromPlan} /> : null
  // New opportunity / New campaign (exports 2, 6): the composer's words fill the open form's empty fields.
  const fillKind = !roleContext && !contextOff && screen?.fill && (screen.kind === 'newOpportunity' || screen.kind === 'newCampaign') ? (screen.kind === 'newOpportunity' ? 'opportunity' : 'campaign') : null
  // Filling an opportunity takes as many words as its description does.
  const inputMax = fillKind === 'opportunity' ? AI_TEXT_MAX : COMPOSER_MAX_LENGTH
  const canSend = input.trim().length > 0 && input.length <= inputMax && !isPending && fillState !== 'drafting'
  const runFill = async (text: string) => {
    const words = text.trim()
    if (words.length < 3 || fillState === 'drafting' || !screen?.fill) return
    if (!(await ensureAiConsent())) return
    setFillState('drafting')
    const result = await screen.fill(words).catch(() => 'failed' as const)
    if (result === 'filled') { setFillState('idle'); setInput(''); close(); return }
    // The words stay in the composer (export 15).
    setFillState(result)
  }
  const submit = (text: string) => { if (text.length > inputMax) return; if (fillKind) void runFill(text); else send(text) }
  const buildChip = canBuild ? (
    <button type="button" onClick={startBuilder} className="flex min-h-[48px] w-full items-center gap-3 rounded-[16px] border border-brand-primary/30 bg-brand-soft px-4 py-3 text-left" data-testid="hockia-ai-fill-profile">
      <UserRoundPen className="h-5 w-5 shrink-0 text-brand-primary" strokeWidth={1.9} />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-5 text-ink-1">{t('sheet.fillProfileTitle')}</span>
        <span className="block text-caption text-ink-2">{t('sheet.fillProfileSub')}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-brand-primary" strokeWidth={2} />
    </button>
  ) : null
  // Figma B4 178:603: three suggestions for the open role. The prompts Hockia AI reads stay English.
  const city = roleContext?.city
  // Export 20 (slice 5): Prepare my application leads, then the two questions.
  const roleSuggestions: { eyebrow: RoleOption['eyebrow']; label: string; run: () => void }[] = roleContext ? [
    ...(canBuild && !applyRoleMismatch(roleContext.opportunityType, profile?.role) ? [{ eyebrow: 'DO IT FOR ME' as const, label: t('sheet.rolePrepare'), run: () => prepareApplication(roleContext) }] : []),
    { eyebrow: 'ASK', label: checkProfileAgainstRole(), run: () => send(checkProfileAgainstRole({ lng: 'en' }), checkProfileAgainstRole()) },
    { eyebrow: 'ASK', label: t('options.clubOffers'), run: () => send(t('options.clubOffersQuery', { lng: 'en' }), t('options.clubOffers')) },
    { eyebrow: 'LEARN', label: city ? t('sheet.roleLifeIn', { city }) : t('sheet.roleAskClub'), run: () => send(city ? t('sheet.roleLifeIn', { city, lng: 'en' }) : t('sheet.roleAskClubQuery', { lng: 'en' }), city ? t('sheet.roleLifeIn', { city }) : t('sheet.roleAskClubQuery')) },
  ] : []
  // Thumbs under every finished answer (not while its words are still coming in, not on a failed one).
  const answerFeedback = (m: DiscoverChatMessage) => {
    if (!userId || m.role !== 'assistant' || m.status !== 'complete' || m.id === revealId) return null
    const at = messages.findIndex((x) => x.id === m.id)
    const asked = at > 0 && messages[at - 1].role === 'user' ? messages[at - 1] : null
    return <AnswerFeedback key={m.id} userId={userId} messageId={m.id} question={asked ? asked.shown ?? asked.content : null} answer={m.content} kind={m.kind ?? null} />
  }

  const roleChip = roleContext ? (
    <span className="mx-auto flex max-w-full items-center gap-2 rounded-full bg-white py-1 pl-1.5 pr-1 shadow-[0_1px_3px_rgba(0,0,0,0.08)]" data-testid="hockia-ai-role-chip">
      {roleContext.logoUrl && <OrgLogo src={roleContext.logoUrl} className="h-6 w-6" />}
      <span className="truncate text-secondary font-semibold text-ink-1">{roleContext.label}</span>
      <button type="button" onClick={clearRole} aria-label={t('sheet.stopAskingRole')} className="relative before:absolute before:content-[''] before:-inset-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-3"><X className="h-3.5 w-3.5" /></button>
    </span>
  ) : null
  const goalChip = contextChip?.kind === 'goal'
  const screenIntroKey = roleContext ? (canBuild && !applyRoleMismatch(roleContext.opportunityType, profile?.role) ? 'opportunity' : null)
    : screen && (screenOptions || screen.kind === 'newOpportunity' || screen.kind === 'newCampaign') ? screen.kind : null
  const intro = screenIntroKey ? t(`screenIntro.${screenIntroKey}` as 'screenIntro.ownProfile')
    : roleContext ? t('intro.role')
    : onHome && roleOptions ? t('intro.home')
    : plan ? t('intro.plan')
    : goalChip ? goalIntro(!contextOff)
    : aiIntroFor(profile ? { role: profile.role, coach_recruits_for_team: profile.coach_recruits_for_team } : null)
  // "You are on: <screen>" (exports 2, 6, 10, 19 to 21): soft violet, it names the screen, not a filter.
  const screenName = roleContext ? roleContext.label
    : !screen || contextOff || screen.kind === 'home' ? null
    : screen.kind === 'applicants' ? (screen.label ? t('screen.applicants', { label: screen.label }) : t('screen.applicantsPlain'))
    : screen.kind === 'opportunity' ? screen.label ?? null
    : t(`screen.${screen.kind}` as 'screen.home')
  // The composer names what to type on the screen (exports 2, 6, 10, 20, 21).
  const placeholderKey = roleContext ? 'opportunity' : screenName && screen && screen.kind !== 'home' && (screenOptions || screen.kind === 'newOpportunity' || screen.kind === 'newCampaign') ? screen.kind : null
  const screenChip = screenName ? (
    <span className="flex max-w-full items-center gap-1 self-start rounded-full bg-brand-soft py-1 pl-3 pr-1" data-testid="hockia-ai-screen-chip" data-screen={roleContext ? 'opportunity' : screen?.kind}>
      <span className="truncate py-0.5 text-caption font-medium text-brand-primary">{t('screen.youAreOn', { screen: screenName })}</span>
      {roleContext ? (
        <button type="button" onClick={clearRole} aria-label={t('sheet.stopAskingRole')} className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-brand-primary before:absolute before:-inset-2.5 before:content-['']" data-testid="hockia-ai-role-chip-remove"><X className="h-3.5 w-3.5" strokeWidth={2} /></button>
      ) : (
        // Removing it is this chat only, as with today's chip: Hockia AI then answers about all of Hockia.
        <button type="button" onClick={() => { void hapticSelection(); setContextOff(true) }} aria-label={t('sheet.removeContext')} className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-brand-primary before:absolute before:-inset-2.5 before:content-['']" data-testid="hockia-ai-context-chip-remove"><X className="h-3.5 w-3.5" strokeWidth={2} /></button>
      )}
    </span>
  ) : null
  const chip = screenChip ?? (contextChip && !contextOff && !roleContext ? (
    <span className="flex max-w-full items-center gap-2 self-start rounded-full border border-line bg-white py-1.5 pl-3 pr-2.5" data-testid="hockia-ai-context-chip">
      <span className="truncate text-caption text-ink-1">{aiContextChipLabel(contextChip)}</span>
      <button type="button" onClick={() => { void hapticSelection(); setContextOff(true) }} aria-label={t('sheet.removeContext')} className="relative flex h-4 w-4 shrink-0 items-center justify-center text-ink-3 before:absolute before:-inset-3.5 before:content-['']" data-testid="hockia-ai-context-chip-remove">
        <X className="h-3.5 w-3.5" strokeWidth={2} />
      </button>
    </span>
  ) : null)
  const roleSuggestion = (r: { eyebrow: RoleOption['eyebrow']; label: string; run: () => void }) => (
    <button key={r.label} type="button" onClick={() => { void hapticSelection(); r.run() }} className="flex min-h-[48px] w-full items-center gap-3 rounded-[16px] border border-line bg-white px-4 py-3 text-left transition-colors hover:bg-surface-subtle" data-testid="hockia-ai-role-suggestion">
      <span className={cn('shrink-0 text-caption font-semibold tracking-[0.04em]', r.eyebrow === 'DO IT FOR ME' ? 'text-brand-primary' : 'text-ink-3')}>{eyebrowLabel(r.eyebrow)}</span>
      <span className="min-w-0 flex-1 text-[15px] font-semibold leading-5 text-ink-1">{r.label}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-ink-4" strokeWidth={2} />
    </button>
  )
  const suggestion = ({ label: q, query }: { label: string; query: string }, i: number) => (
    <button key={q} type="button" onClick={() => { void hapticSelection(); send(query, q) }} className="flex min-h-[48px] w-full items-center gap-3 rounded-[16px] border border-line bg-white px-4 py-3 text-left transition-colors hover:bg-surface-subtle" data-testid="hockia-ai-suggestion" data-index={i}>
      <span className="shrink-0 text-caption font-semibold tracking-[0.04em] text-ink-3">{eyebrowLabel(eyebrowFor(query))}</span>
      <span className="min-w-0 flex-1 text-[15px] font-semibold leading-5 text-ink-1">{q}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-ink-4" strokeWidth={2} />
    </button>
  )

  const runOption = (o: RoleOption) => {
    if (o.action.type === 'ask') send(o.action.query, o.action.shown)
    else if (o.action.type === 'builder') startBuilder()
    else if (o.action.type === 'campaigns') { void hapticSelection(); setDeskFocus(null); setMode('campaigns') }
    else if (o.action.type === 'campaignDraft') { void hapticSelection(); setMode('campaignDraft') }
    else if (o.action.type === 'createOpportunity') { close(); startCreate('opportunity', navigate) }
    else if (o.action.type === 'postDraft') { void hapticSelection(); setMode('postDraft') }
    else if (o.action.type === 'step') { void hapticSelection(); startStep(o.action.step) }
    else if (o.action.type === 'fillForm') { void hapticSelection(); setDetent('large'); inputRef.current?.focus() }
    else { close(); navigate(o.action.to) }
  }
  // On Home the post row leads and two of the role's rows follow (Figma 19).
  const shownOptions = screenOptions ?? (roleOptions && onHome ? [postDraftOption(), ...roleOptions.slice(0, 2)] : roleOptions)
  const optionRows = shownOptions?.map((o) => ({ eyebrow: o.eyebrow, label: o.label, run: () => runOption(o) })) ?? null
  // The post opens in the Home composer; from anywhere else, Home opens first.
  const toComposer = (text: string) => { handPost(text); close(); if (pathname !== '/home') navigate('/home') }
  // OPEN rows leave the chat for a screen: arrow-up-right instead of the chevron (design 2026-11-06).
  const optionRow = (r: { eyebrow: RoleOption['eyebrow']; label: string; run: () => void }, i: number) => {
    const Trail = r.eyebrow === 'OPEN' ? ArrowUpRight : ChevronRight
    return (
      <button key={r.label} type="button" onClick={() => { void hapticSelection(); r.run() }} className="flex min-h-[48px] w-full items-center gap-3 rounded-[16px] border border-line bg-white px-4 py-3 text-left transition-colors hover:bg-surface-subtle" data-testid="hockia-ai-option" data-index={i}>
        <span className={cn('shrink-0 text-caption font-semibold tracking-[0.04em]', r.eyebrow === 'DO IT FOR ME' ? 'text-brand-primary' : 'text-ink-3')}>{eyebrowLabel(r.eyebrow)}</span>
        <span className="min-w-0 flex-1 text-[15px] font-semibold leading-5 text-ink-1">{r.label}</span>
        <Trail className="h-4 w-4 shrink-0 text-ink-4" strokeWidth={2} data-testid={r.eyebrow === 'OPEN' ? 'hockia-ai-option-leaves' : undefined} />
      </button>
    )
  }

  return (
    <div className={cn('fixed inset-0 z-[70]', panel && 'pointer-events-none')} data-testid="hockia-ai-sheet-root">
      {/* Dim behind the sheet; a tap closes it (the X and Escape do too). */}
      {!panel && <div aria-hidden="true" onClick={close} className="absolute inset-0" style={{ backgroundColor: 'rgba(15,15,20,0.4)' }} data-testid="hockia-ai-dim" />}
      <section
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal={panel ? undefined : true}
        aria-label={t('sheet.dialogLabel')}
        className={cn(
          'absolute flex flex-col overflow-hidden bg-white focus:outline-none',
          panel
            ? 'pointer-events-auto bottom-0 right-0 w-[440px] border-l border-line shadow-[-12px_0_40px_rgba(15,15,20,0.12)]'
            : 'inset-x-0 bottom-0 mx-auto max-w-[560px] rounded-t-[28px] shadow-[0_-12px_40px_rgba(15,15,20,0.18)]',
        )}
        style={panel ? {
          top: panelTop,
          // In: 240 ms ease-out + 120 ms fade. Out: 200 ms ease-in + fade. Reduced motion: fade only.
          transform: (entered && !leaving) || reduced ? 'none' : 'translateX(100%)',
          opacity: entered && !leaving ? 1 : 0,
          transition: leaving
            ? (reduced ? 'opacity 200ms ease-in' : 'transform 200ms cubic-bezier(0.4, 0, 1, 1), opacity 200ms ease-in')
            : (reduced ? 'opacity 120ms ease-out' : 'transform 240ms cubic-bezier(0.2, 0, 0, 1), opacity 120ms ease-out'),
          backgroundImage: history ? 'none' : 'linear-gradient(180deg, rgba(241,234,253,0.9) 0%, rgba(255,255,255,1) 34%)',
        } : {
          height: large ? 'calc(100dvh - env(safe-area-inset-top) - 12px)' : '62dvh',
          maxHeight: kb.inset ? `calc(${kb.visible}px - env(safe-area-inset-top) - 12px)` : 'calc(100dvh - env(safe-area-inset-top) - 12px)',
          ...(kb.inset ? { bottom: kb.inset } : {}),
          transform: `translateY(${Math.max(0, drag)}px)`,
          transition: dragStart.current !== null || reduced ? 'none' : `height 480ms ${OPEN_EASE}, transform 420ms ${OPEN_EASE}`,
          // Chats (C2) is a plain surface; the chat has the mind-light wash.
          backgroundImage: history ? 'none' : 'linear-gradient(180deg, rgba(241,234,253,0.9) 0%, rgba(255,255,255,1) 34%)',
        }}
        data-testid="hockia-ai-sheet"
        data-detent={detent}
      >
        <div className={cn('flex h-6 shrink-0 cursor-grab touch-none items-center justify-center', panel && 'hidden')} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} data-testid="hockia-ai-grabber" aria-hidden="true">
          <span className="h-[5px] w-10 rounded-full bg-ink-4/60 lg:hidden" />
        </div>

        {panel && !history ? (
          // Side panel header: mascot, name and Beta; More and close on the right.
          <div className="flex shrink-0 items-center gap-3 px-6 pb-3 pt-4" data-testid="hockia-ai-panel-header">
            {special && (
                <button type="button" onClick={() => setMode('chat')} aria-label={t('sheet.backToChat')} className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink-1 shadow-[0_1px_3px_rgba(0,0,0,0.08)] before:absolute before:-inset-0.5 before:content-['']" data-testid="hockia-ai-to-chat">
                <MessageSquare className="h-5 w-5" strokeWidth={2} />
              </button>
            )}
            <MascotAvatar size={32} />
            <span className="flex min-w-0 flex-1 items-center gap-2 text-[17px] font-semibold text-ink-1">{HOCKIA_AI_TITLE} <BetaPill /></span>
            {!special && (
                <button type="button" onClick={() => setMoreOpen(true)} aria-label={t('sheet.more')} className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink-1 shadow-[0_1px_3px_rgba(0,0,0,0.08)] before:absolute before:-inset-0.5 before:content-['']" data-testid="hockia-ai-more">
                <MoreHorizontal className="h-5 w-5" strokeWidth={2} />
              </button>
            )}
            <button type="button" onClick={close} aria-label={t('sheet.close')} className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink-1 shadow-[0_1px_3px_rgba(0,0,0,0.08)] before:absolute before:-inset-0.5 before:content-['']" data-testid="hockia-ai-close">
              <X className="h-5 w-5" strokeWidth={2} />
            </button>
          </div>
        ) : large && !history ? (
          <div className="flex shrink-0 items-center justify-between px-4 pb-2">
            {special ? (
              <button type="button" onClick={() => setMode('chat')} aria-label={t('sheet.backToChat')} className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink-1 shadow-[0_1px_3px_rgba(0,0,0,0.08)] before:absolute before:-inset-0.5 before:content-['']" data-testid="hockia-ai-to-chat">
                <MessageSquare className="h-5 w-5" strokeWidth={2} />
              </button>
            ) : (
              <button type="button" onClick={() => setMoreOpen(true)} aria-label={t('sheet.more')} className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink-1 shadow-[0_1px_3px_rgba(0,0,0,0.08)] before:absolute before:-inset-0.5 before:content-['']" data-testid="hockia-ai-more">
                <MoreHorizontal className="h-5 w-5" strokeWidth={2} />
              </button>
            )}
            <span className="flex items-center gap-2 text-[17px] font-semibold text-ink-1">{HOCKIA_AI_TITLE} <BetaPill /></span>
            <button type="button" onClick={close} aria-label={t('sheet.close')} className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink-1 shadow-[0_1px_3px_rgba(0,0,0,0.08)] before:absolute before:-inset-0.5 before:content-['']" data-testid="hockia-ai-close">
              <X className="h-5 w-5" strokeWidth={2} />
            </button>
          </div>
        ) : null}

        {stepping && step ? (
          <NextSteps key={step} step={step} facts={facts} steps={nextSteps ?? []} onStep={startStep} onAsk={askFromPlan} onClose={close} />
        ) : history ? (
          <ChatHistory
            onBack={() => setMode('chat')}
            onNewChat={() => { clearChat(); setMode('chat') }}
            onClose={close}
            onOpenChat={async (row) => {
              await openChat(row.id, row.kind === 'role' ? row.summary : null)
              // An old chat is its own conversation, not about the role this sheet was opened on.
              clearRole()
              setMode('chat')
            }}
            onOpenLink={(link) => { close(); navigate(link) }}
          />
        ) : applying && applyTarget ? (
          <ApplyFlow
            key={applyTarget.id}
            target={applyTarget}
            onClose={close}
            onAddVideo={() => setMode('builder')}
            onFindSimilar={(q, shown) => { setMode('chat'); setTimeout(() => send(q, shown), 0) }}
          />
        ) : campaigning ? (
          <CampaignDesk focusId={deskFocus} onGo={(to) => { close(); goOrStartCreate(to, navigate) }} />
        ) : composing ? (
          <CampaignComposer onGo={(to, state) => { close(); navigate(to, state ? { state } : undefined) }} />
        ) : posting ? (
          <PostDraftComposer onWritten={(post) => toComposer(post)} onWriteMyself={() => toComposer('')} />
        ) : builder ? <ProfileBuilder onClose={close} /> : (<>
        <div ref={mediumScrollRef} onScroll={checkMoreBelow} onTouchMove={dropKeyboard} data-more-below={!large && moreBelow ? '' : undefined} className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain', panel ? 'px-6' : 'px-4', !large && moreBelow && '[mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]')}>
          {(!large || (panel && !hasMessages)) && (
            <div className="flex flex-col gap-3 pb-3" data-testid="hockia-ai-medium">
              {panel ? (
                // The panel header already names Hockia AI: the intro leads.
                <p className="text-[15px] leading-5 text-ink-2" data-testid="hockia-ai-intro">{intro}</p>
              ) : (
                <div className="flex items-start gap-3">
                  <MascotHello height={96} className="-ml-1 shrink-0" />
                  <div className="min-w-0 flex-1 pt-3">
                    <p className="flex items-center gap-2 text-[22px] font-bold leading-7 text-ink-1">{HOCKIA_AI_TITLE} <BetaPill /></p>
                    <p className="mt-1 text-[15px] leading-5 text-ink-2" data-testid="hockia-ai-intro">{intro}</p>
                  </div>
                </div>
              )}
              {chip}
              {newsCard}
              {roleContext ? (
                <>
                  {roleSuggestions.slice(0, 3).map(roleSuggestion)}
                </>
              ) : (
                optionRows ? (
                  <>
                    {planCard}
                    {/* The medium sheet has room for three rows under one card; with the news row and the plan card, one. */}
                    {optionRows.slice(0, newsCard && planCard ? 1 : 3).map(optionRow)}
                  </>
                ) : (
                  <>
                    {planCard ?? buildChip}
                    {examples.slice(0, planCard ? 1 : canBuild ? 2 : 3).map(suggestion)}
                  </>
                )
              )}
            </div>
          )}

          {large && !panel && !hasMessages && (
            <div className="flex flex-col items-center pb-4 text-center" data-testid="hockia-ai-home">
              <MascotHello height={200} />
              <h2 className="mt-3 text-[26px] font-bold leading-8 tracking-[-0.01em] text-ink-1">{firstName ? t('sheet.greetingNamed', { name: firstName }) : t('sheet.greeting')}</h2>
              <p className="mt-2 max-w-[340px] text-[16px] leading-[22px] text-ink-2">{t('sheet.tagline')}</p>
              {chip && <div className="mt-4 flex justify-center">{chip}</div>}
              {newsCard && <div className="mt-5 w-full">{newsCard}</div>}
              {roleContext && <div className="mt-5 flex w-full flex-col gap-2.5">{roleSuggestions.map(roleSuggestion)}</div>}
              {!roleContext && (planCard ?? (optionRows ? null : buildChip)) && <div className="mt-5 w-full text-left">{planCard ?? buildChip}</div>}
              {!roleContext && optionRows && <div className={cn('flex w-full flex-col gap-2.5 text-left', planCard ? 'mt-2.5' : 'mt-5')} data-testid="hockia-ai-options">{optionRows.map(optionRow)}</div>}
              <div className={cn('grid w-full grid-cols-2 gap-2.5', (roleContext || optionRows) && 'hidden', buildChip ? 'mt-2.5' : 'mt-5')}>
                {examples.slice(0, 4).map(({ label: q, query }, i, all) => (
                  <button key={q} type="button" onClick={() => { void hapticSelection(); send(query, q) }} className={cn('flex min-h-[96px] flex-col items-start rounded-[16px] border border-line bg-white p-3.5 text-left transition-colors hover:bg-surface-subtle', all.length % 2 === 1 && i === all.length - 1 && 'col-span-2')} data-testid="hockia-ai-card">
                    <span className="text-caption font-semibold tracking-[0.04em] text-ink-3">{eyebrowLabel(eyebrowFor(query))}</span>
                    <span className="mt-1 text-[15px] font-semibold leading-5 text-ink-1">{q}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {large && hasMessages && (
            <div className="pb-4 pt-1" data-testid="hockia-ai-conversation">
              <RoleApplyActionContext.Provider value={canBuild ? (r) => prepareApplication({ id: r.id, title: r.title, organization: r.organization, logoUrl: r.logo_url }) : null}>
                <RevealingChat messages={messages} revealId={revealId} onRevealed={finishReveal} afterAnswer={(m) => (
                  <>
                    {answerFeedback(m)}
                    {aiOffer && m.id === aiOffer.answerId ? <HockiaAiOffer answerId={aiOffer.answerId} topic={aiOffer.topic} role={profile?.role ?? null} onNone={freeAiOffer} onOpen={close} /> : null}
                  </>
                )} />
              </RoleApplyActionContext.Provider>
              {isPending && <ThinkingSteps steps={steps} />}
            </div>
          )}
        </div>

        <div className={cn('shrink-0 pt-2', panel ? 'px-6 pb-4' : 'px-4 pb-[max(env(safe-area-inset-bottom),12px)]')} style={kb.inset ? { paddingBottom: 12 } : undefined}>
          {roleContext && large && hasMessages && <div className="mb-2 flex">{roleChip}</div>}
          {chip && large && hasMessages && <div className="mb-2 flex">{chip}</div>}
          {fillKind && fillState !== 'idle' && (
            <p role="status" aria-live="polite" className="mb-2 flex items-center gap-2 px-1 text-secondary text-ink-2" data-testid="hockia-ai-fill-state" data-state={fillState}>
              {fillState === 'drafting' && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand-primary" aria-hidden="true" />}
              {fillState === 'drafting' ? t(`createStart.${fillKind}.drafting`) : fillState === 'limit' ? t('screenFill.limit') : fillState === 'nothing' ? t('screenFill.nothing') : t('createStart.failed')}
            </p>
          )}
          {input.length >= inputMax && <p role="status" className="mb-2 px-1 text-secondary text-ink-2" data-testid="hockia-ai-composer-max">{t('postDraft.maxReached', { max: formatNumber(inputMax) })}</p>}
          <div className="flex items-end gap-2 rounded-[28px] border border-line bg-white p-1.5 pl-4 shadow-[0_2px_10px_rgba(15,15,20,0.06)]">
            <label className="min-w-0 flex-1">
              <span className="sr-only">{t('sheet.composerLabel')}</span>
              <textarea
                ref={inputRef}
                value={input}
                rows={1}
                onChange={(e) => { setInput(fitText(e.target.value, input, inputMax)); if (fillState === 'nothing' || fillState === 'failed') setFillState('idle') }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(input) } }}
                onFocus={() => { if (!large) setDetent('large') }}
                placeholder={placeholderKey ? t(`screenPlaceholder.${placeholderKey}` as 'screenPlaceholder.ownProfile') : t('sheet.placeholder')}
                className="block max-h-[120px] min-h-[40px] w-full resize-none bg-transparent py-[9px] text-[17px] leading-[22px] text-ink-1 placeholder:text-ink-3 focus:outline-none"
                enterKeyHint="send"
                data-testid="hockia-ai-composer"
              />
            </label>
            <button type="button" onClick={() => submit(input)} disabled={!canSend} aria-label={t('sheet.send')} className={cn("relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-hockia-primary text-white transition-opacity before:absolute before:-inset-0.5 before:content-['']", !canSend && 'opacity-40')} data-testid="hockia-ai-send">
              <ArrowUp className="h-5 w-5" strokeWidth={2.25} />
            </button>
          </div>
        </div>
        </>)}
      </section>

      <BottomSheet open={moreOpen} onClose={() => setMoreOpen(false)} ariaLabel={t('sheet.more')}>
        <ul className="px-2 pb-2 pt-1">
          <li>
            <button type="button" onClick={() => { clearChat(); setMoreOpen(false); setDetent('large') }} className="flex h-12 w-full items-center gap-3 rounded-[12px] px-3 text-left text-body text-ink-1 active:bg-surface-muted" data-testid="hockia-ai-clear">
              <SquarePen className="h-5 w-5 text-ink-2" strokeWidth={1.75} /> {t('sheet.newChat')}
            </button>
          </li>
          {signedIn && (
            <li>
              <button type="button" onClick={() => { setMoreOpen(false); setMode('history') }} className="flex h-12 w-full items-center gap-3 rounded-[12px] px-3 text-left text-body text-ink-1 active:bg-surface-muted" data-testid="hockia-ai-chats">
                <History className="h-5 w-5 text-ink-2" strokeWidth={1.75} /> {t('sheet.yourChats')}
              </button>
            </li>
          )}
          <li>
            <button type="button" onClick={() => { setMoreOpen(false); setFeedbackOpen(true) }} className="flex h-12 w-full items-center gap-3 rounded-[12px] px-3 text-left text-body text-ink-1 active:bg-surface-muted" data-testid="hockia-ai-report">
              <Flag className="h-5 w-5 text-ink-2" strokeWidth={1.75} /> {t('sheet.reportProblem')}
            </button>
          </li>
        </ul>
      </BottomSheet>
      {feedbackOpen && (
        <Suspense fallback={null}>
          <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
        </Suspense>
      )}
    </div>
  )
}

/** "Thinking…" with the live steps from the server: done ✓, now spinner (handoff A2). Never a silent wait. */
function ThinkingSteps({ steps }: { steps: AiStep[] }) {
  const t = useHockiaAiT()
  return (
    <div className="mt-4 flex items-start gap-2.5" role="status" aria-live="polite" aria-label={t('sheet.thinkingLabel')} data-testid="hockia-ai-thinking">
      <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center overflow-hidden rounded-full"><MascotClip clip="avatar_thinking_loop" loop height={42} /></span>
      <div className="min-w-0 flex-1 pt-2">
        <p className="text-[15px] font-semibold text-brand-primary">{t('sheet.thinking')}</p>
        {steps.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1.5" data-testid="hockia-ai-steps">
            {steps.map((st) => (
              <li key={st.id} className="flex items-center gap-2 text-[14px] leading-[19px] text-ink-2" data-state={st.state} data-testid="hockia-ai-step">
                {st.state === 'done'
                  ? <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-positive text-white"><Check className="h-2.5 w-2.5" strokeWidth={3.5} /></span>
                  : <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand-primary" strokeWidth={2.2} />}
                <span className={st.state === 'now' ? 'text-ink-1' : undefined}>{st.label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/**
 * The conversation with the newest answer revealed word by word; its cards,
 * chips and results appear once the words are in (handoff: answers stream).
 */
function RevealingChat({ messages: all, revealId, onRevealed, afterAnswer }: { messages: DiscoverChatMessage[]; revealId: string | null; onRevealed: () => void; afterAnswer?: (msg: DiscoverChatMessage) => ReactNode }) {
  // The in-flight placeholder is replaced by the live steps below the chat.
  const messages = useMemo(() => all.filter((m) => m.status !== 'sending'), [all])
  const target = revealId ? messages.find((m) => m.id === revealId) ?? null : null
  const partial = useWordReveal(target?.content ?? '', Boolean(target), onRevealed)
  const shown = useMemo(() => {
    if (!target) return messages
    const done = partial === target.content
    // While the words come in, show the message as plain text (kind 'text'):
    // a results / no-results card with its rows held back would read wrong.
    return messages.map((m) => (m.id !== target.id ? m : done ? m : {
      ...m,
      kind: 'text' as const,
      content: partial,
      results: undefined, recommendations: undefined, opportunities: undefined,
      suggested_actions: undefined, clarifying_options: undefined, cta: undefined, secondary_note: undefined,
    }))
  }, [messages, target, partial])
  return <DiscoverChat messages={shown} assistantAvatar={<MascotAvatar state="calm" size={36} ring />} afterAnswer={afterAnswer} />
}
