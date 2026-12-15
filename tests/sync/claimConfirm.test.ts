// A claim (`task start`) is confirmed by reading the remote, never by counting what went up
// (second review of P3, S1 and S2): the task has to be running there — in whatever section —
// with this claim's block (its token and machine). Real CLI and real app engines, in the sim.
//   - S1: the task was moved to another section on another device: the claim lands there, and
//     is confirmed there; with the network failing on the way, it is never left twice, nor
//     running with nobody set to work on it.
//   - S2: the answer of the claim's line is lost and the network goes: «Not started», and the
//     claim that did get there is taken back there by the next push of this computer.
//   - A claim of several tasks: the ones it did not start are queued with its `accepted` mark.
//     When it does not hold they are free again — here and there, each only while the mark on
//     it is that claim's (another agent may have accepted it since; its line says queued too).
import { describe, it, expect, afterEach } from 'vitest'
import { Sim, type Backend, type Pc } from './harness/sim'
import { ROBOT } from './harness/doc'
import type { DiskNote } from '../../electron/noteFormat'
import { parseAgentAccepted, parseAgentDoc } from '../../electron/agentTasks'
import { writeMutant } from './lib/cliMutants'
import fs from 'node:fs'
import path from 'node:path'

const DIR = 'plan-abc12345'
const T0 = '2026-11-20T10:00:00.000Z'
const LINE = `- [ ] item k4 ${ROBOT}bbbbb:queued`
const S1 = ['- [ ] item k1', `- [ ] item k2 ${ROBOT}aaaaa:running`, '- [ ] item k3', LINE].join('\n')
const S2 = 'nota k7\nnota k8'
const noteOf = (): DiskNote => ({ id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0, sections: [{ id: 's1', name: 'Tasks', content: S1 }, { id: 's2', name: 'Notes', content: S2 }] })

let sim: Sim
afterEach(() => sim?.dispose())

async function boot(backend: Backend): Promise<{ a: Pc; b: Pc }> {
  sim = new Sim(backend, 7)
  await sim.seedNote(DIR, noteOf())
  const a = sim.newPc('A')
  await a.cli(['pull'])
  const b = sim.newPc('B')
  await b.startApp()
  await b.cli(['pull'])
  sim.world.advance(60_000)
  return { a, b }
}

const remote = async (f: string) => (await sim.remoteFiles()).get(`${DIR}/${f}`) ?? null
const said = (pc: Pc) => pc.cliLogs.slice(pc.cliLogs.map((l) => l.startsWith('$ ')).lastIndexOf(true)).join('\n')
const linesOf = (text: string | null) => (text ?? '').split('\n').filter((l) => l.includes(`${ROBOT}bbbbb:`))
const blockOf = (agent: string | null) => {
  const from = (agent ?? '').indexOf('<!-- task:bbbbb -->')
  return from < 0 ? '' : (agent as string).slice(from, (agent as string).indexOf('<!-- /task:bbbbb -->', from))
}
/** The task there: its lines in every section, and whose block it has. */
async function there(): Promise<{ lines: string[]; machine: string | null; startedAt: boolean }> {
  const block = blockOf(await remote('agent.md'))
  return {
    lines: [...linesOf(await remote('s1.md')), ...linesOf(await remote('s2.md'))],
    machine: /^machine: (.+)$/m.exec(block)?.[1] ?? null,
    startedAt: /^startedAt: /m.test(block),
  }
}
const cuts = (from: number, n: number, kind: 'cut' | 'lost' | 'http5xx') => Object.fromEntries(Array.from({ length: n }, (_, i) => [from + i, i === 0 ? kind : 'cut'])) as never

describe.each(['github', 'cloud'] as Backend[])('%s: a claim is confirmed by what the remote has', (backend) => {
  it('S1: a task moved to another section there is started there — and that is a start', async () => {
    const { a, b } = await boot(backend)
    b.save(DIR, { 's1.md': S1.split('\n').filter((l) => l !== LINE).join('\n'), 's2.md': `${S2}\n${LINE}` })
    await b.runAppTimers(6000)
    sim.world.advance(5000)
    const run = await a.cli(['task', 'start', 'bbbbb', '--no-pull'])
    expect(run.exitCode, said(a)).toBe(0)
    expect(said(a)).toContain('TASK bbbbb')
    const t = await there()
    expect(t.lines).toEqual([`- [ ] item k4 ${ROBOT}bbbbb:running`])
    expect(t.machine).toBe('sim-A')
    expect(linesOf(a.readFile(`${DIR}/s2.md`))).toEqual([`- [ ] item k4 ${ROBOT}bbbbb:running`])
    expect(linesOf(a.readFile(`${DIR}/s1.md`))).toEqual([])
  }, 60_000)

  // Requests of the start, one at a time, refused, cut or with their answer lost (the network back after a few).
  for (const kind of ['cut', 'lost'] as const) {
    for (let k = 1; k <= 9; k++) {
      it(`S1: a task moved to another section there, request ${k} ${kind}: never twice, never running with nobody on it`, async () => {
        const { a, b } = await boot(backend)
        b.save(DIR, { 's1.md': S1.split('\n').filter((l) => l !== LINE).join('\n'), 's2.md': `${S2}\n${LINE}` })
        await b.runAppTimers(6000)
        sim.world.advance(5000)
        const run = await a.cli(['task', 'start', 'bbbbb', '--no-pull'], { faults: cuts(k, 4, kind) })
        const briefed = run.exitCode === 0 && said(a).includes('TASK bbbbb')
        if (!briefed) expect(said(a)).toMatch(/Not started/)
        await a.cli(['push'])
        await a.cli(['pull'])
        const t = await there()
        expect(t.lines.length, `${said(a)}\n${JSON.stringify(t)}`).toBe(1)
        if (t.lines[0].endsWith(':running')) {
          expect(briefed, `running there with nobody on it: ${JSON.stringify(t)}\n${said(a)}`).toBe(true)
          expect(t.machine).toBe('sim-A')
        }
        expect(linesOf(a.readFile(`${DIR}/s1.md`)).length + linesOf(a.readFile(`${DIR}/s2.md`)).length).toBe(1)
      }, 60_000)
    }
  }

  it('S2: the answer of the claim\'s line is lost, then no network: not started, and taken back there by the next push', async () => {
    const { a, b } = await boot(backend)
    const k = backend === 'github' ? 5 : 7
    const run = await a.cli(['task', 'start', 'bbbbb', '--no-pull'], { faults: cuts(k, 41, 'lost') })
    expect(run.exitCode).toBe(1)
    expect(said(a)).toMatch(/Not started/)
    expect(said(a)).not.toContain('TASK bbbbb')
    // Here: taken back at once (kept, pending, it could go up later over another machine's claim).
    expect(linesOf(a.readFile(`${DIR}/s1.md`))).toEqual([LINE])
    // There it may be — the line got there: the next push of A takes it back, whole.
    await a.cli(['push'])
    let t = await there()
    expect(t.lines, a.cliLogs.join(' | ')).toEqual([LINE])
    expect(t.startedAt).toBe(false)
    // Nobody is left out: B starts it.
    sim.world.advance(60_000)
    const runB = await b.cli(['task', 'start', 'bbbbb'])
    expect(runB.exitCode, said(b)).toBe(0)
    expect(said(b)).toContain('TASK bbbbb')
    await a.cli(['pull'])
    t = await there()
    expect(t.lines).toEqual([`- [ ] item k4 ${ROBOT}bbbbb:running`])
    expect(t.machine).toBe('sim-B')
  }, 60_000)
})

// Third review of P3: T2 (an older CLI puts its line up before its block) and T3 (a clock far ahead).
describe.each(['github', 'cloud'] as Backend[])('%s: claims of others are left alone', (backend) => {
  it('T2: a running line with nobody\'s block (an older CLI, its block cut) is not taken back by a claim this computer could not confirm, nor started by another', async () => {
    // The older CLI: its line goes up before its block (the mutant of the block-first order).
    const lineFirst = writeMutant('lineBeforeBlock')
    let shown = 0
    for (const k of backend === 'github' ? [10, 11, 12, 13] : [8, 9, 10, 11]) {
      sim?.dispose()
      sim = new Sim(backend, 7)
      await sim.seedNote(DIR, noteOf())
      const [a, b, c] = [sim.newPc('A'), sim.newPc('B'), sim.newPc('C')]
      for (const pc of [a, b, c]) await pc.cli(['pull'])
      sim.world.advance(60_000)
      // A: its claim goes up and nothing can be read after it — kept as one to finish later.
      await a.cli(['task', 'start', 'bbbbb', '--no-pull'], { faults: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [4 + i, 'cut'])) as never })
      sim.world.advance(10 * 60_000)
      // B: line first, its agent.md cut.
      await b.cli(['task', 'start', 'bbbbb'], { faults: { [k]: 'cut', [k + 1]: 'cut', [k + 2]: 'cut' } as never }, lineFirst)
      const mid = await there()
      if (!(mid.lines[0]?.endsWith(':running') && !mid.startedAt)) continue
      shown++
      await a.cli(['pull'])
      const after = await there()
      expect(after.lines, a.cliLogs.join(' | ')).toEqual([`- [ ] item k4 ${ROBOT}bbbbb:running`])
      const rc = await c.cli(['task', 'start', 'bbbbb'])
      expect(rc.exitCode, said(c)).toBe(1)
      expect(said(c)).not.toContain('TASK bbbbb')
    }
    expect(shown, 'no request of B left its line up without its block').toBeGreaterThan(0)
  }, 120_000)

  it('T3: the block of a claim whose line never came, made with a clock an hour ahead, holds the task no longer than one made on time', async () => {
    for (const skew of [0, 3600_000]) {
      sim?.dispose()
      sim = new Sim(backend, 7)
      await sim.seedNote(DIR, noteOf())
      const a = sim.newPc('A'); await a.cli(['pull'])
      const b = sim.newPc('B'); await b.cli(['pull'])
      if (skew) a.setSkew(skew)
      await a.cli(['task', 'start', 'bbbbb', '--no-pull'], { faults: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [(backend === 'github' ? 5 : 7) + i, 'cut'])) as never })
      const t = await there()
      expect(t.lines).toEqual([LINE])
      expect(t.machine).toBe('sim-A')
      sim.world.advance(5 * 60_000)
      const rb = await b.cli(['task', 'start', 'bbbbb'])
      expect(rb.exitCode, said(b)).toBe(0)
    }
  }, 120_000)
})

describe.each(['github', 'cloud'] as Backend[])('%s: the tasks a claim only accepted, when it does not hold', (backend) => {
  const [X, Y, Z] = ['xxxx1', 'yyyy2', 'zzzz3']
  const OPEN = [X, Y, Z].map((id) => `- [ ] item ${id} ${ROBOT}${id}:queued`).join('\n')
  const bothPcs = async (): Promise<{ a: Pc; b: Pc }> => {
    sim?.dispose()
    sim = new Sim(backend, 7)
    await sim.seedNote(DIR, { ...noteOf(), sections: [{ id: 's1', name: 'Tasks', content: OPEN }] })
    const [a, b] = [sim.newPc('A'), sim.newPc('B')]
    for (const pc of [a, b]) await pc.cli(['pull'])
    sim.world.advance(60_000)
    return { a, b }
  }
  /** Each task, from its section and its agent.md: 'running by sim-B', 'queued, accepted by sim-A', 'queued'. */
  const tasksIn = (section: string | null, agent: string | null) => Object.fromEntries([X, Y, Z].map((id) => {
    const state = new RegExp(`${ROBOT}${id}:([a-z-]+)`, 'u').exec(section ?? '')?.[1]
    const meta = parseAgentDoc(agent ?? '').find((x) => x.id === id)?.meta ?? {}
    const by = parseAgentAccepted(meta.accepted)
    return [id, state === 'running' ? `running by ${meta.machine}` : by ? `${state}, accepted by ${by.machine}` : state]
  }))
  const inRemote = async () => tasksIn(await remote('s1.md'), await remote('agent.md'))
  const onDisk = (pc: Pc) => tasksIn(pc.readFile(`${DIR}/s1.md`), pc.readFile(`${DIR}/agent.md`))
  const cut60 = (from: number) => Object.fromEntries(Array.from({ length: 60 }, (_, i) => [from + i, 'cut'])) as never
  const records = (pc: Pc) => {
    const dir = path.join(pc.userData, 'agent-locks')
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.claim')).map((n) => path.join(dir, n)) : []
  }

  /**
   * A starts `ids`; B takes X over (--force) with `theirs`, with A stopped at each request in turn
   * (`faulty`: the two before it did not get through).
   * Runs `check` each time A finds somebody else's claim confirmed there ('taken').
   */
  async function beaten(ids: string[], theirs: string[], check: (a: Pc, b: Pc, at: string) => Promise<void>, faulty = false): Promise<void> {
    let shown = 0
    const stops = Array.from({ length: 16 }, (_, i) => i + 1)
      .flatMap((k) => (faulty ? (['cut', 'lost'] as const).map((kind) => ({ holdReq: [k + 2], faults: cuts(k, 2, kind) })) : [{ holdReq: [k] }]))
    for (const stop of stops) {
      const { a, b } = await bothPcs()
      const run = await a.cli(['task', 'start', ...ids, '--no-pull'], stop)
      if (run.op.state !== 'running') continue
      sim.world.advance(5000)
      const other = await b.cli(['task', 'start', ...theirs, '--force'])
      await a.cliResume(run)
      if (other.exitCode !== 0 || !said(a).includes('keeps that claim')) continue
      shown++
      expect(run.exitCode, said(a)).toBe(1)
      await check(a, b, `${JSON.stringify(stop)}\n${said(a)}`)
    }
    expect(shown, 'B never beat the claim of A').toBeGreaterThan(0)
  }

  it('taken: the first task is the other machine\'s, there and here; the second one is free on both sides', async () => {
    await beaten([X, Y], [X], async (a, _b, at) => {
      const free = { [X]: 'running by sim-B', [Y]: 'queued', [Z]: 'queued' }
      expect(said(a), at).toContain(`Not started: ${X} was started on sim-B`)
      expect(await inRemote(), at).toEqual(free)
      await a.cli(['pull'])
      expect(onDisk(a), at).toEqual(free)
      await a.cli(['push'])
      expect(await inRemote(), at).toEqual(free)
      expect(parseAgentDoc((await remote('agent.md')) ?? '').find((x) => x.id === Y)?.meta.batch, at).toBeUndefined()
      expect(records(a), at).toEqual([])
    })
  }, 120_000)

  // What could not be uploaded waits here: nothing is written there on top of it — the next pull does it.
  it('taken, with requests of the claim cut or lost: the same, once the next pull is through', async () => {
    let waited = 0
    await beaten([X, Y], [X], async (a, _b, at) => {
      const free = { [X]: 'running by sim-B', [Y]: 'queued', [Z]: 'queued' }
      expect((await inRemote())[X], at).toBe('running by sim-B')
      waited += records(a).length
      await a.cli(['pull'])
      const log = `${at}\n${said(a)}`
      expect(records(a), log).toEqual([])
      expect(await inRemote(), log).toEqual(free)
      expect(onDisk(a), log).toEqual(free)
    }, true)
    expect(waited, 'nothing was ever left waiting').toBeGreaterThan(0)
  }, 240_000)

  it('taken: what the other machine accepted with it is left whole; only the rest is free', async () => {
    await beaten([X, Y, Z], [X, Y], async (a, b, at) => {
      const theirs = { [X]: 'running by sim-B', [Y]: 'queued, accepted by sim-B', [Z]: 'queued' }
      const block = (text: string | null) => parseAgentDoc(text ?? '').find((x) => x.id === Y)?.meta
      expect(await inRemote(), at).toEqual(theirs)
      expect(block(await remote('agent.md'))?.batch, at).toBe(`${X},${Y}`)
      await a.cli(['pull'])
      await b.cli(['pull'])
      for (const pc of [a, b]) expect(onDisk(pc), at).toEqual(theirs)
    })
  }, 120_000)

  // A claim nobody could read back: its block (and the mark of Y in it) got there, its line did not.
  describe('a claim kept to be taken back there later', { timeout: 60_000 }, () => {
    /** A starts X with Y accepted, the network gone once its agent.md is up: the record is on its disk. */
    async function kept(): Promise<{ a: Pc; b: Pc }> {
      for (let k = 2; k <= 12; k++) {
        const pcs = await bothPcs()
        const run = await pcs.a.cli(['task', 'start', X, Y, '--no-pull'], { faults: cut60(k) })
        expect(run.exitCode).toBe(1)
        if (records(pcs.a).length === 1 && (await inRemote())[Y] === 'queued, accepted by sim-A') return pcs
      }
      throw new Error('no cut left the mark there with its record here')
    }

    it('with its own mark there: taken off by the next pull', async () => {
      const { a } = await kept()
      await a.cli(['pull'])
      expect(records(a)).toEqual([])
      expect((await inRemote())[Y], a.cliLogs.join(' | ')).toBe('queued')
      expect(onDisk(a)[Y]).toBe('queued')
    })

    it('accepted by another agent since: left alone, there and here', async () => {
      const { a, b } = await kept()
      sim.world.advance(5000)
      expect((await b.cli(['task', 'accept', Y, Z])).exitCode, said(b)).toBe(0)
      await a.cli(['pull'])
      expect(records(a)).toEqual([])
      for (const at of [await inRemote(), onDisk(a)]) expect(at, a.cliLogs.join(' | ')).toMatchObject({ [Y]: 'queued, accepted by sim-B', [Z]: 'queued, accepted by sim-B' })
    })

    it('a record of an earlier CLI, which says nothing of the mark: a marked task is not known to be its own', async () => {
      for (const marked of [true, false]) {
        const { a, b } = await kept()
        const [file] = records(a)
        const { accepted, ...older } = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, unknown>
        expect(accepted).toMatch(/ ids=xxxx1,yyyy2 machine=sim-A\b/)
        fs.writeFileSync(file, JSON.stringify(older))
        if (!marked) {
          await b.cli(['task', 'accept', Y])
          expect((await b.cli(['task', 'queue', 'Plan', 'Tasks', '--match', Y])).exitCode, said(b)).toBe(0)
        }
        await a.cli(['pull'])
        expect(records(a)).toEqual([])
        expect((await inRemote())[Y], a.cliLogs.join(' | ')).toBe(marked ? 'queued, accepted by sim-A' : 'queued')
        if (!marked) expect(parseAgentDoc((await remote('agent.md')) ?? '').find((x) => x.id === Y)?.meta.batch).toBeUndefined()
      }
    })
  })
})
