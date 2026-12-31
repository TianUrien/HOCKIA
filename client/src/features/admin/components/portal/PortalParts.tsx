/**
 * New admin portal: the pieces every page draws the same way. Colour never
 * speaks alone: each status has its own icon and its words.
 */
import { useContext, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { PortalAccent } from '../../lib/portalAccent'
import { TONE_FILL, MIN_CASES, blockLabels, monthName, n, percent, shortMonth, verdictWords, type Compared, type Verdict } from '../../lib/portal'


export function StatusIcon({ tone, size = 18 }: { tone: Verdict; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tone === 'yellow' ? '#17171C' : '#fff'} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" className="flex-none" aria-hidden="true">
      <circle cx={12} cy={12} r={11} fill={TONE_FILL[tone]} stroke="none" />
      {tone === 'green' ? <path d="m7.5 12.3 3 3 6-6.3" /> : tone === 'yellow' ? <path d="M7.5 12h9" /> : <path d="M12 7v6M12 16.6v.1" />}
    </svg>
  )
}

const CHIP: Record<Verdict, string> = {
  green: 'bg-[#DCFCE7] text-[#14693A]',
  yellow: 'bg-[#FFF1BF] text-[#6B4B00]',
  red: 'bg-[#FDE4E4] text-[#B01818]',
}

/** Status chip. `null` is grey: against a goal there are too few cases; against the month before there is nothing to compare with. */
export function Chip({ tone, against, empty = against === 'goal' ? 'Pocos casos' : 'Sin comparación', short = false, say, brief }: { tone: Verdict | null; against: 'goal' | 'before'; empty?: string; short?: boolean; say?: string; brief?: string }) {
  if (!tone) {
    return <span className="inline-flex h-[30px] flex-none items-center whitespace-nowrap rounded-full bg-[#ECECF1] px-[13px] text-[14.5px] font-semibold text-[#4A4A55]">{empty}</span>
  }
  // `say`: this card has its own words for the verdict. `brief`: how they start, for narrow cards.
  const words = say ? { long: say, short: brief ?? say } : verdictWords(tone, against)
  const rest = words.long.slice(words.short.length)
  return (
    <span className={`inline-flex h-[30px] flex-none items-center gap-[7px] whitespace-nowrap rounded-full pl-[9px] pr-[13px] text-[14.5px] font-semibold ${CHIP[tone]}`}>
      <StatusIcon tone={tone} />
      <span>
        {words.short}
        {/* Under 1280 the short word; the full phrase stays for screen readers. */}
        {rest && (short ? <span className="sr-only">{rest}</span> : <><span className="hidden xl:inline">{rest}</span><span className="sr-only xl:hidden">{rest}</span></>)}
      </span>
    </span>
  )
}

/** `spot`: its address in lib/portalMap.ts, so the search can open the page at this card. */
export function Card({ children, className = '', spot }: { children: ReactNode; className?: string; spot?: string }) {
  return <section data-portal-spot={spot} className={`min-w-0 rounded-[20px] border border-[#E6E6EB] bg-white px-5 py-5 sm:px-6 sm:py-[22px] ${className}`}>{children}</section>
}

/**
 * Meter against a goal: red up to three quarters of the goal, yellow up to the
 * goal, green after. The goal sits at 60% of the width; a value past the end
 * stays at the end with its number. `bare`: the card already prints the number.
 * `whole`: the bar goes from 0 to 100, so a percentage sits where it is.
 */
export function Meter({ value, goal, bare = false, whole = false, unit = '', goalNote = '' }: { value: number; goal: number; bare?: boolean; whole?: boolean; unit?: string; goalNote?: string }) {
  const end = whole ? goal : 60
  const at = Math.min(100, Math.max(0.5, (value / goal) * end))
  const label = Math.min(96, Math.max(2, at))
  return (
    <div className={`relative mb-3 h-[74px] ${bare ? '-mt-3' : 'mt-3.5'}`} role="img" aria-label={`${n(value)}${unit}. Meta ${n(goal)}${unit}${goalNote}.`}>
      <div className="absolute left-0 top-[34px] h-3.5 rounded-l-[7px] bg-[#F6B5B5]" style={{ width: `calc(${end * 0.75}% - 2px)` }} />
      <div className="absolute top-[34px] h-3.5 bg-[#FADB74]" style={{ left: `${end * 0.75}%`, width: `calc(${end * 0.25}% - 2px)` }} />
      {end < 100 && <div className="absolute right-0 top-[34px] h-3.5 rounded-r-[7px] bg-[#96D3AB]" style={{ left: `${end}%` }} />}
      {!bare && <span className="absolute top-0 -translate-x-1/2 whitespace-nowrap text-[19px] font-extrabold" style={{ left: `${label}%` }}>{n(value)}{unit}</span>}
      <span className="absolute top-[26px] h-[30px] w-1 -translate-x-1/2 rounded-sm bg-[#17171C] shadow-[0_0_0_2px_#fff]" style={{ left: `${at}%` }} />
      <span className="absolute top-[56px] -translate-x-1/2 whitespace-nowrap text-[14.5px] text-[#5B5B66]" style={{ left: `${Math.min(92, end)}%` }}>Meta {n(goal)}{unit}{goalNote}</span>
    </div>
  )
}

export interface MonthBar {
  month: string
  /** What the bar measures and prints. */
  value: number
  /** By the colour rule; null = a plain count, in violet. */
  tone: Verdict | null
  complete: boolean
  /** For screen readers: "31 de 55". */
  detail?: string
}

const LIGHT: Record<Verdict, string> = { green: '#96D3AB', yellow: '#FADB74', red: '#F6B5B5' }

/** One bar a month. A month that is not over is lighter and has an asterisk. A list says the same for screen readers. */
export function MonthBars({ bars, goal, unit = '' }: { bars: MonthBar[]; goal?: number; unit?: string }) {
  // Pointer or tap: how many cases are behind a bar. The list below says it to screen readers.
  const [shown, setShown] = useState<number | null>(null)
  const detail = shown == null ? null : bars[shown]
  const max = Math.max(1, goal ?? 0, ...bars.map((b) => b.value))
  const height = (value: number) => Math.round((value / max) * 140)
  return (
    <div className="mt-4">
      {/* With a goal, the bars leave room for its label on the left. */}
      <div className={`relative flex h-[166px] items-end gap-2 border-b border-[#DEDEE4] ${goal != null ? 'pl-[62px]' : ''}`} aria-hidden="true">
        {goal != null && (
          <div className="absolute inset-x-0 z-10 border-t-2 border-dashed border-[#17171C]" style={{ bottom: height(goal) }}>
            <span className="absolute bottom-0.5 left-0 text-[14.5px] font-bold leading-tight">Meta {n(goal)}{unit}</span>
          </div>
        )}
        {bars.map((b, i) => {
          const h = Math.max(2, height(b.value))
          // Next to a goal line a tall bar carries its number inside, clear of the line.
          const inside = goal != null && h >= 40
          const white = inside && b.complete && b.tone !== 'yellow'
          return (
            <div key={b.month} onMouseEnter={() => setShown(i)} onMouseLeave={() => setShown(null)} onClick={() => setShown(i)} className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-end">
              {!inside && <span className="relative z-10 mb-1 bg-white px-0.5 text-[15.5px] font-bold leading-none">{n(b.value)}{unit}</span>}
              <span className={`flex w-full max-w-[62px] items-end justify-center rounded-t-md pb-2 text-[15.5px] font-bold leading-none ${white ? 'text-white' : 'text-[#17171C]'}`} style={{ height: h, padding: inside ? undefined : 0, background: b.tone ? (b.complete ? TONE_FILL : LIGHT)[b.tone] : b.complete ? '#6C2BD9' : '#C9B2F2' }}>{inside ? `${n(b.value)}${unit}` : null}</span>
            </div>
          )
        })}
      </div>
      <div className={`mt-1.5 flex gap-2 text-center text-[14.5px] text-[#5B5B66] ${goal != null ? 'pl-[62px]' : ''}`} aria-hidden="true">
        {bars.map((b) => <span key={b.month} className="min-w-0 flex-1">{shortMonth(b.month)}{b.complete ? '' : '*'}</span>)}
      </div>
      {bars.some((b) => b.detail) && (
        <p className="mt-1.5 h-5 text-center text-[14.5px] font-semibold leading-5" aria-hidden="true" data-testid="bar-detail">
          {detail?.detail && `${monthName(detail.month).replace(/^./, (c) => c.toUpperCase())}: ${detail.detail}`}
        </p>
      )}
      <ul className="sr-only">
        {bars.map((b) => <li key={b.month}>{monthName(b.month)}{b.complete ? '' : ', sin completar'}: {n(b.value)}{unit}{b.detail ? ` (${b.detail})` : ''}</li>)}
      </ul>
    </div>
  )
}

/**
 * Horizontal bars with a name and a number. `muted`: we do not know the
 * answer. `of`: the whole the rows are part of; each row then says its share.
 * `text`: what the row says instead of its number ("72%", "9 de 12").
 * `max`: the longest bar, when the rows are split in two lists.
 * `fit`: the names take only the width of the longest one.
 */
export function RowBars({ rows, of, max: longest, fit = false }: { rows: { label: string; n: number; text?: string; tone?: 'muted' | Verdict }[]; of?: number; max?: number; fit?: boolean }) {
  const accent = useContext(PortalAccent)
  const max = longest ?? Math.max(1, ...rows.map((r) => r.n))
  return (
    <dl className={`mt-1 ${fit ? 'grid grid-cols-[max-content_1fr_auto] items-center gap-x-4' : ''}`}>
      {rows.map((r) => (
        <div key={r.label} className={fit ? 'contents' : 'flex items-center gap-3 py-[9px]'}>
          <dt className={`text-[16px] leading-snug ${fit ? 'py-[9px]' : 'w-[42%] flex-none sm:w-[40%]'}`}>{r.label}</dt>
          <span className="flex-1" aria-hidden="true">
            {r.n > 0 && <span className={`block h-[18px] rounded-r-md ${r.tone === 'muted' ? 'bg-[#B8B8C1]' : ''}`} style={{ width: `${(r.n / max) * 100}%`, minWidth: 2, background: r.tone === 'muted' ? undefined : r.tone ? TONE_FILL[r.tone] : accent }} />}
          </span>
          <dd className="flex flex-none items-baseline justify-end text-right text-[16px]">
            <span className={`min-w-12 whitespace-nowrap ${of == null ? 'font-bold' : 'text-[#5B5B66]'}`}>{r.text ?? n(r.n)}</span>
            {of != null && <span className="w-[56px] font-bold">{of < MIN_CASES ? '' : percent(r.n, of)}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

const Rate = ({ share }: { share: Compared }) => (share.tone ? <Judged value={share.text} tone={share.tone} /> : <>{share.text}</>)
const Bar = ({ size }: { size: number }) => (size > 0 ? <span className="block h-[18px] rounded-r-md bg-[#6C2BD9]" style={{ width: `${size * 100}%`, minWidth: 2 }} /> : null)

/** Phone only. Each row takes two lines: name, count and share, then the bar and "Antes 78%". `size`: the bar, from 0 to 1. */
export function PhoneRows({ caption, rows, last }: {
  caption: string
  rows: { label: string; n?: number; size: number; share: Compared; noBefore?: string }[]
  last?: { label: string; bar: ReactNode; n?: number }
}) {
  return (
    <ul className="mt-2 text-[16px] sm:hidden" aria-label={caption}>
      {rows.map((row) => (
        <li key={row.label} className="border-b border-[#ECECF1] py-2.5 last:border-0">
          <div className="flex min-h-[30px] items-center gap-2.5">
            <span className="flex-1 leading-snug">{row.label}</span>
            {row.n != null && <span className="text-[#5B5B66]">{n(row.n)}</span>}
            <span className="min-w-[46px] whitespace-nowrap text-right font-bold"><Rate share={row.share} /></span>
          </div>
          <div className="mt-1.5 flex items-center gap-3">
            <span className="flex-1" aria-hidden="true"><Bar size={row.size} /></span>
            <span className="min-w-[92px] flex-none whitespace-nowrap text-right text-[14.5px] text-[#5B5B66]">{row.share.before ? `Antes ${row.share.before}` : row.noBefore}</span>
          </div>
        </li>
      ))}
      {last && (
        <li className="py-2.5">
          <div className="flex min-h-[30px] items-center gap-2.5"><span className="flex-1 leading-snug">{last.label}</span>{last.n != null && <span className="text-[#5B5B66]">{n(last.n)}</span>}</div>
          <div className="mt-1.5">{last.bar}</div>
        </li>
      )}
    </ul>
  )
}

/**
 * What people did: a violet bar, the count, its share, and the same share a
 * month earlier. On a phone, PhoneRows. `noBefore`: what stands there when there is
 * nothing earlier. `last`: a row with its own words where the bar goes.
 */
export function CompareTable({ caption, head, rows, last }: {
  caption: string
  head: [string, string, string, string]
  rows: { label: string; n: number; share: Compared; noBefore?: string }[]
  last?: { label: string; bar: ReactNode; n?: number }
}) {
  const max = Math.max(1, ...rows.map((row) => row.n))
  const cell = 'py-2.5 pl-3 text-right'
  return (
    <>
      <PhoneRows caption={caption} last={last} rows={rows.map((row) => ({ ...row, size: row.n / max }))} />
      <table className="mt-3 hidden w-full border-collapse text-[16px] sm:table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-[#DEDEE4] text-[14.5px] text-[#5B5B66]">
            <th scope="col" className="w-[24%] pb-2.5 pr-3 text-left font-semibold">{head[0] || <span className="sr-only">Qué hicieron</span>}</th>
            <td />
            {head.slice(1).map((h) => <th key={h} scope="col" className="whitespace-nowrap pb-2.5 pl-3 text-right font-semibold">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row" className="py-2.5 pr-3 text-left font-normal leading-snug">{row.label}</th>
              <td className="w-[42%]" aria-hidden="true"><Bar size={row.n / max} /></td>
              <td className={`${cell} text-[#5B5B66]`}>{n(row.n)}</td>
              <td className={`${cell} whitespace-nowrap font-bold`}><Rate share={row.share} /></td>
              <td className={`${cell} text-[#5B5B66]`}>{row.share.before ?? row.noBefore ?? 'Sin datos'}</td>
            </tr>
          ))}
          {last && (
            <tr>
              <th scope="row" className="py-2.5 pr-3 text-left font-normal leading-snug">{last.label}</th>
              <td className="max-w-0 whitespace-nowrap">{last.bar}</td>
              {last.n != null && <td className={`${cell} text-[#5B5B66]`}>{n(last.n)}</td>}
            </tr>
          )}
        </tbody>
      </table>
    </>
  )
}

/** A bar whose width is the share, "x de y" and the share. Without a colour the bar is pale, or violet when `plain`. Under 30 cases, no percentage. */
export function ShareBars({ rows }: { rows: { label: string; part: number; whole: number; rate: number | null; tone: Verdict | null; plain?: boolean }[] }) {
  return (
    <dl className="mt-2">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-3 py-[9px] text-[16px]">
          <dt className="w-[30%] flex-none leading-snug">{r.label}</dt>
          <span className="flex-1" aria-hidden="true">{r.rate != null && <span className="block h-[18px] rounded-r-md" style={{ width: `${r.rate}%`, minWidth: 2, background: r.tone ? TONE_FILL[r.tone] : r.plain ? '#6C2BD9' : '#D3CBE3' }} />}</span>
          <dd className="flex-none whitespace-nowrap text-right"><span className={r.rate == null || r.whole < MIN_CASES ? 'font-bold' : 'text-[#5B5B66]'}>{n(r.part)} de {n(r.whole)}</span>{r.rate != null && r.whole >= MIN_CASES && <span className="inline-block w-[52px] font-bold">{percent(r.part, r.whole)}</span>}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Upright bars of percentages: the current one in its colour, the earlier ones in pale violet. A list says the same for screen readers. */
export function RateBars({ groups }: { groups: { label: string; bars: { rate: number | null; tone: Verdict | null; now?: boolean; said: string }[] }[] }) {
  const max = Math.max(1, ...groups.flatMap((g) => g.bars.map((b) => b.rate ?? 0)))
  return (
    <div>
      <div className="mt-4 flex h-[176px] items-end gap-2 border-b border-[#DEDEE4] sm:gap-4" aria-hidden="true">
        {groups.map((g) => (
          <div key={g.label} className="flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 sm:gap-1.5">
            {g.bars.map((b, i) => (
              <div key={i} className="flex h-full min-w-0 max-w-[58px] flex-1 flex-col items-center justify-end">
                <span className={`mb-1 whitespace-nowrap text-[13px] tracking-tight sm:text-[15.5px] sm:tracking-normal ${b.now ? 'font-bold text-[#17171C]' : 'font-semibold text-[#5B5B66]'}`}>{b.rate == null ? '' : `${b.rate}%`}</span>
                <span className="w-full rounded-t-md" style={{ height: b.rate == null ? 0 : Math.max(2, (b.rate / max) * 146), background: b.now ? (b.tone ? TONE_FILL[b.tone] : '#6C2BD9') : '#D3CBE3' }} />
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-2 text-center text-[12.5px] tracking-tight text-[#5B5B66] sm:gap-4 sm:text-[14.5px] sm:tracking-normal" aria-hidden="true">
        {groups.map((g) => <span key={g.label} className="min-w-0 flex-1 whitespace-nowrap">{g.label}</span>)}
      </div>
      <ul className="sr-only">{groups.map((g) => <li key={g.label}>{g.label}: {g.bars.map((b) => b.said).join('. ')}</li>)}</ul>
    </div>
  )
}

/** One bar split in parts, with its numbers under it. */
export function SplitBar({ parts }: { parts: { label: string; n: number; color: string }[] }) {
  const whole = parts.reduce((sum, p) => sum + p.n, 0)
  return (
    <div className="mt-3.5">
      <div className="flex h-[30px] gap-1" aria-hidden="true">
        {parts.filter((p) => p.n > 0).map((p) => <span key={p.label} className="rounded-md" style={{ flex: `${p.n} 1 0`, minWidth: 8, background: p.color }} />)}
      </div>
      <dl className="mt-3 flex flex-wrap gap-x-7 gap-y-2 text-[16px] text-[#3F3F49]">
        {parts.map((p) => (
          <div key={p.label} className="flex items-center gap-2">
            <span className="h-3.5 w-3.5 flex-none rounded" style={{ background: p.color }} aria-hidden="true" />
            <dt>{p.label}:</dt><dd>{n(p.n)} <b className="ml-1.5 text-[#17171C]">{whole < MIN_CASES ? '' : percent(p.n, whole)}</b></dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** `stacked`: on a phone the share goes under the count, so more columns fit.
 * The count in grey and its share of the whole in bold. Under 30 cases: "11 de 23". */
export function Share({ part, whole, stacked = false }: { part: number; whole: number; stacked?: boolean }) {
  if (whole < MIN_CASES) return <>{n(part)} de {n(whole)}</>
  return <><span className="font-normal text-[#5B5B66]">{n(part)}</span>{whole > 0 && <span className={stacked ? 'block sm:ml-2 sm:inline-block sm:min-w-[38px]' : 'ml-2 inline-block min-w-[38px]'}>{percent(part, whole)}</span>}</>
}

/** One cell: a plain count, a count with its share, or a rate that may have a colour. */
export function Cell({ cell }: { cell: { n: number; of?: number } | { text: string; verdict: Verdict | null } }) {
  if ('text' in cell) return cell.verdict ? <Judged value={cell.text} tone={cell.verdict} /> : <>{cell.text}</>
  return cell.of == null ? <>{n(cell.n)}</> : <Share part={cell.n} whole={cell.of} stacked />
}

/** What each colour means, on one line under the page title. */
export function ColourLegend() {
  return (
    <div className="mb-[18px] flex flex-wrap items-center gap-x-7 gap-y-2 rounded-[20px] border border-[#E6E6EB] bg-white px-5 py-3.5 text-[15px] text-[#3F3F49] sm:px-6">
      <b className="text-[#17171C]">Colores</b>
      <span className="flex items-center gap-2"><StatusIcon tone="green" />Bien: llega a la meta o mejora</span>
      <span className="flex items-center gap-2"><StatusIcon tone="yellow" />Regular: falta hasta un cuarto</span>
      <span className="flex items-center gap-2"><StatusIcon tone="red" />Mal: falta más</span>
      <span className="flex items-center gap-2"><span className="h-[18px] w-[18px] flex-none rounded-full bg-[#B8B8C1]" aria-hidden="true" />Sin comparación</span>
    </div>
  )
}

/** A number judged inside a table. The icon and a word for screen readers say it too. */
export function Judged({ value, tone }: { value: string; tone: Verdict | null }) {
  return (
    <span className={`inline-flex h-[30px] items-center gap-[7px] whitespace-nowrap rounded-full pr-[13px] text-[15.5px] font-bold ${tone ? `pl-[9px] ${CHIP[tone]}` : 'bg-[#ECECF1] pl-[13px] text-[#4A4A55]'}`}>
      {/* The empty space gives the chip the baseline of its number, not of its icon. */}
      {tone && <span className="inline-flex items-center before:w-0 before:whitespace-pre before:content-['_']"><StatusIcon tone={tone} /></span>}
      {value}
      {tone && <span className="sr-only">, {tone === 'green' ? 'bien' : tone === 'yellow' ? 'regular' : 'mal'}</span>}
    </span>
  )
}

/** Card with its grey label, a sentence and the "i". */
export function TitledCard({ label, title, explanation, chip, children, spot }: { label: string; title?: string; explanation: Explanation; chip?: ReactNode; children: ReactNode; spot?: string }) {
  return (
    <Card spot={spot}>
      <div className="flex min-h-[44px] items-center gap-3">
        <h2 className="flex-1 py-2 text-[15.5px] font-semibold leading-snug text-[#5B5B66]">{label}</h2>
        {chip}
        <InfoButton explanation={explanation} />
      </div>
      {title && <p className="text-[21px] font-bold leading-snug tracking-[-0.015em]">{title}</p>}
      {children}
    </Card>
  )
}

/** "Qué hacer: ..." under a line, or another `label`. Nothing when there is nothing to say. */
export function Todo({ text, label = 'Qué hacer' }: { text: string | null; label?: string }) {
  return text ? <p className="mt-4 border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]"><b>{label}:</b> {text}</p> : null
}

export const pillLink = 'mt-4 inline-flex min-h-11 items-center rounded-full bg-[#F1EAFD] px-5 text-[15.5px] font-semibold text-[#6C2BD9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]'

/**
 * A table too wide for a phone: it scrolls inside its card. A fade on the right
 * says there is more until the end is reached; once scrolled, a line and a fade
 * beside the fixed column say the rest goes under it.
 */
function SideScroll({ caption, children }: { caption: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const [moved, setMoved] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => { setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1); setMoved(el.scrollLeft > 0) }
    read()
    el.addEventListener('scroll', read, { passive: true })
    window.addEventListener('resize', read)
    return () => { el.removeEventListener('scroll', read); window.removeEventListener('resize', read) }
  })
  return (
    <div className="relative -mr-5 sm:mr-0">
      <div ref={box} data-moved={moved} className="group/scroll relative overflow-x-auto pr-5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9] sm:pr-0" tabIndex={0} role="region" aria-label={caption}>{children}</div>
      <div aria-hidden="true" className={`pointer-events-none absolute inset-y-0 right-0 w-6 rounded-r-[20px] bg-gradient-to-l from-white to-white/0 transition-opacity ${more ? 'opacity-100' : 'opacity-0'}`} />
    </div>
  )
}

const EDGE = "after:pointer-events-none after:absolute after:inset-y-0 after:left-full after:w-4 after:border-l after:border-[#DEDEE4] after:bg-gradient-to-r after:from-white after:to-white/0 after:opacity-0 after:transition-opacity after:content-[''] group-data-[moved=true]/scroll:after:opacity-100"

const STACKED = { 2: 'grid grid-cols-2', 3: 'grid grid-cols-3' } as const

/**
 * The first column is left; the rest go right. `wideOnly`: columns a phone
 * leaves out because the row says them elsewhere. For what does not fit a
 * phone: `minWidth` scrolls sideways with the first column fixed; `stack` puts
 * the row's label on its own line and its two or three values in equal columns
 * under it. The roles keep it a table for screen readers when it is stacked.
 */
export function DataTable({ head, rows, caption, minWidth, stack = false, wideOnly = [] }: { head: string[]; rows: { key: string; cells?: ReactNode[]; heading?: string }[]; caption: string; minWidth?: number; stack?: boolean; wideOnly?: number[] }) {
  const line = stack ? `${STACKED[head.length === 3 ? 2 : 3]} items-baseline gap-x-3 sm:table-row` : ''
  const role = (name: string) => (stack ? name : undefined)
  const gap = minWidth ? 'pl-4' : stack ? 'pl-0 sm:pl-3' : 'pl-1 sm:pl-3'
  const side = stack ? 'text-left sm:text-right' : 'text-right'
  const fixed = minWidth ? `sticky left-0 z-[1] bg-white pr-3 ${EDGE}` : stack ? 'sm:pr-3' : 'pr-1 sm:pr-3'
  const table = (
    <table role={role('table')} className={`mt-3 w-full border-collapse text-[16px] ${stack ? 'block sm:table' : ''}`} style={{ minWidth }}>
      <caption className="sr-only">{caption}</caption>
      <thead role={role('rowgroup')} className={stack ? 'block sm:table-header-group' : ''}>
        <tr role={role('row')} className={`border-b border-[#DEDEE4] text-[13px] text-[#5B5B66] sm:text-[14.5px] ${line}`}>
          {head.map((h, i) => <th key={h || i} role={role('columnheader')} scope="col" className={`pb-2.5 align-bottom font-semibold ${i === 0 ? `text-left ${fixed} ${stack ? 'sr-only sm:not-sr-only sm:!pb-2.5 sm:!pr-3' : ''}` : `${gap} ${side}`} ${wideOnly.includes(i) ? 'hidden sm:table-cell' : ''}`}>{h}</th>)}
        </tr>
      </thead>
      <tbody role={role('rowgroup')} className={stack ? 'block sm:table-row-group' : ''}>
        {rows.map((row) => (
          <tr key={row.key} role={role('row')} className={`border-b border-[#ECECF1] last:border-0 ${line}`}>
            {row.heading && <th scope="rowgroup" colSpan={head.length} className="pb-2.5 pt-5 text-left text-[16.5px] font-bold">{row.heading}</th>}
            {row.cells?.map((cell, i) => i === 0
              ? <th key={i} role={role('rowheader')} scope="row" className={`text-left font-normal leading-snug ${fixed} ${stack ? 'col-span-full pb-1 pt-3 sm:py-3' : 'py-3'}`}>{cell}</th>
              : <td key={i} role={role('cell')} className={`whitespace-nowrap font-bold ${gap} ${side} ${stack ? 'pb-3 sm:py-2.5' : 'py-2.5'} ${wideOnly.includes(i) ? 'hidden sm:table-cell' : ''}`}>{cell}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  )
  if (minWidth) return <SideScroll caption={caption}>{table}</SideScroll>
  return stack ? table : <div className="relative -mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">{table}</div>
}

/** A member's name, which opens their profile in the directory. `under`: a second grey line, inside the same link. */
export function PersonName({ id, name, under, underOnPhone }: { id: string; name: string; under?: string; underOnPhone?: string }) {
  const second = 'text-[14.5px] font-normal leading-snug text-[#5B5B66]'
  return (
    <Link to={`/admin/directory?profile=${id}`} className="group -my-1.5 flex min-h-11 flex-col items-start justify-center gap-0.5 py-1 text-[#17171C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">
      <span className="break-words font-semibold leading-snug underline-offset-2 group-hover:underline">{name}</span>
      {under && <span className={second}>{under}</span>}
      {underOnPhone && <span className={`${second} sm:hidden`}>{underOnPhone}</span>}
    </Link>
  )
}

export const BackToUsage = () => <BackTo to="/admin/usage" label="Uso" />
export const BackToPeople = () => <BackTo to="/admin/people" label="Usuarios" />
export function BackTo({ to, label }: { to: string; label: string }) {
  return <Link to={to} className="-mt-2 inline-flex min-h-11 items-center text-[16px] font-semibold text-[#6C2BD9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]"><span aria-hidden="true">‹&nbsp;</span>{label}</Link>
}

export function PageState({ failed, retry }: { failed: boolean; retry: () => void }) {
  return failed ? (
    <Card>
      <p className="text-[21px] font-bold tracking-[-0.015em]">No se pudo calcular</p>
      <p className="mt-1 text-[15.5px] text-[#5B5B66]">No se pudieron leer los números. Nada se perdió.</p>
      <button type="button" onClick={retry} className={pillLink}>Probar de nuevo</button>
    </Card>
  ) : <Card><p className="text-[15.5px] text-[#5B5B66]" role="status">Cargando.</p></Card>
}

/** Seven 7-day blocks; the latest in solid violet. A list says the same for screen readers. */
export function BlockBars({ blocks }: { blocks: { starts: string; n: number }[] }) {
  const max = Math.max(1, ...blocks.map((b) => b.n))
  const labels = blockLabels(blocks.map((b) => b.starts))
  return (
    <div>
      <div className="mt-3 flex h-[132px] items-end gap-2 sm:gap-3" aria-hidden="true">
        {blocks.map((b, i) => (
          <div key={b.starts} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
            <span className={`mb-1 text-[14.5px] ${i === blocks.length - 1 ? 'font-extrabold text-[#17171C]' : 'font-semibold text-[#5B5B66]'}`}>{n(b.n)}</span>
            <span className={`w-full rounded-t-md ${i === blocks.length - 1 ? 'bg-[#6C2BD9]' : 'bg-[#C9B2F2]'}`} style={{ height: `${Math.max(2, (b.n / max) * 84)}px` }} />
            <span className="mt-1.5 whitespace-nowrap text-[13.5px] text-[#5B5B66]">{labels[i]}</span>
          </div>
        ))}
      </div>
      <ul className="sr-only">
        {blocks.map((b, i) => <li key={b.starts}>Semana del {labels[i]}: {n(b.n)}</li>)}
      </ul>
    </div>
  )
}

export interface Explanation { title: string; now?: string; parts: [string, string][] }

/** The "i" in the section's colour: a 44 px target that opens the card's explanation. */
export function InfoButton({ explanation }: { explanation: Explanation }) {
  const [open, setOpen] = useState(false)
  const titleId = useId()
  const accent = useContext(PortalAccent)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Explicación de ${explanation.title}`} className="-m-[11px] flex h-11 w-11 flex-none items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-accent)]" style={{ '--portal-accent': accent } as CSSProperties}>
        <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth={2} strokeLinecap="round" aria-hidden="true"><circle cx={12} cy={12} r={9} /><path d="M12 11v5M12 7.6v.1" /></svg>
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} ariaLabel={`Explicación de ${explanation.title}`}>
        <div className="px-6 pb-6 pt-1 sm:px-7">
          <div className="flex items-start gap-3">
            <h3 id={titleId} className="flex-1 text-[22px] font-bold leading-tight tracking-[-0.01em] text-[#17171C]">{explanation.title}</h3>
            <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar" className="-mr-2 -mt-2 flex h-11 w-11 flex-none items-center justify-center rounded-full text-[#3F3F49] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-accent)]" style={{ '--portal-accent': accent } as CSSProperties}>
              <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>
          {explanation.now && <p className="mt-1.5 text-[17px] font-semibold" style={{ color: accent }}>{explanation.now}</p>}
          <dl className="mt-2">
            {explanation.parts.map(([heading, text]) => (
              <div key={heading}>
                <dt className="mt-3.5 text-base font-bold text-[#17171C]">{heading}</dt>
                <dd className="mt-0.5 text-[17px] leading-[1.42] text-[#3F3F49]">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </BottomSheet>
    </>
  )
}

/** A card whose numbers could not be read. Never a zero. */
export function Unread({ label, spot }: { label: string; spot?: string }) {
  return (
    <Card spot={spot}>
      <h2 className="text-[15.5px] font-semibold text-[#5B5B66]">{label}</h2>
      <p className="mt-2 text-[21px] font-bold leading-snug tracking-[-0.015em] text-[#17171C]">No se pudo calcular</p>
      <p className="mt-1 text-[15.5px] text-[#5B5B66]">Vuelve a intentar en unos minutos.</p>
    </Card>
  )
}
