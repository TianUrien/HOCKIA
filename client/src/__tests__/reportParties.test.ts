import { describe, expect, it } from 'vitest'
import { reportParties } from '@/features/admin/utils/reportParties'

const live = {
  reporter_id: 'r1', reporter_name: 'Ana', target_id: 't1', target_name: 'Club X', target_role: 'club',
}

describe('reportParties: who a report is from and about', () => {
  it('shows both names when both accounts exist', () => {
    expect(reportParties(live)).toEqual({
      reporterLabel: 'Ana', reporterDeleted: false, targetLabel: 'Club X', targetDeleted: false, keptUntil: null,
    })
  })

  it('a deleted reported account keeps its name, is marked deleted and has an end date', () => {
    const p = reportParties({
      ...live, target_id: null, target_deleted_at: '2026-12-23T10:00:00Z', purge_after: '2027-12-23T10:00:00Z',
    })
    expect(p.targetLabel).toBe('Club X')
    expect(p.targetDeleted).toBe(true)
    expect(p.keptUntil).toBe('2027-12-23T10:00:00Z')
  })

  it('a deleted reported account with no name kept says so, never "Unknown"', () => {
    const p = reportParties({ ...live, target_id: null, target_name: null, target_deleted_at: '2026-12-23T10:00:00Z' })
    expect(p.targetLabel).toBe('Deleted account')
  })

  it('a deleted reporter leaves no name', () => {
    const p = reportParties({ ...live, reporter_id: null, reporter_name: null, reporter_deleted_at: '2026-12-23T10:00:00Z' })
    expect(p.reporterLabel).toBe('The reporter deleted their account')
    expect(p.reporterDeleted).toBe(true)
    expect(JSON.stringify(p)).not.toContain('Ana')
  })

  it('never shows a stale reporter name once the deletion is stamped', () => {
    const p = reportParties({ ...live, reporter_deleted_at: '2026-12-23T10:00:00Z' })
    expect(p.reporterLabel).toBe('The reporter deleted their account')
  })

  it('an old row from before the new columns reads as before', () => {
    const p = reportParties({ reporter_id: 'r1', reporter_name: null, target_id: 't1', target_name: null, target_role: null })
    expect(p).toMatchObject({ reporterLabel: 'Unknown', targetLabel: 'Unknown', reporterDeleted: false, targetDeleted: false })
  })
})
