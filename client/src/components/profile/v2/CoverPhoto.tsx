import { useEffect, useState } from 'react'
import { coverSrc } from '@/hooks/useCoverPhotos'

const FADE_MS = 200

/**
 * The photo on a profile cover. It only receives photos that are decoded, so
 * the cover's own colour stays until then; each new photo fades in over the
 * one before it (200 ms), never over an empty or dark frame. `url` null: the
 * photo asked for is still on its way, so what is up stays up.
 */
export function CoverPhoto({ url }: { url: string | null }) {
  const [{ shown, under, fade }, setLayers] = useState<{ shown: string | null; under: string | null; fade: boolean }>(() => ({ shown: url, under: null, fade: false }))
  if (url && url !== shown) setLayers({ shown: url, under: shown, fade: true })
  useEffect(() => {
    if (!under) return
    const timer = setTimeout(() => setLayers((l) => ({ ...l, under: null })), FADE_MS + 100)
    return () => clearTimeout(timer)
  }, [under, shown])
  return (
    <>
      {under && <img key={under} src={coverSrc(under)} alt="" className="absolute inset-0 h-full w-full object-cover" />}
      {shown && (
        <img
          key={shown}
          src={coverSrc(shown)}
          alt=""
          decoding="sync"
          className={fade ? 'hockia-cover-in absolute inset-0 h-full w-full object-cover' : 'absolute inset-0 h-full w-full object-cover'}
          data-testid="cover-photo"
        />
      )}
    </>
  )
}
