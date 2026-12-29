import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  blockReasons, legalTotals, reportRow, reportsTitle, watchRows, watchSentence, watchVerdict,
  type ReportDetail, type SafetyData, type WatchAccount,
} from '@/features/admin/lib/safety'

const api = vi.hoisted(() => ({
  getSafety: vi.fn(), getFileHolds: vi.fn(), getSharedDevices: vi.fn(), getReportDetail: vi.fn(), actOnReport: vi.fn(), getWatchAccounts: vi.fn(), markWatchAccount: vi.fn(), logSafetyCopy: vi.fn(),
  getBlockState: vi.fn(), blockAccount: vi.fn(), sendAccountEmail: vi.fn(), getWaitingEmails: vi.fn(),
}))
vi.mock('@/features/admin/api/portalApi', () => ({
  getSafety: () => api.getSafety(),
  getFileHolds: () => api.getFileHolds(),
  getSharedDevices: () => api.getSharedDevices(),
  getReportDetail: (id: string) => api.getReportDetail(id),
  actOnReport: (...a: unknown[]) => api.actOnReport(...a),
  getWatchAccounts: () => api.getWatchAccounts(),
  markWatchAccount: (...a: unknown[]) => api.markWatchAccount(...a),
  logSafetyCopy: () => api.logSafetyCopy(),
}))
vi.mock('@/features/admin/api/blockApi', () => ({
  getBlockState: (id: string) => api.getBlockState(id),
  blockAccount: (input: unknown) => api.blockAccount(input),
  sendAccountEmail: (...a: unknown[]) => api.sendAccountEmail(...a),
  getWaitingEmails: () => api.getWaitingEmails(),
  setBlockEmail: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ supabase: { storage: { from: (bucket: string) => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://files.test/${bucket}/${path}` } }) }) } } }))

import { AdminReports } from '@/features/admin/pages/AdminReports'

const READ_AT = '2026-12-24T20:00:00Z'
const READY: SafetyData = {
  read_at: READ_AT, today: '2026-12-24',
  reports: { pending: 3, rows: [
    { id: 'r1', category: 'impersonation', place: 'profile', serious: true, created_at: '2026-12-15T10:00:00Z' },
    { id: 'r2', category: 'inappropriate_content', place: 'post', serious: false, created_at: '2026-12-24T12:00:00Z' },
    { id: 'r3', category: 'other', place: 'chat', serious: false, created_at: '2026-12-24T15:00:00Z' },
  ] },
  watch: { red: 2, yellow: 6, yellow_repeated: 5, yellow_blocked: 1, yellow_limit: 0, yellow_harsh: 0, grey: 10, grey_publishers: 3, missing_birth_date: 14, harsh_blocks_30d: 0 },
  spam: { blocks: [0, 0, 0, 4, 0, 3, 10].map((n, i) => ({ starts: `2026-${i < 4 ? '11' : '12'}-${['05', '12', '19', '26', '03', '10', '17'][i]}`, n })), writers_7d: 124, accounts_30d: 17, daily_limit_30d: 12, repeated_30d: 6, first_week_only_30d: 10 },
  places: { profile: 2, post: 1, chat: 0, opportunity: 0, offer: 0 },
  blocks: { by_admin: 2, by_admin_with_reason: 2, member_blocked_accounts: 4, member_blocked_accounts_30d: 2, member_blocks: 5, reasons: { no_contact: 1, none: 4 } },
  totals: { takedowns_90d: 0, frozen_minors: 57, waitlist: 7, terms_version: '1.1', terms_not_accepted: 234 },
  controls: { publishers_open: 36, publishers_unverified: 36, left_bad_experience_90d: 0 },
  legal: { reviewed: 0, reviewed_in_time: 0, median_review_hours: null, violence_reports: 0, minor_reports: 0, reports_total: 3 },
}

const DETAIL: ReportDetail = {
  id: 'r1', category: 'impersonation', place: 'profile', status: 'pending', serious: true,
  created_at: '2026-12-15T10:00:00Z', reviewed_at: null, admin_note: null,
  words: 'Usa mi foto y mi nombre.', content_type: 'user', content_id: null, content: null,
  target: { id: 'p1', name: 'Cuenta Reportada', role: 'player', blocked: false },
  target_deleted: false, reporter_deleted: false, can_block: true, can_takedown: false,
}

const ACCOUNT: WatchAccount = {
  profile_id: 'p9', name: 'Marca A', role: 'brand', tier: 'red', joined_at: '2026-10-01T00:00:00Z',
  wrote_to: 19, answered: 2, same_message_to: 0, limit_refusals: 3, limit_first_week: false, limit_later: true,
  blocked_by: 0, harsh_blocks: 0, block_reasons: {}, open_opportunities: 0,
}

const show = (path = '/admin/reports') => render(<MemoryRouter initialEntries={[path]}><AdminReports /></MemoryRouter>)

beforeEach(() => {
  Object.values(api).forEach((fn) => { fn.mockReset() })
  api.getSafety.mockResolvedValue(READY)
  api.getFileHolds.mockResolvedValue({ cases: 0, oldest_at: null, report_id: null })
  api.getSharedDevices.mockResolvedValue({ same_device: 0, network_only: 2 })
  api.getReportDetail.mockResolvedValue(DETAIL)
  api.actOnReport.mockResolvedValue(undefined)
  api.getWatchAccounts.mockResolvedValue({ read_at: READ_AT, rows: [ACCOUNT] })
  api.markWatchAccount.mockResolvedValue(undefined)
  api.logSafetyCopy.mockResolvedValue(undefined)
  api.getBlockState.mockImplementation((id: string) => Promise.resolve({ id, name: 'Cuenta Reportada', role: 'player', language: 'es', blocked: false, frozen: false, is_self: false, notice: null }))
  api.blockAccount.mockResolvedValue({ already_blocked: false })
  api.sendAccountEmail.mockResolvedValue({ state: 'sent', at: READ_AT })
  api.getWaitingEmails.mockResolvedValue([])
})

describe('a waiting report, in words', () => {
  it('a serious one past 24 hours is late', () => {
    expect(reportRow(READY.reports!.rows[0], READ_AT)).toEqual({
      title: 'Se hace pasar por otra persona', detail: 'Reportaron un perfil. Espera hace 9 días y el límite era 24 horas.', late: true,
    })
  })
  it('an ordinary one has 3 days', () => {
    expect(reportRow(READY.reports!.rows[1], READ_AT)).toEqual({
      title: 'Contenido inapropiado', detail: 'Reportaron una publicación. Llegó hace menos de un día. Límite: 3 días.', late: false,
    })
    expect(reportRow({ category: 'spam', place: 'chat', serious: false, created_at: '2026-12-22T19:00:00Z' }, READ_AT).detail).toBe('Reportaron un chat. Llegó hace 2 días. Límite: 3 días.')
    expect(reportRow({ category: 'spam', place: 'chat', serious: false, created_at: '2026-12-21T19:00:00Z' }, READ_AT).late).toBe(true)
  })
  it('a serious one inside its day says the hours', () => {
    expect(reportRow({ category: 'violence', place: 'chat', serious: true, created_at: '2026-12-24T15:00:00Z' }, READ_AT).detail).toBe('Reportaron un chat. Llegó hace 5 horas. Límite: 24 horas.')
  })
  it('money and minors have their own words', () => {
    const at = { place: 'chat' as const, serious: true, created_at: '2026-12-24T15:00:00Z' }
    expect(reportRow({ category: 'minor_involved', ...at }, READ_AT).title).toBe('Involucra a alguien menor de 18')
    expect(reportRow({ category: 'money_request', ...at }, READ_AT).title).toBe('Pidió dinero')
  })
  it('exactly at the limit is still in time', () => {
    expect(reportRow({ category: 'violence', place: 'profile', serious: true, created_at: '2026-12-23T20:00:00Z' }, READ_AT).late).toBe(false)
  })
  it('an unknown category or a clock behind never breaks the row', () => {
    const row = reportRow({ category: 'something_new', place: 'profile', serious: false, created_at: '2026-12-25T00:00:00Z' }, READ_AT)
    expect(row.title).toBe('Otro motivo')
    expect(row.late).toBe(false)
  })
  it('says "reporte", singular and plural', () => {
    expect(reportsTitle(0)).toBe('No hay reportes sin revisar')
    expect(reportsTitle(1)).toBe('1 reporte sin revisar')
    expect(reportsTitle(3)).toBe('3 reportes sin revisar')
  })
})

describe('worth a look', () => {
  it('hides a row at zero and says what each count is', () => {
    const rows = watchRows(READY.watch!)
    expect(rows.map((r) => r.key)).toEqual(['red', 'yellow', 'dob'])
    expect(rows[0].title).toBe('2 cuentas pueden estar molestando')
    expect(rows[1].detail).toBe('5 repitieron el mismo mensaje. 1 fue bloqueada por 2 miembros o más.')
    expect(rows[2].title).toBe('14 miembros sin fecha de nacimiento')
    expect(rows[2].to).toBeUndefined()
    expect(watchRows({ ...READY.watch!, yellow_harsh: 1 })[1].detail).toContain('1 fue bloqueada por acoso, spam o perfil falso.')
    expect(watchRows({ ...READY.watch!, red: 0, yellow: 0, missing_birth_date: 0 })).toEqual([])
  })
  it('one account reads in the singular', () => {
    expect(watchRows({ ...READY.watch!, red: 1, yellow: 0, missing_birth_date: 0 })[0].title).toBe('1 cuenta puede estar molestando')
  })
  it('describes an account with numbers only', () => {
    expect(watchSentence(ACCOUNT)).toBe('Le escribió a 19 personas y le respondieron 2. Llegó al límite diario y quiso seguir 3 veces.')
    expect(watchSentence({ ...ACCOUNT, wrote_to: 0, answered: 0, limit_later: false, limit_refusals: 0, blocked_by: 2, block_reasons: { no_contact: 1, none: 1 }, open_opportunities: 5 }))
      .toBe('2 miembros bloquearon esta cuenta: no quería contacto (1), no dio un motivo (1). Tiene 5 oportunidades abiertas.')
  })
  it('offers "not spam" for a writing signal and "looked at" when the only signal is blocks', () => {
    expect(watchVerdict(ACCOUNT)).toBe('not_spam')
    expect(watchVerdict({ ...ACCOUNT, wrote_to: 0, answered: 0, limit_later: false, blocked_by: 2 })).toBe('looked')
    expect(watchVerdict({ ...ACCOUNT, wrote_to: 0, answered: 0, limit_later: false, harsh_blocks: 1 })).toBe('looked')
    expect(watchVerdict({ ...ACCOUNT, wrote_to: 0, answered: 0, limit_later: false, blocked_by: 2, same_message_to: 5 })).toBe('not_spam')
  })
  it('puts "no reason" last, whatever its size', () => {
    expect(blockReasons({ none: 4, no_contact: 1, spam: 2, harassment: 0 }).map((r) => r.key)).toEqual(['spam', 'no_contact', 'none'])
  })
})

describe('totals for Legal', () => {
  it('has every total, the time read, and no names', () => {
    const text = legalTotals(READY, { same_device: 0, network_only: 2 })
    expect(text).toContain('Reportes sin revisar: 3')
    expect(text).toContain('Revisados a tiempo: Ninguno revisado')
    expect(text).toContain('Tiempo típico para revisar un reporte: Ninguno revisado')
    expect(text).toContain('Clubes y entrenadores sin verificar con una oportunidad abierta: 36 de 36')
    expect(text).toContain('Comparten dispositivo con una cuenta bloqueada: 0')
    expect(text).toContain('Comparten solo la red con una cuenta bloqueada: 2')
    expect(text).toContain('Reportes que dicen que hay un menor: 0')
    // The database before 20270115100000 does not send it.
    expect(legalTotals({ ...READY, legal: { ...READY.legal!, minor_reports: undefined } }, null)).toContain('Reportes que dicen que hay un menor: No se pudo leer')
    expect(legalTotals({ ...READY, legal: { ...READY.legal!, minor_reports: 2 } }, null)).toContain('Reportes que dicen que hay un menor: 2')
    expect(text).toContain('(UTC)')
    expect(text).not.toContain('Cuenta Reportada')
  })
  it('a block that could not be read says so, never 0', () => {
    const text = legalTotals({ ...READY, reports: null, totals: null, controls: null }, null)
    expect(text).toContain('Comparten dispositivo con una cuenta bloqueada: No se pudo leer')
    expect(text).toContain('Reportes sin revisar: No se pudo leer')
    expect(text).toContain('Menores de 18 frenados: No se pudo leer')
    expect(text).toContain('sin verificar con una oportunidad abierta: No se pudo leer')
  })
})

describe('Seguridad page', () => {
  it('shows the reports with their target, one solid button, and the totals', async () => {
    show()
    expect(await screen.findByRole('heading', { name: '3 reportes sin revisar' })).toBeInTheDocument()
    expect(screen.getByText('Fuera de plazo')).toBeInTheDocument()
    expect(screen.getAllByText('A tiempo')).toHaveLength(2)
    const buttons = screen.getAllByRole('button', { name: /^Revisar el reporte/ })
    expect(buttons).toHaveLength(3)
    expect(buttons[0].className).toContain('bg-[#6C2BD9]')
    expect(buttons[1].className).not.toContain('bg-[#6C2BD9] ')
    expect(screen.getByText('10 cuentas nuevas con señales de spam en 7 días')).toBeInTheDocument()
    expect(screen.getByText('Pocos casos')).toBeInTheDocument()
    expect(screen.getByText('36 de 36')).toBeInTheDocument()
    expect(await screen.findByText('Otras 2 comparten solo la red, una señal débil')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Cuentas que bloqueaste/ })).toHaveAttribute('href', '/admin/directory?status=blocked')
    expect(screen.queryByRole('link', { name: /sin verificar/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /sin fecha de nacimiento/ })).not.toBeInTheDocument()
    expect(screen.getByText('Ninguno revisado')).toBeInTheDocument()
    expect(screen.queryByText('Ofertas de marcas')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Ver: 2 cuentas pueden estar molestando/ })).toHaveAttribute('href', '/admin/reports?ver=cuentas')
  })

  it('never shows 0 for a block that could not be read', async () => {
    api.getSafety.mockResolvedValue({ ...READY, reports: null, spam: null, controls: null })
    show()
    await screen.findByText('Conviene mirar')
    expect(screen.getAllByText('No se pudo leer')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: /^Revisar el reporte/ })).not.toBeInTheDocument()
  })

  it('says how many cases have files held; none says nothing, a failed read is never none', async () => {
    const { unmount } = show()
    await screen.findByText('Conviene mirar')
    expect(screen.queryByText(/archivos retenidos/)).not.toBeInTheDocument()
    unmount()
    api.getFileHolds.mockResolvedValue({ cases: 1, oldest_at: '2027-01-03T10:00:00Z', report_id: null })
    const one = show()
    expect((await screen.findByText('Además, hay 1 caso con archivos retenidos desde el 3 de enero de 2027.')).querySelector('a')).toBeNull()
    one.unmount()
    api.getFileHolds.mockResolvedValue({ cases: 2, oldest_at: '2027-01-03T10:00:00Z', report_id: 'r7' })
    const two = show()
    expect(await screen.findByText('Además, hay 2 casos con archivos retenidos. El más antiguo, desde el 3 de enero de 2027.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ver el reporte con archivos retenidos' }))
    await waitFor(() => expect(api.getReportDetail).toHaveBeenCalledWith('r7'))
    two.unmount()
    api.getFileHolds.mockRejectedValue(new Error('timeout'))
    show()
    expect(await screen.findByText('No se pudo leer si hay archivos retenidos.')).toBeInTheDocument()
  })

  it('a failed read of shared devices says so and keeps the page', async () => {
    api.getSharedDevices.mockRejectedValue(new Error('timeout'))
    show()
    expect(await screen.findByRole('heading', { name: '3 reportes sin revisar' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('link', { name: /Comparten dispositivo/ })).toHaveTextContent('No se pudo leer'))
  })

  it('with nothing else to look at, says only that a case is held', async () => {
    api.getSafety.mockResolvedValue({ ...READY, watch: { ...READY.watch!, red: 0, yellow: 0, grey: 0, missing_birth_date: 0 } })
    api.getFileHolds.mockResolvedValue({ cases: 1, oldest_at: '2027-01-03T10:00:00Z', report_id: 'r7' })
    show()
    expect(await screen.findByText('Hay 1 caso con archivos retenidos desde el 3 de enero de 2027.')).toBeInTheDocument()
    expect(screen.queryByText('No hay nada para mirar ahora.')).not.toBeInTheDocument()
    cleanup()
    api.getFileHolds.mockResolvedValue({ cases: 2, oldest_at: '2027-01-03T10:00:00Z', report_id: 'r7' })
    show()
    expect(await screen.findByText('Hay 2 casos con archivos retenidos. El más antiguo, desde el 3 de enero de 2027.')).toBeInTheDocument()
    cleanup()
    // New accounts at their limit come after it, and nothing says there is nothing.
    api.getSafety.mockResolvedValue({ ...READY, watch: { ...READY.watch!, red: 0, yellow: 0, grey: 1, missing_birth_date: 0 } })
    show()
    const first = await screen.findByText(/^Hay 2 casos con archivos retenidos/)
    const second = screen.getByText(/^Además, 1 cuenta nueva llegó/)
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByText('No hay nada para mirar ahora.')).not.toBeInTheDocument()
  })

  it('says so when nothing waits', async () => {
    api.getSafety.mockResolvedValue({ ...READY, reports: { pending: 0, rows: [] }, watch: { ...READY.watch!, red: 0, yellow: 0, grey: 0, missing_birth_date: 0 } })
    show()
    expect(await screen.findByRole('heading', { name: 'No hay reportes sin revisar' })).toBeInTheDocument()
    expect(screen.getByText('No hay nada para mirar ahora.')).toBeInTheDocument()
  })

  it('offers a retry when the page cannot be read', async () => {
    api.getSafety.mockRejectedValueOnce(new Error('x'))
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Volver a intentar' }))
    expect(await screen.findByRole('heading', { name: '3 reportes sin revisar' })).toBeInTheDocument()
  })
})

describe('reviewing a report', () => {
  const open = async () => {
    show()
    fireEvent.click((await screen.findAllByRole('button', { name: /^Revisar el reporte/ }))[0])
    return within(await screen.findByRole('dialog'))
  }

  it('preselects nothing and needs a choice and a reason; the button names the action', async () => {
    const sheet = await open()
    expect(api.getReportDetail).toHaveBeenCalledWith('r1')
    expect(await sheet.findByText('Usa mi foto y mi nombre.')).toBeInTheDocument()
    expect(sheet.getByRole('link', { name: 'Abrir el perfil de Cuenta Reportada' })).toHaveAttribute('href', '/admin/directory?profile=p1')
    const confirm = sheet.getByRole('button', { name: 'Confirmar' })
    expect(confirm).toBeDisabled()
    sheet.getAllByRole('radio').forEach((radio) => expect(radio).not.toBeChecked())
    expect(sheet.queryByRole('radio', { name: /Bajar el contenido/ })).not.toBeInTheDocument()

    fireEvent.click(sheet.getByRole('radio', { name: /Bloquear la cuenta/ }))
    // Blocking asks for its reason on its own screen.
    expect(sheet.queryByLabelText('Motivo')).not.toBeInTheDocument()
    expect(sheet.getByRole('button', { name: 'Seguir' })).toBeEnabled()

    fireEvent.click(sheet.getByRole('radio', { name: /Cerrar sin hacer nada/ }))
    expect(sheet.getByRole('button', { name: 'Cerrar el reporte' })).toBeDisabled()
    fireEvent.change(sheet.getByLabelText('Motivo'), { target: { value: '  ab ' } })
    expect(sheet.getByRole('button', { name: 'Cerrar el reporte' })).toBeDisabled()
    fireEvent.change(sheet.getByLabelText('Motivo'), { target: { value: '  Ya lo hablamos.  ' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Cerrar el reporte' }))
    await waitFor(() => expect(api.actOnReport).toHaveBeenCalledWith('r1', 'close', 'Ya lo hablamos.'))
    await waitFor(() => expect(api.getSafety).toHaveBeenCalledTimes(2))
  })

  it('a chat report shows only the reporter\'s words and cannot take content down', async () => {
    api.getReportDetail.mockResolvedValue({ ...DETAIL, place: 'chat', category: 'harassment', words: 'Me insulta.', can_takedown: false })
    const sheet = await open()
    expect(await sheet.findByText('Me insulta.')).toBeInTheDocument()
    expect(sheet.getByText(/Solo ves lo que escribió quien reportó, nunca los mensajes/)).toBeInTheDocument()
    expect(sheet.queryByRole('radio', { name: /Bajar el contenido/ })).not.toBeInTheDocument()
  })

  it('the email link opens that report, and closing it does not open it again', async () => {
    show('/admin/reports?reporte=r7')
    const dialog = await screen.findByRole('dialog')
    expect(api.getReportDetail).toHaveBeenCalledWith('r7')
    fireEvent.click(within(dialog).getByRole('button', { name: /Cerrar/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('says that a file is held, with no preview and no link to it', async () => {
    api.getReportDetail.mockResolvedValue({ ...DETAIL, status: 'reviewed', admin_note: 'Se bloqueó la cuenta.', held_since: '2027-01-03T10:00:00Z' })
    const sheet = await open()
    const line = await sheet.findByText('Hay archivos retenidos en este reporte desde el 3 de enero de 2027.')
    expect(line.querySelector('a, img, video')).toBeNull()
    expect(sheet.getAllByRole('link')).toHaveLength(1)
  })

  it('does not offer to take it down or to open the post while its files are held', async () => {
    const post = { ...DETAIL, place: 'post', content_type: 'post', can_takedown: true, can_block: true, content: { found: true, excerpt: 'Hola', post_id: 'p1', profile_id: null, profile_role: null, hidden: false, has_photos: true } }
    api.getReportDetail.mockResolvedValue(post as never)
    const free = await open()
    expect(await free.findByText('Bajar el contenido')).toBeInTheDocument()
    expect(free.getByRole('link', { name: 'Abrir la publicación' })).toBeInTheDocument()
    cleanup()
    api.getReportDetail.mockResolvedValue({ ...post, held_since: '2027-01-03T10:00:00Z' } as never)
    const held = await open()
    expect(await held.findByText('Hay archivos retenidos en este reporte desde el 3 de enero de 2027.')).toBeInTheDocument()
    expect(held.queryByText('Bajar el contenido')).not.toBeInTheDocument()
    expect(held.queryByRole('link', { name: 'Abrir la publicación' })).not.toBeInTheDocument()
    expect(held.getByText('Bloquear la cuenta')).toBeInTheDocument()
    expect(held.getByText('Cerrar sin hacer nada')).toBeInTheDocument()
  })

  it('says that the profile photo changed, and loads the reported one only when asked', async () => {
    api.getReportDetail.mockResolvedValue({ ...DETAIL, reported_photo: 'u1/old.jpg' } as never)
    const sheet = await open()
    expect(await sheet.findByText('La foto de perfil cambió después de este reporte.')).toBeInTheDocument()
    expect(sheet.queryByRole('img', { name: 'Foto de perfil reportada' })).not.toBeInTheDocument()
    fireEvent.click(sheet.getByRole('button', { name: 'Ver la foto reportada' }))
    const photo = sheet.getByRole('img', { name: 'Foto de perfil reportada' })
    expect(photo.getAttribute('src')).toContain('u1/old.jpg')
    fireEvent.error(photo)
    expect(sheet.getByText('No se pudo cargar la foto.')).toBeInTheDocument()
  })

  it('says the day the files go instead of "held", and still offers no takedown', async () => {
    const post = { ...DETAIL, place: 'post', content_type: 'post', can_takedown: true, held_since: '2027-01-03T10:00:00Z', files_deleted_on: '2027-02-03' }
    api.getReportDetail.mockResolvedValue({ ...post, held_open: false } as never)
    const waiting = await open()
    expect(await waiting.findByText('Los archivos de este reporte se eliminarán el 3 de febrero.')).toBeInTheDocument()
    expect(waiting.getByText('Si la persona te escribió, pide a ingeniería que detenga el borrado antes de ese día.')).toBeInTheDocument()
    expect(waiting.queryByText(/retenidos/)).not.toBeInTheDocument()
    expect(waiting.queryByText('Bajar el contenido')).not.toBeInTheDocument()
    cleanup()
    // One photo has its date and another still waits for the authority: both are said.
    api.getReportDetail.mockResolvedValue({ ...post, held_open: true } as never)
    const both = await open()
    expect(await both.findByText(/se eliminarán el 3 de febrero/)).toBeInTheDocument()
    expect(both.getByText(/Hay archivos retenidos/)).toBeInTheDocument()
  })

  it('says nothing about held files when there is none', async () => {
    api.getReportDetail.mockResolvedValue(DETAIL)
    const sheet = await open()
    expect(await sheet.findByText('Usa mi foto y mi nombre.')).toBeInTheDocument()
    expect(sheet.queryByText(/retenido/)).not.toBeInTheDocument()
  })

  it('a deleted account has no profile link and no block', async () => {
    api.getReportDetail.mockResolvedValue({ ...DETAIL, target: null, target_deleted: true, reporter_deleted: true, can_block: false })
    const sheet = await open()
    expect(await sheet.findByText('Cuenta eliminada.')).toBeInTheDocument()
    expect(sheet.getByText('Quien reportó eliminó su cuenta.')).toBeInTheDocument()
    expect(sheet.queryByRole('radio', { name: /Bloquear la cuenta/ })).not.toBeInTheDocument()
    expect(sheet.getByRole('radio', { name: /Cerrar sin hacer nada/ })).toBeInTheDocument()
  })

  it('an opportunity report points to the opportunity page instead of hiding it here', async () => {
    api.getReportDetail.mockResolvedValue({ ...DETAIL, place: 'opportunity', content_type: 'opportunity', content_id: 'o1' })
    const sheet = await open()
    expect(await sheet.findByRole('link', { name: 'Abrir la oportunidad' })).toHaveAttribute('href', '/admin/opportunities/o1')
  })

  it('a reported post shows its text and a link, never the media, before offering to hide it', async () => {
    api.getReportDetail.mockResolvedValue({ ...DETAIL, place: 'post', category: 'inappropriate_content', content_type: 'post', content_id: 'c1', can_takedown: true,
      content: { found: true, excerpt: 'Texto de la publicación', post_id: 'c1', profile_id: null, profile_role: null, hidden: false, has_photos: true } })
    const sheet = await open()
    expect(await sheet.findByText('Texto de la publicación')).toBeInTheDocument()
    expect(sheet.getByText('Las fotos y los videos no se muestran aquí.')).toBeInTheDocument()
    expect(sheet.getByRole('link', { name: 'Abrir la publicación' })).toHaveAttribute('href', '/post/c1')
    expect(sheet.queryByRole('img')).not.toBeInTheDocument()
    expect(sheet.getByRole('radio', { name: /Bajar el contenido/ })).toBeInTheDocument()
    expect(sheet.getByText('Deja de verse en Hockia y sus fotos se borran a los 30 días. Si puede ser un delito, no lo bajes: bloquea la cuenta y sigue la guía.')).toBeInTheDocument()
  })

  it('content that is gone or already hidden cannot be taken down', async () => {
    api.getReportDetail.mockResolvedValue({ ...DETAIL, place: 'post', content_type: 'comment', content_id: 'c1', can_takedown: false, content: { found: false } })
    let sheet = await open()
    expect(await sheet.findByText('Este contenido ya no existe.')).toBeInTheDocument()
    expect(sheet.queryByRole('radio', { name: /Bajar el contenido/ })).not.toBeInTheDocument()
    cleanup()
    api.getReportDetail.mockResolvedValue({ ...DETAIL, place: 'post', content_type: 'comment', content_id: 'c1', can_takedown: false,
      content: { found: true, excerpt: '', post_id: 'p7', hidden: true } })
    sheet = await open()
    expect(await sheet.findByText('Ya está oculto.')).toBeInTheDocument()
    expect(sheet.getByText('Sin texto.')).toBeInTheDocument()
    expect(sheet.getByRole('link', { name: 'Abrir el comentario' })).toHaveAttribute('href', '/post/p7')
    expect(sheet.queryByRole('radio', { name: /Bajar el contenido/ })).not.toBeInTheDocument()
  })

  it('says when the reported account is frozen for age', async () => {
    api.getReportDetail.mockResolvedValue({ ...DETAIL, target: { ...DETAIL.target!, frozen: true } })
    const sheet = await open()
    expect(await sheet.findByText(/frenada por edad/)).toBeInTheDocument()
  })

  it('does not claim that nothing changed when saving fails, and reads again on close', async () => {
    api.actOnReport.mockRejectedValueOnce(new Error('x'))
    const sheet = await open()
    fireEvent.click(await sheet.findByRole('radio', { name: /Cerrar sin hacer nada/ }))
    fireEvent.change(sheet.getByLabelText('Motivo'), { target: { value: 'No hay nada que hacer' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Cerrar el reporte' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent('No pudimos confirmar si se guardó. Cierra y mira si sigue en la lista.')
    expect(api.getSafety).toHaveBeenCalledTimes(1)
    fireEvent.click(sheet.getByRole('button', { name: 'Cerrar' }))
    await waitFor(() => expect(api.getSafety).toHaveBeenCalledTimes(2))
  })
})

describe('accounts to look at', () => {
  it('lists numbers, never messages, and marks an account with a reason', async () => {
    show('/admin/reports?ver=cuentas')
    expect(await screen.findByRole('heading', { name: '1 cuenta puede estar molestando' })).toBeInTheDocument()
    expect(screen.getByText('Le escribió a 19 personas y le respondieron 2. Llegó al límite diario y quiso seguir 3 veces.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '‹ Seguridad' })).toHaveAttribute('href', '/admin/reports')
    fireEvent.click(screen.getByRole('button', { name: 'Revisar a Marca A' }))
    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.getAllByRole('radio')).toHaveLength(2)
    expect(sheet.queryByRole('radio', { name: /Ya la miré/ })).not.toBeInTheDocument()
    fireEvent.click(sheet.getByRole('radio', { name: /No es spam/ }))
    fireEvent.change(sheet.getByLabelText('Motivo'), { target: { value: 'Es una marca conocida' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Marcar que no es spam' }))
    await waitFor(() => expect(api.markWatchAccount).toHaveBeenCalledWith('p9', 'not_spam', 'Es una marca conocida'))
    expect(api.blockAccount).not.toHaveBeenCalled()
    await waitFor(() => expect(api.getWatchAccounts).toHaveBeenCalledTimes(2))
  })

  it('an account whose only signal is blocks can be marked as looked at, not as "not spam"', async () => {
    api.getWatchAccounts.mockResolvedValue({ read_at: READ_AT, rows: [{ ...ACCOUNT, tier: 'yellow', name: 'Club J', role: 'club', wrote_to: 0, answered: 0, limit_later: false, limit_refusals: 0, blocked_by: 2, block_reasons: { no_contact: 1, none: 1 } }] })
    show('/admin/reports?ver=cuentas')
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar a Club J' }))
    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.queryByRole('radio', { name: /No es spam/ })).not.toBeInTheDocument()
    fireEvent.click(sheet.getByRole('radio', { name: /Ya la miré/ }))
    fireEvent.change(sheet.getByLabelText('Motivo'), { target: { value: 'Dos jugadores no querían contacto' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Marcar como mirada' }))
    await waitFor(() => expect(api.markWatchAccount).toHaveBeenCalledWith('p9', 'looked', 'Dos jugadores no querían contacto'))
  })

  it('blocks through the block screen, not with a free text', async () => {
    show('/admin/reports?ver=cuentas')
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar a Marca A' }))
    const sheet = within(await screen.findByRole('dialog'))
    fireEvent.click(sheet.getByRole('radio', { name: /Bloquear la cuenta/ }))
    fireEvent.click(sheet.getByRole('button', { name: 'Seguir' }))
    const block = within(await screen.findByRole('dialog', { name: 'Bloquear cuenta' }))
    fireEvent.click(await block.findByRole('radio', { name: /Spam o publicidad/ }))
    fireEvent.click(block.getByRole('button', { name: 'Bloquear y avisar' }))
    await waitFor(() => expect(api.blockAccount).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'p9', reasonKey: 'spam', section: 5, notify: true })))
    expect(api.markWatchAccount).not.toHaveBeenCalled()
  })
})
