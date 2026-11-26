// The shared bases (electron/baseStore.ts) next to the app and the CLI of EARLIER
// versions on the same computer — their real files, taken from git: the app 2.3.0
// (v2.3.0), the CLI 2.25.1 (39348e6^) and 2.26.0 (a3d1c58^). The upgrade imports
// their state files; an earlier version still finds its own (a copy of the bases
// is kept there), and what it does in between is imported again.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { Sim, type Backend, type Pc } from './harness/sim'
import type { DiskNote } from '../../electron/noteFormat'

const ROOT = path.resolve(__dirname, '../..')
const OLD = path.join(__dirname, '.old-versions') // inside the repo: the old engines resolve its node_modules
const OLD_APP = path.join(OLD, 'app-2.3.0', 'electron')
const OLD_CLI = { '2.25.1': path.join(OLD, 'cli-2.25.1.js'), '2.26.0': path.join(OLD, 'cli-2.26.0.js') }

function extract(): void {
  {
    fs.mkdirSync(path.join(OLD, 'app-2.3.0'), { recursive: true })
    const tar = path.join(OLD, 'app.tar')
    fs.writeFileSync(tar, execFileSync('git', ['archive', '--format=tar', 'v2.3.0', 'electron'], { cwd: ROOT, maxBuffer: 256 * 1024 * 1024 }))
    // (A relative name, from its folder: Git's tar reads 'C:' as a remote host.)
    execFileSync('tar', ['-xf', 'app.tar', '-C', 'app-2.3.0'], { cwd: OLD })
    const show = (spec: string) => execFileSync('git', ['show', spec], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 })
    fs.writeFileSync(OLD_CLI['2.25.1'], show('39348e6^:cli/noteflow.js'))
    fs.writeFileSync(OLD_CLI['2.26.0'], show('a3d1c58^:cli/noteflow.js'))
    if (!fs.existsSync(path.join(OLD_APP, 'githubSync.ts'))) throw new Error('the app 2.3.0 could not be extracted')
  }
}

beforeAll(() => extract(), 180_000) // fails (never passes empty) when the old files can't be had
afterAll(() => fs.rmSync(OLD, { recursive: true, force: true, maxRetries: 3 }))

const DIR = 'plan-abc12345'
const T0 = '2026-11-20T10:00:00.000Z'
const S1 = ['- [ ] item k1', '- [ ] item k2', '- [ ] item k3', '- [ ] item k4'].join('\n')
const note: DiskNote = {
  id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0,
  sections: [{ id: 's1', name: 'Tasks', content: S1 }, { id: 's2', name: 'Notes', content: 'nota k7' }],
}
const MARK = /⚠️|Sync conflict/

let sim: Sim
afterEach(() => sim?.dispose())
const s1 = (pc: Pc) => pc.readFile(`${DIR}/s1.md`) ?? ''
const remote = async () => (await sim.remoteFiles()).get(`${DIR}/s1.md`) ?? ''
async function settle(...pcs: Pc[]): Promise<void> {
  for (let i = 0; i < 4; i++) {
    sim.world.advance(30_000)
    for (const pc of pcs) {
      if (!pc.appRunning) continue
      await pc.runAppTimers(6000)
      await pc.tick()
      await pc.runAppTimers(6000)
    }
  }
}
const edit = (pc: Pc, from: string, to: string) => expect(pc.save(DIR, { 's1.md': s1(pc).replace(from, to) })).toBe(true)
/** Another device's change, up. */
async function phone(b: Pc, from: string, to: string): Promise<void> {
  edit(b, from, to)
  await b.runAppTimers(6000)
  sim.world.advance(5000)
}

describe.each(['github', 'cloud'] as Backend[])('%s', (backend) => {
  async function boot(appDir?: string, cliPath?: string): Promise<{ a: Pc; b: Pc }> {
    sim = new Sim(backend, 21)
    await sim.seedNote(DIR, note)
    const a = sim.newPc('A')
    await a.startApp(appDir)
    await a.cli(['pull'], {}, cliPath)
    const b = sim.newPc('B')
    await b.startApp()
    await b.cli(['pull'])
    sim.world.advance(60_000)
    return { a, b }
  }

  it('upgrade from the app 2.3.0 and the CLI 2.25.1: their bases are taken, nothing collides', async () => {
    const { a, b } = await boot(OLD_APP, OLD_CLI['2.25.1'])
    await phone(b, 'item k1', 'item k1 phone')
    await a.pull() // the old app brings it; its old CLI has not seen it
    a.killApp()
    await a.startApp() // this version
    edit(a, 'item k3', 'item k3 mine')
    await a.cli(['add', 'from the agent', '--title', 'Plan', '--section', 'Tasks'])
    await settle(a, b)
    const text = await remote()
    expect(text).not.toMatch(MARK)
    for (const t of ['item k1 phone', 'item k3 mine', 'from the agent']) expect(text).toContain(t)
    expect(s1(b)).toBe(text)
  })

  it.each(['2.25.1', '2.26.0'] as const)('the CLI %s next to this app: what it uploads becomes the base here too', async (version) => {
    const { a, b } = await boot()
    await a.cli(['add', 'old cli line', '--title', 'Plan', '--section', 'Tasks'], {}, OLD_CLI[version])
    edit(a, 'item k2', 'item k2 mine') // on top of what it uploaded, before the app's next pull
    await phone(b, 'item k4', 'item k4 phone')
    await settle(a, b)
    const text = await remote()
    expect(text).not.toMatch(MARK)
    for (const t of ['old cli line', 'item k2 mine', 'item k4 phone']) expect(text).toContain(t)
    expect(text.match(/old cli line/g)).toHaveLength(1)
  })

  it('back to the app 2.3.0 for a while, and up again: nothing lost, nothing doubled', async () => {
    const { a, b } = await boot()
    edit(a, 'item k1', 'item k1 new')
    await settle(a, b)
    a.killApp()
    await a.startApp(OLD_APP) // the earlier version finds its state
    edit(a, 'item k2', 'item k2 old app')
    await phone(b, 'item k4', 'item k4 phone')
    await settle(a, b)
    a.killApp()
    await a.startApp() // this one again: what the old one did is imported
    edit(a, 'item k3', 'item k3 new again')
    await a.cli(['add', 'agent line', '--title', 'Plan', '--section', 'Tasks'])
    await settle(a, b)
    const text = await remote()
    expect(text).not.toMatch(MARK)
    for (const t of ['item k1 new', 'item k2 old app', 'item k4 phone', 'item k3 new again', 'agent line']) expect(text).toContain(t)
    expect(s1(a)).toBe(text)
  })
})
