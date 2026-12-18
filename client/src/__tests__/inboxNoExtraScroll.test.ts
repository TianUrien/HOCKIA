import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Founder's iPhone, 18 Dec: Messages with two chats still scrolled its title
// away. The phone tab bar adds a 96 px spacer under every page, so a page
// that is itself a full screen tall always overflows. The inbox pages fill
// the space left above the bar instead.
describe('phone inbox pages do not scroll when the list is short', () => {
  it('no full-screen wrapper on Messages, Activity or Requests', () => {
    const src = readFileSync(resolve(__dirname, '../pages/InboxPage.tsx'), 'utf8')
    expect(src).not.toContain('min-h-screen')
    expect(src.match(/className="flex-1 bg-white"/g)?.length).toBe(3)
  })
})
