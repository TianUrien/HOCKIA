import { ensureAiConsent } from '@/lib/aiConsent'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { Check, FileText, Image as ImageIcon, Link2, Loader2, X } from 'lucide-react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { useAuthStore } from '@/lib/auth'
import { useToastStore } from '@/lib/toast'
import { trackDbEvent } from '@/lib/trackDbEvent'
import { positionLabel } from '@/lib/identity'
import { cn } from '@/lib/utils'
import {
  LINKS_MAX, PHOTOS_MAX, TEXT_MAX, builderErrorCopy, cvProblem, draftItemCount, linksInText, photoProblem, readForProfile, saveProfileDraft, stillMissing,
  type BuilderAttachments, type CareerDraft, type MissingItem, type ProfileDraft,
} from '@/lib/profileBuilder'
import { profileSavedSummary, recordAiAction } from '@/lib/aiChats'
import { isEuCountryCode } from '@/hooks/useCountries'
import { MascotAvatar } from './mascot'
import { useHockiaAiSheet } from './hockiaAiSheetStore'
import { useHockiaAiT } from '@/i18n/ns/hockiaAi'
import { intlLocale, isEnglish } from '@/i18n/format'

/**
 * "Fill my profile for me" (handoff P0–P3): the member writes their career in
 * their own words and attaches a CV, photos and links; Hockia AI reads them
 * and shows ONE review card. Every item can be removed or edited; nothing is
 * saved until "Save all to my profile". Rulings 2026-10-18 (players and
 * coaches; passports fill empty slots only; no under-18 date of birth from
 * the chat; never identity documents).
 */
type Phase = 'intro' | 'reading' | 'review' | 'saving' | 'saved' | 'error'

const SOCIAL_LABEL: Record<string, string> = { instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', twitter: 'X', linkedin: 'LinkedIn' }
/** saveProfileDraft's part tokens → catalog keys. */
/**
 * A local preview of a photo the member picked: always a blob: URL made by
 * the browser, never text from the file (its name or contents), so nothing
 * from the file can reach the src attribute as markup.
 */
function previewUrl(file: File): string {
  const u = URL.createObjectURL(file)
  return /^blob:/.test(u) ? u : ''
}
/** "Italy", "Italy and Spain", "Italy, Spain and Peru" in the member's language. */
function listOf(names: string[]): string {
  try { return new Intl.ListFormat(isEnglish() ? 'en-GB' : intlLocale(), { style: 'long', type: 'conjunction' }).format(names) } catch { return names.join(', ') }
}
const FAILED_PART_KEYS = { career: 'builder.failedCareer', profile: 'builder.failedProfile', 'date of birth': 'builder.failedDob', photos: 'builder.failedPhotos' } as const
const EMPTY: BuilderAttachments = { cv: null, photos: [], links: [] }

type ReadingKey = 'builder.readingCvPhotos' | 'builder.readingCvOnly' | 'builder.readingPhotos' | 'builder.readingOther'
/** The reading caption names what is being read (export 34). */
function readingCaptionKey(a: BuilderAttachments): ReadingKey {
  if (a.cv && a.photos.length) return 'builder.readingCvPhotos'
  if (a.cv) return 'builder.readingCvOnly'
  if (a.photos.length) return 'builder.readingPhotos'
  return 'builder.readingOther'
}
type SourceKey = 'builder.fromCvPhotos' | 'builder.fromCv' | 'builder.fromPhotos' | 'builder.fromWords' | 'builder.fromSent'
/** "Read by Hockia AI from your CV and photos" (export 12), from what was actually sent. */
function sourceChipKey(sent: { text: string; att: BuilderAttachments } | null): SourceKey {
  const a = sent?.att
  if (!a) return 'builder.fromSent'
  const only = !a.links.length && !sent.text
  if (a.cv && a.photos.length && only) return 'builder.fromCvPhotos'
  if (a.cv && !a.photos.length && only) return 'builder.fromCv'
  if (!a.cv && a.photos.length && only) return 'builder.fromPhotos'
  if (!a.cv && !a.photos.length && !a.links.length) return 'builder.fromWords'
  return 'builder.fromSent'
}

function AssistantTurn({ children, glow = false }: { children: React.ReactNode; glow?: boolean }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className={cn('flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border-2', glow ? 'border-[#a88cfa] shadow-[0_0_6px_rgba(168,140,250,0.7)]' : 'border-[rgba(168,140,250,0.5)]')}>
        <MascotAvatar size={36} />
      </span>
      <div className="min-w-0 flex-1 pt-1">{children}</div>
    </div>
  )
}

export function ProfileBuilder({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const t = useHockiaAiT()
  const profile = useAuthStore((s) => s.profile)
  const addToast = useToastStore((s) => s.addToast)
  const startStep = useHockiaAiSheet((st) => st.startStep)
  const [phase, setPhase] = useState<Phase>('intro')
  const [text, setText] = useState('')
  const [att, setAtt] = useState<BuilderAttachments>(EMPTY)
  const [sent, setSent] = useState<{ text: string; att: BuilderAttachments } | null>(null)
  const [draft, setDraft] = useState<ProfileDraft | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The daily limit can't be retried today, so it gets no Try again.
  const [retryable, setRetryable] = useState(true)
  const [keptPhotos, setKeptPhotos] = useState<number[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<{ saved: number; failed: string[] } | null>(null)
  const [missing, setMissing] = useState<MissingItem[]>([])
  const [menu, setMenu] = useState(false)
  const [linkDraft, setLinkDraft] = useState('')
  const cvInput = useRef<HTMLInputElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)

  // Funnel (2026-11-15): opened > attached > read > proposed > saved, with where it was opened from.
  const entry = useHockiaAiSheet((st) => st.entry)
  const profileId = profile?.id
  const opened = useRef(false)
  useEffect(() => {
    if (!profileId || opened.current) return
    opened.current = true
    trackDbEvent('profile_builder_open', 'profile', profileId, { entry })
  }, [profileId, entry])
  const trackAttach = (kind: 'cv' | 'photos' | 'link', count = 1) => { if (profileId) trackDbEvent('profile_builder_attach', 'profile', profileId, { kind, count }) }

  const urls = useMemo(() => (sent?.att.photos ?? []).map(previewUrl), [sent])
  const trayUrls = useMemo(() => att.photos.map(previewUrl), [att.photos])
  useEffect(() => () => { urls.forEach(URL.revokeObjectURL) }, [urls])
  useEffect(() => () => { trayUrls.forEach(URL.revokeObjectURL) }, [trayUrls])

  const hasAttachments = Boolean(att.cv || att.photos.length || att.links.length)
  const reading = phase === 'reading'
  const busy = reading || phase === 'saving'
  const blocked = phase === 'error' && !retryable
  const canSend = !busy && !blocked && (text.trim().length > 0 || hasAttachments)

  const send = async () => {
    if (!canSend || !profile?.id) return
    // The CV, photos and words stay where they are on "Not now".
    if (!(await ensureAiConsent())) return
    const payload = { text: text.trim(), att }
    setSent(payload); setDraft(null); setError(null); setOutcome(null); setPhase('reading')
    trackDbEvent('profile_builder_read', 'profile', profile.id, { has_text: Boolean(payload.text), cv: Boolean(payload.att.cv), photos: payload.att.photos.length, links: payload.att.links.length + linksInText(payload.text).length })
    const res = await readForProfile(payload.text, payload.att)
    if (!res.ok) {
      trackDbEvent('profile_builder_read_failed', 'profile', profile.id, { reason: res.reason, cv: Boolean(payload.att.cv) })
      // What was given stays in place, so Try again is one tap.
      setError(builderErrorCopy(res.reason)); setRetryable(res.reason !== 'limit'); setPhase('error'); return
    }
    const okPhotos = res.draft.photos.filter((x) => x.ok).length
    trackDbEvent('profile_builder_proposed', 'profile', profile.id, { items: draftItemCount(res.draft, okPhotos), career: res.draft.career.length, career_matched: res.draft.career.filter((c) => c.matched).length, cv: Boolean(payload.att.cv) })
    setDraft(res.draft)
    setKeptPhotos(res.draft.photos.filter((x) => x.ok).map((x) => x.index))
    setPhase('review')
  }

  // Cancel on the check screen drops what was found and goes back to the files, still attached.
  const cancelReview = () => { setDraft(null); setEditing(null); setPhase('intro') }

  const pickCv = (f?: File) => { if (!f) return; const p = cvProblem(f); if (p) { addToast(p, 'error'); return } setAtt((a) => ({ ...a, cv: f })); trackAttach('cv') }
  const pickPhotos = (files: FileList | null) => {
    const ok = [...(files ?? [])].filter((f) => { const p = photoProblem(f); if (p) addToast(p, 'error'); return !p })
    setAtt((a) => ({ ...a, photos: [...a.photos, ...ok].slice(0, PHOTOS_MAX) }))
    if (ok.length) trackAttach('photos', ok.length)
  }
  const addLink = () => {
    const l = linkDraft.trim()
    if (!l) return
    setAtt((a) => ({ ...a, links: [...new Set([...a.links, l])].slice(0, LINKS_MAX) }))
    setLinkDraft(''); setMenu(false)
    trackAttach('link')
  }

  // Check-screen edits.
  const removeCareer = (key: string) => setDraft((d) => d && { ...d, career: d.career.filter((c) => c.key !== key) })
  const editCareer = (key: string, patch: Partial<CareerDraft>) => setDraft((d) => d && { ...d, career: d.career.map((c) => (c.key === key ? { ...c, ...patch, ...(patch.club_name ? { world_club_id: null, matched: false } : {}) } : c)) })
  const count = draft ? draftItemCount(draft, keptPhotos.length) : 0
  // The left-out passport note is something to show, even with nothing to save.
  const showsSomething = count > 0 || Boolean(draft?.passports_left_out?.length)

  const saveAll = async () => {
    if (!draft || !profile?.id || !count) return
    setPhase('saving')
    const photos = (sent?.att.photos ?? []).filter((_, i) => keptPhotos.includes(i))
    const res = await saveProfileDraft(profile.id, draft, photos)
    trackDbEvent('profile_builder_saved', 'profile', profile.id, { saved: res.saved, failed: res.failed.length, career: draft.career.length })
    setOutcome(res)
    // Chats (handoff C2): "Finish my profile, Added career + video".
    if (res.saved > 0) {
      void recordAiAction({
        kind: 'profile',
        // Stored on the chat row in English, like the summary (stored values stay English).
        title: t('builder.chatTitle', { lng: 'en' }),
        summary: profileSavedSummary({ career: draft.career.length, videos: draft.videos.length ? 1 : 0, photos: photos.length, passports: draft.passports.length, socials: draft.socials.length, position: Boolean(draft.position || draft.secondary_position), dob: Boolean(draft.date_of_birth) }),
        link: '/dashboard/profile',
      })
    }
    // Open profile screens reload what they show (PlayerProfileV2 listens).
    window.dispatchEvent(new Event('hockia:profile-updated'))
    setMissing(await stillMissing(profile.id, profile.role))
    setText(''); setAtt(EMPTY)
    setPhase('saved')
  }

  const coach = profile?.role === 'coach'
  const failedParts = (outcome?.failed ?? []).map((part) => (part in FAILED_PART_KEYS ? t(FAILED_PART_KEYS[part as keyof typeof FAILED_PART_KEYS]) : part)).join(', ')
  const bioEmpty = !profile?.bio?.trim()
  const readingKey = readingCaptionKey(sent?.att ?? att)
  const sourceKey = sourceChipKey(sent)
  const leftOut = draft ? draft.photos.filter((x) => !x.ok).length : 0
  const passportsLeftOut = draft?.passports_left_out ?? []
  const showPosition = !coach && Boolean(draft?.position || draft?.secondary_position)

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4" data-testid="profile-builder">
        {phase === 'saved' && outcome ? (
          <div className="flex flex-col gap-4 pb-4 pt-1">
            <AssistantTurn glow>
              {outcome.saved > 0 && (
                <div className="flex items-center gap-2.5 rounded-[18px] bg-positive-soft p-3" data-testid="builder-saved">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-positive text-white"><Check className="h-4 w-4" strokeWidth={3} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold text-ink-1">{t('builder.savedCount', { count: outcome.saved })}</span>
                    <button type="button" onClick={() => { onClose(); navigate('/dashboard/profile') }} className="-my-2 py-2 text-secondary font-semibold text-positive">{t('builder.viewProfile')}</button>
                  </span>
                </div>
              )}
              {outcome.failed.length > 0 && <p className="mt-2 text-secondary text-status-danger" data-testid="builder-save-failed">{t('builder.saveFailed', { parts: failedParts })}</p>}
              {missing.length > 0 ? (
                <>
                  <p className="mt-2.5 text-[16px] leading-[22px] text-ink-1">{t('builder.missingIntro', { count: missing.length })}</p>
                  <ul className="mt-2 flex flex-col gap-2" data-testid="builder-missing">
                    {missing.map((m) => (
                      <li key={m.key} className="flex items-center gap-2.5 rounded-[14px] border border-line px-3 py-2.5">
                        <span className="h-4 w-4 shrink-0 rounded-full border-2 border-ink-4" aria-hidden="true" />
                        <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold text-ink-1">{m.title}</span><span className="block text-caption text-ink-2">{m.detail}</span></span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : outcome.saved > 0 && <p className="mt-2.5 text-[16px] leading-[22px] text-ink-1">{t('builder.basicsDone')}</p>}
              {outcome.saved > 0 && bioEmpty && <p className="mt-2.5 text-[16px] leading-[22px] text-ink-1" data-testid="builder-bio-offer">{t('builder.bioOffer')}</p>}
            </AssistantTurn>
          </div>
        ) : (
          <div className="flex flex-col gap-3 pb-4 pt-1">
            <h2 className="text-[20px] font-bold leading-[26px] text-ink-1">{t('builder.filesTitle')}</h2>
            <div className="flex flex-col gap-2 rounded-[20px] bg-brand-soft p-3" data-testid="builder-tray">
              {att.cv && (
                <FileRow icon={<FileText className="h-5 w-5" />} title={att.cv.name} sub={t('builder.pdf')} onRemove={busy ? undefined : () => setAtt((a) => ({ ...a, cv: null }))} />
              )}
              {att.links.map((l) => (
                <FileRow key={l} icon={<Link2 className="h-5 w-5" />} title={l.replace(/^https?:\/\/(www\.)?/, '')} sub={t('builder.link')} onRemove={busy ? undefined : () => setAtt((a) => ({ ...a, links: a.links.filter((x) => x !== l) }))} />
              ))}
              {att.photos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {att.photos.map((f, i) => (
                    <div key={`${f.name}${i}`} className="relative h-[72px] w-[72px] overflow-hidden rounded-[14px]">
                      <img src={trayUrls[i]} alt={t('builder.sentPhotoAlt', { number: i + 1 })} className="h-full w-full object-cover" />
                      {!busy && <button type="button" onClick={() => setAtt((a) => ({ ...a, photos: a.photos.filter((_, j) => j !== i) }))} aria-label={t('builder.removePhoto', { number: i + 1 })} className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/50 text-white"><X className="h-3.5 w-3.5" /></span></button>}
                    </div>
                  ))}
                </div>
              )}
              <label className="block">
                <span className="sr-only">{t('builder.composerLabel')}</span>
                <textarea
                  value={text}
                  rows={2}
                  disabled={busy}
                  onChange={(e) => setText(e.target.value.slice(0, TEXT_MAX))}
                  placeholder={t(coach ? 'builder.filesPlaceholderCoach' : 'builder.filesPlaceholder')}
                  className="block max-h-[140px] min-h-[52px] w-full resize-none rounded-[14px] bg-white px-3.5 py-3 text-[16px] leading-[22px] text-ink-1 placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-70"
                  data-testid="builder-composer"
                />
              </label>
            </div>
            {phase === 'error' && error && <p className="text-secondary text-ink-1" role="alert" data-testid="builder-error">{error}</p>}
          </div>
        )}
      </div>

      <div className="shrink-0 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-2">
        {phase === 'saved' ? (
          outcome && outcome.saved > 0 && bioEmpty ? (
            <button type="button" onClick={() => startStep('bio')} className="flex h-[52px] w-full items-center justify-center rounded-full bg-hockia-primary text-[16px] font-semibold text-white" data-testid="builder-write-bio">{t('builder.writeBio')}</button>
          ) : (
            <button type="button" onClick={onClose} className="flex h-[52px] w-full items-center justify-center rounded-full border border-line bg-white text-[16px] font-semibold text-ink-1" data-testid="builder-done">{t('builder.done')}</button>
          )
        ) : (
          <div className="flex flex-col gap-2.5">
            <button type="button" onClick={() => setMenu(true)} disabled={busy} className="flex h-[52px] w-full items-center justify-center rounded-full border border-line bg-white text-[16px] font-semibold text-ink-1 disabled:text-ink-3" data-testid="builder-attach">{t('builder.addFile')}</button>
            <button type="button" onClick={() => void send()} disabled={!canSend} aria-busy={reading} className="flex h-[52px] w-full items-center justify-center rounded-full bg-hockia-primary text-[16px] font-semibold text-white disabled:opacity-50 aria-busy:opacity-100" data-testid="builder-send">
              {reading ? <Loader2 className="h-5 w-5 animate-spin" aria-label={t('builder.reading')} /> : phase === 'error' && retryable ? t('builder.tryAgain') : t('builder.readAndFill')}
            </button>
            <p className="text-center text-caption text-ink-3" role={reading ? 'status' : undefined} data-testid="builder-caption">{reading ? <>{t(readingKey)}<br />{t('builder.nothingSaved')}</> : t('builder.limits', { photos: PHOTOS_MAX, links: LINKS_MAX })}</p>
          </div>
        )}
      </div>

      {draft && (phase === 'review' || phase === 'saving') && createPortal(
        <div className="fixed inset-0 z-[80] flex flex-col bg-white pt-[env(safe-area-inset-top)]" role="dialog" aria-modal="true" aria-labelledby="builder-check-title" data-testid="builder-review">
          <div className="relative flex h-11 shrink-0 items-center justify-center px-4">
            <button type="button" onClick={cancelReview} disabled={phase === 'saving'} className="absolute left-2 flex h-11 items-center px-2 text-[16px] text-brand-primary disabled:opacity-50" data-testid="builder-cancel">{t('builder.cancel')}</button>
            <p className="text-[17px] font-semibold text-ink-1">{t('builder.checkHeader')}</p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
            <span className="mt-2 inline-flex rounded-full bg-brand-soft px-3 py-1 text-caption font-medium text-brand-primary" data-testid="builder-source">{t(sourceKey)}</span>
            <h1 id="builder-check-title" className="mt-2.5 text-[26px] font-bold leading-[32px] text-ink-1">{t('builder.checkTitle')}</h1>
            {!showsSomething ? (
              <p className="mt-3 text-[16px] leading-[22px] text-ink-1" data-testid="builder-nothing">{t('builder.nothingNew')}</p>
            ) : (
              <div className="mt-3 flex flex-col gap-3">
                {draft.career.length > 0 && (
                  <Group label={t('builder.groupCareer')}>
                    {draft.career.map((c) => (
                      <div key={c.key} data-testid="builder-career-row">
                        {editing === c.key ? (
                          <div className="flex flex-col gap-1.5 py-1">
                            <input value={c.club_name} onChange={(e) => editCareer(c.key, { club_name: e.target.value })} aria-label={t('builder.clubLabel')} className="h-11 rounded-[10px] border border-line px-2.5 text-[16px]" />
                            <input value={c.league ?? ''} onChange={(e) => editCareer(c.key, { league: e.target.value || null })} placeholder={t('builder.leaguePlaceholder')} aria-label={t('builder.leagueLabel')} className="h-11 rounded-[10px] border border-line px-2.5 text-[16px]" />
                            <input value={c.years} onChange={(e) => editCareer(c.key, { years: e.target.value })} aria-label={t('builder.yearsLabel')} className="h-11 rounded-[10px] border border-line px-2.5 text-[16px]" />
                            <button type="button" onClick={() => setEditing(null)} className="flex h-11 items-center self-start text-secondary font-semibold text-brand-primary">{t('builder.done')}</button>
                          </div>
                        ) : (
                          <Row onEdit={() => setEditing(c.key)} onRemove={() => removeCareer(c.key)} title={[c.club_name, c.city].filter(Boolean).join(', ')} sub={[c.years, c.league].filter(Boolean).join(', ')} tag={c.matched ? null : t('builder.checkClub')} />
                        )}
                      </div>
                    ))}
                  </Group>
                )}

                {showPosition && draft && (
                  <Group label={t('builder.groupPosition')}>
                    {draft.position && <Row title={positionLabel(draft.position) ?? draft.position} sub={t('builder.mainPosition')} onRemove={() => setDraft((d) => d && { ...d, position: null })} />}
                    {draft.secondary_position && <Row title={positionLabel(draft.secondary_position) ?? draft.secondary_position} sub={t('builder.secondPosition')} onRemove={() => setDraft((d) => d && { ...d, secondary_position: null })} />}
                  </Group>
                )}

                {(draft.passports.length > 0 || passportsLeftOut.length > 0) && (
                  <Group label={t('builder.groupPassports')}>
                    {draft.passports.map((x) => (
                      <Row key={x.country_id} title={`${x.flag ?? ''} ${x.name}`.trim()} sub={isEuCountryCode(x.code) ? t('builder.euPassport') : null} onRemove={() => setDraft((d) => d && { ...d, passports: d.passports.filter((y) => y.country_id !== x.country_id) })} />
                    ))}
                    {passportsLeftOut.length > 0 && <p className="rounded-[14px] bg-surface-subtle px-3 py-2.5 text-secondary text-ink-1" data-testid="builder-passports-left-out">{t('builder.passportsLeftOut', { count: passportsLeftOut.length, left: listOf(passportsLeftOut), owned: listOf(draft.passports_owned ?? []) })}</p>}
                  </Group>
                )}

                {(draft.date_of_birth || draft.dob_note === 'under_18') && (
                  <Group label={t('builder.groupDob')}>
                    {draft.date_of_birth
                      ? <Row title={new Date(`${draft.date_of_birth}T00:00:00Z`).toLocaleDateString(isEnglish() ? 'en-GB' : intlLocale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })} sub={t('builder.dobNote')} onRemove={() => setDraft((d) => d && { ...d, date_of_birth: null })} />
                      : <p className="text-secondary text-ink-2" data-testid="builder-under18">{t('builder.under18')}</p>}
                  </Group>
                )}

                {(draft.videos.length > 0 || keptPhotos.length > 0 || leftOut > 0) && (
                  <Group label={draft.videos.length > 0 ? t('builder.groupMedia') : t('builder.groupPhotos')}>
                    {draft.videos.slice(0, 1).map((v) => (
                      <Row key={v.url} title={t('builder.videoTitle')} sub={v.title || t('builder.videoFromLink')} onRemove={() => setDraft((d) => d && { ...d, videos: [] })} />
                    ))}
                    {keptPhotos.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {keptPhotos.map((i) => (
                          <div key={i} className="relative h-16 w-16 overflow-hidden rounded-[12px]">
                            <img src={urls[i]} alt={t('builder.sentPhotoAlt', { number: i + 1 })} className="h-full w-full object-cover" />
                            <button type="button" onClick={() => setKeptPhotos((k) => k.filter((x) => x !== i))} aria-label={t('builder.removePhoto', { number: i + 1 })} className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-0.5"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/50 text-white"><X className="h-3.5 w-3.5" /></span></button>
                          </div>
                        ))}
                      </div>
                    )}
                    {leftOut > 0 && <p className="rounded-[14px] bg-surface-subtle px-3 py-2.5 text-secondary text-ink-1" data-testid="builder-id-photo">{t('builder.idPhotos', { count: leftOut })}</p>}
                  </Group>
                )}

                {draft.socials.length > 0 && (
                  <Group label={t('builder.groupLinks')}>
                    {draft.socials.map((x) => <Row key={x.url} title={SOCIAL_LABEL[x.platform] ?? x.platform} sub={x.url.replace(/^https?:\/\/(www\.)?/, '')} onRemove={() => setDraft((d) => d && { ...d, socials: d.socials.filter((y) => y.url !== x.url) })} />)}
                  </Group>
                )}
              </div>
            )}
          </div>
          <div className="shrink-0 border-t-[0.5px] border-line px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-2.5">
            <p className="mb-2 text-center text-caption text-ink-3">{t('builder.nothingSaved')}</p>
            {count === 0 ? (
              <button type="button" onClick={cancelReview} className="flex h-[52px] w-full items-center justify-center rounded-full border border-line bg-white text-[16px] font-semibold text-ink-1" data-testid="builder-back">{t('builder.back')}</button>
            ) : (
              <button type="button" onClick={() => void saveAll()} disabled={phase === 'saving'} className="flex h-[52px] w-full items-center justify-center rounded-full bg-hockia-primary text-[16px] font-semibold text-white disabled:opacity-60" data-testid="builder-save-all">
                {phase === 'saving' ? t('builder.saving') : t('builder.saveAll')}
              </button>
            )}
          </div>
        </div>,
        document.body,
      )}

      <input ref={cvInput} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => { pickCv(e.target.files?.[0]); e.target.value = ''; setMenu(false) }} data-testid="builder-cv-input" />
      <input ref={photoInput} type="file" accept="image/jpeg,image/png" multiple className="hidden" onChange={(e) => { pickPhotos(e.target.files); e.target.value = ''; setMenu(false) }} data-testid="builder-photo-input" />

      <BottomSheet open={menu} onClose={() => setMenu(false)} ariaLabel={t('builder.menuLabel')}>
        <div className="flex flex-col gap-2 px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-1" data-testid="builder-attach-menu">
          <h2 className="text-[20px] font-bold text-ink-1">{t('builder.menuTitle')}</h2>
          <MenuRow icon={<FileText className="h-5 w-5" />} title={t('builder.menuCv')} sub={t('builder.menuCvSub')} onClick={() => cvInput.current?.click()} disabled={Boolean(att.cv)} testId="builder-add-cv" />
          <MenuRow icon={<ImageIcon className="h-5 w-5" />} title={t('builder.menuPhotos')} sub={t('builder.menuPhotosSub', { max: PHOTOS_MAX })} onClick={() => photoInput.current?.click()} disabled={att.photos.length >= PHOTOS_MAX} testId="builder-add-photos" />
          <div className="rounded-[16px] bg-surface-subtle p-3">
            <p className="flex items-center gap-2 text-[16px] font-semibold text-ink-1"><Link2 className="h-5 w-5 text-ink-2" /> {t('builder.menuLink')}</p>
            <p className="mt-0.5 text-caption text-ink-2">{t('builder.menuLinkSub')}</p>
            <div className="mt-2 flex gap-2">
              <input value={linkDraft} onChange={(e) => setLinkDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addLink() }} placeholder={t('builder.linkPlaceholder')} inputMode="url" className="h-11 min-w-0 flex-1 rounded-[12px] border border-line bg-white px-3 text-[16px]" data-testid="builder-link-input" />
              <button type="button" onClick={addLink} disabled={!linkDraft.trim() || att.links.length >= LINKS_MAX} className="h-11 rounded-full bg-hockia-primary px-4 text-[15px] font-semibold text-white disabled:opacity-40" data-testid="builder-link-add">{t('builder.addLink')}</button>
            </div>
          </div>
          <p className="px-1 text-caption text-ink-3">{t('builder.noIdDocs')}</p>
        </div>
      </BottomSheet>
    </>
  )
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-[16px] border border-line px-4 py-3">
      <p className="text-micro font-semibold uppercase tracking-[0.04em] text-ink-3">{label}</p>
      {children}
    </div>
  )
}

function Row({ title, sub, tag = null, onEdit, onRemove }: { title: string; sub: string | null; tag?: string | null; onEdit?: () => void; onRemove: () => void }) {
  const t = useHockiaAiT()
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={onEdit} disabled={!onEdit} className="min-w-0 flex-1 text-left disabled:cursor-default">
        <span className="flex items-center gap-1.5">
          <span className="text-[16px] leading-[22px] text-ink-1">{title}</span>
          {tag && <span className="shrink-0 rounded-full bg-surface-muted px-2 py-[1px] text-caption font-semibold text-ink-2" data-testid="builder-check-club">{tag}</span>}
        </span>
        {sub && <span className="block text-secondary text-ink-2">{sub}</span>}
      </button>
      <button type="button" onClick={onRemove} aria-label={t('builder.remove', { label: title })} className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-surface-subtle"><X className="h-[18px] w-[18px]" /></button>
    </div>
  )
}

function FileRow({ icon, title, sub, onRemove }: { icon: React.ReactNode; title: string; sub: string; onRemove?: () => void }) {
  const t = useHockiaAiT()
  return (
    <div className="flex items-center gap-3 rounded-[14px] bg-white py-2 pl-3.5 pr-1">
      <span className="shrink-0 text-brand-primary">{icon}</span>
      <span className="min-w-0 flex-1"><span className="block truncate text-[16px] font-semibold text-ink-1">{title}</span><span className="block text-caption text-ink-2">{sub}</span></span>
      {onRemove && <button type="button" onClick={onRemove} aria-label={t('builder.remove', { label: title })} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2"><X className="h-[18px] w-[18px]" /></button>}
    </div>
  )
}

function MenuRow({ icon, title, sub, onClick, disabled, testId }: { icon: React.ReactNode; title: string; sub: string; onClick: () => void; disabled?: boolean; testId: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="flex items-center gap-3 rounded-[16px] bg-surface-subtle px-3 py-3 text-left disabled:opacity-40" data-testid={testId}>
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-brand-primary">{icon}</span>
      <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold text-ink-1">{title}</span><span className="block text-caption text-ink-2">{sub}</span></span>
    </button>
  )
}
