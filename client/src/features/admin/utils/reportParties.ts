/**
 * Who a report is from and about, once accounts can be deleted under it.
 *
 * Reports are kept for 12 months after either account is deleted (migration
 * 20261223220000). A deleted reporter leaves no name at all; a deleted
 * reported account leaves its display name and role, nothing to open.
 */

export interface ReportPartyFields {
  reporter_id: string | null
  reporter_name: string | null
  reporter_deleted_at?: string | null
  target_id: string | null
  target_name: string | null
  target_role: string | null
  target_deleted_at?: string | null
  purge_after?: string | null
}

export interface ReportParties {
  reporterLabel: string
  reporterDeleted: boolean
  targetLabel: string
  targetDeleted: boolean
  /** ISO date the report is deleted on, when a deletion started the period. */
  keptUntil: string | null
}

export function reportParties(report: ReportPartyFields): ReportParties {
  const reporterDeleted = Boolean(report.reporter_deleted_at) || (!report.reporter_id && !report.reporter_name)
  const targetDeleted = Boolean(report.target_deleted_at) || !report.target_id
  return {
    reporterLabel: reporterDeleted ? 'The reporter deleted their account' : report.reporter_name || 'Unknown',
    reporterDeleted,
    targetLabel: report.target_name || (targetDeleted ? 'Deleted account' : 'Unknown'),
    targetDeleted,
    keptUntil: report.purge_after ?? null,
  }
}
