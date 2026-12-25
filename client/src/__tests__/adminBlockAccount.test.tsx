import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BLOCK_REASONS, readForm, rule, type BlockState } from '@/features/admin/lib/blockReasons'
import { spamTitle, takedownDetail, waitingEmailRows } from '@/features/admin/lib/safety'

const api = vi.hoisted(() => ({ getBlockState: vi.fn(), blockAccount: vi.fn(), sendAccountEmail: vi.fn(), setBlockEmail: vi.fn() }))
vi.mock('@/features/admin/api/blockApi', () => ({
  getBlockState: (...a: unknown[]) => api.getBlockState(...a),
  blockAccount: (...a: unknown[]) => api.blockAccount(...a),
  sendAccountEmail: (...a: unknown[]) => api.sendAccountEmail(...a),
  setBlockEmail: (...a: unknown[]) => api.setBlockEmail(...a),
}))

import { BlockSheet } from '@/features/admin/components/portal/BlockSheet'
import { BlockRecord } from '@/features/admin/components/portal/BlockRecord'

const ACCOUNT: BlockState = { id: 'p1', name: 'Cuenta A', role: 'player', language: 'es', blocked: false, frozen: false, is_self: false, notice: null }
const NOTICE: NonNullable<BlockState['notice']> = {
  reason_key: 'spam', terms_section: 5, member_text: 'La cuenta envía spam o publicidad.', internal_note: 'Lo vimos ayer', language: 'es',
  blocked_at: '2026-12-24T10:00:00Z', email_state: 'pending', email_error: null, email_sent_at: null,
  lifted_at: null, reopen_state: 'none', reopen_error: null, reopen_sent_at: null,
}
const onClose = vi.fn()
const pick = async (name: RegExp) => fireEvent.click(await screen.findByRole('radio', { name }))

beforeEach(() => {
  Object.values(api).forEach((fn) => { fn.mockReset() })
  onClose.mockReset()
  api.getBlockState.mockResolvedValue(ACCOUNT)
  api.blockAccount.mockResolvedValue({ already_blocked: false })
  api.sendAccountEmail.mockResolvedValue({ state: 'sent', at: '2026-12-25T10:00:00Z' })
  api.setBlockEmail.mockResolvedValue(undefined)
})

describe('block reasons', () => {
  it('names a section for every reason but "other", and never how it was found', () => {
    expect(BLOCK_REASONS.map((r) => [r.key, r.section])).toEqual([
      ['impersonation', 5], ['spam', 5], ['harassment', 5], ['false_identity', 5], ['fraud_danger', 5], ['minor_risk', 9], ['block_evasion', 8], ['other', null],
    ])
    for (const r of BLOCK_REASONS) for (const text of Object.values(r.message ?? {})) expect(text).not.toMatch(/report|reporte|menor|minor/i)
  })
  it('"other" needs a text and a section', () => {
    expect(readForm({ key: 'other', text: 'Un motivo', section: '' }, 'es').ready).toBe(false)
    expect(readForm({ key: 'other', text: ' ', section: '5' }, 'es').ready).toBe(false)
    expect(readForm({ key: 'other', text: 'Un motivo', section: '0' }, 'es').ready).toBe(false)
    expect(readForm({ key: 'other', text: 'Un motivo', section: '7' }, 'es')).toEqual({ text: 'Un motivo', section: 7, ready: true })
  })
  it('a fixed reason ignores any other text', () => {
    expect(readForm({ key: 'minor_risk', text: 'Te reportó alguien', section: '' }, 'en').text).toBe('We found activity that puts other members at risk.')
  })
  it('uses the approved line for the Terms', () => {
    expect(rule(5, 'es')).toBe('Eso no está permitido en nuestros Términos, sección 5.')
    expect(rule(5, 'en')).toBe("Our Terms don't allow this (section 5).")
  })
})

describe('BlockSheet', () => {
  it('needs a reason, fills the text in the account language, blocks first and then sends', async () => {
    render(<BlockSheet target={{ profileId: 'p1', reportId: 'r1' }} onClose={onClose} />)
    expect(await screen.findByRole('button', { name: 'Bloquear y avisar' })).toBeDisabled()
    screen.getAllByRole('radio').forEach((radio) => expect(radio).not.toBeChecked())
    await pick(/Se hace pasar/)
    expect(screen.getByLabelText('Lo que va a leer')).toHaveValue('El perfil se hace pasar por otra persona.')
    expect(screen.getByRole('switch', { name: 'Avisarle por email' })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear y avisar' }))
    await waitFor(() => expect(api.blockAccount).toHaveBeenCalledWith({
      profileId: 'p1', reasonKey: 'impersonation', section: 5, text: 'El perfil se hace pasar por otra persona.', note: '', notify: true, reportId: 'r1',
    }))
    expect(await screen.findByText(/^Email enviado el/)).toBeInTheDocument()
    expect(api.sendAccountEmail).toHaveBeenCalledWith('p1', 'closed')
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(onClose).toHaveBeenCalledWith(true)
  })

  it('risk to a minor starts with the email off, needs a note, and sends nothing', async () => {
    render(<BlockSheet target={{ profileId: 'p1' }} onClose={onClose} />)
    await pick(/Riesgo para un menor/)
    expect(screen.getByRole('switch', { name: 'Avisarle por email' })).not.toBeChecked()
    expect(screen.getByText('Avisarle puede poner en riesgo a alguien. Puedes enviarlo más tarde.')).toBeInTheDocument()
    expect(screen.getByLabelText('Lo que va a leer cuando le avises')).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Bloquear' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Nota interna'), { target: { value: 'Puede tomar represalias' } })
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear' }))
    await waitFor(() => expect(api.blockAccount).toHaveBeenCalledWith(expect.objectContaining({ notify: false, section: 9, note: 'Puede tomar represalias' })))
    expect(await screen.findByText('Falta avisarle')).toBeInTheDocument()
    expect(api.sendAccountEmail).not.toHaveBeenCalled()
  })

  it('an email that fails leaves the account blocked and can be tried again', async () => {
    api.sendAccountEmail.mockResolvedValueOnce({ state: 'failed', error: 'provider' })
    render(<BlockSheet target={{ profileId: 'p1' }} onClose={onClose} />)
    await pick(/Spam/)
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear y avisar' }))
    expect(await screen.findByText('El email no se envió')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Cuenta bloqueada' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Volver a intentar' }))
    expect(await screen.findByText(/^Email enviado/)).toBeInTheDocument()
    expect(api.blockAccount).toHaveBeenCalledTimes(1)
  })

  it('a block that could not be confirmed never sends and says so', async () => {
    api.blockAccount.mockRejectedValueOnce(new Error('x'))
    render(<BlockSheet target={{ profileId: 'p1' }} onClose={onClose} />)
    await pick(/Spam/)
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear y avisar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos confirmar si se bloqueó.')
    expect(api.sendAccountEmail).not.toHaveBeenCalled()
  })

  it('an account someone already blocked keeps its reason and gets no second email', async () => {
    api.blockAccount.mockResolvedValue({ already_blocked: true })
    render(<BlockSheet target={{ profileId: 'p1' }} onClose={onClose} />)
    await pick(/Spam/)
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear y avisar' }))
    expect(await screen.findByText(/ya estaba bloqueada/)).toBeInTheDocument()
    expect(api.sendAccountEmail).not.toHaveBeenCalled()
  })

  it('an account frozen for age never gets this email', async () => {
    api.getBlockState.mockResolvedValue({ ...ACCOUNT, frozen: true })
    render(<BlockSheet target={{ profileId: 'p1' }} onClose={onClose} />)
    await pick(/Spam/)
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear' }))
    await waitFor(() => expect(api.blockAccount).toHaveBeenCalledWith(expect.objectContaining({ notify: false })))
    expect(api.sendAccountEmail).not.toHaveBeenCalled()
  })

  it('your own account cannot be blocked', async () => {
    api.getBlockState.mockResolvedValue({ ...ACCOUNT, is_self: true })
    render(<BlockSheet target={{ profileId: 'p1' }} onClose={onClose} />)
    expect(await screen.findByText('No puedes bloquear tu propia cuenta.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Bloquear/ })).not.toBeInTheDocument()
  })
})

describe('BlockRecord', () => {
  it('shows the reason, the note and the waiting email, and sends it from here', async () => {
    api.getBlockState.mockResolvedValue({ ...ACCOUNT, blocked: true, notice: NOTICE })
    render(<BlockRecord profileId="p1" />)
    expect(await screen.findByText('Spam o publicidad. Términos, sección 5.')).toBeInTheDocument()
    expect(screen.getByText('Lo vimos ayer')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Avisarle ahora' }))
    expect(await screen.findByText(/^Email enviado/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cambiar el texto' })).not.toBeInTheDocument()
  })
  it('a block from before has no text: it is written, saved, then sent', async () => {
    api.getBlockState.mockResolvedValue({ ...ACCOUNT, blocked: true, notice: { ...NOTICE, reason_key: null, terms_section: null, member_text: null, email_state: 'none' } })
    render(<BlockRecord profileId="p1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Escribir el email' }))
    await pick(/Volvió después/)
    fireEvent.click(screen.getByRole('button', { name: 'Enviar el email' }))
    await waitFor(() => expect(api.setBlockEmail).toHaveBeenCalledWith('p1', 'block_evasion', 8, 'Ya habíamos cerrado otra cuenta tuya.'))
    await waitFor(() => expect(api.sendAccountEmail).toHaveBeenCalledWith('p1', 'closed'))
  })
  it('shows nothing for an account that was never blocked', async () => {
    const { container } = render(<BlockRecord profileId="p1" />)
    await waitFor(() => expect(api.getBlockState).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
  it('after an unblock, an email that failed can be sent again', async () => {
    api.getBlockState.mockResolvedValue({ ...ACCOUNT, notice: { ...NOTICE, lifted_at: '2026-12-25T09:00:00Z', reopen_state: 'failed', reopen_error: 'bad_address' } })
    render(<BlockRecord profileId="p1" />)
    expect(await screen.findByText(/Ese correo no recibe mensajes/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Volver a intentar' }))
    await waitFor(() => expect(api.sendAccountEmail).toHaveBeenCalledWith('p1', 'reopened'))
  })
})

describe('Seguridad, in words', () => {
  it('people not told yet, without a name', () => {
    expect(waitingEmailRows([{ profile_id: 'p1', role: 'coach', kind: 'closed', state: 'pending', since: '2026-12-24T10:00:00Z' }])[0]).toEqual({
      key: 'email-closed-p1', tone: 'yellow', to: '/admin/directory?profile=p1', title: 'Falta avisar a una cuenta bloqueada', detail: 'Entrenador, desde el 24 de diciembre. Todavía no recibió el email.',
    })
    expect(waitingEmailRows([{ profile_id: 'p1', role: null, kind: 'reopened', state: 'failed', since: '2026-12-24T10:00:00Z' }])[0].tone).toBe('red')
  })
  it('new accounts with spam signals', () => {
    expect([0, 1, 10].map(spamTitle)).toEqual(['Ninguna cuenta nueva con señales de spam en 7 días', '1 cuenta nueva con señales de spam en 7 días', '10 cuentas nuevas con señales de spam en 7 días'])
  })
  it('hiding content says what happens to the photos, only when there are photos', () => {
    const c = { found: true, has_photos: true }
    expect(takedownDetail('spam', c, 'post')).toBe('Deja de verse en Hockia. Se puede deshacer durante 30 días; después se borran sus fotos.')
    expect(takedownDetail('spam', { found: true, has_photos: false }, 'post')).toBe('Deja de verse en Hockia. Se puede deshacer durante 30 días.')
    expect(takedownDetail('inappropriate_content', c, 'post')).toContain('sus fotos se borran a los 30 días. Si puede ser un delito')
    expect(takedownDetail('minor_involved', { found: true }, 'comment')).toBe('Deja de verse en Hockia. Si puede ser un delito, no lo bajes: bloquea la cuenta y sigue la guía.')
  })
})
