import { createContext } from 'react'

/**
 * True for everything drawn inside a BottomSheet. A sheet clips what leaves
 * its box, so a control that would float a list over the page (the city
 * suggestions) puts it in the flow instead (Samsung review 2026-12-22: one
 * and a half of five cities visible, the rest out of reach).
 */
export const InSheetContext = createContext(false)
