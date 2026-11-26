// One base per disk (electron/baseStore.ts), with the REAL app and CLI engines on one
// disk (harness/sim.ts), on GitHub and on NoteFlow Cloud: the cases of the audit
// where a computer collided with itself (F6, F7) or forgot what it had sent (F11),
// and two pulls of the app at once (F15). Each one failed before the store.
import { describe, it, expect, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { Sim, type Backend, type Pc } from './harness/sim'
import { ROBOT } from './harness/doc'
import type { DiskNote } from '../../electron/noteFormat'

const DIR = 'plan-abc12345'
const T0 = '2026-11-20T10:00:00.000Z'
const S1 = ['- [ ] item k1', `- [ ] item k2 ${ROBOT}aaaaa:queued`, '- [ ] item k3', '- [ ] item k4'].join('\n')
const S2 = ['nota k7', 'nota k8'].join('\n')
const note: DiskNote = {
  id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0,
  sections: [{ id: 's1', name: 'Tasks', content: S1 }, { id: 's2', name: 'Notes', content: S2 }],
}
const MARK = /⚠️|Sync conflict|Conflicto/

let sim: Sim
afterEach(() => sim?.dispose())

async function boot(backend: Backend, b = true): Promise<{ a: Pc; b: Pc }> {
  sim = new Sim(backend, 11)
  await sim.seedNote(DIR, note)
  const a = sim.newPc('A')
  await a.startApp()
  await a.cli(['pull'])
  const other = sim.newPc('B')
  if (b) {
    await other.startApp()
    await other.cli(['pull'])
  }
  sim.world.advance(60_000)
  return { a, b: other }
}
const s1 = (pc: Pc) => pc.readFile(`${DIR}/s1.md`) ?? ''
const remote = async (f = 's1.md') => (await sim.remoteFiles()).get(`${DIR}/${f}`) ?? ''
/** Lets the app's debounced pushes go and runs `rounds` sync cycles of each computer. */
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
/** What the editor does: saves on top of what is on disk now. */
const type = (pc: Pc, from: string, to: string) => expect(pc.save(DIR, { 's1.md': s1(pc).replace(from, to) })).toBe(true)

describe.each(['github', 'cloud'] as Backend[])('%s', (backend) => {
  it('F6a: a save on top of what a command of the CLI uploaded goes up as it is', async () => {
    const { a, b } = await boot(backend)
    await a.cli(['task', 'start', 'aaaaa', '--no-pull'])
    expect(s1(a)).toContain('aaaaa:running')
    type(a, 'item k3', 'item k3 mine') // the line next to the agent's, before the app's next pull
    await settle(a, b)
    expect(await remote()).toBe(S1.replace('aaaaa:queued', 'aaaaa:running').replace('item k3', 'item k3 mine'))
    expect(s1(b)).toBe(await remote())
  })

  it("F6b: a save on top of what a pull of the CLI brought (another device's) goes up as it is", async () => {
    const { a, b } = await boot(backend)
    expect(b.save(DIR, { 's1.md': S1.replace('item k1', 'item k1 phone') })).toBe(true)
    await b.runAppTimers(6000)
    sim.world.advance(5000)
    await a.cli(['pull'])
    expect(s1(a)).toContain('item k1 phone')
    type(a, 'item k1 phone', 'item k1 phone and mine')
    await settle(a, b)
    expect(await remote()).toBe(S1.replace('item k1', 'item k1 phone and mine'))
    expect(await remote()).not.toMatch(MARK)
  })

  it('F6c: task start in the section being typed: both, no block', async () => {
    const { a, b } = await boot(backend)
    type(a, 'item k4', 'item k4 typed') // in the debounce
    await a.cli(['task', 'start', 'aaaaa', '--no-pull'])
    type(a, 'item k4 typed', 'item k4 typed more')
    await settle(a, b)
    expect(await remote()).toBe(S1.replace('aaaaa:queued', 'aaaaa:running').replace('item k4', 'item k4 typed more'))
  })

  it('F7: a command over what the app pulled (the CLI never saw it) changes only its line', async () => {
    const { a, b } = await boot(backend)
    expect(b.save(DIR, { 's1.md': S1.replace('- [ ] item k1', '- [x] item k1') })).toBe(true)
    await b.runAppTimers(6000)
    sim.world.advance(5000)
    await a.pull() // the app brings it; the CLI has not seen it
    expect(s1(a)).toContain('[x] item k1')
    expect(b.save(DIR, { 's1.md': s1(b).replace('item k3', 'item k3 phone') })).toBe(true)
    await b.runAppTimers(6000)
    sim.world.advance(5000)
    await a.cli(['task', 'start', 'aaaaa', '--no-pull'])
    await settle(a, b)
    const text = await remote()
    expect(text).not.toMatch(MARK)
    expect(text).toContain('[x] item k1')
    expect(text).toContain('item k3 phone')
    expect(text).toContain('aaaaa:running')
    expect(text.match(/aaaaa/g)).toHaveLength(1)
  })

  it('F11, app: an upload whose answer was lost, then the app restarts and the line is edited: no block', async () => {
    const { a, b } = await boot(backend)
    type(a, 'item k1', 'item k1 v1')
    // The upload of s1.md reaches the server; its answer never comes back.
    await a.runAppTimers(6000, { faults: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 'lost' as const])) })
    type(a, 'item k1 v1', 'item k1 v2') // still in its debounce when the app goes
    a.killApp()
    await a.startApp()
    await settle(a, b)
    expect(await remote()).toBe(S1.replace('item k1', 'item k1 v2'))
    expect(s1(b)).toBe(await remote())
  })

  it('F11, CLI: a command killed after its upload, before it saved its base; the line edited after: no block', async () => {
    const { a, b } = await boot(backend, false)
    await a.cli(['add', 'first line', '--title', 'Plan', '--section', 'Notes'])
    // Killed while the answer of its upload travels: the server has it, the base is not saved.
    let killed = false
    for (let n = 1; n < 30 && !killed; n++) {
      const before = await remote('s2.md')
      const run = await a.cli(['add', `second ${n}`, '--title', 'Plan', '--section', 'Notes'], { holdRes: [n] })
      if (run.op.state !== 'running') break
      killed = (await remote('s2.md')) !== before
      sim.world.kill(run.proc)
      await a.cliResume(run)
    }
    await a.cli(['add', 'third line', '--title', 'Plan', '--section', 'Notes'])
    await settle(a)
    const text = await remote('s2.md')
    expect(text).not.toMatch(MARK)
    expect(text).toContain('third line')
    expect(text.match(/first line/g)).toHaveLength(1)
    void b
  })

  it('F11, CLI: the answer of its upload lost, the next command on the same line: no block', async () => {
    const { a, b } = await boot(backend, false)
    const faults = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, 'lost' as const]))
    await a.cli(['task', 'report', 'aaaaa', 'first progress'], { faults })
    await a.cli(['task', 'report', 'aaaaa', 'second progress'])
    await a.cli(['pull'])
    await settle(a)
    expect(await remote('agent.md')).not.toMatch(MARK)
    expect(await remote()).not.toMatch(MARK)
    void b
  })
})

describe('F15: two pulls of the app at once (the conflict one and the manual one)', () => {
  it.each(['github', 'cloud'] as Backend[])('%s: the second one waits for the first: no request of it meanwhile, and no block', async (backend) => {
    const { a, b } = await boot(backend)
    type(a, 'item k4', 'item k4 mine') // a change here, not sent
    expect(b.save(DIR, { 's1.md': S1.replace('item k1', 'item k1 r1') })).toBe(true)
    await b.runAppTimers(6000)
    sim.world.advance(5000)
    const first = await a.pull({ holdRes: [1] })
    expect(first?.state).toBe('running')
    expect(b.save(DIR, { 's1.md': s1(b).replace('item k1 r1', 'item k1 r2') })).toBe(true)
    await b.runAppTimers(6000)
    sim.world.advance(5000)
    const second = await a.pull()
    expect(second?.state).toBe('running') // waiting for the first one, not reading on its own
    await sim.world.resume(first!)
    if (second?.state === 'running') await sim.world.resume(second)
    await settle(a, b)
    const text = await remote()
    expect(text).not.toMatch(MARK)
    expect(text).toContain('item k1 r2')
    expect(text).toContain('item k4 mine')
  })
})

describe('the bases read from the copy of the store (its file unusable) authorize no local deletion', () => {
  it('github: a note deleted there is kept here and goes up again', async () => {
    const { a } = await boot('github', false)
    for (const f of ['note.md', 's1.md', 's2.md']) sim.gh.remove(`${DIR}/${f}`)
    const root = path.join(a.userData, 'sync-bases')
    for (const key of fs.readdirSync(root)) {
      expect(fs.existsSync(path.join(root, key, 'state.json.bak'))).toBe(true)
      fs.writeFileSync(path.join(root, key, 'state.json'), '{"version":1,"fil')
    }
    a.killApp()
    await a.startApp()
    await settle(a)
    expect(a.readFile(`${DIR}/s1.md`)).toBe(S1)
    expect(await remote()).toBe(S1)
  })
})

describe('Cloud: a note deleted there is removed here only as it was when that was decided (I3)', () => {
  it('a report the CLI writes in the folder at any moment of the pull survives', async () => {
    let checked = 0
    for (let step = 1; step <= 40; step++) {
      const { a, b } = await boot('cloud')
      // B deletes the note (its tombstones go up).
      const files = Object.fromEntries(['note.md', 's1.md', 's2.md'].map((f) => [`${DIR}/${f}`, b.readFile(`${DIR}/${f}`) as string]))
      fs.rmSync(path.join(b.notesDir, DIR), { recursive: true, force: true })
      await sim.world.exec(b.appProc, () => b.app.scheduleDeleteDir(DIR, files))
      sim.world.advance(5000)
      const report = path.join(a.notesDir, DIR, 'agent.md')
      const lockFile = path.join(a.userData, 'agent-locks', `${encodeURIComponent(DIR)}.lock`)
      let wrote = false
      const op = await a.pull({ diskHooks: { [step]: () => {
        // As the CLI does: only with the note's lock free (it waits for it otherwise).
        if (!fs.existsSync(path.join(a.notesDir, DIR)) || fs.existsSync(lockFile)) return
        fs.writeFileSync(report, 'the agent wrote this' + String.fromCharCode(10))
        wrote = true
      } } })
      if (op && op.state === 'running') await sim.world.resume(op)
      if (wrote) {
        checked++
        // Kept here, or the deletion waits for the next pull: never removed with the folder unread.
        expect(fs.existsSync(report), `hook at disk step ${step}`).toBe(true)
      }
      sim.dispose()
      if (!wrote && step > 3) break
    }
    expect(checked).toBeGreaterThan(0)
  }, 300_000)
})

describe.each(['github', 'cloud'] as Backend[])('%s: the bases can not be read while a command runs (R2-3)', (backend) => {
  it('a command of a new process with the state file busy stops before writing: nothing merged without the bases', async () => {
    const { a, b } = await boot(backend)
    expect(b.save(DIR, { 's1.md': S1.replace('- [ ] item k1', '- [x] item k1') })).toBe(true)
    await b.runAppTimers(6000)
    sim.world.advance(5000)
    await a.pull()
    expect(b.save(DIR, { 's1.md': s1(b).replace('item k3', 'item k3 phone') })).toBe(true)
    await b.runAppTimers(6000)
    sim.world.advance(5000)
    const read = fs.readFileSync
    const busy = vi.spyOn(fs, 'readFileSync').mockImplementation(((p: fs.PathOrFileDescriptor, o?: unknown) => {
      if (String(p).includes('sync-bases') && path.basename(String(p)) === 'state.json') throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
      return read(p, o as never)
    }) as typeof fs.readFileSync)
    let run
    try {
      run = await a.cli(['task', 'start', 'aaaaa', '--no-pull'])
    } finally {
      busy.mockRestore()
    }
    // (I5) Bases that can not be read are not "none": the command stops before it writes
    // anything — never a reading of the note without them, merged two-way.
    expect(run!.exitCode, a.cliLogs.join('\n')).not.toBe(0)
    expect(a.cliLogs.at(-1)).toContain("can't be read now")
    expect(s1(a)).not.toContain('aaaaa:running')
    expect(await remote()).not.toContain('aaaaa:running')
    // Readable again: the command goes through, merged with its bases.
    await a.cli(['task', 'start', 'aaaaa', '--no-pull'])
    await settle(a, b)
    const text = await remote()
    expect(text).not.toMatch(MARK)
    expect(text).toContain('[x] item k1')
    expect(text).toContain('item k3 phone')
    expect(text).toContain('aaaaa:running')
  })
})

describe.each(['github', 'cloud'] as Backend[])('%s: the store can not be read during a pull (R2-4)', (backend) => {
  it('a note deleted there is not removed here on an earlier reading of the bases: it waits until they can be read', async () => {
    const { a, b } = await boot(backend)
    const files = Object.fromEntries(['note.md', 's1.md', 's2.md'].map((f) => [`${DIR}/${f}`, b.readFile(`${DIR}/${f}`) as string]))
    fs.rmSync(path.join(b.notesDir, DIR), { recursive: true, force: true })
    await sim.world.exec(b.appProc, () => b.app.scheduleDeleteDir(DIR, files))
    sim.world.advance(5000)
    const read = fs.readFileSync
    const busy = vi.spyOn(fs, 'readFileSync').mockImplementation(((p: fs.PathOrFileDescriptor, o?: unknown) => {
      if (String(p).includes('sync-bases') && path.basename(String(p)) === 'state.json') throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
      return read(p, o as never)
    }) as typeof fs.readFileSync)
    // Another process replaces the file meanwhile (what it wrote can't be read yet).
    const root = path.join(a.userData, 'sync-bases')
    const later = new Date(Date.now() + 60_000)
    for (const key of fs.readdirSync(root)) fs.utimesSync(path.join(root, key, 'state.json'), later, later)
    try {
      for (let i = 0; i < 3; i++) {
        await a.pull()
        sim.world.advance(30_000)
      }
    } finally {
      busy.mockRestore()
    }
    expect(a.readFile(`${DIR}/s1.md`)).toBe(S1)
    await settle(a)
    expect(a.readFile(`${DIR}/s1.md`)).toBeNull()
  })
})
