import { act, render } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { useEffect } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Cold-start link loop (found 2026-12-18 on Android 11 and 16): after a
 * shared profile link opened the closed app, every screen change re-ran the
 * router's effect, which read the same launch link and went back to it. Back,
 * tabs and Message all returned to the profile. The launch link must open
 * once per app run; warm links (appUrlOpen) must open every time.
 */
const cap = vi.hoisted(() => ({
  launchUrl: null as string | null,
  listeners: [] as Array<(e: { url: string }) => void>,
  getLaunchUrl: vi.fn(),
  recordDeepLinkTouch: vi.fn(),
}))

vi.mock('@/lib/isNative', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/isNative')>()), IS_NATIVE: true }))
vi.mock('@/lib/attribution', () => ({ recordDeepLinkTouch: cap.recordDeepLinkTouch }))
vi.mock('@/lib/installReferrer', () => ({ captureInstallReferrer: vi.fn(() => Promise.resolve()) }))
vi.mock('@capacitor/app', () => ({
  App: {
    getLaunchUrl: cap.getLaunchUrl,
    addListener: vi.fn((_name: string, fn: (e: { url: string }) => void) => {
      cap.listeners.push(fn)
      return Promise.resolve({ remove: vi.fn(() => Promise.resolve()) })
    }),
  },
}))

const PROFILE = '/players/id/48111dbd-cce7-4ed3-991d-9d46d2959a48'
let nav: ReturnType<typeof useNavigate>
const seen: string[] = []

function Probe() {
  const location = useLocation()
  nav = useNavigate()
  useEffect(() => { seen.push(location.pathname + location.search) }, [location])
  return <p data-testid="at">{location.pathname + location.search}</p>
}

async function mount(start = '/') {
  vi.resetModules()
  const { default: NativeDeepLinkRouter } = await import('@/components/NativeDeepLinkRouter')
  const view = render(
    <MemoryRouter initialEntries={[start]}>
      <NativeDeepLinkRouter />
      <Probe />
    </MemoryRouter>,
  )
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  const at = () => view.getByTestId('at').textContent
  const go = async (to: string | number) => {
    await act(async () => { if (typeof to === 'number') void nav(to); else void nav(to) })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
  }
  return { view, at, go }
}

beforeEach(() => {
  cap.listeners.length = 0
  seen.length = 0
  cap.recordDeepLinkTouch.mockReset()
  cap.getLaunchUrl.mockReset()
  cap.getLaunchUrl.mockImplementation(() => Promise.resolve(cap.launchUrl ? { url: cap.launchUrl } : undefined))
  cap.launchUrl = `https://app.inhockia.com${PROFILE}`
})

describe('NativeDeepLinkRouter cold start', () => {
  it('opens the launch link once', async () => {
    const { at } = await mount()
    expect(at()).toBe(PROFILE)
    expect(cap.recordDeepLinkTouch).toHaveBeenCalledTimes(1)
  })

  it('lets Back leave the profile', async () => {
    const { at, go } = await mount('/home')
    expect(at()).toBe(PROFILE)
    await go(-1)
    expect(at()).toBe('/home')
  })

  it('lets a tab or Message take the member elsewhere', async () => {
    const { at, go } = await mount('/home')
    await go('/community')
    expect(at()).toBe('/community')
    await go('/messages?conversation=abc')
    expect(at()).toBe('/messages?conversation=abc')
    expect(cap.getLaunchUrl).toHaveBeenCalledTimes(1)
    expect(cap.recordDeepLinkTouch).toHaveBeenCalledTimes(1)
  })

  it('does not stack the launch page twice when both deliveries land together', async () => {
    let fire: (() => void) | null = null
    cap.getLaunchUrl.mockImplementation(() => new Promise((resolve) => { fire = () => resolve({ url: cap.launchUrl! }) }))
    const { at, go } = await mount('/home')
    await act(async () => {
      fire!()
      cap.listeners.forEach((fn) => fn({ url: cap.launchUrl! }))
      await Promise.resolve()
    })
    expect(at()).toBe(PROFILE)
    expect(cap.recordDeepLinkTouch).toHaveBeenCalledTimes(1)
    await go(-1)
    expect(at()).toBe('/home')
  })

  it('does not stack the launch page twice when Android also sends it as appUrlOpen', async () => {
    const { at, go } = await mount('/home')
    await act(async () => { cap.listeners.forEach((fn) => fn({ url: cap.launchUrl! })) })
    expect(at()).toBe(PROFILE)
    expect(cap.recordDeepLinkTouch).toHaveBeenCalledTimes(1)
    await go(-1)
    expect(at()).toBe('/home')
  })
})

describe('NativeDeepLinkRouter warm links', () => {
  it('opens every warm link, the same one twice included', async () => {
    cap.launchUrl = null
    const { at, go } = await mount('/home')
    expect(at()).toBe('/home')
    await act(async () => { cap.listeners.forEach((fn) => fn({ url: 'https://app.inhockia.com/community' })) })
    expect(at()).toBe('/community')
    await go('/home')
    await act(async () => { cap.listeners.forEach((fn) => fn({ url: 'https://app.inhockia.com/community' })) })
    expect(at()).toBe('/community')
    expect(cap.recordDeepLinkTouch).toHaveBeenCalledTimes(2)
  })

  it('a warm link after a cold link opens the new page and stays', async () => {
    const { at, go } = await mount('/home')
    await act(async () => { cap.listeners.forEach((fn) => fn({ url: 'https://app.inhockia.com/opportunities' })) })
    expect(at()).toBe('/opportunities')
    await go('/home')
    expect(at()).toBe('/home')
  })
})
