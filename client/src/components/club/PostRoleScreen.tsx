import { createLastStepGuard } from '@/lib/lastStepGuard'
import { aiInvoke, ensureAiConsent } from '@/lib/aiConsent'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useBackGuard } from '@/hooks/useBackGuard'
import { useLocation, useNavigate } from 'react-router-dom'
import { Calendar, Camera, Check, ChevronDown, ChevronRight, Lock, MapPin } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Vacancy } from '@/lib/supabase'
import { patchKeptRole } from '@/hooks/useClubRoles'
import { useAuthStore } from '@/lib/auth'
import { useToastStore } from '@/lib/toast'
import { logger } from '@/lib/logger'
import { useCountries } from '@/hooks/useCountries'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { trackVacancyCreate } from '@/lib/analytics'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { ConfirmSheet } from '@/components/ui/ConfirmSheet'
import { RoleCard } from '@/components/opportunities/RoleCard'
import LocationAutocomplete, { type LocationSelection } from '@/components/LocationAutocomplete'
import { BENEFIT_TILES, genderPill, CATEGORY_DOT_ON_PHOTO_CLASSES } from '@/lib/opportunityCopy'
import {
  COACH_POSITIONS, coachTeamHint, DESCRIPTION_MAX, DURATION_OPTIONS, durationLabel, LEVELS, PACKAGE_KEYS, PAY_OPTIONS, PLAYER_POSITIONS, TITLE_MAX,
  checkStepCopy, draftAsVacancy, draftFromRow, draftToEditPatch, draftToRow, emptyDraft, hardnessFootnote, locationIsFromClub, recruitingTarget, roleChecklist, rolePostedPath,
  levelHint, offerStepCopy, passportAnswer, withPassportAnswer, type PassportAnswer, skillsFor, startLabel, stepProblem, switchRoleType, teamsFor, type PostRoleDraft, type Step,
  coachRolePlace, followClubPlace, publisherDefaults,
} from '@/lib/postRole'
import { useRecruitingContextStore } from '@/hooks/useRecruitingContext'
import { countryLabel } from '@/i18n/countryNames'
import { Chips, HardnessPill, Muted, Section, Segments, TeamChips } from './roleFormUi'
import { CrestTile, GlassChip, RoleCover } from '@/components/opportunities/RoleCover'
import { useOwnerCrest } from '@/hooks/useOwnerCrest'
import { optimizeImage, validateImage } from '@/lib/imageOptimization'
import { deleteStorageObject } from '@/lib/storage'
import { categoryFamily } from '@/lib/opportunityCopy'
import { positionLabel } from '@/lib/identity'
import { cn } from '@/lib/utils'
import { chipTone } from '@/components/ui/chipClasses'
import { BackGlyph } from '@/components/ui/BackGlyph'
import { ANDROID_CHROME } from '@/lib/platformChrome'
import { MascotAvatar } from '@/components/hockiaAi/mascot'
import { AI_TEXT_MAX, applyAiDraft, checkSummary, draftToAi, fillEmptyFromAi, formFillToast, offerPackageLine, passportLine, type AiRoleDraft, type PostRoleStartState } from '@/lib/postRoleAi'
import { AboutAiControls, OwnTextLink, UndoLine, type ImproveNote } from '@/components/club/OwnTextControls'
import { forgetOwnText, keepOwnText, keptOwnText } from '@/lib/ownTextStore'
import { PassportAnswerField } from '@/components/club/PassportAnswerField'
import { AutoGrowTextarea } from '@/components/club/AutoGrowTextarea'
import { IMPROVE_INSTRUCTION, OWN_ONLY, aiReplaces, canSwitch, fromWords, sameDraft, switchText, type TwoTexts } from '@/lib/ownText'
import { ReviseBar, type ReviseResult } from '@/components/hockiaAi/ReviseBar'
import { AiQuestionCard, type AnswerResult } from '@/components/hockiaAi/AiQuestionCard'
import { answerInstruction, answerRole, roleQuestions, takeRoleAnswer, type AiQuestion, type RoleQuestionKey } from '@/lib/aiQuestions'
import { AiFilledBanner, AiFilledMark } from '@/components/hockiaAi/AiFilledMark'
import { stillFilled } from '@/lib/aiFilled'
import { HockiaAiButton } from '@/components/hockiaAi/HockiaAiButton'
import { useHockiaAiSheet, type AiFillResult } from '@/components/hockiaAi/hockiaAiSheetStore'
import { useAiScreen } from '@/components/hockiaAi/useAiScreen'
import { postAgainDraft } from '@/lib/postAgain'
import { roleIdentity } from '@/lib/opportunityIdentity'
import { Header } from '@/components'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { buttonClassName } from '@/components/ui/buttonClasses'
import { currentLanguage } from '@/i18n'
import { useClubT } from '@/i18n/ns/club'
import { warmUploadedPhoto } from '@/lib/imageWarm'
import { uuid } from '@/lib/uuid'

/**
 * Post a role (Figma 04 Club 330:318 The role → 330:431 The offer →
 * 330:596 Check and post). A full-screen flow on phones: Save draft at any
 * step (status draft, shown under Opportunities → Open with a "Draft" pill),
 * Cancel with changes asks to keep a draft, Post role opens the role,
 * scopes Find players to it and shows Role posted (D1.26). Every field maps
 * 1:1 onto opportunities.
 */
interface Props {
  /** An existing role: a draft to continue, or a live (open/closed) role to
   *  edit. null = a new role. */
  draftId: string | null
}

type StepCopy = { title: string; sub: string; back: string | null; part: string }

/** Built on render, in the interface language. */
function stepCopy(t: ReturnType<typeof useClubT>): Record<Step, StepCopy> {
  return {
    1: { title: t('postRole.steps.title1'), sub: t('postRole.steps.sub1'), back: null, part: t('postRole.steps.part1') },
    2: { title: t('postRole.steps.title2'), sub: t('postRole.steps.sub2'), back: t('postRole.steps.back2'), part: t('postRole.steps.part2') },
    3: { title: t('postRole.steps.title3'), sub: t('postRole.steps.sub3'), back: t('postRole.steps.back3'), part: t('postRole.steps.title3') },
  }
}

/** Which phone step shows each field the fill can write. */
const STEP_OF: Partial<Record<keyof PostRoleDraft, number>> = { position: 1, gender: 1, title: 1, level: 1, skills: 1, startDate: 2, duration: 2, pay: 2, benefits: 2, euPassport: 2, visaOk: 2, description: 3 }
const FILL_KEYS: (keyof PostRoleDraft)[] = ['type', 'position', 'gender', 'title', 'level', 'skills', 'startDate', 'duration', 'pay', 'benefits', 'euPassport', 'visaOk', 'description']

export default function PostRoleScreen({ draftId }: Props) {
  const t = useClubT()
  const navigate = useNavigate()
  const location = useLocation()
  // Club speed CS1–CS2: a new role started with Hockia AI (or from scratch
  // after it couldn't draft) arrives with router state from the start sheet.
  const start = draftId === null ? ((location.state as PostRoleStartState | null) ?? null) : null
  const seed = (fresh: PostRoleDraft, countryNames: readonly string[]): PostRoleDraft =>
    start?.ai ? applyAiDraft(fresh, start.ai.draft, countryNames) : start?.scratchText ? { ...fresh, description: start.scratchText } : fresh
  const [aiMode] = useState(Boolean(start?.ai))
  const [againMode] = useState(Boolean(start?.postAgainId))
  // Both open on the summary check screen (Figma CS2 / CS3).
  const checkMode = aiMode || againMode
  const [aboutOpen, setAboutOpen] = useState(false)
  // The person's own text and Hockia AI's: one is on screen, the other is kept (lib/ownText).
  const [texts, setTexts] = useState<TwoTexts>(() => (start?.ai ? fromWords(start.ai.text, start.ai.draft.description) : OWN_ONLY))
  const textsRef = useRef(texts)
  textsRef.current = texts
  const [undo, setUndo] = useState<{ before: PostRoleDraft; texts: TwoTexts; after: PostRoleDraft } | null>(null)
  const startedAt = useRef(Date.now())
  const profile = useAuthStore((s) => s.profile)
  const refreshProfile = useAuthStore((s) => s.refreshProfile)
  const addToast = useToastStore((s) => s.addToast)
  const { countries, getCountryById } = useCountries()
  // A drafted city counts only when its country is one of these rows (PR 833 review).
  // Keyed on the names, not the array, so a new array with the same rows never re-seeds the draft.
  const countryKey = countries.map((c) => c.name).join('\n')
  const countryNames = useMemo(() => (countryKey ? countryKey.split('\n') : []), [countryKey])
  const cover = useOwnerCrest(profile)
  // Cover photo (Figma O4a/O4b, ruling 4): optional, uploaded to role-covers/<club>/…,
  // written as opportunities.cover_url on save. A replaced or removed photo is
  // deleted only after the draft no longer points at it.
  const coverInput = useRef<HTMLInputElement>(null)
  const [coverBusy, setCoverBusy] = useState(false)
  const uploadCover = async (file: File | undefined) => {
    if (!file || !profile?.id) return
    const check = validateImage(file, { maxFileSizeMB: 10 })
    if (!check.valid) { addToast(check.error ?? t('postRole.cover.invalid'), 'error'); return }
    setCoverBusy(true)
    try {
      const optimized = await optimizeImage(file, { maxWidth: 1600, maxHeight: 1200, quality: 0.82 })
      const ext = (optimized.type === 'image/png' ? 'png' : optimized.type === 'image/webp' ? 'webp' : 'jpg')
      const path = `${profile.id}/${uuid()}.${ext}`
      const { error } = await supabase.storage.from('role-covers').upload(path, optimized, { upsert: false, cacheControl: '31536000' })
      if (error) throw error
      const publicUrl = supabase.storage.from('role-covers').getPublicUrl(path).data.publicUrl
      const previous = draft.coverUrl
      set('coverUrl', publicUrl)
      warmUploadedPhoto(publicUrl, 'cover')
      if (previous) void deleteStorageObject({ bucket: 'role-covers', publicUrl: previous, context: 'post-role:replace-cover' })
    } catch (err) {
      logger.error('[PostRole] cover upload failed', err)
      addToast(t('postRole.cover.uploadFailed'), 'error')
    } finally {
      setCoverBusy(false)
      if (coverInput.current) coverInput.current.value = ''
    }
  }
  const removeCover = () => {
    const previous = draft.coverUrl
    set('coverUrl', null)
    if (previous) void deleteStorageObject({ bucket: 'role-covers', publicUrl: previous, context: 'post-role:remove-cover' })
  }
  // A coach who recruits posts here too (on behalf of their club or academy);
  // their roles live under Opportunities · My opportunities.
  const isCoachPublisher = profile?.role === 'coach'
  const rolesHome = isCoachPublisher ? '/opportunities?view=mine' : '/opportunities'
  // Where a new role starts. A club: its own profile. A coach: where the club
  // they post for is, never their passport (coachRolePlace).
  const countryNameOf = (id: number) => getCountryById(id)?.name
  const linkedClub = isCoachPublisher ? { countryId: cover.clubCountryId } : null
  const publisher = publisherDefaults(profile, countryNameOf, linkedClub)
  const placeCity = publisher.place?.city ?? null
  const placeCountry = publisher.place?.country ?? null
  const defaults = useMemo(
    () => ({
      baseLocation: publisher.baseLocation,
      countryName: publisher.countryName,
      organizationName: publisher.organizationName,
      ...(placeCity !== null && placeCountry !== null ? { place: { city: placeCity, country: placeCountry }, fromLocation: true } : {}),
    }),
    [publisher.baseLocation, publisher.countryName, publisher.organizationName, placeCity, placeCountry],
  )

  const stepRef = useRef(1)
  const [step, setStep] = useState<Step>(checkMode ? 3 : 1)
  stepRef.current = step
  const [draft, setDraft] = useState<PostRoleDraft>(() => seed(emptyDraft(defaults), countryNames))
  const [loaded, setLoaded] = useState(draftId === null && !start?.postAgainId)
  // Set when editing a role that is already live: its status is kept as is.
  const [liveStatus, setLiveStatus] = useState<'open' | 'closed' | null>(null)
  const editing = liveStatus !== null
  const initial = useRef<string>('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState<null | 'draft' | 'post'>(null)
  const [drafting, setDrafting] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [whereOpen, setWhereOpen] = useState(false)
  const [whereText, setWhereText] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  // Fault 94: "Continue" and "Post opportunity" are one button in one place.
  const [lastStepGuard] = useState(createLastStepGuard)
  // "Edit" opens the text at the end of the scroller: its row of buttons must not stay behind the bottom bar.
  const aboutRowRef = useRef<HTMLDivElement>(null)
  // Rebrand page 27 · Web · Post an opportunity: the same three steps on
  // desktop, the form in a card and a live "How players see it" column.
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  // Create with Hockia AI, slice 2 (exports 28 to 32): the phone gets the simpler
  // three steps and autosave; desktop keeps today's form until the web design has its go.
  const phone = !isDesktop
  const [detailOpen, setDetailOpen] = useState(false)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>(draftId ? 'saved' : 'idle')
  const idRef = useRef<string | null>(null)
  const inflight = useRef<Promise<string | null> | null>(null)
  const failedSnapshot = useRef<string | null>(null)

  // A new role: prefill Where from the club profile as it loads (profile,
  // then the countries list), until the club changes anything.
  const touched = useRef(false)

  // Hockia AI on the open form (slice 5, export 2): the member's words fill
  // the fields that are still empty, never what they typed or chose
  // (design rule 2026-12-12). Nothing is posted; autosave keeps the draft.
  const draftRef = useRef<PostRoleDraft | null>(null)
  const [aiWritten, setAiWritten] = useState<Partial<Record<keyof PostRoleDraft, string>>>({})
  const aiWrittenRef = useRef(aiWritten)
  aiWrittenRef.current = aiWritten
  const [aiBanner, setAiBanner] = useState<{ count: number; step: number; here: boolean; kept: boolean } | null>(null)
  const showAi = useHockiaAiSheet((st) => st.show)
  const fillFromWords = async (text: string): Promise<AiFillResult> => {
    try {
      const { data, error } = await aiInvoke('role-description-draft', { body: { mode: 'from_text', text: text.slice(0, AI_TEXT_MAX), locale: currentLanguage() } })
      if (error) throw error
      const res = data as { draft?: AiRoleDraft | null; reason?: string } | null
      trackDbEvent('hockia_ai_form_fill', 'opportunity', undefined, { result: res?.draft ? 'draft' : res?.reason ?? 'failed' })
      if (!res?.draft) return res?.reason === 'limit' ? 'limit' : 'failed'
      const base = draftRef.current
      if (!base) return 'failed'
      const { draft: next, filled, kept } = fillEmptyFromAi(base, res.draft)
      if (filled === 0) return 'nothing'
      touched.current = true
      // "Filled by Hockia AI" marks and the banner (slice 6, export 17).
      const written: Partial<Record<keyof PostRoleDraft, string>> = { ...aiWrittenRef.current }
      for (const k of FILL_KEYS) if (JSON.stringify(next[k]) !== JSON.stringify(base[k])) written[k] = JSON.stringify(next[k])
      setAiWritten(written)
      const here = FILL_KEYS.every((k) => JSON.stringify(next[k]) === JSON.stringify(base[k]) || k === 'type' || STEP_OF[k] === stepRef.current)
      setAiBanner({ count: filled, step: stepRef.current, here, kept: kept > 0 })
      setProblem(null)
      setDraft(next)
      if (next.description !== base.description) setTexts(fromWords(text, next.description))
      // The banner is the one message for this fill on the phone steps; the toast only where no banner shows.
      if (!phone || checkMode) addToast(formFillToast(filled, kept), 'success')
      return 'filled'
    } catch (err) {
      logger.error('[PostRole] fill from words failed', err)
      return 'failed'
    }
  }
  useEffect(() => { draftRef.current = draft }, [draft])
  // The banner belongs to the step the fill ran on: leaving it hides the banner (the marks stay).
  useEffect(() => { setAiBanner((b) => (b && b.step !== step ? null : b)) }, [step])
  // "Tell Hockia AI what to change" on Check your opportunity (slice 6, export 3):
  // the draft as the club sees it plus its words → a whole new draft, applied
  // over the drafted fields. Location, cover and requirements stay. Nothing is posted.
  // `take`: a question's typed answer keeps only the asked field (slice 7); null means it gave nothing.
  const revise = async (instruction: string, take?: (cur: PostRoleDraft, ai: AiRoleDraft) => PostRoleDraft | null): Promise<AnswerResult> => {
    const base = draftRef.current
    if (!base) return 'failed'
    const textsAsked = textsRef.current
    try {
      const { data, error } = await aiInvoke('role-description-draft', { body: { mode: 'revise', draft: draftToAi(base), instruction, locale: currentLanguage() } })
      if (error) throw error
      const res = data as { draft?: AiRoleDraft | null; reason?: string } | null
      trackDbEvent('hockia_ai_revise', 'opportunity', undefined, { result: res?.draft ? 'draft' : res?.reason ?? 'failed' })
      if (!res?.draft) return res?.reason === 'limit' ? 'limit' : 'failed'
      if (take) {
        const next = take(base, res.draft)
        if (!next) return 'unusable'
        touched.current = true
        setProblem(null)
        setDraft(next)
        return 'done'
      }
      const next = applyAiDraft(base, res.draft, countryNames)
      // Nothing changed (e.g. "remove housing" when it is the only item, which the server keeps): say so, never "Changed".
      if (JSON.stringify(next) === JSON.stringify(base)) return 'failed'
      touched.current = true
      setProblem(null)
      setDraft(next)
      // Over the texts as they were when the change was asked: the answer is applied over that draft.
      setTexts(aiReplaces(textsAsked, base.description, next.description))
      setUndo({ before: base, texts: textsAsked, after: next })
      return 'done'
    } catch (err) {
      logger.error('[PostRole] revise failed', err)
      return 'failed'
    }
  }  // Hockia AI asks (slice 7): worked out once from the draft the club arrives with.
  const [questions, setQuestions] = useState<AiQuestion<RoleQuestionKey>[] | null>(null)
  const [doneQuestions, setDoneQuestions] = useState<RoleQuestionKey[]>([])
  useEffect(() => {
    // Wait for the drafted fields (seeded from the start sheet once the profile is in).
    const seeded = Boolean(draft.title.trim() || draft.description.trim() || draft.position)
    if (questions || !aiMode || !loaded || !seeded) return
    setQuestions(roleQuestions(draft))
  }, [questions, aiMode, loaded, draft])
  const stillOpen = new Set(roleQuestions(draft, true).map((q) => q.key))
  const openQuestion = (questions ?? []).find((q) => !doneQuestions.includes(q.key) && stillOpen.has(q.key)) ?? null
  const answered = (key: RoleQuestionKey, how: 'chip' | 'typed' | 'skip') => {
    setDoneQuestions((xs) => [...xs, key])
    trackDbEvent('hockia_ai_question', 'opportunity', undefined, { key, how })
  }

  // A new opportunity on the phone: "You are on: New opportunity". Editing a live one is not this screen.
  useAiScreen(phone && !editing ? 'newOpportunity' : null, null, fillFromWords)
  useEffect(() => {
    if (draftId !== null || touched.current || !profile || againMode) return
    const fresh = emptyDraft(defaults)
    setDraft(seed(fresh, countryNames))
    // Measured against the empty form, so a drafted role counts as changes (Cancel offers Save draft).
    initial.current = JSON.stringify(fresh)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed reads the router state once per new role
  }, [draftId, defaults, profile, countryNames])

  // A coach's place follows the club the role is for, until the coach sets it:
  // only a place this screen filled in itself is ever replaced.
  const autoPlace = useRef<{ city: string; country: string } | null>(null)
  const whereTouched = useRef(false)
  const ownClubName = (profile?.current_club ?? '').trim()
  const forLinkedClub = ownClubName !== '' && draft.organizationName.trim() === ownClubName
  const coachPlace = isCoachPublisher && profile && draftId === null && !againMode ? coachRolePlace(profile, countryNameOf, { forLinkedClub, club: linkedClub }) : null
  const coachCity = coachPlace?.city ?? null
  const coachCountry = coachPlace?.country ?? null
  useEffect(() => {
    if (coachCity === null || coachCountry === null || whereTouched.current) return
    setDraft((d) => {
      const next = followClubPlace({ city: d.city, country: d.country }, autoPlace.current, { city: coachCity, country: coachCountry })
      autoPlace.current = next.last
      return next.write ? { ...d, ...next.write } : d
    })
  }, [coachCity, coachCountry])

  // Post again (CS3): the club's own closed role → a new draft with fresh dates.
  const postAgainId = start?.postAgainId ?? null
  useEffect(() => {
    if (!postAgainId || !profile?.id) return
    let cancelled = false
    void supabase.from('opportunities').select('*').eq('id', postAgainId).eq('club_id', profile.id).maybeSingle().then(({ data }) => {
      if (cancelled) return
      const row = data as Vacancy | null
      if (!row) { navigate(rolesHome, { replace: true }); return }
      setDraft(postAgainDraft(draftFromRow(row)))
      // Measured against the empty form, so Cancel offers Save draft.
      initial.current = JSON.stringify(emptyDraft(defaults))
      setLoaded(true)
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per role; defaults only shape the "unchanged" baseline
  }, [postAgainId, profile?.id, navigate])

  // Continue a draft, or edit a live role (the club's own only).
  useEffect(() => {
    if (draftId === null || !profile?.id) return
    let cancelled = false
    void supabase.from('opportunities').select('*').eq('id', draftId).eq('club_id', profile.id).maybeSingle().then(({ data }) => {
      if (cancelled) return
      const row = data as Vacancy | null
      if (!row || (row.status !== 'draft' && row.status !== 'open' && row.status !== 'closed')) {
        navigate(rolesHome, { replace: true })
        return
      }
      if (row.status !== 'draft') setLiveStatus(row.status)
      const d = draftFromRow(row)
      setDraft(d)
      // A draft comes back with the other text it had on this device.
      if (row.status === 'draft') setTexts(keptOwnText(profile.id, row.id))
      initial.current = JSON.stringify(d)
      setLoaded(true)
    })
    return () => { cancelled = true }
  }, [draftId, profile?.id, navigate, rolesHome])

  // The other text stays on the device with its draft (lib/ownTextStore), from the moment the draft has a row.
  const keptFor = !editing && loaded && profile?.id && draft.id ? { user: profile.id, draft: draft.id } : null
  const keptUser = keptFor?.user ?? null
  const keptDraft = keptFor?.draft ?? null
  useEffect(() => {
    if (keptUser && keptDraft) keepOwnText(keptUser, keptDraft, texts)
  }, [keptUser, keptDraft, texts])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
    if (isDesktop) window.scrollTo({ top: 0 })
  }, [step, isDesktop])

  const set = <K extends keyof PostRoleDraft>(key: K, value: PostRoleDraft[K]) => { touched.current = true; setProblem(null); setDraft((d) => ({ ...d, [key]: value })) }
  const setPassportAnswer = (answer: PassportAnswer) => { touched.current = true; setProblem(null); setDraft((d) => withPassportAnswer(d, answer)) }
  const toggleIn = (key: 'skills' | 'benefits', v: string) => { touched.current = true; setDraft((d) => ({ ...d, [key]: d[key].includes(v) ? d[key].filter((x) => x !== v) : [...d[key], v] })) }
  const dirty = loaded && JSON.stringify(draft) !== initial.current
  const isPlayer = draft.type === 'player'

  const save = async (status: 'draft' | 'open', d: PostRoleDraft = draft): Promise<string | null> => {
    if (!profile?.id) return null
    const row = draftToRow(d, profile.id, status)
    if (status === 'open') row.published_at = new Date().toISOString()
    // An autosave may have created the row before React has the id in the draft.
    const existingId = d.id ?? idRef.current
    if (existingId) {
      const { error } = await supabase.from('opportunities').update(row as never).eq('id', existingId).eq('club_id', profile.id)
      if (error) throw error
      patchKeptRole(existingId, row as Partial<Vacancy>)
      return existingId
    }
    if (isCoachPublisher) {
      // The opportunities INSERT policy needs coach_recruits_for_team (as the old form did).
      if (profile.coach_recruits_for_team !== true) {
        const { error: flagError } = await supabase.from('profiles').update({ coach_recruits_for_team: true }).eq('id', profile.id)
        if (flagError) throw flagError
        await refreshProfile()
      }
      // Link the directory club only when the role is for the coach's own club.
      const ownClub = (profile.current_club ?? '').trim()
      row.world_club_id = ownClub && draft.organizationName.trim() === ownClub ? profile.current_world_club_id ?? null : null
    }
    const { data, error } = await supabase.from('opportunities').insert(row as never).select('id').single()
    if (error) throw error
    const id = (data as { id: string }).id
    idRef.current = id
    patchKeptRole(id, row as Partial<Vacancy>)
    trackDbEvent('opportunity_create', 'vacancy', id, { type: row.opportunity_type, source: 'post_role_v2' })
    trackVacancyCreate(row.position || row.opportunity_type || 'unknown')
    return id
  }

  const saveDraft = async () => {
    if (saving) return
    setSaving('draft')
    try {
      const id = await save('draft')
      if (!id) return
      if (profile?.id) keepOwnText(profile.id, id, texts)
      initial.current = JSON.stringify(draft)
      addToast(t('postRole.toasts.draftSaved'), 'success')
      navigate(rolesHome, { replace: true, state: { highlight: id } })
    } catch (err) {
      logger.error('[PostRole] save draft failed', err)
      addToast(t('postRole.toasts.draftFailed'), 'error')
    } finally {
      setSaving(null)
    }
  }

  // Phone autosave (drafts only): a live opportunity never changes without a tap.
  const autosave = phone && !editing && loaded
  const autoSave = (): Promise<string | null> => {
    if (inflight.current) return inflight.current
    const snapshot = draft
    setSaveState('saving')
    const run = (async () => {
      try {
        const id = await save('draft', snapshot)
        if (!id) throw new Error('autosave returned no id')
        initial.current = JSON.stringify({ ...snapshot, id })
        failedSnapshot.current = null
        setDraft((d) => (d.id ? d : { ...d, id }))
        setSaveState('saved')
        return id
      } catch (err) {
        logger.error('[PostRole] autosave failed', err)
        failedSnapshot.current = JSON.stringify(snapshot)
        setSaveState('failed')
        return null
      } finally {
        inflight.current = null
      }
    })()
    inflight.current = run
    return run
  }
  useEffect(() => {
    if (!autosave || !dirty || saving || inflight.current) return
    // A failed save is tried again on the next change, or on a tap on "Not saved".
    if (failedSnapshot.current === JSON.stringify(draft)) return
    const timer = setTimeout(() => { void autoSave() }, 1200)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- autoSave reads the current draft
  }, [draft, autosave, dirty, saving, saveState])
  // Cancel on the phone: what is typed is already a draft (saved first if a change is pending).
  const leave = async () => {
    let id = draft.id ?? idRef.current
    if (dirty) {
      id = await autoSave()
      if (!id) { addToast(t('postRole.toasts.draftFailed'), 'error'); return }
    }
    navigate(rolesHome, id ? { state: { highlight: id } } : undefined)
  }

  // Scope Find players / Find coaches to this role (DEV NOTE 330:781), then
  // refresh the shared recruiting store so Community reads the NEW scope, not
  // the one it cached before this role existed.
  const scopeToRole = async (id: string) => {
    const { error } = await supabase.rpc('activate_opportunity_recruiting_context', {
      p_opportunity_id: id,
      // A coach role's team is not a player category; the RPC takes null.
      p_target_category: (isPlayer ? recruitingTarget(draft.gender) : null) as string,
      p_region: (draft.city || null) as string,
      p_label: draftToRow(draft, profile!.id, 'open').title,
    })
    if (error) logger.warn('[PostRole] recruiting context not activated', error)
    await useRecruitingContextStore.getState().refresh()
  }

  const saveEdit = async () => {
    const p = stepProblem(draft, 3)
    if (p) { setProblem(p); return }
    if (saving || !draft.id || !profile?.id) return
    setSaving('post')
    try {
      const patch = draftToEditPatch(draft, profile.id)
      const { error } = await supabase.from('opportunities').update(patch as never).eq('id', draft.id).eq('club_id', profile.id)
      if (error) throw error
      patchKeptRole(draft.id, patch as Partial<Vacancy>)
      initial.current = JSON.stringify(draft)
      // The role's recruiting scope copies its fields; re-sync it when it's the active one.
      const active = useRecruitingContextStore.getState().rows.find((r) => r.is_active)
      if (liveStatus === 'open' && active?.opportunity_id === draft.id) await scopeToRole(draft.id)
      addToast(t('postRole.toasts.changesSaved'), 'success')
      navigate(rolesHome, { replace: true, state: { highlight: draft.id } })
    } catch (err) {
      logger.error('[PostRole] edit failed', err)
      addToast(t('postRole.toasts.changesFailed'), 'error')
    } finally {
      setSaving(null)
    }
  }

  const post = async () => {
    if (editing) { await saveEdit(); return }
    const p = stepProblem(draft, 3)
    if (p) {
      // From the AI check screen, take the club to the step that needs it.
      if (checkMode) setStep(stepProblem(draft, 1) ? 1 : stepProblem(draft, 2) ? 2 : 3)
      setProblem(p)
      return
    }
    if (saving) return
    setSaving('post')
    try {
      // A pending autosave may be creating the row: post that row, never a second one.
      if (inflight.current) await inflight.current
      const id = await save('open')
      if (!id) return
      initial.current = JSON.stringify(draft)
      // Posted: the text on screen is the opportunity. The other one is no longer kept.
      if (profile?.id) forgetOwnText(profile.id, id)
      await scopeToRole(id)
      // Role posted has its own route, so a refresh re-renders it from the
      // saved role; replace keeps Back from reopening the form.
      trackDbEvent('post_role_posted', 'vacancy', id, { method: aiMode ? 'ai' : againMode ? 'post_again' : 'form', seconds: Math.round((Date.now() - startedAt.current) / 1000) })
      navigate(rolePostedPath(id), { replace: true, state: { role: { type: draft.type, position: draft.position } } })
    } catch (err) {
      logger.error('[PostRole] post failed', err)
      addToast(t('postRole.toasts.postFailed'), 'error')
    } finally {
      setSaving(null)
    }
  }

  const next = () => {
    // Asked on every press, so a press is never carried over to a later one.
    const mayAct = lastStepGuard.allows()
    if (detailOpen) { setDetailOpen(false); return }
    // The second of two quick taps on "Continue": the last step has only just appeared.
    if (step === 3 && !mayAct) return
    const p = stepProblem(draft, step)
    if (p) { setProblem(p); return }
    setProblem(null)
    if (step < 3) {
      if (step === 2) lastStepGuard.shown()
      setStep((s) => (s + 1) as Step)
    } else void post()
  }
  // Every other way into the last step (opening on it, coming back from a section).
  useEffect(() => { if (step === 3) lastStepGuard.shown() }, [step, lastStepGuard])

  const aiCheck = checkMode && step === 3
  useEffect(() => {
    if (!aiCheck || !aboutOpen) return
    const frame = requestAnimationFrame(() => aboutRowRef.current?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [aiCheck, aboutOpen])
  const back = () => {
    setProblem(null)
    if (detailOpen) { setDetailOpen(false); return }
    if (step > 1 && !aiCheck) { setStep((s) => (s - 1) as Step); return }
    if (autosave) { void leave(); return }
    if (dirty) setConfirmCancel(true)
    else navigate(rolesHome)
  }
  // A step back, or saving (asking, on a live role) before unsaved changes go.
  useBackGuard(detailOpen || (step > 1 && !aiCheck) || dirty, back)

  const switchable = canSwitch(texts, draft.description)
  const showOther = () => {
    const { texts: next, description } = switchText(texts, draft.description)
    setTexts(next)
    set('description', description)
  }
  // One step back, and only while nothing was edited since.
  const undoShown = undo !== null && sameDraft(draft, undo.after)
  const undoChange = () => {
    if (!undo) return
    touched.current = true
    setProblem(null)
    setDraft((d) => ({ ...undo.before, id: d.id }))
    setTexts(undo.texts)
    setUndo(null)
  }
  // What the person wrote is improved, never replaced by a new text made from the fields.
  const improving = draft.description.trim() !== ''
  // What the last improve left to say, and the text it speaks of: an edit or a switch clears it.
  const [improveNote, setImproveNote] = useState<{ kind: Exclude<ImproveNote, null>; forText: string } | null>(null)
  const note: ImproveNote = improveNote && (improveNote.kind === 'limit' || improveNote.forText === draft.description) ? improveNote.kind : null
  // Each run has a number; "Stop" and leaving the screen move it on, and an answer to an older run is ignored.
  const aiRun = useRef(0)
  useEffect(() => () => { aiRun.current++ }, [])
  const stopAi = () => { aiRun.current++; setDrafting(false) }
  const askImprove = async (text: string): Promise<{ text: string } | 'limit'> => {
    // keepWords: the server puts the person's own word back where Hockia AI put another (only for this button).
    const { data, error } = await aiInvoke('role-description-draft', { body: { mode: 'revise', draft: draftToAi({ ...draft, description: text }), instruction: IMPROVE_INSTRUCTION, keepWords: true, locale: currentLanguage() } })
    if (error) throw error
    const res = data as { draft?: AiRoleDraft | null; reason?: string } | null
    if (!res?.draft && res?.reason === 'limit') return 'limit'
    const next = res?.draft?.description?.trim()
    // An answer that does not fit would be cut, and a cut can lose a fact without a word: it counts as a failure.
    if (!next || next.length > DESCRIPTION_MAX) throw new Error(next ? 'too long' : 'empty')
    return { text: next }
  }
  const askDraft = async (): Promise<{ text: string }> => {
    const { data, error } = await aiInvoke('role-description-draft', {
      body: {
        answers: {
          type: draft.type,
          position: draft.position,
          team: genderPill(draft.gender)?.label ?? draft.gender,
          title: draft.title,
          level: draft.level,
          skills: draft.skills,
          start: startLabel(draft.startDate),
          duration: draft.duration,
          city: draft.city,
          country: draft.country,
          pay: draft.pay,
          package: draft.benefits,
          euPassport: draft.euPassport,
          visaOk: draft.visaOk,
        },
        locale: currentLanguage(),
      },
    })
    const text = (data as { description?: string } | null)?.description
    if (error || !text) throw error ?? new Error('empty')
    return { text: text.slice(0, DESCRIPTION_MAX) }
  }
  const draftWithAI = async () => {
    if (drafting) return
    if (!(await ensureAiConsent())) return
    const run = ++aiRun.current
    const before = draft.description
    const improve = before.trim() !== ''
    setDrafting(true)
    setImproveNote(null)
    try {
      const res = improve ? await askImprove(before) : await askDraft()
      if (run !== aiRun.current) return
      if (res === 'limit') { setImproveNote({ kind: 'limit', forText: before }); return }
      if (res.text.trim() === before.trim()) { setImproveNote({ kind: 'same', forText: before }); return }
      // The box is read only while Hockia AI writes, so `before` is still what is on screen.
      setTexts((x) => aiReplaces(x, before, res.text))
      set('description', res.text)
      if (improve) setImproveNote({ kind: 'done', forText: res.text })
    } catch (err) {
      if (run !== aiRun.current) return
      logger.error('[PostRole] AI draft failed', err)
      if (improve) setImproveNote({ kind: 'failed', forText: before })
      else addToast(t('postRole.toasts.aiFailed'), 'error')
    } finally {
      if (run === aiRun.current) setDrafting(false)
    }
  }
  const aboutAi = { hasText: improving, working: drafting, note, own: switchable ? { shown: texts.shown, onSwitch: showOther } : null, onRun: () => void draftWithAI(), onStop: stopAi }

  const steps = stepCopy(t)
  const baseCopy = step === 3 ? { ...steps[3], title: editing ? t('postRole.steps.title3Edit') : steps[3].title, sub: checkStepCopy(draft.type).sub } : steps[step]
  // The AI check screen (Figma CS2) is reached from the start sheet: its way out is Cancel.
  const phoneCopy = phone && step === 1 ? { ...baseCopy, title: detailOpen ? t('postRole.phone.detailTitle') : t('postRole.phone.title1'), back: detailOpen ? baseCopy.part : null } : baseCopy
  const copy = aiCheck ? { ...phoneCopy, back: null } : phoneCopy
  // "From your club profile." for a club; for a coach "From your location.", and only while the place is their own base with its city.
  const fromClub = isCoachPublisher
    ? Boolean(coachPlace?.city) && draft.city === coachPlace?.city && draft.country === coachPlace?.country
    : locationIsFromClub(defaults, draft)
  // A country with no city yet (a coach whose club is in another country): the
  // country reads as the value it is, and the line under the field says what is missing.
  const cityMissing = !draft.city.trim() && Boolean(draft.country.trim())
  const whereHint = cityMissing ? t('postRole.form.cityMissing') : fromClub ? (isCoachPublisher ? t('postRole.form.fromLocation') : t('postRole.form.fromClub')) : undefined
  // Shown in the viewer's language ("España"); saved, compared and searched as stored.
  const whereLine = [draft.city, countryLabel(draft.country)].map((x) => x.trim()).filter(Boolean).join(', ')
  const whereShown = whereLine || t('postRole.form.addCity')
  const whereTyped = draft.city ? [draft.city, draft.country].filter(Boolean).join(', ') : ''
  const flag = countries.find((c) => c.name === draft.country)?.flag_emoji ?? null
  // Live cover preview (Figma O4): the club's colours from its crest, the team chip, the role.
  const previewPill = genderPill(draft.gender)
  const previewFamily = categoryFamily(draft.gender)
  const previewTitle = draft.title.trim() || positionLabel(draft.position) || (isPlayer ? t('postRole.preview.titlePlayer') : t('postRole.preview.titleCoach'))
  const previewClub = cover.clubName ?? profile?.full_name ?? t('postRole.preview.club')
  const league = draft.gender === 'Women' || draft.gender === 'Girls'
    ? profile?.womens_league_division?.trim() || null
    : profile?.mens_league_division?.trim() || null

  // The card exactly as members will see it: the hiring club, and "posted by"
  // the coach when a coach recruits for one (same identity as the lists).
  const identity = roleIdentity({
    publisherRole: profile?.role,
    publisherName: profile?.full_name ?? null,
    publisherAvatar: profile?.avatar_url ?? null,
    organizationName: draft.organizationName,
    worldClub: isCoachPublisher && cover.clubName && draft.organizationName.trim() === cover.clubName.trim() ? { name: cover.clubName, avatarUrl: cover.crestUrl } : null,
    publisherCurrentClub: null,
    publisherCoachRole: (profile as { coach_current_role?: string | null } | null)?.coach_current_role ?? null,
  })
  const previewCard = profile ? (
    <RoleCard
      vacancy={draftAsVacancy(draft, profile.id)}
      clubName={identity.displayName}
      clubLogo={identity.displayLogo}
      publisherRole={identity.hiringClub ? 'club' : 'coach'}
      postedBy={identity.kind === 'coach-for-club' && identity.postedBy ? { name: identity.postedBy.name, avatar: identity.postedBy.avatar } : null}
      countryFlag={flag}
      league={league ?? null}
      applied={false}
      onOpen={() => undefined}
    />
  ) : null

  // The cover photo with its live preview (Figma O4): step 1 on desktop, "Add more detail" on the phone.
  const coverSection = (
    <section className="px-5 pt-5" data-testid="post-role-cover-preview">
      <div className="flex items-center justify-between">
        <span className="text-micro font-semibold uppercase tracking-[0.02em] text-ink-3">{t('postRole.cover.label')}</span>
        <span className="text-secondary text-ink-3">{t('postRole.preview.live')}</span>
      </div>
      <RoleCover coverUrl={draft.coverUrl} crestUrl={cover.crestUrl} palette={cover.palette} scrim="card" className="mt-2 h-[196px] rounded-[20px]">
        {previewPill && previewFamily && <span className="absolute left-3 top-3"><GlassChip dotClass={CATEGORY_DOT_ON_PHOTO_CLASSES[previewFamily]}>{previewPill.label}</GlassChip></span>}
        {/* Add photo / Change (Figma 158:426 / 158:506): a glass pill on the preview. */}
        <button
          type="button"
          onClick={() => coverInput.current?.click()}
          disabled={coverBusy}
          className="absolute right-3 top-3 inline-flex h-9 items-center gap-1.5 rounded-full border border-white/20 px-3.5 text-secondary font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-[10px] disabled:opacity-60"
          style={{ backgroundColor: 'rgba(0,0,0,0.35)' }}
          data-testid="post-role-cover-add"
        >
          <Camera className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          {coverBusy ? t('postRole.cover.uploading') : draft.coverUrl ? t('postRole.cover.change') : t('postRole.cover.add')}
        </button>
        <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void uploadCover(e.target.files?.[0])} data-testid="post-role-cover-input" />
        <div className="absolute bottom-3.5 left-3.5 right-3.5 flex items-center gap-2.5">
          <CrestTile src={cover.crestUrl} name={previewClub} size={36} radius={10} />
          <span className="min-w-0">
            <span className="block truncate text-[16px] font-semibold leading-[21px] text-white">{previewTitle}</span>
            <span className="block truncate text-caption text-white/80">{[previewClub, countryLabel(draft.country.trim()) || null].filter(Boolean).join(', ')}</span>
          </span>
        </div>
      </RoleCover>
      {draft.coverUrl ? (
        <>
          <p className="mt-2 text-secondary text-ink-2">{t('postRole.cover.hasPhoto')}</p>
          <button type="button" onClick={removeCover} className="relative before:absolute before:content-[''] before:inset-x-0 before:-inset-y-1 mt-1 h-9 text-secondary font-semibold text-status-danger" data-testid="post-role-cover-remove">{t('postRole.cover.remove')}</button>
        </>
      ) : (
        <p className="mt-2 text-secondary text-ink-2">{isCoachPublisher ? t('postRole.cover.noPhotoCoach') : t('postRole.cover.noPhotoClub')}</p>
      )}
    </section>
  )

  // ── Phone views (exports 28 to 31) ─────────────────────────────────────
  // Plain team names on the chips (Men, Women, Mixed), as export 28 draws them.
  const teamOptions = teamsFor(draft.type)
  const onBehalfSection = isCoachPublisher ? (
    <Section label={t('postRole.form.onBehalf')} trailing={<Muted>{t('postRole.form.optional')}</Muted>} hint={t('postRole.form.onBehalfHint')}>
      <input
        value={draft.organizationName}
        onChange={(e) => set('organizationName', e.target.value.slice(0, 120))}
        placeholder={t('postRole.form.onBehalfPlaceholder')}
        aria-label={t('postRole.form.onBehalf')}
        autoCapitalize="words"
        className="h-12 w-full rounded-[12px] bg-surface-grouped px-4 text-[17px] text-ink-1 placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-hockia-primary/30"
        data-testid="post-role-organization"
      />
    </Section>
  ) : null
  const filledNow = stillFilled(draft, aiWritten)
  const markFor = (...keys: (keyof PostRoleDraft)[]) => (keys.some((k) => filledNow.has(k)) ? <AiFilledMark /> : null)
  const fillBanner = aiBanner && aiBanner.step === step && phone && !aiCheck ? <div className="px-5 pt-3"><AiFilledBanner count={aiBanner.count} here={aiBanner.here} kept={aiBanner.kept} /></div> : null
  const phoneStep1 = (
    <div data-testid="post-role-phone-step1">
      <div className="px-5 pt-4">
        <Segments label={t('postRole.form.type')} value={draft.type} options={[{ value: 'player', label: t('postRole.form.typePlayer') }, { value: 'coach', label: t('postRole.form.typeCoach') }]} onChange={(v) => { touched.current = true; setProblem(null); setDraft((d) => switchRoleType(d, v)) }} />
      </div>
      <Section label={isPlayer ? t('postRole.form.position') : t('postRole.form.role')} mark={markFor('position')}>
        <Chips
          large
          label={isPlayer ? t('postRole.form.position') : t('postRole.form.role')}
          values={draft.position ? [draft.position] : []}
          options={isPlayer ? PLAYER_POSITIONS : COACH_POSITIONS}
          onToggle={(v) => { touched.current = true; setProblem(null); setDraft((d) => ({ ...d, position: v as PostRoleDraft['position'], skills: v === 'goalkeeper' ? d.skills : d.skills.filter((x) => x !== 'sweeper_keeper') })) }}
        />
      </Section>
      {/* Selectable chips are soft violet (selected-chip rule); the category colour returns on the read-only tag in step 3. */}
      <Section label={t('postRole.form.team')} mark={markFor('gender')} hint={isPlayer ? t('postRole.form.teamHint') : coachTeamHint()}>
        <Chips large label={t('postRole.form.team')} values={draft.gender ? [draft.gender] : []} options={teamOptions} onToggle={(v) => set('gender', v as PostRoleDraft['gender'])} />
      </Section>
      {onBehalfSection}
      <div className="px-5 pt-5">
        <button type="button" onClick={() => setDetailOpen(true)} className="flex min-h-[64px] w-full items-center gap-3 rounded-[16px] bg-surface-grouped px-4 py-3 text-left active:bg-surface-muted-pressed" data-testid="post-role-more-detail">
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-semibold leading-[22px] text-ink-1">{t('postRole.phone.moreDetail')}</span>
            <span className="block text-secondary text-ink-2">{isPlayer ? t('postRole.phone.moreDetailPlayer') : t('postRole.phone.moreDetailCoach')}</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-ink-3" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
  const phoneDetail = (
    <div data-testid="post-role-phone-detail">
      <Section label={t('postRole.form.title')} mark={markFor('title')} trailing={<Muted>{t('postRole.form.optional')}</Muted>} hint={t('postRole.form.titleHint', { max: TITLE_MAX })}>
        <input
          value={draft.title}
          onChange={(e) => set('title', e.target.value.slice(0, TITLE_MAX))}
          placeholder={isPlayer ? t('postRole.form.titlePlaceholderPlayer') : t('postRole.form.titlePlaceholderCoach')}
          aria-label={t('postRole.form.title')}
          maxLength={TITLE_MAX}
          className="h-12 w-full rounded-[12px] bg-surface-grouped px-4 text-[17px] text-ink-1 placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-hockia-primary/30"
        />
      </Section>
      <Section label={t('postRole.form.level')} mark={markFor('level')} trailing={<Muted>{t('postRole.form.optional')}</Muted>} hint={levelHint(draft.type)}>
        <Chips large label={t('postRole.form.level')} values={draft.level ? [draft.level] : []} options={LEVELS} onToggle={(v) => set('level', draft.level === v ? null : v as typeof draft.level)} />
      </Section>
      {isPlayer && (
        <Section label={t('postRole.form.skills')} mark={markFor('skills')} trailing={<Muted>{t('postRole.form.optional')}</Muted>} hint={t('postRole.form.skillsHint')}>
          <Chips large label={t('postRole.form.skills')} values={draft.skills} options={skillsFor(draft.position)} onToggle={(v) => toggleIn('skills', v)} />
        </Section>
      )}
      {coverSection}
    </div>
  )
  const phoneStep2 = (
    <div data-testid="post-role-phone-step2">
      <div className="px-5 pt-4">
        <button type="button" onClick={() => { setWhereText(whereTyped); setWhereOpen(true) }} className="flex min-h-[64px] w-full items-center gap-3 rounded-[16px] border border-line px-4 py-3 text-left" data-testid="post-role-where">
          <span className="min-w-0 flex-1">
            <span className="block text-caption text-ink-2">{t('postRole.form.where')}</span>
            <span className={cn('block truncate text-[17px]', whereLine ? 'text-ink-1' : 'text-ink-3')}>{whereShown}</span>
          </span>
          <span className="shrink-0 text-secondary font-semibold text-brand-primary">{t('postRole.phone.change')}</span>
        </button>
        {whereHint && <p className="mt-2 text-[13px] leading-[17px] text-ink-3" data-testid="post-role-where-hint">{whereHint}</p>}
      </div>
      <Section label={t('postRole.form.when')} mark={markFor('startDate', 'duration')}>
        <div className="grid grid-cols-2 gap-3">
          <label className="relative block min-h-[60px] rounded-[16px] border border-line px-4 py-2.5">
            <span className="block text-caption text-ink-2">{t('postRole.phone.starts')}</span>
            {/* "Immediately" is a real value (step 3 says it), so it reads in ink; only "Choose" is a placeholder. */}
            <span className="block truncate text-[17px] text-ink-1" data-testid="post-role-starts">{startLabel(draft.startDate) ?? t('postRole.form.immediately')}</span>
            <input type="date" aria-label={t('postRole.form.startDate')} value={draft.startDate ?? ''} onChange={(e) => set('startDate', e.target.value || null)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
          </label>
          <label className="relative block min-h-[60px] rounded-[16px] border border-line px-4 py-2.5">
            <span className="block text-caption text-ink-2">{t('postRole.form.length')}</span>
            <span className={cn('block truncate text-[17px]', draft.duration ? 'text-ink-1' : 'text-ink-3')}>{draft.duration ? durationLabel(draft.duration) : t('postRole.form.choose')}</span>
            <select aria-label={t('postRole.form.length')} value={draft.duration ?? ''} onChange={(e) => set('duration', e.target.value || null)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
              <option value="">{t('postRole.form.notSet')}</option>
              {(draft.duration && !DURATION_OPTIONS.includes(draft.duration) ? [draft.duration, ...DURATION_OPTIONS] : DURATION_OPTIONS).map((o) => <option key={o} value={o}>{durationLabel(o)}</option>)}
            </select>
          </label>
        </div>
      </Section>
      <Section label={t('postRole.form.pay')} mark={markFor('pay')} trailing={<Muted>{t('postRole.form.optional')}</Muted>}>
        <Segments label={t('postRole.form.pay')} value={draft.pay} options={PAY_OPTIONS} onChange={(v) => set('pay', draft.pay === v ? null : v)} />
      </Section>
      <Section label={t('postRole.phone.included')} mark={markFor('benefits')} trailing={<Muted>{t('postRole.form.optional')}</Muted>}>
        <Chips large label={t('postRole.phone.included')} values={draft.benefits} options={PACKAGE_KEYS.map((k) => ({ value: k, label: BENEFIT_TILES[k].label }))} onToggle={(v) => toggleIn('benefits', v)} />
      </Section>
      <Section label={t('postRole.form.passportOrVisa')} mark={markFor('euPassport', 'visaOk')}>
        <PassportAnswerField label={t('postRole.form.passportOrVisa')} value={passportAnswer(draft)} onChange={setPassportAnswer} name="passport-answer-phone" />
      </Section>
    </div>
  )
  // "What is a must?": only criteria that have a value, position on by default (exports 30).
  const mustChips: { key: string; label: string; on: boolean; toggle: () => void }[] = isPlayer ? [
    draft.position ? { key: 'position', label: positionLabel(draft.position) ?? t('postRole.form.position'), on: draft.positionRequired, toggle: () => set('positionRequired', !draft.positionRequired) } : null,
    draft.skills.length > 0 ? { key: 'skills', label: t('postRole.phone.chipSkills'), on: draft.skillsRequired, toggle: () => set('skillsRequired', !draft.skillsRequired) } : null,
    draft.level ? { key: 'level', label: t('postRole.phone.chipLevel'), on: draft.levelRequired, toggle: () => set('levelRequired', !draft.levelRequired) } : null,
    draft.pay ? { key: 'pay', label: t('postRole.phone.chipPay'), on: draft.payRequired, toggle: () => set('payRequired', !draft.payRequired) } : null,
    draft.city ? { key: 'location', label: t('postRole.phone.chipLocation'), on: draft.locationRequired, toggle: () => set('locationRequired', !draft.locationRequired) } : null,
    draft.startDate ? { key: 'start', label: t('postRole.phone.chipStart'), on: draft.availabilityRequired, toggle: () => set('availabilityRequired', !draft.availabilityRequired) } : null,
  ].filter((c): c is { key: string; label: string; on: boolean; toggle: () => void } => c !== null) : []
  const mustMissing = isPlayer ? [
    draft.pay ? null : t('postRole.phone.mustPay'),
    draft.level ? null : t('postRole.phone.mustLevel'),
    draft.skills.length > 0 ? null : t('postRole.phone.mustSkills'),
  ].filter((x): x is string => x !== null) : []
  const listOr = (items: string[]) => new Intl.ListFormat(currentLanguage(), { style: 'long', type: 'disjunction' }).format(items)
  const whenLine = (() => {
    const starts = draft.startDate ? t('postRole.phone.startsOn', { date: startLabel(draft.startDate) }) : t('postRole.phone.startsNow')
    return draft.duration ? `${starts}, ${durationLabel(draft.duration).toLocaleLowerCase(currentLanguage())}` : starts
  })()
  const summaryLines = [
    [whereLine, whenLine].filter(Boolean).map((x) => `${x}.`).join(' '),
    // Pay and the passport answer too: the same facts the other check screen shows (design, 2026-12-31).
    offerPackageLine(draft),
    passportLine(draft),
  ].filter((x): x is string => Boolean(x))
  const phoneStep3 = (
    <div data-testid="post-role-phone-step3">
      <div className="px-5 pt-4">
        <div className="rounded-[16px] border border-line px-4 py-3" data-testid="post-role-summary">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[17px] font-semibold leading-[22px] text-ink-1">{previewTitle}</h2>
            {previewPill && <span className={cn('inline-flex h-7 items-center rounded-full px-3 text-[13px] font-semibold', previewPill.className)}>{previewPill.label}</span>}
          </div>
          {summaryLines.map((line, i) => <p key={i} className="mt-1 text-secondary text-ink-2">{line}</p>)}
        </div>
      </div>
      {isPlayer && mustChips.length > 0 && (
        <section className="px-5 pt-5" data-testid="post-role-must">
          <h2 className="mb-2 text-body font-semibold text-ink-1">{t('postRole.phone.mustTitle')}</h2>
          <div role="group" aria-label={t('postRole.phone.mustTitle')} className="flex flex-wrap gap-2">
            {mustChips.map((c) => (
              <button key={c.key} type="button" aria-pressed={c.on} onClick={c.toggle} className={cn('flex h-11 items-center gap-1.5 rounded-full px-3.5 text-[15px]', chipTone(c.on), c.on && 'font-medium')} data-testid={`must-${c.key}`}>
                {c.on && <Check className="h-4 w-4" strokeWidth={2.2} />}
                {c.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[13px] leading-[17px] text-ink-3">
            {t('postRole.phone.mustNote')}{mustMissing.length > 0 ? ` ${t('postRole.phone.mustAdd', { items: listOr(mustMissing) })}` : ''}
          </p>
        </section>
      )}
      <Section label={t('postRole.form.about')} mark={markFor('description')} trailing={<Muted>{t('postRole.form.optional')}</Muted>}>
        <div className="rounded-[16px] border border-line px-4 py-3">
          <AutoGrowTextarea
            value={draft.description}
            readOnly={drafting}
            aria-busy={drafting}
            onChange={(e) => set('description', e.target.value.slice(0, DESCRIPTION_MAX))}
            placeholder={t('postRole.phone.aboutPlaceholder')}
            aria-label={t('postRole.form.about')}
            minRows={2}
            className="w-full resize-none bg-transparent text-[16px] leading-[22px] text-ink-1 placeholder:text-ink-3 focus:outline-none"
          />
          <AboutAiControls {...aboutAi} className="-mb-1" sparkle testId="post-role-draft-ai" />
        </div>
      </Section>
    </div>
  )


  return (
    <div className="flex h-app-screen flex-col bg-white pt-[env(safe-area-inset-top)] lg:h-auto lg:min-h-screen lg:bg-surface-subtle lg:pt-0" data-testid="post-role-screen">
      {isDesktop && <Header />}
      <header className="shrink-0 lg:hidden">
        <div className="grid h-11 grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 px-4">
          <button type="button" onClick={back} className="flex h-11 items-center gap-0.5 justify-self-start whitespace-nowrap text-body text-hockia-primary" aria-label={copy.back ? t('postRole.backTo', { step: copy.back }) : t('postRole.cancel')}>
            {copy.back && <BackGlyph className="-ml-1.5 h-6 w-6" strokeWidth={2} />}
            {/* "Back", not the step name: "The opportunity" ran into the centred title on iPhone. */}
            {copy.back ? (ANDROID_CHROME ? null : t('postRole.back')) : t('postRole.cancel')}
          </button>
          {aiCheck ? (
            <span className="pointer-events-none flex min-w-0 flex-col items-center text-center" data-testid="post-role-ai-header">
              {/* One line each: with large text at 360 the title wrapped over Cancel and the progress bar. */}
              <span className="max-w-full truncate text-body font-semibold leading-[21px] text-ink-1">{t('postRole.checkTitle')}</span>
              <span className="max-w-full truncate text-caption text-ink-3">{aiMode ? t('postRole.aiBadge') : t('postRole.againBadge')}</span>
            </span>
          ) : (
            // One line between the side buttons: "Nueva oportunidad" wrapped at 320 px; a step smaller below 360 px.
            <span className="pointer-events-none min-w-0 truncate whitespace-nowrap text-center text-body font-semibold text-ink-1 max-[359px]:text-[15px]">{editing ? t('postRole.editTitle') : t('postRole.newTitle')}</span>
          )}
          {editing ? <span aria-hidden="true" /> : phone ? (
            // Hockia AI on the form (slice 5, export 2; design 2026-12-12): the mascot in the right slot, no unread dot.
            <HockiaAiButton onClick={() => showAi('header')} hasSuggestion={false} className="-mr-1.5 justify-self-end" testId="post-role-hockia-ai" />
          ) : (
            <button type="button" onClick={() => void saveDraft()} disabled={!loaded || saving !== null} aria-label={t('postRole.saveDraft')} className="flex h-11 items-center justify-self-end whitespace-nowrap text-body text-hockia-primary disabled:opacity-40">
              {/* The short label: "Guardar borrador" ran into the centred title at 393 px. */}
              {saving === 'draft' ? t('postRole.saving') : t('postRole.saveDraftShort')}
            </button>
          )}
        </div>
        <div className="flex gap-1.5 px-5 pb-1 pt-1" aria-hidden="true">
          {[1, 2, 3].map((n) => <span key={n} className={cn('h-[3px] flex-1 rounded-full', n <= step ? 'bg-hockia-primary' : 'bg-line')} />)}
        </div>
        {/* "Saved" sits under the progress bar since the right slot holds Hockia AI (design 2026-12-12). */}
        {!editing && phone && (
          <div className="flex h-5 items-center justify-end px-5">
            {saveState === 'failed' ? (
              <button type="button" onClick={() => { failedSnapshot.current = null; void autoSave() }} aria-label={t('postRole.phone.autosaveRetry')} className="relative text-caption text-status-danger before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']" data-testid="post-role-save-state" data-state="failed">
                {t('postRole.phone.autosaveFailed')}
              </button>
            ) : (
              <span role="status" aria-live="polite" className="text-caption text-ink-2" data-testid="post-role-save-state" data-state={saveState}>
                {saveState === 'saving' ? t('postRole.phone.autosaving') : saveState === 'saved' ? t('postRole.phone.autosaved') : null}
              </span>
            )}
          </div>
        )}
      </header>

      {isDesktop && (
        <div className="mx-auto w-full max-w-[1376px] px-12 pt-under-header-lg" data-testid="post-role-desktop-head">
          <div className="flex items-end gap-4 pt-8">
            <div className="min-w-0 flex-1">
              <p className="font-display text-[12px] font-bold uppercase leading-[1.2] tracking-[0.12em] text-brand-text">
                {aiCheck ? (aiMode ? t('postRole.aiBadge') : t('postRole.againBadge')) : t('postRole.stepOf', { step })}
              </p>
              <h1 className="mt-1 font-display text-[40px] font-bold leading-[1.1] tracking-[-0.035em] text-ink-1">
                {aiCheck ? t('postRole.checkTitle') : t('postRole.desktopTitle', { title: editing ? t('postRole.editTitle') : t('postRole.newTitle'), part: copy.part })}
              </h1>
            </div>
            {!editing && (
              <button type="button" onClick={() => void saveDraft()} disabled={!loaded || saving !== null} className="flex h-11 shrink-0 items-center px-1 text-[14px] font-semibold text-brand-text disabled:opacity-40">
                {saving === 'draft' ? t('postRole.saving') : t('postRole.saveDraft')}
              </button>
            )}
          </div>
          <div className="mt-6 flex gap-2" aria-hidden="true">
            {[1, 2, 3].map((n) => <span key={n} className={cn('h-1 flex-1 rounded-[2px]', n <= step ? 'bg-hockia-primary' : 'bg-line')} />)}
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:mx-auto lg:grid lg:w-full lg:max-w-[1376px] lg:flex-none lg:grid-cols-[minmax(0,1fr)_416px] lg:items-start lg:gap-6 lg:px-12 lg:pb-16 lg:pt-6">
      <div className="flex min-h-0 flex-1 flex-col lg:rounded-[24px] lg:bg-white lg:px-1 lg:pb-5 lg:pt-1 lg:ring-1 lg:ring-inset lg:ring-line">
      {/* data-keyboard-scroller: the keyboard's room goes to the end of this scroller (globals.css, fault 93). */}
      <div ref={scrollRef} data-keyboard-scroller className="relative flex-1 overflow-y-auto pb-6 lg:flex-none lg:overflow-visible lg:pb-0">
        {aiCheck ? (
          <div className="flex items-center px-5 pt-3 text-ink-3 lg:hidden">
            <span className="flex-1 text-micro font-semibold uppercase tracking-[0.44px]">{t('postRole.preview.label')}</span>
            <span className="text-caption">{t('postRole.preview.live')}</span>
          </div>
        ) : (
          <div className="px-5 pt-4 lg:pt-5">
            <h1 className="text-title-xl text-ink-1 lg:hidden">{copy.title}</h1>
            {copy.title !== copy.part && <h2 className="hidden font-display text-[24px] font-bold leading-[1.2] text-ink-1 lg:block">{copy.title}</h2>}
            {!phone && <p className="mt-1 text-secondary text-ink-2 lg:hidden">{copy.sub}</p>}
          </div>
        )}

        {fillBanner}
        {step === 1 && phone && !detailOpen && phoneStep1}
        {step === 1 && phone && detailOpen && phoneDetail}
        {step === 2 && phone && phoneStep2}
        {step === 3 && phone && !aiCheck && phoneStep3}
        {step === 1 && !phone && (
          <>
            {coverSection}
            <div className="px-5 pt-5">
              <Segments label={t('postRole.form.type')} value={draft.type} options={[{ value: 'player', label: t('postRole.form.typePlayer') }, { value: 'coach', label: t('postRole.form.typeCoach') }]} onChange={(v) => { touched.current = true; setProblem(null); setDraft((d) => switchRoleType(d, v)) }} />
            </div>
            <Section
              label={isPlayer ? t('postRole.form.position') : t('postRole.form.role')}
              trailing={isPlayer ? <HardnessPill label={t('postRole.form.position')} on={draft.positionRequired} onToggle={() => set('positionRequired', !draft.positionRequired)} /> : undefined}
              hint={isPlayer ? (draft.positionRequired ? t('postRole.form.positionMust') : t('postRole.form.positionNice')) : undefined}
            >
              {isPlayer ? (
                <Segments label={t('postRole.form.position')} value={draft.position} options={PLAYER_POSITIONS} onChange={(v) => { touched.current = true; setDraft((d) => ({ ...d, position: v, skills: v === 'goalkeeper' ? d.skills : d.skills.filter((x) => x !== 'sweeper_keeper') })) }} />
              ) : (
                <Chips label={t('postRole.form.role')} values={draft.position ? [draft.position] : []} options={COACH_POSITIONS} onToggle={(v) => set('position', v as PostRoleDraft['position'])} />
              )}
            </Section>
            <Section label={t('postRole.form.team')} trailing={<span className="flex items-center gap-1 text-[13px] text-ink-3"><Lock className="h-3.5 w-3.5" strokeWidth={2} /> {t('postRole.form.alwaysRequired')}</span>} hint={isPlayer ? t('postRole.form.teamHint') : coachTeamHint()}>
              <TeamChips label={t('postRole.form.team')} value={draft.gender} options={teamsFor(draft.type)} onChange={(v) => set('gender', v)} />
            </Section>
            <Section label={t('postRole.form.title')} trailing={<Muted>{t('postRole.form.optional')}</Muted>} hint={t('postRole.form.titleHint', { max: TITLE_MAX })}>
              <input
                value={draft.title}
                onChange={(e) => set('title', e.target.value.slice(0, TITLE_MAX))}
                placeholder={isPlayer ? t('postRole.form.titlePlaceholderPlayer') : t('postRole.form.titlePlaceholderCoach')}
                aria-label={t('postRole.form.title')}
                maxLength={TITLE_MAX}
                className="h-12 w-full rounded-[12px] bg-surface-grouped px-4 text-[17px] text-ink-1 placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-hockia-primary/30"
              />
            </Section>
            {isCoachPublisher && (
              <Section label={t('postRole.form.onBehalf')} trailing={<Muted>{t('postRole.form.optional')}</Muted>} hint={t('postRole.form.onBehalfHint')}>
                <input
                  value={draft.organizationName}
                  onChange={(e) => set('organizationName', e.target.value.slice(0, 120))}
                  placeholder={t('postRole.form.onBehalfPlaceholder')}
                  aria-label={t('postRole.form.onBehalf')}
                  autoCapitalize="words"
                  className="h-12 w-full rounded-[12px] bg-surface-grouped px-4 text-[17px] text-ink-1 placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-hockia-primary/30"
                  data-testid="post-role-organization"
                />
              </Section>
            )}
            <Section
              label={t('postRole.form.level')}
              trailing={isPlayer ? <HardnessPill label={t('postRole.form.level')} on={draft.levelRequired} onToggle={() => set('levelRequired', !draft.levelRequired)} /> : <Muted>{t('postRole.form.optional')}</Muted>}
              hint={levelHint(draft.type)}
            >
              <Chips large label={t('postRole.form.level')} values={draft.level ? [draft.level] : []} options={LEVELS} onToggle={(v) => set('level', draft.level === v ? null : v as typeof draft.level)} />
            </Section>
            {isPlayer && (
              <Section label={t('postRole.form.skills')} trailing={<HardnessPill label={t('postRole.form.skills')} on={draft.skillsRequired} onToggle={() => set('skillsRequired', !draft.skillsRequired)} />} hint={t('postRole.form.skillsHint')}>
                <Chips label={t('postRole.form.skills')} values={draft.skills} options={skillsFor(draft.position)} onToggle={(v) => toggleIn('skills', v)} />
              </Section>
            )}
          </>
        )}

        {step === 2 && !phone && (
          <>
            <Section
              label={t('postRole.form.when')}
              trailing={isPlayer ? <HardnessPill label={t('postRole.form.when')} on={draft.availabilityRequired} onToggle={() => set('availabilityRequired', !draft.availabilityRequired)} /> : <Muted>{t('postRole.form.optional')}</Muted>}
              hint={offerStepCopy(draft.type).when}
            >
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1.5 block text-secondary text-ink-2">{t('postRole.form.start')}</span>
                  <span className="relative flex h-12 items-center gap-2 rounded-[12px] bg-surface-grouped px-3.5">
                    <Calendar className="h-[18px] w-[18px] shrink-0 text-ink-2" strokeWidth={1.8} />
                    <span className={cn('flex-1 truncate text-[17px]', draft.startDate ? 'text-ink-1' : 'text-ink-3')}>{startLabel(draft.startDate) ?? t('postRole.form.immediately')}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={2} />
                    <input type="date" aria-label={t('postRole.form.startDate')} value={draft.startDate ?? ''} onChange={(e) => set('startDate', e.target.value || null)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
                  </span>
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-secondary text-ink-2">{t('postRole.form.length')}</span>
                  <span className="relative flex h-12 items-center gap-2 rounded-[12px] bg-surface-grouped px-3.5">
                    <span className={cn('flex-1 truncate text-[17px]', draft.duration ? 'text-ink-1' : 'text-ink-3')}>{draft.duration ? durationLabel(draft.duration) : t('postRole.form.choose')}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={2} />
                    <select aria-label={t('postRole.form.length')} value={draft.duration ?? ''} onChange={(e) => set('duration', e.target.value || null)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                      <option value="">{t('postRole.form.notSet')}</option>
                      {(draft.duration && !DURATION_OPTIONS.includes(draft.duration) ? [draft.duration, ...DURATION_OPTIONS] : DURATION_OPTIONS).map((o) => <option key={o} value={o}>{durationLabel(o)}</option>)}
                    </select>
                  </span>
                </label>
              </div>
            </Section>
            <Section
              label={t('postRole.form.where')}
              trailing={isPlayer ? <HardnessPill label={t('postRole.form.where')} on={draft.locationRequired} onToggle={() => set('locationRequired', !draft.locationRequired)} /> : undefined}
              hint={whereHint}
            >
              <button type="button" onClick={() => { setWhereText(whereTyped); setWhereOpen(true) }} className="flex h-12 w-full items-center gap-2.5 rounded-[12px] bg-surface-grouped px-3.5 text-left">
                <MapPin className="h-[18px] w-[18px] shrink-0 text-ink-2" strokeWidth={1.8} />
                <span className={cn('flex-1 truncate text-[17px]', whereLine ? 'text-ink-1' : 'text-ink-3')}>{whereShown}</span>
              </button>
            </Section>
            <Section label={t('postRole.form.pay')} trailing={isPlayer ? <HardnessPill label={t('postRole.form.pay')} on={draft.payRequired} onToggle={() => set('payRequired', !draft.payRequired)} /> : <Muted>{t('postRole.form.optional')}</Muted>}>
              <Segments label={t('postRole.form.pay')} value={draft.pay} options={PAY_OPTIONS} onChange={(v) => set('pay', draft.pay === v ? null : v)} />
            </Section>
            <Section label={t('postRole.form.package')} trailing={<Muted>{t('postRole.form.optional')}</Muted>} hint={offerStepCopy(draft.type).package}>
              <div className="grid grid-cols-2 gap-2.5" role="group" aria-label={t('postRole.form.package')}>
                {PACKAGE_KEYS.map((k) => {
                  const tile = BENEFIT_TILES[k]
                  const on = draft.benefits.includes(k)
                  const Icon = tile.icon
                  return (
                    <button key={k} type="button" aria-pressed={on} onClick={() => toggleIn('benefits', k)} className={cn('flex h-[52px] items-center gap-2 rounded-[12px] border px-2.5 text-left', on ? 'border-[1.5px] border-hockia-primary bg-hockia-soft/40' : 'border-line bg-white')}>
                      <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px]', tile.tileClass)}><Icon className="h-[15px] w-[15px]" strokeWidth={2} /></span>
                      <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-ink-1">{tile.label}</span>
                      <span className={cn('flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full', on ? 'bg-hockia-primary text-white' : 'border-[1.5px] border-ink-4')}>
                        {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                      </span>
                    </button>
                  )
                })}
              </div>
            </Section>
            <Section label={t('postRole.form.passportOrVisa')} mark={markFor('euPassport', 'visaOk')}>
              <PassportAnswerField label={t('postRole.form.passportOrVisa')} value={passportAnswer(draft)} onChange={setPassportAnswer} name="passport-answer-desktop" />
            </Section>
          </>
        )}

        {step === 3 && profile && (!phone || aiCheck) && (
          <>
            <div className="px-5 pt-5 lg:hidden" aria-label={t('postRole.preview.label')} data-testid="post-role-preview">
              <div className="pointer-events-none">
                {previewCard}
              </div>
            </div>
            {aiCheck && (
              <div className="flex flex-col gap-2 px-5 pt-2" data-testid="post-role-ai-summary">
                {aiMode ? (
                  <div className="flex items-center gap-2.5 rounded-[16px] bg-brand-soft px-3.5 py-3">
                    <MascotAvatar size={32} />
                    <p className="min-w-0 flex-1 text-secondary leading-[18px] text-ink-1">{t('postRole.check.aiNote')}</p>
                  </div>
                ) : (
                  <p className="rounded-[16px] bg-surface-subtle px-3.5 py-3 text-secondary leading-[18px] text-ink-1" data-testid="post-again-note">{t('postRole.check.againNote')}</p>
                )}
                {checkSummary(draft, { fromClub, fromLocation: isCoachPublisher }).map((sec) => (
                  <div key={sec.key} className="flex flex-col gap-1 rounded-[16px] bg-surface-subtle px-4 py-3" data-testid={`ai-summary-${sec.key}`}>
                    <div className="flex items-center">
                      <span className="flex-1 text-caption font-semibold uppercase tracking-[0.48px] text-ink-2">{sec.label}</span>
                      <button
                        type="button"
                        onClick={() => { setProblem(null); if (sec.key === 'role' || sec.key === 'who') setStep(1); else if (sec.key === 'offer') setStep(2); else if (sec.key === 'where') { setWhereText(''); setWhereOpen(true) } else setAboutOpen((v) => !v) }}
                        className="-my-2 flex min-h-11 items-center pl-3 text-[14px] font-semibold text-brand-primary"
                        aria-label={sec.key === 'about' && aboutOpen ? t('postRole.check.doneAria', { section: sec.label.toLowerCase() }) : t('postRole.check.editAria', { section: sec.label.toLowerCase() })}
                      >
                        {sec.key === 'about' && aboutOpen ? t('postRole.check.done') : t('postRole.check.edit')}
                      </button>
                    </div>
                    {sec.key === 'about' && aboutOpen ? null : sec.lines.map((line, i) => (
                      <p key={i} className={cn('text-body', sec.secondaryFrom !== undefined && i >= sec.secondaryFrom ? 'text-ink-2' : 'text-ink-1', sec.key === 'about' && 'whitespace-pre-line')}>{line}</p>
                    ))}
                    {sec.key === 'about' && !aboutOpen && switchable && <OwnTextLink shown={texts.shown} onSwitch={showOther} className="-mb-2" />}
                    {sec.note && <p className="text-secondary text-ink-2" data-testid="ai-summary-who-note">{sec.note}</p>}
                    {sec.neededMissing.length > 0 && <p className="text-secondary font-semibold text-status-warning">{t('postRole.check.needed', { items: sec.neededMissing.join(', ') })}</p>}
                    {sec.optionalMissing.length > 0 && !(sec.key === 'about' && aboutOpen) && <p className="text-secondary text-ink-3">{t('postRole.check.optionalMissing', { items: sec.optionalMissing.join(', ') })}</p>}
                  </div>
                ))}
              </div>
            )}
            {(!aiCheck || aboutOpen) && (
            <Section label={t('postRole.form.about')} trailing={<Muted>{t('postRole.form.optional')}</Muted>}>
              <AutoGrowTextarea
                value={draft.description}
                readOnly={drafting}
                aria-busy={drafting}
                onChange={(e) => set('description', e.target.value.slice(0, DESCRIPTION_MAX))}
                placeholder={t('postRole.form.aboutPlaceholder')}
                aria-label={t('postRole.form.about')}
                minRows={4}
                className="w-full resize-none rounded-[12px] bg-surface-grouped px-4 py-3 text-[16px] leading-[22px] text-ink-1 placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-hockia-primary/30"
              />
              <div ref={aboutRowRef}><AboutAiControls {...aboutAi} className="mt-1" sparkle /></div>
            </Section>
            )}
            {!aiCheck && (
            <section className="px-5 pt-3">
              <div className="rounded-[16px] border border-line p-4" data-testid="post-role-checklist">
                <h2 className="text-body font-semibold text-ink-1">{checkStepCopy(draft.type).checklistTitle}</h2>
                <ul className="mt-2 space-y-2">
                  {roleChecklist(draft).map((c) => (
                    <li key={c.key} className="flex items-center gap-2.5 text-[15px] text-ink-1">
                      <span className={cn('flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full', c.ok ? 'bg-positive-soft text-positive' : 'border-[1.5px] border-line')}>
                        {c.ok && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                      </span>
                      <span className={c.ok ? 'text-ink-1' : 'text-ink-2'}>{c.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="mt-3 text-[13px] leading-[17px] text-ink-3" data-testid="post-role-footnote">{hardnessFootnote(draft)}</p>
            </section>
            )}
          </>
        )}
      </div>

      {/* data-keyboard-rider: the bar rides on the keyboard, unless the keyboard is up for the scroller above or a sheet (globals.css). */}
      <div data-keyboard-rider className="shrink-0 border-t border-line bg-white px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-2.5 lg:flex lg:items-center lg:justify-end lg:gap-3 lg:border-t-0 lg:px-5 lg:pb-0 lg:pt-5">
        {problem && <p role="alert" className="pb-2 text-center text-secondary text-status-danger lg:mr-auto lg:pb-0 lg:text-left">{problem}</p>}
        {aiCheck && aiMode && phone && !editing && (openQuestion ? (
          <AiQuestionCard
            question={openQuestion}
            index={(questions ?? []).indexOf(openQuestion)}
            total={(questions ?? []).length}
            onChip={(v) => { touched.current = true; setProblem(null); setDraft((d) => answerRole(d, openQuestion.key, v)); answered(openQuestion.key, 'chip') }}
            onTyped={async (text) => { const key = openQuestion.key; const res = await revise(answerInstruction(openQuestion.text, text), (cur, ai) => takeRoleAnswer(cur, key, ai)); if (res === 'done') answered(key, 'typed'); return res }}
            onSkip={() => answered(openQuestion.key, 'skip')}
          />
        ) : (
          <>
            <UndoLine show={undoShown} onUndo={undoChange} />
            <ReviseBar onRevise={(i) => revise(i).then((r): ReviseResult => (r === 'unusable' ? 'failed' : r))} testId="post-role-revise" />
          </>
        ))}
        {isDesktop && (
          <button type="button" onClick={back} className={buttonClassName({ variant: 'secondary', size: 'large', radius: 'rounded-full' })}>
            {copy.back ? t('postRole.back') : t('postRole.cancel')}
          </button>
        )}
        <button type="button" onClick={next} onPointerDown={lastStepGuard.pressBegan} disabled={!loaded || saving !== null || drafting} className="flex h-[50px] w-full items-center justify-center rounded-full bg-hockia-primary text-body font-semibold text-white active:opacity-90 disabled:opacity-60 lg:h-[52px] lg:w-auto lg:px-6 lg:shadow-glow-brand">
          {step === 3
            ? (editing ? (saving === 'post' ? t('postRole.saving') : t('postRole.saveChanges')) : (saving === 'post' ? t('postRole.posting') : t('postRole.post')))
            : detailOpen ? t('postRole.phone.done') : t('postRole.continue')}
        </button>
      </div>
      </div>

      {isDesktop && profile && (
        <aside className="sticky top-24 rounded-[24px] bg-white p-6 ring-1 ring-inset ring-line" aria-label={t('postRole.preview.label')} data-testid="post-role-desktop-preview">
          <p className="text-[14px] font-medium leading-[1.3] text-ink-1">{isPlayer ? t('postRole.preview.howPlayers') : t('postRole.preview.howCoaches')}</p>
          <div className="pointer-events-none mt-3">
            {previewCard}
          </div>
        </aside>
      )}
      </div>

      <BottomSheet open={whereOpen} onClose={() => setWhereOpen(false)} ariaLabel={t('postRole.form.where')}>
        <div className="px-5 pb-[max(env(safe-area-inset-bottom),1rem)] pt-2">
          <h2 className="pb-3 text-body font-semibold text-ink-1">{t('postRole.whereTitle')}</h2>
          <LocationAutocomplete
            value={whereText}
            onChange={setWhereText}
            isSelected={false}
            placeholder={t('postRole.wherePlaceholder')}
            onLocationSelect={(loc: LocationSelection) => {
              const country = loc.countryId ? getCountryById(loc.countryId) : null
              touched.current = true
              // A city never keeps the country of the place it replaced: with no country resolved the place stays incomplete and publishing asks for it.
              whereTouched.current = true
              setDraft((d) => ({ ...d, city: loc.city, country: country?.name ?? '' }))
              setWhereOpen(false)
            }}
            onLocationClear={() => undefined}
          />
        </div>
      </BottomSheet>

      <ConfirmSheet
        open={confirmCancel && editing}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => navigate(rolesHome)}
        title={t('postRole.discard.title')}
        message={t('postRole.discard.body')}
        confirmLabel={t('postRole.discard.confirm')}
        cancelLabel={t('postRole.discard.keep')}
        initialFocus="panel"
        testId="discard-role-changes"
      />

      <BottomSheet open={confirmCancel && !editing} onClose={() => setConfirmCancel(false)} ariaLabel={t('postRole.saveAsDraft.title')}>
        <div className="px-5 pb-[max(env(safe-area-inset-bottom),1rem)] pt-2">
          <h2 className="text-[20px] font-bold text-ink-1">{t('postRole.saveAsDraft.title')}</h2>
          <p className="mt-1 text-row text-ink-2">{t('postRole.saveAsDraft.body')}</p>
          <div className="mt-4 flex flex-col gap-2.5">
            <button type="button" onClick={() => { setConfirmCancel(false); void saveDraft() }} className="flex h-[50px] items-center justify-center rounded-full bg-hockia-primary text-body font-semibold text-white">{t('postRole.saveDraft')}</button>
            <button type="button" onClick={() => { setConfirmCancel(false); navigate(rolesHome) }} className="flex h-[50px] items-center justify-center rounded-full bg-surface-grouped text-body font-semibold text-status-danger">{t('postRole.discard.confirm')}</button>
            <button type="button" onClick={() => setConfirmCancel(false)} className="flex h-11 items-center justify-center text-body text-ink-2">{t('postRole.discard.keep')}</button>
          </div>
        </div>
      </BottomSheet>
    </div>
  )
}
