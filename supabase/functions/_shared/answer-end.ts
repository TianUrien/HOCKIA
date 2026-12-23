/**
 * How a Hockia AI text answer ends when the model stops at its output limit.
 *
 * The answer is written inside a tool call, so a reply that stops at the
 * limit arrives as half a message or as no message at all. Before
 * 2026-12-20 both were shown to the member as a finished answer.
 *
 * The numbers go together, and they include the model's reasoning. Newer
 * Claude models reason before they write and that counts toward the limit: on
 * staging (2026-12-20) answers of about 300 tokens cost 613 to 1,106 in all,
 * at about 63 tokens a second, 9 to 18 s. The reasoning is kept on purpose
 * (founder, 2026-12-20: the answer has to solve what was asked, a few seconds
 * more is fine), so the limit gives it room: more than twice the longest run
 * seen. ANSWER_MAX_TOKENS must finish inside ANSWER_TIMEOUT_MS even at the
 * slower 53 tokens a second production has logged. Raise one and the other
 * has to follow, or long answers turn into timeouts. Do not lower the
 * reasoning effort here to save tokens without asking.
 */
export const ANSWER_MAX_TOKENS = 2560
export const ANSWER_TIMEOUT_MS = 60000

/** Shown when the model produced nothing a member can read. In nl-search-es.ts too. */
export const ANSWER_EMPTY_MESSAGE = "I couldn't generate an answer. Try rephrasing your question."
/** Shown when the answer stopped at the limit with no complete part to keep. In nl-search-es.ts too. */
export const ANSWER_CUT_MESSAGE = 'That answer got too long to finish. Try again, or ask about one part of it.'

/** Under this many characters a kept part reads as a fragment, not as an answer. */
const MIN_KEPT_CHARS = 80

/** A full stop that does not end a sentence. */
const OPEN_ABBREVIATION = /(?:\b(?:e\.g|i\.e|vs|approx|incl|no)|\b[A-Z])\.$/
/** A line that is only a list marker ("4.", "-"): its item never arrived. */
const BARE_MARKER = /^\s*(?:\d+[.)]|[-•*])\s*$/

/**
 * The part of a cut answer that ends on a complete sentence or list item,
 * or null when nothing worth showing is left. Never adds words.
 */
export function completePart(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const source = text.replace(/\s+$/, '')
  if (!source) return null

  // Every place the text could end: after a sentence, or at the end of a line.
  const ends: number[] = []
  const sentenceEnd = /[.!?…]["'”’)\]]*(?=\s)/g
  for (let m = sentenceEnd.exec(source); m; m = sentenceEnd.exec(source)) ends.push(m.index + m[0].length)
  for (let i = source.indexOf('\n'); i !== -1; i = source.indexOf('\n', i + 1)) ends.push(i)

  for (const end of [...new Set(ends)].sort((a, b) => b - a)) {
    const kept = withoutBareMarkers(source.slice(0, end))
    // A lead-in ("You will need:") whose list never arrived, or an
    // abbreviation: end one sentence earlier instead.
    if (kept.endsWith(':') || OPEN_ABBREVIATION.test(kept)) continue
    if (kept.length >= MIN_KEPT_CHARS) return kept
  }
  return null
}

/** Drops trailing lines that hold only a list marker. */
function withoutBareMarkers(part: string): string {
  const lines = part.replace(/\s+$/, '').split('\n')
  while (lines.length > 0 && (lines[lines.length - 1].trim() === '' || BARE_MARKER.test(lines[lines.length - 1]))) lines.pop()
  return lines.join('\n').replace(/\s+$/, '')
}
