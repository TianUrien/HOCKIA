import { Suspense } from 'react'
import { lazyWithRetry } from '@/lib/lazyWithRetry'
import { useCreateStart } from './createStartStore'

// Its own chunk, loaded on the first open (the start-up bundle keeps its headroom).
const CreateStartSheet = lazyWithRetry(() => import('./CreateStartSheet').then((m) => ({ default: m.CreateStartSheet })))

/** The create start sheet, mounted once for the app and opened through `startCreate`. */
export function CreateStartHost() {
  const kind = useCreateStart((s) => s.kind)
  const close = useCreateStart((s) => s.close)
  if (!kind) return null
  return (
    <Suspense fallback={null}>
      <CreateStartSheet key={kind} kind={kind} onClose={close} />
    </Suspense>
  )
}
