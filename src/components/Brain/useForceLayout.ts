import { useState } from 'react'
import {
  forceSimulation, forceLink, forceManyBody, forceX, forceY, forceCollide,
  type SimulationNodeDatum, type SimulationLinkDatum,
} from 'd3-force'
import type { BrainGraphModel, BrainNode, BrainNodeKind } from './useBrainGraph'

// The layout of the 2D brain (BrainCanvas): the "A · Constelación" of the prototype. A d3-force
// simulation run to rest BEFORE the first paint (a few hundred ticks, its timer never started),
// so nothing drifts when the view opens and nothing is simulated while the user looks. Each group
// is anchored on an ellipse round the centre (the AI profile group, `centered`, at the centre
// itself; the ungrouped notes in a slot of their own), its notes held near the anchor by
// forceX/forceY. A model with the same nodes and edges keeps the layout as it was (only the
// nodes' data — label, last edit, size — is refreshed); in a changed one only what is new (or
// moved to another group or parent) is simulated, the rest pinned where the user saw it.

export interface Box { x0: number; y0: number; x1: number; y1: number }

export interface LayoutNode extends SimulationNodeDatum {
  id: string
  node: BrainNode
  kind: BrainNodeKind
  /** Radius in world units (the drawing scales it with the zoom, within limits). */
  r: number
  x: number
  y: number
  /** The anchor of its group (where forceX/forceY pull it). */
  ax: number
  ay: number
  /** Index of its group in ConstellationLayout.groups; -1 when ungrouped. */
  group: number
  /** Its parent's node id (structure edge), if any: a node that changes parent is laid out again. */
  parent?: string
}

export interface LayoutGroup {
  /** The group's node id (`g:<id>`). */
  id: string
  node: BrainNode
  hub: LayoutNode
  /** The box round its members (world units), for the callout. */
  box: Box
  /** Its notes (not sections, folders or itself). */
  notes: number
  /** Its latest edit (ms), if any note says. */
  lastUpdated?: number
  /** Ids of every node of the group, itself included. */
  members: Set<string>
}

/** A batch of dust grains of one group (-1: ungrouped) at one opacity level: x, y pairs. */
export interface DustBatch { group: number; alpha: number; pts: Float32Array }

export interface ConstellationLayout {
  /** Identity of the graph laid out: same nodes and edges ⇒ same key. */
  key: string
  nodes: LayoutNode[]
  byId: Map<string, LayoutNode>
  groups: LayoutGroup[]
  /** The ungrouped notes: how many and their latest edit. */
  loose: { notes: number; lastUpdated?: number; members: Set<string> }
  /** Every note node (`n:`). */
  notes: number
  core: { x: number; y: number }
  /** Farthest node from the core. */
  maxR: number
  dust: DustBatch[]
  bounds: Box
}

const RADIUS: Record<BrainNodeKind, number> = { group: 9, folder: 5.5, note: 4.2, section: 1.9 }
const DUST_LEVELS = 4

/** The prototype's seeded generator (Park–Miller): same graph, same picture. */
export function seededRandom(seed: number): () => number {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/** A rough word count from a length in characters (for the dust and the size of a note). */
export const wordsOf = (chars: number | undefined) => (chars ?? 0) / 6

export function boxOf(pts: Iterable<{ x: number; y: number; r?: number }>, pad: number): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of pts) {
    const r = p.r ?? 0
    if (p.x - r < x0) x0 = p.x - r
    if (p.y - r < y0) y0 = p.y - r
    if (p.x + r > x1) x1 = p.x + r
    if (p.y + r > y1) y1 = p.y + r
  }
  if (!Number.isFinite(x0)) return { x0: -pad, y0: -pad, x1: pad, y1: pad }
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad }
}

/** Same nodes and edges ⇒ same string (the content edges' scores do not move a node enough to count). */
export function graphKey(model: BrainGraphModel): string {
  const parts: string[] = []
  for (const n of model.nodes) parts.push(n.id)
  parts.push('#')
  for (const e of model.structureEdges) parts.push(`${e.source}>${e.target}`)
  parts.push('#')
  for (const e of model.contentEdges) parts.push(`${e.source}~${e.target}`)
  parts.push('#')
  for (const e of model.relationEdges) parts.push(`${e.source}=${e.target}`)
  return parts.join('|')
}

type Link = SimulationLinkDatum<LayoutNode> & { score?: number }
const endKind = (end: Link['source']) => (end as LayoutNode).kind

/** The middle of the widest gap between some angles (radians); the top when there are none. */
function widestGap(angles: number[]): number {
  if (!angles.length) return -Math.PI / 2
  const a = angles.map((t) => ((t % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)).sort((x, y) => x - y)
  let best = 0, at = 0
  a.forEach((t, i) => {
    const gap = (i + 1 < a.length ? a[i + 1] : a[0] + Math.PI * 2) - t
    if (gap > best) { best = gap; at = t + gap / 2 }
  })
  return at
}

/** A stable 32-bit hash of a string (FNV-1a): seeds what belongs to one node only. */
function hashOf(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * Lays the model out (pure: no DOM). `seed`, when given, keeps every node it already had where it
 * was (pinned, its group's anchor too) and settles only the new ones — and those that changed
 * group or parent — from beside their parent, so adding a note does not reshuffle the picture.
 */
export function buildConstellation(model: BrainGraphModel, seed?: ConstellationLayout | null): ConstellationLayout {
  // An empty previous layout (the first model before the notes load) lays out from scratch.
  const prev = seed?.nodes.length ? seed : null
  const key = graphKey(model)
  const groupNodes = model.nodes.filter((n) => n.kind === 'group')
  const size = new Map<string, number>()
  for (const n of model.nodes) {
    const g = n.kind === 'group' ? n.id : n.groupId
    if (g) size.set(g, (size.get(g) ?? 0) + 1)
  }
  const hasLoose = model.nodes.some((n) => n.kind === 'note' && !n.groupId)
  const bySize = [...groupNodes].sort((a, b) => (size.get(b.id) ?? 0) - (size.get(a.id) ?? 0))
  const center = bySize.find((g) => g.centered)
  const others = bySize.filter((g) => g !== center)
  const slots = Math.max(1, others.length + (hasLoose ? 1 : 0))
  const ring = 9 * Math.sqrt(model.nodes.length) + 55
  const anchorAt = (i: number) => {
    const a = -Math.PI / 2 + ((i + 0.5) * Math.PI * 2) / slots
    return { x: Math.cos(a) * ring * 1.45, y: Math.sin(a) * ring * 0.78 }
  }
  const anchors = new Map<string | null, { x: number; y: number }>()
  others.forEach((g, i) => anchors.set(g.id, anchorAt(i)))
  anchors.set(null, anchorAt(others.length))
  if (center) anchors.set(center.id, { x: 0, y: 0 })
  if (prev) {
    // A group already laid out keeps its anchor: the ring and the order by size change with the
    // count, and a new note pulled to the recomputed one would drift off its group. A new group
    // (or the first ungrouped notes) goes to the widest free angle among the anchors in use, not
    // to its recomputed slot, which may lie on an old group's.
    const kept = new Map<string | null, { x: number; y: number }>()
    for (const p of prev.nodes) kept.set(p.kind === 'group' ? p.id : p.node.groupId ?? null, { x: p.ax, y: p.ay })
    const keys: Array<string | null> = [...others.map((g) => g.id), ...(hasLoose ? [null] : [])]
    const taken: number[] = []
    let r = ring
    for (const k of keys) {
      const a = kept.get(k)
      if (!a) continue
      anchors.set(k, a)
      taken.push(Math.atan2(a.y / 0.78, a.x / 1.45))
      r = Math.max(r, Math.hypot(a.x / 1.45, a.y / 0.78))
    }
    for (const k of keys) {
      if (kept.has(k)) continue
      const t = widestGap(taken)
      anchors.set(k, { x: Math.cos(t) * r * 1.45, y: Math.sin(t) * r * 0.78 })
      taken.push(t)
    }
  }

  const groupIndex = new Map(groupNodes.map((g, i) => [g.id, i]))
  const parentOf = new Map<string, string>()
  for (const e of model.structureEdges) parentOf.set(e.target, e.source)

  const sectionCount = new Map<string, number>()
  for (const n of model.nodes) if (n.kind === 'section') { const p = parentOf.get(n.id); if (p) sectionCount.set(p, (sectionCount.get(p) ?? 0) + 1) }

  const rnd = seededRandom(3)
  const nodes: LayoutNode[] = []
  const byId = new Map<string, LayoutNode>()
  // Seeded from a previous layout: the nodes to lay out again (new, or moved to another group or
  // parent). The rest stay pinned where they were.
  const free = new Set<string>()
  for (const n of model.nodes) {
    const gid = n.kind === 'group' ? n.id : n.groupId ?? null
    const a = anchors.get(gid) ?? { x: 0, y: 0 }
    const jx = (rnd() - 0.5) * 60, jy = (rnd() - 0.5) * 60
    const parentId = parentOf.get(n.id)
    const old = prev?.byId.get(n.id)
    const was = old && old.node.groupId === n.groupId && old.parent === parentId ? old : undefined
    const ln: LayoutNode = {
      id: n.id, node: n, kind: n.kind, r: RADIUS[n.kind], ax: a.x, ay: a.y,
      group: gid ? groupIndex.get(gid) ?? -1 : -1, parent: parentId,
      x: was ? was.x : a.x + jx, y: was ? was.y : a.y + jy,
    }
    if (prev && !was) {
      free.add(n.id)
      // New (or moved) in a laid-out graph: next to its parent, if that one was already placed.
      const parent = prev.byId.get(parentId ?? '')
      if (parent) { ln.x = parent.x + jx * 0.3; ln.y = parent.y + jy * 0.3 }
    }
    nodes.push(ln)
    byId.set(n.id, ln)
  }

  // Sections are not simulated (they are as many as the notes, and the simulation's cost grows
  // with the nodes): each hangs round its note afterwards. A relation to a section pulls its note.
  const simNodes = nodes.filter((n) => n.kind !== 'section')
  if (!prev || simNodes.some((n) => free.has(n.id))) {
    const simId = (id: string) => {
      const n = byId.get(id)
      if (!n) return null
      return n.kind === 'section' ? (parentOf.get(id) ?? null) : id
    }
    const structure: Link[] = model.structureEdges
      .filter((e) => byId.get(e.target)?.kind !== 'section' && byId.has(e.source) && byId.has(e.target))
      .map((e) => ({ source: e.source, target: e.target }))
    const content: Link[] = []
    for (const e of [...model.contentEdges, ...model.relationEdges.map((r) => ({ ...r, score: 0.8 }))]) {
      const a = simId(e.source), b = simId(e.target)
      if (a && b && a !== b && byId.has(a) && byId.has(b)) content.push({ source: a, target: b, score: e.score })
    }
    const sim = forceSimulation<LayoutNode>(simNodes)
      .force('link', forceLink<LayoutNode, Link>(structure).id((d) => d.id)
        .distance((l) => endKind(l.source) === 'group' ? (endKind(l.target) === 'folder' ? 30 : 36) : 22)
        .strength(0.9))
      .force('content', forceLink<LayoutNode, Link>(content).id((d) => d.id)
        .distance(80).strength((l) => 0.012 + 0.05 * (l.score ?? 0)))
      .force('charge', forceManyBody<LayoutNode>()
        .strength((d) => d.kind === 'group' ? -110 : -26).distanceMax(240).theta(1.2))
      .force('x', forceX<LayoutNode>((d) => d.ax).strength((d) => d.kind === 'group' ? 0.3 : d.node.groupId ? 0.05 : 0.14))
      .force('y', forceY<LayoutNode>((d) => d.ay).strength((d) => d.kind === 'group' ? 0.3 : d.node.groupId ? 0.05 : 0.14))
      // A note with sections takes their room too.
      .force('collide', forceCollide<LayoutNode>((d) => d.r + 3.4 + (sectionCount.get(d.id) ? 8 : 0)))
      .stop()
    // From scratch: to rest (alpha down to ~0.001). Seeded from a previous layout: a short settle
    // from a lower heat, with every node already laid out pinned (it still pushes and pulls the
    // new ones; d3 only keeps it from moving).
    let ticks = simNodes.length > 250 ? 240 : 320
    if (prev) {
      for (const n of simNodes) if (!free.has(n.id)) { n.fx = n.x; n.fy = n.y }
      sim.alpha(0.3); ticks = Math.round(ticks * 0.4)
    }
    sim.alphaDecay(1 - Math.pow(0.001, 1 / ticks))
    for (let i = 0; i < ticks; i++) sim.tick()
    for (const n of simNodes) { n.vx = 0; n.vy = 0; n.fx = undefined; n.fy = undefined }
  }
  // The fans: all from scratch; seeded, only those of a note that moved or that has a new section
  // (the others would come out the same).
  if (!prev || free.size > 0) placeSections(nodes, byId, parentOf, prev ? free : null)

  return finish(key, nodes, byId, groupNodes, center?.id ?? null)
}

/**
 * Each note's sections on a short fan round it, pointing away from the note's own parent (its
 * group or folder): where the simulation's short links left them in the prototype.
 */
function placeSections(
  nodes: LayoutNode[], byId: Map<string, LayoutNode>, parentOf: Map<string, string>, only: Set<string> | null,
) {
  const byNote = new Map<string, LayoutNode[]>()
  for (const n of nodes) {
    if (n.kind !== 'section') continue
    const p = parentOf.get(n.id)
    if (p) (byNote.get(p) ?? byNote.set(p, []).get(p)!).push(n)
  }
  for (const [noteId, secs] of byNote) {
    if (only && !only.has(noteId) && !secs.some((s) => only.has(s.id))) continue
    const note = byId.get(noteId)
    if (!note) continue
    const up = byId.get(parentOf.get(noteId) ?? '')
    const away = up ? Math.atan2(note.y - up.y, note.x - up.x) : Math.atan2(note.y - note.ay, note.x - note.ax)
    const spread = Math.min(Math.PI * 1.4, 0.75 * (secs.length - 1))
    secs.forEach((s, i) => {
      const a = away + (secs.length > 1 ? -spread / 2 + (spread * i) / (secs.length - 1) : 0)
      s.x = note.x + Math.cos(a) * 10
      s.y = note.y + Math.sin(a) * 10
    })
  }
}

/** Same graph, new data (labels, last edits, sizes): the previous positions, the rest recomputed. */
export function refreshConstellation(model: BrainGraphModel, prev: ConstellationLayout): ConstellationLayout {
  const groupNodes = model.nodes.filter((n) => n.kind === 'group')
  const groupIndex = new Map(groupNodes.map((g, i) => [g.id, i]))
  const nodes: LayoutNode[] = []
  const byId = new Map<string, LayoutNode>()
  for (const n of model.nodes) {
    const was = prev.byId.get(n.id)
    if (!was) return buildConstellation(model, prev)
    const gid = n.kind === 'group' ? n.id : n.groupId ?? null
    const ln: LayoutNode = { ...was, node: n, group: gid ? groupIndex.get(gid) ?? -1 : -1 }
    nodes.push(ln)
    byId.set(n.id, ln)
  }
  return finish(prev.key, nodes, byId, groupNodes, groupNodes.find((g) => g.centered)?.id ?? null, prev.dust)
}

function finish(
  key: string, nodes: LayoutNode[], byId: Map<string, LayoutNode>,
  groupNodes: BrainNode[], centerId: string | null, keepDust?: DustBatch[],
): ConstellationLayout {
  const hub = centerId ? byId.get(centerId) : undefined
  const core = { x: hub?.x ?? 0, y: hub?.y ?? 0 }
  const groups: LayoutGroup[] = []
  const looseMembers = new Set<string>()
  let looseNotes = 0, looseLast: number | undefined
  let notes = 0
  const members = groupNodes.map(() => [] as LayoutNode[])
  const counts = groupNodes.map(() => 0)
  const lasts: Array<number | undefined> = groupNodes.map(() => undefined)
  for (const n of nodes) {
    if (n.kind === 'note') notes++
    if (n.group < 0) {
      if (n.kind === 'note') {
        looseNotes++
        looseMembers.add(n.id)
        if (n.node.updated !== undefined && (looseLast === undefined || n.node.updated > looseLast)) looseLast = n.node.updated
      }
      continue
    }
    members[n.group].push(n)
    if (n.kind === 'note') {
      counts[n.group]++
      const u = n.node.updated
      if (u !== undefined && (lasts[n.group] === undefined || u > (lasts[n.group] as number))) lasts[n.group] = u
    }
  }
  groupNodes.forEach((g, i) => {
    const h = byId.get(g.id)
    if (!h) return
    groups.push({
      id: g.id, node: g, hub: h, box: boxOf(members[i], 14), notes: counts[i], lastUpdated: lasts[i],
      members: new Set(members[i].map((m) => m.id)),
    })
  })
  let maxR = 0
  for (const n of nodes) maxR = Math.max(maxR, Math.hypot(n.x - core.x, n.y - core.y))
  return {
    key, nodes, byId, groups,
    loose: { notes: looseNotes, lastUpdated: looseLast, members: looseMembers },
    notes, core, maxR,
    dust: keepDust ?? buildDust(nodes, notes),
    bounds: boxOf(nodes, 46),
  }
}

/**
 * The dust: a few grains round each node (more round groups and folders, and round a note the
 * more is written in it), batched by group and by one of a few opacity levels so the drawing sets
 * a colour once per batch. Each node's grains are seeded by its id, so a node that stays put keeps
 * them when others come or go.
 */
function buildDust(nodes: LayoutNode[], notes: number): DustBatch[] {
  const scale = notes > 200 ? 0.5 : 1
  const batches = new Map<string, { group: number; level: number; pts: number[] }>()
  for (const n of nodes) {
    const rd = seededRandom(hashOf(n.id))
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rd() * 0.999)) * Math.cos(Math.PI * 2 * rd())
    const count = Math.round((n.kind === 'group' ? 40 : n.kind === 'folder' ? 22
      : n.kind === 'note' ? 10 + Math.round(Math.sqrt(wordsOf(n.node.textLength)) / 3.5) : 3) * scale)
    for (let i = 0; i < count; i++) {
      const x = n.x + gauss() * 13, y = n.y + gauss() * 13
      const level = Math.min(DUST_LEVELS - 1, Math.floor(rd() * DUST_LEVELS))
      const k = `${n.group}:${level}`
      let b = batches.get(k)
      if (!b) { b = { group: n.group, level, pts: [] }; batches.set(k, b) }
      b.pts.push(x, y)
    }
  }
  return [...batches.values()].map((b) => ({
    group: b.group,
    alpha: 0.12 + ((b.level + 0.5) / DUST_LEVELS) * 0.45,
    pts: Float32Array.from(b.pts),
  }))
}

/**
 * The layout of the model, kept across renders: recomputed only when the graph changes (nodes or
 * edges), and then seeded from the previous one.
 */
export function useConstellationLayout(model: BrainGraphModel): ConstellationLayout {
  // The previous layout is derived state (React's "storing information from previous renders"):
  // a new model computes the next one from it during this render.
  const [cur, setCur] = useState(() => ({ model, layout: buildConstellation(model, null) }))
  if (cur.model === model) return cur.layout
  const layout = cur.layout.key === graphKey(model) ? refreshConstellation(model, cur.layout) : buildConstellation(model, cur.layout)
  setCur({ model, layout })
  return layout
}
