// The agents view of the brain — the geometry of its synapses and of the arc
// of its cards (src/lib/agentsSynapse.ts): the fixed jitter of a line, its
// angular polyline (ends where asked, 3–13 stretches, the jitter bounded and
// none at the ends), a line that grows, a point travelling on it, and the arc.

import { describe, expect, it } from 'vitest'
import {
  ARC_RADIUS,
  arcEdge,
  arcOffset,
  arcScale,
  arcSlack,
  cutPath,
  pointAt,
  synapseJitter,
  synapsePath,
  type SynPoint,
} from '../../src/lib/agentsSynapse'

describe('synapseJitter', () => {
  it('is fixed per key and differs between keys', () => {
    expect(synapseJitter('N:abc')).toEqual(synapseJitter('N:abc'))
    expect(synapseJitter('N:abc')).not.toEqual(synapseJitter('N:abd'))
  })

  it('gives 14 values in [-1, 1)', () => {
    const j = synapseJitter('T:c:xyz')
    expect(j).toHaveLength(14)
    for (const v of j) {
      expect(v).toBeGreaterThanOrEqual(-1)
      expect(v).toBeLessThan(1)
    }
  })
})

describe('synapsePath', () => {
  const a: SynPoint = [10, 20]
  const b: SynPoint = [410, 260]

  it('starts and ends on its ends', () => {
    const pts = synapsePath(a, b, synapseJitter('k'))
    expect(pts[0][0]).toBeCloseTo(a[0], 6)
    expect(pts[0][1]).toBeCloseTo(a[1], 6)
    expect(pts[pts.length - 1][0]).toBeCloseTo(b[0], 6)
    expect(pts[pts.length - 1][1]).toBeCloseTo(b[1], 6)
  })

  it('takes a stretch every ~36 px, between 3 and 13', () => {
    expect(synapsePath([0, 0], [20, 0], [0]).length - 1).toBe(3)
    expect(synapsePath([0, 0], [360, 0], [0]).length - 1).toBe(10)
    expect(synapsePath([0, 0], [2000, 0], [0]).length - 1).toBe(13)
  })

  it('without jitter follows the curve; with it, never strays more than min(7 px, 3.5 % of the length)', () => {
    const flat = synapsePath([0, 0], [400, 0], new Array(14).fill(0))
    for (const p of flat) expect(p[1]).toBeCloseTo(0, 6)
    const shaken = synapsePath([0, 0], [400, 0], new Array(14).fill(1))
    for (let i = 0; i < shaken.length; i++) {
      expect(Math.abs(shaken[i][1])).toBeLessThanOrEqual(7 + 1e-9)
      expect(shaken[i][0]).toBeCloseTo(flat[i][0], 6)
    }
    expect(Math.max(...shaken.map((p) => Math.abs(p[1])))).toBeGreaterThan(5)
    const short = synapsePath([0, 0], [100, 0], new Array(14).fill(1))
    for (const p of short) expect(Math.abs(p[1])).toBeLessThanOrEqual(3.5 + 1e-9)
  })

  it('leaves vertically with vertical tangents', () => {
    const pts = synapsePath([100, 0], [300, 400], new Array(14).fill(0), 'v', 'v')
    // The first stretch goes mostly down, not across.
    expect(Math.abs(pts[1][1] - pts[0][1])).toBeGreaterThan(Math.abs(pts[1][0] - pts[0][0]))
  })
})

describe('cutPath / pointAt', () => {
  const pts: SynPoint[] = [[0, 0], [10, 0], [20, 0], [30, 0], [40, 0]]

  it('keeps the first part of a line', () => {
    expect(cutPath(pts, 0)).toEqual([[0, 0], [0, 0]])
    expect(cutPath(pts, 1)).toEqual(pts)
    const half = cutPath(pts, 0.5)
    expect(half[half.length - 1]).toEqual([20, 0])
    const part = cutPath(pts, 0.6)
    expect(part[part.length - 1][0]).toBeCloseTo(24, 6)
  })

  it('finds the point at a fraction of the line', () => {
    expect(pointAt(pts, 0)).toEqual([0, 0])
    expect(pointAt(pts, 0.5)[0]).toBeCloseTo(20, 6)
    expect(pointAt(pts, 2)[0]).toBeCloseTo(40, 2)
    expect(pointAt(pts, -1)).toEqual([0, 0])
  })
})

describe('the arc of the cards', () => {
  it('moves the middle of a 600–720 px column ~35–43 px right of its ends', () => {
    expect(arcSlack(600)).toBe(Math.round(ARC_RADIUS - Math.sqrt(ARC_RADIUS ** 2 - 300 ** 2)))
    expect(arcSlack(600)).toBeGreaterThanOrEqual(30)
    expect(arcSlack(720)).toBeLessThanOrEqual(44)
    expect(arcSlack(720)).toBeGreaterThanOrEqual(42)
  })

  it('is 0 at the ends, the slack in the middle, and never negative', () => {
    const height = 640
    const edge = arcEdge(height)
    expect(arcOffset(height / 2, edge)).toBe(0)
    expect(arcOffset(-height / 2, edge)).toBe(0)
    expect(arcOffset(0, edge)).toBe(arcSlack(height))
    expect(arcOffset(900, edge)).toBe(0)
    expect(arcOffset(100, edge)).toBeGreaterThan(arcOffset(200, edge))
  })

  it('flattens to the room right of the cards, so a tall column does not cut them off', () => {
    // A maximised window: the column ~1300 px tall moves its middle ~150 px; with the detail open
    // the column leaves ~64 px right of a card.
    const slack = arcSlack(1300)
    expect(slack).toBeGreaterThan(64)
    expect(Math.round(slack * arcScale(slack, 64))).toBe(64)
    // With room for the whole arc, it stays whole; with none (or a column narrower than the card), flat.
    expect(arcScale(40, 120)).toBe(1)
    expect(arcScale(40, 0)).toBe(0)
    expect(arcScale(40, -20)).toBe(0)
    expect(arcScale(0, 10)).toBe(1)
  })
})
