/** Usuarios > Países: every country with members (new admin portal, slice B). */
import { useState } from 'react'
import { getUsersCountries } from '../api/portalApi'
import { n } from '../lib/portal'
import { clubsCard, countriesReference, countriesSummary, countryReturn, countryName, peopleTitle, playersPerClub, type CountriesData } from '../lib/people'
import { COUNTRIES_EXPLAIN, PEOPLE_EXPLAIN } from '../lib/peopleExplanations'
import { BackToPeople, Cell, ColourLegend, DataTable, Judged, PageState, Share, TitledCard, Todo, pillLink } from '../components/portal/PortalParts'
import { usePortalRead } from '../hooks/usePortalRead'

const FIRST = 11

export function AdminPeopleCountries() {
  const { data, failed, retry } = usePortalRead(getUsersCountries, 'Países')
  return (
    <div className="text-[#17171C]" data-testid="admin-people-countries">
      <BackToPeople />
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Países</h1>
      <p className="mb-6 mt-1.5 text-[16.5px] text-[#5B5B66]">{data ? countriesSummary(data) : 'De dónde son los miembros de Hockia.'}</p>
      <ColourLegend />
      {data ? <Ready c={data} /> : <PageState failed={failed} retry={retry} />}
    </div>
  )
}

function Ready({ c }: { c: CountriesData }) {
  const [all, setAll] = useState(false)
  const clubs = clubsCard(c)
  const reference = countriesReference(c)
  const rest = c.rows.length - FIRST
  return (
    <div className="grid grid-cols-1 gap-[18px]">
      <TitledCard label="Personas y clubes por país" title={peopleTitle(c)} explanation={COUNTRIES_EXPLAIN}>
        <DataTable minWidth={540} caption="Personas y clubes por país" head={['País', 'Jugadores', 'Jugadores por club', 'Entrenadores', 'Clubes', 'Vuelven al mes']}
          rows={(all ? c.rows : c.rows.slice(0, FIRST)).map((r) => {
            const per = playersPerClub(r.players, r.clubs, c)
            return { key: r.country, cells: [
              countryName(r.country), <Share key="p" part={r.players} whole={c.players} />,
              r.players === 0 ? <span key="j" className="font-normal text-[#5B5B66]">Sin jugadores</span> : <Judged key="j" value={per.value == null ? 'Sin clubes' : n(per.value)} tone={per.verdict} />,
              n(r.coaches), n(r.clubs),
              r.month_cases === 0 ? <span key="m" className="font-normal text-[#5B5B66]">Aún no</span> : <Cell key="m" cell={countryReturn(r, c)} />,
            ] }
          })} />
        {reference && <p className="mt-3 text-[16px] leading-[1.45] text-[#5B5B66]">{reference}</p>}
        {rest > 0 && !all && <button type="button" onClick={() => setAll(true)} className={pillLink}>{rest === 1 ? 'Ver el otro país' : `Ver los otros ${n(rest)} países`}</button>}
      </TitledCard>
      <TitledCard label="Clubes por país" title={clubs.title} explanation={PEOPLE_EXPLAIN.clubs}>
        <DataTable caption="Clubes por país" head={['País', 'Clubes', 'Con una oportunidad abierta']} rows={clubs.rows.map((r) => ({ key: r.label, cells: [r.label, <Share key="c" part={r.clubs} whole={c.clubs} />, <Share key="o" part={r.open} whole={r.clubs} />] }))} />
        <Todo text={clubs.todo} />
      </TitledCard>
    </div>
  )
}
