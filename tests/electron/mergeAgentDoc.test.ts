// agent.md changed on two devices: merged by its blocks (mergeAgentDoc,
// electron/sectionMerge.ts and its generated copy in the CLI), never as text.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { AGENT_DOC_KEYS, mergeAgentDoc } from '../../electron/sectionMerge'
import { AGENT_META_KEYS, parseAgentDoc, serializeAgentDoc, type AgentBlock } from '../../electron/agentTasks'
import { mulberry32 } from '../sync/lib/sectionModel'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js') as { mergeAgentDoc: typeof mergeAgentDoc }

const [T0, T1, T2] = ['2026-11-01T10:00:00.000Z', '2026-11-01T11:00:00.000Z', '2026-11-01T12:00:00.000Z']
const block = (id: string, meta: Record<string, string> = {}, body = ''): AgentBlock => ({ id, meta: { title: `Task ${id}`, section: 's1', state: 'running', createdAt: T0, lastSignal: T0, ...meta }, body })
const doc = (...blocks: AgentBlock[]) => serializeAgentDoc(blocks)
const A = block('aaaaa')
const B = block('bbbbb')

it('writes the keys in the order of agentTasks.ts', () => {
  expect(AGENT_DOC_KEYS).toEqual(AGENT_META_KEYS)
})

for (const [name, merge] of [['app', mergeAgentDoc], ['CLI', cli.mergeAgentDoc]] as const) {
  const both = (base: string | null, l: string, r: string) => {
    const m = merge(base, l, r)
    expect(merge(base, r, l), 'the sides swapped').toEqual(m)
    expect(merge(base, m.content, r).content, 'merged again with the remote').toBe(m.content)
    expect(merge(base, l, m.content).content, 'merged again with the local').toBe(m.content)
    expect(m.conflicts).toBe(0)
    expect(m.content).not.toContain('⚠')
    return m.content
  }

  describe(`mergeAgentDoc (${name})`, () => {
    it('each agent reports on its own task', () => {
      const l = doc(block('aaaaa', { lastSignal: T1, progress: 'half way' }), B)
      const r = doc(A, block('bbbbb', { lastSignal: T2, state: 'done', finishedAt: T2 }, 'All done.'))
      expect(both(doc(A, B), l, r)).toBe(doc(block('aaaaa', { lastSignal: T1, progress: 'half way' }), block('bbbbb', { lastSignal: T2, state: 'done', finishedAt: T2 }, 'All done.')))
    })

    it('each side queues a task (two `task queue` at once): both blocks, whole', () => {
      const [x, y] = [block('ccccc', { state: 'queued' }, 'one\ntwo'), block('ddddd', { state: 'queued' }, 'one\nthree')]
      expect(both(doc(A), doc(A, x), doc(A, y))).toBe(doc(A, x, y))
      expect(both(null, doc(x), doc(y))).toBe(doc(x, y))
    })

    it('one task, two heartbeats: the later one', () => {
      expect(both(doc(A), doc(block('aaaaa', { lastSignal: T1 })), doc(block('aaaaa', { lastSignal: T2 })))).toBe(doc(block('aaaaa', { lastSignal: T2 })))
    })

    it('the `accepted` mark travels whole: the other side keeps it, and a later one replaces it', () => {
      const queued = block('aaaaa', { state: 'queued' })
      const taken = block('aaaaa', { state: 'queued', accepted: `${T1} ids=aaaaa,bbbbb machine=PC` })
      const merged = parseAgentDoc(both(doc(queued, B), doc(taken, B), doc(queued, block('bbbbb', { lastSignal: T2, progress: 'half way' }))))
      expect(merged[0].meta.accepted).toBe(`${T1} ids=aaaaa,bbbbb machine=PC`)
      // Taken off on one side only (back to the queue): gone.
      expect(parseAgentDoc(both(doc(taken, B), doc(queued, B), doc(taken, block('bbbbb', { lastSignal: T2 }))))[0].meta.accepted).toBeUndefined()
      // Two agents took it at once: one of the two, never a mix of both lines.
      const other = `${T2} ids=aaaaa machine=LAPTOP`
      expect([taken.meta.accepted, other]).toContain(parseAgentDoc(both(doc(queued), doc(taken), doc(block('aaaaa', { state: 'queued', accepted: other }))))[0].meta.accepted)
    })

    it('started on one side, accepted on the other: running, with its claim', () => {
      const queued = block('aaaaa', { state: 'queued' })
      const started = block('aaaaa', { state: 'running', startedAt: T1, lastSignal: T1, machine: 'PC', claim: '111111aaaaaa' })
      for (const at of [T0, T2]) {
        const taken = block('aaaaa', { state: 'queued', accepted: `${at} ids=aaaaa,bbbbb machine=LAPTOP` })
        expect(parseAgentDoc(both(doc(queued), doc(started), doc(taken)))[0].meta).toMatchObject({ state: 'running', machine: 'PC', claim: '111111aaaaaa' })
        // Already accepted in the base, and started here: the mark goes with the start.
        expect(parseAgentDoc(both(doc(taken), doc(started), doc({ ...taken, meta: { ...taken.meta, title: 'Renamed' } })))[0].meta).toMatchObject({ state: 'running', title: 'Renamed' })
      }
    })

    it('finished on one side, a report on the other: done, the later signal, every line of both bodies', () => {
      const l = doc(block('aaaaa', { state: 'done', finishedAt: T1, lastSignal: T1 }, '## Report\nfixed'))
      const r = doc(block('aaaaa', { lastSignal: T2, progress: 'still at it' }, 'a note'))
      const merged = parseAgentDoc(both(doc(A), l, r))[0]
      expect(merged.meta).toMatchObject({ state: 'done', finishedAt: T1, lastSignal: T2, progress: 'still at it' })
      for (const line of ['## Report', 'fixed', 'a note']) expect(merged.body.split('\n')).toContain(line)
    })

    it('both set one key: what the side heard from last says', () => {
      const l = doc(block('aaaaa', { lastSignal: T2, progress: 'alpha' }))
      const r = doc(block('aaaaa', { lastSignal: T1, progress: 'omega' }))
      expect(parseAgentDoc(both(doc(A), l, r))[0].meta.progress).toBe('alpha')
    })

    it('a key one side removed (a restarted task) stays removed', () => {
      const old = block('aaaaa', { state: 'failed', failReason: 'no network', finishedAt: T0 })
      expect(parseAgentDoc(both(doc(old), doc(block('aaaaa', { lastSignal: T1 })), doc({ ...old, meta: { ...old.meta, orphanedAt: T2 } })))[0].meta)
        .toEqual({ ...block('aaaaa', { lastSignal: T1 }).meta, orphanedAt: T2 })
    })

    it('a block deleted on one side goes; changed on the other, it stays', () => {
      expect(both(doc(A, B), doc(A), doc(block('aaaaa', { lastSignal: T1 }), B))).toBe(doc(block('aaaaa', { lastSignal: T1 })))
      const kept = block('bbbbb', { lastSignal: T1 })
      expect(both(doc(A, B), doc(A), doc(A, kept))).toBe(doc(A, kept))
      expect(both(doc(A), '', doc(A, B))).toBe(doc(B))
      // Bookkeeping any device does is not a change.
      expect(both(doc(A, B), doc(A), doc(A, block('bbbbb', { orphanedAt: T1 })))).toBe(doc(A))
    })

    it('no base: nothing is deleted, and a key only one side has stays', () => {
      expect(both(null, doc(A), doc(block('aaaaa', { question: 'which one?' }), B))).toBe(doc(block('aaaaa', { question: 'which one?' }), B))
    })

    it('what an older merge left in it goes: marks in the header, a block written twice', () => {
      const marked = doc(block('aaaaa', { progress: 'one' })).replace('progress: one', '> ⚠️ Sync conflict — version from PC:\n\nprogress: one\n\n> ⚠️ Sync conflict — version already synced:\n\nprogress: two\n\n> ⚠️ End of sync conflict')
      const out = parseAgentDoc(both(doc(A), marked, doc(A, B)))
      expect(out.map((b) => b.id)).toEqual(['aaaaa', 'bbbbb'])
      expect(out[0].meta.progress).toBe('two') // as every reader reads it
      const twice = doc(block('aaaaa', {}, 'first')) + '\n' + doc(block('aaaaa', { question: 'q' }, 'second'))
      const joined = parseAgentDoc(both(doc(A), twice, doc(A, B)))
      expect(joined.map((b) => b.id)).toEqual(['aaaaa', 'bbbbb'])
      expect(joined[0].body.split('\n').sort()).toEqual(['first', 'second'])
    })

    it('a text with anything else in it: every line of both, no marks', () => {
      const l = `my own notes\n\n${doc(A)}`
      const r = doc(A, B)
      const out = both(doc(A), l, r)
      for (const line of [...l.split('\n'), ...r.split('\n')]) expect(out.split('\n')).toContain(line)
    })

    it('CRLF and a canonical write: the same document in another shape is not a change', () => {
      const crlf = doc(A, B).replace(/\n/g, '\r\n')
      expect(merge(null, crlf, doc(A, B)).content).toBe(doc(A, B) < crlf ? doc(A, B) : crlf)
      expect(merge(doc(A), doc(A), crlf).content).toBe(crlf)
    })

    it('unknown keys are kept, behind the known ones', () => {
      const l = doc(block('aaaaa', { run: '0123', lastSignal: T1 }))
      const r = doc(block('aaaaa', { desktopSession: 'local_x', progress: 'p' }))
      const out = both(doc(A), l, r)
      expect(parseAgentDoc(out)[0].meta).toMatchObject({ run: '0123', desktopSession: 'local_x', progress: 'p', lastSignal: T1 })
      expect(out).toBe(serializeAgentDoc(parseAgentDoc(out)))
    })

    it('two claims of one task since the base: one of them stands whole — the later start, then the larger token — never a block of both', () => {
      const queued = block('aaaaa', { state: 'queued' })
      const x = block('aaaaa', { startedAt: T1, lastSignal: T2, machine: 'pc-x', cwd: '/x', claim: '111111aaaaaa', agent: 'codex', gitStartHead: 'abc' })
      const y = block('aaaaa', { startedAt: T2, lastSignal: T1, machine: 'pc-y', cwd: '/y', claim: '222222bbbbbb', desktopSession: 'local_y' })
      for (const base of [doc(queued), null]) {
        const meta = parseAgentDoc(both(base, doc(x), doc(y)))[0].meta
        // y started later: its claim, whole — even with x's later signal (a clock ahead makes no mix).
        expect(meta).toMatchObject({ startedAt: T2, machine: 'pc-y', cwd: '/y', claim: '222222bbbbbb', desktopSession: 'local_y', lastSignal: T2 })
        expect(meta.agent).toBeUndefined()
        expect(meta.gitStartHead).toBeUndefined()
      }
      // The same start on both clocks: the larger token stands.
      const z = block('aaaaa', { ...x.meta, startedAt: T2, claim: '999999cccccc' })
      expect(parseAgentDoc(both(doc(queued), doc(z), doc(y)))[0].meta).toMatchObject({ machine: 'pc-x', claim: '999999cccccc' })
      // A claim and a report over it (the same claim on both sides): no rivals, key by key as ever.
      const reported = block('aaaaa', { ...y.meta, lastSignal: T2, progress: 'half' })
      expect(parseAgentDoc(both(doc(y), doc(reported), doc(y)))[0].meta).toMatchObject({ machine: 'pc-y', progress: 'half' })
      // A takeover (--force) over a claim of the base: the new claim, as any change of one side.
      expect(parseAgentDoc(both(doc(x), doc(x), doc(y)))[0].meta).toMatchObject({ machine: 'pc-y', claim: '222222bbbbbb' })
    })
  })
}

describe('mergeAgentDoc — properties', () => {
  it('2000 seeded triples: app = CLI, symmetric, final, no block or body line lost', () => {
    for (let seed = 1; seed <= 2000; seed++) {
      const next = mulberry32(seed)
      const int = (n: number) => Math.floor(next() * n)
      const time = () => `2026-11-0${1 + int(9)}T10:00:00.000Z`
      const id = (n: number) => `tsk${String(n).padStart(2, '0')}`
      const base = Array.from({ length: int(4) }, (_, i) => block(id(i), {}, int(2) ? 'line a\nline b\nline c' : ''))
      let n = 0
      const side = (tag: string, from: number): AgentBlock[] => {
        let out = base.map((b) => ({ ...b, meta: { ...b.meta } }))
        for (let k = 0; k < 1 + int(3); k++) {
          const b = out[int(Math.max(1, out.length))]
          switch (int(6)) {
            case 0: out.push(block(id(from + k), { state: 'queued', createdAt: time() }, `${tag}${n++}`)); break
            case 1: out = out.filter((x) => x !== b); break
            case 2: if (b) b.meta.lastSignal = time(); break
            case 3: if (b) { b.meta.state = ['waiting', 'review', 'done'][int(3)]; b.meta.lastSignal = time() } break
            case 4: if (b) b.body = `${b.body}${b.body ? '\n' : ''}${tag}${n++}`; break
            default: if (b) { if (int(2)) b.meta.progress = `${tag}${n++}`; else delete b.meta.section }
          }
        }
        return out
      }
      const [L, R] = [side('l', 4), side('r', 8)]
      for (const b of [serializeAgentDoc(base), null]) {
        const [l, r] = [serializeAgentDoc(L), serializeAgentDoc(R)]
        const m = mergeAgentDoc(b, l, r)
        expect(cli.mergeAgentDoc(b, l, r), `seed ${seed}`).toEqual(m)
        expect(mergeAgentDoc(b, r, l), `seed ${seed}`).toEqual(m)
        expect(mergeAgentDoc(b, m.content, r).content, `seed ${seed}`).toBe(m.content)
        expect(mergeAgentDoc(b, l, m.content).content, `seed ${seed}`).toBe(m.content)
        const out = parseAgentDoc(m.content)
        expect(new Set(out.map((x) => x.id)).size, `seed ${seed}`).toBe(out.length)
        for (const s of [L, R]) for (const x of s) {
          for (const line of x.body.split('\n')) if (/^[lr]\d+$/.test(line)) expect(out.find((y) => y.id === x.id)?.body.split('\n'), `seed ${seed}`).toContain(line)
        }
      }
    }
  })
})
