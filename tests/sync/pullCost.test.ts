// What a pull of the app costs with many notes and one changed elsewhere (the real
// engines, harness/sim.ts): it must grow with what changed, not with every file of
// the repo — the pull runs in the app's main process. Counted in calls to the disk
// (the same on any machine, loaded or not) and, generously, in time (they catch a
// per-file step of milliseconds, not noise).
import { describe, it, expect, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { Sim, type Backend } from './harness/sim'
import type { DiskNote } from '../../electron/noteFormat'

const N = Number(process.env.PULL_COST_NOTES || 300)
const T0 = '2026-11-20T10:00:00.000Z'
let sim: Sim
afterEach(() => {
  vi.restoreAllMocks()
  sim?.dispose()
})

/** Calls to the disk (reads, stats, writes) while `work` runs. */
async function diskCalls(work: () => Promise<unknown>): Promise<number> {
  const names = ['statSync', 'lstatSync', 'existsSync', 'readFileSync', 'readdirSync', 'writeFileSync', 'renameSync', 'unlinkSync', 'mkdirSync', 'utimesSync'] as const
  const spies = names.map((n) => vi.spyOn(fs, n))
  try {
    await work()
    return spies.reduce((sum, s) => sum + s.mock.calls.length, 0)
  } finally {
    for (const s of spies) s.mockRestore()
  }
}

describe.each(['github', 'cloud'] as Backend[])('%s', (backend) => {
  it(`${N} notes, one changed on another device: the first pull and the next ones`, async () => {
    sim = new Sim(backend, 3)
    for (let i = 0; i < N; i++) {
      const id = `n${String(i).padStart(7, '0')}`
      const note: DiskNote = {
        id, title: `Note ${i}`, tags: [], created: T0, updated: T0,
        sections: [{ id: 's1', name: 'A', content: `${'line\n'.repeat(30)}${i}` }, { id: 's2', name: 'B', content: `text ${i}` }],
      }
      await sim.seedNote(`note-${id}`, note)
    }
    const a = sim.newPc('A')
    let t = performance.now()
    const firstCalls = await diskCalls(() => a.startApp())
    const first = performance.now() - t
    const b = sim.newPc('B')
    await b.startApp()
    const dir = `note-n${'0'.padStart(7, '0')}`
    b.save(dir, { 's1.md': 'changed by B' })
    await b.runAppTimers(6000)
    sim.world.advance(60_000)
    const loop = monitorEventLoopDelay({ resolution: 10 })
    loop.enable()
    const next: number[] = []
    const nextCalls: number[] = []
    for (let k = 0; k < 3; k++) {
      t = performance.now()
      nextCalls.push(await diskCalls(() => a.pull()))
      next.push(performance.now() - t)
      sim.world.advance(30_000)
    }
    loop.disable()
    const blocked = loop.max / 1e6
    process.stderr.write(
      `\npull cost ${backend}, ${N} notes: first ${first.toFixed(0)} ms, ${firstCalls} disk calls; ` +
        `next ${next.map((x) => x.toFixed(0)).join(' / ')} ms, ${nextCalls.join(' / ')} disk calls; longest block ${blocked.toFixed(0)} ms\n`,
    )
    expect(a.readFile(`${dir}/s1.md`)).toBe('changed by B')
    // One note changed: the next pulls look at each note at most once or twice (a stat).
    // (The production code before had 41 calls per note on GitHub: 12,450.)
    expect(Math.max(...nextCalls) / N).toBeLessThan(3)
    // The first one: a few calls per file it writes (3 per note). Before: 101 per note
    // on GitHub, 67 on Cloud; the version before the shared store, 19 and 30.
    expect(firstCalls / N).toBeLessThan(FIRST_CALLS_PER_NOTE)
    expect(Math.max(...next) / N).toBeLessThan(2) // ms per note
    expect(blocked).toBeLessThan(250) // the window and its IPC get their turn during a pull
  }, 600_000)
})

const FIRST_CALLS_PER_NOTE = 45
