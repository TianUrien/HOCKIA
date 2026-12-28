import { useEffect, useRef, useState } from 'react'
import { Check, Play, X } from 'lucide-react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { Button } from '@/components/ui/Button'
import { IconButton } from '@/components/ui/IconButton'
import type { UploadPhase } from '@/hooks/useNativeVideoUpload'
import { useMediaT } from '@/i18n/ns/media'
import { noteBackAnswered } from '@/lib/nativeBack'

interface Props {
  heading: string
  /** The title the member gave it. */
  name: string
  bytes: number
  phase: UploadPhase
  progress: number
  /** Cloudflare already has part of it. */
  saved: boolean
  /** The link had expired and it began again. */
  restarted: boolean
  onResume: () => void
  onStop: () => void
  onClose: () => void
}

/**
 * A profile video on its way (founder, 2026-12-28). It says to keep Hockia
 * open, lets a lost connection go on from where it was, and asks before it
 * stops: the X, Cancel, Escape, Back and a swipe down all ask, and the upload
 * goes on meanwhile. Once everything has arrived closing cancels nothing.
 */
export function VideoUploadSheet({ heading, name, bytes, phase, progress, saved, restarted, onResume, onStop, onClose }: Props) {
  const t = useMediaT()
  const [asking, setAsking] = useState(false)
  const arrived = phase === 'processing' || phase === 'ready'
  const cut = phase === 'cut'
  const asks = asking && !arrived
  const titleRef = useRef<HTMLHeadingElement>(null)

  // The buttons change under the finger: a keyboard or a screen reader starts again from the title.
  const view = arrived ? 'arrived' : asks ? 'asking' : cut ? 'cut' : 'uploading'
  const shown = useRef(view)
  useEffect(() => {
    if (shown.current === view) return
    shown.current = view
    titleRef.current?.focus({ preventScroll: true })
  }, [view])

  /** X, Cancel, Escape, Back, the scrim or a swipe down. */
  const leave = () => {
    if (arrived) { onClose(); return }
    noteBackAnswered()
    setAsking(!asks)
  }
  const goOn = () => { setAsking(false); if (cut) onResume() }

  const title = 'text-[20px] font-bold leading-[26px] tracking-[-0.01em] text-ink-1 focus:outline-none'
  const body = 'text-[15px] leading-[22px] text-ink-2'

  if (arrived) {
    const ready = phase === 'ready'
    return (
      <BottomSheet open onClose={leave} ariaLabel={ready ? t('uploadVideo.readyTitle') : t('uploadVideo.processingTitle')} initialFocus="panel">
        <div className="px-5 pb-5 pt-4 text-center" role="status">
          <span className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-status-success-soft text-status-success"><Check className="h-8 w-8" strokeWidth={2.5} aria-hidden="true" /></span>
          <h2 ref={titleRef} tabIndex={-1} className={`mt-4 ${title}`}>{ready ? t('uploadVideo.readyTitle') : t('uploadVideo.processingTitle')}</h2>
          <p className={`mt-1.5 ${body}`}>{ready ? t('uploadVideo.readyBody') : t('uploadVideo.processingBody')}</p>
          <Button block className="mt-5" onClick={onClose}>{t('uploadVideo.done')}</Button>
        </div>
      </BottomSheet>
    )
  }

  if (asks) {
    return (
      <BottomSheet open onClose={leave} ariaLabel={t('uploadVideo.stopTitle')} initialFocus="panel">
        <div className="px-5 pb-3 pt-4">
          <h2 ref={titleRef} tabIndex={-1} className={title}>{t('uploadVideo.stopTitle')}</h2>
          <p className={`mt-1.5 ${body}`}>{t('uploadVideo.stopBody', { progress })}</p>
          <Button block className="mt-5" onClick={goOn}>{t('uploadVideo.keepUploading')}</Button>
          <Button block variant="tertiary" className="mt-1 !text-brand-text" onClick={onStop}>{t('uploadVideo.stop')}</Button>
        </div>
      </BottomSheet>
    )
  }

  const note = cut ? (saved ? t('uploadVideo.cutBody') : null) : restarted ? t('uploadVideo.restarted') : null
  return (
    <BottomSheet open onClose={leave} ariaLabel={heading} initialFocus="panel">
      <div className={`px-5 pt-3 ${cut ? 'pb-3' : 'pb-5'}`}>
        <div className="flex items-center justify-between gap-3">
          <h2 ref={titleRef} tabIndex={-1} className={title}>{heading}</h2>
          <IconButton variant="muted" className="!h-11 !w-11 shrink-0" label={t('uploadVideo.close')} onClick={leave}><X className="h-5 w-5" aria-hidden="true" /></IconButton>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <span className="flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-xl text-white" style={{ background: 'var(--gradient-role-player)' }}><Play className="h-5 w-5 fill-current" aria-hidden="true" /></span>
          <span className="min-w-0">
            <span className="line-clamp-2 break-words text-[16px] font-semibold leading-[21px] text-ink-1">{name}</span>
            <span className="block text-[14px] leading-[20px] text-ink-2">{t('uploadVideo.fileSize', { mb: Math.max(1, Math.round(bytes / 1_000_000)) })}</span>
          </span>
        </div>
        <div className="mt-5 flex items-baseline justify-between gap-3 text-[16px] font-semibold text-ink-1">
          <span role={cut ? 'alert' : 'status'}>{cut ? t('uploadVideo.cutTitle') : t('uploadVideo.uploading')}</span>
          <span className="tabular-nums" aria-hidden="true">{t('uploadVideo.percent', { progress })}</span>
        </div>
        <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-hockia-soft" role="progressbar" aria-label={heading} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <div className={`h-full rounded-full transition-[width] motion-reduce:transition-none ${cut ? 'bg-ink-3' : 'bg-hockia-primary'}`} style={{ width: `${progress}%` }} />
        </div>
        {note && <p className={`mt-3.5 ${body}`}>{note}</p>}
        {!cut && <p className={`${note ? 'mt-1' : 'mt-3.5'} ${body}`}>{t('uploadVideo.keepOpen')}</p>}
        {cut && <Button block className="mt-5" onClick={goOn}>{t('uploadVideo.keepUploading')}</Button>}
        <Button block variant={cut ? 'tertiary' : 'tonal'} className={cut ? 'mt-1 !text-brand-text' : 'mt-5'} onClick={leave}>{t('uploadVideo.cancelUpload')}</Button>
      </div>
    </BottomSheet>
  )
}
