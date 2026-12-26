/**
 * The admin's own bars, in plain HTML: no charts library. Every number a bar
 * stands for is also written next to it, so nothing depends on hovering.
 */
export interface BarSeries {
  key: string
  label: string
  color: string
}

/** One period or group. `label` names it, the series keys hold the numbers, `partial` marks a period in progress. */
export type BarRow = { label: string; partial?: boolean } & { [key: string]: unknown }

const value = (row: BarRow, key: string) => Math.max(0, Number(row[key]) || 0)
const text = (n: number) => n.toLocaleString('en-US')

function Dot({ color }: { color: string }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
}

/**
 * Bars over time, oldest on the left, with the same dates and numbers in a
 * list under them, newest first. Several series are stacked in one strip, or
 * each gets its own strip on one shared scale.
 */
export function TimeBars({ title, rows, series, stacked = false }: { title: string; rows: BarRow[]; series: BarSeries[]; stacked?: boolean }) {
  const strips = stacked ? [series] : series.map((s) => [s])
  const max = Math.max(1, ...rows.flatMap((r) => strips.map((strip) => strip.reduce((sum, s) => sum + value(r, s.key), 0))))
  const height = strips.length > 1 ? 52 : 120
  return (
    <div data-testid="time-bars">
      <div className="space-y-2" aria-hidden="true">
        {strips.map((strip) => (
          <div key={strip[0].key} className="flex items-end gap-px border-b border-gray-200" style={{ height }}>
            {rows.map((r, i) => (
              <div key={i} className="mx-auto flex h-full min-w-0 max-w-[40px] flex-1 flex-col-reverse overflow-hidden rounded-t-sm" style={{ opacity: r.partial ? 0.4 : 1 }}>
                {strip.map((s) => value(r, s.key) > 0 && <span key={s.key} className="block w-full shrink-0" style={{ height: `${(value(r, s.key) / max) * 100}%`, backgroundColor: s.color }} />)}
              </div>
            ))}
          </div>
        ))}
      </div>
      {/* A few periods carry a date each; many, only the first and the last. */}
      <div className="mt-1 flex justify-between gap-px text-xs text-gray-500" aria-hidden="true">
        {rows.length <= 7
          ? rows.map((r, i) => <span key={i} className="min-w-0 flex-1 text-center">{r.label}</span>)
          : <><span>{rows[0].label}</span><span>{rows[rows.length - 1].label}</span></>}
      </div>
      <div className="mt-3 max-h-48 overflow-y-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500" tabIndex={0} role="region" aria-label={`${title}, numbers`}>
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white">
            <tr className="border-b border-gray-100 text-xs text-gray-500">
              <th scope="col" className="py-1.5 pr-3 text-left font-medium">Date</th>
              {series.map((s) => <th key={s.key} scope="col" className="py-1.5 pl-3 text-right font-medium"><span className="inline-flex items-center gap-1.5 text-left"><Dot color={s.color} />{s.label}</span></th>)}
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((r, i) => (
              <tr key={i} className="border-b border-gray-50 last:border-0">
                <th scope="row" className="whitespace-nowrap py-1 pr-3 text-left font-normal text-gray-700">{r.label}{r.partial && <span className="text-gray-500"> (in progress)</span>}</th>
                {series.map((s) => <td key={s.key} className="py-1 pl-3 text-right tabular-nums text-gray-900">{text(value(r, s.key))}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** One group per row (a template, a version, a star), with a bar and a number for each series. */
export function GroupBars({ rows, series }: { rows: BarRow[]; series: BarSeries[] }) {
  const max = Math.max(1, ...rows.flatMap((r) => series.map((s) => value(r, s.key))))
  return (
    <ul className="space-y-3" data-testid="group-bars">
      {rows.map((r, i) => (
        <li key={i} className="grid grid-cols-[minmax(3rem,8rem)_minmax(0,1fr)] items-start gap-3 text-sm">
          <span className="break-words text-gray-700">{r.label}</span>
          <div className="space-y-1">
            {series.map((s) => (
              <div key={s.key} className="flex items-center gap-3">
                <span className="h-2.5 min-w-0 flex-1" aria-hidden="true">
                  {value(r, s.key) > 0 && <span className="block h-full rounded-r" style={{ width: `${(value(r, s.key) / max) * 100}%`, minWidth: 2, backgroundColor: s.color }} />}
                </span>
                {series.length > 1 && <span className="w-16 shrink-0 text-xs text-gray-500">{s.label}</span>}
                <span className="w-12 shrink-0 text-right tabular-nums text-gray-900">{text(value(r, s.key))}</span>
              </div>
            ))}
          </div>
        </li>
      ))}
    </ul>
  )
}

/** One bar split in its parts, with the total over it. The numbers of each part go in the list beside it. */
export function PartsBar({ parts, total, label }: { parts: { label: string; value: number; color: string }[]; total: number; label: string }) {
  return (
    <div>
      <p><span className="text-xl font-bold text-gray-900 tabular-nums">{text(total)}</span> <span className="text-sm text-gray-500">{label}</span></p>
      <div className="mt-2 flex h-5 gap-0.5 overflow-hidden rounded-md" aria-hidden="true">
        {parts.filter((p) => p.value > 0).map((p) => <span key={p.label} style={{ flex: `${p.value} 1 0`, minWidth: 3, backgroundColor: p.color }} />)}
      </div>
    </div>
  )
}
