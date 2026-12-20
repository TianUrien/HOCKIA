import { useEffect, useState } from 'react'
import { setStatusBarForBackground } from '@/lib/nativeUi'
import { afterPaint } from '@/lib/afterPaint'
import { useNavChrome } from '@/lib/navChrome'

/** Height of the compact header under the safe area (Figma PR10/PR11). */
export const COMPACT_HEADER_PX = 52

/** True once `ref`'s bottom edge has passed under the compact header. */
export function useScrolledPast(ref: React.RefObject<HTMLElement | null>): boolean {
  const [past, setPast] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setPast(!e.isIntersecting), { rootMargin: `-${COMPACT_HEADER_PX + 48}px 0px 0px 0px` })
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  return past
}

/**
 * Status bar over a photo hero (Batch C, 2026-10-21): light glyphs while the
 * dark hero sits under the status bar, dark once the white compact glass
 * header appears; dark again on leaving. Native only (a web no-op).
 *
 * Under a PushStack the hero stays mounted while a white screen covers it, so
 * the glyphs are dark for as long as that screen is over the status bar. Read
 * outside React: the switch lands mid-slide and must not render the profile.
 *
 * Turning light waits for the cover to be painted: the phone changes its glyphs
 * at once while the page still has a frame to draw, so for a moment they were
 * white on the light loading shapes (films, 2026-12-17).
 */
export function useHeroStatusBar(compactVisible: boolean): void {
  useEffect(() => {
    const onLight = () => compactVisible || useNavChrome.getState().leafOverStatusBar
    const apply = () => { void setStatusBarForBackground(onLight() ? 'light-bg' : 'dark-bg') }
    let cancel = () => {}
    if (onLight()) apply()
    else cancel = afterPaint(apply)
    const unsubscribe = useNavChrome.subscribe((s, prev) => { if (s.leafOverStatusBar !== prev.leafOverStatusBar) apply() })
    return () => { cancel(); unsubscribe() }
  }, [compactVisible])
  useEffect(() => () => { void setStatusBarForBackground('light-bg') }, [])
}

/**
 * A white screen drawn over a profile's dark cover without a PushStack (brand
 * Edit profile): the clock is dark while it is open, and the cover's own hook
 * turns it light again when it closes (iPhone check of 1.3.30, fault 40).
 */
export function useWhiteScreenOverCover(): void {
  useEffect(() => {
    useNavChrome.getState().setLeafOverStatusBar(true)
    void setStatusBarForBackground('light-bg')
    return () => { useNavChrome.getState().setLeafOverStatusBar(false) }
  }, [])
}
