/**
 * Fault 58, the detail audit (UX lead, 2026-12-22).
 * A. The opportunity page says the country, from the opportunity itself.
 * B. ink-4 is for dividers, chevrons and disabled icons, never for text.
 * C. No English label inside the Spanish app for the stored vocabularies.
 * D. Small controls keep their look and get a 44 pt hit area.
 * E. No emoji standing in for an icon.
 * F. The club's phone "+" is Tonal while applicants wait, with no flash.
 */
import { render, screen } from '@testing-library/react'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/auth', () => ({ useAuthStore: (sel?: (s: unknown) => unknown) => { const s = { user: { id: 'club-1' }, profile: { id: 'club-1', role: 'club' } }; return sel ? sel(s) : s } }))
vi.mock('@/hooks/useOwnerCrest', () => ({ useOwnerCrest: () => ({ crestUrl: null, palette: null, clubName: 'Club' }) }))
vi.mock('@/hooks/useScouting', () => ({ useScoutingContext: () => ({ ctx: null, roleTitle: null }), useRoleShortlist: () => ({ loading: false, rows: [] }) }))
vi.mock('@/hooks/useRecruitingContext', () => ({ useRecruitingViewKind: vi.fn() }))
vi.mock('@/hooks/useYourReplies', () => ({ useYourReplies: () => null }))
vi.mock('@/hooks/useScrollRestore', () => ({ useScrollRestore: vi.fn() }))
vi.mock('@/components/club/RoleActions', () => ({ RoleActions: () => null }))
vi.mock('@/components/mobile/DrawerAvatarButton', () => ({ DrawerAvatarButton: () => null }))
const roles = vi.hoisted(() => ({ current: { loading: true, open: [] as unknown[], closed: [], expiryDays: 14, refresh: () => {} } }))
vi.mock('@/hooks/useClubRoles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useClubRoles')>()),
  useClubRoles: () => roles.current,
}))

import i18n from '@/i18n'
import esClub from '@/locales/es/club.json'
import esEnums from '@/locales/es/enums.json'
import esMedia from '@/locales/es/media.json'
import esOpportunities from '@/locales/es/opportunities.json'
import esProfileEdit from '@/locales/es/profileEdit.json'
import ClubOpportunitiesScreen from '@/components/club/ClubOpportunitiesScreen'
import { humanizeToken } from '@/lib/identity'
import { LEVEL_SOUGHT_OPTIONS, levelText } from '@/lib/opportunityIntent'
import { flagForCountryName, opportunityPlace } from '@/lib/opportunityPlace'
import { RELATIONSHIP_KEYS, relationshipText } from '@/lib/referenceRelationships'
import { SKILL_TEXT, skillText } from '@/lib/skillText'
import { SPECIALIST_SKILLS } from '@/lib/specialistSkills'
import { MATCH_FORMAT_TEXT, matchFormatText } from '@/lib/umpireMatchFormat'

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8')
afterEach(async () => { await i18n.changeLanguage('en') })
/** The app fetches a language's texts; a test installs them. */
async function spanish() {
  for (const [ns, texts] of Object.entries({ club: esClub, enums: esEnums, media: esMedia, opportunities: esOpportunities, profileEdit: esProfileEdit })) i18n.addResourceBundle('es', ns, texts, true, true)
  await i18n.changeLanguage('es')
}

describe('A. where an opportunity is', () => {
  const countries = [
    { name: 'Australia', common_name: null, flag_emoji: '🇦🇺' },
    { name: 'Kingdom of the Netherlands', common_name: 'Netherlands', flag_emoji: '🇳🇱' },
    { name: 'Singapore', common_name: null, flag_emoji: '🇸🇬' },
  ]
  it('the flag is the one of the opportunity’s country, by its name or its common name', () => {
    expect(flagForCountryName(countries, 'Australia')).toBe('🇦🇺')
    expect(flagForCountryName(countries, ' netherlands ')).toBe('🇳🇱')
    expect(flagForCountryName(countries, 'Atlantis')).toBeNull()
    expect(flagForCountryName(countries, null)).toBeNull()
  })
  it('city and country, with the flag: "🇦🇺 Perth, Australia"', () => {
    expect(opportunityPlace('🇦🇺', 'Perth', 'Australia')).toBe('🇦🇺 Perth, Australia')
  })
  it('no city: the flag and the country', () => {
    expect(opportunityPlace('🇦🇺', null, 'Australia')).toBe('🇦🇺 Australia')
    expect(opportunityPlace('🇦🇺', '  ', 'Australia')).toBe('🇦🇺 Australia')
  })
  it('a city named like its country is said once', () => {
    expect(opportunityPlace('🇸🇬', 'Singapore', 'Singapore')).toBe('🇸🇬 Singapore')
    expect(opportunityPlace('🇸🇬', 'singapore', 'Singapore')).toBe('🇸🇬 Singapore')
  })
  it('a country the list does not know still reads, without a flag; nothing at all stays empty', () => {
    expect(opportunityPlace(null, 'Berlin', 'Germany')).toBe('Berlin, Germany')
    expect(opportunityPlace(null, 'Berlin', null)).toBe('Berlin')
    expect(opportunityPlace('🇩🇪', null, null)).toBe('')
  })
  it('the page takes the flag from the opportunity, never from the linked club, on phone and desktop', () => {
    const page = src('pages/OpportunityDetailPage.tsx')
    expect(page).toContain('flagForCountryName(countries, opportunity.location_country)')
    expect(page.match(/countryFlag=\{placeFlag\}/g)).toHaveLength(2)
    expect(page).not.toContain('countryFlag={worldClub')
    for (const f of ['components/opportunities/OpportunityDetailMobile.tsx', 'components/opportunities/OpportunityDetailDesktop.tsx']) {
      const s = src(f)
      expect(s).toContain('opportunityPlace(countryFlag, city, country)')
      // The country is never cut: the place line wraps, the league sits on its own line.
      expect(s).toMatch(/className="block break-words text-secondary text-ink-2" data-testid="role-place"/)
      expect(s).toContain('data-testid="role-place-league"')
    }
  })
})

describe('B. ink-4 never colours text', () => {
  const TEXT_TAGS = new Set(['p', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'label', 'li', 'dt', 'dd', 'td', 'th', 'time', 'small', 'div', 'a', 'input', 'textarea'])
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) { if (name !== '__tests__' && name !== 'admin') walk(full) }
      else if (name.endsWith('.tsx')) files.push(full)
    }
  }
  walk(resolve(__dirname, '..'))

  it('no text element, placeholder or value uses text-ink-4', () => {
    const found: string[] = []
    for (const file of files) {
      const s = readFileSync(file, 'utf8')
      for (const m of s.matchAll(/text-ink-4/g)) {
        const before = s.slice(0, m.index)
        const tags = [...before.matchAll(/<([A-Za-z][A-Za-z0-9.]*)/g)]
        const tag = tags[tags.length - 1]
        if (!tag) continue
        const opening = before.slice(tag.index).replace(/=>/g, '')
        if (opening.includes('>')) continue // not inside an opening tag: a class map, checked by the rule below
        if (TEXT_TAGS.has(tag[1])) found.push(`${file.split('/src/')[1]}:${before.split('\n').length} <${tag[1]}>`)
      }
    }
    expect(found).toEqual([])
  })

  it('the chat reads: time and "edited" on both sides, and the composer counter', () => {
    const bubble = src('features/chat-v2/components/MessageBubble.tsx')
    expect(bubble.match(/isMine \? 'text-white\/90' : 'text-ink-2'/g)).toHaveLength(2)
    expect(bubble).not.toContain("'text-white/60'")
    expect(src('features/chat-v2/components/Composer.tsx')).toContain("default: return 'text-ink-2'")
  })
})

describe('C. no English label inside the Spanish app', () => {
  // Words that are the same in both languages.
  const SAME = new Set(['Indoor', 'Club', 'Hockey5s'])
  const english = (v: string) => humanizeToken(v) as string

  it('English is unchanged for every stored value', () => {
    for (const s of SPECIALIST_SKILLS) expect(skillText(s.value)).toBe(english(s.value))
    for (const l of LEVEL_SOUGHT_OPTIONS) expect(levelText(l.value)).toBe(english(l.value))
    for (const r of Object.keys(RELATIONSHIP_KEYS)) expect(relationshipText(r)).toBe(english(r))
    for (const f of Object.keys(MATCH_FORMAT_TEXT)) expect(matchFormatText(f)).toBe(english(f))
  })

  it('every skill a profile or an opportunity can store has a text', () => {
    expect(Object.keys(SKILL_TEXT).sort()).toEqual(SPECIALIST_SKILLS.map((s) => s.value).sort())
  })

  it('Spanish: every stored skill, level, relationship, match format and category reads in Spanish', async () => {
    const CATEGORIES = ['adult_women', 'adult_men', 'girls', 'boys', 'mixed']
    const POSITIONS = ['goalkeeper', 'defender', 'midfielder', 'forward']
    // What English shows, read before the language changes.
    const inEnglish = new Map([...SPECIALIST_SKILLS.map((x) => x.value), ...LEVEL_SOUGHT_OPTIONS.map((x) => x.value), ...Object.keys(RELATIONSHIP_KEYS), ...Object.keys(MATCH_FORMAT_TEXT), ...CATEGORIES, ...POSITIONS].map((v) => [v, english(v)]))
    await spanish()
    const leaks: string[] = []
    const check = (kind: string, value: string, shown: string | null) => {
      if (!shown) leaks.push(`${kind} ${value}: nothing`)
      else if (shown === inEnglish.get(value) && !SAME.has(shown)) leaks.push(`${kind} ${value}: ${shown}`)
    }
    for (const s of SPECIALIST_SKILLS) check('skill', s.value, skillText(s.value))
    for (const l of LEVEL_SOUGHT_OPTIONS) check('level', l.value, levelText(l.value))
    for (const r of Object.keys(RELATIONSHIP_KEYS)) check('relationship', r, relationshipText(r))
    for (const f of Object.keys(MATCH_FORMAT_TEXT)) check('format', f, matchFormatText(f))
    for (const c of CATEGORIES) check('category', c, humanizeToken(c))
    for (const p of POSITIONS) check('position', p, humanizeToken(p))
    expect(leaks).toEqual([])
    expect(skillText('drag_flicker')).toBe('Arrastrada')
    expect(levelText('high_performance')).toBe('Alto rendimiento')
    expect(levelText('elite')).toBe('Élite')
    expect(relationshipText('Teammate')).toBe('Compañero/a de equipo')
  })

  it('a value outside the vocabulary still reads cleanly in both languages', async () => {
    expect(skillText('aerial_specialist')).toBe('Aerial specialist')
    expect(skillText('constructor')).toBe('Constructor')
    await spanish()
    expect(relationshipText('Neighbour')).toBe('Neighbour')
    expect(levelText(null)).toBeNull()
  })

  it('the screens members read use these texts, not the English fallback', () => {
    for (const f of ['components/opportunities/OpportunityDetailMobile.tsx', 'components/opportunities/OpportunityDetailDesktop.tsx']) {
      expect(src(f)).toContain('levelText(vacancy.level_sought)')
      expect(src(f)).toContain('{skillText(s)}')
    }
    expect(src('lib/opportunityCopy.ts')).toContain('label: skillText(s) ?? s')
    for (const f of ['components/dashboard/bento/HeroIdentityCard.tsx', 'components/profile/mobile/ProfileLongScroll.tsx', 'components/profile/mobile/EditProfileScreen.tsx', 'components/profile/v2/PlayerProfileV2.tsx']) {
      expect(src(f)).not.toMatch(/humanizeToken\((skill|sk|s)\)/)
    }
    for (const f of ['components/profile/v2/PlayerProfileV2.tsx', 'components/profile/v2/UmpireProfileV2.tsx', 'components/profile/mobile/ReferencesScreen.tsx', 'components/profile/mobile/WriteReferenceSheet.tsx', 'components/profile/mobile/ProfileLongScroll.tsx']) {
      expect(src(f)).not.toMatch(/humanizeToken\([a-zA-Z.]*[rR]elationship[a-zA-Z]*\)/)
    }
    expect(src('components/profile/v2/UmpireProfileV2.tsx')).toContain('matchFormatText(a.match_format)')
  })
})

describe('D. small controls have a 44 pt hit area', () => {
  const HIT = "relative before:absolute before:content-['']"
  const cases: Array<[string, string, string]> = [
    ['Hockia AI, remove the opportunity chip (28)', 'components/hockiaAi/HockiaAiSheet.tsx', `${HIT} before:-inset-2 flex h-7 w-7`],
    ['Member preview, close (32)', 'components/community/MemberPreviewSheet.tsx', `${HIT} before:-inset-1.5 -mr-2 flex h-8 w-8`],
    ['Toast, close (32)', 'components/Toast.tsx', `${HIT} before:-inset-1.5 flex h-8 w-8`],
    ['Club search, unlink (36)', 'components/WorldClubSearch.tsx', `${HIT} before:-inset-1 flex h-9 w-9`],
    ['Post an opportunity, remove photo (36)', 'components/club/PostRoleScreen.tsx', `${HIT} before:inset-x-0 before:-inset-y-1 mt-1 h-9`],
    ['Opportunity page, More (18 high)', 'components/opportunities/OpportunityDetailMobile.tsx', `${HIT} before:-inset-x-2 before:-inset-y-[13px] mt-1.5`],
    ['Signed-out Join (36)', 'components/Header.tsx', `${HIT} before:inset-x-0 before:-inset-y-1 px-4 py-2`],
  ]
  it.each(cases)('%s', (_name, file, cls) => { expect(src(file)).toContain(cls) })
  it('Hockia AI apply, both chips (36)', () => {
    expect(src('components/hockiaAi/ApplyFlow.tsx').split(`${HIT} before:inset-x-0 before:-inset-y-1 h-9 rounded-full`)).toHaveLength(3)
  })
  it('the member preview close icon is readable', () => {
    expect(src('components/community/MemberPreviewSheet.tsx')).toMatch(/h-8 w-8 items-center justify-center rounded-full text-ink-2"/)
  })
})

describe('E. no emoji standing in for an icon', () => {
  it('profile skills use the skill icons; the applicants list uses the shared state pattern', () => {
    const profile = src('components/profile/v2/PlayerProfileV2.tsx')
    expect(profile).not.toContain('🎯')
    expect(profile).toContain('specialistIcon(skill)')
    const applicants = src('pages/ApplicantsList.tsx')
    expect(applicants).not.toMatch(/⚠️|📭/)
    expect(applicants.match(/<WorldMessage /g)).toHaveLength(2)
  })
})

describe('F. the club’s "+" on the phone', () => {
  const role = (id: string, toReview: number) => ({
    id, status: 'open', title: 'Midfielder', opportunity_type: 'player', position: 'midfielder', gender: 'Men', playing_category: 'adult_men',
    created_at: '2026-10-01T00:00:00Z', published_at: '2026-10-01T00:00:00Z', application_deadline: null, location_city: 'Madrid', cover_url: null,
    pipeline: { toReview, shortlisted: 0, declined: 0, closed: 0, total: toReview },
    pendingAppliedAt: toReview > 0 ? ['2026-10-20T10:00:00Z'] : [],
  })
  const set = (loading: boolean, open: unknown[]) => { roles.current = { loading, open, closed: [], expiryDays: 14, refresh: () => {} } }
  const plus = () => screen.getByTestId('club-post-plus')
  const draw = () => render(<MemoryRouter><ClubOpportunitiesScreen /></MemoryRouter>)

  it('nothing known yet, still loading: Tonal, so it never goes from solid to soft', () => {
    set(true, [])
    draw()
    expect(plus()).toHaveAttribute('data-emphasis', 'tonal')
  })

  it('applicants waiting: Tonal, soft violet with a violet icon; same size and name', () => {
    set(false, [role('r1', 2)])
    draw()
    expect(plus()).toHaveAttribute('data-emphasis', 'tonal')
    expect(plus().className).toContain('bg-brand-soft text-brand-primary')
    expect(plus().className).toContain('h-[44px] w-[44px]')
    expect(plus()).toHaveAccessibleName('Post an opportunity')
  })

  it('nobody waiting: solid violet as before, and it stays solid while the list reloads', () => {
    set(false, [role('r1', 0)])
    const view = draw()
    expect(plus()).toHaveAttribute('data-emphasis', 'primary')
    expect(plus().className).toContain('bg-brand-primary text-white')
    set(true, [])
    view.rerender(<MemoryRouter><ClubOpportunitiesScreen /></MemoryRouter>)
    expect(plus()).toHaveAttribute('data-emphasis', 'primary')
  })

  it('the coach’s plain "+" is not this button', () => {
    expect(src('pages/OpportunitiesPage.tsx')).toContain("<IconButton label={t('list.postOpportunity')} onClick={postNew}>")
  })
})
