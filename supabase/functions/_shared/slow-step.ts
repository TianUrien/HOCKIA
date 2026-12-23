/**
 * Run `onSlow` once if the work is still going after `ms`. Returns a stop
 * function to call when the work ends: it cancels a callback that has not
 * run and says whether it ran. Used for the live step that appears while
 * Hockia AI waits on the model. The callback runs in the caller's async
 * context, so request-scoped state (the step channel, the language) holds.
 */
export function slowStep(ms: number, onSlow: () => void): () => boolean {
  let ran = false
  let stopped = false
  const timer = setTimeout(() => {
    if (stopped) return
    ran = true
    try { onSlow() } catch { /* a step is never worth failing the answer */ }
  }, ms)
  return () => {
    stopped = true
    clearTimeout(timer)
    return ran
  }
}
