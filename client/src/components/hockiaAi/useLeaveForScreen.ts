import { useCallback } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useHockiaAiSheet } from './hockiaAiSheetStore'

/**
 * From an answer to a screen of the app (a person, a role, a list). On the
 * phone the sheet covers the app, so the screen opened behind it (iPhone
 * review 2026-12-20): close it first, and wait for the page to be back in its
 * place, so Back and the swipe find it as the member left it. The side panel
 * on the web stays open beside the page.
 */
export function useLeaveForScreen(): (to: string) => void {
  const navigate = useNavigate()
  return useCallback((to: string) => {
    const { open, close } = useHockiaAiSheet.getState()
    if (open && !window.matchMedia?.('(min-width: 1024px)').matches) flushSync(close)
    navigate(to)
  }, [navigate])
}
