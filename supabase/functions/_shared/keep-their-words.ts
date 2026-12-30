// "Improve my text": a guard on the answer, after the prompt has done what it
// can. The prompt asks Hockia AI to keep the club's words and it mostly does,
// but on staging (2026-12-30) "golera" still came back as "portera", "míster"
// as "entrenadora", "fisio" as "fisioterapeuta" and "goalie" as "goalkeeper".
// A word-for-word comparison tells a spelling fix from a swapped word, and
// puts the club's word back. Sentences Hockia AI rewrote are left alone: only
// a word that took the exact place of another one is looked at. The words
// that agree with it (its article, an adjective's ending) go back with it.
// sameFacts() is the second check: numbers and negations must be the same.

const WORD = /[\p{L}\p{M}'’]+/gu
const plain = (w: string) => w.normalize('NFD').replace(/[\p{M}'’]/gu, '').toLowerCase()

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = row
  }
  return prev[b.length]
}

/**
 * True when `now` is another word in the place of `was`, not `was` spelled
 * right. A short word (an abbreviation such as "x" or "feb") may be written
 * out, an ending may change ("search" to "searching", "time" to "times"), and
 * up to two letters may differ ("arkera" to "arquera"), three in a word of nine
 * letters or more. Anything further is a different word. When this is wrong, the cost is a misspelling left as the
 * club wrote it, never a word of theirs lost.
 */
export function isAnotherWord(was: string, now: string): boolean {
  const a = plain(was), b = plain(now)
  if (a === b || a.length < 4) return false
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  if (long.startsWith(short) && long.length - short.length <= 3) return false
  return distance(a, b) > (Math.min(a.length, b.length) >= 9 ? 3 : 2)
}

// Small words and endings that follow the gender or sound of the word next to them.
const ARTICLE = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'a', 'an', 'del', 'al'])
const ENDING = /(os|as|o|a)$/

// Words that turn a sentence around. Counted, not understood: one more or one fewer is enough to stop.
const NEGATION = /^(no|not|sin|ni|without|nor|neither|nunca|jamas|never|tampoco|nadie|nada|ningun|ninguna|ninguno|none|nobody|nothing|cannot|(do|does|did|is|are|was|were|wo|ca|have|has|had|would|should|could|must)nt)$/

/**
 * The answer may not lose, add or change a number, nor lose or add a "no".
 * When it does there is no improved text: the club keeps its own and is told
 * it did not work, which is better than a pay or a requirement changed
 * quietly. Numbers are compared as one run of digits in order, so "1450",
 * "1.450" and "1 450" are the same and "900" is never "1900". A number the
 * answer writes as a word ("3" to "three") also stops it: rare, and safe.
 */
export function sameFacts(original: string, answer: string): boolean {
  const digits = (t: string) => (t.match(/\d/g) ?? []).join('')
  // "sino" is often "si no" written together; both sides are read the same way so fixing it is not a change.
  const nots = (t: string) => words(t.replace(/\bsino\b/gi, 'si no')).filter((x) => NEGATION.test(x.key)).length
  return digits(original) === digits(answer) && nots(original) === nots(answer)
}

/** `original` and `answer` as words, with where each sits in its text. */
const words = (text: string) => Array.from(text.matchAll(WORD), (m) => ({ w: m[0], at: m.index ?? 0, key: plain(m[0]) }))

/**
 * The answer with the club's own word back wherever Hockia AI put another
 * word in its place. Everything else in the answer stays: its spelling fixes,
 * its capitals, its punctuation, its new sentences.
 * Not covered, and left to the prompt: a verb put in another person ("querés"
 * to "quieres" is one letter away, like a spelling fix).
 */
export function keepTheirWords(original: string, answer: string): string {
  const a = words(original), b = words(answer)
  // Too long to compare word by word in a request: the prompt alone has to do (a description holds about 400 words).
  if (a.length === 0 || b.length === 0 || a.length * b.length > 1_000_000) return answer
  // Longest common run of words, by table.
  const n = a.length, m = b.length
  const lcs: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i].key === b[j].key ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  // Walk it: between two words both texts share, the same number of words on each side means word for word.
  const back: { at: number; len: number; word: string }[] = []
  let i = 0, j = 0, gi = 0, gj = 0
  const closeGap = () => {
    // The same number of words on each side is word for word. Otherwise small words came or went
    // ("search goalie" to "searching for a goalkeeper"): then the words of four letters or more are
    // paired in order, when each side has the same number of them.
    let was_ = a.slice(gi, i), now_ = b.slice(gj, j)
    if (was_.length !== now_.length) {
      was_ = was_.filter((x) => x.key.length >= 4)
      now_ = now_.filter((x) => x.key.length >= 4)
    }
    if (was_.length === now_.length) {
      const put = (was: typeof a[number], now: typeof b[number]) => {
        const first = now.w[0], upper = first !== first.toLowerCase() && was.w[0] === was.w[0].toLowerCase()
        back.push({ at: now.at, len: now.w.length, word: upper ? was.w[0].toUpperCase() + was.w.slice(1) : was.w })
      }
      const swapped = was_.map((was, k) => isAnotherWord(was.w, now_[k].w))
      was_.forEach((was, k) => {
        const now = now_[k]
        // The words that agree with a swapped one ("una habitación compartida") go back with it ("un cuarto compartido").
        const agrees = was.key !== now.key && (swapped[k - 1] || swapped[k + 1]) && (ARTICLE.has(was.key) && ARTICLE.has(now.key) || was.key.length >= 4 && was.key.replace(ENDING, '') === now.key.replace(ENDING, ''))
        if (swapped[k] || agrees) put(was, now)
      })
    }
    gi = i + 1
    gj = j + 1
  }
  while (i < n && j < m) {
    // On a tie the answer moves first, so a small word it added ("for", "a") stays inside the gap of the word it belongs to.
    if (a[i].key === b[j].key) { closeGap(); i++; j++ } else if (lcs[i + 1][j] > lcs[i][j + 1]) i++
    else j++
  }
  i = n; j = m; closeGap()
  let out = answer
  for (const r of back.sort((x, y) => y.at - x.at)) out = out.slice(0, r.at) + r.word + out.slice(r.at + r.len)
  return out
}
