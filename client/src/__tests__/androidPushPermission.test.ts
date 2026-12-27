import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Capacitor, type PermissionState } from '@capacitor/core'
import { androidPermission, askAndroid } from '@/lib/androidPushPermission'
import { PUSH_ASK_MAX, markPushAskDone, pushAskDone } from '@/lib/pushAsk'

/** Android 13+: closing the system's dialog is not a refusal (fault 86). */
describe('the phone answers', () => {
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })
  /** The system answers `receive` after `ms`. */
  const system = (receive: PermissionState, ms: number) => vi.fn(async () => { vi.advanceTimersByTime(ms); return { receive } })

  it('Allow', async () => { expect(await askAndroid('prompt', system('granted', 2000))).toBe('granted') })

  it('closed with Back: can be asked again, today and after a restart', async () => {
    expect(await askAndroid('prompt', system('denied', 1500))).toBe('default')
    expect(androidPermission('denied')).toBe('default')
    const again = system('granted', 1500)
    expect(await askAndroid('denied', again)).toBe('granted'); expect(again).toHaveBeenCalledOnce()
  })

  it('the first refusal can be asked once more; the second one is final', async () => {
    expect(await askAndroid('prompt', system('prompt-with-rationale', 1500))).toBe('default')
    expect(await askAndroid('prompt-with-rationale', system('denied', 1500))).toBe('denied')
    expect(androidPermission('denied')).toBe('denied')
  })

  it('no dialog at all: blocked, until the phone allows it', async () => {
    expect(await askAndroid('denied', system('denied', 900))).toBe('denied')
    expect(androidPermission('granted')).toBe('granted')
    expect(androidPermission('denied')).toBe('default')
  })

  it('never asks a phone that already allows', async () => {
    const ask = system('granted', 10)
    expect(await askAndroid('granted', ask)).toBe('granted'); expect(ask).not.toHaveBeenCalled()
  })
})

describe('the asks that could not open the dialog', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => { vi.restoreAllMocks() })
  const old = () => localStorage.setItem('hockia-push-ask-done:u1', JSON.stringify({ n: PUSH_ASK_MAX, at: Date.now() }))

  it('do not count on Android, and the new ones do', () => {
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android')
    old(); expect(pushAskDone('u1')).toBe(false)
    markPushAskDone('u1'); expect(pushAskDone('u1')).toBe(true)
  })
  it('still count everywhere else', () => {
    for (const platform of ['ios', 'web']) { vi.spyOn(Capacitor, 'getPlatform').mockReturnValue(platform); old(); expect(pushAskDone('u1')).toBe(true) }
  })
})
