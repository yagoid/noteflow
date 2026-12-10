import type { RGB } from './brainColors'
import type { BrainGraphModel } from './useBrainGraph'
import { wordsOf, type ConstellationLayout, type LayoutNode } from './useForceLayout'

// The drawing of the 2D brain (BrainCanvas), "A · Constelación", style "Tech · ronda 2" of the
// prototype: dotted rings round the core, a dust of points tinted by group (more where more is
// written), the content relations dotted in one path, the structure in each group's colour mixed
// with the text, notes as small points and groups/folders as hollow rings, an accent ring on the
// notes edited in the last 24 h and a pink dot on the favourites, mono labels with the age of the
// last edit in front (placed without overlapping), a callout per group ("Work 15 · 1h"), a cross at
// the core and a readout top right. Two layers: drawStatic (redrawn only when something changed:
// camera, hover, data, theme, size) and drawAnimated (cheap, composed over it at ~30 fps: a dotted
// arc that goes slowly round the outer ring, a ripple from the notes edited today, the waves of
// fireWave). No shadowBlur, no gradients: plain fills and strokes.

export interface Cam { x: number; y: number; k: number }

export interface CanvasPalette {
  bg: RGB
  text: RGB
  muted: RGB
  accent: RGB
  pink: RGB
  dark: boolean
  color: (c: string) => RGB
}

/** Hours since a last edit (Infinity when unknown). */
export const hoursSince = (now: number, updated: number | undefined) =>
  updated === undefined ? Infinity : Math.max(0, (now - updated) / 3_600_000)

export interface AgeWords {
  age: { now: string; hours: string; days: string; months: string }
  ago: { minutes: string; hours: string; yesterday: string; days: string; months: string }
}
const fill = (tpl: string, n: number) => tpl.replace('{n}', String(n))

/** The short age in front of a label: now / 3h / 2d / 3 mo. */
export function ageStamp(h: number, w: AgeWords): string {
  if (h < 1) return w.age.now
  if (h < 24) return fill(w.age.hours, Math.round(h))
  if (h < 24 * 60) return fill(w.age.days, Math.round(h / 24))
  return fill(w.age.months, Math.max(2, Math.round(h / 720)))
}

/** The long one (readout, tooltip): a few minutes ago / 3 h ago / yesterday / 4 days ago / 3 months ago. */
export function ageAgo(h: number, w: AgeWords): string {
  if (h < 1) return w.ago.minutes
  if (h < 24) return fill(w.ago.hours, Math.round(h))
  if (h < 48) return w.ago.yesterday
  if (h < 24 * 60) return fill(w.ago.days, Math.round(h / 24))
  return fill(w.ago.months, Math.max(2, Math.round(h / 720)))
}

export interface CanvasWords extends AgeWords {
  hud: (k: number, notes: number, relations: number, lastH: number) => string[]
  groupLine: (notes: number, lastH: number) => string
}

/**
 * How lit each node is, eased by BrainCanvas towards its targets (so dimming and lighting fade
 * instead of cutting). Per node, by its index in layout.nodes: `on` (1 shown, 0 stepped back),
 * `strong` (1 in the focus: its label first and brighter) and `hover` (1 the node pointed at:
 * grows, ring, its relations whole). `groupOn` per group (last slot: the ungrouped), `focus` 0..1.
 */
export interface Emphasis {
  on: Float32Array
  strong: Float32Array
  hover: Float32Array
  groupOn: Float32Array
  focus: number
}

export interface DrawState {
  layout: ConstellationLayout
  model: BrainGraphModel
  W: number
  H: number
  cam: Cam
  pal: CanvasPalette
  sans: string
  mono: string
  em: Emphasis
  /** Agents mode: the projects stand out on top (ring, bold label first); the rest drawn as usual. */
  agents: boolean
  /** Node ids (`n:`) of the agent projects, and the focused one. */
  projects: ReadonlySet<string>
  focusedProject: string | null
  /** Node ids lit by the chat's sources or an agent at work. */
  lit: ReadonlySet<string>
  /** Node ids the search matched (null: no search). */
  matches: ReadonlySet<string> | null
  showContent: boolean
  showHud: boolean
  now: number
  words: CanvasWords
  measure: (font: string, text: string) => number
}

/** A note edited today as drawn: where its ripple starts. */
export interface Recent { x: number; y: number; r: number }

const TAU = Math.PI * 2
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const mix = (a: RGB, b: RGB, t: number): RGB =>
  [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)]
export const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${Math.round(clamp(a, 0, 1) * 1000) / 1000})`
const trunc = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + '…' : t)
const font = (px: number, weight: number, family: string) => `${weight} ${px}px ${family}`

/** The radius a node is drawn at (screen px), before the hover's growth. */
export function drawnRadius(n: LayoutNode, k: number): number {
  if (n.kind === 'section') return clamp(n.r * k, 1.4, 3.2)
  if (n.kind === 'note') {
    const size = 0.8 + 0.45 * Math.min(1, Math.sqrt(wordsOf(n.node.textLength)) / 40)
    return clamp(n.r * k * 0.75 * size, 2, 5.5)
  }
  return clamp(n.r * k, 4, 13)
}

interface Label {
  t: string
  x: number
  y: number
  p: number
  font: string
  c: string
  h: number
  align?: 'left' | 'right' | 'center'
  base?: 'top' | 'middle' | 'bottom'
  pre?: string
  pf?: string
  preC?: string
  force?: boolean
}

function placeLabels(c: CanvasRenderingContext2D, list: Label[], s: DrawState) {
  list.sort((a, b) => b.p - a.p)
  const placed: number[] = []
  const halo = rgba(s.pal.bg, 0.86)
  c.lineJoin = 'round'
  c.lineWidth = 3.5
  c.textAlign = 'left'
  for (const l of list) {
    const preW = l.pre ? s.measure(l.pf ?? l.font, l.pre) + 5 : 0
    const w = s.measure(l.font, l.t) + preW
    const x0 = l.align === 'left' ? l.x : l.align === 'right' ? l.x - w : l.x - w / 2
    const y0 = l.base === 'top' ? l.y : l.base === 'bottom' ? l.y - l.h : l.y - l.h / 2
    if (x0 > s.W || x0 + w < 0 || y0 > s.H || y0 + l.h < 0) continue
    if (!l.force) {
      let hit = false
      for (let i = 0; i < placed.length; i += 4) {
        if (x0 < placed[i + 2] && x0 + w > placed[i] && y0 < placed[i + 3] && y0 + l.h > placed[i + 1]) { hit = true; break }
      }
      if (hit) continue
    }
    placed.push(x0 - 3, y0 - 1, x0 + w + 3, y0 + l.h + 1)
    c.textBaseline = l.base ?? 'middle'
    c.strokeStyle = halo
    let x = x0
    if (l.pre) {
      c.font = l.pf ?? l.font
      c.strokeText(l.pre, x, l.y)
      c.fillStyle = l.preC ?? l.c
      c.fillText(l.pre, x, l.y)
      x += preW
    }
    c.font = l.font
    c.strokeText(l.t, x, l.y)
    c.fillStyle = l.c
    c.fillText(l.t, x, l.y)
  }
}

/** The fixed layer. Returns the notes edited today as drawn (the animated layer's ripples). */
export function drawStatic(c: CanvasRenderingContext2D, s: DrawState): Recent[] {
  const { layout: L, cam, pal, em, W, H } = s
  const k = cam.k
  const sx = (x: number) => x * k + cam.x
  const sy = (y: number) => y * k + cam.y
  const ccx = sx(L.core.x), ccy = sy(L.core.y)
  const idx = new Map<string, number>()
  L.nodes.forEach((n, i) => idx.set(n.id, i))
  const groupColor = L.groups.map((g) => pal.color(g.node.colorVar))
  const accent = pal.accent

  // Rings round the core (every fourth a touch stronger).
  c.setLineDash([1, 5])
  c.lineWidth = 1
  for (let rad = 46, i = 0; rad < L.maxR + 60; rad += 46, i++) {
    c.strokeStyle = rgba(pal.text, (pal.dark ? 0.1 : 0.16) * (i % 4 === 3 ? 1.8 : 1))
    c.beginPath(); c.arc(ccx, ccy, rad * k, 0, TAU); c.stroke()
  }
  c.setLineDash([])

  // Dust, by batch (one colour each).
  const tone = groupColor.map((g) => mix(g, pal.text, pal.dark ? 0.55 : 0.2))
  for (const b of L.dust) {
    const gOn = b.group < 0 ? em.groupOn[L.groups.length] : em.groupOn[b.group]
    const a = b.alpha * (0.25 + 0.75 * gOn) * (pal.dark ? 1 : 0.8)
    if (a < 0.01) continue
    c.fillStyle = rgba(b.group < 0 ? pal.text : tone[b.group], a)
    c.beginPath()
    const p = b.pts
    for (let i = 0; i < p.length; i += 2) {
      const x = p[i] * k + cam.x, y = p[i + 1] * k + cam.y
      if (x < -2 || y < -2 || x > W + 2 || y > H + 2) continue
      c.rect(x, y, 1.15, 1.15)
    }
    c.fill()
  }

  // Content relations: dotted, in one path; the ones of the node pointed at, whole and in its colour.
  const edges: Array<{ a: string; b: string }> = []
  if (s.showContent) for (const e of s.model.contentEdges) edges.push({ a: e.source, b: e.target })
  for (const e of s.model.relationEdges) edges.push({ a: e.source, b: e.target })
  const base = pal.dark ? 0.16 : 0.22
  c.setLineDash([1, 3])
  c.lineWidth = 1
  c.strokeStyle = rgba(pal.text, base + (0.04 - base) * em.focus)
  c.beginPath()
  const curve = (ax: number, ay: number, bx: number, by: number) => {
    const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay
    c.moveTo(ax, ay); c.quadraticCurveTo(mx - dy * 0.12, my + dx * 0.12, bx, by)
  }
  const inc: Array<[LayoutNode, LayoutNode, number]> = []
  for (const e of edges) {
    const ia = idx.get(e.a), ib = idx.get(e.b)
    if (ia === undefined || ib === undefined) continue
    const a = L.nodes[ia], b = L.nodes[ib]
    curve(sx(a.x), sy(a.y), sx(b.x), sy(b.y))
    const h = Math.max(em.hover[ia], em.hover[ib])
    if (h > 0.01) inc.push(em.hover[ia] >= em.hover[ib] ? [a, b, h] : [b, a, h])
  }
  c.stroke()
  c.setLineDash([])
  for (const [a, b, h] of inc) {
    c.strokeStyle = rgba(pal.color(a.node.colorVar), 0.8 * h)
    c.lineWidth = 1.6
    c.beginPath(); curve(sx(a.x), sy(a.y), sx(b.x), sy(b.y)); c.stroke()
  }

  // Structure, in the group's colour mixed with the text.
  c.lineWidth = 1
  for (const e of s.model.structureEdges) {
    const ia = idx.get(e.source), ib = idx.get(e.target)
    if (ia === undefined || ib === undefined) continue
    const a = L.nodes[ia], b = L.nodes[ib]
    if (b.kind === 'section' && k < 0.75 && em.strong[ib] < 0.5) continue
    const on = Math.min(em.on[ia], em.on[ib])
    c.strokeStyle = rgba(mix(pal.color(b.node.colorVar), pal.text, 0.35), 0.07 + 0.21 * on)
    c.beginPath(); c.moveTo(sx(a.x), sy(a.y)); c.lineTo(sx(b.x), sy(b.y)); c.stroke()
  }

  // Nodes.
  const labels: Label[] = []
  const recent: Recent[] = []
  const monoLabel = font(10.5, 400, s.mono)
  const monoStrong = font(10.5, 600, s.mono)
  const stampFont = font(9.5, 500, s.mono)
  const adjacency = new Map<string, number>()
  for (const e of edges) { adjacency.set(e.a, (adjacency.get(e.a) ?? 0) + 1); adjacency.set(e.b, (adjacency.get(e.b) ?? 0) + 1) }
  L.nodes.forEach((n, i) => {
    const on = em.on[i], strong = em.strong[i], hov = em.hover[i]
    if (n.kind === 'section' && k < 0.75 && strong < 0.5) return
    const px = sx(n.x), py = sy(n.y)
    if (px < -40 || py < -40 || px > W + 40 || py > H + 40) return
    const cc = pal.color(n.node.colorVar)
    const r = drawnRadius(n, k) * (1 + 0.35 * hov)
    const h = n.kind === 'note' ? hoursSince(s.now, n.node.updated) : Infinity
    const isProject = s.projects.has(n.id)
    const lit = s.lit.has(n.id)
    if (lit) {
      c.beginPath(); c.arc(px, py, r + 5, 0, TAU)
      c.fillStyle = rgba(cc, 0.22); c.fill()
    }
    c.beginPath(); c.arc(px, py, r, 0, TAU)
    if (n.kind === 'group' || n.kind === 'folder') {
      c.fillStyle = rgba(pal.bg, 0.9); c.fill()
      c.lineWidth = 1.3
      c.strokeStyle = rgba(mix(cc, pal.text, 0.3), 0.2 + 0.75 * on); c.stroke()
      if (n.kind === 'group') {
        c.beginPath(); c.arc(px, py, 1.8, 0, TAU)
        c.fillStyle = rgba(cc, 0.2 + 0.8 * on); c.fill()
      }
    } else {
      const fillC = n.kind === 'note' ? mix(cc, pal.text, pal.dark ? 0.35 : 0.1) : cc
      c.fillStyle = rgba(fillC, 0.16 + ((n.kind === 'section' ? 0.7 : 0.92) - 0.16) * on); c.fill()
    }
    if (n.kind === 'note' && h < 24 && on > 0.05) {
      c.beginPath(); c.arc(px, py, r + 2.5, 0, TAU)
      c.lineWidth = 1; c.strokeStyle = rgba(accent, 0.9 * on); c.stroke()
      if (on > 0.5) recent.push({ x: px, y: py, r })
    }
    if (n.kind === 'note' && n.node.favorited && on > 0.05) {
      c.beginPath(); c.arc(px + r + 1.5, py - r - 1.5, 1.8, 0, TAU)
      c.fillStyle = rgba(pal.pink, 0.95 * on); c.fill()
    }
    if (s.agents && isProject) {
      const ring = s.focusedProject === n.id || hov > 0.5
      c.lineWidth = ring ? 2 : 1.4
      c.strokeStyle = rgba(cc, ring ? 0.95 : 0.6)
      c.beginPath(); c.arc(px, py, r + 3.5, 0, TAU); c.stroke()
    } else if (lit || (s.matches && strong > 0.5 && n.kind !== 'group')) {
      c.lineWidth = 1.4
      c.strokeStyle = rgba(pal.text, lit ? 0.7 : 0.6)
      c.beginPath(); c.arc(px, py, r + 3.5, 0, TAU); c.stroke()
    }
    if (hov > 0.01) {
      c.lineWidth = 1
      c.strokeStyle = rgba(pal.text, 0.65 * hov)
      c.beginPath(); c.arc(px, py, r + 3.5 + 1.5 * hov, 0, TAU); c.stroke()
    }

    // Its label (groups have their callout).
    if (n.kind === 'group' || on < 0.05) return
    if (n.kind === 'section' && k < 2 && strong < 0.5) return
    const focused = strong > 0.5 && em.focus > 0.5
    const lp = n.kind === 'folder' ? 60
      : n.kind === 'note' ? 20 + (adjacency.get(n.id) ?? 0) + (focused ? 40 : 0) + (isProject && s.agents ? 200 : 0) + (h < 24 ? 15 : 0) + hov * 300
      : 5 + (focused ? 40 : 0) + hov * 300
    const emphatic = n.kind === 'folder' || (isProject && s.agents) || hov > 0.5
    const ink = n.kind === 'note' && !emphatic ? mix(pal.muted, pal.text, strong * em.focus) : pal.text
    const l: Label = {
      t: trunc(n.node.label, 26), x: px, y: py + r + 3, base: 'top', h: 13, p: lp,
      font: emphatic ? monoStrong : monoLabel, c: rgba(ink, (strong > 0.5 ? 1 : 0.9) * on),
    }
    if (n.kind === 'note' && h < 24 * 60) {
      l.pre = ageStamp(h, s.words)
      l.pf = stampFont
      l.preC = h < 24 ? rgba(accent, on) : rgba(pal.muted, 0.6 * on)
    }
    labels.push(l)
  })

  // Callouts of the groups: from the group's node to a side of its box, "Name 15 · 1h".
  L.groups.forEach((g, gi) => {
    const on = em.groupOn[gi], cc = groupColor[gi]
    const hx = sx(g.hub.x), hy = sy(g.hub.y), right = g.hub.x >= L.core.x
    const y0 = sy(g.box.y0), bx0 = sx(g.box.x0), bx1 = sx(g.box.x1)
    const ex = right ? bx1 + 18 : bx0 - 18, ly = Math.min(hy, y0 + 10)
    c.strokeStyle = rgba(cc, 0.2 + 0.5 * on); c.lineWidth = 1
    c.beginPath(); c.moveTo(hx, hy); c.lineTo(hx + (right ? 8 : -8), ly); c.lineTo(ex, ly); c.stroke()
    c.fillStyle = rgba(cc, 0.3 + 0.7 * on); c.fillRect(ex - 1.5, ly - 1.5, 3, 3)
    labels.push({
      t: s.words.groupLine(g.notes, hoursSince(s.now, g.lastUpdated)),
      pre: g.node.label, pf: font(11.5, 600, s.mono), preC: rgba(mix(cc, pal.text, pal.dark ? 0.25 : 0.1), 0.35 + 0.65 * on),
      x: ex + (right ? 6 : -6), y: ly, align: right ? 'left' : 'right', base: 'middle', h: 14, p: 500,
      font: font(10.5, 400, s.mono), c: rgba(pal.muted, 0.3 + 0.7 * on), force: true,
    })
  })
  placeLabels(c, labels, s)

  // The core's cross and, in the Brain mode, the readout.
  c.strokeStyle = rgba(pal.text, 0.5); c.lineWidth = 1
  c.beginPath()
  c.moveTo(ccx - 9, ccy); c.lineTo(ccx - 3, ccy); c.moveTo(ccx + 3, ccy); c.lineTo(ccx + 9, ccy)
  c.moveTo(ccx, ccy - 9); c.lineTo(ccx, ccy - 3); c.moveTo(ccx, ccy + 3); c.lineTo(ccx, ccy + 9)
  c.stroke()
  if (s.showHud) {
    let last: number | undefined
    for (const n of L.nodes) if (n.kind === 'note' && n.node.updated !== undefined && (last === undefined || n.node.updated > last)) last = n.node.updated
    const lines = s.words.hud(k, L.notes, (s.showContent ? s.model.contentEdges.length : 0) + s.model.relationEdges.length, hoursSince(s.now, last))
    c.font = font(10.5, 400, s.mono); c.textAlign = 'right'; c.textBaseline = 'top'
    c.fillStyle = rgba(pal.muted, 0.85)
    lines.forEach((t, i) => c.fillText(t, W - 18, 52 + i * 15))
    c.textAlign = 'left'
  }
  return recent
}

/** A ripple fired on a note (fireWave): when it started (ms). */
export interface Wave { id: string; t0: number }
export const WAVE_MS = 1600

/**
 * The animated layer, over the fixed one: `ambient` (not at the 'still' pace) a dotted arc going
 * slowly round the outer ring and a ripple from each note edited today; always, the waves.
 */
export function drawAnimated(c: CanvasRenderingContext2D, s: DrawState, recent: readonly Recent[], waves: readonly Wave[], now: number, ambient: boolean) {
  const { layout: L, cam, pal } = s
  const k = cam.k
  if (ambient) {
    const cx = L.core.x * k + cam.x, cy = L.core.y * k + cam.y
    const a = (now / 7000) * TAU, R = (L.maxR + 20) * k
    c.strokeStyle = rgba(pal.accent, 0.42); c.lineWidth = 1
    c.setLineDash([1, 5]); c.beginPath(); c.arc(cx, cy, R, a, a + 0.9); c.stroke(); c.setLineDash([])
    c.fillStyle = rgba(pal.accent, 0.85)
    c.fillRect(cx + Math.cos(a + 0.9) * R - 1.5, cy + Math.sin(a + 0.9) * R - 1.5, 3, 3)
    for (const r of recent) {
      const p = (now / 1600 + r.x * 0.013) % 1
      c.beginPath(); c.arc(r.x, r.y, r.r + 2.5 + p * 9, 0, TAU)
      c.strokeStyle = rgba(pal.accent, 0.55 * (1 - p)); c.stroke()
    }
  }
  for (const w of waves) {
    const n = L.byId.get(w.id)
    if (!n) continue
    const x = n.x * k + cam.x, y = n.y * k + cam.y, r0 = drawnRadius(n, k)
    const cc = pal.color(n.node.colorVar)
    for (let j = 0; j < 2; j++) {
      const p = (now - w.t0 - j * 260) / WAVE_MS
      if (p <= 0 || p >= 1) continue
      const e = 1 - Math.pow(1 - p, 2)
      c.beginPath(); c.arc(x, y, r0 + 3 + e * 26, 0, TAU)
      c.lineWidth = 1.2; c.strokeStyle = rgba(cc, 0.75 * (1 - p)); c.stroke()
    }
  }
}
