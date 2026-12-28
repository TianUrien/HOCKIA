// NOTE: This file runs on Supabase Edge Functions (Deno runtime).

/**
 * Words of the two emails the founder gets from the quota guard
 * (check_email_quota_alert, migration 20261223210000).
 */

export interface EmailQuotaAlertPayload {
  kind: 'email_quota_alert'
  level: 'warn' | 'hold'
  used: number
  limit: number
  pct: number
  our_sends: number
  sign_in_emails: number
  cycle_end: string
}

const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** "16 de enero de 2027" (UTC). */
function fechaEs(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.getUTCDate()} de ${MESES_ES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`
}

/** 40000 -> "40.000". */
function numeroEs(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** "95,2" for 95.2; whole numbers stay whole. */
function pctEs(n: number): string {
  return String(n).replace('.', ',')
}

// Spanish: only the founder reads these two emails.
export function emailQuotaAlertLines(p: EmailQuotaAlertPayload): { subject: string; lines: string[] } {
  const salieron = `Salieron ${numeroEs(p.used)} de ${numeroEs(p.limit)} emails.`
  const fecha = fechaEs(p.cycle_end)
  if (p.level === 'hold') {
    return {
      subject: `Frenamos los emails masivos: usamos el ${pctEs(p.pct)} % del mes`,
      lines: [
        salieron,
        `Hasta el ${fecha} no se envían avisos de oportunidades, resúmenes, recordatorios ni campañas. No se guardan para después.`,
        'Siguen saliendo los emails para entrar, los mensajes, las postulaciones y los avisos de cuenta. Las notificaciones de la app no cambian.',
      ],
    }
  }
  return {
    subject: `Ya usamos el ${pctEs(p.pct)} % de los emails del mes`,
    lines: [
      salieron,
      'Todavía no se frenó nada. Si llegamos al 95 %, dejamos de enviar los emails masivos para que siga funcionando el inicio de sesión.',
      `El límite se renueva el ${fecha}.`,
    ],
  }
}
