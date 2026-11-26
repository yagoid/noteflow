// The section merge (electron/sectionMerge.ts), case by case, in the app and in the
// CLI (its generated copy). sectionMergeProps.test.ts checks the same on seeded inputs.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { mergeSectionText as appMerge, DEFAULT_SECTION_CONFLICT_LABELS as L, type SectionConflictLabels } from '../../electron/sectionMerge'
import { CASES, J, T, block, EN, ES } from './lib/sectionCases'
import { ROBOT, WARN, genCase, truthOf } from './lib/sectionModel'
import { genShape } from './lib/sectionShapes'
import { genTwins, twinsText } from './lib/sectionTwins'

const require = createRequire(import.meta.url)
type Merge = (base: string | null, local: string, remote: string, labels?: SectionConflictLabels) => { content: string; conflicts: number }
const cli = require('../../cli/noteflow.js') as { mergeSectionText: Merge }

const SWAPPED: SectionConflictLabels = { local: L.remote, remote: L.local, end: L.end }
const marks = (text: string) => text.split(/\r?\n/).filter((l) => /^>[ \t]*⚠/.test(l))
const idsOf = (text: string) => [...text.matchAll(new RegExp(`${ROBOT}([a-z0-9]{5}):`, 'gu'))].map((m) => m[1])
const words = (text: string) => new Set(text.split(/\r?\n/).filter((l) => !/^>[ \t]*⚠/.test(l)).join('\n').replace(new RegExp(`${ROBOT}\\S+`, 'gu'), '').match(/[\p{L}\p{N}]+/gu) ?? [])

for (const [name, merge] of [['app', appMerge], ['CLI', cli.mergeSectionText]] as Array<[string, Merge]>) {
  describe(`section merge — named cases (${name})`, () => {
    it.each(CASES.map((c) => [c.name, c] as const))('%s', (_n, c) => {
      const m = merge(c.base, c.local, c.remote)
      if (c.ok.length > 0) {
        expect(m.conflicts).toBe(0)
        expect(c.ok).toContain(m.content)
      }
      // The sides swapped: the same text (the labels follow the sides).
      expect(merge(c.base, c.remote, c.local, SWAPPED)).toEqual(m)
      // Final: merged again with either side, nothing moves.
      expect(merge(c.base, m.content, c.remote).content).toBe(m.content)
      expect(merge(c.base, c.local, m.content).content).toBe(m.content)
      // Nothing a side wrote is lost; no id twice; no more than the new conflicts' marks.
      const out = words(m.content)
      const base = words(c.base ?? '')
      for (const side of [c.local, c.remote]) for (const w of words(side)) if (!base.has(w)) expect(out.has(w), w).toBe(true)
      const ids = idsOf(m.content)
      const most = Math.max(...[c.local, c.remote].map((s) => idsOf(s).length))
      expect(ids.length).toBe(Math.max(new Set(ids).size, Math.min(ids.length, most)))
      expect(marks(m.content).length).toBeLessThanOrEqual(Math.max(marks(c.local).length, marks(c.remote).length) + 3 * m.conflicts)
    })

    it('the sides of a case that did not change give the other one, byte for byte', () => {
      const b = 'a\r\n- [ ] x  \r\n\r\n\r\n```\ncode\n'
      expect(merge(b, b, 'other')).toEqual({ content: 'other', conflicts: 0 })
      expect(merge(b, 'other', b)).toEqual({ content: 'other', conflicts: 0 })
      expect(merge('old', b, b)).toEqual({ content: b, conflicts: 0 })
      expect(merge(null, b, b)).toEqual({ content: b, conflicts: 0 })
      expect(merge('', '', b)).toEqual({ content: b, conflicts: 0 })
    })

    it('a text written differently on both sides: only that item, the id and the merged state on its first version', () => {
      const base = J(T('one'), T('two', ' ', 'kkkkk:running'), T('three'))
      const local = J(T('one'), T('two of mine', ' ', 'kkkkk:running'), T('three', 'x'))
      const remote = J(T('one'), T('two, theirs', 'x', 'kkkkk:done'), T('three'))
      const m = merge(base, local, remote)
      expect(m.conflicts).toBe(1)
      expect(m.content).toBe(J(
        T('one'), '',
        `> ${L.local}`, '', T('two of mine', 'x', 'kkkkk:done'), '', `> ${L.remote}`, '', T('two, theirs', 'x'), '', `> ${L.end}`, '',
        T('three', 'x'),
      ))
    })

    it('the versions of a conflict come in one order on every device, each under its own label', () => {
      const [b, x, y] = ['start word', 'zebra one', 'apple two']
      expect(merge(b, x, y).content).toBe(J(`> ${L.remote}`, '', 'apple two', '', `> ${L.local}`, '', 'zebra one', '', `> ${L.end}`))
      expect(merge(b, y, x).content).toBe(J(`> ${L.local}`, '', 'apple two', '', `> ${L.remote}`, '', 'zebra one', '', `> ${L.end}`))
    })

    it('a conflict does not grow: the synced side changes that line again, or an agent moves its task on', () => {
      const base = J(T('one'), T('two', ' ', 'kkkkk:running'))
      const remote = J(T('one'), T('two, theirs', ' ', 'kkkkk:running'))
      const m = merge(base, J(T('one'), T('two of mine', ' ', 'kkkkk:running')), remote)
      expect(marks(m.content)).toHaveLength(3)
      // the state moves on there, the base being the version the block was made from
      const moved = merge(remote, m.content, J(T('one'), T('two, theirs', 'x', 'kkkkk:done')))
      expect(moved.conflicts).toBe(0)
      expect(marks(moved.content)).toHaveLength(3)
      expect(moved.content).toContain('kkkkk:done')
      expect(idsOf(moved.content)).toEqual(['kkkkk'])
      // …or the text does: that version of the block follows
      const edited = merge(remote, m.content, J(T('one'), T('two, theirs and more', ' ', 'kkkkk:running')))
      expect(marks(edited.content)).toHaveLength(3)
      expect(edited.content).toContain('two, theirs and more')
      expect(edited.content).not.toMatch(/two, theirs$/m)
    })

    it('two devices write the same conflict: one block; blocks that differ stay side by side, never one inside the other', () => {
      const same = merge(J('a', 'b', 'c'), J('a', '', ...block(['x'], ['y'], EN), '', 'c'), J('a', '', ...block(['x'], ['y'], ES), '', 'c'))
      expect(marks(same.content)).toHaveLength(3)
      const two = merge(null, J('a', '', ...block(['x one'], ['y one'], EN), '', 'c'), J('a', '', ...block(['z two'], ['w two'], ES), '', 'c'))
      expect(marks(two.content)).toHaveLength(6)
      const order = marks(two.content).map((l) => /End|Fin/.test(l))
      expect(order).toEqual([false, false, true, false, false, true])
    })

    it('no marks inside a table, a code block or a drawing: the two versions, whole, outside', () => {
      const fence = (line: string) => J('```js', 'const z = 0', line, '```')
      const f = merge(fence('a = 1'), fence('a = 2'), fence('a = 3'))
      expect(f.conflicts).toBe(1)
      expect(f.content.split('\n').filter((l) => l.startsWith('```'))).toEqual(['```js', '```', '```js', '```'])
      const table = (cell: string) => J('| a |', '| --- |', `| ${cell} |`)
      const t = merge(table('one'), table('mine'), table('theirs'))
      expect(t.content).toBe(J(`> ${L.local}`, '', table('mine'), '', `> ${L.remote}`, '', table('theirs'), '', `> ${L.end}`))
    })

    it('contiguous paragraphs in conflict are one block, refined to what differs', () => {
      const m = merge(J('head', 'one', 'two', 'tail'), J('head', 'uno', 'dos', 'tail'), J('head', 'eins', 'zwei', 'tail'))
      expect(m).toEqual({ content: J('head', '', `> ${L.remote}`, '', 'eins', 'zwei', '', `> ${L.local}`, '', 'uno', 'dos', '', `> ${L.end}`, '', 'tail'), conflicts: 1 })
    })
  })
}

describe('section merge — limits, written down', () => {
  // Nothing here loses text; each is the best that can be told from three texts.
  it('a task without an id rewritten whole while the other side ticks it: two lines, not a guess', () => {
    // base A / local B / remote [x] A — the same three texts as "deleted A, added B": the tick must not go to B.
    const m = appMerge(T('buy some milk'), T('phone the plumber'), T('buy some milk', 'x'))
    expect(m).toEqual({ content: J(T('buy some milk', 'x'), T('phone the plumber')), conflicts: 0 })
  })

  it('both sides move blocks across each other: the same lines, the order of one of the readings', () => {
    const [a, b, c] = [T('alpha'), T('beta'), T('gamma')]
    const m = appMerge(J(a, b, c), J(b, a, c), J(a, c, b))
    expect(m.conflicts).toBe(0)
    expect(m.content.split('\n').sort()).toEqual([a, b, c].sort())
  })

  it('an agent task dismissed and ticked on one side, rewritten whole on the other: merged again, the old line comes back (no marks)', () => {
    // The 🤖 id is the only thing that says A and B are one task, and the result no longer has it.
    const [base, local, remote] = [T('buy some milk', ' ', 'aaaaa:running'), T('buy some milk', 'x'), T('phone the plumber', ' ', 'aaaaa:running')]
    const m = appMerge(base, local, remote)
    expect(m).toEqual({ content: T('phone the plumber', 'x'), conflicts: 0 })
    expect(appMerge(base, m.content, remote).content).toBe(m.content)
    expect(appMerge(base, local, m.content)).toEqual({ content: J(T('buy some milk', 'x'), T('phone the plumber', 'x')), conflicts: 0 })
  })

  it('a conflict inside a kanban board makes it plain text until it is resolved', () => {
    const board = (text: string) => J('<!-- kanban -->', '- Todo', `  - [ ] ${text}`, '<!-- /kanban -->')
    const m = appMerge(board('write the report'), board('write the short report today'), board('write the long report tomorrow'))
    expect(m.conflicts).toBe(1)
    expect(m.content.startsWith('<!-- kanban -->\n- Todo\n')).toBe(true)
  })
})

describe('section merge — cost', () => {
  const lines = Array.from({ length: 3000 }, (_, i) => (i % 7 === 0 ? `Loose text number ${i}` : T(`task number ${i} of the list`, ' ', i % 5 === 0 ? `k${String(i).padStart(4, '0')}:queued` : '')))
  const base = lines.join('\n')
  const time = (b: string | null, l: string, r: string) => {
    let best = Infinity
    let m = appMerge(b, l, r)
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now()
      m = appMerge(b, l, r)
      best = Math.min(best, performance.now() - t0)
    }
    return { best, m }
  }
  // Measured ~100 ms and ~300 ms; the limits leave room for a busy machine (60 ms and 1 s are the targets).
  it('3000 lines with few changes', () => {
    const l = lines.map((x, i) => (i % 97 === 10 ? x.replace('- [ ]', '- [x]') : x))
    l.push(l.splice(500, 1)[0])
    const r = lines.map((x, i) => (i % 89 === 11 ? `${x} touched` : x))
    r.splice(1200, 0, T('new there'))
    // Against a reference measured in the same moment (a sort, ~50 ms on a calm machine, where this merge takes
    // ~80): a machine busy with other work slows both. The limit never drops below the 300 ms of a calm run.
    const reference = () => {
      let fastest = Infinity
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now()
        Array.from({ length: 200_000 }, (_, k) => `x${(k * 7919) % 200_000}`).sort()
        fastest = Math.min(fastest, performance.now() - t0)
      }
      return fastest
    }
    const before = reference()
    const { best, m } = time(base, l.join('\n'), r.join('\n'))
    const ref = Math.min(before, reference())
    expect(m.conflicts).toBe(0)
    expect(best, `merge ${best.toFixed(0)} ms, reference ${ref.toFixed(0)} ms`).toBeLessThan(Math.max(300, 6 * ref))
  })

  // How it grows, not how fast it is: both sizes are measured in the same process, taking turns, so a
  // machine busy with other work slows both alike. Linear (n log n) work makes 6000 lines cost about twice
  // 3000; one pass that is quadratic in the lines — an indexOf per line — makes it about four times.
  it('twice the lines, about twice the time (no quadratic pass)', () => {
    const sides = (n: number) => {
      const rows = Array.from({ length: n }, (_, i) => (i % 7 === 0 ? `Loose text number ${i}` : T(`task number ${i} of the list`, ' ', i % 5 === 0 ? `k${String(i).padStart(5, '0')}:queued` : '')))
      const l = rows.map((x, i) => (i % 97 === 10 ? x.replace('- [ ]', '- [x]') : x))
      for (let at = 500; at < n; at += 1500) l.push(l.splice(at, 1)[0])
      const r = rows.map((x, i) => (i % 89 === 11 ? `${x} touched` : x))
      for (let at = 1200; at < n; at += 1500) r.splice(at, 0, T(`new there ${at}`))
      return [rows.join('\n'), l.join('\n'), r.join('\n')] as const
    }
    const inputs = new Map([3000, 6000].map((n) => [n, sides(n)]))
    for (const [b, l, r] of inputs.values()) expect(appMerge(b, l, r).conflicts).toBe(0) // (and warm)
    // The best of 6 runs of each size (noise only ever adds time), and up to three such measurements:
    // a machine busy for a moment does not make a red, a pass that is really quadratic is red every time.
    const measure = () => {
      const best = new Map([[3000, Infinity], [6000, Infinity]])
      for (let round = 0; round < 6; round++) {
        for (const [n, [b, l, r]] of inputs) {
          const t0 = performance.now()
          appMerge(b, l, r)
          best.set(n, Math.min(best.get(n) as number, performance.now() - t0))
        }
      }
      return { small: best.get(3000) as number, large: best.get(6000) as number }
    }
    const seen: string[] = []
    let ratio = Infinity
    for (let attempt = 0; attempt < 3 && ratio >= 3; attempt++) {
      const { small, large } = measure()
      ratio = Math.min(ratio, large / small)
      seen.push(`3000 lines ${small.toFixed(0)} ms, 6000 lines ${large.toFixed(0)} ms`)
    }
    expect(ratio, seen.join('; ')).toBeLessThan(3)
  }, 120_000)

  it('3000 lines, all of them changed on both sides', () => {
    const all = [
      time(base, lines.map((x) => x.replace('[ ]', '[x]')).join('\n'), lines.map((x) => `${x} more`).join('\n')),
      time(base, lines.map((_, i) => T(`thing a${i} b${i} c${i}`)).join('\n'), lines.map((_, i) => T(`other x${i} y${i}`)).join('\n')),
      time(base, [...lines].reverse().join('\n'), lines.map((x) => x.replace('[ ]', '[x]')).join('\n')),
      time(null, lines.map((_, i) => `a${i}`).join('\n'), lines.map((_, i) => `b${i}`).join('\n')),
    ]
    for (const { best } of all) expect(best).toBeLessThan(3000)
  }, 60_000)
})

describe('vectors for the phone (tests/sync/vectors/section-merge.json)', () => {
  // SECTION_VECTORS=write regenerates the file after a deliberate change of the merge.
  const FILE = path.join(__dirname, 'vectors', 'section-merge.json')
  const LABELS: SectionConflictLabels = { local: `${WARN}️ Sync conflict (2026-11-25 10:00) — version from A:`, remote: `${WARN}️ Sync conflict — version already synced:`, end: `${WARN}️ End of sync conflict` }
  interface Vector { name: string; base: string | null; local: string; remote: string; content: string; conflicts: number }
  const inputs = [
    ...CASES.map((c) => ({ name: c.name, base: c.base, local: c.local, remote: c.remote })),
    ...Array.from({ length: 120 }, (_, i) => 5_000_001 + i).flatMap((seed) => {
      const t = truthOf(genCase(seed))
      return [{ name: `checklist ${seed}`, base: t.base, local: t.local, remote: t.remote }, ...(seed % 4 === 0 ? [{ name: `checklist ${seed}, no base`, base: null, local: t.local, remote: t.remote }] : [])]
    }),
    ...Array.from({ length: 120 }, (_, i) => 5_100_001 + i).map((seed) => {
      const t = genShape(seed)
      return { name: `shapes ${seed}`, base: t.base as string | null, local: t.local, remote: t.remote }
    }),
    ...Array.from({ length: 60 }, (_, i) => 5_200_001 + i).flatMap((seed) => {
      const t = genTwins(seed)
      const [base, local, remote] = [t.base, t.local, t.remote].map(twinsText)
      return [{ name: `one text ${seed}`, base: base as string | null, local, remote }, ...(seed % 4 === 0 ? [{ name: `one text ${seed}, no base`, base: null, local, remote }] : [])]
    }),
  ]

  it('app and CLI give what the file says', () => {
    if (process.env.SECTION_VECTORS === 'write') {
      const vectors: Vector[] = inputs.map((c) => ({ ...c, ...appMerge(c.base, c.local, c.remote, LABELS) }))
      fs.mkdirSync(path.dirname(FILE), { recursive: true })
      fs.writeFileSync(FILE, `${JSON.stringify({ labels: LABELS, vectors }, null, 1)}\n`)
    }
    const { labels, vectors } = JSON.parse(fs.readFileSync(FILE, 'utf8')) as { labels: SectionConflictLabels; vectors: Vector[] }
    expect(vectors.map((v) => v.name)).toEqual(inputs.map((c) => c.name))
    for (const v of vectors) {
      for (const merge of [appMerge, cli.mergeSectionText]) {
        expect(merge(v.base, v.local, v.remote, labels), v.name).toEqual({ content: v.content, conflicts: v.conflicts })
      }
    }
  })
})
