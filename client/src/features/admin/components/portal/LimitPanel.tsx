/** Gastos: adds or corrects one plan limit. Saving means that it was read today. */
import { useState } from 'react'
import { deleteCostLimit, saveCostLimit } from '../../api/costsApi'
import { PASSED, PRIVATE_NUMBER, hasPrivateNumber, readNumber, writeNumber, type CostLimit } from '../../lib/costs'
import { Choice, CostForm, Text } from './CostForm'

const KINDS: { key: CostLimit['kind']; label: string }[] = [{ key: 'usage', label: 'Uso con tope' }, { key: 'balance', label: 'Saldo que se gasta' }]

export function LimitPanel({ limit, onClose, onSaved }: { /** Null: a new one. */ limit: CostLimit | null; onClose: () => void; onSaved: () => void }) {
  const [first] = useState(() => ({
    name: limit?.name ?? '', kind: limit?.kind ?? 'usage', used: limit ? writeNumber(limit.used) : '', allowance: limit ? writeNumber(limit.allowance) : '',
    start: limit?.cycle_start ?? '', renews: limit?.renews_on ?? '', passed: limit?.passed ?? 'stops', detail: limit?.detail ?? '', todo: limit?.todo ?? '',
  }))
  const [form, setForm] = useState(first)
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }))
  const balance = form.kind === 'balance'
  const save = async () => {
    const used = readNumber(form.used), allowance = readNumber(form.allowance)
    if (!form.name.trim()) return 'Falta decir qué se mide.'
    if (used == null || allowance == null || Math.max(used, allowance) > 100_000_000_000) return 'Escribe los dos números, por ejemplo 1.200 o 12,50.'
    if (!balance && allowance === 0) return 'El tope tiene que ser mayor que 0.'
    if (!balance && form.start && form.renews && form.renews <= form.start) return 'La fecha en que se renueva tiene que ser posterior al comienzo.'
    if ([form.name, form.detail, form.todo].some(hasPrivateNumber)) return PRIVATE_NUMBER
    await saveCostLimit(limit?.id ?? null, { name: form.name, kind: form.kind, used: String(used), allowance: String(allowance), passed: form.passed,
      cycle_start: !balance && form.start ? form.start : null, renews_on: !balance && form.renews ? form.renews : null, detail: form.detail, todo: form.todo })
    return null
  }
  return (
    <CostForm title={limit ? 'Editar límite' : 'Agregar un límite'} askDelete={`¿Eliminar ${limit?.name}? Hockia deja de avisarte si se acerca.`} changed={JSON.stringify(form) !== JSON.stringify(first)} foot="Al guardar queda revisado con la fecha de hoy."
      onClose={onClose} onSaved={onSaved} onSave={save} onDelete={limit ? () => deleteCostLimit(limit.id) : undefined}>
      <Text label="Qué se mide" value={form.name} onChange={(name) => set({ name })} maxLength={80} />
      <Choice label="Tipo" options={KINDS} value={form.kind} onPick={(kind) => set({ kind })} />
      <Text label={balance ? 'Saldo que queda, en dólares' : 'Usado hasta hoy'} value={balance ? form.allowance : form.used} onChange={(v) => set(balance ? { allowance: v } : { used: v })} unit={balance ? 'USD' : undefined} inputMode="decimal" maxLength={18} />
      <Text label={balance ? 'Gastado en los últimos 30 días' : 'Tope del plan'} value={balance ? form.used : form.allowance} onChange={(v) => set(balance ? { used: v } : { allowance: v })} unit={balance ? 'USD' : undefined} inputMode="decimal" maxLength={18} />
      {!balance && <div className="grid gap-x-4 sm:grid-cols-2">
        <Text label="Cuenta desde" type="date" value={form.start} onChange={(start) => set({ start })} />
        <Text label="Se renueva" type="date" value={form.renews} onChange={(renews) => set({ renews })} />
      </div>}
      <Choice label={balance ? 'Qué pasa sin saldo' : 'Qué pasa si se pasa'} options={PASSED} value={form.passed} onPick={(passed) => set({ passed })} />
      <Text label="Explicación" value={form.detail} onChange={(detail) => set({ detail })} maxLength={240} />
      <Text label="Qué hacer" value={form.todo} onChange={(todo) => set({ todo })} maxLength={160} note="Solo si hoy hay algo que hacer." />
    </CostForm>
  )
}
