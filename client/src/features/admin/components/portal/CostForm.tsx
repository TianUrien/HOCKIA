/** Gastos: the frame and the fields that its two panels share. */
import { useCallback, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { COST_FIELD, COST_PRIMARY, COST_TONAL, RED_BUTTON } from '../../lib/portalStyles'
import { Labelled } from './PortalFields'
import { SidePanel } from './SidePanel'

/** `onSave` returns what is wrong, or null once it is saved. `onDelete`: only for something that exists. */
export function CostForm({ title, name, changed, foot, onClose, onSave, onSaved, onDelete, children }: {
  title: string; /** What the question about deleting names. */ name: string; changed: boolean; foot: string
  onClose: () => void; onSave: () => Promise<string | null>; onSaved: () => void; onDelete?: () => Promise<unknown>; children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ask, setAsk] = useState<'close' | 'delete' | null>(null)
  const close = useCallback(() => { if (changed) setAsk('close'); else onClose() }, [changed, onClose])
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true); setError(null)
    try {
      const wrong = await work()
      if (wrong) setError(wrong); else onSaved()
    } catch { setError('No se pudo guardar. Lo que escribiste sigue aquí. Prueba de nuevo.') } finally { setBusy(false) }
  }
  const question = ask === 'delete' ? `¿Eliminar ${name}? Deja de contar en el total.` : ask === 'close' ? '¿Cerrar sin guardar los cambios?' : null
  const footer = question ? (
    <div role="group" aria-label={question}>
      <p className="text-[16.5px] font-semibold">{question}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => { if (ask === 'close') onClose(); else if (onDelete) { setAsk(null); void run(async () => { await onDelete(); return null }) } }} className={RED_BUTTON}>{ask === 'delete' ? 'Sí, eliminar' : 'Sí, cerrar'}</button>
        <button type="button" disabled={busy} onClick={() => setAsk(null)} className={COST_TONAL}>{ask === 'delete' ? 'No eliminar' : 'Seguir editando'}</button>
      </div>
    </div>
  ) : (
    <>
      {error && <p role="alert" className="mb-3 text-[15.5px] font-semibold text-[#B01818]">{error}</p>}
      <div className="flex gap-3">
        <button type="submit" form="cost-form" disabled={busy} className={COST_PRIMARY.replace('flex-none', 'flex-1')}>{busy ? 'Guardando' : 'Guardar'}</button>
        <button type="button" disabled={busy} onClick={close} className={COST_TONAL}>Cancelar</button>
      </div>
      <p className="mt-3 text-[15px] text-[#5B5B66]">{foot}</p>
    </>
  )
  return (
    <SidePanel title={title} onClose={close} busy={busy} footer={footer}>
      <form id="cost-form" noValidate onSubmit={(e) => { e.preventDefault(); void run(onSave) }}>
        {children}
        {onDelete && <button type="button" disabled={busy} onClick={() => setAsk('delete')} className={`${RED_BUTTON} mt-7`}>Eliminar</button>}
      </form>
    </SidePanel>
  )
}

export function Text({ label, note, value, onChange, unit, ...rest }: { label: string; note?: string; value: string; onChange: (value: string) => void; unit?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <Labelled label={label} note={note}>
      {(p) => (
        <span className="relative block">
          <input {...rest} {...p} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} className={`${COST_FIELD} ${unit ? 'pr-16' : ''}`} />
          {unit && <span aria-hidden="true" className="absolute inset-y-0 right-4 flex items-center text-[#5B5B66]">{unit}</span>}
        </span>
      )}
    </Labelled>
  )
}

export function Choice<T extends string>({ label, options, value, onPick }: { label: string; options: { key: T; label: string }[]; value: T; onPick: (key: T) => void }) {
  return (
    <fieldset className="mt-5 min-w-0">
      <legend className="mb-1.5 text-[16px] font-bold">{label}</legend>
      <div className="flex flex-wrap gap-2.5">
        {options.map((o) => (
          <label key={o.key} className={`inline-flex h-11 cursor-pointer items-center rounded-full border px-5 text-[15.5px] font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#037C91] ${value === o.key ? 'border-[#D8F3F7] bg-[#D8F3F7] text-[#036F82]' : 'border-[#E6E6EB] bg-white text-[#3F3F49]'}`}>
            <input type="radio" name={label} checked={value === o.key} onChange={() => onPick(o.key)} className="sr-only" />{o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
