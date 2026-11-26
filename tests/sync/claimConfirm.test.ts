// A claim (`task start`) is confirmed by reading the remote, never by counting what went up
// (second review of P3, S1 and S2): the task has to be running there — in whatever section —
// with this claim's block (its token and machine). Real CLI and real app engines, in the sim.
//   - S1: the task was moved to another section on another device: the claim lands there, and
//     is confirmed there; with the network failing on the way, it is never left twice, nor
//     running with nobody set to work on it.
//   - S2: the answer of the claim's line is lost and the network goes: «Not started», and the
//     claim that did get there is taken back there by the next push of this computer.
import { describe, it, expect, afterEach } from 'vitest'
import { Sim, type Backend, type Pc } from './harness/sim'
import { ROBOT } from './harness/doc'
import type { DiskNote } from '../../electron/noteFormat'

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
