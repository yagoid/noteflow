// Root metadata (groups.json, note-order.json…) and the writes that say nothing,
// on the real engines: an edit on each device ends with both (GitHub), and a sync
// with nothing new writes nothing — no row, no commit, no settings.json.
import { describe, it, expect, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { Sim, type Backend, type Pc } from './harness/sim'
import { mergeMetadata } from '../../electron/metadataMerge'
import { METADATA_DEFER_PULLS, planGithubMetadataPull, readableMetadata } from '../../electron/githubMetadata'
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
  it('planGithubMetadataPull: merged when edited here too, united without the base, never over an unreadable remote; parity with the CLI', () => {
    const [l, r] = [json([g('a', 'A', { color: 'red' }), g('b', 'B'), g('c', 'C'), g('l', 'L')]), json([g('a', 'A', { color: 'red' }), g('b', 'B'), g('c', 'C'), g('r', 'R')])]
    const texts = [l, r, '', 'nope', '{}', '[1]', '[]', 'null', json({ a: 1 })]
    for (const file of ['groups.json', 'note-order.json']) {
      for (const opts of [{ reconciled: true, edited: true, base }, { reconciled: true }, { reconciled: true, edited: true, base: null }, { reconciled: false }, { reconciled: true, edited: true, base: 'x' }]) {
        for (const local of [...texts, null]) {
          for (const remote of texts) {
            const d = planGithubMetadataPull(file, local, remote, opts)
            expect(cli.planGithubMetadataPull(file, local, remote, opts)).toEqual(d)
            if (local === null || d.action === 'keep') continue
            // Whatever was edited here is either in what is written or backed up; a readable file is never replaced by an unreadable one.
            if ('edited' in opts) expect(d.backup, `${file} ${local} ${remote}`).toBe(true)
            if (readableMetadata(file, local)) expect(readableMetadata(file, d.content)).toBe(true)
          }
        }
      }
    }
    expect(planGithubMetadataPull('groups.json', l, r, { reconciled: true, edited: true, base })).toMatchObject({ action: 'write', merged: true, push: true, backup: true })
    expect(planGithubMetadataPull('groups.json', l, r, { reconciled: true })).toEqual({ action: 'write', content: r, backup: false, merged: false, push: false })
    const united = planGithubMetadataPull('groups.json', l, r, { reconciled: true, edited: true, base: null })
    expect(united.action === 'write' && JSON.parse(united.content).map((x: { id: string }) => x.id).sort()).toEqual(['a', 'b', 'c', 'l', 'r'])
    for (const bad of ['', 'nope', '{}']) expect(planGithubMetadataPull('groups.json', l, bad, { reconciled: true, edited: true, base })).toEqual({ action: 'keep', push: true })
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

/** `seedCloud`: NoteFlow Cloud starts with the same groups.json and note-order.json as GitHub. */
async function start(backend: Backend, pcs = 2, seedCloud = false) {
  const s = new Sim(backend, 5)
  sim = s
  await s.seedNote(DIR, {
    id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0, sections: [{ id: 's1', name: 'Tasks', content: 'one\n' }],
  })
  if (backend === 'github') {
    s.gh.seed('groups.json', json([{ id: 'a', name: 'A' }]))
    s.gh.seed('note-order.json', json({ a: ['x', 'y'] }))
    s.gh.seed('.noteflow-format', '2\n')
  } else if (seedCloud) {
    await s.seedFile('groups.json', json([{ id: 'a', name: 'A' }]), T0)
    await s.seedFile('note-order.json', json({ a: ['x', 'y'] }), T0)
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

  const MINE = [{ id: 'a', name: 'A' }, { id: 'l', name: 'L' }]
  for (const [what, remote] of [['emptied', ''], ['not JSON', '[{"id":'], ['another shape', '{"a":1}']]) {
    it(`GitHub's copy is ${what}: what was edited here stays and goes up (app and CLI)`, async () => {
      const t = await start('github')
      const [A] = t.pcs
      t.edit(A, 'groups.json', MINE)
      t.s.gh.seed('groups.json', remote)
      await t.settle()
      expect(JSON.parse(t.s.gh.files.get('groups.json') as string)).toEqual(MINE)
      for (const pc of t.pcs) expect(JSON.parse(pc.readFile('groups.json') as string)).toEqual(MINE)
      // The CLI, alone.
      A.killApp()
      t.s.gh.seed('groups.json', remote)
      await A.cli(['pull'])
      expect(JSON.parse(A.readFile('groups.json') as string)).toEqual(MINE)
      await A.cli(['push'])
      expect(JSON.parse(t.s.gh.files.get('groups.json') as string)).toEqual(MINE)
    })
  }

  for (const who of ['app', 'cli pull', 'cli push']) {
    it(`the base is gone from GitHub (${who}): both edits united, the local file backed up`, async () => {
      const t = await start('github', 1)
      const [A] = t.pcs
      if (who !== 'app') {
        A.killApp()
        await A.cli(['pull'])
      }
      t.s.gh.seed('groups.json', json([{ id: 'a', name: 'A' }, { id: 'r', name: 'R' }]))
      for (const [sha, text] of t.s.gh.blobs) if (text === json([{ id: 'a', name: 'A' }])) t.s.gh.blobs.delete(sha)
      if (who === 'app') {
        t.edit(A, 'groups.json', MINE)
        await t.settle()
      } else {
        fs.writeFileSync(path.join(A.notesDir, 'groups.json'), json(MINE))
        if (who === 'cli pull') await A.cli(['pull'])
        await A.cli(['push'])
      }
      const ids = (text: string | null | undefined) => JSON.parse(text as string).map((x: { id: string }) => x.id).sort()
      expect(ids(t.s.gh.files.get('groups.json'))).toEqual(['a', 'l', 'r'])
      expect(ids(A.readFile('groups.json'))).toEqual(['a', 'l', 'r'])
      const backups = path.join(A.userData, 'github-metadata-backups')
      expect(fs.readdirSync(backups).map((d) => fs.readFileSync(path.join(backups, d, 'groups.json'), 'utf-8'))).toContain(json(MINE))
    })
  }

  it('`noteflow push` of a file this CLI never reconciled: united with GitHub\'s, not over it', async () => {
    const t = await start('github', 1)
    const [A] = t.pcs
    A.killApp()
    fs.rmSync(path.join(A.userData, 'cli-github-state.json'), { force: true })
    fs.rmSync(path.join(A.userData, 'sync-state.json'), { force: true })
    fs.rmSync(path.join(A.userData, 'sync-bases'), { recursive: true, force: true }) // nobody on this disk reconciled it
    fs.writeFileSync(path.join(A.notesDir, 'groups.json'), json([{ id: 'l', name: 'L' }]))
    await A.cli(['push'])
    expect(JSON.parse(t.s.gh.files.get('groups.json') as string).map((x: { id: string }) => x.id).sort()).toEqual(['a', 'l'])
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

describe('NoteFlow Cloud: root metadata edited on both devices (as on GitHub)', () => {
  const remoteJson = async (s: Sim, file: string) => JSON.parse((await s.remoteRoot(file)) as string)
  const ids = (list: Array<{ id: string }>) => list.map((x) => x.id).sort()
  const names = (text: string | null | undefined) => (JSON.parse(text as string) as Array<{ name: string }>).map((x) => x.name).sort()

  it('a group added on each: both, everywhere; a rename on one and an order on the other: both', async () => {
    const t = await start('cloud', 2, true)
    const [A, B] = t.pcs
    t.edit(A, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'l', name: 'From A' }])
    t.edit(B, 'groups.json', [{ id: 'a', name: 'Renamed in B' }])
    t.edit(A, 'note-order.json', { a: ['y', 'x'] })
    t.edit(B, 'note-order.json', { a: ['x', 'y', 'z'] })
    await t.settle()
    const groups = await remoteJson(t.s, 'groups.json')
    expect(groups).toEqual([{ id: 'a', name: 'Renamed in B' }, { id: 'l', name: 'From A' }])
    expect(await remoteJson(t.s, 'note-order.json')).toEqual({ a: ['y', 'z', 'x'] })
    for (const pc of t.pcs) {
      expect(JSON.parse(pc.readFile('groups.json') as string)).toEqual(groups)
      expect(pc.readFile('note-order.json')).toBe(await t.s.remoteRoot('note-order.json'))
    }
    const before = t.s.remoteWrites()
    await t.settle()
    expect(t.s.remoteWrites()).toBe(before)
  })

  it('a group removed on one and another added on the other: the removed one does not come back', async () => {
    const t = await start('cloud', 2, true)
    const [A, B] = t.pcs
    t.edit(A, 'groups.json', [])
    t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'r', name: 'R' }])
    await t.settle()
    expect(await remoteJson(t.s, 'groups.json')).toEqual([{ id: 'r', name: 'R' }])
    for (const pc of t.pcs) expect(JSON.parse(pc.readFile('groups.json') as string)).toEqual([{ id: 'r', name: 'R' }])
  })

  it('an upload never overwrites what another device uploaded meanwhile: rejected, merged, sent again', async () => {
    const t = await start('cloud', 2, true)
    const [A, B] = t.pcs
    await t.settle()
    t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'r', name: 'R' }])
    await B.runAppTimers(6000)
    t.edit(A, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'l', name: 'L' }])
    await A.runAppTimers(6000)
    expect(await remoteJson(t.s, 'groups.json')).toContainEqual({ id: 'r', name: 'R' })
    await t.settle()
    expect(ids(await remoteJson(t.s, 'groups.json'))).toEqual(['a', 'l', 'r'])
  })

  it('the bases are gone (state lost): the local file is united with the server\'s, never sent blind over it', async () => {
    const t = await start('cloud', 2, true)
    const [A, B] = t.pcs
    await t.settle()
    t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'r', name: 'R' }])
    await B.runAppTimers(6000)
    A.killApp()
    A.loseState('app')
    fs.rmSync(path.join(A.userData, 'sync-bases'), { recursive: true, force: true })
    fs.writeFileSync(path.join(A.notesDir, 'groups.json'), json([{ id: 'a', name: 'A' }, { id: 'l', name: 'L' }]))
    await A.startApp()
    await t.settle()
    expect(ids(await remoteJson(t.s, 'groups.json'))).toEqual(['a', 'l', 'r'])
    for (const pc of t.pcs) expect(ids(JSON.parse(pc.readFile('groups.json') as string))).toEqual(['a', 'l', 'r'])
  })

  for (const backend of ['github', 'cloud'] as Backend[]) {
    it(`${backend}: \`noteflow group create\` / \`folder create\` / \`group delete\` go up at once, merged with what changed there`, async () => {
      const t = await start(backend, 2, true)
      const [A, B] = t.pcs
      await t.settle()
      A.killApp()
      t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'r', name: 'From B' }])
      await B.runAppTimers(6000)
      const remote = async () => names(await t.s.remoteRoot('groups.json'))
      const created = await A.cli(['group', 'create', 'From the CLI'])
      expect(created.proc.logs.join(' ')).toContain(backend === 'cloud' ? 'Synced to NoteFlow Cloud' : 'Synced to GitHub')
      expect(await remote()).toEqual(['A', 'From B', 'From the CLI'])
      expect(names(A.readFile('groups.json'))).toEqual(['A', 'From B', 'From the CLI'])
      await A.cli(['folder', 'create', 'Carpeta', '--group', 'From the CLI'])
      expect(names(await t.s.remoteRoot('folders.json'))).toEqual(['Carpeta'])
      await A.cli(['group', 'delete', 'A', '--yes'])
      expect(await remote()).toEqual(['From B', 'From the CLI'])
      await t.settle()
      expect(await remote()).toEqual(['From B', 'From the CLI'])
      expect(names(B.readFile('groups.json'))).toEqual(['From B', 'From the CLI'])
    })
  }

  it('an edit pending from before root metadata had bases (journal kept, no base): it stays where it clashes (review P1, 1)', async () => {
    const t = await start('cloud', 1, true)
    const [A] = t.pcs
    await t.settle()
    t.edit(A, 'groups.json', [{ id: 'a', name: 'Renamed offline' }])
    t.edit(A, 'note-order.json', { a: ['y', 'x'] })
    A.killApp() // within the 5 s debounce: the journal keeps both
    // What an earlier version leaves: the journal, and no base of a root JSON anywhere.
    for (const f of ['cloud-sync-state.json', 'cloud-sync-state.json.bak']) {
      const file = path.join(A.userData, f)
      if (!fs.existsSync(file)) continue
      const st = JSON.parse(fs.readFileSync(file, 'utf-8'))
      for (const rel of ['groups.json', 'note-order.json']) delete st.bases?.[rel]
      delete st.sharedBases
      fs.writeFileSync(file, JSON.stringify(st))
    }
    expect(fs.existsSync(path.join(A.userData, 'sync-bases'))).toBe(true)
    fs.rmSync(path.join(A.userData, 'sync-bases'), { recursive: true, force: true })
    await A.startApp()
    await t.settle()
    expect(JSON.parse(A.readFile('groups.json') as string)).toEqual([{ id: 'a', name: 'Renamed offline' }])
    expect(JSON.parse(A.readFile('note-order.json') as string)).toEqual({ a: ['y', 'x'] })
    expect(await remoteJson(t.s, 'groups.json')).toEqual([{ id: 'a', name: 'Renamed offline' }])
    expect(await remoteJson(t.s, 'note-order.json')).toEqual({ a: ['y', 'x'] })
  })

  it('an old pending edit without a base wins its clash with a newer one of another device: that one is kept in the backups (2nd review, B / R8)', async () => {
    const t = await start('cloud', 2, true)
    const [A, B] = t.pcs
    await t.settle()
    t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'y', name: 'Y' }, { id: 'z', name: 'Z' }])
    await t.settle()
    t.edit(A, 'groups.json', [{ id: 'a', name: 'A old diary' }, { id: 'y', name: 'Y' }, { id: 'z', name: 'Z' }])
    A.killApp() // within the debounce: pending
    const theirs = [{ id: 'a', name: 'A' }, { id: 'z', name: 'Z2' }]
    t.edit(B, 'groups.json', theirs)
    await B.runAppTimers(6000)
    // What an earlier version leaves: the journal, and no base of a root JSON.
    for (const f of ['cloud-sync-state.json', 'cloud-sync-state.json.bak']) {
      const file = path.join(A.userData, f)
      if (!fs.existsSync(file)) continue
      const st = JSON.parse(fs.readFileSync(file, 'utf-8'))
      delete st.bases?.['groups.json']
      delete st.sharedBases
      fs.writeFileSync(file, JSON.stringify(st))
    }
    fs.rmSync(path.join(A.userData, 'sync-bases'), { recursive: true, force: true })
    await A.startApp()
    await t.settle()
    // The pending rename of A stays (no base can tell what B changed after it)…
    expect(names(await t.s.remoteRoot('groups.json'))).toContain('A old diary')
    // …and what B wrote is not lost without a trace.
    const dir = path.join(A.userData, 'cloud-metadata-backups')
    const copies = fs.readdirSync(dir).map((d) => path.join(dir, d, 'groups.remote.json')).filter((f) => fs.existsSync(f))
    expect(copies.map((f) => JSON.parse(fs.readFileSync(f, 'utf-8')))).toContainEqual(theirs)
  })

  it('the same with the CLI: `noteflow pull` keeps the pending edit and backs up the other device\'s version (app = CLI)', async () => {
    const t = await start('cloud', 2, true)
    const [A, B] = t.pcs
    await t.settle()
    A.killApp()
    t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'z', name: 'Z' }])
    await B.runAppTimers(6000)
    await A.cli(['pull'])
    // A hand edit the CLI could not send (pending), and no base of groups.json on this disk.
    fs.writeFileSync(path.join(A.notesDir, 'groups.json'), json([{ id: 'a', name: 'A by hand' }, { id: 'z', name: 'Z' }]))
    const settingsFile = path.join(A.userData, 'settings.json')
    const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf-8'))
    settings.cliCloud = { ...settings.cliCloud, pendingUpserts: ['groups.json'] }
    fs.writeFileSync(settingsFile, JSON.stringify(settings))
    for (const f of ['cli-cloud-state.json', 'cli-cloud-state.json.bak', 'cloud-sync-state.json', 'cloud-sync-state.json.bak']) {
      const file = path.join(A.userData, f)
      if (!fs.existsSync(file)) continue
      const st = JSON.parse(fs.readFileSync(file, 'utf-8'))
      delete st.bases?.['groups.json']
      delete st.sharedBases
      fs.writeFileSync(file, JSON.stringify(st))
    }
    fs.rmSync(path.join(A.userData, 'sync-bases'), { recursive: true, force: true })
    const theirs = [{ id: 'a', name: 'A there' }, { id: 'z', name: 'Z' }]
    t.edit(B, 'groups.json', theirs)
    await B.runAppTimers(6000)
    await A.cli(['pull'])
    expect(names(await t.s.remoteRoot('groups.json'))).toEqual(['A by hand', 'Z'])
    const dir = path.join(A.userData, 'cloud-metadata-backups')
    const copies = fs.readdirSync(dir).map((d) => path.join(dir, d, 'groups.remote.json')).filter((f) => fs.existsSync(f))
    expect(copies.map((f) => JSON.parse(fs.readFileSync(f, 'utf-8')))).toContainEqual(theirs)
  })

  // 3rd review, 1: a store read from its copy that is never rebuilt (a note folder keeps
  // failing) must not defer groups.json for ever: METADATA_DEFER_PULLS pulls, then the
  // no-base rule with both versions backed up.
  for (const who of ['app', 'cli'] as const) {
    it(`${who}: a base without its text in a restored store is deferred ${METADATA_DEFER_PULLS} pulls at most, then united with both versions backed up`, async () => {
      const t = await start('cloud', 2, true)
      const [A, B] = t.pcs
      t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'y', name: 'Y' }])
      await t.settle()
      if (who === 'cli') {
        A.killApp()
        await A.cli(['pull'])
      }
      // The disk moved on from the base (a change here nobody journaled), and the base's text is gone.
      fs.writeFileSync(path.join(A.notesDir, 'groups.json'), json([{ id: 'a', name: 'A' }, { id: 'y', name: 'Y' }, { id: 'n', name: 'New here' }]))
      const stores = path.join(A.userData, 'sync-bases')
      const restore = () => {
        for (const key of fs.readdirSync(stores)) {
          const file = path.join(stores, key, 'state.json')
          if (!fs.existsSync(file)) continue
          const st = JSON.parse(fs.readFileSync(file, 'utf-8'))
          if (st.backend !== 'cloud') continue
          const base = st.files['groups.json']
          if (base) for (const dir of [path.join(stores, key, 'content'), path.join(A.userData, 'cloud-base-content'), path.join(A.userData, 'cli-cloud-base-content')]) fs.rmSync(path.join(dir, base.hash), { force: true })
          st.restored = true
          fs.writeFileSync(file, JSON.stringify(st))
        }
      }
      t.edit(B, 'groups.json', [{ id: 'a', name: 'A there' }, { id: 'y', name: 'Y' }])
      await B.runAppTimers(6000)
      const pull = async () => {
        restore() // never rebuilt
        t.s.world.advance(1000)
        if (who === 'app') await A.pull()
        else await A.cli(['pull'])
      }
      for (let i = 0; i < METADATA_DEFER_PULLS; i++) {
        await pull()
        expect(names(A.readFile('groups.json')), `pull ${i + 1}`).toEqual(['A', 'New here', 'Y'])
      }
      await pull()
      expect(names(A.readFile('groups.json'))).toEqual(['A there', 'New here', 'Y'])
      const dir = path.join(A.userData, 'cloud-metadata-backups')
      const copies = fs.readdirSync(dir).flatMap((d) => fs.readdirSync(path.join(dir, d)).map((f) => `${f}:${names(fs.readFileSync(path.join(dir, d, f), 'utf-8'))}`))
      expect(copies).toContain('groups.remote.json:A there,Y')
      expect(copies).toContain('groups.json:A,New here,Y')
    })
  }

  it('an account without groups.json and two devices connecting at once, each with its own: both kept (review P1, 4)', async () => {
    const s = new Sim('cloud', 5)
    sim = s
    await s.seedNote(DIR, { id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0, sections: [{ id: 's1', name: 'Tasks', content: 'one\n' }] })
    const pcs: Pc[] = []
    for (const name of ['A', 'B']) {
      const pc = s.newPc(name)
      fs.mkdirSync(pc.notesDir, { recursive: true })
      fs.writeFileSync(path.join(pc.notesDir, 'groups.json'), json([{ id: `g${name}`, name: `From ${name}` }]))
      await pc.startApp()
      pcs.push(pc)
    }
    for (const pc of pcs) await pc.runAppTimers(6000)
    for (let i = 0; i < 3; i++) {
      for (const pc of pcs) {
        await pc.runAppTimers(6000)
        await pc.pull()
        await pc.runAppTimers(6000)
      }
    }
    expect(names(await s.remoteRoot('groups.json'))).toEqual(['From A', 'From B'])
    for (const pc of pcs) expect(names(pc.readFile('groups.json'))).toEqual(['From A', 'From B'])
  })

  for (const backend of ['github', 'cloud'] as Backend[]) {
    it(`${backend}: another device uploads between the command's read and its upload: merged, not overwritten (review P1, 2)`, async () => {
      const t = await start(backend, 2, true)
      const [A, B] = t.pcs
      await t.settle()
      A.killApp()
      const { world } = t.s
      const run = await A.cli(['group', 'create', 'FromCLI'], { holdReq: Array.from({ length: 80 }, (_, i) => i + 1) })
      // Held at its last read of groups.json before the upload (GitHub: the GET of the PUT; Cloud: the upload itself).
      const last = backend === 'github' ? (g: { req: { method: string; path: string } }) => g.req.method === 'GET' && /contents\/groups\.json/.test(g.req.path)
        : (g: { req: { method: string; path: string } }) => g.req.method === 'POST' && /rpc\/cloud_upsert_file/.test(g.req.path)
      let seen = 0
      for (let i = 0; i < 80; i++) {
        const g = world.parked(run.proc)[0]
        if (!g) break
        if (last(g) && ++seen === (backend === 'github' ? 2 : 1)) break
        await world.release(g)
      }
      expect(seen).toBeGreaterThan(0)
      t.edit(B, 'groups.json', [...JSON.parse(B.readFile('groups.json') as string), { id: 'r', name: 'From B' }])
      await B.runAppTimers(6000)
      await A.cliResume(run)
      expect(run.proc.logs.join(' ')).toContain(backend === 'cloud' ? 'Synced to NoteFlow Cloud' : 'Synced to GitHub')
      expect(names(await t.s.remoteRoot('groups.json'))).toEqual(['A', 'From B', 'FromCLI'])
      await A.startApp()
      await t.settle()
      for (const pc of t.pcs) expect(names(pc.readFile('groups.json'))).toEqual(['A', 'From B', 'FromCLI'])
    })
  }

  it('`noteflow group create` without network: pending; the next `noteflow push` sends it, merged, once', async () => {
    const t = await start('cloud', 2, true)
    const [A, B] = t.pcs
    await t.settle()
    A.killApp()
    const offline = { faults: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, 'cut' as const])) }
    const run = await A.cli(['group', 'create', 'Offline'], offline)
    expect(run.proc.logs.join(' ')).toContain("run 'noteflow push' to retry")
    t.edit(B, 'groups.json', [{ id: 'a', name: 'A' }, { id: 'r', name: 'From B' }])
    await B.runAppTimers(6000)
    await A.cli(['push'])
    expect(names(await t.s.remoteRoot('groups.json'))).toEqual(['A', 'From B', 'Offline'])
    const again = t.s.remoteWrites()
    await A.cli(['push'])
    expect(t.s.remoteWrites()).toBe(again)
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
    })

    it(`${backend}: \`noteflow touch\` right after a change that has not gone up sends note.md`, async () => {
      const t = await start(backend, 1)
      const [A] = t.pcs
      A.killApp()
      await A.cli(['pull'])
      const remote = async () => (await t.s.remoteFiles()).get(`${DIR}/note.md`)
      const offline = { faults: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, 'cut' as const])) }
      // The title, by hand, on a note saved a moment ago.
      await A.cli(['add', '- [ ] two', '--title', 'Plan', '--section', 'Tasks'])
      const file = path.join(A.notesDir, DIR, 'note.md')
      fs.writeFileSync(file, (A.readFile(`${DIR}/note.md`) as string).replace(/^title: .*$/m, 'title: "By hand"'))
      await A.cli(['touch', 'By hand'])
      expect(await remote()).toContain('By hand')
      // A section renamed, then one added, without network.
      await A.cli(['section', 'rename', 'By hand', 'Tasks', 'Renamed'], offline)
      expect(await remote()).not.toContain('Renamed')
      await A.cli(['touch', 'By hand'])
      expect(await remote()).toContain('Renamed')
      await A.cli(['section', 'add', 'By hand', 'Added'], offline)
      expect(await remote()).not.toContain('Added')
      await A.cli(['touch', 'By hand'])
      expect(await remote()).toContain('Added')
      const listed = [...((await remote()) as string).matchAll(/file: "?([\w-]+\.md)/g)].map((m) => `${DIR}/${m[1]}`)
      for (const rel of listed) expect((await t.s.remoteFiles()).has(rel), rel).toBe(true)
      // An edit of a section that did not go up: its stamp does.
      await A.cli(['set', 'By hand', 'Renamed', '--text', 'offline'], offline)
      await A.cli(['touch', 'By hand'])
      expect((await t.s.remoteFiles()).get(`${DIR}/s1.md`)).toBe('offline')
      expect(await remote()).toBe(A.readFile(`${DIR}/note.md`))
    })

    it(`${backend}: \`noteflow touch\` long after the last save writes a new stamp, as always`, async () => {
      const t = await start(backend, 1)
      const [A] = t.pcs
      A.killApp()
      await A.cli(['pull'])
      const stamped = A.readFile(`${DIR}/note.md`)
      t.s.world.advance(120_000)
      await A.cli(['touch', 'Plan'])
      expect(A.readFile(`${DIR}/note.md`)).not.toBe(stamped)
    })
  }
})
