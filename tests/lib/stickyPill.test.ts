import { describe, it, expect } from 'vitest'
import { PILL_MAX_WIDTH, PILL_SLOT, pillWidth } from '../../src/lib/stickyPill'

describe('pillWidth', () => {
  it('is the title plus its padding', () => {
    expect(pillWidth(84.3)).toEqual({ width: 85 + 28, truncated: false })
  })

  it('is capped at 220 at rest (266 expanded), saying that the title is cut', () => {
    expect(pillWidth(192)).toEqual({ width: 220, truncated: false })
    expect(pillWidth(192.2)).toEqual({ width: 220, truncated: true })
    expect(PILL_MAX_WIDTH + PILL_SLOT).toBe(266)
  })

  it('leaves something to point at for a tiny title', () => {
    expect(pillWidth(0)).toEqual({ width: 44, truncated: false })
  })
})
