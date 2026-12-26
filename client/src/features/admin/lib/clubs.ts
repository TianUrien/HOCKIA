/**
 * Clubes: the words for what changed in the directory (admin-clubs-spec.md).
 * Server: 20270103100000_world_directory_changes.sql.
 */
import { n } from './portal'
import { countryName } from './people'

export interface DirectoryChange {
  id: number
  at: string
  kind: 'club' | 'league' | 'region' | 'claim'
  action: 'added' | 'edited' | 'deleted'
  name: string
  club_id: string | null
  crest: string | null
  /** Made by the admin who is reading. */
  mine: boolean
  admin: string | null
  /** Only the fields that changed, with names instead of ids. Null unless it is an edit. */
  old: Record<string, unknown> | null
  new: Record<string, unknown> | null
  is_undo: boolean
  /** The new crest also became the photo of the account that runs the club. */
  owner_photo: boolean
  /** This club went when it was merged with this other one. */
  merged_into?: string | null
  /** This edit was made by a merge with this other club. */
  merged_from?: string | null
  /** The crest that merge left without a club, while its file is kept. */
  spare_crest?: string | null
  /** Why it cannot be taken back. Null: it can. */
  block: string | null
}
export interface DirectoryChanges { total: number; rows: DirectoryChange[] }

const FIELDS: Record<string, { label: string; none: string }> = {
  club_name: { label: 'Nombre', none: 'Sin nombre' },
  name: { label: 'Nombre', none: 'Sin nombre' },
  country_id: { label: 'País', none: 'Sin país' },
  province_id: { label: 'Región', none: 'Sin región' },
  women_league_id: { label: 'Liga de mujeres', none: 'Sin liga' },
  men_league_id: { label: 'Liga de hombres', none: 'Sin liga' },
  avatar_url: { label: 'Escudo', none: 'Sin escudo' },
  claimed_profile_id: { label: 'Cuenta que lo administra', none: 'Ninguna' },
  verified_at: { label: 'Marca de verificado', none: 'No' },
  tier: { label: 'Nivel', none: 'Sin nivel' },
  level_band_global: { label: 'Nivel mundial', none: 'Sin nivel' },
  parent_pyramid_id: { label: 'Liga superior', none: 'Ninguna' },
  display_order: { label: 'Orden en la lista', none: 'Sin orden' },
  description: { label: 'Descripción', none: 'Sin descripción' },
  status: { label: 'Reclamo', none: 'Sin estado' },
  reviewed_at: { label: 'Reclamo revisado', none: 'Sin revisar' },
}
const ORDER = Object.keys(FIELDS)
const STATUS: Record<string, string> = { pending: 'Pendiente', auto_approved: 'Aprobado al momento', approved: 'Aprobado', rejected: 'Rechazado', revoked: 'Se le quitó el club' }
const KIND = { club: 'Club', league: 'Liga', region: 'Región', claim: 'Reclamo' }

function say(field: string, value: unknown): string {
  if (value == null) return FIELDS[field]?.none ?? 'Nada'
  if (field === 'country_id') return countryName(String(value))
  if (field === 'avatar_url') return 'Con escudo'
  if (field === 'verified_at') return 'Sí'
  if (field === 'reviewed_at') return 'Está bien'
  if (field === 'status') return STATUS[String(value)] ?? String(value)
  if (field === 'claimed_profile_id') return String(value) || 'Una cuenta que ya no existe'
  return String(value)
}

/** What changed, one line for each field. An addition or a deletion has none. */
export function changeLines(c: DirectoryChange): { label: string; before: string; after: string }[] {
  if (c.action !== 'edited' || !c.new) return []
  // Taking the club away also stamps the claim as reviewed: one line says it.
  const keys = Object.keys(c.new).filter((k) => !(k === 'reviewed_at' && 'status' in c.new!))
  return keys.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).map((key) => ({ label: FIELDS[key]?.label ?? key, before: say(key, c.old?.[key]), after: say(key, c.new![key]) }))
}

/** "Nombre y liga de hombres", "Club eliminado". */
export function changeTitle(c: DirectoryChange): string {
  const what = KIND[c.kind]
  if (c.action === 'added') return `${what} ${c.kind === 'club' ? 'agregado' : 'agregada'}${c.is_undo ? ' otra vez' : ''}`
  if (c.merged_into) return `Unido con ${c.merged_into}`
  if (c.action === 'deleted') return `${what} ${c.kind === 'club' ? 'eliminado' : 'eliminada'}`
  const labels = changeLines(c).flatMap((l) => (l.label === 'Escudo' && c.owner_photo ? ['Escudo', 'Foto de la cuenta'] : [l.label]))
  const text = labels.map((l, i) => (i === 0 ? l : l.toLowerCase())).join(', ').replace(/, ([^,]*)$/, ' y $1')
  if (c.merged_from) return `Al unirlo con ${c.merged_from}: ${text.toLowerCase()}`
  return `${c.kind === 'league' || c.kind === 'region' ? `${what}: ${text.toLowerCase()}` : text}${c.is_undo ? ' (deshecho)' : ''}`
}

const two = (value: number) => String(value).padStart(2, '0')

/** "Tú, hoy 10:12". Local time: the reader compares it with their own day. */
export function whoAndWhen(c: Pick<DirectoryChange, 'at' | 'mine' | 'admin'>, now = new Date()): string {
  const at = new Date(c.at)
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()) / 86_400_000)
  const day = days === 0 ? 'hoy' : days === 1 ? 'ayer' : at.toLocaleDateString('es-AR', { day: 'numeric', month: 'long', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
  return `${c.mine ? 'Tú' : c.admin ?? 'Alguien que ya no está en el equipo'}, ${day} ${two(at.getHours())}:${two(at.getMinutes())}`
}

/** Why there is no button. Null: nothing to say. */
export function blockText(block: string | null): string | null {
  switch (block) {
    case 'undone': return 'Ya se deshizo'
    case 'changed_later': return 'Después cambió otra vez'
    case 'name_taken': return 'Ya hay otro club con ese nombre'
    case 'file_gone': return 'El escudo anterior ya no está guardado'
    case 'photo_gone': return 'La foto anterior de la cuenta ya no está guardada'
    case 'in_use': return 'Ahora alguien lo usa'
    case 'owner': return 'Se corrige desde el club'
    case 'account_removed': return 'Era de una cuenta que se eliminó'
    case 'merged': return 'Solo ingeniería lo puede separar'
    case 'gone': return 'Ya no existe'
    case 'not_kept': return 'No se puede recuperar'
    default: return null
  }
}

const IN_USE: Record<string, [string, string]> = {
  owner: ['una cuenta que lo administra', 'cuentas que lo administran'], members: ['1 miembro', 'miembros'], careers: ['1 trayectoria', 'trayectorias'],
  opportunities: ['1 oportunidad', 'oportunidades'], clubs: ['1 club', 'clubes'], leagues: ['1 liga', 'ligas'], recruiting: ['1 búsqueda de personal', 'búsquedas de personal'],
}

/** The server's refusal to delete, with what still points there. Null: another error. */
export function inUseText(error: { details?: string | null; hint?: string | null }): string | null {
  if (error.details !== 'world_directory_in_use') return null
  let counts: Record<string, number> = {}
  try { counts = JSON.parse(error.hint ?? '{}') } catch { /* the sentence works without counts */ }
  const parts = Object.entries(counts).filter(([, v]) => v > 0).map(([key, v]) => (IN_USE[key] ? (v === 1 ? IN_USE[key][0] : `${n(v)} ${IN_USE[key][1]}`) : `${n(v)} ${key}`))
  return `No se puede eliminar${parts.length ? `: tiene ${parts.join(', ').replace(/, ([^,]*)$/, ' y $1')}` : ' porque alguien lo usa'}.`
}
