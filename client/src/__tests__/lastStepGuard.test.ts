import { describe, expect, it } from 'vitest'
import { createLastStepGuard, LAST_STEP_GUARD_MS } from '@/lib/lastStepGuard'

// The way PostRoleScreen uses it: allows() on every press of the one button;
// shown() when the last step appears; only the last step looks at the answer.
function wizard() {
  let t = 0
  const guard = createLastStepGuard(() => t)
  let step = 1
  let posted = 0
  const tap = (pressedAt = t) => {
    const at = t
    t = pressedAt; guard.pressBegan(); t = at
    const mayAct = guard.allows()
    if (step === 3) { if (mayAct) posted += 1; return }
    if (step === 2) guard.shown()
    step += 1
  }
  const enter = () => { const mayAct = guard.allows(); if (step === 3) { if (mayAct) posted += 1 } else { if (step === 2) guard.shown(); step += 1 } }
  return { tap, enter, wait: (ms: number) => { t += ms }, get step() { return step }, get posted() { return posted } }
}

describe('fault 94: two quick taps on "Continue" never publish', () => {
  it('two taps in a row on step 2 leave you on step 3 with nothing posted', () => {
    const w = wizard()
    w.tap(); w.wait(400)
    expect(w.step).toBe(2)
    w.tap(); w.wait(120); w.tap()
    expect(w.step).toBe(3)
    expect(w.posted).toBe(0)
    // Still inside the pause.
    w.wait(LAST_STEP_GUARD_MS - 121); w.tap()
    expect(w.posted).toBe(0)
  })

  it('a tap after the pause publishes, once', () => {
    const w = wizard()
    w.tap(); w.wait(400); w.tap()
    w.wait(LAST_STEP_GUARD_MS); w.tap()
    expect(w.posted).toBe(1)
  })

  it('a press that began before the last step appeared is ignored even when it ends late', () => {
    const w = wizard()
    w.tap(); w.wait(400)
    const pressedAt = 399 // finger down just before the last step shows
    w.tap(); w.wait(LAST_STEP_GUARD_MS + 300)
    w.tap(pressedAt)
    expect(w.posted).toBe(0)
  })

  it('the keyboard Enter follows the same pause, and an old press does not block it later', () => {
    const w = wizard()
    w.tap(); w.wait(400); w.tap()
    w.wait(100); w.enter()
    expect(w.posted).toBe(0)
    w.wait(LAST_STEP_GUARD_MS); w.enter()
    expect(w.posted).toBe(1)
  })

  it('a screen that opens on its last step waits too', () => {
    let t = 1000
    const guard = createLastStepGuard(() => t)
    guard.shown()
    t += 300
    expect(guard.allows()).toBe(false)
    t += LAST_STEP_GUARD_MS
    expect(guard.allows()).toBe(true)
  })
})
