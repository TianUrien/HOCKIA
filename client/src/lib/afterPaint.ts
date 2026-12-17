/** Runs `fn` once the current render is on screen. Returns a cancel. */
export function afterPaint(fn: () => void): () => void {
  let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(fn) })
  return () => cancelAnimationFrame(frame)
}
