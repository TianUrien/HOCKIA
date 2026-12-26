/** New admin portal: a field with its label, a menu and a question. */
import { useId, type ReactNode } from 'react'
import { PRIMARY_BUTTON, SELECT, TONAL_BUTTON } from '../../lib/portalStyles'

export interface Option { id: number; name: string }

export function Labelled({ label, note, children }: { label: string; note?: string; children: (p: { id: string; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId()
  return (
    <div className="mt-5 min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-[16px] font-bold">{label}</label>
      {children({ id, 'aria-describedby': note ? `${id}n` : undefined })}
      {note && <p id={`${id}n`} className="mt-1.5 text-[15px] text-[#5B5B66]">{note}</p>}
    </div>
  )
}

export function Pick({ label, none, empty, value, options, onPick }: { label: string; none: string; /** What to say when there is nothing to choose. */ empty: string; value: number | null; options: Option[] | null; onPick: (id: number | null) => void }) {
  return (
    <Labelled label={label}>
      {(p) => (
        <select {...p} disabled={!options?.length} value={value ?? ''} onChange={(e) => onPick(e.target.value ? Number(e.target.value) : null)} className={SELECT}>
          <option value="">{options == null ? 'Cargando' : options.length === 0 ? empty : none}</option>
          {options?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      )}
    </Labelled>
  )
}

/** A question inside the page, before something that changes at once. */
export function Ask({ text, yes, no = 'No', plain = false, busy, onYes, onNo }: { text: string; yes: string; no?: string; /** Nothing is lost: not in red. */ plain?: boolean; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div role="group" aria-label={text} className="mt-2 rounded-2xl bg-[#F6F6F8] p-4">
      <p className="text-[16px] leading-[1.4]">{text}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={onYes} className={plain ? PRIMARY_BUTTON : "inline-flex h-11 items-center rounded-full bg-[#B01818] px-5 text-[15.5px] font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B01818] focus-visible:ring-offset-2 disabled:opacity-50"}>{yes}</button>
        <button type="button" disabled={busy} onClick={onNo} className={TONAL_BUTTON}>{no}</button>
      </div>
    </div>
  )
}
