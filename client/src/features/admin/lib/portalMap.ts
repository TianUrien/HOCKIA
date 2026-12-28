/**
 * Everything the portal can show or do, in one list (founder approved
 * 2026-12-28). The search at the top and the page "Dónde está cada cosa" both
 * read it. A new page of the portal goes here: adminPortalMap.test fails if a
 * route is missing.
 */
import { SECTIONS, TOOL_GROUPS, type PortalSection } from './portal'

export const MAP_PATH = '/admin/map'
export const MAP_NAME = 'Dónde está cada cosa'

export interface PortalPlace {
  name: string
  detail: string
  section: PortalSection['key']
  to: string
  /** The card inside the page: its `data-portal-spot`. */
  spot?: string
  /** Other words that find it. */
  words?: string
  /** Not on the page "Dónde está cada cosa". */
  searchOnly?: true
  /** A page of the old portal: after every other result. Goes away when its new page replaces it. */
  old?: true
}

const NAMED: PortalPlace[] = [
  { section: 'hoy', name: 'Qué tengo que resolver', detail: 'Lo pendiente de ahora', words: 'pendientes atención', to: '/admin/overview', spot: 'atencion' },
  { section: 'hoy', name: 'Cuántos miembros hay', detail: 'El total y cuántos se sumaron en 7 días', words: 'total usuarios', to: '/admin/overview', spot: 'miembros' },
  { section: 'hoy', name: 'Cuántos entraron esta semana', detail: 'Los que abrieron Hockia en 7 días', words: 'activos', to: '/admin/overview', spot: 'entraron' },
  { section: 'hoy', name: 'Informe mensual', detail: 'El resumen de cada mes', words: 'reporte del mes', to: '/admin/monthly-report' },

  { section: 'objetivos', name: 'Las metas de marzo', detail: 'Cuánto falta para cada una', words: 'goals objetivos', to: '/admin/goals' },
  { section: 'objetivos', name: 'Cuántos ficharon', detail: 'Jugadores que ficharon por un club', words: 'fichajes incorporaciones', to: '/admin/goals', spot: 'fichajes' },

  { section: 'usuarios', name: 'Miembros nuevos y cómo llegaron', detail: 'Cuántos se suman y de dónde vienen', words: 'registros origen crecimiento', to: '/admin/people', spot: 'como-llegaron' },
  { section: 'usuarios', name: 'Cuántos hay de cada rol', detail: 'La mezcla de miembros', words: 'jugadores entrenadores clubes marcas árbitros', to: '/admin/people', spot: 'roles' },
  { section: 'usuarios', name: 'Países', detail: 'Miembros y clubes de cada país', words: 'nacionalidad dónde están', to: '/admin/people/countries' },
  { section: 'usuarios', name: 'Género y posición', detail: 'Qué jugadores hay', words: 'hombres mujeres porteros arqueros', to: '/admin/people/gender' },
  { section: 'usuarios', name: 'iPhone, Android o computadora', detail: 'Desde qué dispositivo entran', words: 'dispositivos celular iOS', to: '/admin/people', spot: 'dispositivos' },
  { section: 'usuarios', name: 'Registros sin terminar', detail: 'Cuántos son y qué recordatorios recibieron', words: 'incompletos sin perfil', to: '/admin/people', spot: 'sin-terminar' },
  { section: 'usuarios', name: 'Edad sin confirmar', detail: 'A cuántos les falta la fecha', words: 'fecha de nacimiento menores', to: '/admin/people', spot: 'edad' },

  { section: 'clubes', name: 'Agregar o corregir un club', detail: 'El directorio de clubes', words: 'editar sumar world mundo', to: '/admin/world' },
  { section: 'clubes', name: 'Subir un escudo', detail: 'Clubes que no tienen el suyo', words: 'logo foto', to: '/admin/world', spot: 'escudos' },
  { section: 'clubes', name: 'Revisar clubes registrados', detail: 'Cuentas que eligieron su club', words: 'reclamados', to: '/admin/world/claims' },
  { section: 'clubes', name: 'Unir clubes repetidos', detail: 'Pares para comparar', words: 'duplicados', to: '/admin/world/pairs' },
  { section: 'clubes', name: 'Ligas y regiones', detail: 'Las de cada país', words: 'torneos provincias', to: '/admin/world/leagues' },
  { section: 'clubes', name: 'Deshacer un cambio', detail: 'Los últimos cambios del directorio', words: 'historial de clubes', to: '/admin/world/changes' },
  { section: 'clubes', name: 'Clubes con cuenta, fuera del directorio', detail: 'No eligieron su lugar en World', to: '/admin/world/accounts' },
  { section: 'clubes', name: 'Colores de los escudos', detail: 'Los de la portada de cada oportunidad', to: '/admin/world/colours', searchOnly: true },

  { section: 'oportunidades', name: 'Si los clubes responden', detail: 'Las postulaciones con respuesta', words: 'respuestas 14 días', to: '/admin/opportunities', spot: 'respuestas' },
  { section: 'oportunidades', name: 'Quién tiene gente esperando', detail: 'Clubes y entrenadores que no contestaron', words: 'postulaciones sin respuesta', to: '/admin/opportunities', spot: 'esperando' },
  { section: 'oportunidades', name: 'Qué oportunidades faltan', detail: 'Dónde hay más interés que puestos', to: '/admin/opportunities', spot: 'faltan' },
  { section: 'oportunidades', name: 'Lista de oportunidades', detail: 'Verlas una por una', words: 'abiertas quitar', to: '/admin/opportunities/list' },

  { section: 'uso', name: 'Cuántos vuelven', detail: 'Por rol, país y fecha', words: 'retención regresan', to: '/admin/usage/retention' },
  { section: 'uso', name: 'Los que más entran', detail: 'Quiénes son y cuánto entran', words: 'activos mejores', to: '/admin/usage/active' },
  { section: 'uso', name: 'Quién le escribe a quién', detail: 'Por rol, y los más buscados', words: 'mensajes chats contactados', to: '/admin/usage/messages' },
  { section: 'uso', name: 'Notificaciones del teléfono', detail: 'Cuántos las tienen activadas', words: 'avisos push', to: '/admin/usage', spot: 'notificaciones' },
  { section: 'uso', name: 'Hockia AI', detail: 'Cuántos la usan', words: 'inteligencia artificial búsquedas', to: '/admin/usage', spot: 'hockia-ai' },
  { section: 'uso', name: 'Cuentas eliminadas', detail: 'Cuántas personas se fueron y por qué', words: 'borradas bajas cerraron', to: '/admin/usage', spot: 'eliminadas' },
  { section: 'uso', name: 'Cuentas eliminadas, una por una', detail: 'Fecha, rol, país, motivo y comentario', to: '/admin/account-deletions', searchOnly: true },
  { section: 'uso', name: 'Publicaciones de los miembros', detail: 'Publicaciones, me gusta y comentarios', words: 'posts inicio', to: '/admin/feed' },
  { section: 'uso', name: 'Comentarios y calificaciones', detail: 'Lo que los miembros nos escriben', words: 'opiniones estrellas', to: '/admin/feedback' },

  { section: 'seguridad', name: 'Reportes sin revisar', detail: 'Los que esperan tu decisión', words: 'quejas denuncias', to: '/admin/reports', spot: 'reportes' },
  { section: 'seguridad', name: 'Spam', detail: 'Cuentas con alguna señal', words: 'molestan', to: '/admin/reports', spot: 'spam' },
  { section: 'seguridad', name: 'Cuentas que bloqueaste', detail: 'Cuántas son y la lista', words: 'bloqueados', to: '/admin/reports', spot: 'bloqueos' },
  { section: 'seguridad', name: 'Bloqueos entre miembros', detail: 'Cuentas que otros miembros bloquearon', words: 'quién bloquea', to: '/admin/member-blocks' },
  { section: 'seguridad', name: 'Clubes sin verificar', detail: 'Con una oportunidad abierta', words: 'verificación', to: '/admin/reports', spot: 'controles' },
  { section: 'seguridad', name: 'Intentos de ingreso', detail: 'Ingresos y registros por red y dispositivo', words: 'accesos ataques', to: '/admin/sign-in-traffic' },

  { section: 'gastos', name: 'Cuánto se paga por mes', detail: 'El total y a quién', words: 'costos proveedores facturas', to: '/admin/costs', spot: 'por-mes' },
  { section: 'gastos', name: 'Límites por pasarse', detail: 'Cuánto queda en cada plan', words: 'topes planes', to: '/admin/costs', spot: 'limites' },

  { section: 'herramientas', name: 'Buscar y editar un perfil', detail: 'Corregir datos, bloquear o marcar como prueba', to: '/admin/directory' },
  { section: 'herramientas', name: 'Emails y campañas', detail: 'Plantillas, envíos y resultados', to: '/admin/email' },
  { section: 'herramientas', name: 'Contactos externos', detail: 'Clubes y personas fuera de Hockia', words: 'outreach', to: '/admin/outreach' },
  { section: 'herramientas', name: 'Ofertas de marcas', detail: 'Revisar y bajar ofertas', words: 'promociones', to: '/admin/offers' },
  { section: 'herramientas', name: 'Historial de cambios', detail: 'Todo lo que se hizo desde este portal', words: 'auditoría', to: '/admin/audit-log' },
  { section: 'herramientas', name: 'Cuentas sin perfil y datos por corregir', detail: 'Personas que entraron y no eligieron su rol', to: '/admin/data-issues' },
]

const named = new Set(NAMED.map((place) => place.to))
/** The old pages, all in English: only in the search, with the name they have in lib/portal.ts. */
const OTHERS: PortalPlace[] = [
  ...SECTIONS.flatMap((section) => section.old.map((page) => ({ page, section: section.key }))),
  ...TOOL_GROUPS.flatMap((group) => group.items.map((page) => ({ page, section: 'herramientas' as const }))),
].filter(({ page }) => !named.has(page.path)).map(({ page, section }) => ({ section, name: page.label, detail: 'Página anterior, en inglés.', words: page.detail, to: page.path, searchOnly: true, old: true }))

/** The entries of the menu: found by their own name, never listed twice. */
const MENU: PortalPlace[] = SECTIONS.map((s) => ({ section: s.key, name: s.label, detail: s.detail, to: s.to, searchOnly: true }))

export const PLACES: PortalPlace[] = [...NAMED, ...OTHERS, ...MENU]

export const sectionLabel = (key: PortalSection['key']) => SECTIONS.find((s) => s.key === key)!.label

/** "En Uso. Cuántas personas...": an entry of the menu does not say it is inside itself. */
export const placePrefix = (place: PortalPlace) => (place.name === sectionLabel(place.section) ? '' : `En ${sectionLabel(place.section)}. `)

// ── Finding ───────────────────────────────────────────────────────────

/** No accents, no capitals, one letter for each letter, so positions still match. */
const plain = (text: string) => Array.from(text, (c) => c.normalize('NFD').charAt(0).toLowerCase()).join('')
const wordsOf = (typed: string) => plain(typed.normalize('NFC')).split(/[^a-z0-9]+/).filter(Boolean)

/** Where each typed word starts a word of the text; null if one does not. */
function starts(text: string, typed: string[]): [number, number][] | null {
  const value = plain(text)
  const found: [number, number][] = []
  for (const word of typed) {
    const at = new RegExp(`(^|[^a-z0-9])${word}`).exec(value)
    if (!at) return null
    const from = at.index + at[1].length
    found.push([from, from + word.length])
  }
  return found
}

export const MIN_LETTERS = 2

/** At most 4: the ones whose name matches, then the rest, each in the list's order. Old pages go last. */
export function findPlaces(typed: string, most = 4): PortalPlace[] {
  const words = wordsOf(typed)
  if (typed.trim().length < MIN_LETTERS || words.length === 0) return []
  const byName = PLACES.filter((p) => starts(p.name, words))
  const rest = PLACES.filter((p) => !byName.includes(p) && starts(`${p.name} ${p.detail} ${p.words ?? ''}`, words))
  const found = [...byName, ...rest]
  return [...found.filter((p) => !p.old), ...found.filter((p) => p.old)].slice(0, most)
}

/** The text in pieces, with the ones that match what was typed. */
export function matchedPieces(text: string, typed: string): { text: string; match: boolean }[] {
  const spans = wordsOf(typed).flatMap((word) => starts(text, [word]) ?? []).sort((a, b) => a[0] - b[0])
  const pieces: { text: string; match: boolean }[] = []
  let at = 0
  for (const [from, to] of spans) {
    if (to <= at) continue
    if (from > at) pieces.push({ text: text.slice(at, from), match: false })
    pieces.push({ text: text.slice(Math.max(at, from), to), match: true })
    at = to
  }
  if (at < text.length) pieces.push({ text: text.slice(at), match: false })
  return pieces
}

// ── Going to a card ─────────────────────────────────────────────────────

export interface AskedSpot { id: string; name: string }
/** Travels in the navigation, never in the address. */
export const placeState = (place: PortalPlace) => (place.spot ? { portalSpot: { id: place.spot, name: place.name } satisfies AskedSpot } : null)
export const askedSpot = (state: unknown): AskedSpot | null => (state as { portalSpot?: AskedSpot } | null)?.portalSpot ?? null
