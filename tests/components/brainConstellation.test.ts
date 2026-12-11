import { describe, it, expect } from 'vitest'
import { buildConstellation, graphKey, refreshConstellation } from '../../src/components/Brain/useForceLayout'
import { ageAgo, ageStamp } from '../../src/components/Brain/brainCanvasDraw'
import type { BrainGraphModel, BrainNode } from '../../src/components/Brain/useBrainGraph'
import { brain as esBrain } from '../../src/i18n/es/brain'
import { brain as enBrain } from '../../src/i18n/en/brain'

// The 2D brain's layout ("A · Constelación"): computed before painting, deterministic, anchored by
// group round the core, and stable across models with the same graph.

function vault(extra = 0): BrainGraphModel {
  const nodes: BrainNode[] = []
  const structureEdges: BrainGraphModel['structureEdges'] = []
  const group = (id: string, centered = false) => {
    nodes.push({ id: `g:${id}`, kind: 'group', label: id, colorVar: '--accent', refId: id, ...(centered ? { centered } : {}) })
  }
  const note = (id: string, g?: string) => {
    nodes.push({ id: `n:${id}`, kind: 'note', label: id, colorVar: '--accent', refId: id, noteId: id, groupId: g ? `g:${g}` : undefined, updated: 1000, textLength: 600 })
    if (g) structureEdges.push({ source: `g:${g}`, target: `n:${id}` })
  }
  group('ai', true); note('me', 'ai')
  for (const g of ['work', 'home', 'study']) { group(g); for (let i = 0; i < 6; i++) note(`${g}${i}`, g) }
  note('inbox'); note('loose')
  for (let i = 0; i < extra; i++) note(`work-new${i}`, 'work')
  return { nodes, structureEdges, contentEdges: [{ source: 'n:work0', target: 'n:home0', score: 0.6 }], relationEdges: [] }
}

describe('buildConstellation', () => {
  it('is deterministic', () => {
    const a = buildConstellation(vault()), b = buildConstellation(vault())
    expect(a.nodes.map((n) => [n.x, n.y])).toEqual(b.nodes.map((n) => [n.x, n.y]))
  })

  it('puts the AI profile group at the core and the other groups round it', () => {
    const L = buildConstellation(vault())
    const hub = L.byId.get('g:ai')!
    expect(L.core).toEqual({ x: hub.x, y: hub.y })
    for (const g of ['work', 'home', 'study']) {
      const n = L.byId.get(`g:${g}`)!
      expect(Math.hypot(n.x - L.core.x, n.y - L.core.y), g).toBeGreaterThan(40)
    }
  })

  it('counts each group and the ungrouped notes, with their latest edit', () => {
    const L = buildConstellation(vault())
    const work = L.groups.find((g) => g.id === 'g:work')!
    expect(work.notes).toBe(6)
    expect(work.lastUpdated).toBe(1000)
    expect(L.loose.notes).toBe(2)
    expect(L.notes).toBe(1 + 18 + 2)
    expect(L.dust.length).toBeGreaterThan(0)
  })

  it('keeps every position when only the data changes', () => {
    const L = buildConstellation(vault())
    const m = vault()
    m.nodes[1] = { ...m.nodes[1], label: 'renamed' }
    expect(graphKey(m)).toBe(L.key)
    const R = refreshConstellation(m, L)
    expect(R.nodes.map((n) => [n.x, n.y])).toEqual(L.nodes.map((n) => [n.x, n.y]))
    expect(R.byId.get(m.nodes[1].id)!.node.label).toBe('renamed')
  })

  const moved = (from: ReturnType<typeof buildConstellation>, to: ReturnType<typeof buildConstellation>, skip = new Set<string>()) =>
    from.nodes.filter((n) => !skip.has(n.id) && to.byId.has(n.id))
      .filter((n) => { const m = to.byId.get(n.id)!; return m.x !== n.x || m.y !== n.y })
      .map((n) => n.id)

  it('moves only the new note when one is added, and lays it by its group', () => {
    const L = buildConstellation(vault())
    const M = buildConstellation(vault(1), L)
    expect(moved(L, M)).toEqual([])
    const added = M.byId.get('n:work-new0')!, hub = M.byId.get('g:work')!
    expect(Math.hypot(added.x - hub.x, added.y - hub.y)).toBeLessThan(80)
    // Its neighbours' dust stays too: each grain is seeded by its own node.
    for (const b of L.dust) {
      const same = M.dust.find((d) => d.group === b.group && d.alpha === b.alpha)!
      expect(Array.from(same.pts.slice(0, b.pts.length))).toEqual(Array.from(b.pts))
    }
  })

  it('moves nothing when a note or an edge goes', () => {
    const L = buildConstellation(vault(1))
    const m = vault()
    m.contentEdges = []
    const M = buildConstellation(m, L)
    expect(M.key).not.toBe(L.key)
    expect(moved(L, M)).toEqual([])
  })

  it('keeps the old groups where they were when a group is added', () => {
    const L = buildConstellation(vault())
    const m = vault()
    m.nodes.push({ id: 'g:trip', kind: 'group', label: 'trip', colorVar: '--accent', refId: 'trip' })
    for (let i = 0; i < 3; i++) {
      m.nodes.push({ id: `n:trip${i}`, kind: 'note', label: `trip${i}`, colorVar: '--accent', refId: `trip${i}`, noteId: `trip${i}`, groupId: 'g:trip' })
      m.structureEdges.push({ source: 'g:trip', target: `n:trip${i}` })
    }
    const M = buildConstellation(m, L)
    expect(moved(L, M)).toEqual([])
    expect(M.groups.find((g) => g.id === 'g:trip')!.notes).toBe(3)
  })

  // How far a point is from the nearest hub of a group other than `but` (the AI profile's, at the
  // core, aside).
  const nearestHub = (L: ReturnType<typeof buildConstellation>, x: number, y: number, but?: string) =>
    Math.min(...L.groups.filter((g) => g.id !== but && g.id !== 'g:ai').map((g) => Math.hypot(g.hub.x - x, g.hub.y - y)))
  const centroid = (L: ReturnType<typeof buildConstellation>, ids: string[]) => {
    const pts = ids.map((id) => L.byId.get(id)!)
    return [pts.reduce((a, p) => a + p.x, 0) / pts.length, pts.reduce((a, p) => a + p.y, 0) / pts.length] as const
  }
  const withoutLoose = (m: BrainGraphModel): BrainGraphModel => ({ ...m, nodes: m.nodes.filter((n) => n.kind !== 'note' || n.groupId) })

  it('puts a new group, even the biggest, in a place of its own', () => {
    const L = buildConstellation(vault())
    const m = vault()
    m.nodes.push({ id: 'g:trip', kind: 'group', label: 'trip', colorVar: '--accent', refId: 'trip' })
    const trip: string[] = []
    for (let i = 0; i < 12; i++) {
      trip.push(`n:trip${i}`)
      m.nodes.push({ id: `n:trip${i}`, kind: 'note', label: `trip${i}`, colorVar: '--accent', refId: `trip${i}`, noteId: `trip${i}`, groupId: 'g:trip' })
      m.structureEdges.push({ source: 'g:trip', target: `n:trip${i}` })
    }
    const M = buildConstellation(m, L)
    const hub = M.byId.get('g:trip')!
    expect(nearestHub(M, hub.x, hub.y, 'g:trip')).toBeGreaterThan(60)
    for (const id of trip) {
      const n = M.byId.get(id)!
      expect(Math.hypot(n.x - hub.x, n.y - hub.y), id).toBeLessThan(nearestHub(M, n.x, n.y, 'g:trip'))
    }
  })

  it('puts the first ungrouped notes in a place of their own', () => {
    const L = buildConstellation(withoutLoose(vault()))
    const M = buildConstellation(vault(), L)
    const [x, y] = centroid(M, ['n:inbox', 'n:loose'])
    expect(nearestHub(M, x, y)).toBeGreaterThan(60)
  })

  it('gives the notes of a deleted group a place of their own, as ungrouped', () => {
    const L = buildConstellation(withoutLoose(vault()))
    const m = withoutLoose(vault())
    const work = m.nodes.filter((n) => n.groupId === 'g:work').map((n) => n.id)
    m.nodes = m.nodes.filter((n) => n.id !== 'g:work').map((n) => n.groupId === 'g:work' ? { ...n, groupId: undefined } : n)
    m.structureEdges = m.structureEdges.filter((e) => e.source !== 'g:work')
    const M = buildConstellation(m, L)
    const [x, y] = centroid(M, work)
    expect(nearestHub(M, x, y)).toBeGreaterThan(60)
  })

  it('lays out from scratch over an empty previous layout', () => {
    const empty = buildConstellation({ nodes: [], structureEdges: [], contentEdges: [], relationEdges: [] })
    const M = buildConstellation(vault(), empty)
    expect(M.nodes.map((n) => [n.x, n.y])).toEqual(buildConstellation(vault()).nodes.map((n) => [n.x, n.y]))
  })

  it('lays a note moved to another group again, by its new group', () => {
    const L = buildConstellation(vault())
    const m = vault()
    const i = m.nodes.findIndex((n) => n.id === 'n:work0')
    m.nodes[i] = { ...m.nodes[i], groupId: 'g:home' }
    m.structureEdges = m.structureEdges.map((e) => e.target === 'n:work0' ? { source: 'g:home', target: 'n:work0' } : e)
    const M = buildConstellation(m, L)
    expect(moved(L, M)).toEqual(['n:work0'])
    const note = M.byId.get('n:work0')!, home = M.byId.get('g:home')!
    expect(Math.hypot(note.x - home.x, note.y - home.y)).toBeLessThan(80)
  })
})

describe('the age of an edit', () => {
  const w = {
    age: { now: 'now', hours: '{n}h', days: '{n}d', months: '{n} mo' },
    ago: { minutes: 'a few minutes ago', hours: '{n} h ago', yesterday: 'yesterday', days: '{n} days ago', months: '{n} months ago' },
  }
  it('says it short in front of a label', () => {
    expect(ageStamp(0.3, w)).toBe('now')
    expect(ageStamp(3.2, w)).toBe('3h')
    expect(ageStamp(50, w)).toBe('2d')
    expect(ageStamp(24 * 90, w)).toBe('3 mo')
  })
  it('says it long in the readout and the tooltip', () => {
    expect(ageAgo(0.5, w)).toBe('a few minutes ago')
    expect(ageAgo(14, w)).toBe('14 h ago')
    expect(ageAgo(30, w)).toBe('yesterday')
    expect(ageAgo(24 * 4, w)).toBe('4 days ago')
    expect(ageAgo(24 * 120, w)).toBe('4 months ago')
  })
  it('months, from 60 days, are always two or more: in plural (the app strings)', () => {
    expect(ageStamp(24 * 70, enBrain.canvas)).toBe('2 mo')
    expect(ageStamp(24 * 90, esBrain.canvas)).toBe('3 meses')
    expect(ageAgo(24 * 70, esBrain.canvas)).toBe('hace 2 meses')
  })
})
