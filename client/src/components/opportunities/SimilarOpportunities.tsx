import { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Vacancy } from '@/lib/supabase'
import { EntityAvatar } from '@/components/ui/EntityAvatar'
import { roleHeadline } from '@/lib/opportunityCopy'
import { roleIdentity } from '@/lib/opportunityIdentity'
import { similarRoles } from '@/lib/opportunityList'
import { useCountries } from '@/hooks/useCountries'
import { useOpportunitiesT } from '@/i18n/ns/opportunities'
import { countryLabel } from '@/i18n/countryNames'

type SimilarRow = Vacancy & {
  club: { id: string; full_name: string | null; avatar_url: string | null; role: string | null; current_club: string | null; coach_current_role: string | null } | null
  world_club: { id: string; club_name: string | null; avatar_url: string | null; claimed_profile: { avatar_url: string | null } | null } | null
}

interface SimilarOpportunitiesProps {
  vacancy: Pick<Vacancy, 'id' | 'position' | 'gender' | 'opportunity_type'>
  /** The signed-in member, to leave out what they already applied to; null for guests. */
  viewerId: string | null
}

/**
 * Similar opportunities (founder 2026-12-11): the same position and team,
 * open, not applied to. Two at most; the section is absent when there are
 * none. No scores, no counts. Reads go through RLS as the viewer, so a
 * hidden publisher's row comes back without its profile and is left out.
 */
export function SimilarOpportunities({ vacancy, viewerId }: SimilarOpportunitiesProps) {
  const t = useOpportunitiesT()
  const navigate = useNavigate()
  const location = useLocation()
  const { countries } = useCountries()
  const [rows, setRows] = useState<SimilarRow[]>([])
  const { id, position, gender, opportunity_type: type } = vacancy

  useEffect(() => {
    if (!position || !gender) { setRows([]); return }
    let cancelled = false
    void (async () => {
      // A failed read means no section: similar opportunities are a courtesy, never an error on the page.
      try {
        const { data, error } = await supabase
          .from('opportunities')
          .select(`
            *,
            club:profiles!opportunities_club_id_fkey(id, full_name, avatar_url, role, current_club, coach_current_role),
            world_club:world_clubs!opportunities_world_club_id_fkey(id, club_name, avatar_url, claimed_profile:profiles!world_clubs_claimed_profile_id_fkey(avatar_url))
          `)
          .eq('status', 'open')
          .eq('opportunity_type', type)
          .eq('position', position)
          .eq('gender', gender)
          .neq('id', id)
          .order('created_at', { ascending: false })
          .limit(8)
        if (cancelled || error || !data) { if (!cancelled) setRows([]); return }
        const open = (data as unknown as SimilarRow[]).filter((r) => r.club)
        let applied = new Set<string>()
        if (viewerId && open.length > 0) {
          const { data: mine } = await supabase
            .from('opportunity_applications')
            .select('opportunity_id')
            .eq('applicant_id', viewerId)
            .in('opportunity_id', open.map((r) => r.id))
          applied = new Set(((mine as { opportunity_id: string }[] | null) ?? []).map((a) => a.opportunity_id))
        }
        if (cancelled) return
        setRows(similarRoles({ id, position, gender, opportunity_type: type }, open, applied) as SimilarRow[])
      } catch {
        if (!cancelled) setRows([])
      }
    })()
    return () => { cancelled = true }
  }, [id, position, gender, type, viewerId])

  if (rows.length === 0) return null

  return (
    <section className="px-4 pb-6 pt-1" data-testid="similar-opportunities">
      <h2 className="text-[20px] font-semibold leading-6 tracking-[-0.02em] text-ink-1">{t('detail.similarTitle')}</h2>
      <ul className="mt-3 flex flex-col gap-2.5">
        {rows.map((r) => {
          const wc = r.world_club
          const identity = roleIdentity({
            publisherRole: r.club?.role, publisherName: r.club?.full_name, publisherAvatar: r.club?.avatar_url,
            organizationName: r.organization_name, publisherCurrentClub: r.club?.current_club, publisherCoachRole: r.club?.coach_current_role,
            worldClub: wc ? { name: wc.club_name ?? '', avatarUrl: wc.claimed_profile?.avatar_url ?? wc.avatar_url } : null,
          })
          const headline = roleHeadline(r)
          const city = r.location_city?.trim() || ''
          const countryName = r.location_country?.trim() || ''
          const flag = countries.find((c) => c.name.toLowerCase() === countryName.toLowerCase())?.flag_emoji ?? null
          const place = city || countryLabel(countryName) || ''
          const sub = [identity.displayName, place ? `${flag ? `${flag} ` : ''}${place}` : ''].filter(Boolean).join(', ')
          return (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => navigate(`/opportunities/${r.id}`, { state: { from: location.pathname } })}
                className="flex min-h-[64px] w-full items-center gap-3 rounded-[16px] bg-surface-subtle px-3.5 py-2.5 text-left active:bg-surface-muted-pressed"
                data-testid="similar-opportunity"
              >
                <EntityAvatar src={identity.displayLogo} name={identity.displayName} role={identity.hiringClub ? 'club' : 'coach'} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 break-words text-row font-semibold text-ink-1">{headline.title}</span>
                  {sub && <span className="block truncate text-secondary text-ink-2">{sub}</span>}
                </span>
                <ChevronRight className="h-[18px] w-[18px] shrink-0 text-ink-3" strokeWidth={1.8} aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
