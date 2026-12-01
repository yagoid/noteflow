// What a command of the CLI could not upload (cut off by the network, killed), the desktop app
// of the same computer takes over in its sync cycle (cliLeftoversToTakeOver, from the journal
// drain of each backend) — and never while a command is still sending files of that note: it
// is that command's turn. Real app engine and CLI, in the sim. The cases of the campaign
// (C2-O1 and its variant base0) are in clasif-c2.test.ts; this is the part they do not reach.
import { describe, it, expect, afterEach } from 'vitest'
import { Sim, type Backend } from './harness/sim'
import type { DiskNote } from '../../electron/noteFormat'

const DIR = 'plan-abc12345'
const T0 = '2026-11-20T10:00:00.000Z'
const CUT = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const]))
let sim: Sim
afterEach(() => sim?.dispose())

describe('the app takes over what a command of the CLI left pending', () => {
  for (const backend of ['github', 'cloud'] as Backend[]) {
    it(`${backend}: not while the command is still sending; once it gave up, the app sends it`, async () => {
      sim = new Sim(backend, 11)
      await sim.seedNote(DIR, { id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0, sections: [{ id: 's1', name: 'Tasks', content: '- [ ] item k1' }] } as DiskNote)
      const a = sim.newPc('A')
      await a.startApp()
      await a.tick()
      await a.runAppTimers(6000)
      sim.world.advance(60_000)
      const before = sim.remoteWrites()
      // The command writes its disk and stops at its first request — which, when it goes on, is cut, and so is the rest.
      const run = await a.cli(['set', 'Plan', 'Tasks', '--text', '- [ ] item k1 edited'], { holdReq: [1], faults: CUT })
      expect(run.op.state).toBe('running')
      expect(a.readFile(`${DIR}/s1.md`)).toContain('edited')
      for (let i = 0; i < 2; i++) {
        sim.world.advance(30_000)
        await a.tick()
        await a.runAppTimers(6000)
      }
      // Its files are its own while it runs: the app sent nothing, nor journaled them.
      expect(sim.remoteWrites()).toBe(before)
      expect(a.journals().app).toEqual([])
      await a.cliResume(run)
      expect(a.cliLogs.join('\n')).toMatch(/run 'noteflow push' to retry/)
      expect(a.journals().cli.length).toBeGreaterThan(0)
      sim.world.advance(30_000)
      await a.tick()
      await a.runAppTimers(6000)
      const remote = await sim.remoteFiles()
      expect(remote.get(`${DIR}/s1.md`)).toBe(a.readFile(`${DIR}/s1.md`))
      expect(remote.get(`${DIR}/note.md`)).toBe(a.readFile(`${DIR}/note.md`)) // (its `updated` stamps too, on Cloud)
      expect(a.journals().app).toEqual([])
      // The next command finds it all there: nothing more goes up, and its journal is empty.
      const after = sim.remoteWrites()
      await a.cli(['pull'])
      expect(a.journals().cli).toEqual([])
      if (backend === 'github') expect(sim.remoteWrites()).toBe(after)
    }, 60_000)
  }

  for (const backend of ['github', 'cloud'] as Backend[]) {
    it(`${backend}: taken over once — restarting the app puts up nothing more while the CLI's journal still lists it`, async () => {
      sim = new Sim(backend, 12)
      await sim.seedNote(DIR, { id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0, sections: [{ id: 's1', name: 'Tasks', content: '- [ ] item k1' }] } as DiskNote)
      const a = sim.newPc('A')
      await a.startApp()
      await a.tick()
      await a.runAppTimers(6000)
      sim.world.advance(60_000)
      await a.cli(['set', 'Plan', 'Tasks', '--text', '- [ ] item k1 edited'], { faults: CUT })
      expect(a.journals().cli.length).toBeGreaterThan(0)
      sim.world.advance(30_000)
      await a.tick()
      await a.runAppTimers(6000)
      expect((await sim.remoteFiles()).get(`${DIR}/note.md`)).toBe(a.readFile(`${DIR}/note.md`))
      // An agent that is done runs no command any more: the CLI's journal keeps listing them.
      const writes = sim.remoteWrites()
      for (let i = 0; i < 3; i++) {
        a.killApp()
        sim.world.advance(60_000)
        await a.startApp()
        await a.tick()
        await a.runAppTimers(6000)
      }
      expect(a.journals().cli.length).toBeGreaterThan(0)
      expect(sim.remoteWrites()).toBe(writes)
      expect(a.journals().app).toEqual([])
    }, 60_000)
  }
})
