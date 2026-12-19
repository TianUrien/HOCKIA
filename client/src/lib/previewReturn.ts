import { useEffect, useRef } from 'react'
import { savedScroll } from '@/hooks/useScrollRestore'

/**
 * Back from a chat opened in the Community preview returns to that member
 * (UX lead 2026-12-19). The preview has no URL of its own, so Back alone would
 * land on the list behind it and lose "11 of 23".
 */
interface LeftPreview {
  /** The history entry of the screen the preview was open on. */
  key: string
  memberId: string
  /** The deck it was part of, and its label. */
  ids: string[]
  label: string
}

let left: LeftPreview | null = null

export function rememberPreview(preview: LeftPreview): void {
  left = preview
}

const GIVE_UP_MS = 3000

/**
 * Opens the preview the member left for a chat, once the page is back at its
 * place (an open preview holds the page still). `open` says whether it could.
 */
export function usePreviewOnReturn(open: (preview: LeftPreview) => boolean): void {
  const latest = useRef(open)
  useEffect(() => { latest.current = open })

  useEffect(() => {
    // This entry again after leaving it for the chat: the member came back.
    const key = (window.history.state as { key?: string } | null)?.key ?? 'default'
    if (left?.key !== key) return
    const since = Date.now()
    const tick = () => {
      const late = Date.now() - since > GIVE_UP_MS
      if (!late && Math.abs(window.scrollY - savedScroll(key)) > 2) return
      if (left && latest.current(left)) stop(true)
      else if (late) stop(true)
    }
    const timer = window.setInterval(tick, 50)
    const stop = (forget: boolean) => { window.clearInterval(timer); if (forget) left = null }
    // The member is already doing something else with the list.
    const takeOver = () => stop(true)
    window.addEventListener('touchstart', takeOver, { once: true, passive: true })
    window.addEventListener('wheel', takeOver, { once: true, passive: true })
    return () => {
      stop(false)
      window.removeEventListener('touchstart', takeOver)
      window.removeEventListener('wheel', takeOver)
    }
  }, [])
}
