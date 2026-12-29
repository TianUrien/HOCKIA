/** The Retención card, the same on Uso and on its own page. */
import { Link } from 'react-router-dom'
import { TONE_FILL, type TodayData, type Verdict } from '../../lib/portal'
import { USAGE_EXPLAIN as WHY, returnSection, type UsageData } from '../../lib/usagePage'
import { Chip, PhoneRows, RateBars, TitledCard, Unread, pillLink } from './PortalParts'

const sub = 'mt-1 text-[16px] leading-[1.45] text-[#5B5B66]'
const line = 'mt-4 border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]'

/** Grey says why: too few cases, or no month before. */
export const Before = ({ card }: { card: { verdict: Verdict | null; few: boolean } }) => <Chip tone={card.verdict} against="before" empty={card.few ? 'Pocos casos' : undefined} />
const Key = ({ color, children }: { color: string; children: string }) => <span className="flex items-center gap-2"><span className="h-3 w-3 flex-none rounded-[3px]" style={{ background: color }} aria-hidden="true" />{children}</span>

/** Retención: on Uso with its button (`more`), and on its own page with the note about the March goal. */
export function ReturnCard({ rows, pending, more, note, under }: { rows: UsageData['return']; pending: TodayData['return']; more?: string; note?: string | null; /** Under the title: why other pages show another percentage. */ under?: string | null }) {
  if (!rows) return <Unread label="Retención" />
  const card = returnSection(rows, pending)
  const most = Math.max(1, ...card.groups.map((g) => g.now ?? 0))
  return (
    <TitledCard label="Retención" title={card.title} explanation={WHY.return} chip={<Before card={card} />}>
      <p className={sub}>De los que se registraron, cuántos abrieron Hockia en la semana que empieza ese día.{under ? ` ${under}` : ''}</p>
      <div className="mt-3 hidden flex-wrap gap-x-7 gap-y-1.5 text-[15.5px] sm:flex text-[#3F3F49]">
        <Key color={card.verdict ? TONE_FILL[card.verdict] : '#6C2BD9'}>Se sumaron en los últimos 6 meses</Key><Key color="#D3CBE3">Se sumaron en los 6 meses anteriores</Key>
      </div>
      <PhoneRows caption="Cuántas personas vuelven, y cuántas volvían antes" rows={card.groups.map((g) => ({ label: g.label, share: g.share, size: (g.now ?? 0) / most }))} />
      <div className="hidden sm:block"><RateBars groups={card.groups.map((g) => ({ label: g.label, bars: [{ rate: g.before, tone: null, said: g.saidBefore }, { rate: g.now, tone: g.tone, now: true, said: g.saidNow }] }))} /></div>
      {(card.good || card.caution) && (
        <div className={line}>
          {card.good && <p><b>Lo bueno:</b> {card.good}</p>}
          {card.caution && <p><b>Cuidado:</b> {card.caution}</p>}
        </div>
      )}
      {note && <p className="mt-3 text-[15.5px] leading-[1.45] text-[#5B5B66]">{note}</p>}
      {more && <Link to={more} className={pillLink}>Ver por rol, país y fecha</Link>}
    </TitledCard>
  )
}
