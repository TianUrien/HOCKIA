import { useEffect, useMemo, useRef } from 'react'
import { useHockiaAiSheet, type AiFillResult, type AiScreen, type AiScreenKind } from './hockiaAiSheetStore'

/**
 * A screen tells Hockia AI where the member is (Create with Hockia AI,
 * slice 5, exports 2, 6, 10, 19 to 21). The sheet then shows "You are on:
 * <screen>", that screen's rows, and sends the screen to nl-search.
 * Pass null while the screen does not apply (still loading, wrong role).
 * `fill` (create forms): fills the form's empty fields from the member's words.
 */
export function useAiScreen(kind: AiScreenKind | null, label?: string | null, fill?: (text: string) => Promise<AiFillResult>) {
  const setScreen = useHockiaAiSheet((s) => s.setScreen)
  const clearScreen = useHockiaAiSheet((s) => s.clearScreen)
  // The latest fill without re-declaring the screen on every render.
  const fillRef = useRef(fill)
  useEffect(() => { fillRef.current = fill })
  const canFill = Boolean(fill)
  const screen = useMemo<AiScreen | null>(() => (kind ? {
    kind,
    label: label ?? null,
    ...(canFill ? { fill: (text: string) => fillRef.current?.(text) ?? Promise.resolve<AiFillResult>('failed') } : {}),
  } : null), [kind, label, canFill])
  useEffect(() => {
    if (!screen) return
    setScreen(screen)
    return () => clearScreen(screen)
  }, [screen, setScreen, clearScreen])
}
