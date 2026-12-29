/** Uso > Retención: who comes back, by role, date and country (new admin portal, slice C). Counts only. */
import { getToday, getUsageRetention } from '../api/portalApi'
import { DAYS, DETAIL_EXPLAIN as WHY, everyone, goalNote, quartersSection, returnCountries, rolesSection, type DayRow, type RetentionData } from '../lib/usageDetails'
import type { TodayData } from '../lib/portal'
import { BackToUsage, Chip, ColourLegend, Judged, PageState, ShareBars, TitledCard, Todo, Unread } from '../components/portal/PortalParts'
import { ReturnCard } from '../components/portal/ReturnCard'
import { usePortalRead } from '../hooks/usePortalRead'

const sub = 'mt-1 text-[16px] leading-[1.45] text-[#5B5B66]'

/** Hoy's numbers only complete two sentences of the first card. */
async function read(): Promise<{ d: RetentionData; today: TodayData | null }> {
  const [d, today] = await Promise.all([getUsageRetention(), getToday().catch(() => null)])
  return { d, today }
}

export function AdminUsageRetention() {
  const { data, failed, retry } = usePortalRead(read, 'Retención')
  return (
    <div className="text-[#17171C]" data-testid="admin-usage-retention">
      <BackToUsage />
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Retención</h1>
      <p className="mb-5 mt-1.5 text-[16.5px] text-[#5B5B66]">Cuántas personas siguen volviendo después de registrarse.</p>
      <ColourLegend />
      {data ? <Ready {...data} /> : <PageState failed={failed} retry={retry} />}
    </div>
  )
}

function Ready({ d, today }: { d: RetentionData; today: TodayData | null }) {
  const pending = today?.return ?? null
  return (
    <div className="grid grid-cols-1 gap-[18px]">
      <ReturnCard rows={d.roles && everyone(d.roles)} pending={pending} note={goalNote(pending)} />
      <Roles roles={d.roles} />
      <Quarters d={d} />
      <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-2">
        <Countries c={d.countries} />
        <TitledCard label="Por dispositivo" title="Todavía no se puede medir bien" explanation={WHY.devices} chip={<Chip tone={null} against="before" empty="Sin datos confiables" />}>
          <p className={sub}>De muchas personas que entraron un solo día no quedó guardado el dispositivo. Si lo mostráramos ahora, la retención parecería mejor de lo que es.</p>
          <p className="mt-4 border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]"><b>Qué falta:</b> 30 personas por dispositivo registradas después de corregir ese dato.</p>
        </TitledCard>
      </div>
    </div>
  )
}

const Value = ({ cell }: { cell: DayRow['cells'][number] }) => cell == null
  ? <span className="font-normal text-[#5B5B66]">Aún no</span>
  : cell.tone ? <Judged value={cell.text} tone={cell.tone} /> : <>{cell.text}</>

/** One line per group and one column per day. On narrow screens each group is a block of six. */
function DayTable({ caption, first, rows }: { caption: string; first: string; rows: DayRow[] }) {
  const few = 'Todavía son muy pocos para medir'
  return (
    <>
      <ul className="mt-2 lg:hidden" aria-label={caption}>
        {rows.map((row) => (
          <li key={row.key} className="border-b border-[#ECECF1] py-3.5 last:border-0">
            <p className="text-[16px] font-bold">{row.label}</p>
            {row.few ? <p className="mt-1 text-[16px] text-[#5B5B66]">{few}</p> : (
              <dl className="mt-1.5 grid grid-cols-3 gap-x-2 gap-y-2.5">
                {row.cells.map((cell, i) => (
                  <div key={DAYS[i]}>
                    <dt className="text-[14px] text-[#5B5B66]">{DAYS[i]} días</dt>
                    <dd className="flex min-h-[30px] items-center text-[16px] font-bold"><Value cell={cell} /></dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
      <table className="mt-3 hidden w-full border-collapse text-[16px] lg:table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-[#DEDEE4] text-[14.5px] text-[#5B5B66]">
            <th scope="col" className="pb-2.5 pr-2 text-left font-semibold">{first}</th>
            {DAYS.map((day) => <th key={day} scope="col" className="w-[12.5%] pb-2.5 text-center font-semibold">{day} días</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-[#ECECF1] last:border-0">
              <th scope="row" className="py-3 pr-2 text-left font-semibold leading-snug">{row.label}</th>
              {row.few ? <td colSpan={DAYS.length} className="text-center text-[#5B5B66]">{few}</td>
                : row.cells.map((cell, i) => <td key={DAYS[i]} className="whitespace-nowrap py-2.5 text-center font-bold"><Value cell={cell} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[15px] leading-[1.45] text-[#5B5B66]">Sin color: menos de 30 personas, o nada con qué comparar.</p>
    </>
  )
}

function Roles({ roles }: { roles: RetentionData['roles'] }) {
  if (!roles) return <Unread label="Por rol" />
  const card = rolesSection(roles)
  return (
    <TitledCard label="Por rol" title={card.title} explanation={WHY.roles}>
      <p className={sub}>De los que se sumaron en los últimos 6 meses, cuántos volvieron. El color compara con los 6 meses anteriores.</p>
      <DayTable caption="Cuántos vuelven, por rol" first="Rol" rows={card.rows} />
    </TitledCard>
  )
}

function Quarters({ d }: { d: RetentionData }) {
  if (!d.quarters) return <Unread label="Por fecha de registro" />
  const card = quartersSection(d.quarters, d.today)
  return (
    <TitledCard label="Por fecha de registro" title={card.title} explanation={WHY.quarters}>
      <p className={sub}>De los que se sumaron en esos meses, cuántos volvieron. El color compara con el grupo anterior.</p>
      <DayTable caption="Cuántos vuelven, por fecha de registro" first="Se sumaron en" rows={card.rows} />
      {card.unfinished && <p className="mt-1 text-[15px] text-[#5B5B66]">* Solo quienes ya llegaron a ese día.</p>}
    </TitledCard>
  )
}

function Countries({ c }: { c: RetentionData['countries'] }) {
  if (!c) return <Unread label="Por país, a los 30 días" />
  const card = returnCountries(c)
  return (
    <TitledCard label="Por país, a los 30 días" title={card.title} explanation={WHY.countries}>
      <p className={sub}>De los que se sumaron desde enero de 2026, cuántos volvieron.{card.detail && ` ${card.detail}`}</p>
      <ShareBars rows={card.rows} />
      <Todo label="Qué mirar" text={card.look} />
    </TitledCard>
  )
}
