/**
 * A review of Hockia AI's written Spanish before the member sees it
 * (founder decision 2026-12-20, from the live run on staging).
 *
 * Why: the Spanish rules sit in the main prompt, but the model answering a
 * question does not always keep them. One run of five answers had voseo in
 * two ("podés", "probalo", "vos misma"), the member's gender in two, a
 * country taken from the language and an English word mid-sentence. A second,
 * short call whose only job is the wording catches what the first let through.
 *
 * What it never does: decide what the member is told. It may not add, drop or
 * change a fact, and the code checks what it can of that (`reviewIsSafe`). On
 * any doubt, error or timeout the member gets the original draft: this step
 * can make an answer better, never make it fail.
 *
 * The counter (`countSpanishIssues`) is for the log only: it lets us measure
 * the rules before and after the review. It works from word lists, so it
 * misses forms it does not know. A count of zero is a good sign, not proof.
 */
import { SPANISH_OUTPUT_INSTRUCTION } from './ai-language.ts'

/**
 * How long the review may take before the draft is shown instead. At low
 * effort it took 1.6 to 6.7 s in the first staging run.
 */
export const REVIEW_TIMEOUT_MS = 12_000
/**
 * Room for a 250-word answer (about 500 tokens) plus the model's reasoning,
 * which counts toward this limit. Same budget as the answer itself.
 */
export const REVIEW_MAX_TOKENS = 2560
/**
 * Low reasoning effort, for this call only; the call that answers the member
 * keeps full reasoning (founder decision). Measured on staging, twice:
 * - low effort (2026-12-20): 1.6 to 6.7 s added, no timeouts in ten answers.
 * - default effort (2026-12-21): 1.5 to 25 s added, typically 13 s, total
 *   waits up to 35 s, and two of twelve reviews timed out, so those members
 *   waited longest and got the unreviewed text (one with voseo). The extra
 *   reasoning did not make the text cleaner.
 * What fixed the wording between the runs were the rules in the prompts, so
 * a fault the review misses is fixed there, not by raising this.
 */
export const REVIEW_OUTPUT = { effort: 'low' } as const
/** The reviewed text must stay within this share of the draft's length. */
const MIN_LENGTH_RATIO = 0.7
const MAX_LENGTH_RATIO = 1.3

export const SPANISH_REVIEW_SYSTEM = [
  'You are the copy editor for Hockia AI, the assistant of HOCKIA, a field hockey platform. You receive one draft answer written in Spanish for a member. Return the same answer with its wording corrected to the rules below. You are not answering the member: you only fix how the draft is written.',
  '',
  'KEEP, exactly:',
  '- Every fact, number, date, name of a person, club, league, federation, country or city, and every step, in the same order. Do not add information, advice, warnings or examples. Do not remove any.',
  '- The structure: the same paragraphs, the same numbered or labelled blocks, the same line breaks.',
  '- The closing question or offer, with the same meaning.',
  '- Proper names and official terms in another language (a club name, "Deutscher Hockey-Bund", "Anmeldung").',
  '',
  'FIX:',
  '- Voseo, always. Rewrite every "vos" form as "tú": "podés" → "puedes", "querés" → "quieres", "tenés" → "tienes", "probalo" → "pruébalo", "fijate" → "fíjate", "contame" → "cuéntame", "vos misma" → "por tu cuenta". Never "usted".',
  '- Any word that states or assumes the member\'s gender. Reword so no gender is needed: "como ciudadano australiano" → "con tu nacionalidad australiana"; "vos misma" or "tú mismo" → "por tu cuenta"; "si estás interesada" → "si te interesa"; "bienvenido" → "te doy la bienvenida". Naming the category the member plays in ("Damas", "Caballeros") is fine and stays.',
  '- Slash doublets, role names included ("entrenadores/as", "otros jugadores/as", "delantero/a puro"): no slash in any sentence. Use gender-free wording ("el cuerpo técnico", "quienes juegan contigo", "el plantel", "quienes juegan adelante", "integrantes del club"). The only exception is a label quoted exactly as the app shows it. This is stricter than the general rules below, which allow a doublet for a role name: in an answer, none.',
  '- The international transfer is "transferencia internacional" or "pase internacional": never "transfer", "clearance" or the English term in brackets. The abbreviation ITC may stay.',
  '- English or slang where Spanish has the word: "box-to-box", "punch", "full carbono", "drag flick" (write "arrastrada").',
  '- A sentence that says nothing or contradicts itself: rewrite it only if the surrounding text makes its meaning plain, without adding any fact. If it does not, remove nothing and keep the sentence as it is.',
  '- Hockia AI describing itself as a player or coach ("priorizo control sobre pegada"): say it as advice ("prioriza el control").',
  '- Hockey words: the ball is "bocha" (never "bola" or "pelota"), the stick is "palo" (never "stick"), stick skills or hand speed are "manejo de palo". Equipment is "equipamiento", never "equipo", which means the team.',
  '- A country, nationality or consulate the draft takes from the language it is written in and not from anything stated (for example "el consulado alemán en Argentina" when nothing says the member lives in Argentina): write it without the assumption ("la embajada o el consulado de Alemania en el país donde vives"). If the draft says where the member lives or which passport they hold as a fact, keep it: you cannot know it is wrong.',
  '- English words in the middle of Spanish text ("after llegada" → "después de llegar"), except the names and terms listed under KEEP.',
  '- Grammar, agreement, accents, and a sentence that does not read ("Pedirle a alguien del club que te dejen una suma mucha credibilidad" → "Pedirle a alguien del club que te deje una referencia te da mucha más credibilidad").',
  '',
  'If the draft already follows every rule, return it unchanged, word for word.',
  '',
  'Output: the corrected answer, and nothing else, between <answer> and </answer>. Exactly one pair of those tags. Inside them only the text the member will read: no preface, no note about what you changed or did not change, no mention of a draft or of these rules, no quotation marks around it, no markdown. Write nothing before <answer> and nothing after </answer>.',
  '',
  'The full writing rules for Spanish on HOCKIA:',
  SPANISH_OUTPUT_INSTRUCTION,
].join('\n')

// ── The counter (log only) ────────────────────────────────────────────────

// JavaScript's \b does not know accented letters: these lookarounds do.
const B = '(?<![\\p{L}])'
const E = '(?![\\p{L}])'
const word = (alternatives: string) => new RegExp(`${B}(?:${alternatives})${E}`, 'giu')

/** Present-tense voseo and "sos". Future "podrás" and "estás" are tú forms and are not here. */
const VOSEO_PRESENT = word([
  'podés', 'querés', 'tenés', 'sabés', 'debés', 'ponés', 'traés', 'creés', 'leés', 'hacés', 'conocés', 'entendés',
  'aprendés', 'volvés', 'perdés', 'movés', 'resolvés', 'necesitás', 'calificás', 'jugás', 'buscás', 'pensás', 'entrás',
  'llegás', 'pasás', 'armás', 'cargás', 'sumás', 'mirás', 'contás', 'empezás', 'encontrás', 'mostrás', 'hablás',
  'trabajás', 'firmás', 'viajás', 'llevás', 'usás', 'completás', 'agregás', 'venís', 'decís', 'vivís', 'preferís',
  'sentís', 'subís', 'recibís', 'sos',
].join('|'))
const VOSEO_PRONOUN = word('vos')
const AR_STEMS = 'prob|mir|revis|arm|carg|sum|agreg|complet|busc|pens|pregunt|consult|confirm|contact|empez|cont|avis|us|llam|mand|pas|dej|anot|habl|qued|fij|and'
/** "probá", "mirá", "tené": the stress on the last syllable is the voseo imperative. */
const VOSEO_IMPERATIVE = word(`(?:${AR_STEMS})á|tené|hacé|poné|vení`)
/** "probalo", "contame", "fijate", "decime": with a pronoun attached and no accent (tú is "pruébalo", "cuéntame"). */
const VOSEO_ENCLITIC = word(`(?:${AR_STEMS})a(?:me|te|lo|la|los|las|le|les|nos)|decime|decile|pedime|pedile|escribime|escribile|hacelo|hacela|hacete|ponelo|ponela|ponete|tenelo|tenela|movete|sentite|venite|leelo`)

/** Words that state the member's gender. A role doublet ("Jugador/a") is allowed and skipped. */
const GENDERED = [
  word('(?:tú|ti|vos|usted) mism[oa]'),
  new RegExp(`${B}como (?:ciudadan|extranjer|comunitari|jugador|entrenador|árbitr|deportist)(?:o|a|or|ora)?${E}(?!/)`, 'giu'),
  word('no comunitari[oa]'),
  new RegExp(`${B}est[áa]s (?:list|preparad|interesad|registrad|inscript|inscrit|fichad|segur|decidid|habilitad)[oa]${E}`, 'giu'),
  new RegExp(`${B}bienvenid[oa]${E}(?!/)`, 'giu'),
  // "puedas estar habilitado", "cuando lo apoyas parado". Not "bocha parada"
  // (a set piece) or "el pase queda habilitado" (about a thing).
  new RegExp(`${B}(?:estar|estés|estarás|quedes|quedar|quedarás|seas|ser) habilitad[oa]${E}`, 'giu'),
  new RegExp(`${B}(?:apoyas|est[áa]s|estar|estando|quedas|quedarte) parad[oa]${E}`, 'giu'),
]

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length

/** How many voseo forms and gendered words about the member a Spanish text has (list-based). */
export function countSpanishIssues(text: string): { voseo: number; gendered: number } {
  const voseo = count(text, VOSEO_PRESENT) + count(text, VOSEO_PRONOUN) + count(text, VOSEO_IMPERATIVE) + count(text, VOSEO_ENCLITIC)
  // "como deportista" names no gender: only the forms that end in o / a count.
  const gendered = GENDERED.reduce((n, re) => n + (text.match(re) ?? []).filter((m) => !/deportista$/i.test(m)).length, 0)
  return { voseo, gendered }
}

// ── The safety check ──────────────────────────────────────────────────────

const numbers = (text: string) => (text.match(/\d+(?:[.,]\d+)*/g) ?? []).sort()
const lineCount = (text: string) => text.split('\n').filter((l) => l.trim()).length
/** Words a copy editor says about its own work, never an answer to a member. */
const REVIEW_VOICE = /(?<![\p{L}])(?:draft|borrador|sin cambios|sin modificaciones|lo devuelvo|la devuelvo|versión corregida|texto corregido|respuesta corregida|sigue las reglas|cumple (?:con )?las reglas|no changes|unchanged)(?![\p{L}])/iu

/**
 * The text between the one <answer> pair of a review reply, or null when the
 * reply is not in that shape: no tags, an unclosed tag, more than one pair, a
 * closing tag first. Anything outside the pair is dropped, which is where a
 * preface or a closing note lands. Code takes the answer; the model's word
 * that it wrote "only the answer" is not relied on.
 */
export function extractReviewedAnswer(reply: string): string | null {
  const opens = reply.match(/<answer>/g)?.length ?? 0
  const closes = reply.match(/<\/answer>/g)?.length ?? 0
  if (opens !== 1 || closes !== 1) return null
  const start = reply.indexOf('<answer>') + '<answer>'.length
  const end = reply.indexOf('</answer>')
  if (end < start) return null
  return reply.slice(start, end).trim()
}

/**
 * Why a reviewed text is not used, or null when it may replace the draft.
 * "Do not change facts" is an instruction to the model; this is the part of
 * it code can hold: nothing empty, no number added, dropped or altered, and
 * no answer that shrank or grew beyond a rewording. Names cannot be checked
 * here and are not claimed to be.
 */
export function reviewRejection(draft: string, reviewed: string): 'empty' | 'format' | 'note' | 'numbers' | 'length' | null {
  const out = reviewed.trim()
  if (!out) return 'empty'
  // No tag of ours may reach the screen, whatever the path.
  if (/<\/?\s*(?:answer|draft)\b/i.test(out)) return 'format'
  // The review's own voice. On staging (2026-12-21) one answer in twelve was
  // shown as "El draft ya sigue las reglas. Lo devuelvo sin cambios:" and then
  // the answer. The prompt forbids it; this is what holds when it happens.
  // A note adds a line the draft does not have, and the review must keep the
  // draft's lines, so more lines than the draft is never a rewording.
  if (lineCount(out) > lineCount(draft)) return 'note'
  // A note squeezed onto an existing line: it talks about the draft or the
  // rules, which an answer to a member never does unless the draft did.
  if (REVIEW_VOICE.test(out) && !REVIEW_VOICE.test(draft)) return 'note'
  const a = numbers(draft)
  const b = numbers(out)
  if (a.length !== b.length || a.some((n, i) => n !== b[i])) return 'numbers'
  const ratio = out.length / Math.max(1, draft.trim().length)
  if (ratio < MIN_LENGTH_RATIO || ratio > MAX_LENGTH_RATIO) return 'length'
  return null
}

// ── The call ──────────────────────────────────────────────────────────────

export type ReviewOutcome =
  | 'applied'          // the reviewed text replaced the draft
  | 'unchanged'        // the review returned the draft as it was
  | 'kept_draft:error' | 'kept_draft:timeout' | 'kept_draft:cut'
  | 'kept_draft:empty' | 'kept_draft:numbers' | 'kept_draft:length'
  | 'kept_draft:format' // the reply was not one <answer> pair, or a tag was left in the text
  | 'kept_draft:note'   // the review's own words were in the text

export interface SpanishReview {
  /** What the member is shown: the reviewed text, or the draft. */
  text: string
  outcome: ReviewOutcome
  ms: number
  usage: { input_tokens: number; output_tokens: number; cached_tokens: number } | null
}

type ReviewReply = {
  content?: Array<{ type: string; text?: string }>
  stop_reason?: string | null
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number }
}

/**
 * Review one Spanish draft. Never throws and never returns less than the
 * draft: every failure path hands the draft back with the reason.
 */
export async function reviewSpanishAnswer(
  draft: string,
  opts: { apiKey: string; model: string; fetchImpl?: typeof fetch; timeoutMs?: number; now?: () => number },
): Promise<SpanishReview> {
  const now = opts.now ?? Date.now
  const started = now()
  const kept = (outcome: ReviewOutcome, usage: SpanishReview['usage'] = null): SpanishReview => ({ text: draft, outcome, ms: now() - started, usage })
  let usage: SpanishReview['usage'] = null
  try {
    const res = await (opts.fetchImpl ?? fetch)('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': opts.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: opts.model,
        max_tokens: REVIEW_MAX_TOKENS,
        output_config: REVIEW_OUTPUT,
        system: [{ type: 'text', cache_control: { type: 'ephemeral' }, text: SPANISH_REVIEW_SYSTEM }],
        messages: [{ role: 'user', content: `<draft>\n${draft}\n</draft>` }],
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? REVIEW_TIMEOUT_MS),
    })
    if (!res.ok) return kept('kept_draft:error')
    const data = await res.json() as ReviewReply
    usage = {
      input_tokens: data.usage?.input_tokens ?? 0,
      output_tokens: data.usage?.output_tokens ?? 0,
      cached_tokens: data.usage?.cache_read_input_tokens ?? 0,
    }
    // A reply that hit the limit is a text with its end missing: never show it.
    if (data.stop_reason === 'max_tokens') return kept('kept_draft:cut', usage)
    const reply = (data.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('')
    const reviewed = extractReviewedAnswer(reply)
    if (reviewed === null) return kept('kept_draft:format', usage)
    // The whole draft inside the reviewed text means nothing was corrected:
    // show the draft itself, so anything written around it is not shown.
    if (reviewed.includes(draft.trim())) return { text: draft, outcome: 'unchanged', ms: now() - started, usage }
    const rejected = reviewRejection(draft, reviewed)
    if (rejected) return kept(`kept_draft:${rejected}`, usage)
    return { text: reviewed, outcome: 'applied', ms: now() - started, usage }
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    return kept(timedOut ? 'kept_draft:timeout' : 'kept_draft:error', usage)
  }
}
