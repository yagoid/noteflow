// What a command of the CLI takes to the remote while something else is happening to
// the same note — another command of this computer, the app, another device — with the
// REAL engines (harness/sim.ts), on GitHub and on NoteFlow Cloud:
//   - the base of a text is the one of the reading it comes from (NoteSnap in
//     cli/noteflow.js), never one another process moved meanwhile;
//   - an edit made elsewhere beats a deletion made here;
//   - a `finish` that is refused never loses its report, and a claim of several
//     notes is whole or nothing;
//   - what a live command has on its way is not sent by another one.
import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { Sim, type Backend, type Pc } from './harness/sim'
import { ROBOT } from './harness/doc'
import type { DiskNote } from '../../electron/noteFormat'

const DIR = 'plan-abc12345'
const OTHER = 'other-zzz99999'
const T0 = '2026-11-20T10:00:00.000Z'
const S1 = ['- [ ] item k1', `- [ ] item k2 ${ROBOT}aaaaa:running`, '- [ ] item k3', `- [ ] item k4 ${ROBOT}bbbbb:queued`].join('\n')
const S2 = ['nota k7', 'nota k8'].join('\n')
const THREE = ['aaaaa', 'bbbbb', 'ccccc'].map((id, i) => `- [ ] task ${i} ${ROBOT}${id}:running`).join('\n')
const noteOf = (id: string, title: string, s1: string, s2: string): DiskNote => ({
  id, title, tags: [], created: T0, updated: T0,
  sections: [{ id: 's1', name: 'Tasks', content: s1 }, { id: 's2', name: 'Notes', content: s2 }],
})
const st = (id: string, state: string, text = S1) => text.replace(new RegExp(`${ROBOT}${id}:\\w+`, 'u'), `${ROBOT}${id}:${state}`)
const closed = (id: string, text = S1) => st(id, 'done', text).replace(new RegExp(`- \\[ \\] (.*${ROBOT}${id}:)`, 'u'), '- [x] $1')

let sim: Sim
afterEach(() => sim?.dispose())

async function boot(backend: Backend, opts: { app?: boolean; s1?: string } = {}): Promise<{ a: Pc; b: Pc }> {
  sim = new Sim(backend, 7)
  await sim.seedNote(DIR, noteOf('abc12345', 'Plan', opts.s1 ?? S1, S2))
  await sim.seedNote(OTHER, noteOf('zzz99999', 'Other', 'other k20', 'other k21'))
  const a = sim.newPc('A')
  if (opts.app !== false) await a.startApp()
  await a.cli(['pull'])
  const b = sim.newPc('B')
  await b.startApp()
  await b.cli(['pull'])
  sim.world.advance(60_000)
  return { a, b }
}
async function elsewhere(b: Pc, sections: Record<string, string>, dir = DIR): Promise<void> {
  expect(b.save(dir, sections)).toBe(true)
  await b.runAppTimers(6000)
  sim.world.advance(5000)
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
const remote = async (f: string, dir = DIR) => (await sim.remoteFiles()).get(`${dir}/${f}`) ?? null
const disk = (pc: Pc, f: string, dir = DIR) => pc.readFile(`${dir}/${f}`)
const said = (pc: Pc) => pc.cliLogs.slice(pc.cliLogs.map((l) => l.startsWith('$ ')).lastIndexOf(true)).join('\n')
const json = (pc: Pc, file: string) => JSON.parse(fs.readFileSync(path.join(pc.userData, file), 'utf-8'))
const pending = (pc: Pc): string[] => (sim.backend === 'cloud' ? json(pc, 'settings.json').cliCloud.pendingUpserts : json(pc, 'cli-github-state.json').pendingUpserts) ?? []
const SYNCED = /Synced to (GitHub|NoteFlow Cloud)/
/** Its own part is up, and it says what of the note is not yet. */
const UP_BUT = /Uploaded to (GitHub|NoteFlow Cloud) — still on its way from another noteflow command: /
const cutAll = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [i + 1, 'cut'])) as never

describe.each(['github', 'cloud'] as Backend[])('%s: a base is the one of the reading its text comes from', (backend) => {
  it.each([1, 2, 3, 4, 5, 6, 7])('two commands with another whole one in between (the second waits at its request %s)', async (n) => {
    const { a } = await boot(backend, { app: false, s1: THREE })
    const first = await a.cli(['task', 'report', 'aaaaa', 'PROG-A'], { holdReq: [1] })
    const second = await a.cli(['add', 'x2', '--title', 'Plan', '--section', 'Tasks'], { holdReq: [n] })
    sim.world.advance(1000)
    await a.cli(['add', 'TEXT OF C', '--title', 'Plan', '--section', 'Diary', '--create'])
    await a.cli(['task', 'finish', 'ccccc', '--summary', 'REPORT-C'])
    expect(said(a)).toMatch(/(Synced|Uploaded) to /)
    if (second.op.state === 'running') await a.cliResume(second)
    await a.cliResume(first)
    for (const got of [await remote('s1.md'), disk(a, 's1.md')]) {
      expect(got).toContain('x2')
      expect(got).toContain(`${ROBOT}ccccc:review`)
    }
    for (const got of [await remote('agent.md'), disk(a, 'agent.md')]) {
      expect(got).toContain('PROG-A')
      expect(got).toContain('REPORT-C')
    }
    for (const f of ['s1.md', 'agent.md', 'note.md']) expect(disk(a, f)).toBe(await remote(f))
    expect(pending(a)).toEqual([])
    expect(await remote('note.md')).toContain('Diary')
    expect(disk(a, 'note.md')).toContain('Diary')
    expect([...(await sim.remoteFiles()).values()].join()).toContain('TEXT OF C')
  })

  it.each([1, 2, 3, 4, 5, 6, 7])('two commands that make the agent.md of a note (the first waits at its request %s): one, the same on both sides', async (n) => {
    const { a } = await boot(backend, { app: false, s1: THREE })
    const first = await a.cli(['task', 'dismiss', 'aaaaa'], { holdReq: [n] })
    sim.world.advance(500)
    await a.cli(['task', 'report', 'ccccc', 'working'])
    if (first.op.state === 'running') await a.cliResume(first)
    expect(disk(a, 'agent.md')).toBe(await remote('agent.md'))
    expect(await remote('agent.md')).toContain('working')
    expect(await remote('agent.md')).not.toContain('task:aaaaa')
    expect(pending(a)).toEqual([])
  })

  it.each([1, 3, 5, 7])('the base saved is never one the disk does not answer for (parked at request %s)', async (n) => {
    const { a, b } = await boot(backend, { s1: THREE })
    await a.cli(['task', 'report', 'ccccc', 'zero'])
    await b.tick()
    await elsewhere(b, { 's2.md': `${S2}\nphone one` })
    const run = await a.cli(['task', 'finish', 'aaaaa', '--summary', 'REPORT-A'], { holdReq: [n] })
    await elsewhere(b, { 's2.md': `${disk(b, 's2.md')}\nphone two` })
    await a.cli(['add', 'n9', '--title', 'Plan', '--section', 'Notes'])
    if (run.op.state === 'running') await a.cliResume(run)
    await a.cli(['pull'])
    await a.cli(['push'])
    await settleAll(a, b)
    const s2 = `${await remote('s2.md')}`
    for (const t of ['phone one', 'phone two', 'n9']) expect(s2.split(t)).toHaveLength(2)
    expect(s2).not.toContain('⚠️')
    expect(await remote('agent.md')).toContain('REPORT-A')
    expect(disk(a, 's2.md')).toBe(s2)
  })

  it("a text nobody uploaded is not GitHub's: the report of another agent, parked before its upload, stays", async () => {
    const { a, b } = await boot(backend, { app: false, s1: THREE })
    const parked = await a.cli(['task', 'finish', 'aaaaa', '--summary', 'REPORT-A'], { holdReq: [1] })
    await b.cli(['task', 'report', 'ccccc', 'PROG-C'])
    sim.world.advance(5000)
    await a.cli(['task', 'report', 'bbbbb', 'PROG-B'])
    expect(disk(a, 'agent.md')).toContain('REPORT-A')
    await a.cliResume(parked)
    for (const got of [await remote('agent.md'), disk(a, 'agent.md')]) {
      for (const t of ['REPORT-A', 'PROG-B', 'PROG-C']) expect(got).toContain(t)
    }
    expect(disk(a, 's1.md')).toContain(`${ROBOT}aaaaa:review`)
  })
})

describe.each(['github', 'cloud'] as Backend[])('%s: an edit elsewhere beats a deletion here', (backend) => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('section delete, edited on another device before its request %s', async (n) => {
    const { a, b } = await boot(backend, { app: false })
    const run = await a.cli(['section', 'delete', 'Plan', 'Notes', '--yes'], { holdReq: [n] })
    if (run.op.state !== 'running') return
    await elsewhere(b, { 's2.md': `${S2}\nphone text` })
    await a.cliResume(run)
    await settleAll(b)
    await a.cli(['pull'])
    await a.cli(['push'])
    await settleAll(b)
    await a.cli(['pull'])
    expect(await remote('s2.md')).toBe(`${S2}\nphone text`)
    expect(await remote('note.md')).toContain('s2.md')
    expect(disk(a, 's2.md')).toBe(`${S2}\nphone text`)
    expect(disk(b, 's2.md')).toBe(`${S2}\nphone text`)
  })

  it('said: the section is back here, and it was not deleted', async () => {
    const { a, b } = await boot(backend, { app: false })
    await elsewhere(b, { 's2.md': `${S2}\nphone text` })
    await a.cli(['section', 'delete', 'Plan', 'Notes', '--yes'])
    expect(said(a)).toMatch(/Section "Notes" not deleted: it changed/)
    expect(said(a)).not.toMatch(/Deleted section/)
    expect(disk(a, 's2.md')).toBe(`${S2}\nphone text`)
    expect(disk(a, 'note.md')).toContain('s2.md')
  })

  it.each([['add', 'n9', '--title', 'Plan', '--section', 'Notes'], ['touch', 'Plan']])('a section deleted elsewhere and edited here stays listed: %s', async (...args) => {
    const { a, b } = await boot(backend, { app: false })
    await b.cli(['section', 'delete', 'Plan', 'Notes', '--yes'])
    expect(await remote('note.md')).not.toContain('s2.md')
    sim.world.advance(5000)
    if (args[0] === 'touch') fs.writeFileSync(path.join(a.notesDir, DIR, 's2.md'), `${S2}\nn9`)
    await a.cli(args)
    await settleAll(b)
    await a.cli(['pull'])
    expect(await remote('s2.md')).toContain('n9')
    expect(await remote('note.md')).toContain('s2.md')
    expect(disk(a, 'note.md')).toContain('s2.md')
    expect(disk(a, 's2.md')).toContain('n9')
  })
})

describe.each(['github', 'cloud'] as Backend[])('%s: a task that moved, closed or went away on another device', (backend) => {
  const line = `- [ ] item k2 ${ROBOT}aaaaa:running`
  const without = S1.split('\n').filter((l) => l !== line).join('\n')
  const isUp = (method: string, p: string) => (backend === 'github' ? method === 'PUT' : p.includes('upsert_file_v2'))

  /** The number of the first upload of `args` on a note where the task was moved to the other section. */
  async function firstUpload(args: string[]): Promise<number> {
    const { a, b } = await boot(backend)
    await elsewhere(b, { 's1.md': without, 's2.md': `${S2}\n${line}` })
    const real = sim.world.request.bind(sim.world)
    let at = 0
    sim.world.request = (async (proc: { id: string; net: number }, be: never, method: string, p: string, ...rest: never[]) => {
      if (proc.id.includes('.cli') && at === 0 && isUp(method, p)) at = proc.net + 1
      return (real as (...x: unknown[]) => unknown)(proc, be, method, p, ...rest)
    }) as never
    await a.cli(args)
    sim.world.request = real as never
    sim.dispose()
    return at
  }

  it.each(['http5xx', 'cut', 'race'])('moved to another section there, whose upload fails (%s): nothing says Synced, and push sends it', async (kind) => {
    const args = ['task', 'finish', 'aaaaa', '--summary', 'done it']
    const at = await firstUpload(args)
    const { a, b } = await boot(backend)
    await elsewhere(b, { 's1.md': without, 's2.md': `${S2}\n${line}` })
    if (kind === 'race') {
      const run = await a.cli(args, { holdReq: [at] })
      await elsewhere(b, { 's2.md': `${S2} more\n${line}` })
      await a.cliResume(run)
      expect(await remote('s2.md')).toBe(`${S2} more\n${line.replace('running', 'review')}`)
    } else {
      await a.cli(args, { faults: Object.fromEntries([0, 1, 2, 3].map((i) => [at + i, kind])) as never })
      expect(said(a)).not.toMatch(SYNCED)
      expect(disk(a, 's1.md')).toBe(without)
      expect(disk(a, 's2.md')).toBe(`${S2}\n${line.replace('running', 'review')}`)
      await a.cli(['push'])
    }
    await a.cli(['pull'])
    await settleAll(a, b)
    expect(await remote('s1.md')).toBe(without)
    expect(await remote('s2.md')).toContain(line.replace('running', 'review'))
    expect(await remote('agent.md')).toContain('done it')
    expect(pending(a)).toEqual([])
  })

  it('dismiss of a task whose line was deleted there: the line is not put back, its block goes', async () => {
    const { a, b } = await boot(backend, { app: false })
    await a.cli(['task', 'report', 'aaaaa', 'before'])
    await b.tick()
    await elsewhere(b, { 's1.md': without })
    const run = await a.cli(['task', 'dismiss', 'aaaaa'])
    expect(run.exitCode).toBe(0)
    expect(await remote('s1.md')).toBe(without)
    expect(disk(a, 's1.md')).toBe(without)
    expect((await remote('agent.md')) ?? '').not.toContain('task:aaaaa')
  })

  it('finish of a task closed there: refused, and its report is in its block', async () => {
    const { a, b } = await boot(backend, { app: false })
    await elsewhere(b, { 's1.md': closed('aaaaa') })
    const run = await a.cli(['task', 'finish', 'aaaaa', '--summary', 'LONG REPORT'])
    expect(run.exitCode).toBe(1)
    expect(await remote('s1.md')).toBe(closed('aaaaa'))
    expect(disk(a, 's1.md')).toBe(closed('aaaaa'))
    for (const got of [await remote('agent.md'), disk(a, 'agent.md')]) expect(got).toContain('LONG REPORT')
    expect(said(a)).toMatch(/report was kept/)
    expect(pending(a)).toEqual([])
  })

  it('…finished there with another report: both stay', async () => {
    const { a, b } = await boot(backend, { app: false })
    await a.cli(['task', 'report', 'aaaaa', 'before'])
    await b.cli(['pull'])
    await b.cli(['task', 'finish', 'aaaaa', '--summary', 'REPORT-B'])
    sim.world.advance(5000)
    const run = await a.cli(['task', 'finish', 'aaaaa', '--summary', 'REPORT-A'])
    expect(run.exitCode).toBe(1)
    for (const t of ['REPORT-A', 'REPORT-B']) {
      expect(await remote('agent.md')).toContain(t)
      expect(disk(a, 'agent.md')).toContain(t)
    }
    expect(await remote('s1.md')).toBe(st('aaaaa', 'review'))
  })

  it('…whose line and block are gone: a copy of the report is left in a file, and its path said', async () => {
    const { a, b } = await boot(backend, { app: false })
    await elsewhere(b, { 's1.md': without })
    const run = await a.cli(['task', 'finish', 'aaaaa', '--summary', 'LONG REPORT'])
    expect(run.exitCode).toBe(1)
    expect(await remote('s1.md')).toBe(without)
    const file = /A copy of the report was saved to (.+\.md)/.exec(said(a))?.[1]
    expect(file && fs.readFileSync(file, 'utf-8')).toBe('LONG REPORT')
  })

  it('a report that is only words of what is there is not "kept" already; a third one is bounded', async () => {
    const { a } = await boot(backend, { app: false })
    await a.cli(['task', 'finish', 'aaaaa', '--summary', 'Tests are not passing yet'])
    await a.cli(['task', 'finish', 'aaaaa', '--summary', 'passing'])
    expect(await remote('agent.md')).toMatch(/\n\npassing\n/)
    const texts = ['r2', 'r3', 'r4', 'r5']
    for (const t of texts) await a.cli(['task', 'finish', 'aaaaa', '--summary', t])
    for (let i = 0; i < 2; i++) await a.cli(['task', 'finish', 'aaaaa', '--summary', 'r2'])
    const doc = `${await remote('agent.md')}`
    expect(doc.match(/^> Report of a refused finish/gm)).toHaveLength(3)
    const copies = fs.readdirSync(path.join(a.userData, 'agent-reports')).map((f) => fs.readFileSync(path.join(a.userData, 'agent-reports', f), 'utf-8'))
    for (const t of texts) expect(doc.includes(`\n${t}\n`) || copies.includes(t)).toBe(true)
  })

  it('a refused finish says only that: no "Finished", no "Synced"', async () => {
    const { a, b } = await boot(backend, { app: false })
    await elsewhere(b, { 's1.md': closed('aaaaa') })
    await a.cli(['task', 'finish', 'aaaaa', '--summary', 'LONG REPORT'])
    expect(said(a)).not.toMatch(/Finished|Synced|Queue complete/)
    expect(said(a)).toMatch(/Error: [^]*report was kept/)
  })

  it('the copy of a report never leaves its folder, whatever the id', async () => {
    const { a } = await boot(backend, { app: false })
    await a.cli(['task', 'finish', '../../evil', '--summary', 'EVIL'])
    const dir = path.join(a.userData, 'agent-reports')
    expect(fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf-8'))).toEqual(['EVIL'])
    expect(fs.readdirSync(a.appData)).not.toContain('evil')
    expect(fs.readdirSync(a.userData).some((f) => f.includes('evil'))).toBe(false)
  })

  it('closed here already (pulled): finish is refused and keeps its report too', async () => {
    const { a, b } = await boot(backend, { app: false })
    await elsewhere(b, { 's1.md': closed('aaaaa') })
    await a.cli(['pull'])
    const run = await a.cli(['task', 'finish', 'aaaaa', '--summary', 'LONG REPORT'])
    expect(run.exitCode).toBe(1)
    expect(disk(a, 's1.md')).toBe(closed('aaaaa'))
    expect(await remote('agent.md')).toContain('LONG REPORT')
  })

  it.each([['report', 'WHAT I WAS DOING'], ['ask', 'WHICH ONE?'], ['fail', 'NO WAY']])('%s refused there: its text is in the error', async (cmd, text) => {
    const { a, b } = await boot(backend, { app: false })
    await elsewhere(b, { 's1.md': closed('aaaaa') })
    const run = await a.cli(['task', cmd, 'aaaaa', text])
    expect(run.exitCode).toBe(1)
    expect(said(a)).toMatch(new RegExp(`Error: .*${text.replace('?', '\\?')}`))
    expect(await remote('s1.md')).toBe(closed('aaaaa'))
  })

  it('start of two tasks of two notes, the second closed there: no claim is left', async () => {
    const { a, b } = await boot(backend)
    await a.cli(['set', 'Other', 'Tasks', '--text', `- [ ] t1 ${ROBOT}ccccc:queued`])
    await settleAll(a, b)
    await elsewhere(b, { 's1.md': `- [x] t1 ${ROBOT}ccccc:done` }, OTHER)
    const run = await a.cli(['task', 'start', 'bbbbb', 'ccccc', '--no-pull'])
    expect(run.exitCode).toBe(1)
    expect(await remote('s1.md')).toBe(S1)
    expect(disk(a, 's1.md')).toBe(S1)
    expect(await remote('s1.md', OTHER)).toBe(`- [x] t1 ${ROBOT}ccccc:done`)
    const again = await a.cli(['task', 'start', 'bbbbb', '--no-pull'])
    expect(again.exitCode).toBe(0)
    expect(await remote('s1.md')).toBe(st('bbbbb', 'running'))
  })
})

describe.each(['github', 'cloud'] as Backend[])('%s: what a command has on its way', (backend) => {
  it("is not sent by another one, with what the app has typed in it", async () => {
    const { a, b } = await boot(backend)
    const run = await a.cli(['add', '- [ ] item k9', '--title', 'Plan', '--section', 'Tasks'], { holdReq: [1] })
    a.save(DIR, { 's1.md': `${disk(a, 's1.md')}`.replace('item k3', 'item k3 typing') })
    await a.cli(['task', 'report', 'aaaaa', 'working'])
    expect(said(a)).toMatch(UP_BUT)
    expect(said(a)).not.toMatch(SYNCED)
    expect(await remote('s1.md')).toBe(S1)
    await a.cliResume(run)
    expect(await remote('s1.md')).toBe(`${S1}\n- [ ] item k9`)
    await settleAll(a, b)
    expect(await remote('s1.md')).toBe(`${S1}\n- [ ] item k9`.replace('item k3', 'item k3 typing'))
    expect(pending(a)).toEqual([])
  })

  it('a finish on its way is judged by itself: another command does not send it without its preconditions', async () => {
    const { a, b } = await boot(backend, { app: false })
    const run = await a.cli(['task', 'finish', 'aaaaa', '--summary', 'LONG REPORT'], { holdReq: [1] })
    await elsewhere(b, { 's1.md': closed('aaaaa') })
    await a.cli(['add', 'n9', '--title', 'Plan', '--section', 'Notes'])
    expect(await remote('s1.md')).toBe(closed('aaaaa'))
    await a.cliResume(run)
    expect(run.exitCode).toBe(1)
    await settleAll(b)
    expect(await remote('s1.md')).toBe(closed('aaaaa'))
    expect(disk(a, 's1.md')).toBe(closed('aaaaa'))
    expect(await remote('agent.md')).toContain('LONG REPORT')
  })

  it('a claim that could not go up is taken back, not left for the next command of its agent', async () => {
    const s1 = `${THREE}\n- [ ] task 3 ${ROBOT}ddddd:queued`
    const { a, b } = await boot(backend, { app: false, s1 })
    const other = await a.cli(['task', 'finish', 'aaaaa', '--summary', 'REPORT-A'], { holdReq: [1] })
    const claim = await a.cli(['task', 'start', 'ddddd', '--no-pull'], { faults: cutAll })
    expect(claim.exitCode).toBe(1) // nobody else could see it: no agent set to work
    expect(disk(a, 's1.md')).toContain(`${ROBOT}ddddd:queued`)
    await a.cli(['task', 'report', 'ccccc', 'PROG-C'])
    await elsewhere(b, { 's2.md': `${S2}\nphone` })
    const run = await a.cli(['task', 'report', 'ddddd', 'PROG-D'])
    expect(run.exitCode).toBe(1) // (not running: nothing to report)
    await a.cliResume(other)
    await a.cli(['push'])
    await settleAll(b)
    expect(await remote('s1.md')).toBe(st('aaaaa', 'review', s1))
    for (const t of ['PROG-C', 'REPORT-A']) expect(await remote('agent.md')).toContain(t)
    expect(await remote('agent.md')).not.toContain('PROG-D')
  })

  it('…and its upload failing, the one that went on does not drop it from what is pending', async () => {
    const { a, b } = await boot(backend, { app: false, s1: THREE })
    const other = await a.cli(['task', 'report', 'aaaaa', 'PROG-A'], { holdReq: [1] })
    await a.cli(['task', 'finish', 'bbbbb', '--summary', 'REPORT-B'], { faults: cutAll })
    await a.cliResume(other)
    expect(pending(a)).toContain(`${DIR}/agent.md`)
    await a.cli(['push'])
    await settleAll(b)
    for (const t of ['PROG-A', 'REPORT-B']) expect(await remote('agent.md')).toContain(t)
    expect(await remote('s1.md')).toContain(`${ROBOT}bbbbb:review`)
  })

  it('pending of a command that died, synced by the app since: not a change of this disk', async () => {
    const { a, b } = await boot(backend)
    await a.cli(['set', 'Other', 'Tasks', '--text', 'zz'])
    await a.cli(['add', '- [ ] item k9', '--title', 'Plan', '--section', 'Tasks'], { faults: cutAll })
    a.save(DIR, { 's1.md': `${disk(a, 's1.md')}`.replace('item k1', 'item k1 by the app one') })
    await a.runAppTimers(6000)
    await settleAll(a, b)
    await elsewhere(b, { 's1.md': `${disk(b, 's1.md')}`.replace('item k1 by the app one', 'item k1 by the phone two') })
    await a.cli(['task', 'report', 'aaaaa', 'working'])
    expect(await remote('s1.md')).toBe(`${S1}\n- [ ] item k9`.replace('item k1', 'item k1 by the phone two'))
    expect(pending(a)).toEqual([])
  })

  it('`pull` next to a command that is sending it: nothing sent from here, and it says so', async () => {
    const { a } = await boot(backend, { app: false })
    const run = await a.cli(['add', '- [ ] item k9', '--title', 'Plan', '--section', 'Tasks'], { holdReq: [1] })
    await a.cli(['pull'])
    expect(await remote('s1.md')).toBe(S1)
    expect(said(a)).not.toMatch(/Synced to|Uploading what/)
    expect(said(a)).toMatch(/still on its way from another noteflow command: s1\.md/)
    await a.cliResume(run)
    expect(await remote('s1.md')).toBe(`${S1}\n- [ ] item k9`)
    expect(pending(a)).toEqual([])
  })

  it('a mark of a dead command whose pid is alive again and whose clock was ahead does not hold it', async () => {
    const { a } = await boot(backend, { app: false })
    await a.cli(['add', '- [ ] item k9', '--title', 'Plan', '--section', 'Tasks'], { faults: cutAll })
    const locks = path.join(a.userData, 'agent-locks')
    fs.mkdirSync(locks, { recursive: true })
    fs.writeFileSync(path.join(locks, `${DIR}.deadbeefdeadbeef.sending`), JSON.stringify({ pid: process.pid, host: 'sim-A', at: new Date(sim.world.now + 3_600_000).toISOString(), files: ['s1.md', 'note.md'] }))
    await a.cli(['task', 'report', 'aaaaa', 'w'])
    expect(said(a)).toMatch(SYNCED)
    expect(await remote('s1.md')).toBe(`${S1}\n- [ ] item k9`)
    expect(pending(a)).toEqual([])
  })

  it.each([false, true])('a finish that could not go up, agent.md made on another device meanwhile: the app does not replace it (section changed there too: %s)', async (edited) => {
    const { a, b } = await boot(backend, { s1: THREE })
    await a.cli(['task', 'finish', 'ccccc', '--summary', 'REPORT-C'], { faults: cutAll })
    sim.world.advance(3000)
    if (edited) await elsewhere(b, { 's2.md': `${S2}\nphone` })
    await b.cli(['task', 'report', 'bbbbb', 'PROG-B'])
    await settleAll(a, b)
    expect(disk(a, 'agent.md')).toContain('REPORT-C')
    await a.cli(['pull'])
    await a.cli(['push'])
    for (const t of ['REPORT-C', 'PROG-B']) {
      expect(disk(a, 'agent.md')).toContain(t)
      expect(await remote('agent.md')).toContain(t)
    }
    expect(await remote('s1.md')).toBe(st('ccccc', 'review', THREE))
  })

  it.each([1, 3, 5])('…nor with a report of this computer in flight (parked at request %s)', async (n) => {
    const { a, b } = await boot(backend, { s1: THREE })
    const run = await a.cli(['task', 'report', 'aaaaa', 'PROG-A'], { holdReq: [n] })
    await a.cli(['task', 'finish', 'ccccc', '--summary', 'REPORT-C'], { faults: cutAll })
    sim.world.advance(1000)
    await a.cliResume(run)
    await settleAll(a, b)
    await a.cli(['pull'])
    await a.cli(['push'])
    for (const t of ['REPORT-C', 'PROG-A']) {
      expect(disk(a, 'agent.md')).toContain(t)
      expect(await remote('agent.md')).toContain(t)
    }
  })

  it('a temp file a killed process left in the folder goes with the next write', async () => {
    const { a } = await boot(backend, { app: false })
    const tmp = path.join(a.notesDir, DIR, '.s1.md.99999999.0a1b2c3d.tmp')
    fs.writeFileSync(tmp, 'half')
    fs.utimesSync(tmp, new Date(sim.world.now - 3_600_000), new Date(sim.world.now - 3_600_000))
    await a.cli(['add', 'n9', '--title', 'Plan', '--section', 'Notes'])
    expect(fs.existsSync(tmp)).toBe(false)
  })
})

describe.each(['github', 'cloud'] as Backend[])('%s: touch with nothing to say', (backend) => {
  it('right after a save that is up, nothing is written or sent; with something pending it is', async () => {
    const { a } = await boot(backend, { app: false })
    await a.cli(['add', 'n9', '--title', 'Plan', '--section', 'Notes'])
    sim.world.advance(5000)
    const before = disk(a, 'note.md')
    await a.cli(['touch', 'Plan'])
    expect(disk(a, 'note.md')).toBe(before)
    expect(await remote('note.md')).toBe(before)
    await a.cli(['add', 'n10', '--title', 'Plan', '--section', 'Notes'], { faults: cutAll })
    sim.world.advance(5000)
    await a.cli(['touch', 'Plan'])
    expect(await remote('s2.md')).toContain('n10')
    expect(disk(a, 'note.md')).not.toBe(before)
    expect(pending(a)).toEqual([])
  })
})
