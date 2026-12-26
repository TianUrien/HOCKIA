/** Clubes, leagues and regions: what is missing first, then all of them. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Search } from 'lucide-react'
import { getAllCountries } from '../api/adminApi'
import { getLeagues } from '../api/clubsApi'
import { AssignPanel, LeaguePanel, RegionPanel } from '../components/portal/LeaguePanels'
import { ClubsListPage } from '../components/portal/ClubsListPage'
import type { Option } from '../components/portal/PortalFields'
import { Card, TitledCard } from '../components/portal/PortalParts'
import { LISTS_EXPLAIN, clubsText, countryNote, leaguePlace, missingLeagues, some, type League, type LeagueCountry, type Region } from '../lib/clubsPage'
import { countryName } from '../lib/people'
import { n } from '../lib/portal'
import { FIELD, LINK_BUTTON as LINK, SELECT, TONAL_BUTTON } from '../lib/portalStyles'
import { useList } from '../lib/useList'

const FIRST = 4
const GRID = 'gap-x-4 lg:grid-cols-[minmax(0,1fr)_70px_90px_90px_80px_60px]'
const PICK = `${SELECT} min-h-12 sm:w-auto sm:flex-none`
const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
type Open = { kind: 'assign'; country: LeagueCountry } | { kind: 'league'; league: League | null; country: number | null } | { kind: 'region'; region: Region | null }

export function AdminLeagues() {
  const { data, failed, load } = useList(getLeagues)
  const [countries, setCountries] = useState<Option[]>([])
  const [open, setOpen] = useState<Open | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [everyCountry, setEveryCountry] = useState(false)
  const [search, setSearch] = useState('')
  const [country, setCountry] = useState<number | null>(null)
  const [used, setUsed] = useState('')
  const regions = useRef<HTMLHeadingElement>(null)
  const { hash } = useLocation()
  useEffect(() => { getAllCountries().then((all) => setCountries(all.map((c) => ({ id: c.id, name: countryName(c.code) })).sort((a, b) => a.name.localeCompare(b.name, 'es'))), () => setCountries([])) }, [])
  const ready = data != null
  useEffect(() => { if (ready && hash === '#regiones') { regions.current?.focus({ preventScroll: true }); regions.current?.scrollIntoView?.({ block: 'start' }) } }, [ready, hash])
  const done = useCallback((text: string) => { setNotice(text); void load() }, [load])
  const close = useCallback(() => setOpen(null), [])

  const missing = data ? missingLeagues(data) : null
  const shown = useMemo(() => (data?.leagues ?? [])
    .filter((l) => (!search.trim() || plain(l.name).includes(plain(search.trim()))) && (country == null || l.country_id === country) && (used === '' || (l.clubs > 0) === (used === 'si')))
    .sort((a, b) => b.clubs - a.clubs || a.name.localeCompare(b.name, 'es')), [data, search, country, used])
  const withLeagues = (data?.countries ?? []).filter((c) => c.leagues > 0).map((c) => ({ id: c.id, name: countryName(c.code) })).sort((a, b) => a.name.localeCompare(b.name, 'es'))
  const empty = (data?.leagues ?? []).filter((l) => l.clubs === 0).length
  const waiting = missing ? (everyCountry ? [...missing.ready, ...missing.empty] : missing.ready.slice(0, FIRST)) : []

  return (
    <ClubsListPage title="Ligas" intro={data ? `${some(data.leagues.length, 'liga', 'ligas')} de ${some(withLeagues.length, 'país', 'países')}. Aparecen en World y en el perfil del club.` : 'Aparecen en World y en el perfil del club.'} action={<button type="button" disabled={!data} onClick={() => setOpen({ kind: 'league', league: null, country: null })} className={TONAL_BUTTON}>Agregar una liga</button>} notice={notice} error={null} ready={ready} failed={failed} retry={() => void load()} testId="admin-leagues">
      {data && missing && (
        <>
          <TitledCard label="Para completar" title={missing.title} explanation={LISTS_EXPLAIN.leagues}>
            {missing.detail && <p className="mt-1.5 text-[16px] text-[#5B5B66]">{missing.detail}</p>}
            <ul className="mt-2">
              {waiting.map((c) => (
                <li key={c.id} className="flex items-center gap-4 border-b border-[#ECECF1] py-3.5 last:border-0">
                  <div className="min-w-0 flex-1"><b className="block text-[17px] leading-snug">{countryName(c.code)}</b><span className="text-[15.5px] text-[#5B5B66]">{countryNote(c, data.leagues)}</span></div>
                  {c.leagues > 0 ? <button type="button" onClick={() => setOpen({ kind: 'assign', country: c })} aria-label={`Asignar liga en ${countryName(c.code)}`} className={TONAL_BUTTON}>Asignar</button>
                    : <button type="button" onClick={() => setOpen({ kind: 'league', league: null, country: c.id })} aria-label={`Agregar una liga en ${countryName(c.code)}`} className={TONAL_BUTTON}>Agregar</button>}
                </li>
              ))}
            </ul>
            {missing.ready.length + missing.empty.length > Math.min(FIRST, missing.ready.length) && <button type="button" aria-expanded={everyCountry} onClick={() => setEveryCountry(!everyCountry)} className={LINK}>{everyCountry ? 'Ver menos' : 'Ver todos los países'}</button>}
          </TitledCard>

          <div>
            <h2 className="mb-3 mt-5 text-[23px] font-bold tracking-[-0.015em]">Todas las ligas</h2>
            <Card>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <span className="relative min-w-0 sm:flex-1 sm:basis-[240px]">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#5B5B66]" aria-hidden="true" />
                  <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar una liga" aria-label="Buscar una liga" className={`${FIELD} pl-11`} />
                </span>
                <select aria-label="País" value={country ?? ''} onChange={(e) => setCountry(e.target.value ? Number(e.target.value) : null)} className={PICK}><option value="">Todos los países</option>{withLeagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                <select aria-label="Con clubes" value={used} onChange={(e) => setUsed(e.target.value)} className={PICK}><option value="">Con y sin clubes</option><option value="si">Con clubes</option><option value="no">Sin clubes</option></select>
              </div>
              {shown.length === 0 ? <p role="status" className="py-6 text-[16px] text-[#5B5B66]">Ninguna liga con esos filtros.</p> : (
                <>
                  <div className={`${GRID} mt-5 hidden border-b border-[#DEDEE4] pb-2.5 text-[14.5px] font-semibold text-[#5B5B66] lg:grid`} aria-hidden="true"><span>Liga</span><span>Nivel</span><span className="text-right">Mujeres</span><span className="text-right">Hombres</span><span className="text-right">Clubes</span><span /></div>
                  <ul data-testid="leagues-list" className="max-lg:mt-2">
                    {shown.map((l) => (
                      <li key={l.id} className={`${GRID} grid grid-cols-[minmax(0,1fr)_auto] items-center border-b border-[#ECECF1] py-3`}>
                        <span className="min-w-0"><b className="block break-words text-[17px] leading-snug">{l.name}</b><span className="text-[15.5px] text-[#5B5B66]">{leaguePlace(l)}</span><span className="block text-[15.5px] lg:sr-only">{l.tier != null ? `Nivel ${l.tier}. ` : ''}{l.clubs === 0 ? 'Sin clubes.' : `${clubsText(l.clubs)}: mujeres ${n(l.women)}, hombres ${n(l.men)}.`}</span></span>
                        <span className="hidden text-[16px] lg:block" aria-hidden="true">{l.tier ?? ''}</span>
                        {[l.women, l.men, l.clubs].map((v, i) => <b key={i} className="hidden text-right text-[17px] lg:block" aria-hidden="true">{n(v)}</b>)}
                        <button type="button" onClick={() => setOpen({ kind: 'league', league: l, country: null })} aria-label={`Editar ${l.name}, ${leaguePlace(l)}`} className={`${LINK} justify-self-end`}>Editar</button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className="border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]"><b>Eliminar es seguro:</b> solo se puede eliminar una liga o una región vacía.{empty > 0 ? ` Hoy, ${empty === 1 ? '1 liga no tiene' : `${n(empty)} ligas no tienen`} ningún club.` : ''} Si una liga tiene clubes, primero eliges a qué liga pasan.</p>
            </Card>
          </div>

          <div>
            <div className="mb-3 mt-5 flex flex-wrap items-center justify-between gap-3">
              <h2 ref={regions} tabIndex={-1} className="scroll-mt-20 text-[23px] font-bold tracking-[-0.015em] outline-none">Regiones</h2>
              <button type="button" onClick={() => setOpen({ kind: 'region', region: null })} className={TONAL_BUTTON}>Agregar una región</button>
            </div>
            <Card>
              {data.regions.length === 0 ? <p className="text-[16px] text-[#5B5B66]">No hay regiones cargadas.</p> : (
                <ul>
                  {[...data.regions].sort((a, b) => countryName(a.country).localeCompare(countryName(b.country), 'es') || a.name.localeCompare(b.name, 'es')).map((r) => (
                    <li key={r.id} className="flex items-center gap-4 border-b border-[#ECECF1] py-3 last:border-0">
                      <span className="min-w-0 flex-1"><b className="block break-words text-[17px] leading-snug">{r.name}</b><span className="text-[15.5px] text-[#5B5B66]">{countryName(r.country)}. {some(r.leagues, 'liga', 'ligas')} y {clubsText(r.clubs)}.</span></span>
                      <button type="button" onClick={() => setOpen({ kind: 'region', region: r })} aria-label={`Editar ${r.name}, ${countryName(r.country)}`} className={LINK}>Editar</button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          {open?.kind === 'assign' && <AssignPanel country={open.country} leagues={data.leagues} onClose={close} onDone={done} />}
          {open?.kind === 'league' && <LeaguePanel league={open.league} startIn={open.country} data={data} countries={countries} onClose={close} onDone={done} />}
          {open?.kind === 'region' && <RegionPanel region={open.region} countries={countries} onClose={close} onDone={done} />}
        </>
      )}
    </ClubsListPage>
  )
}
