import { supabase } from '@/lib/supabase'

/**
 * `fetch_club_opportunities_with_counts` returns a fixed list of columns that
 * predates `work_visa_ok` ("EU passport or a visa", 20270121100000). A row
 * from it therefore has no such field at all. These two helpers read the
 * answer from the table and put it on the rows, so the detail, the apply
 * note and Duplicate opened from a club's or coach's list see it.
 *
 * Only this one column is read: Duplicate copies the row it is given, and a
 * whole table row would carry columns that must not be copied.
 */
export async function readVisaAnswers(ids: readonly string[]): Promise<Map<string, boolean> | null> {
  if (ids.length === 0) return new Map()
  try {
    const { data, error } = await supabase.from('opportunities').select('id, work_visa_ok').in('id', [...ids])
    if (error || !Array.isArray(data)) return null
    return new Map(data.map((row) => [row.id as string, row.work_visa_ok === true]))
  } catch {
    return null
  }
}

/**
 * The rows with their answer. A row whose answer could not be read is left
 * as it came, with no `work_visa_ok`: "not known", never a guessed "no".
 */
export function withVisaAnswers<T extends { id: string }>(rows: readonly T[], answers: Map<string, boolean> | null): T[] {
  if (!answers) return [...rows]
  return rows.map((row) => (answers.has(row.id) ? { ...row, work_visa_ok: answers.get(row.id) === true } : row))
}
