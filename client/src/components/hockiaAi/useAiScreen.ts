import { useEffect, useMemo } from 'react'
import { useHockiaAiSheet, type AiScreen, type AiScreenKind } from './hockiaAiSheetStore'

/**
 * A screen tells Hockia AI where the member is (Create with Hockia AI,
 * slice 5, exports 2, 6, 10, 19 to 21). The sheet then shows "You are on:
 * <screen>", that screen's rows, and sends the screen to nl-search.
 * Pass null while the screen does not apply (still loading, wrong role).
 */
export function useAiScreen(kind: AiScreenKind | null, label?: string | null) {
  const setScreen = useHockiaAiSheet((s) => s.setScreen)
  const clearScreen = useHockiaAiSheet((s) => s.clearScreen)
  const screen = useMemo<AiScreen | null>(() => (kind ? { kind, label: label ?? null } : null), [kind, label])
  useEffect(() => {
    if (!screen) return
    setScreen(screen)
    return () => clearScreen(screen)
  }, [screen, setScreen, clearScreen])
}
