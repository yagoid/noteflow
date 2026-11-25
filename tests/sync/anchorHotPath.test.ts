// note.md out of the hot path, on the real engines (harness/sim.ts), GitHub and
// Cloud: every save rewrites its `updated`, so two devices that touch different
// things of one note always refuse each other's note.md. Nothing to resolve in
// that: no conflict, no conflict pull, the later stamp on the remote.
import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { Sim, type Backend, type Pc } from './harness/sim'
import { anchorOnlyStamps } from '../../electron/anchorMerge'

const DIR = 'plan-abc12345'
const ANCHOR = `${DIR}/note.md`
const T0 = '2026-11-20T10:00:00.000Z'

let sim: Sim | null = null
afterEach(() => {
  sim?.dispose()
  sim = null
})

const stampOf = (text: string | null | undefined) => Date.parse(/^updated: *["']?([^"'\n]+)/m.exec(text ?? '')?.[1] ?? '')

async function start(backend: Backend) {
  const s = new Sim(backend, 4)
  sim = s
  await s.seedNote(DIR, {
    id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0,
    sections: [{ id: 's1', name: 'Tasks', content: 'one\n' }, { id: 's2', name: 'Notes', content: 'two\n' }],
  })
  const [A, B] = [s.newPc('A'), s.newPc('B')]
  for (const pc of [A, B]) await pc.startApp()
  const asked: string[] = []
  const listen = (pc: Pc) => pc.app.onRemoteConflict(() => asked.push(pc.name))
  listen(A)
  listen(B)
  const remote = async (rel: string) => (await s.remoteFiles()).get(rel)
  /** Writes the remote took while `fn` ran. */
  const writes = async (fn: () => Promise<unknown>) => {
    const before = s.remoteWrites()
    await fn()
    return s.remoteWrites() - before
  }
  const fire = (pc: Pc) => pc.runAppTimers(6000)
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      for (const pc of [A, B]) {
        await fire(pc)
        await pc.tick()
        await fire(pc)
      }
    }
  }
  const converged = async () => {
    const files = await s.remoteFiles()
    for (const pc of [A, B]) expect([...pc.diskFiles()].sort(), pc.name).toEqual([...files].sort())
    expect([...files.keys()].filter((f) => !f.startsWith(`${DIR}/`))).toEqual([]) // no conflict copy
  }
  return { s, A, B, asked, remote, writes, fire, settle, converged }
}

const rename = (from: string, to: string) => (anchor: string) => anchor.replace(new RegExp(`(name: ["']?)${from}(["']?)$`, 'm'), `$1${to}$2`)
const title = (to: string) => (anchor: string) => anchor.replace(/^title:.*$/m, `title: ${to}`)

for (const backend of ['github', 'cloud'] as Backend[]) {
  describe(`note.md out of the hot path — ${backend}`, () => {
    it('two devices edit different sections: no conflict, no conflict pull, the later stamp wins', async () => {
      const t = await start(backend)
      t.A.save(DIR, { 's1.md': 'one A\n' })
      t.s.world.advance(1000)
      t.B.save(DIR, { 's2.md': 'two B\n' })
      await t.fire(t.B) // B first: the later stamp is on the remote
      const late = await t.remote(ANCHOR)
      expect(await t.writes(() => t.fire(t.A))).toBe(1) // A: its section only — the remote note.md is newer
      expect(t.asked).toEqual([])
      expect(await t.remote(ANCHOR)).toBe(late)
      expect(t.A.readFile(ANCHOR)).toBe(late)
      await t.settle()
      expect(await t.remote(`${DIR}/s1.md`)).toBe('one A\n')
      expect(await t.remote(`${DIR}/s2.md`)).toBe('two B\n')
      await t.converged()
    })

    it('the same, the earlier one first: the later stamp goes up on top, once, and nothing is asked', async () => {
      const t = await start(backend)
      t.A.save(DIR, { 's1.md': 'one A\n' })
      t.s.world.advance(1000)
      t.B.save(DIR, { 's2.md': 'two B\n' })
      const mine = t.B.readFile(ANCHOR)
      await t.fire(t.A)
      expect(await t.writes(() => t.fire(t.B))).toBe(2)
      expect(await t.remote(ANCHOR)).toBe(mine)
      expect(t.asked).toEqual([])
      await t.settle()
      await t.converged()
      expect(await t.writes(() => t.settle())).toBe(0)
    })

    it('only the stamp here, a rename there: the rename stays, nothing is asked, the next cycle brings it', async () => {
      const t = await start(backend)
      t.A.save(DIR, {}, rename('Tasks', 'Renamed there'))
      t.s.world.advance(1000)
      t.B.save(DIR, { 's2.md': 'two B\n' })
      await t.fire(t.A)
      await t.fire(t.B)
      expect(t.asked).toEqual([])
      expect(await t.remote(ANCHOR)).toContain('Renamed there')
      expect(stampOf(await t.remote(ANCHOR))).toBeGreaterThanOrEqual(stampOf(t.B.readFile(ANCHOR)))
      await t.settle()
      expect(t.B.readFile(ANCHOR)).toContain('Renamed there')
      await t.converged()
    })

    it('a rename here, only the stamp there: the rename goes up, nothing is asked', async () => {
      const t = await start(backend)
      t.B.save(DIR, { 's2.md': 'two B\n' })
      t.s.world.advance(1000)
      t.A.save(DIR, {}, title('Renamed here'))
      await t.fire(t.B)
      await t.fire(t.A)
      expect(t.asked).toEqual([])
      expect(await t.remote(ANCHOR)).toContain('Renamed here')
      await t.settle()
      await t.converged()
      expect(t.B.readFile(ANCHOR)).toContain('Renamed here')
    })

    it('the same with the other clock ten minutes ahead: the rename is not lost behind a newer stamp', async () => {
      const t = await start(backend)
      t.B.setSkew(600_000)
      t.B.save(DIR, { 's2.md': 'two B\n' })
      await t.fire(t.B)
      t.A.save(DIR, {}, title('Renamed here'))
      await t.fire(t.A)
      expect(t.asked).toEqual([])
      expect(await t.remote(ANCHOR)).toContain('Renamed here')
      await t.settle()
      await t.converged()
      expect(t.B.readFile(ANCHOR)).toContain('Renamed here')
      expect(await t.writes(() => t.settle())).toBe(0)
    })

    it('a title here and a section name there: both (it used to keep the remote one, silently)', async () => {
      const t = await start(backend)
      t.A.save(DIR, {}, title('Renamed here'))
      t.s.world.advance(1000)
      t.B.save(DIR, {}, rename('Notes', 'Renamed there'))
      await t.fire(t.A)
      await t.fire(t.B)
      await t.settle()
      const anchor = await t.remote(ANCHOR)
      expect(anchor).toContain('title: Renamed here')
      expect(anchor).toContain('Renamed there')
      await t.converged()
      expect(await t.writes(() => t.settle())).toBe(0)
    })

    it('each one renames a section while the app and the CLI of a PC share the disk', async () => {
      const t = await start(backend)
      await t.A.cli(['section', 'rename', 'Plan', 'Tasks', 'By the CLI'])
      t.s.world.advance(1000)
      t.B.save(DIR, {}, rename('Notes', 'By the app'))
      await t.fire(t.B)
      await t.settle()
      const anchor = await t.remote(ANCHOR)
      expect(anchor).toContain('By the CLI')
      expect(anchor).toContain('By the app')
      await t.converged()
    })

    it('a save that lands while the refused note.md is being settled is not overwritten', async () => {
      const t = await start(backend)
      t.A.save(DIR, { 's1.md': 'one A\n' })
      t.s.world.advance(1000)
      t.B.save(DIR, { 's2.md': 'two B\n' })
      await t.fire(t.B)
      // A's note.md: the newer save of A (a rename) happens while its upload is out.
      await t.A.runAppTimers(6000, { holdReq: [1] })
      expect(t.s.world.parked(t.A.appProc).length).toBe(1)
      t.A.save(DIR, {}, title('While it was out'))
      await t.s.world.resumeProc(t.A.appProc)
      await t.settle()
      expect(await t.remote(ANCHOR)).toContain('While it was out')
      expect(await t.remote(`${DIR}/s1.md`)).toBe('one A\n')
      await t.converged()
    })

    it('a section dropped here while it is edited there: left to the pull, and the edit is listed', async () => {
      const t = await start(backend)
      t.B.save(DIR, { 's2.md': 'two, edited there\n' })
      await t.fire(t.B)
      t.s.world.advance(1000)
      t.A.save(DIR, {}, (a) => a.replace(/ {2}- id: s2\n(?: {4}.*\n)*/, ''))
      await t.fire(t.A)
      expect(t.asked).toContain('A')
      await t.settle()
      expect(await t.remote(`${DIR}/s2.md`)).toBe('two, edited there\n')
      await t.converged()
    })

    it('touching or saving again the same thing: one stamp, then nothing', async () => {
      const t = await start(backend)
      t.A.save(DIR, { 's1.md': 'one A\n' })
      await t.fire(t.A)
      await t.settle()
      expect(await t.writes(() => t.settle())).toBe(0)
      const before = t.A.readFile(ANCHOR) as string
      expect(anchorOnlyStamps(before, (await t.remote(ANCHOR)) as string)).toBe(true)
    })
  })
}

// An upload on its way while a pull applies another device's version: what it
// carries is older than the disk, and must not be taken for a newer stamp of it.
describe('a pull reconciles the note while an upload of note.md is out', () => {
  for (const backend of ['github', 'cloud'] as Backend[]) {
    for (const [what, edit, kept] of [
      ['a rename', (t: Awaited<ReturnType<typeof start>>) => t.B.save(DIR, {}, title('From B')), /title: From B/],
      ['a section removed', (t: Awaited<ReturnType<typeof start>>) => t.B.save(DIR, {}, (a) => a.replace(/ {2}- id: s2\n(?: {4}.*\n)*/, '')), /^(?!.*id: "?s2)/s],
      ['a section added', (t: Awaited<ReturnType<typeof start>>) => t.B.save(DIR, { 's3.md': 'three\n' }, (a) => a.replace(/(sections:\n)/, '$1  - id: s3\n    name: New\n    file: s3.md\n')), /s3\.md/],
    ] as const) {
      for (const hold of ['request', 'answer'] as const) {
        it(`${backend}: ${what} there (${hold} held)`, async () => {
          const t = await start(backend)
          const { world } = t.s
          world.arm(t.A.appProc, { holdReq: [1] })
          const app = t.A.app
          const op = await world.exec(t.A.appProc, () => app.pullNotes(t.A.notesDir))
          // A typed in s1 before that: its uploads start while its pull is still out.
          t.A.save(DIR, { 's1.md': 'one A\n' })
          world.advance(1000)
          edit(t)
          if (what === 'a section removed') {
            fs.unlinkSync(path.join(t.B.notesDir, DIR, 's2.md'))
            await world.exec(t.B.appProc, () => t.B.app.scheduleDelete(`${DIR}/s2.md`, { [`${DIR}/s2.md`]: 'two\n' }))
          }
          await t.fire(t.B)
          const pullGates = world.parked(t.A.appProc)
          world.arm(t.A.appProc, hold === 'request' ? { holdReq: [1, 2, 3, 4, 5, 6] } : { holdRes: [1, 2, 3, 4, 5, 6] })
          await world.runTimers(t.A.appProc, 6000)
          for (const g of pullGates) await world.release(g)
          // Let the pull's own requests through until it is done; the uploads stay out.
          for (let i = 0; i < 12 && op.state === 'running'; i++) {
            const gate = world.parked(t.A.appProc).find((g) => /trees|contents|blobs|commits|files\?|repos\/[^/]+\/[^/]+$/.test(g.req.path) && g.req.method === 'GET')
            if (!gate) break
            await world.release(gate)
          }
          expect(op.state).not.toBe('failed')
          await world.resumeProc(t.A.appProc)
          expect(await t.remote(ANCHOR)).toMatch(kept)
          await t.B.pull() // the other device looks before anything could be put right
          await t.settle()
          expect(await t.remote(ANCHOR)).toMatch(kept)
          expect(await t.remote(`${DIR}/s1.md`)).toBe('one A\n')
          if (what === 'a section removed') expect(await t.remote(`${DIR}/s2.md`)).toBeUndefined()
          await t.converged()
        })
      }
    }
  }
})
