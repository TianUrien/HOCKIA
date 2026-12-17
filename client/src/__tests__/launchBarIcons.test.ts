import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8')

/** The launch artwork is light on every phone, dark mode included. */
describe('clock and navigation icons at launch', () => {
  it('both bar plugins ask for dark icons instead of following the phone', () => {
    const config = read('capacitor.config.ts')
    expect(config).toContain("SystemBars: { style: 'LIGHT' }")
    expect(config).toContain("StatusBar: { style: 'LIGHT' }")
  })

  it('the iPhone launch screen writes a dark clock', () => {
    expect(read('ios/App/App/Info.plist')).toContain('UIStatusBarStyleDarkContent')
  })
})
