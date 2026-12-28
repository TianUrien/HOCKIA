/**
 * The search at the top of the portal: its pages and cards first, found in the
 * browser from lib/portalMap.ts, then people (founder approved 2026-12-28).
 * What is typed never goes into the address.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, Loader2, Search, TextAlignStart, X } from 'lucide-react'
import RolePlaceholder from '@/components/RolePlaceholder'
import { isRoleAvatarRole } from '@/lib/roleAvatar'
import { toWithTypedText } from '@/lib/typedTextParams'
import { searchProfiles } from '../../api/adminApi'
import { MAP_NAME, MAP_PATH, MIN_LETTERS, matchedPieces, placePrefix, placeState, searchPlaces } from '../../lib/portalMap'
import { roleLabel } from '../../lib/safety'
import type { AdminProfileListItem } from '../../types'

const NAME = 'Buscar una persona o un dato'
const NOBODY = 'Nadie se llama así ni tiene ese email.'
const UNREAD = 'No se pudo buscar personas. Prueba de nuevo.'

/** `for`: the text these people answer. An answer for another text is not shown. */
type People = { for: string; rows: AdminProfileListItem[] | null }

const ROLE_LOOK: Record<string, string> = {
  player: 'bg-[#EFF6FF] text-[#2563EB]', coach: 'bg-[#F0FDFA] text-[#0f766e]', club: 'bg-[#FFF7ED] text-[#c2410c]',
  brand: 'bg-[#FFF1F2] text-[#be123c]', umpire: 'bg-[#FEFCE8] text-[#A16207]',
}

function Matched({ text, typed }: { text: string; typed: string }) {
  return <>{matchedPieces(text, typed).map((p, i) => (p.match ? <span key={i} className="text-[#6C2BD9]">{p.text}</span> : p.text))}</>
}

export function PortalSearch() {
  const navigate = useNavigate()
  const base = useId()
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState(false)
  const [people, setPeople] = useState<People | null>(null)
  /** The row the person moved to. Null: the first one. */
  const [marked, setMarked] = useState<string | null>(null)

  // The phone has no room for the long hint; the field's name stays complete.
  const [wide, setWide] = useState(() => window.matchMedia?.('(min-width: 640px)').matches ?? true)
  useEffect(() => {
    const query = window.matchMedia?.('(min-width: 640px)')
    if (!query) return
    const onChange = () => setWide(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const outside = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [])

  const asked = typed.trim()
  const enough = asked.length >= MIN_LETTERS
  useEffect(() => {
    if (!enough) return
    let live = true
    const timer = window.setTimeout(() => {
      searchProfiles({ query: asked, limit: 5 }).then(
        ({ profiles }) => { if (live) setPeople({ for: asked, rows: profiles }) },
        () => { if (live) setPeople({ for: asked, rows: null }) },
      )
    }, 300)
    return () => { live = false; window.clearTimeout(timer) }
  }, [asked, enough])

  const answer = people?.for === asked ? people : null
  const { places, every } = searchPlaces(typed)
  const found = answer?.rows ?? []
  const message = !answer ? null : answer.rows === null ? UNREAD : found.length === 0 ? NOBODY : null

  const leave = () => { setOpen(false); setTyped(''); setPeople(null); setMarked(null); input.current?.blur() }
  const rows = [
    ...places.map((place, i) => ({ id: `place-${i}`, go: () => navigate(place.to, { state: placeState(place) }) })),
    ...found.map((p) => ({ id: `person-${p.id}`, go: () => navigate(`/admin/directory?profile=${p.id}`) })),
    ...(found.length > 0 ? [{ id: 'all', go: () => navigate(...toWithTypedText('/admin/directory', asked, { param: 'query' })) }] : []),
    { id: 'map', go: () => navigate(MAP_PATH) },
  ]
  // While people are still being read and no page has every word, nothing is
  // marked: Enter must not open another row instead of the person about to
  // appear. That person then goes before a page that has only some words.
  const first = every ? rows[0].id : !answer ? null : found.length > 0 ? `person-${found[0].id}` : rows[0].id
  const active = rows.some((row) => row.id === marked) ? marked : first
  const shown = open && enough

  useEffect(() => {
    if (shown && marked) document.getElementById(`${base}${marked}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [shown, marked, base])

  const choose = (id: string | null) => {
    const row = rows.find((r) => r.id === id)
    if (!row) return
    leave()
    row.go()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    // Enter that only accepts an accent or a word of the keyboard.
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') { setOpen(false); return }
    if (!enough) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) { setOpen(true); return }
      const at = rows.findIndex((row) => row.id === active)
      const next = e.key === 'ArrowDown' ? at + 1 : at < 0 ? rows.length - 1 : at - 1
      setMarked(rows[(next + rows.length) % rows.length].id)
    } else if (e.key === 'Enter' && open) {
      e.preventDefault()
      choose(active)
    }
  }

  const option = (id: string, children: ReactNode, look = '') => (
    <div
      key={id}
      id={`${base}${id}`}
      role="option"
      aria-selected={active === id}
      // The field keeps the focus until the row opens.
      onMouseDown={(e) => e.preventDefault()}
      onMouseMove={() => { if (marked !== id) setMarked(id) }}
      onClick={() => choose(id)}
      className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ${active === id ? 'bg-[#F1EAFD]' : ''} ${look}`}
    >
      {children}
    </div>
  )
  const heading = 'px-3 pb-1 pt-2 text-[14.5px] font-semibold text-[#5B5B66]'

  return (
    <div ref={box} className="relative min-w-0 max-w-md flex-1">
      <Search className={`pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 ${shown ? 'text-[#6C2BD9]' : 'text-[#5B5B66]'}`} aria-hidden="true" />
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label={NAME}
        aria-expanded={shown}
        aria-controls={`${base}list`}
        aria-autocomplete="list"
        aria-activedescendant={shown && active ? `${base}${active}` : undefined}
        placeholder={wide ? NAME : 'Buscar'}
        value={typed}
        onChange={(e) => { setTyped(e.target.value); setMarked(null); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className="h-11 w-full rounded-xl border border-[#DEDEE4] bg-white pl-10 pr-11 text-base text-[#17171C] placeholder:text-[#5B5B66] focus:border-[#6C2BD9] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#6C2BD9]"
        autoComplete="off"
        enterKeyHint="search"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      {typed && (
        <button type="button" onClick={() => { setTyped(''); setMarked(null); input.current?.focus() }} aria-label="Borrar lo escrito" className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-xl text-[#5B5B66] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6C2BD9]">
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      )}
      <p role="status" className="sr-only">{shown ? message : ''}</p>

      {shown && (
        <div id={`${base}list`} role="listbox" aria-label="Resultados" className="fixed inset-x-2 top-[68px] z-50 max-h-[calc(100vh-84px)] overflow-y-auto overscroll-contain rounded-2xl border border-[#E6E6EB] bg-white p-2 text-[#17171C] shadow-[0_12px_32px_rgba(23,23,28,0.16)] sm:absolute sm:inset-x-0 sm:top-full sm:mt-2">
          {places.length > 0 && (
            <div role="group" aria-labelledby={`${base}pages`}>
              <p id={`${base}pages`} className={heading}>En el portal</p>
              {places.map((place, i) => option(`place-${i}`, (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16.5px] font-bold leading-snug"><Matched text={place.name} typed={typed} /></span>
                    <span className="block text-[15px] leading-snug text-[#5B5B66]">{placePrefix(place)}<Matched text={place.detail} typed={typed} /></span>
                  </span>
                  <ChevronRight className="h-5 w-5 flex-none text-[#8A8A96]" aria-hidden="true" />
                </>
              )))}
            </div>
          )}

          <div role="group" aria-labelledby={`${base}people`}>
            <p id={`${base}people`} className={heading}>Personas</p>
            {!answer && <p className="flex min-h-11 items-center gap-2 px-3 text-[15.5px] text-[#5B5B66]" aria-hidden="true"><Loader2 className="h-4 w-4 animate-spin" />Buscando.</p>}
            {message && <p className="flex min-h-11 items-center px-3 text-[15.5px] text-[#5B5B66]" aria-hidden="true">{message}</p>}
            {found.map((person) => option(`person-${person.id}`, (
              <>
                <span className="flex h-9 w-9 flex-none items-center justify-center overflow-hidden rounded-full bg-gray-200">
                  {person.avatar_url
                    ? <img src={person.avatar_url} alt="" className="h-full w-full object-cover" />
                    : <RolePlaceholder role={isRoleAvatarRole(person.role) ? person.role : 'player'} label="" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[16px] font-semibold leading-snug">{person.full_name}</span>
                  <span className="block truncate text-[14.5px] text-[#5B5B66]">{person.email}</span>
                </span>
                <span className={`flex-none rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${ROLE_LOOK[person.role ?? ''] ?? 'bg-gray-100 text-gray-600'}`}>{roleLabel(person.role)}</span>
              </>
            )))}
            {found.length > 0 && option('all', 'Ver todos los resultados', 'text-[15.5px] font-semibold text-[#6C2BD9]')}
          </div>

          <div className="mx-1 my-1.5 border-t border-[#ECECF1]" aria-hidden="true" />
          {option('map', <><TextAlignStart className="h-5 w-5 flex-none" aria-hidden="true" />{MAP_NAME}</>, 'text-[16px] font-bold text-[#6C2BD9]')}
        </div>
      )}
    </div>
  )
}
