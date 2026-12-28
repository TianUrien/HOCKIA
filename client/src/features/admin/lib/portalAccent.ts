import { createContext } from 'react'

/** The colour of a section's own controls. Violet everywhere; Gastos is turquoise (founder, 2026-12-24). A context, so it also reaches panels drawn outside the page. */
export const VIOLET = '#6C2BD9'
export const TURQUOISE = '#037C91'
export const PortalAccent = createContext(VIOLET)
