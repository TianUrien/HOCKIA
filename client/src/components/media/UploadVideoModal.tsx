import { useState, useEffect, useRef, useId } from 'react'
import { X, UploadCloud, AlertCircle, Film } from 'lucide-react'
import Button from '../Button'
import { useAuthStore } from '@/lib/auth'
import Input from '../Input'
import { isTopFocusTrap, useFocusTrap } from '@/hooks/useFocusTrap'
import { useKeepFocusedFieldInside } from '@/hooks/useKeyboardInset'
import { useNativeVideoUpload, type ProcessedResult } from '@/hooks/useNativeVideoUpload'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { fullMatchVisibilityOf } from '@/lib/recruiter'
import { useMediaT } from '@/i18n/ns/media'
import { VideoUploadSheet } from './VideoUploadSheet'

/**
 * UploadVideoModal — native highlight-video upload (Cloudflare Stream).
 * Pick a file → title/description/visibility → the upload sheet
 * (VideoUploadSheet), which takes the form's place until it is closed. Once
 * the video has arrived, closing calls onUploaded with its id.
 */
export interface UploadedVideoInfo {
  title: string
  file: File
  kind: 'highlight' | 'full_match'
  visibility: 'public' | 'recruiters'
}

interface UploadVideoModalProps {
  isOpen: boolean
  onClose: () => void
  /** `info` carries the file so the owner can be offered a Home post of it. */
  onUploaded: (videoId: string, info: UploadedVideoInfo) => void
  kind?: 'highlight' | 'full_match'
  /** It is ready, or failed, maybe long after the window was closed: read the list again. */
  onProcessed?: (result: ProcessedResult) => void
}

export default function UploadVideoModal({ isOpen, onClose, onUploaded, onProcessed, kind = 'highlight' }: UploadVideoModalProps) {
  const t = useMediaT()
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  // A new full match starts from the owner's master switch (Settings ›
  // Privacy, profiles.full_match_visibility); highlights start public. The
  // server applies the master switch to every new full match, so a different
  // choice here is saved as a per-video exception right after the upload.
  const fullMatchDefault = useAuthStore((s) => fullMatchVisibilityOf(s.profile))
  const initialVisibility: 'public' | 'recruiters' = kind === 'full_match' ? fullMatchDefault : 'public'
  const [visibility, setVisibility] = useState<'public' | 'recruiters'>(initialVisibility)
  const dialogRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const titleId = useId()

  const { phase, progress, saved, restarted, error, upload, resume, stop, reset } = useNativeVideoUpload(onProcessed)
  /** Everything arrived: the id waits here until the window is closed. */
  const arrivedRef = useRef<string | null>(null)
  const uploading = phase !== 'idle' && phase !== 'error'
  const formOpen = isOpen && !uploading

  useFocusTrap({ containerRef: dialogRef, isActive: formOpen })
  useKeepFocusedFieldInside(dialogRef, formOpen)

  useEffect(() => {
    if (isOpen) {
      arrivedRef.current = null
      setFile(null); setTitle(''); setDescription(''); setVisibility(initialVisibility); reset()
    }
  }, [isOpen, reset, initialVisibility])

  useEffect(() => {
    if (!formOpen) return
    const onKey = (e: KeyboardEvent) => {
      // Another trapped overlay is on top: its Escape closes it, not this one.
      if (e.key === 'Escape' && !isTopFocusTrap(dialogRef.current)) return
      if (e.key === 'Escape') { e.preventDefault(); onClose() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [formOpen, onClose])

  if (!isOpen) return null

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null
    setFile(f)
    if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, '').slice(0, 120))
  }

  const handleSubmit = async () => {
    if (!file || !title.trim() || uploading) return
    const id = await upload(file, { title: title.trim(), description: description.trim() || undefined, visibility, kind })
    if (!id) return
    arrivedRef.current = id
    if (kind === 'full_match' && visibility !== fullMatchDefault) {
      const { error: visError } = await supabase.from('player_videos').update({ visibility }).eq('id', id)
      if (visError) logger.error('[UploadVideoModal] per-video visibility failed', visError)
    }
  }

  const closeSheet = () => {
    const id = arrivedRef.current
    arrivedRef.current = null
    onClose()
    if (id && file) onUploaded(id, { title: title.trim(), file, kind, visibility })
  }

  if (uploading) {
    return (
      <VideoUploadSheet
        heading={kind === 'full_match' ? t('uploadVideo.titleFullMatch') : t('uploadVideo.titleHighlight')}
        name={title.trim()}
        bytes={file?.size ?? 0}
        phase={phase}
        progress={progress}
        saved={saved}
        restarted={restarted}
        onResume={resume}
        onStop={() => { stop(); onClose() }}
        onClose={closeSheet}
      />
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dialog-clear-of-keyboard">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2 id={titleId} className="flex items-center gap-2 text-lg font-bold text-gray-900">
            <Film className="h-5 w-5 text-hockia-primary" />
            {kind === 'full_match' ? t('uploadVideo.titleFullMatch') : t('uploadVideo.titleHighlight')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('uploadVideo.close')}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          {/* File picker */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 px-4 py-8 text-center transition-colors hover:border-hockia-primary/50 hover:bg-hockia-primary/[0.02]"
          >
            <UploadCloud className="h-8 w-8 text-hockia-primary" />
            <span className="text-sm font-semibold text-gray-900">
              {file ? file.name : t('uploadVideo.chooseFile')}
            </span>
            <span className="text-xs text-gray-500">{kind === 'full_match' ? t('uploadVideo.limitsFullMatch') : t('uploadVideo.limitsHighlight')}</span>
          </button>
          <input ref={fileInputRef} type="file" accept="video/mp4,video/quicktime,video/webm,video/x-m4v" className="hidden" onChange={onPickFile} />

          <div>
            <label htmlFor="video-title" className="mb-1 block text-sm font-medium text-gray-700">{t('uploadVideo.titleLabel')}</label>
            <Input id="video-title" value={title} onChange={(e) => setTitle(e.target.value.slice(0, 120))} placeholder={t('uploadVideo.titlePlaceholder')} />
          </div>

          <div>
            <label htmlFor="video-desc" className="mb-1 block text-sm font-medium text-gray-700">{t('uploadVideo.descriptionLabel')} <span className="text-gray-400">{t('uploadVideo.optional')}</span></label>
            <textarea
              id="video-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value.slice(0, 500))}
              rows={2}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-hockia-primary focus:outline-none focus-visible:ring-1 focus-visible:ring-hockia-primary"
              placeholder={t('uploadVideo.descriptionPlaceholder')}
            />
          </div>

          <div>
            <span className="mb-1 block text-sm font-medium text-gray-700">{t('uploadVideo.whoCanWatch')}</span>
            <div className="grid grid-cols-2 gap-2">
              {([['public', t('uploadVideo.everyone')], ['recruiters', t('uploadVideo.clubsAndCoaches')]] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setVisibility(val)}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    visibility === val
                      ? 'border-hockia-primary bg-hockia-primary/5 text-hockia-primary'
                      : 'border-gray-200 text-gray-600 hover:border-gray-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {visibility === 'recruiters'
                ? t('uploadVideo.recruitersHint')
                : t('uploadVideo.publicHint')}
            </p>
          </div>

          {(error || phase === 'error') && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <span>{error ?? t('uploadVideo.genericError')}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={onClose}>{t('uploadVideo.cancel')}</Button>
            <Button onClick={handleSubmit} disabled={!file || !title.trim()}>{t('uploadVideo.upload')}</Button>
          </div>
        </div>
      </div>
    </div>
  )
}
