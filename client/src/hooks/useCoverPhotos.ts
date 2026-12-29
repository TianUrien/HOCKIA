import { useEffect, useMemo, useState } from 'react'
import { getImageUrl } from '@/lib/imageUrl'
import { isLowResCover } from '@/lib/coverQuality'

type Photo = 'ok' | 'small' | 'broken'

/** What this visit already decoded, so coming back shows the photo at once. */
const known = new Map<string, 'ok' | 'small'>()

export function coverSrc(url: string): string {
  return getImageUrl(url, 'lightbox') ?? url
}

function load(url: string, done: (result: Photo) => void) {
  const img = new Image()
  const finish = () => {
    const result = isLowResCover(img.naturalWidth) ? 'small' : 'ok'
    known.set(url, result)
    done(result)
  }
  img.onload = () => {
    if (typeof img.decode === 'function') img.decode().then(finish, finish)
    else finish()
  }
  img.onerror = () => done('broken')
  img.src = coverSrc(url)
}

/** Start on a photo that will probably be the cover, before it is known for sure. */
export function usePreloadCover(url: string | null | undefined) {
  useEffect(() => { if (url && !known.has(url)) load(url, () => {}) }, [url])
}

/**
 * The photos of a profile cover, judged BEFORE they are shown: the cover keeps
 * its colour until a photo is downloaded and decoded, and a photo that fails
 * (or, with `dropSmall`, one too narrow for a cover) is never put up and then
 * taken away. The first photo loads alone; the others follow it.
 */
export function useCoverPhotos(urls: string[], { dropSmall = false, onlyFirst = false }: { dropSmall?: boolean; onlyFirst?: boolean } = {}) {
  const [results, setResults] = useState<ReadonlyMap<string, Photo>>(() => new Map(known))
  const usable = (url: string) => {
    const result = results.get(url)
    return result !== 'broken' && !(dropSmall && result === 'small')
  }
  const key = urls.join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const photos = useMemo(() => urls.filter(usable), [key, results, dropSmall])
  const first = photos[0]
  const firstReady = first !== undefined && results.has(first)
  const settled = photos.every((url) => results.has(url))

  useEffect(() => {
    let cancelled = false
    const todo = (firstReady ? (onlyFirst ? [] : photos) : photos.slice(0, 1)).filter((url) => !results.has(url))
    for (const url of todo) {
      load(url, (result) => {
        if (!cancelled) setResults((prev) => (prev.get(url) === result ? prev : new Map(prev).set(url, result)))
      })
    }
    return () => { cancelled = true }
    // Only when the photos change or the first one is in: a result in between
    // must not restart the downloads still running.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, first, firstReady])

  return { photos, settled, isReady: (url: string | null | undefined) => Boolean(url && results.has(url) && usable(url)) }
}

/**
 * What the club is told in its own photo screen when its first photo is too
 * narrow for the cover (fault 84): 'next' = the cover shows a later photo,
 * 'none' = no photo is wide enough and the cover shows the club's colours.
 * Null while the photos are still being measured, or when nothing is wrong.
 */
export function useCoverTooSmall(urls: string[]): 'next' | 'none' | null {
  const { photos, isReady } = useCoverPhotos(urls, { dropSmall: true, onlyFirst: true })
  if (!urls.length || known.get(urls[0]) !== 'small') return null
  if (photos.length === 0) return 'none'
  return isReady(photos[0]) ? 'next' : null
}
