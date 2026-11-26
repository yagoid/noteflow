// An agent.md written again over a tombstone on NoteFlow Cloud (third review of P3, T1): the
// note's last task was dismissed (its agent.md row is a tombstone) and new tasks come from the
// app. An agent.md without a base goes up over "no row" (seq 0), so that it never replaces a
// live one by date; over a tombstone it must still go up — on top of the tombstone's seq —, or
// its blocks never reach the other devices. Real app engine and CLI, in the sim.
import { describe, it, expect, afterEach } from 'vitest'
import { Sim } from './harness/sim'
import { ROBOT } from './harness/doc'
import type { DiskNote } from '../../electron/noteFormat'
import { planThreeWayDir, hashForBase, type ThreeWayDirInput } from '../../electron/cloudSyncLogic'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js') as { planThreeWayDir: typeof planThreeWayDir }

const DIR = 'plan-abc12345'
const T0 = '2026-11-20T10:00:00.000Z'
const BLOCK = '<!-- task:zzzzz -->\ntitle: item k9\nsection: Tasks\nstate: queued\n---\n<!-- /task:zzzzz -->\n'
let sim: Sim
afterEach(() => sim?.dispose())

describe('Cloud: the app writes agent.md for new tasks', () => {
  for (const tomb of [true, false]) {
    it(tomb ? 'over a tombstone (every task of the note dismissed before): it goes up' : 'with no row there: it goes up', async () => {
      sim = new Sim('cloud', 7)
      await sim.seedNote(DIR, { id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0, sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k1 ${ROBOT}aaaaa:running` }] } as DiskNote)
      const a = sim.newPc('A')
      await a.cli(['pull'])
      if (tomb) {
        await a.cli(['task', 'report', 'aaaaa', 'p1'])
        await a.cli(['task', 'dismiss', 'aaaaa'])
        const r = await sim.remoteFiles()
        expect(r.has(`${DIR}/agent.md`)).toBe(false)
      }
      sim.world.advance(60_000)
      const b = sim.newPc('B')
      await b.startApp()
      await b.tick()
      await b.runAppTimers(6000)
      sim.world.advance(60_000)
      b.save(DIR, { 's1.md': `- [ ] item k1\n- [ ] item k9 ${ROBOT}zzzzz:queued`, 'agent.md': BLOCK })
      for (let i = 0; i < 3; i++) { await b.runAppTimers(6000); sim.world.advance(30_000); await b.tick(); await b.runAppTimers(6000) }
      expect((await sim.remoteFiles()).get(`${DIR}/agent.md`)).toBe(BLOCK)
      expect(b.journals().app).toEqual([])
    }, 60_000)
  }
})

describe('planThreeWayDir: a local file over a tombstone, without a base of its own', () => {
  for (const [name, plan] of [['app', planThreeWayDir], ['CLI', cli.planThreeWayDir]] as const) {
    it(`${name}: its base is the tombstone's seq (an upload over "no row" would be refused for ever)`, () => {
      const AGENT = 'tasks-abc12345/agent.md'
      const anchor = 'tasks-abc12345/note.md'
      const note = '---\nid: abc12345\ntitle: Tasks\ntags: []\ncreated: "2026-11-18T10:00:00.000Z"\nupdated: "2026-11-19T10:00:00.000Z"\nformatVersion: 2\nsections:\n  - id: s1\n    name: s1\n    file: s1.md\n---\n'
      const input: ThreeWayDirInput = {
        dir: 'tasks-abc12345',
        local: { [anchor]: note, 'tasks-abc12345/s1.md': `- [ ] Fix it ${ROBOT}k3f9a:queued`, [AGENT]: BLOCK },
        remote: [{ relPath: AGENT, seq: 9, content: null, updatedAtMs: Date.parse('2026-11-18T10:00:00.000Z') }],
        bases: { [anchor]: { seq: 5, hash: hashForBase(anchor, note) } },
        pendingUpserts: new Set([AGENT]), staleUpserts: new Set([AGENT]), copiedUpserts: new Set(), pendingDeletes: new Set(),
        keepUnknown: true, nowIso: '2026-11-19T10:00:00.000Z',
      }
      const out = plan(input)
      expect(out.upload).toContain(AGENT)
      expect(out.bases[AGENT]?.seq).toBe(9)
    })
  }
})
