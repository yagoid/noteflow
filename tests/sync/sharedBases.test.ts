// What was wrong while the app and the CLI of one computer kept their bases apart
// (stage 7 of the sync redesign: one store for both, electron/baseStore.ts).
import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { Sim, type Backend, type Pc } from './harness/sim'
import { ROBOT } from './harness/doc'
import type { DiskNote } from '../../electron/noteFormat'

const DIR = 'plan-abc12345'
const T0 = '2026-11-20T10:00:00.000Z'
const S1 = ['- [ ] item k1', '- [ ] item k2', `- [ ] item k3 ${ROBOT}aaaaa:failed`, '- [ ] item k4'].join('\n')
const S2 = ['nota k7', 'nota k8'].join('\n')
const note: DiskNote = {
  id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0,
  sections: [{ id: 's1', name: 'Tasks', content: S1 }, { id: 's2', name: 'Notes', content: S2 }],
}

let sim: Sim
afterEach(() => sim?.dispose())

async function boot(backend: Backend): Promise<{ a: Pc; b: Pc }> {
  sim = new Sim(backend, 7)
  await sim.seedNote(DIR, note)
  const a = sim.newPc('A')
  await a.startApp()
  await a.cli(['pull'])
  const b = sim.newPc('B')
  await b.startApp()
  await b.cli(['pull'])
  sim.world.advance(60_000)
  return { a, b }
}
async function settleAll(...pcs: Pc[]): Promise<void> {
  for (let i = 0; i < 5; i++) {
    sim.world.advance(30_000)
    for (const pc of pcs) {
      await pc.runAppTimers(6000)
      await pc.tick()
      await pc.runAppTimers(6000)
    }
  }
}
const remote = async (f: string) => (await sim.remoteFiles()).get(`${DIR}/${f}`) ?? null
/** Fuzz seed 90380: a command uploads a line the app then deletes, before the app has pulled. */
async function deletedAfterCommand(backend: Backend): Promise<{ a: Pc; b: Pc }> {
  const { a, b } = await boot(backend)
  a.save(DIR, { 's1.md': S1.replace('item k1', 'item k1 w1') })
  await a.runAppTimers(6000)
  sim.world.advance(5000)
  await a.cli(['task', 'start', 'aaaaa', '--no-pull'])
  a.save(DIR, { 's1.md': `${a.readFile(`${DIR}/s1.md`)}`.split('\n').filter((l) => !l.includes('aaaaa')).join('\n') })
  return { a, b }
}

describe.each(['github', 'cloud'] as Backend[])('%s: a line the app deletes right after a command of the CLI uploaded it', (backend) => {
  it('stays deleted', async () => {
    const { a, b } = await deletedAfterCommand(backend)
    await settleAll(a, b)
    expect(await remote('s1.md')).not.toContain('item k3')
  })
})

describe('cloud: the CLI lost its bases, the app has its own', () => {
  it('a command that has to reconcile first keeps what the app has not sent', async () => {
    const { a, b } = await boot('cloud')
    for (const f of fs.readdirSync(a.userData)) {
      if (/^cli.*(state|base)/.test(f)) fs.rmSync(path.join(a.userData, f), { recursive: true })
    }
    b.save(DIR, { 's1.md': S1.replace('item k1', 'item k1 phone'), 's2.md': `phone line\n${S2}` })
    await b.runAppTimers(6000)
    sim.world.advance(5000)
    a.save(DIR, { 's1.md': `${S1}\n- [ ] TYPED1`, 's2.md': S2.replace('nota k8', 'nota k8 TYPED2') })
    await a.cli(['add', 'n9', '--title', 'Plan', '--section', 'Notes'])
    expect(a.readFile(`${DIR}/s1.md`)).toContain('TYPED1')
    expect(a.readFile(`${DIR}/s2.md`)).toContain('TYPED2')
  })
})
