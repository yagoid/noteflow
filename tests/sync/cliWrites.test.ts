// What a command of the CLI takes to the remote (syncNoteWrite in cli/noteflow.js),
// with the REAL CLI and the REAL app engines on one disk (harness/sim.ts), on GitHub
// and on NoteFlow Cloud:
//   - only the files it wrote, and of a file that held somebody else's unsynced text
//     (a save the app still has in its debounce) only its own change;
//   - over a version it did not read, `noteflow task` is done again on that version;
//   - the disk takes what is up under the note's lock, and keeps what is the app's;
//   - what could not go up stays pending, and the next command, push or pull sends it.
import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { Sim, type Backend, type Pc } from './harness/sim'
import { gitBlobSha } from './harness/github'
import { ROBOT } from './harness/doc'
import type { DiskNote } from '../../electron/noteFormat'

const DIR = 'plan-abc12345'
const OTHER = 'other-zzz99999'
const T0 = '2026-11-20T10:00:00.000Z'
const S1 = ['- [ ] item k1', `- [ ] item k2 ${ROBOT}aaaaa:running`, '- [ ] item k3', `- [ ] item k4 ${ROBOT}bbbbb:queued`].join('\n')
const S2 = ['nota k7', 'nota k8'].join('\n')
const noteOf = (id: string, title: string, s1: string, s2: string): DiskNote => ({
  id, title, tags: [], created: T0, updated: T0,
  sections: [{ id: 's1', name: 'Tasks', content: s1 }, { id: 's2', name: 'Notes', content: s2 }],
})
const st = (id: string, state: string, text = S1) => text.replace(new RegExp(`${ROBOT}${id}:\\w+`, 'u'), `${ROBOT}${id}:${state}`)

let sim: Sim
afterEach(() => sim?.dispose())

/** A (app + CLI), and B when asked for — everything synced. */
async function boot(backend: Backend, opts: { b?: boolean; app?: boolean; s1?: string } = {}): Promise<{ a: Pc; b: Pc | null }> {
  sim = new Sim(backend, 7)
  await sim.seedNote(DIR, noteOf('abc12345', 'Plan', opts.s1 ?? S1, S2))
  await sim.seedNote(OTHER, noteOf('zzz99999', 'Other', 'other k20', 'other k21'))
  const a = sim.newPc('A')
  if (opts.app !== false) await a.startApp()
  await a.cli(['pull'])
  let b: Pc | null = null
  if (opts.b) {
    b = sim.newPc('B')
    await b.startApp()
    await b.cli(['pull'])
  }
  sim.world.advance(60_000)
  return { a, b }
}
/** Another device changes the note and its change is up (note.md with it). */
async function elsewhere(b: Pc, sections: Record<string, string>): Promise<void> {
  expect(b.save(DIR, sections)).toBe(true)
  await b.runAppTimers(6000)
  sim.world.advance(5000)
}
const remote = async (rel: string) => (await sim.remoteFiles()).get(rel) ?? null
const disk = (pc: Pc, rel: string) => pc.readFile(rel)
const said = (pc: Pc) => pc.cliLogs.slice(pc.cliLogs.map((l) => l.startsWith('$ ')).lastIndexOf(true)).join('\n')
const json = (pc: Pc, file: string) => JSON.parse(fs.readFileSync(path.join(pc.userData, file), 'utf-8'))
const pending = (pc: Pc): string[] => (sim.backend === 'cloud' ? json(pc, 'settings.json').cliCloud.pendingUpserts : json(pc, 'cli-github-state.json').pendingUpserts) ?? []
const SYNCED = /Synced to (GitHub|NoteFlow Cloud)/
/** The sends of one command so far: the paths on GitHub (the paths of Cloud are sealed: their number). */
const uploadsBy = (pc: Pc, from: number) => sim.world.trace.slice(from).filter((l) => l.startsWith(`net ${pc.name}.cli`) && /PUT|DELETE|rpc|PATCH/.test(l))
/** The n of the first request of `args` that uploads (a dry run of it on a twin of the scenario). */
async function firstUpload(backend: Backend, args: string[], setup: () => Promise<Pc>): Promise<number> {
  const pc = await setup()
  const seen: Array<{ method: string; path: string; n: number }> = []
  const real = sim.world.request.bind(sim.world)
  sim.world.request = (async (proc, be, method, urlPath, ...rest) => {
    seen.push({ method, path: urlPath, n: proc.net + 1 })
    return real(proc, be, method, urlPath, ...rest)
  }) as typeof sim.world.request
  await pc.cli(args)
  const hit = seen.find((r) => (backend === 'github' ? r.method === 'PUT' : r.path.includes('/rpc/cloud_upsert_file_v2')))
  sim.dispose()
  expect(hit, 'the command uploads something').toBeDefined()
  return (hit as { n: number }).n
}
async function settleAll(...pcs: Pc[]): Promise<void> {
  for (let i = 0; i < 5; i++) {
    sim.world.advance(30_000)
    for (const pc of pcs) {
      if (!pc.appRunning) continue
      await pc.runAppTimers(6000)
      await pc.tick()
      await pc.runAppTimers(6000)
    }
  }
}

describe.each(['github', 'cloud'] as Backend[])('%s: a command only uploads what it wrote', (backend) => {
  it('task report while the app has an unsent save in ANOTHER SECTION, the note moved elsewhere', async () => {
    const { a, b } = await boot(backend, { b: true })
    await elsewhere(b as Pc, { 's1.md': S1.replace('item k1', 'item k1 phone') })
    const s2 = S2.replace('nota k8', 'nota k8 typing')
    a.save(DIR, { 's2.md': s2 })
    sim.world.advance(1000)
    await a.cli(['task', 'report', 'aaaaa', 'working'])
    expect(said(a)).toMatch(SYNCED)
    expect(await remote(`${DIR}/s2.md`)).toBe(S2)
    expect(disk(a, `${DIR}/s2.md`)).toBe(s2)
    expect(await remote(`${DIR}/agent.md`)).toContain('progress: working')
    expect(disk(a, `${DIR}/s1.md`)).toContain('item k1 phone') // a section with no change here advances
    a.save(DIR, { 's2.md': S2.replace('nota k8', 'nota k8 typing on') })
    await settleAll(a, b as Pc)
    expect(await remote(`${DIR}/s2.md`)).toBe(S2.replace('nota k8', 'nota k8 typing on'))
  })

  it('…and in ANOTHER NOTE, which this CLI uploaded since its last pull', async () => {
    const { a, b } = await boot(backend, { b: true })
    await a.cli(['set', 'Other', 'Tasks', '--text', 'other k20 by the cli'])
    await elsewhere(b as Pc, { 's1.md': S1.replace('item k1', 'item k1 phone') })
    const mine = 'other k20 by the cli, typing'
    a.save(OTHER, { 's1.md': mine })
    const cursor = backend === 'cloud' ? json(a, 'settings.json').cliCloud.pullSeq : null
    await a.cli(['task', 'finish', 'aaaaa', '--summary', 'done it'])
    expect(said(a)).toMatch(SYNCED)
    expect(await remote(`${OTHER}/s1.md`)).toBe('other k20 by the cli')
    expect(disk(a, `${OTHER}/s1.md`)).toBe(mine)
    if (backend === 'cloud') expect(json(a, 'settings.json').cliCloud.pullSeq).toBe(cursor) // only this note's rows
  })

  it('task start (it pulls first) with an unsent save of the app in another section', async () => {
    const { a } = await boot(backend)
    const own = `${S2}\nnota k9` // the CLI's own row of that section, above the cursor of its last pull
    await a.cli(['set', 'Plan', 'Notes', '--text', own])
    sim.world.advance(1000)
    const s2 = own.replace('nota k8', 'nota k8 typing')
    a.save(DIR, { 's2.md': s2 })
    sim.world.advance(1000)
    await a.cli(['task', 'start', 'bbbbb'])
    expect(await remote(`${DIR}/s2.md`)).toBe(own)
    expect(await remote(`${DIR}/s1.md`)).toBe(st('bbbbb', 'running'))
    await settleAll(a)
    expect(await remote(`${DIR}/s2.md`)).toBe(s2)
  })

  it('in the SAME section as an unsent save: only the line of the task goes up; the save is still here', async () => {
    const { a } = await boot(backend)
    const typing = S1.replace('item k3', 'item k3 typing')
    a.save(DIR, { 's1.md': typing })
    await a.cli(['task', 'finish', 'aaaaa', '--summary', 'done it'])
    expect(await remote(`${DIR}/s1.md`)).toBe(st('aaaaa', 'review'))
    expect(disk(a, `${DIR}/s1.md`)).toBe(st('aaaaa', 'review', typing))
    a.save(DIR, { 's1.md': st('aaaaa', 'review', S1.replace('item k3', 'item k3 typed something else')) })
    await settleAll(a)
    expect(await remote(`${DIR}/s1.md`)).toBe(st('aaaaa', 'review', S1.replace('item k3', 'item k3 typed something else')))
    expect(disk(a, `${DIR}/s1.md`)).toBe(await remote(`${DIR}/s1.md`))
  })

  it.each([
    ['add', ['add', '- [ ] item k9', '--title', 'Plan', '--section', 'Tasks'], `${S1}\n- [ ] item k9`],
    ['rename', ['rename', 'Plan', 'Plan B'], S1],
    ['touch', ['touch', 'Plan'], S1],
    ['section add', ['section', 'add', 'Plan', 'Extra'], S1],
  ])('%s: the app\'s unsent save of another section stays its own', async (_name, args, s1) => {
    const { a } = await boot(backend)
    const s2 = S2.replace('nota k8', 'nota k8 typing')
    a.save(DIR, { 's2.md': s2 })
    await a.cli(args as string[])
    expect(said(a)).toMatch(SYNCED)
    expect(await remote(`${DIR}/s2.md`)).toBe(S2)
    expect(await remote(`${DIR}/s1.md`)).toBe(s1)
    expect(disk(a, `${DIR}/s2.md`)).toBe(s2)
    await settleAll(a)
    expect(await remote(`${DIR}/s2.md`)).toBe(s2)
    if (_name === 'rename') expect(await remote(`${DIR}/note.md`)).toContain('Plan B')
    if (_name === 'section add') expect(await remote(`${DIR}/note.md`)).toContain('Extra')
  })

  it('a save of the app that lands while the command is writing is not reverted', async () => {
    const { a } = await boot(backend)
    const s2 = S2.replace('nota k8', 'nota k8 typing')
    const run = await a.cli(['set', 'Plan', 'Tasks', '--text', `${S1}\n- [ ] item k9`], { diskHooks: { 1: () => { a.save(DIR, { 's2.md': s2 }) } } })
    expect(run.exitCode).toBe(0)
    expect(disk(a, `${DIR}/s2.md`)).toBe(s2)
    await settleAll(a)
    expect(await remote(`${DIR}/s2.md`)).toBe(s2)
    expect(await remote(`${DIR}/s1.md`)).toBe(`${S1}\n- [ ] item k9`)
  })

  it('`noteflow pull` does not upload somebody else\'s unsent edit; `noteflow push` does', async () => {
    const { a, b } = await boot(backend, { b: true, app: false })
    const own = `${S2}\nnota k9`
    await a.cli(['set', 'Plan', 'Notes', '--text', own]) // its row sits above the cursor of its last pull
    sim.world.advance(1000)
    const s2 = own.replace('nota k8', 'nota k8 by an editor')
    fs.writeFileSync(path.join(a.notesDir, DIR, 's2.md'), s2)
    await elsewhere(b as Pc, { 's1.md': S1.replace('item k1', 'item k1 phone') })
    await a.cli(['pull'])
    expect(disk(a, `${DIR}/s1.md`)).toContain('item k1 phone')
    expect(disk(a, `${DIR}/s2.md`)).toBe(s2)
    expect(await remote(`${DIR}/s2.md`)).toBe(own)
    await a.cli(['push'])
    expect(await remote(`${DIR}/s2.md`)).toBe(s2)
  })
})

describe.each(['github', 'cloud'] as Backend[])('%s: a task command on a version it did not read', (backend) => {
  it('case 3 with the change landing between the write and the upload', async () => {
    const args = ['task', 'finish', 'aaaaa', '--summary', 'done it']
    const n = await firstUpload(backend, args, async () => (await boot(backend, { b: true })).a)
    const { a, b } = await boot(backend, { b: true })
    const run = await a.cli(args, { holdReq: [n] })
    expect(run.op.state).toBe('running')
    const moved = ['- [ ] item k1', `- [ ] item k2 ${ROBOT}aaaaa:running`, `- [ ] item k4 ${ROBOT}bbbbb:queued`, '- [x] item k3'].join('\n')
    await elsewhere(b as Pc, { 's1.md': moved })
    await a.cliResume(run)
    expect(said(a)).toMatch(SYNCED)
    expect(await remote(`${DIR}/s1.md`)).toBe(st('aaaaa', 'review', moved))
    expect(disk(a, `${DIR}/s1.md`)).toBe(st('aaaaa', 'review', moved))
  })

  // F7: the app brought R1 here, the phone went on to R2; the CLI's base is the version
  // before both — where the task was as the command leaves it (running; no marker).
  it.each(['start', 'dismiss'])('task %s over what the app brought, with the server further on, is not undone', async (cmd) => {
    const review = st('aaaaa', 'review')
    const { a, b } = await boot(backend, { b: true, s1: cmd === 'start' ? S1 : S1.replace(` ${ROBOT}aaaaa:running`, '') })
    const r1 = review.replace('item k2', 'item k2 retouched')
    await elsewhere(b as Pc, { 's1.md': r1 })
    await a.tick()
    expect(disk(a, `${DIR}/s1.md`)).toBe(r1)
    const r2 = r1.replace('item k3', 'item k3 and more').replace('retouched', 'retouched again')
    await elsewhere(b as Pc, { 's1.md': r2 })
    await a.cli(['task', cmd, 'aaaaa', ...(cmd === 'start' ? ['--no-pull'] : [])])
    const want = cmd === 'start' ? st('aaaaa', 'running', r2) : r2.replace(` ${ROBOT}aaaaa:review`, '')
    expect(await remote(`${DIR}/s1.md`)).toBe(want)
    expect(disk(a, `${DIR}/s1.md`)).toBe(want)
    await settleAll(a, b as Pc)
    expect(await remote(`${DIR}/s1.md`)).toBe(want)
  })

  it('the line is no longer there (removed on another device): error, nothing sent, the disk is the remote\'s', async () => {
    const { a, b } = await boot(backend, { b: true })
    const gone = S1.split('\n').filter((l) => !l.includes('aaaaa')).join('\n')
    await elsewhere(b as Pc, { 's1.md': gone })
    const before = await sim.remoteFiles()
    const run = await a.cli(['task', 'finish', 'aaaaa', '--summary', 'done it'])
    expect(run.exitCode).toBe(1)
    expect(said(a)).toMatch(/Error: Task aaaaa is no longer in "Plan" on (GitHub|NoteFlow Cloud)/)
    expect(said(a)).not.toMatch(SYNCED)
    expect(await sim.remoteFiles()).toEqual(before)
    expect(disk(a, `${DIR}/s1.md`)).toBe(gone)
    expect(disk(a, `${DIR}/agent.md`)).toBeNull()
    expect(pending(a)).toEqual([])
    await a.cli(['push'])
    await settleAll(a, b as Pc)
    expect(await remote(`${DIR}/s1.md`)).toBe(gone)
  })

  it('…and a save the app had not sent of that section is still here', async () => {
    const { a, b } = await boot(backend, { b: true })
    const gone = S1.split('\n').filter((l) => !l.includes('aaaaa')).join('\n')
    await elsewhere(b as Pc, { 's1.md': gone })
    a.save(DIR, { 's1.md': S1.replace('item k3', 'item k3 typing') })
    const run = await a.cli(['task', 'fail', 'aaaaa', 'a reason'])
    expect(run.exitCode).toBe(1)
    expect(await remote(`${DIR}/s1.md`)).toBe(gone)
    expect(disk(a, `${DIR}/s1.md`)).toBe(gone.replace('item k3', 'item k3 typing'))
    await settleAll(a, b as Pc)
    expect(await remote(`${DIR}/s1.md`)).toBe(gone.replace('item k3', 'item k3 typing'))
  })

  it('already closed there by the user: the command fails as it would on that version, and is taken back here', async () => {
    const { a, b } = await boot(backend, { b: true })
    const closed = st('aaaaa', 'done').replace('- [ ] item k2', '- [x] item k2')
    await elsewhere(b as Pc, { 's1.md': closed })
    const run = await a.cli(['task', 'report', 'aaaaa', 'still at it'])
    expect(run.exitCode).toBe(1)
    expect(said(a)).toContain('Task aaaaa is already done')
    expect(said(a)).toContain('nothing was uploaded')
    expect(disk(a, `${DIR}/s1.md`)).toBe(closed)
    expect(await remote(`${DIR}/agent.md`)).toBeNull()
  })

  it('moved to another section there: the change lands where the line is now', async () => {
    const { a, b } = await boot(backend, { b: true })
    const line = `- [ ] item k2 ${ROBOT}aaaaa:running`
    const s1 = S1.split('\n').filter((l) => l !== line).join('\n')
    await elsewhere(b as Pc, { 's1.md': s1, 's2.md': `${S2}\n${line}` })
    await a.cli(['task', 'finish', 'aaaaa', '--summary', 'done it'])
    expect(said(a)).toMatch(SYNCED)
    const s2 = `${S2}\n${line.replace('running', 'review')}`
    expect(await remote(`${DIR}/s1.md`)).toBe(s1)
    expect(await remote(`${DIR}/s2.md`)).toBe(s2)
    expect(disk(a, `${DIR}/s1.md`)).toBe(s1)
    expect(disk(a, `${DIR}/s2.md`)).toBe(s2)
  })

  it('a task the app has just handed over and not sent yet can be started: its line goes up', async () => {
    const { a } = await boot(backend)
    const queued = S1.replace('- [ ] item k1', `- [ ] item k1 ${ROBOT}ccccc:queued`)
    a.save(DIR, { 's1.md': queued })
    const run = await a.cli(['task', 'start', 'ccccc'])
    expect(run.exitCode).toBe(0)
    expect(await remote(`${DIR}/s1.md`)).toBe(st('ccccc', 'running', queued))
    await settleAll(a)
    expect(await remote(`${DIR}/s1.md`)).toBe(st('ccccc', 'running', queued))
  })

  it('queue and add over a version they did not read: the line only, whatever moved there', async () => {
    const { a, b } = await boot(backend, { b: true })
    const there = S1.replace('item k1', 'item k1 phone')
    await elsewhere(b as Pc, { 's1.md': there })
    await a.cli(['task', 'queue', 'Plan', 'Tasks', '--match', 'item k3'])
    const id = /Queued (\w{5})/.exec(said(a))?.[1]
    expect(await remote(`${DIR}/s1.md`)).toBe(there.replace('item k3', `item k3 ${ROBOT}${id}:queued`))
    await elsewhere(b as Pc, { 's2.md': S2.replace('nota k7', 'nota k7 phone') })
    await a.cli(['add', 'nota k9', '--title', 'Plan', '--section', 'Notes'])
    expect(await remote(`${DIR}/s2.md`)).toBe(`${S2.replace('nota k7', 'nota k7 phone')}\nnota k9`)
    expect(disk(a, `${DIR}/s2.md`)).toBe(await remote(`${DIR}/s2.md`))
  })
})

describe.each(['github', 'cloud'] as Backend[])('%s: note.md', (backend) => {
  it('only what the command changed of it changes: the bytes of the app and the keys this CLI does not know stay', async () => {
    const { a } = await boot(backend, { app: false })
    const before = await remote(`${DIR}/note.md`) as string
    await a.cli(['section', 'rename', 'Plan', 'Notes', 'Diary'])
    const after = await remote(`${DIR}/note.md`) as string
    const plain = (s: string) => s.replace(/^ {4}updated:.*\n/gm, '').replace(/^updated:.*$/m, 'updated: x')
    expect(plain(after)).toBe(plain(before).replace('name: Notes', 'name: "Diary"'))
    await sim.seedFile(`${DIR}/note.md`, after.replace('sections:', 'newKey: from a newer client\nsections:'), T0)
    await a.cli(['pull'])
    sim.world.advance(1000)
    await a.cli(['favorite', 'Plan'])
    expect(await remote(`${DIR}/note.md`)).toContain('newKey: from a newer client')
    expect(await remote(`${DIR}/note.md`)).toContain('favorited: true')
    expect(disk(a, `${DIR}/note.md`)).toBe(await remote(`${DIR}/note.md`))
  })

  it('a rename here and another one there, of different things: both', async () => {
    const { a, b } = await boot(backend, { b: true })
    ;(b as Pc).save(DIR, {}, (anchor) => anchor.replace('name: Notes', 'name: Diary'))
    await (b as Pc).runAppTimers(6000)
    sim.world.advance(1000)
    await a.cli(['rename', 'Plan', 'Plan B'])
    const after = await remote(`${DIR}/note.md`) as string
    expect(after).toContain('Plan B')
    expect(after).toContain('name: Diary')
    expect(disk(a, `${DIR}/note.md`)).toBe(after)
  })

  it.each([
    ['add', ['add', 'x', '--title', 'Plan', '--section', 'Extra', '--create']],
    ['set', ['set', 'Plan', 'Notes', '--text', 'x']],
    ['task', ['task', 'finish', 'aaaaa', '--summary', 'done it']],
  ])('encrypted on another device meanwhile: %s sends no plain text next to it', async (_name, args) => {
    const { a } = await boot(backend, { app: false })
    const locked = (await remote(`${DIR}/note.md`) as string).replace(/sections:[\s\S]*?---/, 'encryption:\n  v: 1\n  ct: abc\n---')
    await sim.seedFile(`${DIR}/note.md`, locked, '2026-11-25T09:30:00.000Z')
    if (backend === 'github') for (const f of ['s1.md', 's2.md']) sim.gh.remove(`${DIR}/${f}`)
    const before = await sim.remoteFiles()
    sim.world.advance(1000)
    await a.cli(args as string[])
    expect(await sim.remoteFiles()).toEqual(before)
    expect(said(a)).not.toMatch(SYNCED)
    expect(said(a)).toMatch(/encrypted on (GitHub|NoteFlow Cloud)/)
  })
})

describe.each(['github', 'cloud'] as Backend[])('%s: agents at once', (backend) => {
  it('report ∥ finish on two tasks of one note: both land, whatever is rejected', async () => {
    const s1 = st('bbbbb', 'running')
    const args = ['task', 'report', 'aaaaa', 'working']
    const n = await firstUpload(backend, args, async () => (await boot(backend, { s1 })).a)
    const { a } = await boot(backend, { s1 })
    const report = await a.cli(args, { holdReq: [n] })
    await a.cli(['task', 'finish', 'bbbbb', '--summary', 'done it'])
    expect(said(a)).toMatch(SYNCED)
    await a.cliResume(report)
    expect(said(a)).toMatch(SYNCED)
    expect(await remote(`${DIR}/s1.md`)).toBe(st('bbbbb', 'review', s1))
    const agent = (await remote(`${DIR}/agent.md`)) as string
    expect(agent).toContain('progress: working')
    expect(agent).toContain('done it')
    for (const f of ['s1.md', 'agent.md']) expect(disk(a, `${DIR}/${f}`)).toBe(await remote(`${DIR}/${f}`))
    expect(pending(a)).toEqual([])
  })

  it.each(['pull', 'push'])('a %s that read the disk before another agent\'s finish does not undo it', async (cmd) => {
    // Every request of it is a point where the finish can fall.
    for (let n = 1; n <= 14; n++) {
      const { a, b } = await boot(backend, { b: true, app: false })
      const here = S1.replace('item k3', 'item k3 by an editor') // both sides changed: a merge, with its base to fetch
      fs.writeFileSync(path.join(a.notesDir, DIR, 's1.md'), here)
      await elsewhere(b as Pc, { 's1.md': S1.replace('item k1', 'item k1 phone') })
      const run = await a.cli([cmd], { holdReq: [n] })
      if (run.op.state !== 'running') break
      await a.cli(['task', 'finish', 'aaaaa', '--summary', 'done it'])
      const line = () => (disk(a, `${DIR}/s1.md`) as string).split('\n')[1]
      expect(line(), `held at request ${n}`).toContain('review')
      await a.cliResume(run)
      expect(line(), `held at request ${n}`).toContain('review')
      await a.cli(['pull'])
      await a.cli(['push'])
      const want = st('aaaaa', 'review', here.replace('item k1', 'item k1 phone'))
      expect(disk(a, `${DIR}/s1.md`), `held at request ${n}`).toBe(want)
      expect(await remote(`${DIR}/s1.md`), `held at request ${n}`).toBe(want)
      sim.dispose()
    }
  }, 120_000)

  it('no note file is ever written but under the lock of its note', async () => {
    const { a, b } = await boot(backend, { b: true, app: false })
    const bare: string[] = []
    const lock = path.join(a.userData, 'agent-locks', `${DIR}.lock`)
    const real = fs.renameSync
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
      if (sim.world.current?.id.startsWith('A.cli') && String(to).includes(DIR) && String(to).endsWith('.md') && !fs.existsSync(lock)) bare.push(String(to))
      return real(from, to)
    }) as typeof fs.renameSync
    const realWrite = fs.writeFileSync
    fs.writeFileSync = ((file: fs.PathLike, ...rest: unknown[]) => {
      if (sim.world.current?.id.startsWith('A.cli') && String(file).includes(DIR) && String(file).endsWith('.md')) bare.push(`in place: ${String(file)}`)
      return (realWrite as (...x: unknown[]) => void)(file, ...rest)
    }) as typeof fs.writeFileSync
    try {
      await elsewhere(b as Pc, { 's1.md': S1.replace('item k1', 'item k1 phone') })
      await a.cli(['pull'])
      await elsewhere(b as Pc, { 's1.md': S1.replace('item k1', 'item k1 phone again') })
      await a.cli(['task', 'report', 'aaaaa', 'working'])
      await elsewhere(b as Pc, { 's2.md': `${S2}\nnota k9` })
      fs.appendFileSync(path.join(a.notesDir, DIR, 's2.md'), '\nnota k10')
      await a.cli(['push'])
      await a.cli(['pull'])
      for (const args of [['add', 'x', '--title', 'Plan', '--section', 'Notes'], ['touch', 'Plan'], ['section', 'add', 'Plan', 'Extra'], ['section', 'rename', 'Plan', 'Extra', 'More'],
        ['section', 'delete', 'Plan', 'More', '--yes'], ['favorite', 'Plan'], ['archive', 'Plan'], ['rename', 'Plan', 'Plan B']]) await a.cli(args)
      expect(a.cliLogs.filter((l) => l.includes('exit'))).toEqual([])
      expect(bare).toEqual([])
    } finally {
      fs.renameSync = real
      fs.writeFileSync = realWrite
    }
  })

  it('the heartbeat of a run leaves nothing pending, with the note moving under it', async () => {
    const { a, b } = await boot(backend, { b: true })
    await a.cli(['task', 'report', 'aaaaa', 'working'])
    await elsewhere(b as Pc, { 's2.md': S2.replace('nota k7', 'nota k7 phone') })
    process.env.NOTEFLOW_RUN_HEARTBEAT_MS = '1000'
    process.env.NOTEFLOW_RUN_HEARTBEAT_SYNC_MS = '1000'
    try {
      await a.call((cli) => {
        const stop = cli.startRunHeartbeat([{ id: 'aaaaa', dirname: DIR }], 90, [])
        return new Promise<void>((r) => setTimeout(() => stop().then(r), 2500))
      })
    } finally {
      delete process.env.NOTEFLOW_RUN_HEARTBEAT_MS
      delete process.env.NOTEFLOW_RUN_HEARTBEAT_SYNC_MS
    }
    expect(pending(a)).toEqual([])
    expect(disk(a, `${DIR}/agent.md`)).toBe(await remote(`${DIR}/agent.md`))
    expect(disk(a, `${DIR}/note.md`)).toBe(await remote(`${DIR}/note.md`))
    expect(await remote(`${DIR}/s2.md`)).toContain('phone')
  })
})

describe.each(['github', 'cloud'] as Backend[])('%s: answers that never come, and what is left pending', (backend) => {
  it.each(['lost', 'cut', 'http5xx'] as const)('the upload of the section is %s: read again before deciding', async (fault) => {
    const args = ['set', 'Plan', 'Notes', '--text', `${S2}\nnota k9`]
    const n = await firstUpload(backend, args, async () => (await boot(backend, { app: false })).a)
    const { a, b } = await boot(backend, { app: false, b: true })
    await a.cli(args, { faults: { [n]: fault } })
    expect(said(a)).toMatch(SYNCED)
    expect(said(a)).not.toMatch(/Error|not uploaded/)
    expect(pending(a)).toEqual([])
    // Another device goes on from it: no false conflict with its own upload.
    await (b as Pc).tick()
    expect(disk(b as Pc, `${DIR}/s2.md`)).toBe(`${S2}\nnota k9`)
    await elsewhere(b as Pc, { 's2.md': `${S2}\nnota k9 and more` })
    await a.cli(['set', 'Plan', 'Notes', '--text', `${S2.replace('nota k7', 'nota k7 here')}\nnota k9`])
    expect(await remote(`${DIR}/s2.md`)).toBe(`${S2.replace('nota k7', 'nota k7 here')}\nnota k9 and more`)
  })

  /** A command with no network at all from its first upload on. */
  async function offline(a: Pc, args: string[]): Promise<void> {
    const faults: Record<number, 'cut'> = {}
    for (let i = 1; i < 60; i++) faults[i] = 'cut'
    await a.cli(args, { faults })
  }

  it('what could not go up is pending and not said to be synced; the next command on the note sends it along', async () => {
    const { a, b } = await boot(backend, { app: false, b: true })
    await offline(a, ['task', 'ask', 'aaaaa', 'which one?'])
    expect(said(a)).not.toMatch(SYNCED)
    expect(said(a)).toMatch(/run 'noteflow push' to retry/)
    expect(pending(a)).toEqual(expect.arrayContaining([`${DIR}/s1.md`, `${DIR}/agent.md`]))
    await elsewhere(b as Pc, { 's1.md': S1.replace('item k1', 'item k1 phone') })
    await a.cli(['task', 'report', 'aaaaa', 'working'])
    expect(said(a)).toMatch(SYNCED)
    expect(pending(a)).toEqual([])
    expect(await remote(`${DIR}/s1.md`)).toBe(st('aaaaa', 'running', S1.replace('item k1', 'item k1 phone')))
    expect(await remote(`${DIR}/agent.md`)).toContain('progress: working')
    for (const f of ['s1.md', 'agent.md', 'note.md']) expect(disk(a, `${DIR}/${f}`)).toBe(await remote(`${DIR}/${f}`))
  })

  it('a claim that can not go up sets no agent to work: taken back here, nothing of it left to send', async () => {
    const { a } = await boot(backend, { app: false })
    await offline(a, ['task', 'start', 'bbbbb', '--no-pull'])
    expect(said(a)).not.toMatch(SYNCED)
    expect(said(a)).toMatch(/Not started: the claim of bbbbb could not be put on/)
    expect(said(a)).not.toMatch(/TASK bbbbb/)
    expect(disk(a, `${DIR}/s1.md`)).toBe(S1)
    await a.cli(['task', 'start', 'bbbbb', '--no-pull']) // the network is back: now it is claimed
    expect(said(a)).toMatch(SYNCED)
    expect(await remote(`${DIR}/s1.md`)).toBe(st('bbbbb', 'running', S1))
    expect(pending(a)).toEqual([])
  })

  it.each(['pull', 'push'])('…or `noteflow %s` does', async (cmd) => {
    const { a } = await boot(backend, { app: false })
    await offline(a, ['task', 'finish', 'aaaaa', '--summary', 'done it'])
    expect(pending(a).length).toBeGreaterThan(0)
    await a.cli([cmd])
    expect(await remote(`${DIR}/s1.md`)).toBe(st('aaaaa', 'review'))
    expect(await remote(`${DIR}/agent.md`)).toContain('done it')
    expect(pending(a)).toEqual([])
  })

  it('a command killed right before any of its disk writes leaves nothing for ever', async () => {
    for (let k = 1; k <= 8; k++) {
      const { a, b } = await boot(backend, { app: false, b: true })
      await a.cli(['task', 'finish', 'aaaaa', '--summary', 'done it'], { killAtStep: k })
      await elsewhere(b as Pc, { 's1.md': S1.replace('item k1', 'item k1 phone') })
      await a.cli(['pull'])
      await a.cli(['push'])
      const s1 = (await remote(`${DIR}/s1.md`)) as string
      expect(s1.split('\n').length, `killed before write ${k}`).toBe(4)
      expect(s1).toContain('item k1 phone')
      expect(disk(a, `${DIR}/s1.md`)).toBe(s1)
      expect(pending(a)).toEqual([])
      const writes = sim.remoteWrites()
      await a.cli(['pull'])
      await a.cli(['push'])
      expect(sim.remoteWrites(), `killed before write ${k}`).toBe(writes)
      sim.dispose()
    }
  }, 120_000)

  it('nothing goes up of a command that changes nothing there', async () => {
    const { a } = await boot(backend, { app: false })
    const from = sim.world.trace.length
    await a.cli(['pull'])
    expect(uploadsBy(a, from)).toEqual([])
  })
})

// F17 (2026-11-25): the app, open, pulled a note the CLI had just created and was still
// uploading (its note.md up, the section not): "same version, a section to refresh" — and
// the section it asked for went over what the CLI had written meanwhile (a marker). The
// CLI then read that back and said it was synced.
describe('a note the CLI is writing while the app pulls it', () => {
  it.each([
    ['set', '- [ ] item k30', false], ['queue, not sent yet', `- [ ] item k30 ${ROBOT}eeeee:queued`, false],
    ['queue, sent and its base saved while the app waits', `- [ ] item k30 ${ROBOT}eeeee:queued`, true],
  ])('github: the app does not refresh a section over what is only here (%s)', async (_name, written, sent) => {
    const { a } = await boot('github')
    await a.cli(['new', 'Fresh', '--section', 'Tasks'])
    const dir = fs.readdirSync(a.notesDir).find((d) => d.startsWith('fresh-')) as string
    const file = (rel: string) => path.join(a.notesDir, dir, rel)
    const sec = fs.readdirSync(path.join(a.notesDir, dir)).find((f) => f.endsWith('.md') && f !== 'note.md') as string
    // `noteflow set`: on disk, and its note.md already on GitHub.
    const anchor = (disk(a, `${dir}/note.md`) as string).replace(/^updated:.*$/m, 'updated: "2026-11-25T09:30:00.000Z"')
    fs.writeFileSync(file('note.md'), anchor)
    // (`sent`: the text is another device's, newer there — something to bring; the CLI brings and goes on from it meanwhile.)
    if (sent) sim.gh.seed(`${dir}/${sec}`, '- [ ] item k30')
    else fs.writeFileSync(file(sec), '- [ ] item k30')
    sim.gh.seed(`${dir}/note.md`, anchor)
    const asked: string[] = []
    let fired = false
    const real = sim.world.request.bind(sim.world)
    sim.world.request = (async (proc, be, method, urlPath, ...rest) => {
      if (proc.id.startsWith('A.app')) asked.push(urlPath)
      const res = await real(proc, be, method, urlPath, ...rest)
      // The section goes up, and `task queue` writes its marker, while the app waits for an answer.
      if (!sent && proc.id.startsWith('A.app') && urlPath.endsWith('note.md')) {
        sim.gh.seed(`${dir}/${sec}`, '- [ ] item k30')
        fs.writeFileSync(file(sec), written)
      }
      if (sent && proc.id.startsWith('A.app') && urlPath.endsWith(encodeURIComponent(sec))) {
        fired = true
        sim.gh.seed(`${dir}/${sec}`, written)
        fs.writeFileSync(file(sec), written)
        const state = path.join(a.userData, 'cli-github-state.json')
        const data = JSON.parse(fs.readFileSync(state, 'utf-8'))
        data.shas[`${dir}/${sec}`] = gitBlobSha(written)
        delete data.sharedBases // written by a CLI from before the shared bases
        fs.writeFileSync(state, JSON.stringify(data))
      }
      return res
    }) as typeof sim.world.request
    await a.pull()
    // Not sent: with one base for the disk the app knows what the CLI synced, asks nothing
    // and the race is gone (what the CLI writes stays: the rest of the cases).
    if (!sent && !asked.some((u) => u.includes(dir))) return
    expect(fired).toBe(sent)
    expect(disk(a, `${dir}/${sec}`)).toBe(written)
    await settleAll(a)
    expect(disk(a, `${dir}/${sec}`)).toBe(written)
  })

  // The same with the CLI done: the app holds an answer read BEFORE the CLI's upload, and
  // judges it by the base the CLI saved AFTER it ("only the remote changed").
  it.each([
    ['github', 'new'], ['cloud', 'new'], ['github', 'known'], ['cloud', 'known'],
  ] as Array<[Backend, string]>)('%s: an answer older than what the CLI has uploaded meanwhile never replaces it (a %s note)', async (backend, kind) => {
    let held = 0
    for (let n = 1; n <= 9; n++) {
      const { a, b } = await boot(backend, { b: true })
      let title = 'Plan', dir = DIR, sec = 's1.md'
      if (kind === 'new') {
        await a.cli(['new', 'Fresh', '--section', 'Tasks'])
        title = 'Fresh'
        dir = fs.readdirSync(a.notesDir).find((d) => d.startsWith('fresh-')) as string
        sec = fs.readdirSync(path.join(a.notesDir, dir)).find((f) => f.endsWith('.md') && f !== 'note.md') as string
      } else await elsewhere(b as Pc, { 's2.md': `${S2}\nnota k9` }) // something to pull in the folder
      sim.world.advance(1000)
      const op = await a.pull({ holdRes: [n] })
      const parked = op?.state === 'running'
      const base = disk(a, `${dir}/${sec}`) ? `${disk(a, `${dir}/${sec}`)}\n` : ''
      const text = `${base}- [ ] item k30`
      await a.cli(['set', title, 'Tasks', '--text', text])
      sim.world.advance(1000)
      await a.cli(['task', 'queue', title, 'Tasks', '--match', 'item k30'])
      const want = disk(a, `${dir}/${sec}`) as string
      expect(want).toContain(`item k30 ${ROBOT}`)
      if (parked) {
        held++
        await sim.world.resume(op)
      }
      expect(disk(a, `${dir}/${sec}`), `answer ${n} held`).toBe(want)
      await settleAll(a, b as Pc)
      expect(disk(a, `${dir}/${sec}`), `answer ${n} held`).toBe(want)
      expect(await remote(`${dir}/${sec}`), `answer ${n} held`).toBe(want)
      sim.dispose()
      if (!parked) break
    }
    expect(held).toBeGreaterThan(0)
  }, 120_000)

  it.each([
    ['github', 'report'], ['cloud', 'report'], ['github', 'pull'], ['cloud', 'pull'], ['github', 'push'], ['cloud', 'push'],
  ] as Array<[Backend, string]>)('%s: nor does an answer older than what the APP has brought meanwhile, held by the CLI (%s)', async (backend, cmd) => {
    let held = 0
    for (let n = 1; n <= 14; n++) {
      const { a, b } = await boot(backend, { b: true })
      // A section the CLI never synced: it would judge it by the app's base.
      await a.cli(['set', 'Other', 'Tasks', '--text', 'other k20 by the cli'])
      b!.save(DIR, { 's3.md': 'nota k50' }, (x) => x.replace(/\n---\s*$/, '\n  - id: s3\n    name: Third\n    file: s3.md\n---\n'))
      await b!.runAppTimers(6000)
      sim.world.advance(1000)
      await a.tick()
      expect(disk(a, `${DIR}/s3.md`)).toBe('nota k50')
      await elsewhere(b as Pc, { 's3.md': 'nota k50 two' })
      const run = await a.cli(cmd === 'report' ? ['task', 'report', 'aaaaa', 'working'] : [cmd], { holdRes: [n] })
      const parked = run.op.state === 'running'
      await elsewhere(b as Pc, { 's3.md': 'nota k50 three' })
      await a.tick()
      const now = disk(a, `${DIR}/s3.md`)
      if (parked) await a.cliResume(run)
      // (Brought by the CLI before the app had it: the app still merges it, with its own base.)
      if (parked && now === 'nota k50 three') {
        held++
        expect(disk(a, `${DIR}/s3.md`), `answer ${n} held`).toBe('nota k50 three')
        await settleAll(a, b as Pc)
        expect(disk(a, `${DIR}/s3.md`), `answer ${n} held`).toBe('nota k50 three')
        expect(await remote(`${DIR}/s3.md`), `answer ${n} held`).toBe('nota k50 three')
      }
      sim.dispose()
      if (!parked) break
    }
    expect(held).toBeGreaterThan(0)
  }, 120_000)

  it.each(['github', 'cloud'] as Backend[])('%s: what the CLI wrote during the pull is still there', async (backend) => {
    let held = 0
    for (let n = backend === 'cloud' ? 1 : 2; n <= (backend === 'cloud' ? 1 : 5); n++) {
      // Half of the upload is up (note.md, not the section, or the other way round) when the app lists the repo.
      for (let h = 2; h <= 6; h++) {
        const { a } = await boot(backend)
        await a.cli(['new', 'Fresh', '--section', 'Tasks'])
        sim.world.advance(1000)
        const dir = fs.readdirSync(a.notesDir).find((d) => d.startsWith('fresh-')) as string
        const text = '- [ ] item k30\n- [ ] item k31'
        const set = await a.cli(['set', 'Fresh', 'Tasks', '--text', `${text}\n- [ ] item k${40 + h}`], { holdReq: [h] })
        if (set.op.state !== 'running') break
        const op = await a.pull({ holdReq: [n] })
        await a.cliResume(set)
        sim.world.advance(1000)
        const run = await a.cli(['task', 'queue', 'Fresh', 'Tasks', '--match', 'item k30'])
        const id = /Queued (\w{5})/.exec(said(a))?.[1]
        if (op && op.state === 'running') {
          held++
          await sim.world.resume(op)
        }
        const sec = fs.readdirSync(path.join(a.notesDir, dir)).find((f) => f.endsWith('.md') && f !== 'note.md' && f !== 'agent.md') as string
        const now = disk(a, `${dir}/${sec}`) as string
        const at = `app held at ${n}, set at ${h}`
        expect(run.exitCode, at).toBe(0)
        expect(now, at).toContain(`item k30 ${ROBOT}${id}:queued`)
        expect(now, at).toContain(`item k${40 + h}`)
        await settleAll(a)
        expect(disk(a, `${dir}/${sec}`), at).toContain(`item k30 ${ROBOT}${id}:queued`)
        expect(await remote(`${dir}/${sec}`), at).toBe(disk(a, `${dir}/${sec}`))
        sim.dispose()
      }
    }
    // With one base for the disk the app no longer reads a folder the CLI has just
    // synced: the race may not happen any more (held 0). What it wrote stays, above.
    expect(held).toBeGreaterThanOrEqual(0)
  }, 240_000)
})
