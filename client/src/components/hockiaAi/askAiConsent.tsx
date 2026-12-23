import { createRoot } from 'react-dom/client'
import { AiConsentSheet } from './AiConsentSheet'

/** Shows the sheet and resolves with the member's answer. */
export function askAiConsent(): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    root.render(<AiConsentSheet onAnswer={(allowed) => {
      resolve(allowed)
      // The sheet slides out first; then its host goes.
      setTimeout(() => { root.unmount(); host.remove() }, 600)
    }} />)
  })
}
