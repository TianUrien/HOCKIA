/**
 * New admin portal: the pieces every page draws the same way. Colour never
 * speaks alone: each status has its own icon and its words.
 */
import { useId, useState, type ReactNode } from 'react'
import { BottomSheet } from '@/components/ui/BottomSheet'
import { blockLabels, n, verdictWords, type Verdict } from '../../lib/portal'

const FILL: Record<Verdict, string> = { green: '#15803D', yellow: '#F2B705', red: '#DC2626' }

export function StatusIcon({ tone, size = 18 }: { tone: Verdict; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tone === 'yellow' ? '#17171C' : '#fff'} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" className="flex-none" aria-hidden="true">
      <circle cx={12} cy={12} r={11} fill={FILL[tone]} stroke="none" />
      {tone === 'green' ? <path d="m7.5 12.3 3 3 6-6.3" /> : tone === 'yellow' ? <path d="M7.5 12h9" /> : <path d="M12 7v6M12 16.6v.1" />}
    </svg>
  )
}

const CHIP: Record<Verdict, string> = {
  green: 'bg-[#DCFCE7] text-[#14693A]',
  yellow: 'bg-[#FFF1BF] text-[#6B4B00]',
  red: 'bg-[#FDE4E4] text-[#B01818]',
}

/** Status chip. `null` = not enough cases or nothing to compare with: grey, no verdict. */
export function Chip({ tone, against, empty = 'Sin veredicto' }: { tone: Verdict | null; against: 'goal' | 'before'; empty?: string }) {
  if (!tone) {
    return <span className="inline-flex h-[30px] flex-none items-center whitespace-nowrap rounded-full bg-[#ECECF1] px-[13px] text-[14.5px] font-semibold text-[#4A4A55]">{empty}</span>
  }
  const words = verdictWords(tone, against)
  const rest = words.long.slice(words.short.length)
  return (
    <span className={`inline-flex h-[30px] flex-none items-center gap-[7px] whitespace-nowrap rounded-full pl-[9px] pr-[13px] text-[14.5px] font-semibold ${CHIP[tone]}`}>
      <StatusIcon tone={tone} />
      <span>
        {words.short}
        {/* The phone keeps the short word; the full phrase stays for screen readers. */}
        {rest && <><span className="hidden sm:inline">{rest}</span><span className="sr-only sm:hidden">{rest}</span></>}
      </span>
    </span>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[20px] border border-[#E6E6EB] bg-white px-5 py-5 sm:px-6 sm:py-[22px] ${className}`}>{children}</section>
}

/**
 * Meter against a goal: red up to three quarters of the goal, yellow up to the
 * goal, green after. The goal sits at 60% of the width; a value past the end
 * stays at the end with its number.
 */
export function Meter({ value, goal }: { value: number; goal: number }) {
  const at = Math.min(100, Math.max(0.5, (value / goal) * 60))
  const label = Math.min(96, Math.max(2, at))
  return (
    <div className="relative mb-3 mt-3.5 h-[74px]" role="img" aria-label={`${n(value)}. Meta ${n(goal)}.`}>
      <div className="absolute left-0 top-[34px] h-3.5 rounded-l-[7px] bg-[#F6B5B5]" style={{ width: 'calc(45% - 2px)' }} />
      <div className="absolute top-[34px] h-3.5 bg-[#FADB74]" style={{ left: '45%', width: 'calc(15% - 2px)' }} />
      <div className="absolute right-0 top-[34px] h-3.5 rounded-r-[7px] bg-[#96D3AB]" style={{ left: '60%' }} />
      <span className="absolute top-0 -translate-x-1/2 whitespace-nowrap text-[19px] font-extrabold" style={{ left: `${label}%` }}>{n(value)}</span>
      <span className="absolute top-[26px] h-[30px] w-1 -translate-x-1/2 rounded-sm bg-[#17171C] shadow-[0_0_0_2px_#fff]" style={{ left: `${at}%` }} />
      <span className="absolute top-[56px] -translate-x-1/2 whitespace-nowrap text-[14.5px] text-[#5B5B66]" style={{ left: '60%' }}>Meta {n(goal)}</span>
    </div>
  )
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

/** The violet "i": a 44 px target that opens the card's explanation. */
export function InfoButton({ explanation }: { explanation: Explanation }) {
  const [open, setOpen] = useState(false)
  const titleId = useId()
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Explicación de ${explanation.title}`} className="-m-[11px] flex h-11 w-11 flex-none items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">
        <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#6C2BD9" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><circle cx={12} cy={12} r={9} /><path d="M12 11v5M12 7.6v.1" /></svg>
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} ariaLabel={`Explicación de ${explanation.title}`}>
        <div className="px-6 pb-6 pt-1 sm:px-7">
          <div className="flex items-start gap-3">
            <h3 id={titleId} className="flex-1 text-[22px] font-bold leading-tight tracking-[-0.01em] text-[#17171C]">{explanation.title}</h3>
            <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar" className="-mr-2 -mt-2 flex h-11 w-11 flex-none items-center justify-center rounded-full text-[#3F3F49] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">
              <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>
          {explanation.now && <p className="mt-1.5 text-[17px] font-semibold text-[#6C2BD9]">{explanation.now}</p>}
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
export function Unread({ label }: { label: string }) {
  return (
    <Card>
      <div className="text-[15.5px] font-semibold text-[#5B5B66]">{label}</div>
      <p className="mt-2 text-[21px] font-bold leading-snug tracking-[-0.015em] text-[#17171C]">No se pudo calcular</p>
      <p className="mt-1 text-[15.5px] text-[#5B5B66]">Vuelve a intentar en unos minutos.</p>
    </Card>
  )
}
