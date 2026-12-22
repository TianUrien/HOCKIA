/**
 * Fault 59: in Admin > Opportunities the founder could not tell posts apart,
 * because clubs reuse titles. The list shows the position with the team under
 * it and the time under the date; under a minute to the first application is
 * "<1m", not a dash.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import { formatAdminDate, formatAdminTime } from '@/features/admin/utils/formatDate'
import { adminPositionAndTeam, adminPositionLine, adminTeamLine, timeToFirstApp } from '@/features/admin/utils/opportunityRow'

const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8')

describe('Admin › Opportunities: position and team', () => {
  it('a player opportunity: the position as the app names it, the team under it', () => {
    const row = { opportunity_type: 'player', position: 'midfielder', gender: 'Women' }
    expect(adminPositionLine(row)).toBe('Midfielder')
    expect(adminTeamLine(row)).toBe("Women's")
    expect(adminPositionAndTeam(row)).toBe("Midfielder, Women's")
  })

  it('every team reads as the app says it', () => {
    expect(['Women', 'Men', 'Mixed', 'Girls', 'Boys'].map((gender) => adminTeamLine({ opportunity_type: 'player', position: 'forward', gender })))
      .toEqual(["Women's", "Men's", 'Mixed', 'Girls', 'Boys'])
  })

  it('a coach opportunity says "coach" once: not after "Head coach", after a position that does not say it', () => {
    expect(adminPositionLine({ opportunity_type: 'coach', position: 'head_coach', gender: 'Men' })).toBe('Head coach')
    expect(adminTeamLine({ opportunity_type: 'coach', position: 'head_coach', gender: 'Men' })).toBe("Men's")
    expect(adminTeamLine({ opportunity_type: 'coach', position: 'performance_analyst', gender: 'Women' })).toBe("Women's, coach")
    expect(adminTeamLine({ opportunity_type: 'coach', position: null, gender: null })).toBe('Coach')
  })

  it('missing values: "Not set", and no second line when there is no team', () => {
    expect(adminPositionLine({ opportunity_type: 'player', position: null, gender: null })).toBe('Not set')
    expect(adminTeamLine({ opportunity_type: 'player', position: null, gender: null })).toBeNull()
    expect(adminPositionAndTeam({ opportunity_type: 'player', position: null, gender: null })).toBeNull()
  })

  it('two posts with the same title and club are told apart by the position', () => {
    const a = { title: 'Men’s 1st Team', opportunity_type: 'player', position: 'goalkeeper', gender: 'Men' }
    const b = { title: 'Men’s 1st Team', opportunity_type: 'player', position: 'defender', gender: 'Men' }
    expect(adminPositionLine(a)).not.toBe(adminPositionLine(b))
  })
})

describe('Admin › Opportunities: time to the first application', () => {
  it('no application yet is a dash; under a minute is "<1m", never a dash', () => {
    expect(timeToFirstApp(null)).toBe('—')
    expect(timeToFirstApp(undefined)).toBe('—')
    expect(timeToFirstApp(0)).toBe('<1m')
    expect(timeToFirstApp(0.4)).toBe('<1m')
    // A first application before the (re)publishing time: the time is not known.
    expect(timeToFirstApp(-5)).toBe('—')
    expect(timeToFirstApp(-0.2)).toBe('—')
  })
  it('minutes, hours and days as before', () => {
    expect(timeToFirstApp(1)).toBe('1m')
    expect(timeToFirstApp(59)).toBe('59m')
    expect(timeToFirstApp(60)).toBe('1h')
    expect(timeToFirstApp(1439)).toBe('24h')
    expect(timeToFirstApp(1440)).toBe('1d')
    expect(timeToFirstApp(4320)).toBe('3d')
  })
})

describe('Admin › Opportunities: created', () => {
  it('the time sits under the date, in the same time zone as the date', () => {
    const when = new Date(2026, 11, 22, 13, 42)
    expect(formatAdminDate(when)).toBe('22/12/2026')
    expect(formatAdminTime(when)).toBe('13:42')
    expect(formatAdminTime(new Date(2026, 0, 5, 7, 5))).toBe('07:05')
    expect(formatAdminTime(null)).toBe('')
    expect(formatAdminTime('not a date')).toBe('')
  })
})

describe('Admin › Opportunities: the table', () => {
  const page = src('features/admin/pages/AdminOpportunities.tsx')
  it('Opportunity, then Position, then the rest; the short header keeps the position wide', () => {
    const labels = [...page.matchAll(/^ {6}label: '([^']*)',$/gm)].map((m) => m[1])
    expect(labels.slice(0, 3)).toEqual(['Opportunity', 'Position', 'Status'])
    expect(labels).toContain('1st app')
    expect(page).not.toContain("label: 'Vacancy'")
    expect(page).toContain('timeToFirstApp(row.time_to_first_app_minutes)')
    expect(page).not.toContain('if (!value) return')
  })
  it('a title on two lines does not squash the club picture', () => {
    expect(page).toContain('className="w-8 h-8 shrink-0 rounded-full object-cover"')
    expect(page).toContain('<div className="w-8 h-8 shrink-0 rounded-full bg-gray-100 flex items-center justify-center">')
  })
  it('the created cell has the date and the time; the gender filter offers Mixed', () => {
    expect(page).toContain('{formatAdminTime(String(value))}')
    expect(page).toContain('<option value="Mixed">Mixed</option>')
  })
  it('the detail page says "Midfielder, Women’s" under the title and in its facts', () => {
    const detail = src('features/admin/pages/AdminOpportunityDetail.tsx')
    expect(detail.match(/adminPositionAndTeam\(vacancy\)/g)?.length).toBeGreaterThanOrEqual(3)
    expect(detail).not.toContain('capitalize">{vacancy.position}')
  })
})
