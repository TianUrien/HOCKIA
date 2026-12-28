/**
 * Take a whole opportunity down, or undo it (admin).
 *
 * Founder decisions, 2026-12-23: applicants keep seeing the role as closed;
 * the publisher is told only when the admin ticks the box; applicants are not
 * told. Nothing is preselected and a reason is required: the reason is what
 * the audit log keeps.
 *
 * Undo never reopens the role, because reopening announces it to members
 * again. It goes back to its publisher as a closed role.
 */

import { useCallback, useEffect, useState } from 'react'
import { ShieldAlert, Undo2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { logger } from '@/lib/logger'
import { formatAdminDateTime } from '../utils/formatDate'

interface TakedownState {
  taken_down: boolean
  taken_down_at?: string
  takedown_id?: string | null
  was_status?: string | null
  notified_publisher?: boolean
  restorable?: boolean
}

interface Props {
  opportunityId: string
  /** Called after a takedown or an undo, so the page can reload the role. */
  onChanged?: () => void
}

// The generated types predate these functions.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = (fn: string, args: Record<string, unknown>) => (supabase as any).rpc(fn, args)

export function ListingTakedownPanel({ opportunityId, onChanged }: Props) {
  const [state, setState] = useState<TakedownState | null>(null)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [tellPublisher, setTellPublisher] = useState(false)
  /** What the publisher reads. The internal reason never leaves the audit log. */
  const [publisherReason, setPublisherReason] = useState('')
  /** On undo of a role that was open: ticked, or nobody tells them it is theirs to reopen. */
  const [tellOnUndo, setTellOnUndo] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [undone, setUndone] = useState<{ wasOpen: boolean; told: boolean } | null>(null)

  const load = useCallback(async () => {
    const { data, error: rpcError } = await rpc('admin_listing_takedown_state', { p_opportunity_id: opportunityId })
    if (rpcError) {
      logger.error('[ListingTakedownPanel] state failed:', rpcError)
      setError('Could not read whether this listing is taken down.')
      return
    }
    setState(data as TakedownState)
  }, [opportunityId])

  useEffect(() => { void load() }, [load])

  const canConfirm = Boolean(reason.trim()) && (!tellPublisher || Boolean(publisherReason.trim()))

  const takeDown = async () => {
    if (!canConfirm || busy) return
    setBusy(true)
    setError(null)
    try {
      const { data, error: rpcError } = await rpc('admin_takedown_content', {
        p_content_type: 'opportunity_listing',
        p_content_id: opportunityId,
        p_report_id: null,
        p_admin_note: reason.trim(),
        p_notify_author: tellPublisher,
        p_author_message: tellPublisher ? publisherReason.trim() : null,
      })
      if (rpcError) throw rpcError
      if (!(data as { taken_down?: boolean } | null)?.taken_down) {
        throw new Error('Nothing was taken down. It may already be down; reload the page.')
      }
      setOpen(false)
      setReason('')
      setTellPublisher(false)
      setPublisherReason('')
      setTellOnUndo(true)
      setUndone(null)
      await load()
      onChanged?.()
    } catch (err) {
      logger.error('[ListingTakedownPanel] takedown failed:', err)
      setError(err instanceof Error ? err.message : 'Could not take the listing down.')
    } finally {
      setBusy(false)
    }
  }

  const undo = async () => {
    if (!state?.takedown_id || busy) return
    setBusy(true)
    setError(null)
    try {
      const { data, error: rpcError } = await rpc('admin_restore_content', {
        p_takedown_id: state.takedown_id,
        p_notify_publisher: state.was_status === 'open' && tellOnUndo,
      })
      if (rpcError) throw rpcError
      const res = data as { success?: boolean; error?: string; was_open?: boolean; told_publisher?: boolean } | null
      if (!res?.success) throw new Error(res?.error ?? 'Could not undo the takedown.')
      setUndone({ wasOpen: Boolean(res.was_open), told: Boolean(res.told_publisher) })
      await load()
      onChanged?.()
    } catch (err) {
      logger.error('[ListingTakedownPanel] undo failed:', err)
      setError(err instanceof Error ? err.message : 'Could not undo the takedown.')
    } finally {
      setBusy(false)
    }
  }

  if (!state && !error) return null

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4" data-testid="listing-takedown-panel">
      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      {state?.taken_down ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-semibold text-red-700">
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              Taken down{state.taken_down_at ? ` on ${formatAdminDateTime(state.taken_down_at)}` : ''}
            </p>
            <p className="mt-1 text-sm text-gray-600">
              Members cannot see it. Its applicants see it as a closed role, and its publisher cannot reopen it.{' '}
              {state.notified_publisher ? 'The publisher was told.' : 'The publisher was not told.'}
            </p>
          </div>
          {state.restorable ? (
            <div className="flex flex-col items-end gap-2">
              {state.was_status === 'open' && (
                <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800">
                  <input
                    type="checkbox"
                    checked={tellOnUndo}
                    onChange={(e) => setTellOnUndo(e.target.checked)}
                    className="h-4 w-4"
                    data-testid="listing-takedown-undo-notify"
                  />
                  Tell the publisher they can reopen it
                </label>
              )}
            <button
              type="button"
              onClick={() => void undo()}
              disabled={busy}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
              data-testid="listing-takedown-undo"
            >
              <Undo2 className="h-4 w-4" aria-hidden="true" />
              Undo takedown
            </button>
            </div>
          ) : (
            <p className="text-sm text-gray-500">Undo is possible for 30 days.</p>
          )}
        </div>
      ) : state ? (
        <>
          {undone && (
            <p className="mb-3 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700" data-testid="listing-takedown-undone">
              Takedown undone. The role is back with its publisher as a closed role
              {undone.wasOpen ? '; it was open before, and only they can reopen it.' : '.'}
              {undone.wasOpen && (undone.told ? ' They were told.' : ' They were not told.')}
            </p>
          )}
          {!open ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-gray-600">
                Taking the listing down hides it from members and stops new applications. It can be undone for 30 days.
              </p>
              <button
                type="button"
                onClick={() => { setOpen(true); setError(null) }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50"
                data-testid="listing-takedown-open"
              >
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                Take listing down
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label htmlFor="listing-takedown-reason" className="block text-sm font-medium text-gray-900">
                  Internal reason
                </label>
                <textarea
                  id="listing-takedown-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  maxLength={500}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base text-gray-900 focus:border-gray-500 focus:outline-none"
                  placeholder="Why this listing is coming down. Kept in the audit log."
                  data-testid="listing-takedown-reason"
                />
              </div>
              <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800">
                <input
                  type="checkbox"
                  checked={tellPublisher}
                  onChange={(e) => setTellPublisher(e.target.checked)}
                  className="h-4 w-4"
                  data-testid="listing-takedown-notify"
                />
                Tell the publisher with a notice in their Activity
              </label>
              {tellPublisher && (
                <div>
                  <label htmlFor="listing-takedown-publisher-reason" className="block text-sm font-medium text-gray-900">
                    What the publisher will read
                  </label>
                  <textarea
                    id="listing-takedown-publisher-reason"
                    value={publisherReason}
                    onChange={(e) => setPublisherReason(e.target.value)}
                    rows={2}
                    maxLength={300}
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base text-gray-900 focus:border-gray-500 focus:outline-none"
                    data-testid="listing-takedown-publisher-reason"
                  />
                  <p className="mt-1 text-sm text-gray-500">
                    Shown after "Reason:" in their notice. Never name who reported. The reason above stays internal.
                  </p>
                </div>
              )}
              <p className="text-sm text-gray-500">Applicants are not told. They keep seeing the role as closed.</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void takeDown()}
                  disabled={busy || !canConfirm}
                  className="inline-flex min-h-[44px] items-center rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                  data-testid="listing-takedown-confirm"
                >
                  Take listing down
                </button>
                <button
                  type="button"
                  onClick={() => { setOpen(false); setError(null) }}
                  disabled={busy}
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:bg-gray-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </>
      ) : null}
    </section>
  )
}
