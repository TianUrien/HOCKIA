import { describe, expect, it } from 'vitest'
import { stillFilled } from '@/lib/aiFilled'

describe('stillFilled', () => {
  it('keeps a mark while the field holds what the fill wrote and drops it after an edit', () => {
    const written = { title: JSON.stringify('Sticks 15% off'), roles: JSON.stringify(['player']) }
    expect([...stillFilled({ title: 'Sticks 15% off', roles: ['player'], body: '' }, written)].sort()).toEqual(['roles', 'title'])
    expect([...stillFilled({ title: 'My own title', roles: ['player'], body: '' }, written)]).toEqual(['roles'])
  })
})
