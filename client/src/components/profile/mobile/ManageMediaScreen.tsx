import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, Clock, ExternalLink, Film, Lock, Trash2, Upload, Video, X } from 'lucide-react'
import { DetailNavBar } from '@/components/ui/DetailNavBar'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { buttonClassName } from '@/components/ui/buttonClasses'
import ConfirmActionModal from '@/components/ConfirmActionModal'
import UploadVideoModal from '@/components/media/UploadVideoModal'
import FullGameVideoFormModal from '@/components/FullGameVideoFormModal'
import { MediaLightbox } from '@/components/home/MediaLightbox'
import { ShareToHomePrompt } from '@/components/home/ShareToHomePrompt'
import { shareableVideo } from '@/lib/shareToHome'
import { ProfileVideoTile } from './ProfileVideoTile'
import { useProfileVideos, type ProfileVideo } from '@/hooks/useProfileVideos'
import { useFullGameVideos, type FullGameVideo } from '@/hooks/useFullGameVideos'
import { useGalleryPhotos, type GalleryPhoto } from '@/hooks/useGalleryPhotos'
import { clearProfileScrollCache } from '@/hooks/useProfileScrollData'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/auth'
import { useToastStore } from '@/lib/toast'
import { logger } from '@/lib/logger'
import { getImageUrl, getImageSrcSet } from '@/lib/imageUrl'
import { SmoothImage } from '@/components/ui/SmoothImage'
import { formatVideoDuration } from '@/lib/videoCopy'
import { invalidateProfile } from '@/lib/profile'
import { fullMatchVisibilityOf } from '@/lib/recruiter'
import { VideoLockBadge } from './VideoLockBadge'
import { useMediaT } from '@/i18n/ns/media'

/**
 * Manage media (Figma 145:758): everything that shows on the profile,
 * editable in one place — highlights with their visibility (public / clubs &
 * coaches), the full-match upload as the one highlighted empty slot, and the
 * photo grid with reorder and add. Owner only. Every write is the same one
 * the legacy Media tab makes: player_videos.visibility, video-delete for a
 * Cloudflare asset, gallery_photos order_index / delete, profiles.highlight_video_url.
 */
interface ManageMediaScreenProps {
  profileId: string
  onBack: () => void
  /** Coaches and umpires: photos only, as on their profile. */
  photosOnly?: boolean
}

type Pending =
  | { kind: 'video'; video: ProfileVideo }
  | { kind: 'link'; link: FullGameVideo }
  | { kind: 'legacy' }
  | { kind: 'photo'; photo: GalleryPhoto }

function VideoCard({ video, onPlay, onVisibility, onDelete }: { video: ProfileVideo; onPlay: () => void; onVisibility: () => void; onDelete: () => void }) {
  const t = useMediaT()
  const locked = video.visibility === 'recruiters'
  const duration = formatVideoDuration(video.durationSeconds)
  return (
    <div className="flex gap-3">
      <ProfileVideoTile video={video} locked={locked} compact eager size={{ width: 120, height: 72 }} onOpen={onPlay} className="h-[72px] w-[120px] shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-row font-semibold text-ink-1">{video.title}</p>
        <p className="text-secondary text-ink-2">{duration && <><span className="tabular-nums">{duration}</span>{' '}</>}<span className={duration ? 'ml-1 text-ink-2' : undefined}>{t('manageMedia.ready')}</span></p>
        <button type="button" onClick={onVisibility} className="relative mt-1.5 inline-flex h-[26px] max-w-full items-center gap-1 whitespace-nowrap rounded-full bg-surface-grouped px-2.5 text-caption font-semibold text-ink-2 before:absolute before:-inset-y-[9px] before:inset-x-0 before:content-['']">
          {locked ? <Lock className="h-3 w-3 shrink-0" strokeWidth={2.2} /> : null}
          <span className="min-w-0 truncate">{locked ? t('manageMedia.chipRecruiters') : t('manageMedia.chipEveryone')}</span>
          <ChevronDown className="h-3 w-3 shrink-0" strokeWidth={2.2} />
        </button>
      </div>
      <button type="button" onClick={onDelete} aria-label={t('manageMedia.deleteVideo', { title: video.title })} className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 before:absolute before:-inset-1 before:content-['']"><Trash2 className="h-4 w-4" strokeWidth={1.8} /></button>
    </div>
  )
}

/** Uploaded, not playable yet (or it could not be prepared). */
function PreparingCard({ video, failed, onDelete }: { video: ProfileVideo; failed: boolean; onDelete: () => void }) {
  const t = useMediaT()
  return (
    <div className="flex gap-3">
      <span className="flex h-[72px] w-[120px] shrink-0 items-center justify-center rounded-card bg-surface-grouped text-ink-3"><Clock className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-row font-semibold text-ink-1">{video.title}</p>
        <p className="text-secondary text-ink-2" role="status">{failed ? t('nativeVideos.processingFailed') : t('nativeVideos.processing')}</p>
      </div>
      <button type="button" onClick={onDelete} aria-label={t('manageMedia.deleteVideo', { title: video.title })} className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 before:absolute before:-inset-1 before:content-['']">
        <Trash2 className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  )
}

function Section({ title, count, action, onAction, secondary, onSecondary, children }: { title: string; count?: number; action?: string; onAction?: () => void; secondary?: string; onSecondary?: () => void; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      {(title || action || secondary) && <div className="flex items-center justify-between">
        <h2 className="text-body font-semibold text-ink-1">{title}{typeof count === 'number' && <>{' '}<span className="ml-1 text-ink-2">{count}</span></>}</h2>
        <span className="flex items-center gap-4">
          {secondary && <button type="button" onClick={onSecondary} className="-my-3 flex min-h-[44px] items-center text-row font-semibold text-ink-2">{secondary}</button>}
          {action && <button type="button" onClick={onAction} className="-my-3 flex min-h-[44px] items-center text-row font-semibold text-hockia-primary" data-testid="media-section-link">{action}</button>}
        </span>
      </div>}
      {children}
    </section>
  )
}

export default function ManageMediaScreen({ profileId, onBack, photosOnly = false }: ManageMediaScreenProps) {
  const t = useMediaT()
  const { profile, refreshProfile } = useAuthStore()
  const navigate = useNavigate()
  const fullMatchAudience = fullMatchVisibilityOf(profile) === 'public' ? t('manageMedia.audienceEveryone') : t('manageMedia.audienceRecruiters')
  const addToast = useToastStore((s) => s.addToast)
  const videos = useProfileVideos(profileId)
  const fullGames = useFullGameVideos(profileId)
  const gallery = useGalleryPhotos(profileId)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [uploadKind, setUploadKind] = useState<'highlight' | 'full_match' | null>(null)
  const [linkForm, setLinkForm] = useState<{ open: boolean; edit: FullGameVideo | null }>({ open: false, edit: null })
  const [fullMatchChoice, setFullMatchChoice] = useState(false)
  const [visibilityFor, setVisibilityFor] = useState<ProfileVideo | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [playing, setPlaying] = useState<ProfileVideo | null>(null)
  const [photoIndex, setPhotoIndex] = useState<number | null>(null)
  // Photos just added: offered once for a Home post (founder 2026-11-18).
  const [shareFiles, setShareFiles] = useState<File[]>([])
  const [shareVideo, setShareVideo] = useState<File | null>(null)
  // The video just sent: it is not in the list until Cloudflare has prepared it.
  const [sent, setSent] = useState<(ProfileVideo & { failed: boolean }) | null>(null)
  const [reordering, setReordering] = useState(false)
  const [draftOrder, setDraftOrder] = useState<GalleryPhoto[] | null>(null)
  // Reorder mode stages EVERYTHING — moves and deletes — until Done; Cancel
  // throws all of it away. Done confirms staged deletes first (no undo).
  const [stagedDeletes, setStagedDeletes] = useState<Set<string>>(new Set())
  const [confirmStaged, setConfirmStaged] = useState(false)
  const [localVideos, setLocalVideos] = useState<Record<string, Partial<ProfileVideo> | null>>({})

  // Optimistic overlay on the video list (visibility changes, deletes) until
  // the next navigation refetches.
  const highlights = useMemo(() => videos.videos.filter((v) => v.kind === 'highlight').flatMap((v) => (localVideos[v.id] === null ? [] : [{ ...v, ...(localVideos[v.id] ?? {}) }])), [videos.videos, localVideos])
  const fullMatches = useMemo(() => videos.videos.filter((v) => v.kind === 'full_match').flatMap((v) => (localVideos[v.id] === null ? [] : [{ ...v, ...(localVideos[v.id] ?? {}) }])), [videos.videos, localVideos])
  const legacyHighlight = profile?.highlight_video_url ?? null
  const preparing = sent && localVideos[sent.id] !== null && !videos.videos.some((v) => v.id === sent.id) ? sent : null
  const preparingRow = preparing && <PreparingCard video={preparing} failed={preparing.failed} onDelete={() => setPending({ kind: 'video', video: preparing })} />
  const shownPhotos = draftOrder ?? gallery.photos

  const setVisibility = async (video: ProfileVideo, visibility: 'public' | 'recruiters') => {
    setVisibilityFor(null)
    if (video.visibility === visibility) return
    setLocalVideos((m) => ({ ...m, [video.id]: { ...(m[video.id] ?? {}), visibility } }))
    const { error } = await supabase.from('player_videos').update({ visibility }).eq('id', video.id).select('id')
    if (error) { logger.error('[ManageMedia] visibility failed', error); addToast(t('manageMedia.toasts.visibilityFailed'), 'error'); setLocalVideos((m) => ({ ...m, [video.id]: { ...(m[video.id] ?? {}), visibility: video.visibility ?? 'public' } })); return }
    clearProfileScrollCache(profileId)
  }

  const confirmDelete = async () => {
    if (!pending) return
    setDeleting(true)
    try {
      if (pending.kind === 'video') {
        // video-delete removes the Cloudflare asset too; a plain row delete
        // would leave it alive and billable.
        const { error } = await supabase.functions.invoke('video-delete', { body: { videoId: pending.video.id } })
        if (error) throw error
        setLocalVideos((m) => ({ ...m, [pending.video.id]: null }))
      } else if (pending.kind === 'link') {
        if (!(await fullGames.deleteVideo(pending.link.id))) throw new Error('delete refused')
      } else if (pending.kind === 'legacy') {
        const { error } = await supabase.from('profiles').update({ highlight_video_url: null }).eq('id', profileId)
        if (error) throw error
        await invalidateProfile({ userId: profileId, reason: 'highlight-link-removed' })
        await refreshProfile()
      } else if (!(await gallery.remove(pending.photo))) throw new Error('delete refused')
      clearProfileScrollCache(profileId)
      addToast(t('manageMedia.toasts.removed'), 'success')
      setPending(null)
    } catch (err) {
      logger.error('[ManageMedia] delete failed', err)
      addToast(t('manageMedia.toasts.removeFailed'), 'error')
    } finally {
      setDeleting(false)
    }
  }

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return
    const { added, failed, addedFiles } = await gallery.add(Array.from(files))
    if (addedFiles.length) setShareFiles(addedFiles)
    if (added) addToast(t('manageMedia.toasts.photosAdded', { count: added }), 'success')
    for (const f of failed) addToast(f, 'error')
  }

  const move = (index: number, dir: -1 | 1) => {
    const visible = shownPhotos.filter((p) => !stagedDeletes.has(p.id))
    const j = index + dir
    if (j < 0 || j >= visible.length) return
    ;[visible[index], visible[j]] = [visible[j], visible[index]]
    // Keep staged-deleted photos in the draft so Cancel can restore them.
    setDraftOrder([...visible, ...shownPhotos.filter((p) => stagedDeletes.has(p.id))])
  }
  const cancelReorder = () => { setReordering(false); setDraftOrder(null); setStagedDeletes(new Set()) }
  const applyReorder = async () => {
    setConfirmStaged(false)
    setReordering(false)
    const order = (draftOrder ?? gallery.photos).filter((p) => !stagedDeletes.has(p.id))
    const removed = (draftOrder ?? gallery.photos).filter((p) => stagedDeletes.has(p.id))
    setDraftOrder(null)
    setStagedDeletes(new Set())
    let failed = 0
    for (const p of removed) { if (!(await gallery.remove(p))) failed += 1 }
    if (removed.length) clearProfileScrollCache(profileId)
    if (order.length > 1) { const ok = await gallery.reorder(order); if (!ok) addToast(t('manageMedia.toasts.reorderFailed'), 'error') }
    if (failed) addToast(t('manageMedia.toasts.photosRemoveFailed', { count: failed }), 'error')
    else if (removed.length) addToast(t('manageMedia.toasts.photosRemoved', { count: removed.length }), 'success')
  }
  const finishReorder = () => { if (stagedDeletes.size) setConfirmStaged(true); else void applyReorder() }

  const pendingTitle = pending?.kind === 'video'
    ? t('manageMedia.removeTitleNamed', { name: pending.video.title })
    : pending?.kind === 'link'
      ? (pending.link.match_title ? t('manageMedia.removeTitleNamed', { name: pending.link.match_title }) : t('manageMedia.removeTitleFullMatch'))
      : pending?.kind === 'legacy' ? t('manageMedia.removeTitleLinked') : t('manageMedia.removeTitlePhoto')

  return (
    <div className="min-h-screen bg-white pb-28 lg:hidden" data-testid="manage-media-screen">
      <div className="sticky top-0 z-20 bg-white pt-[env(safe-area-inset-top)]">
        <DetailNavBar parent={t('manageMedia.parent')} title={photosOnly ? t('manageMedia.photosTitle') : t('manageMedia.title')} onBack={onBack} />
      </div>

      <div className="flex flex-col gap-7 px-5 pt-2">
        {!photosOnly && <>
        <Section title={t('manageMedia.highlightSection')} action={highlights.length || legacyHighlight || preparing?.kind === 'highlight' ? t('manageMedia.highlightAdd') : undefined} onAction={() => setUploadKind('highlight')}>
          <ShareToHomePrompt video={shareVideo} onDone={() => setShareVideo(null)} />
          {videos.loading ? (
            <div className="h-[72px] animate-pulse rounded-card bg-surface-grouped" />
          ) : (
            <>
              {preparing?.kind === 'highlight' && preparingRow}
              {highlights.map((v) => <VideoCard key={v.id} video={v} onPlay={() => setPlaying(v)} onVisibility={() => setVisibilityFor(v)} onDelete={() => setPending({ kind: 'video', video: v })} />)}
              {legacyHighlight && (
                <div className="flex items-center gap-3">
                  <a href={legacyHighlight} target="_blank" rel="noopener noreferrer" className="flex h-[72px] w-[120px] shrink-0 items-center justify-center rounded-card bg-gradient-to-br from-ink-1 to-ink-2 text-white"><ExternalLink className="h-5 w-5" /></a>
                  <div className="min-w-0 flex-1"><p className="text-row font-semibold text-ink-1">{t('manageMedia.linkedHighlight')}</p><p className="truncate text-secondary text-ink-2">{legacyHighlight.replace(/^https?:\/\//, '')}</p></div>
                  <button type="button" onClick={() => setPending({ kind: 'legacy' })} aria-label={t('manageMedia.removeLinked')} className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 before:absolute before:-inset-1 before:content-['']"><Trash2 className="h-4 w-4" strokeWidth={1.8} /></button>
                </div>
              )}
              {!highlights.length && !legacyHighlight && preparing?.kind !== 'highlight' && (
                <button type="button" onClick={() => setUploadKind('highlight')} className="flex items-center gap-3.5 rounded-card border border-dashed border-line p-4 text-left">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-grouped text-ink-2"><Film className="h-5 w-5" strokeWidth={1.8} /></span>
                  <span className="min-w-0"><span className="block text-row font-semibold text-ink-1">{t('manageMedia.uploadHighlight')}</span><span className="block text-secondary text-ink-2">{t('manageMedia.uploadHighlightHint')}</span></span>
                </button>
              )}
            </>
          )}
        </Section>

        <Section title={t('manageMedia.fullMatchSection')} action={fullMatches.length || fullGames.videos.length || preparing?.kind === 'full_match' ? t('manageMedia.fullMatchAdd') : undefined} onAction={() => setFullMatchChoice(true)}>
          {/* The player's master switch (profiles.full_match_visibility) —
              one place to change who can watch every full match. */}
          <button type="button" onClick={() => navigate('/settings/privacy')} className="flex min-h-11 w-full items-center gap-2.5 rounded-card bg-surface-grouped px-3.5 py-2.5 text-left" data-testid="manage-media-full-match-audience">
            <Lock className="h-4 w-4 shrink-0 text-ink-2" strokeWidth={2} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-row text-ink-1">{t('manageMedia.whoCanWatch')}</span>
              <span className="block text-secondary text-ink-2">{fullMatchAudience}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-ink-4" strokeWidth={2} aria-hidden="true" />
          </button>
          {preparing?.kind === 'full_match' && preparingRow}
          {fullMatches.map((v) => <VideoCard key={v.id} video={v} onPlay={() => setPlaying(v)} onVisibility={() => setVisibilityFor(v)} onDelete={() => setPending({ kind: 'video', video: v })} />)}
          {fullGames.videos.map((l) => (
            <div key={l.id} className="flex items-center gap-3">
              <a href={l.video_url} target="_blank" rel="noopener noreferrer" className="relative flex h-[72px] w-[120px] shrink-0 items-center justify-center rounded-card bg-gradient-to-br from-ink-1 to-ink-2 text-white"><ExternalLink className="h-5 w-5" />{l.visibility === 'recruiters' && <VideoLockBadge size="sm" />}</a>
              <button type="button" onClick={() => setLinkForm({ open: true, edit: l })} className="min-w-0 flex-1 text-left"><span className="block truncate text-row font-semibold text-ink-1">{l.match_title || (l.opponent_team ? t('manageMedia.versus', { opponent: l.opponent_team }) : t('manageMedia.fullMatch'))}</span><span className="block truncate text-secondary text-ink-2">{[l.match_date?.slice(0, 7), l.competition].filter(Boolean).join(', ') || t('manageMedia.linkedVideo')}</span></button>
              <button type="button" onClick={() => setPending({ kind: 'link', link: l })} aria-label={l.match_title ? t('manageMedia.deleteLinkNamed', { title: l.match_title }) : t('manageMedia.deleteLink')} className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 before:absolute before:-inset-1 before:content-['']"><Trash2 className="h-4 w-4" strokeWidth={1.8} /></button>
            </div>
          ))}
          {!fullMatches.length && !fullGames.videos.length && !videos.loading && preparing?.kind !== 'full_match' && (
            // The one highlighted empty slot (Figma 145:758): dashed, brand soft.
            <button type="button" onClick={() => setFullMatchChoice(true)} className="flex items-center gap-3.5 rounded-card border border-dashed border-brand-primary bg-brand-soft p-4 text-left" data-testid="media-full-match-empty">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-white text-brand-primary"><Upload className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" /></span>
              <span className="min-w-0"><span className="block text-row font-semibold text-brand-primary">{t('manageMedia.uploadFullMatch')}</span><span className="block text-secondary leading-[18px] text-ink-2">{t('manageMedia.uploadFullMatchHint')}</span></span>
            </button>
          )}
        </Section>
        </>}

        <Section
          title={!photosOnly ? t('manageMedia.photosTitle') : gallery.photos.length ? t('manageMedia.photosCount', { count: gallery.photos.length }) : ''}
          count={photosOnly ? undefined : gallery.photos.length}
          action={gallery.photos.length > 0 ? (reordering ? t('manageMedia.done') : t('manageMedia.reorder')) : undefined}
          onAction={() => (reordering ? finishReorder() : (setDraftOrder(gallery.photos), setReordering(true)))}
          secondary={reordering ? t('manageMedia.cancel') : undefined}
          onSecondary={cancelReorder}
        >
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" multiple className="hidden" onChange={(e) => { void addPhotos(e.target.files); e.target.value = '' }} />
          <ShareToHomePrompt files={shareFiles} onDone={() => setShareFiles([])} />
          <div className="grid grid-cols-3 gap-1.5">
            {shownPhotos.filter((p) => !stagedDeletes.has(p.id)).map((p, i, visible) => (
              <div key={p.id} className="relative aspect-square overflow-hidden rounded-[10px] bg-surface-grouped">
                <button type="button" onClick={() => !reordering && setPhotoIndex(i)} className="h-full w-full" aria-label={p.caption || t('manageMedia.photoLabel', { index: i + 1 })}>
                  <SmoothImage src={getImageUrl(p.url, 'card-thumb') ?? p.url} srcSet={getImageSrcSet(p.url, 'card-thumb') ?? undefined} sizes="33vw" alt="" eager={i < 6} className="object-cover" />
                </button>
                {reordering && (
                  <>
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('manageMedia.moveEarlier')} className="absolute bottom-1 left-1 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-ink-1 disabled:opacity-30"><ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.2} /></button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === visible.length - 1} aria-label={t('manageMedia.moveLater')} className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-ink-1 disabled:opacity-30"><ArrowRight className="h-3.5 w-3.5" strokeWidth={2.2} /></button>
                    <button type="button" onClick={() => setStagedDeletes((set) => new Set(set).add(p.id))} aria-label={t('manageMedia.deletePhoto')} className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white"><X className="h-3.5 w-3.5" strokeWidth={2.4} /></button>
                  </>
                )}
              </div>
            ))}
            {!reordering && (
              <div className="flex aspect-square items-start">
                <button type="button" onClick={() => fileRef.current?.click()} disabled={gallery.busy} aria-label={t('manageMedia.addPhotosLabel')} className={buttonClassName({ variant: 'secondary', size: 'large', radius: 'rounded-full', block: true, className: 'px-2' })} data-testid="media-add-photo">
                  {gallery.busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-ink-3 border-t-transparent" /> : t('manageMedia.addPhoto')}
                </button>
              </div>
            )}
          </div>
          {reordering && <p className="text-caption text-ink-3">{stagedDeletes.size ? t('manageMedia.reorderHintRemove', { count: stagedDeletes.size }) : t('manageMedia.reorderHint')}</p>}
        </Section>
      </div>

      <UploadVideoModal isOpen={uploadKind !== null} kind={uploadKind ?? 'highlight'} onClose={() => setUploadKind(null)} onUploaded={(id, info) => { setUploadKind(null); setSent({ id, title: info.title, kind: info.kind, visibility: info.visibility, durationSeconds: null, failed: false }); setShareVideo(shareableVideo(info)); clearProfileScrollCache(profileId); void videos.reload() }} onProcessed={({ videoId, status }) => { if (status === 'errored') setSent((v) => (v?.id === videoId ? { ...v, failed: true } : v)); clearProfileScrollCache(profileId); void videos.reload() }} />
      <FullGameVideoFormModal
        isOpen={linkForm.open}
        initialValue={linkForm.edit}
        onClose={() => setLinkForm({ open: false, edit: null })}
        onSubmit={async (input) => {
          const ok = linkForm.edit ? await fullGames.updateVideo(linkForm.edit.id, input) : Boolean(await fullGames.addVideo(input))
          if (ok) { clearProfileScrollCache(profileId); setLinkForm({ open: false, edit: null }) }
          return ok
        }}
      />

      <BottomSheet open={fullMatchChoice} onClose={() => setFullMatchChoice(false)} ariaLabel={t('manageMedia.choice.title')}>
        <div className="px-5 pb-3 pt-1">
          <h2 className="text-title text-ink-1">{t('manageMedia.choice.title')}</h2>
          <div className="mt-3 divide-y divide-line overflow-hidden rounded-card bg-surface-grouped">
            <button type="button" onClick={() => { setFullMatchChoice(false); setUploadKind('full_match') }} className="flex h-[54px] w-full items-center gap-3 px-4 text-left text-body text-ink-1"><Video className="h-5 w-5 text-hockia-primary" strokeWidth={1.8} /> {t('manageMedia.choice.upload')}<span className="ml-auto text-secondary text-ink-3">{t('manageMedia.choice.uploadHint')}</span></button>
            <button type="button" onClick={() => { setFullMatchChoice(false); setLinkForm({ open: true, edit: null }) }} className="flex h-[54px] w-full items-center gap-3 px-4 text-left text-body text-ink-1"><ExternalLink className="h-5 w-5 text-hockia-primary" strokeWidth={1.8} /> {t('manageMedia.choice.link')}<span className="ml-auto text-secondary text-ink-3">{t('manageMedia.choice.linkHint')}</span></button>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet open={visibilityFor !== null} onClose={() => setVisibilityFor(null)} ariaLabel={t('manageMedia.visibility.title')}>
        {visibilityFor && (
          <div className="px-5 pb-3 pt-1">
            <h2 className="text-title text-ink-1">{t('manageMedia.visibility.title')}</h2>
            <p className="mt-1 truncate text-secondary text-ink-2">{visibilityFor.title}</p>
            <div className="mt-3 divide-y divide-line overflow-hidden rounded-card bg-surface-grouped">
              {([['recruiters', t('manageMedia.visibility.recruiters'), t('manageMedia.visibility.recruitersHint')], ['public', t('manageMedia.visibility.everyone'), t('manageMedia.visibility.everyoneHint')]] as const).map(([value, title, sub]) => {
                const on = (visibilityFor.visibility ?? 'public') === value
                return (
                  <button key={value} type="button" role="radio" aria-checked={on} onClick={() => void setVisibility(visibilityFor, value)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                    <span className="min-w-0 flex-1"><span className="block text-body text-ink-1">{title}</span><span className="block text-secondary text-ink-2">{sub}</span></span>
                    {on && <Check className="h-5 w-5 shrink-0 text-hockia-primary" strokeWidth={2.4} />}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </BottomSheet>

      <ConfirmActionModal isOpen={confirmStaged} onClose={() => setConfirmStaged(false)} onConfirm={() => void applyReorder()} title={t('manageMedia.stagedTitle', { count: stagedDeletes.size })} description={t('manageMedia.stagedBody')} confirmLabel={t('manageMedia.stagedConfirm')} confirmTone="danger" />
      <ConfirmActionModal isOpen={pending !== null} onClose={() => setPending(null)} onConfirm={() => void confirmDelete()} title={pendingTitle} description={t('manageMedia.removeBody')} confirmLabel={t('manageMedia.removeConfirm')} confirmTone="danger" confirmLoading={deleting} loadingLabel={t('manageMedia.removing')} />

      {playing && (
        <MediaLightbox images={[{ video_id: playing.id, media_type: 'video', duration: playing.durationSeconds, order: 0 }]} initialIndex={0} onClose={() => setPlaying(null)} videoLabel={playing.kind === 'highlight' ? t('manageMedia.playerHighlight') : t('manageMedia.playerFullMatch')} isOwner caption={[playing.title, formatVideoDuration(playing.durationSeconds)].filter(Boolean).join(', ')} />
      )}
      {photoIndex !== null && (
        <MediaLightbox images={shownPhotos.map((p, i) => ({ url: p.url, media_type: 'image', order: i }))} initialIndex={photoIndex} onClose={() => setPhotoIndex(null)} caption={shownPhotos[photoIndex]?.caption ?? null} />
      )}
    </div>
  )
}
