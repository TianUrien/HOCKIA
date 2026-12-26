/** Usuarios > Países: every country with members (new admin portal, slice B). */
import { useState } from 'react'
import { getUsersCountries } from '../api/portalApi'
import { MIN_CASES, n, percent } from '../lib/portal'
import { clubsCard, countriesSummary, countryName, peopleTitle, playersPerClub, type CountriesData } from '../lib/people'
import { COUNTRIES_EXPLAIN, PEOPLE_EXPLAIN } from '../lib/peopleExplanations'
import { BackToPeople, DataTable, Judged, PageState, TitledCard, Todo, pillLink } from '../components/portal/PortalParts'
import { usePortalRead } from '../hooks/usePortalRead'

const FIRST = 11

export function AdminPeopleCountries() {
  const { data, failed, retry } = usePortalRead(getUsersCountries, 'Países')
  return (
    <div className="text-[#17171C]" data-testid="admin-people-countries">
      <BackToPeople />
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Países</h1>
      <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">{data ? countriesSummary(data) : 'De dónde son los miembros de Hockia.'}</p>
      {data ? <Ready c={data} /> : <PageState failed={failed} retry={retry} />}
    </div>
  )
}

/** The number and its share, in grey. */
function Share({ part, whole }: { part: number; whole: number }) {
  return <>{n(part)}{part > 0 && <span className="ml-1.5 text-[15px] font-normal text-[#5B5B66]">{percent(part, whole)}</span>}</>
}

function Ready({ c }: { c: CountriesData }) {
  const [all, setAll] = useState(false)
  const clubs = clubsCard(c)
  const rest = c.rows.length - FIRST
  return (
    <div className="grid grid-cols-1 gap-[18px]">
      <TitledCard label="Personas y clubes por país" title={peopleTitle(c)} explanation={COUNTRIES_EXPLAIN}>
        <DataTable minWidth={720} caption="Personas y clubes por país" head={['País', 'Jugadores', 'Entrenadores', 'Clubes', 'Jugadores por club', 'Vuelven al mes']}
          rows={(all ? c.rows : c.rows.slice(0, FIRST)).map((r) => {
            const per = playersPerClub(r.players, r.clubs, c)
            return { key: r.country, cells: [
              countryName(r.country), <Share key="p" part={r.players} whole={c.players} />, n(r.coaches), <Share key="c" part={r.clubs} whole={c.clubs} />,
              r.players === 0 ? <span key="j" className="font-normal text-[#5B5B66]">Sin jugadores</span> : <Judged key="j" value={per.value == null ? 'Sin clubes' : n(per.value)} tone={per.verdict} />,
              <span key="m" className="font-normal">{r.month_cases === 0 ? 'Aún no' : `${n(r.month_hits)} de ${n(r.month_cases)}${r.month_cases < MIN_CASES ? '' : ` (${percent(r.month_hits, r.month_cases)})`}`}</span>,
            ] }
          })} />
        {rest > 0 && !all && <button type="button" onClick={() => setAll(true)} className={pillLink}>{rest === 1 ? 'Ver el otro país' : `Ver los otros ${n(rest)} países`}</button>}
      </TitledCard>
      <TitledCard label="Clubes por país" title={clubs.title} explanation={PEOPLE_EXPLAIN.clubs}>
        <DataTable caption="Clubes por país" head={['País', 'Clubes', 'Con una oportunidad abierta']} rows={clubs.rows.map((r) => ({ key: r.label, cells: [r.label, <Share key="c" part={r.clubs} whole={c.clubs} />, <Share key="o" part={r.open} whole={r.clubs} />] }))} />
        <Todo text={clubs.todo} />
      </TitledCard>
    </div>
  )
}
