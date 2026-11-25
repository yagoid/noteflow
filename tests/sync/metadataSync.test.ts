// Root metadata (groups.json, note-order.json…) and the writes that say nothing,
// on the real engines: an edit on each device ends with both (GitHub), and a sync
// with nothing new writes nothing — no row, no commit, no settings.json.
import { describe, it, expect, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { Sim, type Backend, type Pc } from './harness/sim'
import { mergeMetadata } from '../../electron/metadataMerge'
import { planGithubMetadataPull } from '../../electron/githubMetadata'
import { LAST_SYNC_SAVE_MS, onlyLastSyncMoved } from '../../electron/settingsFile'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js')

const json = (v: unknown) => JSON.stringify(v, null, 2)
const DIR = 'plan-abc12345'
const T0 = '2026-11-20T10:00:00.000Z'

describe('mergeMetadata', () => {
  const g = (id: string, name: string, extra = {}) => ({ id, name, ...extra })
  const base = json([g('a', 'A', { color: 'red' }), g('b', 'B'), g('c', 'C')])
  const merge = (l: unknown, r: unknown) => {
    const m = mergeMetadata(base, json(l), json(r))
    expect(cli.mergeMetadata(base, json(l), json(r))).toBe(m)
    return JSON.parse(m as string)
  }

  it('entries by id: added, renamed, removed on either side', () => {
    expect(merge([g('a', 'A', { color: 'red' }), g('b', 'B'), g('c', 'C'), g('l', 'L')], [g('r', 'R'), g('a', 'A', { color: 'red' }), g('b', 'B'), g('c', 'C')]))
      .toEqual([g('r', 'R'), g('a', 'A', { color: 'red' }), g('b', 'B'), g('c', 'C'), g('l', 'L')])
    expect(merge([g('a', 'Mine', { color: 'red' }), g('c', 'C')], [g('a', 'A', { color: 'blue' }), g('b', 'B'), g('c', 'C')]))
      .toEqual([g('a', 'Mine', { color: 'blue' }), g('c', 'C')]) // b removed here; a: name here, colour there
  })
  it('a removal against an edit: the edit stays; a real clash: the remote', () => {
    expect(merge([g('a', 'A', { color: 'red' }), g('c', 'C')], [g('a', 'A', { color: 'red' }), g('b', 'Edited'), g('c', 'C')])).toContainEqual(g('b', 'Edited'))
    expect(merge([g('a', 'L', { color: 'red' }), g('b', 'B'), g('c', 'C')], [g('a', 'R', { color: 'red' }), g('b', 'B'), g('c', 'C')])[0].name).toBe('R')
  })
  it('a reorder on one side is kept; nothing to merge → one of the two texts as is', () => {
    const l = json([g('c', 'C'), g('a', 'A', { color: 'red' }), g('b', 'B')])
    const r = json([g('a', 'A', { color: 'red' }), g('b', 'B'), g('c', 'C'), g('d', 'D')])
    expect(JSON.parse(mergeMetadata(base, l, r) as string).map((x: { id: string }) => x.id)).toEqual(['c', 'd', 'a', 'b'])
    expect(mergeMetadata(base, l, base)).toBe(l)
    expect(mergeMetadata(base, base, r)).toBe(r)
  })
  it('maps by key (note-order.json: lists inside; section-colors.json)', () => {
    const order = json({ g1: ['n1', 'n2', 'n3'], g2: ['n4'] })
    const l = json({ g1: ['n3', 'n1', 'n2'], g2: ['n4'] })
    const r = json({ g1: ['n1', 'n2', 'n3', 'n5'], g3: ['n4'] })
    expect(JSON.parse(mergeMetadata(order, l, r) as string)).toEqual({ g1: ['n3', 'n5', 'n1', 'n2'], g3: ['n4'] })
    expect(mergeMetadata(json({ todo: '#1' }), json({ todo: '#1', a: '#2' }), json({ todo: '#9' }))).toBe(json({ todo: '#9', a: '#2' }))
  })
  it('what is not JSON of one shape is not merged', () => {
    expect(mergeMetadata('[]', 'nope', '[]')).toBeNull()
    expect(mergeMetadata('[]', '{}', '[]')).toBeNull()
    expect(mergeMetadata('[1]', '[1,2]', '[3]')).toBeNull()
  })
  it('planGithubMetadataPull: merged only with the content of the base; parity with the CLI', () => {
    const [l, r] = [json([g('a', 'A', { color: 'red' }), g('b', 'B'), g('c', 'C'), g('l', 'L')]), json([g('a', 'A', { color: 'red' }), g('b', 'B'), g('c', 'C'), g('r', 'R')])]
    for (const opts of [{ reconciled: true, base }, { reconciled: true }, { reconciled: true, base: null }, { reconciled: false }, { reconciled: true, base: 'x' }]) {
      expect(cli.planGithubMetadataPull('groups.json', l, r, opts)).toEqual(planGithubMetadataPull('groups.json', l, r, opts))
    }
    expect(planGithubMetadataPull('groups.json', l, r, { reconciled: true, base })).toMatchObject({ action: 'write', merged: true, push: true, backup: false })
    expect(planGithubMetadataPull('groups.json', l, r, { reconciled: true })).toEqual({ action: 'write', content: r, backup: false, merged: false, push: false })
  })
})

describe('onlyLastSyncMoved', () => {
  const at = (ms: number) => new Date(Date.parse(T0) + ms).toISOString()
  it('true only for a later lastSync, close to the saved one, and nothing else (app = CLI)', () => {
    const cases: Array<[unknown, object, boolean]> = [
      [{ enabled: true, lastSync: at(0) }, { enabled: true, lastSync: at(60_000) }, true],
      [{ enabled: true, lastSync: at(0) }, { lastSync: at(1), enabled: true }, true],
      [{ enabled: true, lastSync: at(0) }, { enabled: true, lastSync: at(LAST_SYNC_SAVE_MS) }, false],
      [{ enabled: true, lastSync: at(10) }, { enabled: true, lastSync: at(0) }, false],
      [{ enabled: true, lastSync: at(0) }, { enabled: true, lastSync: at(1), pullSeq: 3 }, false],
      [{ enabled: true, pullSeq: 2, lastSync: at(0) }, { enabled: true, lastSync: at(1) }, false],
      [{ enabled: true }, { enabled: true, lastSync: at(1) }, false],
      [undefined, { enabled: true, lastSync: at(1) }, false],
    ]
    for (const [prev, next, expected] of cases) {
      expect(onlyLastSyncMoved(prev, next)).toBe(expected)
      expect(cli.onlyLastSyncMoved(prev, next)).toBe(expected)
    }
  })
})

let sim: Sim | null = null
afterEach(() => {
  sim?.dispose()
  sim = null
})

async function start(backend: Backend, pcs = 2) {
  const s = new Sim(backend, 5)
  sim = s
  await s.seedNote(DIR, {
    id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0, sections: [{ id: 's1', name: 'Tasks', content: 'one\n' }],
  })
  if (backend === 'github') {
    s.gh.seed('groups.json', json([{ id: 'a', name: 'A' }]))
    s.gh.seed('note-order.json', json({ a: ['x', 'y'] }))
    s.gh.seed('.noteflow-format', '2\n')
  }
  const list: Pc[] = []
  for (let i = 0; i < pcs; i++) {
    list.push(s.newPc('AB'[i]))
    await list[i].startApp()
  }
  const edit = (pc: Pc, file: string, value: unknown) => {
    s.world.nested(pc.appProc, () => {
      fs.writeFileSync(path.join(pc.notesDir, file), json(value))
      pc.app.schedulePush(file, json(value))
    })
  }
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      for (const pc of list) {
        await pc.runAppTimers(6000)
        await pc.pull()
        await pc.runAppTimers(6000)
      }
    }
  }
  const settings = (pc: Pc) => fs.readFileSync(path.join(pc.userData, 'settings.json'), 'utf-8')
  return { s, pcs: list, edit, settle, settings }
}

describe('GitHub: root metadata edited on both devices', () => {
  it('a group added on each: both, everywhere (it used to diverge for ever)', async () => {
    const t = await start('github')
    const [A, B] = t.pcs
    t.edit(A, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'l', name: 'From A' }])
    t.edit(B, 'groups.json', [{ id: 'a', name: 'Renamed in B' }])
    t.edit(A, 'note-order.json', { a: ['y', 'x'] })
    t.edit(B, 'note-order.json', { a: ['x', 'y', 'z'] })
    await t.settle()
    const groups = JSON.parse(t.s.gh.files.get('groups.json') as string)
    expect(groups).toEqual([{ id: 'a', name: 'Renamed in B' }, { id: 'l', name: 'From A' }])
    expect(JSON.parse(t.s.gh.files.get('note-order.json') as string)).toEqual({ a: ['y', 'z', 'x'] })
    for (const pc of t.pcs) {
      expect(JSON.parse(pc.readFile('groups.json') as string)).toEqual(groups)
      expect(pc.readFile('note-order.json')).toBe(t.s.gh.files.get('note-order.json'))
    }
    const before = t.s.remoteWrites()
    await t.settle()
    expect(t.s.remoteWrites()).toBe(before)
  })

  it('a group removed on one and another added on the other: the removed one does not come back', async () => {
    const t = await start('github')
    const [A, B] = t.pcs
    t.edit(A, 'groups.json', [])
    t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'r', name: 'R' }])
    await t.settle()
    for (const pc of t.pcs) expect(JSON.parse(pc.readFile('groups.json') as string)).toEqual([{ id: 'r', name: 'R' }])
  })

  it('a push never overwrites what another device uploaded meanwhile', async () => {
    const t = await start('github')
    const [A, B] = t.pcs
    t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'r', name: 'R' }])
    await B.runAppTimers(6000)
    t.edit(A, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'l', name: 'L' }])
    await A.runAppTimers(6000)
    expect(JSON.parse(t.s.gh.files.get('groups.json') as string)).toContainEqual({ id: 'r', name: 'R' })
    await t.settle()
    expect(JSON.parse(t.s.gh.files.get('groups.json') as string).map((x: { id: string }) => x.id).sort()).toEqual(['a', 'l', 'r'])
  })

  it('`noteflow push` with an old copy does not undo a newer one; with an edit of its own it keeps both', async () => {
    const t = await start('github')
    const [A, B] = t.pcs
    A.killApp()
    await A.cli(['pull'])
    t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'r', name: 'R' }])
    await B.runAppTimers(6000)
    await A.cli(['push'])
    expect(JSON.parse(t.s.gh.files.get('groups.json') as string)).toContainEqual({ id: 'r', name: 'R' })
    fs.writeFileSync(path.join(A.notesDir, 'groups.json'), json([{ id: 'a', name: 'Mine' }]))
    await A.cli(['push'])
    expect(JSON.parse(t.s.gh.files.get('groups.json') as string)).toEqual([{ id: 'a', name: 'Mine' }, { id: 'r', name: 'R' }])
    expect(JSON.parse(A.readFile('groups.json') as string)).toEqual([{ id: 'a', name: 'Mine' }, { id: 'r', name: 'R' }])
  })
})

describe('writes that say nothing', () => {
  it('Cloud: `noteflow push` does not send again root metadata the server already has', async () => {
    const t = await start('cloud', 1)
    const [A] = t.pcs
    A.killApp()
    fs.writeFileSync(path.join(A.notesDir, 'groups.json'), json([{ id: 'a', name: 'A' }]))
    fs.writeFileSync(path.join(A.notesDir, 'note-order.json'), json({ a: [] }))
    await A.cli(['push'])
    const before = t.s.remoteWrites()
    await A.cli(['push'])
    expect(t.s.remoteWrites()).toBe(before)
    fs.writeFileSync(path.join(A.notesDir, 'groups.json'), json([{ id: 'a', name: 'B' }]))
    await A.cli(['push'])
    expect(t.s.remoteWrites()).toBe(before + 1) // only the one that changed
  })

  for (const backend of ['github', 'cloud'] as Backend[]) {
    it(`${backend}: pulls with nothing new leave settings.json alone; the date is saved every few minutes`, async () => {
      const t = await start(backend, 1)
      const [A] = t.pcs
      await t.settle()
      t.s.world.advance(LAST_SYNC_SAVE_MS + 1000)
      await A.pull()
      const saved = t.settings(A)
      for (let i = 0; i < 3; i++) {
        t.s.world.advance(20_000)
        await A.pull()
      }
      expect(t.settings(A)).toBe(saved)
      t.s.world.advance(LAST_SYNC_SAVE_MS)
      await A.pull()
      expect(t.settings(A)).not.toBe(saved)
    })

    it(`${backend}: \`noteflow touch\` right after a save, with nothing edited, writes nothing; after an edit it does`, async () => {
      const t = await start(backend, 1)
      const [A] = t.pcs
      A.killApp()
      await A.cli(['pull'])
      await A.cli(['add', '- [ ] two', '--title', 'Plan', '--section', 'Tasks'])
      const before = t.s.remoteWrites()
      const anchor = A.readFile(`${DIR}/note.md`)
      t.s.world.advance(5000)
      await A.cli(['touch', 'Plan'])
      expect(t.s.remoteWrites()).toBe(before)
      expect(A.readFile(`${DIR}/note.md`)).toBe(anchor)
      // Edited outside, well after the save: a new stamp, and it goes up.
      const file = path.join(A.notesDir, DIR, 's1.md')
      fs.writeFileSync(file, 'edited by hand\n')
      const later = new Date(fs.statSync(path.join(A.notesDir, DIR, 'note.md')).mtimeMs + 30_000)
      fs.utimesSync(file, later, later)
      await A.cli(['touch', 'Plan'])
      expect(A.readFile(`${DIR}/note.md`)).not.toBe(anchor)
      expect((await t.s.remoteFiles()).get(`${DIR}/s1.md`)).toBe('edited by hand\n')
      expect((await t.s.remoteFiles()).get(`${DIR}/note.md`)).toBe(A.readFile(`${DIR}/note.md`))
      // Nothing edited, but long after: a new stamp, as always.
      const stamped = A.readFile(`${DIR}/note.md`)
      t.s.world.advance(120_000)
      await A.cli(['touch', 'Plan'])
      expect(A.readFile(`${DIR}/note.md`)).not.toBe(stamped)
    })
  }
})
