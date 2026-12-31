/** What a request to storage-cleanup asks for. This job deletes files, so what it cannot read is refused. */
export function readOnly(body: string): { only: 'holds' | 'uploads' | null } | { error: string } {
  if (body.trim() === '') return { only: null }
  let input: unknown
  try {
    input = JSON.parse(body)
  } catch {
    return { error: 'The body is not valid JSON' }
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { error: 'The body must be a JSON object' }
  const { only } = input as { only?: unknown }
  if (only === undefined) return Object.keys(input).length === 0 ? { only: null } : { error: 'Unknown request' }
  return only === 'holds' || only === 'uploads' ? { only } : { error: 'only must be "holds" or "uploads"' }
}
