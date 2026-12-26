/** Clubes: the page's reads, and saving a crest or who runs a club. */
import { deleteStorageObject } from '@/lib/storage'
import { supabase } from '@/lib/supabase'
import { CREST_PALETTE_VERSION } from '@/lib/crestPalette'
import { extractCrestColors, type CrestColors } from '@/lib/crestColor'
import type { ClubPairs, MergePlan } from '../lib/clubPairs'
import type { ClubAccount, ClubDetail, ClubRow, ClubsData, ClubToAssign, CrestNotice, CrestReason, LeaguesData, OpenClaim, OutsideAccount, SimilarClub } from '../lib/clubsPage'
import { call } from './portalApi'

export interface ClubFilters { search: string; country: number | null; owned: boolean | null; crest: boolean | null; invite: boolean }

export const getClubsPage = () => call<ClubsData>('admin_get_clubs')
export const listClubs = (f: ClubFilters, limit: number, offset: number) => call<{ total: number; rows: ClubRow[] }>('admin_list_clubs', {
  p_search: f.search, p_country_id: f.country, p_owned: f.owned, p_crest: f.crest, p_invite: f.invite, p_limit: limit, p_offset: offset,
})
export const getClub = (id: string) => call<ClubDetail>('admin_get_club', { p_id: id })
export const similarClubs = (name: string, country: number) => call<SimilarClub[]>('admin_similar_clubs', { p_name: name, p_country_id: country })
export const findClubAccounts = (search: string) => call<ClubAccount[]>('admin_find_club_accounts', { p_search: search })
/** `profile` null: nobody runs it. */
export const setClubOwner = (club: string, profile: string | null) => call<{ done: boolean; block?: string; club?: string }>('admin_set_club_owner', { p_club_id: club, p_profile_id: profile })

/** Takes the crest off for good (see admin_remove_crest_for_good). `delete`: its file has to go now. */
export const removeCrestForGood = (club: string, old: string, next: string | null, reason: CrestReason | null) => call<{ done: boolean; block?: string; delete?: boolean; notice?: CrestNotice | null }>('admin_remove_crest_for_good', { p_club_id: club, p_old: old, p_new: next, p_reason: reason })
export const crestNoticeWritten = (id: string) => call<boolean>('admin_crest_notice_written', { p_id: id }, true)

type Done = { done: boolean; block?: string }
export const listOpenClaims = () => call<OpenClaim[]>('admin_list_open_claims')
/** How many were marked. */
export const reviewClaims = (ids: string[]) => call<number>('admin_review_claims', { p_ids: ids }, true)
export const revokeClaim = (id: string) => call<Done>('admin_revoke_claim', { p_id: id })
export const listOutsideAccounts = () => call<OutsideAccount[]>('admin_list_outside_accounts')
/** `apart`: the admin said it is not the similar one. */
export const addClubForAccount = (profile: string, apart: boolean) => call<Done>('admin_add_club_for_account', { p_profile_id: profile, p_apart: apart })
export const getLeagues = () => call<LeaguesData>('admin_get_leagues')
export const clubsToAssign = (country: number) => call<ClubToAssign[]>('admin_clubs_to_assign', { p_country_id: country })
/** How many clubs took it. */
export const assignLeague = (league: number, women: boolean, men: boolean, clubs: string[]) => call<number>('admin_assign_league', { p_league_id: league, p_women: women, p_men: men, p_club_ids: clubs }, true)
export const moveLeague = (from: number, to: number) => call<{ done: boolean; clubs?: number }>('admin_move_league', { p_from: from, p_to: to })

export const getClubPairs = () => call<ClubPairs>('admin_get_club_pairs')
export const setClubsApart = (a: string, b: string, apart: boolean) => call<null>('admin_set_clubs_apart', { p_a: a, p_b: b, p_apart: apart }, true)
/** `place`: the club whose country and region stay. Null: what the server suggests. */
export const previewMerge = (kept: string, gone: string, place: string | null) => call<MergePlan>('admin_merge_preview', { p_kept: kept, p_gone: gone, p_place: place })
export const mergeClubs = (kept: string, gone: string, place: string) => call<Done & { counts?: MergePlan['counts'] }>('admin_merge_clubs', { p_kept: kept, p_gone: gone, p_place: place })

export interface CrestWithoutColours { kind: 'profile' | 'world_club'; id: string; crest_url: string }
export const listCrestsWithoutColours = () => call<CrestWithoutColours[]>('admin_crest_backfill_candidates', { p_version: CREST_PALETTE_VERSION })
export const saveCrestColours = (c: CrestWithoutColours, { color, palette }: CrestColors) => {
  const args = { p_crest_url: c.crest_url, p_color: color, p_palette: palette }
  return c.kind === 'profile' ? call<null>('admin_set_crest_colors', { ...args, p_profile_id: c.id }, true) : call<null>('admin_set_world_club_crest_colors', { ...args, p_world_club_id: c.id }, true)
}

/** The colours go with a crest that was just saved, for the covers. `owner`: it is also that account's photo. Never holds up or fails the save: the page of colours finds the ones missing. */
export async function keepCrestColours(club: string, owner: string | null, url: string, file: File): Promise<void> {
  try {
    const colours = await extractCrestColors(file)
    if (!colours) return
    await saveCrestColours({ kind: 'world_club', id: club, crest_url: url }, colours)
    if (owner) await saveCrestColours({ kind: 'profile', id: owner, crest_url: url }, colours)
  } catch { /* said above */ }
}

const SIDE = 1024
/** The whole crest in a square, never cut: what is left around it stays see-through. */
async function wholeSquare(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('Unreadable image')); img.src = url })
    const side = Math.min(SIDE, Math.max(img.naturalWidth, img.naturalHeight))
    const scale = side / Math.max(img.naturalWidth, img.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = side; canvas.height = side
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('No canvas')
    const w = img.naturalWidth * scale; const h = img.naturalHeight * scale
    ctx.drawImage(img, (side - w) / 2, (side - h) / 2, w, h)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No image'))), 'image/png'))
  } finally { URL.revokeObjectURL(url) }
}

/** Null: the file can be used. */
export function crestProblem(file: File): string | null {
  if (!['image/jpeg', 'image/png'].includes(file.type)) return 'El escudo tiene que ser JPG o PNG.'
  return file.size > 5 * 1024 * 1024 ? 'El archivo pesa más de 5 MB. Elige uno más liviano.' : null
}

export async function uploadCrest(clubId: string, file: File): Promise<string> {
  const path = `${clubId}/${Date.now()}.png`
  const { error } = await supabase.storage.from('world-club-logos').upload(path, await wholeSquare(file), { upsert: true, cacheControl: '31536000', contentType: 'image/png' })
  if (error) throw error
  return supabase.storage.from('world-club-logos').getPublicUrl(path).data.publicUrl
}
/** The file of a crest that was never saved on a club. */
export const dropUnsavedCrest = (url: string) => deleteStorageObject({ bucket: 'world-club-logos', publicUrl: url, context: 'admin-drop-unsaved-crest' })
