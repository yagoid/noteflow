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

  it('moves the old nodes only a little when a note is added', () => {
    const L = buildConstellation(vault())
    const M = buildConstellation(vault(1), L)
    expect(M.byId.has('n:work-new0')).toBe(true)
    let far = 0
    for (const n of L.nodes) {
      const m = M.byId.get(n.id)!
      far = Math.max(far, Math.hypot(m.x - n.x, m.y - n.y))
    }
    expect(far).toBeLessThan(40)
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
