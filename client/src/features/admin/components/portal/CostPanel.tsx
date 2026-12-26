/** Gastos: adds or corrects one payment. */
import { useState } from 'react'
import { deleteCost, saveCost } from '../../api/costsApi'
import { PERIODS, SOURCES, hasPrivateNumber, readNumber, usd, writeNumber, type Cost } from '../../lib/costs'
import { dayAndMonth } from '../../lib/portal'
import { Choice, CostForm, Text } from './CostForm'

export function CostPanel({ cost, onClose, onSaved }: { /** Null: a new one. */ cost: Cost | null; onClose: () => void; onSaved: () => void }) {
  const [first] = useState(() => ({
    provider: cost?.provider ?? '', purpose: cost?.purpose ?? '', amount: cost && cost.period !== 'free' ? writeNumber(cost.amount) : '',
    period: cost?.period ?? 'month', next: cost?.next_on ?? '', source: cost?.source ?? 'founder', note: cost?.note ?? '',
  }))
  const [form, setForm] = useState(first)
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }))
  const dated = form.period === 'month' || form.period === 'year'
  const save = async () => {
    const amount = form.period === 'free' ? 0 : readNumber(form.amount)
    if (!form.provider.trim()) return 'Falta el proveedor.'
    if (amount == null || amount > 1_000_000) return 'Escribe el importe en dólares, por ejemplo 12,50.'
    if ([form.provider, form.purpose, form.note].some(hasPrivateNumber)) return 'No guardes números de tarjeta, de factura o de cuenta, ni claves.'
    await saveCost(cost?.id ?? null, { provider: form.provider, purpose: form.purpose, amount: String(amount), period: form.period, next_on: dated && form.next ? form.next : null, source: form.source, note: form.note })
    return null
  }
  return (
    <CostForm title={cost ? 'Editar gasto' : 'Agregar un gasto'} name={cost?.provider ?? ''} changed={JSON.stringify(form) !== JSON.stringify(first)} foot="Al guardar queda la fecha, el importe anterior y quién lo cambió."
      onClose={onClose} onSaved={onSaved} onSave={save} onDelete={cost ? () => deleteCost(cost.id) : undefined}>
      <Text label="Proveedor" value={form.provider} onChange={(provider) => set({ provider })} maxLength={60} />
      <Text label="Para qué" value={form.purpose} onChange={(purpose) => set({ purpose })} maxLength={100} />
      {form.period !== 'free' && <Text label="Importe en dólares" value={form.amount} onChange={(amount) => set({ amount })} unit="USD" inputMode="decimal" maxLength={14}
        note={cost?.old_amount != null ? `Último cambio: el ${dayAndMonth(cost.changed_on)}. Antes eran ${usd(cost.old_amount)}.` : undefined} />}
      <Choice label="Cada cuánto se paga" options={PERIODS} value={form.period} onPick={(period) => set({ period })} />
      {dated && <Text label={form.period === 'year' ? 'Se renueva' : 'Próximo pago'} type="date" value={form.next} onChange={(next) => set({ next })} note={form.period === 'month' ? 'Si no sabes el día, déjalo vacío.' : undefined} />}
      <Choice label="De dónde sale el importe" options={SOURCES} value={form.source} onPick={(source) => set({ source })} />
      <Text label="Nota" value={form.note} onChange={(note) => set({ note })} maxLength={160} />
    </CostForm>
  )
}
