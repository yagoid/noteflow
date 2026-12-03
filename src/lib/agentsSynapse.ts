// The agents view of the brain — the geometry of its synapses and of the arc of
// its cards (pure: no DOM). Ported from the prototype v7 (SPEC § 9 and § 5
// "Arco"): a synapse is a cubic Bézier with horizontal (or vertical) tangents,
// sampled every ~36 px (3 to 13 stretches), each vertex pushed sideways by a
// fixed random amount of its own line (up to min(7 px, 3.5 % of the length),
// none at the ends): an angular polyline in the brain's wireframe language. The
// cards of the task column follow an arc of radius 1500 px: the ones in the
// vertical middle of the column sit ~35–43 px further right than the ends
// (more in a taller column, flattened to the room the column has: arcScale).
// Drawn by components/Brain/agents/AgentSynapses.tsx. Covered by
// tests/lib/agentsSynapse.test.ts.

export type SynPoint = [number, number]

/** Which way a synapse leaves / reaches its end: horizontally or vertically. */
export type SynTangent = 'h' | 'v'

/** Every synapse at 72 % of the opacity it was designed with: they read, the cards lead. */
export const SYN_DIM = 0.72

/** The radius of the arc the cards follow (px). */
export const ARC_RADIUS = 1500

const JITTER_LEN = 14

/**
 * The fixed sideways jitter of a line, from its key: the same key always draws
 * the same line (it does not shimmer from frame to frame, nor change when the
 * view opens again). 14 values in [-1, 1).
 */
export function synapseJitter(key: string): number[] {
  // FNV-1a of the key seeds a mulberry32.
  let h = 2166136261
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  let a = h >>> 0
  const out: number[] = []
  for (let i = 0; i < JITTER_LEN; i++) {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    out.push((((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1)
  }
  return out
}

/**
 * The polyline of a synapse from `a` to `b`. `ta` / `tb`: the tangent at each
 * end ('h' horizontal, 'v' vertical). `jitter`: the line's own (synapseJitter).
 */
export function synapsePath(a: SynPoint, b: SynPoint, jitter: readonly number[], ta: SynTangent = 'h', tb: SynTangent = 'h'): SynPoint[] {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy)
  const c1: SynPoint = ta === 'v' ? [a[0], a[1] + dy * 0.55] : [a[0] + dx * 0.5, a[1]]
  const c2: SynPoint = tb === 'v' ? [b[0], b[1] - dy * 0.45] : [b[0] - Math.sign(dx || 1) * Math.min(Math.abs(dx) * 0.5 + 10, 90), b[1]]
  const n = Math.max(3, Math.min(13, Math.round(len / 36)))
  const amp = Math.min(7, len * 0.035)
  const pts: SynPoint[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t
    const x = u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0]
    const y = u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1]
    const tx = 3 * u * u * (c1[0] - a[0]) + 6 * u * t * (c2[0] - c1[0]) + 3 * t * t * (b[0] - c2[0])
    const ty = 3 * u * u * (c1[1] - a[1]) + 6 * u * t * (c2[1] - c1[1]) + 3 * t * t * (b[1] - c2[1])
    const tl = Math.hypot(tx, ty) || 1
    const o = (jitter[i % jitter.length] ?? 0) * amp * Math.sin(Math.PI * t)
    pts.push([x - (ty / tl) * o, y + (tx / tl) * o])
  }
  return pts
}

/** The first `g` (0–1) of a polyline, by its vertices: a synapse that grows from its start. */
export function cutPath(pts: readonly SynPoint[], g: number): SynPoint[] {
  const f = Math.max(0, Math.min(1, g)) * (pts.length - 1)
  const i = Math.floor(f)
  const out = pts.slice(0, i + 1)
  if (i < pts.length - 1) {
    const a = pts[i], b = pts[i + 1], k = f - i
    out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k])
  }
  return out
}

/** The point at `u` (0–1) along a polyline, by its vertices (an impulse travelling on it). */
export function pointAt(pts: readonly SynPoint[], u: number): SynPoint {
  if (pts.length < 2) return pts[0] ? [pts[0][0], pts[0][1]] : [0, 0]
  const f = Math.max(0, Math.min(0.9999, u)) * (pts.length - 1)
  const i = f | 0, r = f - i
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * r, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * r]
}

/** Where the arc meets the top and bottom of a column `height` px tall (its x from the circle's centre). */
export function arcEdge(height: number, radius = ARC_RADIUS): number {
  return Math.sqrt(Math.max(1, radius * radius - (height / 2) ** 2))
}

/**
 * How far right (px, whole) the arc moves a card whose port is `fromMiddle` px
 * from the vertical middle of its column; `edge` = arcEdge(column height).
 */
export function arcOffset(fromMiddle: number, edge: number, radius = ARC_RADIUS): number {
  return Math.round(Math.max(0, Math.sqrt(Math.max(0, radius * radius - fromMiddle * fromMiddle)) - edge))
}

/** The most the arc moves a card (the middle of a column `height` px tall): the state labels line up past it. */
export function arcSlack(height: number, radius = ARC_RADIUS): number {
  return Math.round(radius - arcEdge(height, radius))
}

/**
 * How much of the arc fits a column (0–1): the arc grows with the column's
 * height (a tall window moves the middle cards 80–160 px), but a card may move
 * only as far as its column leaves room right of it (`room` = the column's
 * inner width − the card's) — beyond, the column would cut the card off. So a
 * tall column flattens the arc to that room; one with room keeps it whole.
 */
export function arcScale(slack: number, room: number): number {
  if (slack <= 0) return 1
  return Math.max(0, Math.min(1, room / slack))
}
