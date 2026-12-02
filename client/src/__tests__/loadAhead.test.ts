import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetImageWarm, preloadAhead, preloadPhoto } from '@/lib/imageWarm'

const photo = (n: number) => `https://x.supabase.co/storage/v1/object/public/avatars/u${n}/avatar_full_1.jpg`

class FakeImage {
  static made: FakeImage[] = []
  decoding = ''
  onerror: (() => void) | null = null
  onload: (() => void) | null = null
  url = ''
  set src(v: string) { this.url = v; FakeImage.made.push(this) }
  decode() { return Promise.resolve() }
}

describe('load ahead of the tap (founder request 2026-12-01)', () => {
  beforeEach(() => { __resetImageWarm(); FakeImage.made = []; vi.stubGlobal('Image', FakeImage) })
  afterEach(() => vi.unstubAllGlobals())

  it('downloads the full-screen size the preview will ask for', () => {
    preloadAhead(photo(1))
    expect(FakeImage.made[0].url).toContain('/render/image/public/avatars/u1/avatar_full_1.jpg?width=1440&height=2500')
  })

  it('six at a time, each photo once', () => {
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 1]) preloadAhead(photo(n))
    expect(FakeImage.made).toHaveLength(6)
    FakeImage.made[0].onload?.()
    expect(FakeImage.made).toHaveLength(7)
    FakeImage.made[1].onerror?.()
    expect(FakeImage.made).toHaveLength(8)
    FakeImage.made[2].onload?.()
    expect(FakeImage.made).toHaveLength(8)
  })

  it('never with data saver or on 2g; two at a time on 3g', () => {
    vi.stubGlobal('navigator', { connection: { saveData: true } })
    preloadAhead(photo(9))
    vi.stubGlobal('navigator', { connection: { effectiveType: '2g' } })
    preloadAhead(photo(10))
    expect(FakeImage.made).toHaveLength(0)
    vi.stubGlobal('navigator', { connection: { effectiveType: '3g' } })
    for (const n of [11, 12, 13]) preloadAhead(photo(n))
    expect(FakeImage.made).toHaveLength(2)
  })

  it('tells the caller when a preload has finished, also for a photo already requested', () => {
    const done = vi.fn()
    preloadPhoto(photo(4), 'immersive', done)
    FakeImage.made[0].onload?.()
    preloadPhoto(photo(4), 'immersive', done)
    preloadPhoto(null, 'immersive', done)
    expect(done).toHaveBeenCalledTimes(3)
  })
})
