// The base store shared by the app and the CLI (electron/baseStore.ts, its disk side
// electron/diskBases.ts and the CLI's copy of it): the rules of a base, the import of
// the state files of earlier versions, and several processes writing it at once.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  BaseStoreBusyError, BaseStoreUnavailableError,
  addSent, applyBaseMoves, dropSent, emptyBaseState, importLegacy, openBaseStore, parseBaseState,
  type BaseState, type BaseStoreId, type FileBase,
} from '../../electron/baseStore'
import { BaseView, baseStoreIo, openAppBaseStore, storeNotesDir } from '../../electron/diskBases'

const require = createRequire(import.meta.url)
const CLI_PATH = require.resolve('../../cli/noteflow.js')

let tmp: string
let notesDir: string
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-basestore-')))
  notesDir = path.join(tmp, 'notes')
  fs.mkdirSync(notesDir)
  process.env.APPDATA = path.join(tmp, 'config')
  process.env.XDG_CONFIG_HOME = path.join(tmp, 'config')
})
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }))

const gh = (sha: string): FileBase => ({ sha })
const cl = (seq: number, hash = `h${seq}`): FileBase => ({ seq, hash })
const ID: BaseStoreId = { backend: 'github', notesDir: 'X', remote: 'me/notes' }
const state = (files: Record<string, FileBase>, backend: 'github' | 'cloud' = 'github'): BaseState => ({ ...emptyBaseState({ ...ID, backend }), files: { ...files } })
const storeOf = (id: Partial<BaseStoreId> = {}, legacy = () => [] as never[]) => openBaseStore(baseStoreIo, {
  root: path.join(tmp, 'config', 'noteflow', 'sync-bases'),
  id: { ...ID, notesDir, ...id },
  legacy,
  isLocal: () => false,
})

describe('a base moves only from what it was judged by', () => {
  it('another process moved it meanwhile: left as that one put it', () => {
    const s = state({ a: gh('2') })
    expect(applyBaseMoves(s, [['a', { from: [gh('1')], to: gh('3') }]])).toBe(false)
    expect(s.files.a).toEqual(gh('2'))
    expect(applyBaseMoves(s, [['a', { from: [gh('1'), gh('2')], to: gh('3') }]])).toBe(true)
    expect(s.files.a).toEqual(gh('3'))
    expect(applyBaseMoves(s, [['a', { from: [gh('3')], to: null }]])).toBe(true)
    expect(s.files.a).toBeUndefined()
  })

  it('NoteFlow Cloud: a newer seq always lands, an older one only over what it was judged by', () => {
    const s = state({ a: cl(5) }, 'cloud')
    applyBaseMoves(s, [['a', { from: [cl(1)], to: cl(7) }]])
    expect(s.files.a).toEqual(cl(7))
    applyBaseMoves(s, [['a', { from: [cl(1)], to: cl(6) }]])
    expect(s.files.a).toEqual(cl(7))
  })

  it('a version sent is settled once its base (or a later one) lands; one refused leaves no trace', () => {
    const s = state({ a: gh('1') })
    addSent(s, 'a', { hash: '2', at: 1 })
    addSent(s, 'a', { hash: '3', at: 2 })
    applyBaseMoves(s, [['a', { from: [gh('1')], to: gh('2') }]])
    expect(s.sent.a.map((v) => v.hash)).toEqual(['3'])
    expect(dropSent(s, 'a', '3')).toBe(true)
    expect(s.sent.a).toBeUndefined()
    addSent(s, 'a', { hash: '4', at: 3 })
    applyBaseMoves(s, [['a', { from: [gh('2')], to: gh('9') }]]) // somebody else's: what was sent before it is moot
    expect(s.sent.a).toBeUndefined()
  })
})

describe('the state files of earlier versions', () => {
  const take = (s: BaseState, entries: Record<string, FileBase>, local: (rel: string, b: FileBase) => boolean = () => false, id = 'f') =>
    importLegacy(s, [{ id, sig: 'x', entries, keep: true }], local)

  it('one base known: that one. The same in both: that one', () => {
    const s = state({ b: gh('1') })
    take(s, { a: gh('9'), b: gh('1') })
    expect(s.files).toEqual({ a: gh('9'), b: gh('1') })
  })

  it('two different: the one the disk is exactly; else none on GitHub, the older seq on Cloud', () => {
    const g = state({ a: gh('1'), b: gh('1') })
    take(g, { a: gh('2'), b: gh('2') }, (rel, base) => rel === 'a' && 'sha' in base && base.sha === '2')
    expect(g.files).toEqual({ a: gh('2') })
    const c = state({ a: cl(5) }, 'cloud')
    take(c, { a: cl(3) })
    expect(c.files.a).toEqual(cl(3))
  })

  it('an entry the earlier version did not change since it was looked at is not taken again', () => {
    const s = state({})
    take(s, { a: gh('1') })
    s.files.a = gh('5') // moved here since
    importLegacy(s, [{ id: 'f', sig: 'y', entries: { a: gh('1'), b: gh('2') }, keep: true }], () => false)
    expect(s.files).toEqual({ a: gh('5'), b: gh('2') })
  })

  it('the app: from its sync-state.json and the CLI’s file of this dir, once; its own mark makes it skip them', () => {
    const userData = path.join(tmp, 'userData')
    fs.mkdirSync(userData)
    fs.writeFileSync(path.join(notesDir, 's.md'), 'text')
    const sha = baseStoreIo.gitBlobSha('text')
    fs.writeFileSync(path.join(userData, 'sync-state.json'), JSON.stringify({ version: 1, ops: {}, shas: { 'd/s.md': 'aaa' } }))
    const cliDir = path.join(tmp, 'config', 'noteflow')
    fs.mkdirSync(cliDir, { recursive: true })
    fs.writeFileSync(path.join(cliDir, 'cli-github-state.json'), JSON.stringify({ owner: 'me', repo: 'notes', notesDir, shas: { 'd/t.md': sha } }))
    const open = () => openAppBaseStore({
      backend: 'github', notesDir, defaultDir: path.join(tmp, 'other'), remote: 'me/notes', userData,
      ownBases: (data) => Object.fromEntries(Object.entries(data.shas as Record<string, string>).map(([k, v]) => [k, { sha: v }])),
      ownSig: () => '',
    })
    expect(open().read().files).toEqual({ 'd/s.md': gh('aaa'), 'd/t.md': gh(sha) })
    // An earlier app moves its base: imported (two bases, the disk is neither: none on
    // GitHub). The same file rewritten by this version: not.
    fs.mkdirSync(path.join(notesDir, 'd'))
    fs.writeFileSync(path.join(notesDir, 'd', 't.md'), 'new')
    const now = baseStoreIo.gitBlobSha('new')
    fs.writeFileSync(path.join(userData, 'sync-state.json'), JSON.stringify({ version: 1, ops: {}, shas: { 'd/s.md': 'bbb', 'd/t.md': now } }))
    expect(open().read().files).toEqual({ 'd/t.md': gh(now) })
    fs.writeFileSync(path.join(userData, 'sync-state.json'), JSON.stringify({ version: 1, ops: {}, shas: { 'd/s.md': 'ccc' }, sharedBases: true }))
    expect(open().read().files).toEqual({ 'd/t.md': gh(now) })
  })
})

describe('the file of the store', () => {
  it('unreadable: its copy, marked as restored; the unreadable one is kept aside', () => {
    const store = storeOf()
    store.update((s) => applyBaseMoves(s, [['a', { from: [null], to: gh('1') }]]))
    const file = path.join(tmp, 'config', 'noteflow', 'sync-bases', store.key, 'state.json')
    expect(fs.existsSync(`${file}.bak`)).toBe(true)
    fs.writeFileSync(file, '{"version":1,"files":{')
    const again = storeOf()
    expect(again.read()).toMatchObject({ files: { a: gh('1') }, restored: true })
    expect(fs.readdirSync(path.dirname(file)).some((f) => f.startsWith('state.json.corrupt-'))).toBe(true)
    expect(parseBaseState(fs.readFileSync(file, 'utf-8'), { ...ID, notesDir })?.restored).toBe(true)
  })

  it('one per notes dir, backend and remote; the same dir in another case or through a junction is the same store', () => {
    expect(storeOf().key).toBe(storeOf({ remote: 'ME/Notes' }).key)
    expect(storeOf().key).not.toBe(storeOf({ remote: 'me/other' }).key)
    expect(storeOf().key).not.toBe(storeOf({ backend: 'cloud', remote: 'me/notes' }).key)
    expect(storeOf().key).not.toBe(storeOf({ notesDir: path.join(tmp, 'other') }).key)
    if (process.platform === 'win32') {
      expect(storeOf({ notesDir: notesDir.toUpperCase() }).key).toBe(storeOf().key)
      const link = path.join(tmp, 'link')
      fs.symlinkSync(notesDir, link, 'junction')
      expect(storeNotesDir(link)).toBe(storeNotesDir(notesDir))
    }
  })

  it('a renamed repo (same id) keeps its bases', () => {
    storeOf({ repoId: 7 }).update((s) => applyBaseMoves(s, [['a', { from: [null], to: gh('1') }]]))
    expect(storeOf({ remote: 'me/renamed', repoId: 7 }).read().files).toEqual({ a: gh('1') })
    expect(storeOf({ remote: 'me/another', repoId: 8 }).read().files).toEqual({})
  })

  it('texts: kept by hash, verified when read, the young ones not pruned', () => {
    const store = storeOf()
    store.putContent('one')
    store.putContent('two')
    const one = baseStoreIo.gitBlobSha('one')
    const two = baseStoreIo.gitBlobSha('two')
    expect(store.getContent(one)).toBe('one')
    expect(store.pruneContent(new Set([one]))).toBe(0) // too young
    const old = new Date(Date.now() - 3600_000)
    fs.utimesSync(path.join(tmp, 'config', 'noteflow', 'sync-bases', store.key, 'content', two), old, old)
    expect(store.pruneContent(new Set([one]))).toBe(1)
    fs.writeFileSync(path.join(tmp, 'config', 'noteflow', 'sync-bases', store.key, 'content', one), 'tampered')
    expect(store.getContent(one)).toBeNull()
  })
})

describe('several processes at once (F14)', () => {
  it('real CLI processes and this one write the store at the same time: no base is lost', async () => {
    const workers = 6
    const each = 40
    const script = path.join(tmp, 'worker.cjs')
    fs.writeFileSync(script, `
      const cli = require(${JSON.stringify(CLI_PATH)})
      const store = cli.githubStore({ owner: 'me', repo: 'notes' })
      const w = process.argv[2]
      for (let i = 0; i < ${each}; i++) store.update(s => { s.files['w' + w + '/f' + i + '.md'] = { sha: 'x' + i }; return true })
    `)
    const env = { ...process.env, NOTEFLOW_NOTES_DIR: notesDir, NOTEFLOW_NO_APP_CHECK: '1', HOME: tmp, USERPROFILE: tmp }
    const runs = Array.from({ length: workers }, (_, w) => new Promise<number>((resolve) => {
      const child = spawn(process.execPath, [script, String(w)], { env, stdio: 'ignore' })
      child.on('close', (code) => resolve(code ?? 1))
    }))
    // …and the app's side, in this process, in between.
    const mine = openBaseStore(baseStoreIo, {
      root: path.join(tmp, 'config', 'noteflow', 'sync-bases'),
      id: { backend: 'github', notesDir: storeNotesDir(notesDir), remote: 'me/notes' },
      legacy: () => [],
      isLocal: () => false,
    })
    for (let i = 0; i < each; i++) {
      // (Busy: nothing written — the app tries again a moment later, as saveBases does.)
      for (;;) {
        try {
          mine.update((s) => applyBaseMoves(s, [[`app/f${i}.md`, { from: [null], to: gh(`y${i}`) }]]))
          break
        } catch (e) {
          if (!(e instanceof BaseStoreBusyError)) throw e
          await new Promise((r) => setTimeout(r, 5))
        }
      }
      await new Promise((r) => setTimeout(r, 2))
    }
    expect(await Promise.all(runs)).toEqual(Array(workers).fill(0))
    const files = mine.read().files
    expect(Object.keys(files)).toHaveLength((workers + 1) * each)
  }, 60_000)
})

describe('never written without the lock', () => {
  it('a process that can not have the lock writes nothing: what the holder moved stays (b1 → b2 kept)', () => {
    const holder = storeOf()
    holder.update((st) => applyBaseMoves(st, [['d/a.md', { from: [null], to: gh('a1') }], ['d/b.md', { from: [null], to: gh('b1') }]]))
    const app = openBaseStore({ ...baseStoreIo, withLock: (_n, fn) => fn(false) }, {
      root: path.join(tmp, 'config', 'noteflow', 'sync-bases'), id: { ...ID, notesDir }, legacy: () => [], isLocal: () => false,
    })
    expect(app.read().files['d/b.md']).toEqual(gh('b1')) // its reading, before the holder moves b
    holder.update((h) => applyBaseMoves(h, [['d/b.md', { from: [gh('b1')], to: gh('b2') }]]))
    expect(() => app.update((st) => applyBaseMoves(st, [['d/a.md', { from: [gh('a1')], to: gh('a2') }]]))).toThrow(BaseStoreBusyError)
    expect(storeOf().read().files).toEqual({ 'd/a.md': gh('a1'), 'd/b.md': gh('b2') })
  })

  it('the lock held by another live process: busy at once (no long wait), nothing written; free again, saved', async () => {
    const store = openBaseStore(baseStoreIo, {
      root: path.join(tmp, 'config', 'noteflow', 'sync-bases'), id: { ...ID, notesDir }, legacy: () => [], isLocal: () => false,
    })
    store.update((st) => applyBaseMoves(st, [['d/a.md', { from: [null], to: gh('a1') }]]))
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'ignore' })
    try {
      const lockDir = path.join(tmp, 'config', 'noteflow', 'agent-locks')
      const lock = path.join(lockDir, `${encodeURIComponent(`:sync-bases-${store.key}`)}.lock`)
      fs.mkdirSync(lockDir, { recursive: true })
      fs.writeFileSync(lock, JSON.stringify({ pid: child.pid, host: os.hostname(), at: new Date().toISOString(), token: 'other' }))
      const t = Date.now()
      expect(() => store.update((st) => applyBaseMoves(st, [['d/a.md', { from: [gh('a1')], to: gh('a2') }]]))).toThrow(BaseStoreBusyError)
      expect(Date.now() - t).toBeLessThan(1000)
      expect(JSON.parse(fs.readFileSync(path.join(tmp, 'config', 'noteflow', 'sync-bases', store.key, 'state.json'), 'utf-8')).files['d/a.md']).toEqual(gh('a1'))
      fs.rmSync(lock)
      store.update((st) => applyBaseMoves(st, [['d/a.md', { from: [gh('a1')], to: gh('a2') }]]))
      expect(storeOf().read().files['d/a.md']).toEqual(gh('a2'))
    } finally {
      child.kill()
    }
  }, 30_000)
})

describe('the sent versions of a write that met the lock busy (R2-2)', () => {
  it('go with the next push of the view (the app retries with no `also`), in order', () => {
    let busy = true
    const store = openBaseStore({ ...baseStoreIo, withLock: (n, fn) => (busy ? fn(false) : baseStoreIo.withLock(n, fn)) }, {
      root: path.join(tmp, 'config', 'noteflow', 'sync-bases'), id: { ...ID, notesDir }, legacy: () => [], isLocal: () => false,
    })
    const view = new BaseView<string>(store, (sha) => ({ sha }), (b) => (b as { sha: string }).sha)
    let cur = view.pull({})
    // Before a PUT (rememberSent), and a version refused (forgetSent) — both while another process holds the lock.
    expect(() => view.push(cur, (s) => addSent(s, 'd/s1.md', { hash: 'S1', at: 1 }))).toThrow(BaseStoreBusyError)
    expect(() => view.push(cur, (s) => addSent(s, 'd/s2.md', { hash: 'S2', at: 1 }))).toThrow(BaseStoreBusyError)
    expect(() => view.push(cur, (s) => dropSent(s, 'd/s2.md', 'S2'))).toThrow(BaseStoreBusyError)
    busy = false
    cur = view.push(cur) // the retry: saveBases() with no `also`
    expect(storeOf().read().sent).toEqual({ 'd/s1.md': [{ hash: 'S1', at: 1 }] })
    // Once saved, not applied again.
    store.update((s) => dropSent(s, 'd/s1.md', 'S1'))
    view.push({ 'd/x.md': 'x1' })
    expect(storeOf().read().sent).toEqual({})
  })
})

describe('a state file that can not be read for a moment is not a corrupt one', () => {
  it('EBUSY: the reading of before is used, nothing is written, nothing kept aside, the copy not restored', () => {
    const store = storeOf()
    store.update((st) => applyBaseMoves(st, [['d/a.md', { from: [null], to: gh('v1') }]]))
    store.update((st) => applyBaseMoves(st, [['d/a.md', { from: [gh('v1')], to: gh('v2') }]]))
    let busy = 2
    const flaky = openBaseStore({
      ...baseStoreIo,
      readText: (f) => {
        if (f.endsWith('state.json') && busy-- > 0) throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' })
        return baseStoreIo.readText(f)
      },
    }, { root: path.join(tmp, 'config', 'noteflow', 'sync-bases'), id: { ...ID, notesDir }, legacy: () => [], isLocal: () => false })
    expect(() => flaky.read()).toThrow(BaseStoreUnavailableError)
    expect(() => flaky.update((st) => applyBaseMoves(st, [['d/b.md', { from: [null], to: gh('b1') }]]))).toThrow(BaseStoreUnavailableError)
    const dir = path.join(tmp, 'config', 'noteflow', 'sync-bases', store.key)
    expect(fs.readdirSync(dir).some((f) => f.includes('corrupt'))).toBe(false)
    flaky.update((st) => applyBaseMoves(st, [['d/b.md', { from: [null], to: gh('b1') }]]))
    expect(storeOf().read()).toMatchObject({ files: { 'd/a.md': gh('v2'), 'd/b.md': gh('b1') } })
    expect(storeOf().read().restored).toBeUndefined()
  })
  it('EBUSY with a reading of before: that one, said to be stale (R2-4); readable again, fresh', () => {
    const store = storeOf()
    store.update((st) => applyBaseMoves(st, [['d/a.md', { from: [null], to: gh('v1') }]]))
    let busy = false
    const flaky = openBaseStore({
      ...baseStoreIo,
      readText: (f) => {
        if (f.endsWith('state.json') && busy) throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' })
        return baseStoreIo.readText(f)
      },
    }, { root: path.join(tmp, 'config', 'noteflow', 'sync-bases'), id: { ...ID, notesDir }, legacy: () => [], isLocal: () => false })
    expect(flaky.read().files['d/a.md']).toEqual(gh('v1'))
    expect(flaky.stale).toBe(false)
    store.update((st) => applyBaseMoves(st, [['d/a.md', { from: [gh('v1')], to: gh('v2') }]]))
    busy = true
    expect(flaky.read().files['d/a.md']).toEqual(gh('v1')) // the reading of before…
    expect(flaky.stale).toBe(true) // …and it says so
    busy = false
    expect(flaky.read().files['d/a.md']).toEqual(gh('v2'))
    expect(flaky.stale).toBe(false)
  })
})

describe('a copy of the bases this version wrote (the store lost)', () => {
  it('only what the disk is exactly: a copy may be behind the store it came from', () => {
    const s = state({})
    importLegacy(s, [{ id: 'cli', sig: '', entries: { 'd/a.md': gh('same'), 'd/b.md': gh('old') }, keep: false, trusted: false }],
      (_rel, base) => 'sha' in base && base.sha === 'same')
    expect(s.files).toEqual({ 'd/a.md': gh('same') })
  })
})

describe('the name of a notes dir that does not exist yet', () => {
  it('is the one it gets once created', () => {
    const later = path.join(tmp, 'Later', 'Notes')
    const before = storeNotesDir(later)
    fs.mkdirSync(later, { recursive: true })
    expect(storeNotesDir(later)).toBe(before)
  })
})
