import { useEffect, useMemo, useState } from 'react'
import { readExtraRoles } from '@/lib/applicationRoleReads'

/**
 * Who, among these people, shows two roles on their profile now (two-roles-
 * spec, section 1): the lists use it for the mark. Asked to the server's own
 * fenced read (hidden profiles and blocked pairs stay out), remembered for the
 * visit, and silent on failure: only the mark is missing.
 */
const known = new Map<string, boolean>()
/** Tests only. */
export function resetBothRolesForTests(): void { known.clear() }

export function useBothRoles(people: { id: string; role?: string | null }[]): Set<string> {
  // Only a player or a coach can have a second role.
  const key = useMemo(() => [...new Set(people.filter((p) => p.role === 'player' || p.role === 'coach').map((p) => p.id))].sort().join(','), [people])
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const ask = key ? key.split(',').filter((id) => !known.has(id)) : []
    if (!ask.length) return
    let cancelled = false
    void readExtraRoles(ask).then((rows) => {
      const both = new Set(rows.map((r) => r.profile_id))
      for (const id of ask) known.set(id, both.has(id))
      if (!cancelled && both.size) setVersion((v) => v + 1)
    })
    return () => { cancelled = true }
  }, [key])
  // `version` is a dependency on purpose: the answer lives in the module's memory.
  return useMemo(() => new Set(key ? key.split(',').filter((id) => known.get(id) === true) : []), [key, version]) // eslint-disable-line react-hooks/exhaustive-deps
}
