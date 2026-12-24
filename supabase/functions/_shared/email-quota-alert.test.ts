// Run: deno test --allow-env --allow-read supabase/functions/_shared/email-quota-alert.test.ts
import { emailQuotaAlertLines } from './email-quota-alert.ts'

const base = { kind: 'email_quota_alert' as const, used: 40000, limit: 50000, pct: 80, our_sends: 39800, sign_in_emails: 200, cycle_end: '2027-01-16T15:21:49Z' }
const has = (text: string, part: string) => { if (!text.includes(part)) throw new Error(`missing "${part}" in: ${text}`) }
const hasNot = (text: string, part: string) => { if (text.includes(part)) throw new Error(`unexpected "${part}" in: ${text}`) }

Deno.test('80%: Spanish, numbers with dots, the date written out', () => {
  const { subject, lines } = emailQuotaAlertLines({ ...base, level: 'warn' })
  const all = [subject, ...lines].join(' | ')
  has(subject, 'Ya usamos el 80 % de los emails del mes')
  has(all, 'Salieron 40.000 de 50.000 emails.')
  has(all, 'El límite se renueva el 16 de enero de 2027.')
  has(all, 'Todavía no se frenó nada.')
})

Deno.test('95%: says what stops, what keeps going and until when', () => {
  const { subject, lines } = emailQuotaAlertLines({ ...base, level: 'hold', used: 47600, pct: 95.2 })
  const all = [subject, ...lines].join(' | ')
  has(subject, 'Frenamos los emails masivos: usamos el 95,2 % del mes')
  has(all, 'Salieron 47.600 de 50.000 emails.')
  has(all, 'Hasta el 16 de enero de 2027 no se envían avisos de oportunidades')
  has(all, 'No se guardan para después.')
  has(all, 'Siguen saliendo los emails para entrar')
})

Deno.test('neither email shows the split or the settings keys', () => {
  for (const level of ['warn', 'hold'] as const) {
    const all = JSON.stringify(emailQuotaAlertLines({ ...base, level }))
    hasNot(all, '39.800'); hasNot(all, '200 '); hasNot(all, 'app_settings'); hasNot(all, 'email_quota_')
  }
})
