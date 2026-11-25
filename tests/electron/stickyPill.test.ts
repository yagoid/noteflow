import { describe, it, expect } from 'vitest'
import {
  PILL_RADII,
  anchoredRest,
  clampRest,
  displayForRect,
  isOutsidePill,
  lerpClip,
  lerpRect,
  logicalBounds,
  pillClip,
  pillFrame,
  pillOffset,
  pillRestFromWindow,
  pillSide,
  pillWindowRect,
  resizedRest,
  restoredPillRest,
  roundedRegion,
  samePillSize,
  sanitizePillSize,
  stackedPillRest,
  type PillSize,
} from '../../electron/stickyPill'
import { rectChanged } from '../../electron/stickyBounds'
import { PILL_SLOT, pillStart } from '../../src/lib/stickyPill'

// Geometry of the folded sticky: its visible rest rect, the window around it and the region
// it is clipped to.

const LEFT = { x: 0, y: 0, width: 1920, height: 1080 }
const RIGHT = { x: 1920, y: 0, width: 1280, height: 1024 }
const DISPLAYS = [LEFT, RIGHT]
const SIZE: PillSize = { width: 130, height: 26, slot: 40 }
const WIN = pillFrame('win32')
const MAC = pillFrame('darwin')
const LINUX = pillFrame('linux')
const FRAMES = [WIN, MAC, LINUX]

describe('sanitizePillSize', () => {
  it('rounds a valid size and rejects junk', () => {
    expect(sanitizePillSize({ width: 130.4, height: 26, slot: 39.6 })).toEqual(SIZE)
    for (const bad of [null, 'x', {}, { width: 130, height: 26 }, { width: 0, height: 26, slot: 40 },
      { width: NaN, height: 26, slot: 40 }, { width: 130, height: 26, slot: -1 }, { width: 9999, height: 26, slot: 40 }]) {
      expect(sanitizePillSize(bad)).toBeNull()
    }
    expect(samePillSize(SIZE, { ...SIZE })).toBe(true)
    expect(samePillSize(SIZE, { ...SIZE, width: 131 })).toBe(false)
  })
})

describe('side of the pill', () => {
  it('is told by its centre, in its own display', () => {
    expect(pillSide({ x: 1700, y: 10, width: 130, height: 26 }, DISPLAYS)).toBe('right')
    expect(pillSide({ x: 10, y: 10, width: 130, height: 26 }, DISPLAYS)).toBe('left')
    // Left half of the second display.
    expect(pillSide({ x: 2000, y: 10, width: 130, height: 26 }, DISPLAYS)).toBe('left')
    expect(pillSide({ x: 960 - 65, y: 10, width: 130, height: 26 }, DISPLAYS)).toBe('right') // centred
    expect(pillSide({ x: 960 - 66, y: 10, width: 130, height: 26 }, DISPLAYS)).toBe('left')
    expect(pillSide({ x: 0, y: 0, width: 1, height: 1 }, [])).toBe('right')
  })

  it('a rect across two displays belongs to the one showing most of it, off-screen to the closest', () => {
    expect(displayForRect({ x: 1900, y: 0, width: 130, height: 26 }, DISPLAYS)).toBe(RIGHT)
    expect(displayForRect({ x: 1800, y: 0, width: 130, height: 26 }, DISPLAYS)).toBe(LEFT)
    expect(displayForRect({ x: 5000, y: 0, width: 130, height: 26 }, DISPLAYS)).toBe(RIGHT)
    expect(displayForRect({ x: 0, y: 0, width: 1, height: 1 }, [])).toBeNull()
  })
})

describe('remembered pill', () => {
  it('an old 220 px pill keeps its right edge on the right half', () => {
    const rest = restoredPillRest({ x: 1692, y: 40, width: 220, height: 39 }, SIZE, DISPLAYS)
    expect(rest).toEqual({ x: 1692 + 220 - 130, y: 40, width: 130, height: 26 })
  })

  it('… and its left edge on the left half', () => {
    expect(restoredPillRest({ x: 12, y: 300, width: 220, height: 32 }, SIZE, DISPLAYS))
      .toEqual({ x: 12, y: 300, width: 130, height: 26 })
  })

  it('is idempotent: restoring what was restored moves nothing', () => {
    const once = restoredPillRest({ x: 1692, y: 40, width: 220, height: 39 }, SIZE, DISPLAYS)
    expect(restoredPillRest(once, SIZE, DISPLAYS)).toEqual(once)
  })

  it('a rename keeps the anchored edge', () => {
    const rest = { x: 1782, y: 40, width: 130, height: 26 }
    expect(anchoredRest(rest, { ...SIZE, width: 60 }, 'right').x).toBe(1852)
    expect(anchoredRest(rest, { ...SIZE, width: 60 }, 'left').x).toBe(1782)
  })

  it('a pill never moved stays so whatever its width or its expansion', () => {
    const settled = stackedPillRest(LEFT, SIZE, [])
    for (const frame of FRAMES) {
      const win = pillWindowRect(settled, SIZE, 'right', frame)
      expect(rectChanged(pillRestFromWindow(win, SIZE, 'right', frame), settled)).toBe(false)
    }
    // Windows reports a taller window than asked: only its origin counts.
    const clamped = { ...pillWindowRect(settled, SIZE, 'right', WIN), height: 39 }
    expect(rectChanged(pillRestFromWindow(clamped, SIZE, 'right', WIN), settled)).toBe(false)
  })

  it('an old pill sticking out of an edge never ends up outside when it gets narrower', () => {
    const screens = [{ x: 0, y: 0, width: 2560, height: 1440 }]
    const narrow = { ...SIZE, width: 52 }
    expect(restoredPillRest({ x: -100, y: 40, width: 220, height: 39 }, narrow, screens)).toMatchObject({ x: 0, y: 40 })
    expect(restoredPillRest({ x: 2440, y: 40, width: 220, height: 39 }, narrow, screens)).toMatchObject({ x: 2508, y: 40 })
    expect(restoredPillRest({ x: 300, y: 1430, width: 220, height: 39 }, narrow, screens)).toMatchObject({ x: 300, y: 1414 })
  })

  it('neither does one that is renamed', () => {
    expect(resizedRest({ x: -100, y: 40, width: 130, height: 26 }, { ...SIZE, width: 52 }, 'left', [LEFT]).x).toBe(0)
    expect(resizedRest({ x: 1850, y: 40, width: 130, height: 26 }, { ...SIZE, width: 52 }, 'right', [LEFT]).x).toBe(1868)
    expect(resizedRest({ x: 4, y: 40, width: 52, height: 26 }, { ...SIZE, width: 190 }, 'right', [LEFT]).x).toBe(0)
    // Inside, it only keeps its edge.
    expect(resizedRest({ x: 1782, y: 40, width: 130, height: 26 }, { ...SIZE, width: 52 }, 'right', DISPLAYS).x).toBe(1860)
  })

  it('is clamped to its own display, its left / top edge first', () => {
    expect(clampRest({ x: 1900, y: -20, width: 130, height: 26 }, RIGHT)).toMatchObject({ x: 1920, y: 0 })
    const wide = { x: 50, y: 0, width: 5000, height: 26 }
    expect(clampRest(wide, LEFT).x).toBe(0)
    expect(clampRest(wide, null)).toBe(wide)
  })
})

describe('logicalBounds', () => {
  const set = { x: 101, y: 57, width: 301, height: 299 }
  const reported = { x: 100, y: 57, width: 302, height: 300 }

  it('gives back what was set while the OS still says the same', () => {
    expect(logicalBounds({ ...reported }, { set, reported })).toEqual(set)
    expect(logicalBounds(reported, undefined)).toBe(reported)
  })

  it('a move keeps the size that was set, a resize its position', () => {
    expect(logicalBounds({ ...reported, x: 400 }, { set, reported })).toEqual({ x: 400, y: 57, width: 301, height: 299 })
    expect(logicalBounds({ ...reported, width: 350 }, { set, reported })).toEqual({ x: 101, y: 57, width: 350, height: 300 })
  })

  it('moving a window again and again does not make it creep or grow (fractional scale)', () => {
    for (const scale of [1.25, 1.5, 1.75]) {
      // DIP → enclosing px → enclosing DIP, like Electron on Windows.
      const os = (r: typeof set) => {
        const px = (v: number) => Math.floor(v * scale)
        const pxEnd = (v: number) => Math.ceil(v * scale)
        const l = px(r.x), t = px(r.y), rr = pxEnd(r.x + r.width), b = pxEnd(r.y + r.height)
        const x = Math.floor(l / scale), y = Math.floor(t / scale)
        return { x, y, width: Math.ceil(rr / scale) - x, height: Math.ceil(b / scale) - y }
      }
      let last = { set, reported: os(set) }
      for (let i = 0; i < 20; i++) {
        const from = logicalBounds(last.reported, last)
        const next = { ...from, x: from.x + 7, y: from.y - 3 }
        last = { set: next, reported: os(next) }
      }
      expect(logicalBounds(last.reported, last)).toEqual({ x: 101 + 140, y: 57 - 60, width: 301, height: 299 })
    }
  })
})

describe('default stack', () => {
  it('starts at the top-right corner of the work area', () => {
    expect(stackedPillRest(LEFT, SIZE, [])).toEqual({ x: 1920 - 8 - 130, y: 40, width: 130, height: 26 })
  })

  it('pills of different widths line up by their right edge, 3 px apart', () => {
    const first = stackedPillRest(LEFT, SIZE, [])
    const second = stackedPillRest(LEFT, { ...SIZE, width: 64 }, [first])
    const third = stackedPillRest(LEFT, { ...SIZE, width: 190 }, [first, second])
    expect([first, second, third].map((r) => r.x + r.width)).toEqual([1912, 1912, 1912])
    expect([first, second, third].map((r) => r.y)).toEqual([40, 69, 98])
  })

  it('goes below the lowest of the column, ignoring pills elsewhere', () => {
    const elsewhere = { x: 1500, y: 600, width: 130, height: 26 }
    const below = { x: 1912 - 80, y: 200, width: 80, height: 26 }
    expect(stackedPillRest(LEFT, SIZE, [elsewhere]).y).toBe(40)
    expect(stackedPillRest(LEFT, SIZE, [elsewhere, below]).y).toBe(229)
  })

  it('ignores a display above or below with the same right edge', () => {
    const under = { x: 1912 - 80, y: 1500, width: 80, height: 26 }
    expect(stackedPillRest(LEFT, SIZE, [under]).y).toBe(40)
  })
})

describe('window around the pill', () => {
  it('round-trips with the rest rect on both sides', () => {
    const rest = { x: 500, y: 60, width: 130, height: 26 }
    for (const side of ['left', 'right'] as const) {
      for (const frame of FRAMES) {
        expect(pillRestFromWindow(pillWindowRect(rest, SIZE, side, frame), SIZE, side, frame)).toEqual(rest)
      }
    }
  })

  it('with both slots, changing side does not move the window', () => {
    const rest = { x: 500, y: 60, width: 130, height: 26 }
    for (const frame of [WIN, MAC]) {
      expect(pillWindowRect(rest, SIZE, 'left', frame)).toEqual(pillWindowRect(rest, SIZE, 'right', frame))
    }
  })

  it('on Windows the visible part, expanded or not, stays off the 5 px resize border', () => {
    const rest = { x: 500, y: 0, width: 130, height: 26 }
    const win = pillWindowRect(rest, SIZE, 'right', WIN)
    expect(win).toEqual({ x: 454, y: -6, width: 222, height: 38 })
    for (const side of ['left', 'right'] as const) {
      for (const reveal of [0, 1]) {
        const clip = pillClip(SIZE, side, WIN, reveal)
        expect(clip.x).toBeGreaterThan(5)
        expect(clip.y).toBeGreaterThan(5)
        expect(clip.x + clip.width).toBeLessThan(win.width - 5)
        expect(clip.y + clip.height).toBeLessThan(win.height - 5)
      }
    }
  })

  it('the renderer lays it out from the same offset, whatever the zoom', () => {
    for (const zoom of [1, 1.25]) {
      const size = { width: 130 * zoom, height: 26 * zoom, slot: PILL_SLOT * zoom }
      for (const side of ['left', 'right'] as const) {
        for (const platform of ['win32', 'darwin', 'linux']) {
          const css = pillStart(side, platform, zoom)
          const dip = pillOffset(size, side, pillFrame(platform))
          expect(css.x * zoom).toBeCloseTo(dip.x)
          expect(css.y * zoom).toBeCloseTo(dip.y)
        }
      }
    }
  })
})

describe('clip', () => {
  it('at rest shows the title only; expanded it grows away from its side', () => {
    expect(pillClip(SIZE, 'right', MAC, 0)).toEqual({ x: 40, y: 0, width: 130, height: 26, radii: PILL_RADII })
    expect(pillClip(SIZE, 'right', WIN, 0)).toEqual({ x: 46, y: 6, width: 130, height: 26, radii: PILL_RADII })
    expect(pillClip(SIZE, 'right', MAC, 1)).toMatchObject({ x: 0, width: 170 })
    expect(pillClip(SIZE, 'left', MAC, 1)).toMatchObject({ x: 40, width: 170 })
    expect(pillClip(SIZE, 'left', LINUX, 1)).toMatchObject({ x: 0, width: 170 })
    expect(pillClip(SIZE, 'right', LINUX, 1)).toMatchObject({ x: 0, width: 170 })
  })

  it('the anchored edge never moves while it opens, and it stays inside the window', () => {
    for (let r = 0; r <= 1.0001; r += 0.05) {
      const right = pillClip(SIZE, 'right', WIN, r)
      expect(right.x + right.width).toBe(176)
      expect(right.x).toBeGreaterThanOrEqual(0)
      expect(pillClip(SIZE, 'left', WIN, r).x).toBe(46)
    }
    expect(pillClip(SIZE, 'right', WIN, 7)).toEqual(pillClip(SIZE, 'right', WIN, 1))
  })

  it('interpolates rects and clips, hitting both ends', () => {
    const a = { x: 100, y: 100, width: 300, height: 300 }
    const b = { x: 1742, y: 40, width: 210, height: 26 }
    expect(lerpRect(a, b, 0)).toEqual(a)
    expect(lerpRect(a, b, 1)).toEqual(b)
    const full = { x: 0, y: 0, width: 300, height: 300, radii: { tl: 8, tr: 8, br: 8, bl: 8 } }
    const pill = pillClip(SIZE, 'right', WIN, 0)
    expect(lerpClip(full, pill, 0)).toEqual(full)
    expect(lerpClip(full, pill, 1)).toEqual(pill)
    expect(lerpClip(full, pill, 0.5)).toMatchObject({ x: 23, y: 3, width: 215, height: 163 })
  })
})

describe('isOutsidePill', () => {
  // Expanded and visible: x 500..669, y 60..85 (anchored right) or x 540..709 (left).
  const origin = { x: 494, y: 54 }
  const outside = (x: number, y: number, side: 'left' | 'right' = 'right') =>
    isOutsidePill({ x, y }, origin, SIZE, side, WIN)

  it('is inside over the title and over the slot of its buttons only', () => {
    expect(outside(600, 70)).toBe(false)
    expect(outside(505, 70)).toBe(false)
    expect(outside(690, 70)).toBe(true) // the other slot: in the window, hidden
    expect(outside(505, 70, 'left')).toBe(true)
    expect(outside(690, 70, 'left')).toBe(false)
  })

  it('is outside in the hidden margin, with 1 px of tolerance', () => {
    expect([outside(600, 59), outside(600, 86), outside(499, 70), outside(670, 70)]).toEqual([false, false, false, false])
    expect([outside(600, 58), outside(600, 87), outside(498, 70), outside(671, 70)]).toEqual([true, true, true, true])
    expect(outside(-900, 2000)).toBe(true)
  })

  it('works at the top of a display on the left of the main one', () => {
    const at = (x: number, y: number) => isOutsidePill({ x, y }, { x: -1000, y: -6 }, SIZE, 'left', WIN)
    expect(at(-900, 0)).toBe(false)
    expect(at(-900, 27)).toBe(true)
    expect(at(-960, 10)).toBe(true)
  })
})

describe('roundedRegion', () => {
  const rowsOf = (rects: ReturnType<typeof roundedRegion>) => {
    const rows = new Map<number, { left: number; right: number }>()
    for (const r of rects) {
      for (let y = r.y; y < r.y + r.height; y++) {
        expect(rows.has(y)).toBe(false)
        rows.set(y, { left: r.x, right: r.x + r.width })
      }
    }
    return rows
  }

  it('covers every row once, cutting only the corners', () => {
    const rows = rowsOf(roundedRegion({ x: 0, y: 0, width: 300, height: 300, radii: { tl: 8, tr: 8, br: 8, bl: 8 } }))
    expect(rows.size).toBe(300)
    expect(rows.get(0)).toEqual({ left: 5, right: 295 })
    expect(rows.get(299)).toEqual({ left: 5, right: 295 })
    for (let y = 8; y < 292; y++) expect(rows.get(y)).toEqual({ left: 0, right: 300 })
  })

  it('has a radius per corner: the pill keeps nearly all of its top-right one', () => {
    const rows = rowsOf(roundedRegion(pillClip(SIZE, 'right', WIN, 0)))
    expect(rows.size).toBe(26)
    expect(rows.has(5)).toBe(false)
    const top = rows.get(6)!
    const bottom = rows.get(31)!
    expect(top.left - 46).toBeGreaterThanOrEqual(3)
    expect(176 - top.right).toBeLessThanOrEqual(1)
    expect(176 - bottom.right).toBeGreaterThanOrEqual(3)
    expect(rows.get(19)).toEqual({ left: 46, right: 176 })
  })

  it('merges equal rows, clamps the radii of a small rect and is empty for nothing', () => {
    expect(roundedRegion({ x: 3, y: 2, width: 10, height: 20, radii: { tl: 0, tr: 0, br: 0, bl: 0 } }))
      .toEqual([{ x: 3, y: 2, width: 10, height: 20 }])
    for (const r of roundedRegion({ x: 0, y: 0, width: 4, height: 4, radii: { tl: 8, tr: 8, br: 8, bl: 8 } })) {
      expect(r.width).toBeGreaterThan(0)
    }
    expect(roundedRegion({ x: 0, y: 0, width: 0, height: 4, radii: PILL_RADII })).toEqual([])
  })
})
