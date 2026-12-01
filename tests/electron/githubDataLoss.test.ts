// GitHub Sync never uploads nor deletes over a remote version this disk did not
// hold, and never deletes local work the remote never had: unknown bases, a lost
// or truncated sync-state.json, a base blob that can't be downloaded, deletions
// decided on what the disk held. Real engine (electron/githubSync.ts), fake GitHub.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serializeNoteFolder, type DiskNote } from '../../electron/noteFormat'

const blobSha = (content: string) => {
  const body = Buffer.from(content, 'utf-8')
  return createHash('sha1').update(`blob ${body.length}\0`, 'utf-8').update(body).digest('hex')
}

const remote = new Map<string, string>() // path → content
const blobs = new Map<string, string>() // every blob the repo ever held
const puts: string[] = []
const fake = {
  /** Blob shas whose download fails with a 5xx. */
  brokenBlobs: new Set<string>(),
  /** Blob shas GitHub does not have (404). */
  lostBlobs: new Set<string>(),
  /** Date of the last commit of a path (none = the endpoint has nothing). */
  commitDates: new Map<string, string>(),
  onRequest: null as null | ((method: string, rel: string) => void),
  /** Status a request is refused with (null = served). */
  refuse: null as null | ((method: string, rel: string) => number | null),
}

function remotePut(rel: string, content: string) {
  remote.set(rel, content)
  blobs.set(blobSha(content), content)
}

function answer(method: string, url: string, body: Record<string, unknown> | undefined): [number, unknown] {
  const base = '/repos/me/notes'
  if (method === 'GET' && url === base) return [200, { default_branch: 'main' }]
  if (url.startsWith(`${base}/git/blobs/`)) {
    const sha = url.slice(`${base}/git/blobs/`.length)
    if (fake.brokenBlobs.has(sha)) return [502, { message: 'Bad Gateway' }]
    const c = fake.lostBlobs.has(sha) ? undefined : blobs.get(sha)
    return c === undefined ? [404, { message: 'Not Found' }] : [200, { encoding: 'base64', content: Buffer.from(c).toString('base64') }]
  }
  if (url.startsWith(`${base}/git/trees/`)) {
    return [200, { truncated: false, tree: [...remote].map(([p, c]) => ({ path: p, type: 'blob', sha: blobSha(c) })) }]
  }
  if (url.startsWith(`${base}/commits?`)) {
    const date = fake.commitDates.get(new URLSearchParams(url.slice(`${base}/commits?`.length)).get('path')!)
    return [200, date ? [{ commit: { committer: { date } } }] : []]
  }
  if (!url.startsWith(`${base}/contents/`)) return [404, { message: 'Not Found' }]
  const rel = url.slice(`${base}/contents/`.length).split('/').map(decodeURIComponent).join('/')
  fake.onRequest?.(method, rel)
  const refused = fake.refuse?.(method, rel)
  if (refused) return [refused, { message: 'Refused' }]
  const current = remote.get(rel)
  if (method === 'GET') {
    return current === undefined
      ? [404, { message: 'Not Found' }]
      : [200, { sha: blobSha(current), size: Buffer.byteLength(current), encoding: 'base64', content: Buffer.from(current).toString('base64') }]
  }
  if (current !== undefined && body?.sha !== blobSha(current)) return [409, { message: `${rel} does not match` }]
  if (method === 'PUT') {
    puts.push(rel)
    remotePut(rel, Buffer.from(body!.content as string, 'base64').toString('utf-8'))
    return [200, {}]
  }
  if (current === undefined) return [404, { message: 'Not Found' }]
  remote.delete(rel)
  return [200, {}]
}

function fakeRequest(opts: { method: string; path: string }, cb: (res: EventEmitter & { statusCode: number }) => void) {
  const req = new EventEmitter() as EventEmitter & Record<string, unknown>
  let payload = ''
  req.setTimeout = () => {}
  req.destroy = () => {}
  req.write = (s: string) => { payload += s }
  req.end = () => {
    setImmediate(() => {
      const [status, json] = answer(opts.method, opts.path, payload ? JSON.parse(payload) : undefined)
      const res = Object.assign(new EventEmitter(), { statusCode: status })
      cb(res)
      res.emit('data', JSON.stringify(json))
      res.emit('end')
    })
  }
  return req
}

vi.mock('https', () => ({ default: { request: fakeRequest }, request: fakeRequest }))
const env = { userData: '' }
vi.mock('electron', () => ({
  app: { getPath: () => env.userData },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: () => Buffer.from(''), decryptString: () => '' },
}))

const DIR = 'groceries-abc12345'
const REL = `${DIR}/s1.md`
const ANCHOR = `${DIR}/note.md`
const T1 = '2026-10-01T10:00:00.000Z'
const T2 = '2026-10-02T10:00:00.000Z'
const T3 = '2026-10-03T10:00:00.000Z'

type Secs = Record<string, string>
function noteFiles(updated: string, sections: string | Secs, extra: Partial<DiskNote> = {}): Record<string, string> {
  const list = typeof sections === 'string' ? { s1: sections } : sections
  return serializeNoteFolder({
    id: 'abc12345', title: 'Groceries', tags: [], created: T1, updated,
    sections: Object.entries(list).map(([id, content]) => ({ id, name: id.toUpperCase(), content })),
    ...extra,
  }, { preserveUpdated: true }).files
}

let tmp: string
let notesDir: string
let gh: typeof import('../../electron/githubSync')

const flush = async () => { for (let i = 0; i < 300; i++) await new Promise((r) => setImmediate(r)) }
const fire = async () => { vi.advanceTimersByTime(5000); await flush() }
function writeLocal(files: Record<string, string>, dir = DIR) {
  fs.mkdirSync(path.join(notesDir, dir), { recursive: true })
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(notesDir, dir, f), c, 'utf-8')
}
const remoteSave = (files: Record<string, string>, dir = DIR) => { for (const [f, c] of Object.entries(files)) remotePut(`${dir}/${f}`, c) }
const readLocal = (rel: string) => fs.readFileSync(path.join(notesDir, rel), 'utf-8')
const existsLocal = (rel: string) => fs.existsSync(path.join(notesDir, rel))
const statePath = () => path.join(env.userData, 'sync-state.json')
const state = () => JSON.parse(fs.readFileSync(statePath(), 'utf-8'))
const remoteUnder = (dir = DIR) => [...remote.keys()].filter((k) => k.startsWith(`${dir}/`)).sort()

async function load() {
  vi.resetModules()
  gh = await import('../../electron/githubSync')
  gh.setNotesDir(notesDir)
}
async function settle() {
  for (let i = 0; i < 3; i++) {
    await gh.retrySyncJournal(notesDir)
    await gh.pullNotes(notesDir)
    await fire()
  }
}
/** Both sides hold the note and this device has pulled it once (bases known). */
async function synced(files: Record<string, string>) {
  remoteSave(files)
  remotePut('.noteflow-format', '2\n')
  writeLocal(files)
  expect((await gh.pullNotes(notesDir)).errors).toEqual([])
}
/** A save as main.ts does it. */
function localEdit(files: Record<string, string>) {
  writeLocal(files)
  for (const [f, c] of Object.entries(files)) gh.schedulePush(`${DIR}/${f}`, c)
}
const loseState = () => { for (const f of [statePath(), `${statePath()}.bak`]) fs.rmSync(f, { force: true }) }
/** The deletion of a note folder as main.ts does it. */
async function deleteNote() {
  const contents: Record<string, string> = {}
  for (const f of fs.readdirSync(path.join(notesDir, DIR))) contents[`${DIR}/${f}`] = readLocal(`${DIR}/${f}`)
  fs.rmSync(path.join(notesDir, DIR), { recursive: true })
  await gh.scheduleDeleteDir(DIR, contents)
}

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-gh-loss-'))
  env.userData = path.join(tmp, 'userData')
  notesDir = path.join(tmp, 'notes')
  fs.mkdirSync(env.userData, { recursive: true })
  fs.mkdirSync(notesDir, { recursive: true })
  remote.clear()
  blobs.clear()
  puts.length = 0
  fake.brokenBlobs.clear()
  fake.lostBlobs.clear()
  fake.commitDates.clear()
  fake.onRequest = null
  fake.refuse = null
  fs.writeFileSync(path.join(env.userData, 'settings.json'), JSON.stringify({
    githubSync: { enabled: true, encryptedToken: Buffer.from('tok').toString('base64'), owner: 'me', repo: 'notes', lastSync: '2026-10-01T12:00:00.000Z' },
  }))
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  await load()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  fs.rmSync(tmp, { recursive: true, force: true })
})

/** A state file of the CLI of this computer (its settings dir). */
function cliStateFile(name: string): string {
  const dir = path.join(process.env.APPDATA as string, 'noteflow')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, name)
}

describe('unknown base (sync-state.json lost, first connect)', () => {
  it('both sides edited: the remote edit is neither overwritten on GitHub nor lost here', async () => {
    await synced(noteFiles(T1, 'one\ntwo\nthree'))
    remoteSave(noteFiles(T2, 'one on the phone\ntwo\nthree'))
    writeLocal(noteFiles(T3, 'one\ntwo\nthree here'))
    loseState()
    await load()
    await settle()
    localEdit(noteFiles('2026-10-04T10:00:00.000Z', readLocal(REL).replace('three here', 'three here again')))
    await fire()
    await settle()
    for (const text of [readLocal(REL), remote.get(REL)!]) {
      expect(text).toContain('one on the phone')
      expect(text).toContain('three here again')
    }
    expect(remote.get(REL)).toBe(readLocal(REL)) // converged
    expect(state().ops).toEqual({})
  })

  it('nothing edited here since the last sync: the remote version is taken, no marks, no copy', async () => {
    await synced(noteFiles(T1, 'one\ntwo\nthree'))
    remoteSave(noteFiles(T2, 'one\nthree'))
    loseState()
    await load()
    await settle()
    expect(readLocal(REL)).toBe(noteFiles(T2, 'one\nthree')['s1.md'])
    expect(readLocal(ANCHOR)).toBe(remote.get(ANCHOR))
    expect(puts).toEqual([])
    expect(fs.readdirSync(notesDir).filter((d) => d !== DIR)).toEqual([])
  })

  it('older by its date but with a content GitHub never held: merged, not dropped', async () => {
    await synced(noteFiles(T1, 'one\ntwo'))
    remoteSave(noteFiles(T2, 'one\ntwo\nphone'))
    writeLocal({ 's1.md': 'one\ntwo\nunsynced' }) // another process; note.md untouched
    loseState()
    await load()
    await settle()
    for (const line of ['phone', 'unsynced']) expect(remote.get(REL)).toContain(line)
  })

  it('a file created on both sides (agent.md): the other one is merged, not overwritten', async () => {
    await synced(noteFiles(T1, 'one'))
    remotePut(`${DIR}/agent.md`, 'from the other machine\n')
    localEdit({ 'agent.md': 'from this machine\n' })
    await fire()
    await settle()
    expect(remote.get(`${DIR}/agent.md`)).toContain('from the other machine')
    expect(remote.get(`${DIR}/agent.md`)).toContain('from this machine')
  })

  it('first connect with the same notes on disk: identical ones are adopted, an older copy follows GitHub, an edited one keeps both', async () => {
    const st = JSON.parse(fs.readFileSync(path.join(env.userData, 'settings.json'), 'utf-8'))
    delete st.githubSync.lastSync
    fs.writeFileSync(path.join(env.userData, 'settings.json'), JSON.stringify(st))
    await load()
    remotePut('.noteflow-format', '2\n')
    for (const d of ['same-a', 'old-b', 'edited-c']) remoteSave(noteFiles(T1, 'v1\nkept', { id: d.slice(-1), title: d }), d)
    for (const d of ['same-a', 'old-b', 'edited-c']) writeLocal(noteFiles(T1, 'v1\nkept', { id: d.slice(-1), title: d }), d)
    remoteSave(noteFiles(T2, 'v2\nkept', { id: 'b', title: 'old-b' }), 'old-b')
    remoteSave(noteFiles(T2, 'v1\nkept\nremote line', { id: 'c', title: 'edited-c' }), 'edited-c')
    writeLocal(noteFiles(T3, 'local line\nv1\nkept', { id: 'c', title: 'edited-c' }), 'edited-c')
    writeLocal(noteFiles(T1, 'only here', { id: 'd', title: 'mine' }), 'mine-d')
    await settle()
    expect(readLocal('old-b/s1.md')).toBe('v2\nkept')
    for (const line of ['local line', 'remote line']) expect(remote.get('edited-c/s1.md')).toContain(line)
    expect(remote.get('mine-d/s1.md')).toBe('only here')
    expect(puts.filter((p) => p.startsWith('same-a/') || p.startsWith('old-b/'))).toEqual([])
    const before = puts.length
    await settle()
    expect(puts.length).toBe(before) // converged
  })

  it('a v1 note two devices migrated apart (other section ids): its sections are not duplicated', async () => {
    remotePut('.noteflow-format', '2\n')
    remoteSave(noteFiles(T1, { aaa: 'first', bbb: 'second' }))
    writeLocal(serializeNoteFolder({
      id: 'abc12345', title: 'Groceries', tags: [], created: T1, updated: T1,
      sections: [{ id: 'xxx', name: 'AAA', content: 'first' }, { id: 'yyy', name: 'BBB', content: 'second, edited here' }],
    }, { preserveUpdated: true }).files)
    await settle()
    expect(fs.readdirSync(path.join(notesDir, DIR)).sort()).toEqual(['aaa.md', 'bbb.md', 'note.md', 'yyy.md'])
    expect(readLocal(`${DIR}/yyy.md`)).toBe('second, edited here')
  })

  it('an encrypted note that differs: the other version is kept as a copy, nothing is overwritten on GitHub', async () => {
    const enc = (updated: string, ct: string) => `---\nid: abc12345\ntitle: Secret\nupdated: '${updated}'\nencryption:\n  ciphertext: ${ct}\n---\n`
    remotePut('.noteflow-format', '2\n')
    remotePut(ANCHOR, enc(T2, 'REMOTE'))
    writeLocal({ 'note.md': enc(T3, 'LOCAL') })
    await settle()
    const texts = fs.readdirSync(notesDir).map((d) => { try { return readLocal(`${d}/note.md`) } catch { return '' } }).join('\n')
    expect(texts).toContain('REMOTE')
    expect(texts).toContain('LOCAL')
    expect(remote.get(ANCHOR)).toContain('REMOTE')
  })

  it('a section of the CLI of this PC (its base, no base in the app) edited on top in the app: uploaded as the edit it is', async () => {
    await synced(noteFiles(T1, 'one'))
    const cli = noteFiles(T2, { s1: 'one', s2: 'by the agent' })
    writeLocal(cli)
    remoteSave(cli)
    fs.writeFileSync(cliStateFile('cli-github-state.json'), JSON.stringify({
      owner: 'me', repo: 'notes', notesDir, shas: Object.fromEntries(Object.entries(cli).map(([f, c]) => [`${DIR}/${f}`, blobSha(c)])),
    }))
    if (process.platform !== 'win32') return // elsewhere the CLI's settings dir is not the app's userData
    localEdit({ 's2.md': 'by the agent, finished by the user' })
    await fire()
    expect(remote.get(`${DIR}/s2.md`)).toBe('by the agent, finished by the user')
    await settle()
    expect(readLocal(`${DIR}/s2.md`)).toBe('by the agent, finished by the user')
  })
})

describe('a folder that changes on GitHub while the pull reads it (C3-R4)', () => {
  it('never mixes two versions: deferred while a file changes between the listing and its reading; from the 4th pull in a row, read as the listing has it', async () => {
    await synced(noteFiles(T1, 'one\ntwo'))
    remoteSave(noteFiles(T2, 'one\ntwo\nthree'))
    const before = readLocal(REL)
    // An agent of another computer writes s1 every time it is read by its path.
    let writes = 0
    fake.onRequest = (method, rel) => { if (method === 'GET' && rel === REL) remotePut(REL, `one\ntwo\nthree\nwrite ${++writes}`) }
    for (let i = 0; i < 3; i++) {
      await gh.pullNotes(notesDir)
      expect(readLocal(REL)).toBe(before) // deferred: nothing of the folder written
    }
    expect(writes).toBe(3)
    const listed = remote.get(REL)
    await gh.pullNotes(notesDir)
    // The version the 4th listing had, with the note.md of that same listing — one version of the note.
    expect(readLocal(REL)).toBe(listed)
    expect(readLocal(ANCHOR)).toBe(remote.get(ANCHOR))
    fake.onRequest = null
    await settle()
    expect(readLocal(REL)).toBe(remote.get(REL)) // and then it catches up
  })
})

describe('sync-state.json survives a truncated write', () => {
  it('a truncated file: its copy is used, so a limpid three-way merge is still made', async () => {
    await synced(noteFiles(T1, 'one\ntwo\nthree\nfour\nfive'))
    await load() // another session: the copy is the last state written
    remoteSave(noteFiles(T2, 'one\ntwo\nthree\nfour\nfive edited'))
    writeLocal(noteFiles(T3, 'one\nthree\nfour\nfive')) // "two" deleted here
    fs.writeFileSync(statePath(), '{"version":1,"ops":{"x":')
    await load()
    await settle()
    expect(remote.get(REL)).toBe('one\nthree\nfour\nfive edited')
  })
})

describe('a base whose blob can not be downloaded', () => {
  const base = 'one\ntwo\nthree\nfour\nfive'
  async function conflict() {
    await synced(noteFiles(T1, base))
    remoteSave(noteFiles(T2, 'one\ntwo\nthree\nfour\nfive edited there'))
    localEdit(noteFiles(T3, 'one\nthree\nfour\nfive')) // "two" deleted here
    await fire()
  }

  it('a failed download defers the folder (disk, base and GitHub untouched) and the next pull merges it', async () => {
    fake.brokenBlobs.add(blobSha(base))
    await conflict()
    const before = state()
    puts.length = 0
    const res = await gh.pullNotes(notesDir)
    expect(res.incomplete).toBe(true)
    expect(readLocal(REL)).toBe('one\nthree\nfour\nfive')
    expect(remote.get(REL)).toContain('two')
    expect(state().shas[REL]).toBe(before.shas[REL])
    expect(state().ops[REL]).toMatchObject({ op: 'upsert', stale: true })
    fake.brokenBlobs.clear()
    await settle()
    expect(remote.get(REL)).toBe('one\nthree\nfour\nfive edited there')
    expect(readLocal(REL)).toBe(remote.get(REL))
  })

  it('a blob GitHub does not have (404) is an unknown base: merged two-way, not deferred for ever', async () => {
    fake.lostBlobs.add(blobSha(base))
    await conflict()
    await settle()
    expect(remote.get(REL)).toContain('five edited there')
    expect(state().ops).toEqual({})
  })
})

describe('the local-deletion rule looks at the bases, not at the dates', () => {
  it('a note another process created, not uploaded yet, survives every pull and goes up', async () => {
    await synced(noteFiles(T1, 'milk'))
    writeLocal(noteFiles(T1, 'written by the CLI', { id: 'zzz', title: 'New' }), 'new-zzz')
    for (let i = 0; i < 2; i++) await gh.pullNotes(notesDir)
    expect(existsLocal('new-zzz/s1.md')).toBe(true)
    await fire()
    expect(remote.get('new-zzz/s1.md')).toBe('written by the CLI')
  })

  it('a note deleted elsewhere with an unsynced edit here is kept, whole, and goes up again', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    writeLocal({ 's1.md': 'milk and a long paragraph' }) // note.md untouched: nothing says when
    for (const k of remoteUnder()) remote.delete(k)
    const res = await gh.pullNotes(notesDir)
    expect(res.deleted).toBe(0)
    await fire()
    expect(remoteUnder()).toEqual([ANCHOR, REL, `${DIR}/s2.md`])
    expect(remote.get(REL)).toBe('milk and a long paragraph')
  })

  it('a note deleted elsewhere that this device had in full is deleted here, whatever its date says', async () => {
    await synced(noteFiles('2036-01-01T00:00:00.000Z', 'milk')) // a clock ahead
    for (const k of remoteUnder()) remote.delete(k)
    await gh.pullNotes(notesDir)
    expect(existsLocal(ANCHOR)).toBe(false)
    await settle()
    expect(remoteUnder()).toEqual([])
  })

  it('…also when what it has is what the CLI of this PC uploaded', async () => {
    await synced(noteFiles(T1, 'milk'))
    const cli = noteFiles(T2, 'milk, by the agent')
    writeLocal(cli)
    fs.writeFileSync(cliStateFile('cli-github-state.json'), JSON.stringify({
      owner: 'me', repo: 'notes', shas: Object.fromEntries(Object.entries(cli).map(([f, c]) => [`${DIR}/${f}`, blobSha(c)])),
    }))
    if (process.platform !== 'win32') return
    for (const k of remoteUnder()) remote.delete(k)
    await gh.pullNotes(notesDir)
    expect(existsLocal(ANCHOR)).toBe(false)
  })

  it('the bases of a folder GitHub lacks outlive a pull that may not delete it', async () => {
    await synced(noteFiles(T1, 'milk'))
    for (const k of remoteUnder()) remote.delete(k)
    remote.delete('.noteflow-format') // not v2: the rule does not run
    await gh.pullNotes(notesDir)
    expect(existsLocal(ANCHOR)).toBe(true)
    remotePut('.noteflow-format', '2\n')
    await gh.pullNotes(notesDir)
    expect(existsLocal(ANCHOR)).toBe(false)
  })
})

describe('deletions', () => {
  it('a note with a section this device never saw is not deleted: it comes back whole', async () => {
    await synced(noteFiles(T1, 'milk'))
    remotePut(`${DIR}/s9.md`, 'written on the phone') // its note.md not uploaded yet
    await deleteNote()
    expect(remote.get(`${DIR}/s9.md`)).toBe('written on the phone')
    await settle()
    expect(existsLocal(REL)).toBe(true)
    expect(state().ops).toEqual({})
  })

  it('a note the CLI of this PC changed and uploaded stays deleted (the disk held exactly that)', async () => {
    await synced(noteFiles(T1, 'milk'))
    const cli = { ...noteFiles(T2, 'milk, by the agent'), 'agent.md': 'report\n' }
    writeLocal(cli)
    remoteSave(cli)
    await deleteNote()
    await settle()
    expect(remoteUnder()).toEqual([])
    expect(existsLocal(DIR)).toBe(false)
  })

  it('a note just created and never uploaded is deleted with nothing left pending', async () => {
    await synced(noteFiles(T1, 'milk'))
    writeLocal(noteFiles(T2, 'draft', { id: 'q' }), 'draft-q')
    for (const [f, c] of Object.entries(noteFiles(T2, 'draft', { id: 'q' }))) gh.schedulePush(`draft-q/${f}`, c)
    fs.rmSync(path.join(notesDir, 'draft-q'), { recursive: true })
    await gh.scheduleDeleteDir('draft-q', {})
    await fire()
    expect(state().ops).toEqual({})
    expect(remoteUnder('draft-q')).toEqual([])
  })

  it('a note whose first upload is on its way when it is deleted does not come back', async () => {
    await synced(noteFiles(T1, 'milk'))
    const files = noteFiles(T2, 'draft', { id: 'q' })
    writeLocal(files, 'draft-q')
    for (const [f, c] of Object.entries(files)) gh.schedulePush(`draft-q/${f}`, c)
    vi.advanceTimersByTime(5000) // the timers fire: the uploads are queued, none has landed
    const contents = Object.fromEntries(Object.entries(files).map(([f, c]) => [`draft-q/${f}`, c]))
    fs.rmSync(path.join(notesDir, 'draft-q'), { recursive: true })
    await gh.scheduleDeleteDir('draft-q', contents)
    await settle()
    expect(remoteUnder('draft-q')).toEqual([])
    expect(existsLocal('draft-q')).toBe(false)
  })

  it('a section edited elsewhere and deleted here comes back, listed, even when note.md did not change there', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    remotePut(`${DIR}/s2.md`, 'eggs, edited on the phone')
    const after = noteFiles(T2, { s1: 'milk' })
    writeLocal(after)
    fs.rmSync(path.join(notesDir, DIR, 's2.md'))
    for (const [f, c] of Object.entries(after)) gh.schedulePush(`${DIR}/${f}`, c)
    await gh.scheduleDelete(`${DIR}/s2.md`, { [`${DIR}/s2.md`]: 'eggs' })
    await fire() // note.md would go up now, without the section
    await settle()
    expect(remote.get(`${DIR}/s2.md`)).toBe('eggs, edited on the phone')
    expect(readLocal(`${DIR}/s2.md`)).toBe('eggs, edited on the phone')
    expect(readLocal(ANCHOR)).toContain('s2.md')
    expect(remote.get(ANCHOR)).toContain('s2.md')
    expect(state().ops).toEqual({})
  })

  it('a section nobody else touched is deleted, with or without its base', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    loseState()
    await load()
    await gh.pullNotes(notesDir)
    const after = noteFiles(T2, { s1: 'milk' })
    writeLocal(after)
    fs.rmSync(path.join(notesDir, DIR, 's2.md'))
    for (const [f, c] of Object.entries(after)) gh.schedulePush(`${DIR}/${f}`, c)
    await gh.scheduleDelete(`${DIR}/s2.md`, { [`${DIR}/s2.md`]: 'eggs' })
    await fire()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR, REL])
    expect(existsLocal(`${DIR}/s2.md`)).toBe(false)
  })
})

describe('a note deleted on another device and edited here comes back whole', () => {
  const start = () => synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
  const deletedThere = () => { for (const k of remoteUnder()) remote.delete(k) }
  const edit = () => {
    const files = noteFiles(T2, { s1: 'milk, edited here', s2: 'eggs' })
    localEdit({ 'note.md': files['note.md'], 's1.md': files['s1.md'] }) // only what the save changed
  }
  async function expectWhole() {
    await settle()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR, REL, `${DIR}/s2.md`])
    expect(remote.get(REL)).toBe('milk, edited here')
    expect(remote.get(`${DIR}/s2.md`)).toBe('eggs')
    expect(readLocal(`${DIR}/s2.md`)).toBe('eggs')
    expect(state().ops).toEqual({})
  }

  it('the push goes first', async () => {
    await start()
    deletedThere()
    edit()
    await fire()
    await expectWhole()
    expect(puts.indexOf(`${DIR}/s2.md`)).toBeLessThan(puts.indexOf(ANCHOR)) // note.md last
  })

  it('the pull goes first', async () => {
    await start()
    deletedThere()
    edit()
    await gh.pullNotes(notesDir)
    await expectWhole()
  })

  it('the app was closed with the edit still journaled', async () => {
    await start()
    deletedThere()
    edit()
    vi.clearAllTimers()
    await load()
    await gh.pullNotes(notesDir)
    await expectWhole()
  })

  it('only one section is pushed (no note.md)', async () => {
    await start()
    deletedThere()
    localEdit({ 's1.md': 'milk, edited here' })
    await fire()
    expect(remoteUnder()).toEqual([])
    await expectWhole()
  })

  it('a section deleted there (the note alive) and edited here comes back listed (held back for the pull, which keeps it)', async () => {
    await start()
    remote.delete(`${DIR}/s2.md`)
    localEdit({ 's2.md': 'eggs, edited here' })
    await fire()
    await settle()
    await settle()
    expect(remote.get(`${DIR}/s2.md`)).toBe('eggs, edited here')
    expect(remote.get(ANCHOR)).toContain('s2.md')
    expect(readLocal(`${DIR}/s2.md`)).toBe('eggs, edited here')
    expect(state().ops).toEqual({})
  })
})

describe('a folder GitHub holds only in part (no note.md)', () => {
  const start = async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    localEdit({ 's1.md': 'milk, uploaded from here' })
    await fire()
    await gh.pullNotes(notesDir)
  }
  const later = (ms: number) => { const now = Date.now(); vi.spyOn(Date, 'now').mockImplementation(() => now + ms) }

  it('what is left of a deletion that crossed an edit: nothing is deleted here, and the note is put back', async () => {
    await start()
    remote.delete(ANCHOR)
    remote.delete(`${DIR}/s2.md`)
    const res = await gh.pullNotes(notesDir)
    expect(res.deleted).toBe(0)
    expect(res.incomplete).toBe(true)
    await fire()
    expect(remoteUnder()).toEqual([REL]) // it may be a deletion under way: not yet
    later(61_000)
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR, REL, `${DIR}/s2.md`])
    expect(remote.get(REL)).toBe('milk, uploaded from here')
    expect(readLocal(`${DIR}/s2.md`)).toBe('eggs')
    expect(state().ops).toEqual({})
  })

  it('a deletion under way on another device: once it ends the note is deleted here, and nothing was put back', async () => {
    await start()
    puts.length = 0
    remote.delete(ANCHOR)
    await gh.pullNotes(notesDir)
    later(30_000)
    remote.delete(`${DIR}/s2.md`)
    await settle()
    expect(existsLocal(ANCHOR)).toBe(true)
    remote.delete(REL)
    later(90_000)
    await settle()
    expect(existsLocal(ANCHOR)).toBe(false)
    expect(puts).toEqual([])
  })

  it('this device is the one deleting: an edit that lands in the middle undoes it, and the note comes back', async () => {
    await start()
    fake.onRequest = (method, rel) => {
      if (method !== 'DELETE' || rel !== ANCHOR) return
      fake.onRequest = null
      remotePut(`${DIR}/s2.md`, 'eggs, edited on the phone')
    }
    await deleteNote()
    expect(remoteUnder()).toEqual([ANCHOR, REL, `${DIR}/s2.md`])
    expect(remote.get(ANCHOR)).toContain('s2.md')
    await settle()
    expect(readLocal(`${DIR}/s2.md`)).toBe('eggs, edited on the phone')
    expect(readLocal(REL)).toBe('milk, uploaded from here')
    expect(state().ops).toEqual({})
  })
})

describe('a deletion cut half way (note.md deleted, sections there)', () => {
  it('another device puts note.md back while the rest is deleted: undone, the note comes back', async () => {
    const note = noteFiles(T1, { s1: 'milk', s2: 'eggs' })
    await synced(note)
    remote.delete(ANCHOR)
    fake.onRequest = (method, rel) => {
      if (method !== 'DELETE' || rel !== `${DIR}/s2.md`) return
      fake.onRequest = null
      remotePut(ANCHOR, note['note.md'])
    }
    await deleteNote()
    expect(remoteUnder()).toEqual([ANCHOR, REL, `${DIR}/s2.md`])
    await settle()
    expect(readLocal(REL)).toBe('milk')
    expect(state().ops).toEqual({})
  })
})

describe('the copy of sync-state.json', () => {
  it('a deletion it holds, carried out long ago, is not run again over the note another device put back', async () => {
    await synced(noteFiles(T1, 'milk'))
    const st = state()
    fs.rmSync(path.join(notesDir, DIR), { recursive: true })
    st.ops = { [DIR]: { op: 'deleteDir', queuedAt: T1, attempts: 0, disk: { [REL]: blobSha('milk'), [ANCHOR]: blobSha(remote.get(ANCHOR)!) } } }
    fs.writeFileSync(`${statePath()}.bak`, JSON.stringify(st))
    fs.writeFileSync(statePath(), '{"ver')
    await load()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR, REL])
    expect(existsLocal(REL)).toBe(true)
  })

  it('a note it does not know yet, edited on both sides: nothing is lost', async () => {
    await synced(noteFiles(T1, 'one\ntwo\nthree'))
    const before = fs.readFileSync(statePath(), 'utf-8')
    const st = JSON.parse(before)
    for (const k of Object.keys(st.shas)) if (k.startsWith(DIR)) delete st.shas[k]
    remoteSave(noteFiles(T2, 'one phone\ntwo\nthree'))
    writeLocal(noteFiles(T3, 'one\ntwo\nthree here'))
    fs.writeFileSync(`${statePath()}.bak`, JSON.stringify(st))
    fs.writeFileSync(statePath(), '{"ver')
    await load()
    await settle()
    for (const text of [readLocal(REL), remote.get(REL)!]) {
      expect(text).toContain('one phone')
      expect(text).toContain('three here')
    }
  })
})

describe('orphan remote sections', () => {
  const start = async () => {
    await synced(noteFiles(T1, 'milk'))
    remotePut(`${DIR}/zz9.md`, 'left over') // no note.md lists it
  }

  it('an old one does not keep a deleted note alive', async () => {
    await start()
    fake.commitDates.set(`${DIR}/zz9.md`, new Date(Date.now() - 3600_000).toISOString())
    await deleteNote()
    expect(remoteUnder()).toEqual([])
    await settle()
    expect(existsLocal(DIR)).toBe(false)
  })

  it('a recent one does (its note.md may be on its way)', async () => {
    await start()
    fake.commitDates.set(`${DIR}/zz9.md`, new Date(Date.now() - 5_000).toISOString())
    await deleteNote()
    expect(remoteUnder().length).toBe(3)
  })
})

describe('a note encrypted here while another device edits it', () => {
  const enc = (updated: string) => `---\nid: abc12345\ntitle: Groceries\nupdated: '${updated}'\nencryption:\n  ciphertext: LOCAL\n---\n`
  async function encrypt() {
    writeLocal({ 'note.md': enc(T3) })
    const gone = ['s1.md', 's2.md']
    const texts = Object.fromEntries(gone.map((f) => [f, readLocal(`${DIR}/${f}`)]))
    for (const f of gone) fs.rmSync(path.join(notesDir, DIR, f))
    await Promise.all(gone.map((f) => gh.scheduleDelete(`${DIR}/${f}`, { [`${DIR}/${f}`]: texts[f] })))
    gh.schedulePush(ANCHOR, enc(T3))
  }

  it('nobody else touches it: the sections go once the encrypted note.md is up', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    await encrypt()
    expect(remoteUnder().length).toBe(3)
    await fire()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(remote.get(ANCHOR)).toContain('LOCAL')
    expect(state().ops).toEqual({})
  })

  it('the plain sections go as soon as the encrypted note.md is confirmed, not at the next tick', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    await encrypt()
    await fire()
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(state().ops).toEqual({})
  })

  it('that deletion survives in the copy of the state: plain text must not stay up', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    await encrypt()
    const st = state()
    vi.clearAllTimers()
    fs.writeFileSync(`${statePath()}.bak`, JSON.stringify(st))
    fs.writeFileSync(statePath(), '{"ver')
    await load()
    await settle()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(remote.get(ANCHOR)).toContain('LOCAL')
  })

  const copies = () => fs.readdirSync(notesDir).filter((d) => d !== DIR)

  it('only a section edited there (note.md untouched): kept as an unencrypted copy, said so, and gone from GitHub', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    await encrypt()
    remotePut(REL, 'milk, phone')
    await fire()
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(gh.getSyncStatus().unencryptedCopies).toMatchObject({ count: 1, titles: [expect.stringContaining('unencrypted copy')] })
    expect(gh.getSyncStatus().conflictCopies).toBeUndefined()
    await fire()
    await settle()
    expect(copies().length).toBe(1)
    expect(readLocal(`${copies()[0]}/s1.md`)).toBe('milk, phone')
    expect(remote.get(`${copies()[0]}/s1.md`)).toBe('milk, phone')
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(remote.get(ANCHOR)).toContain('LOCAL')
    expect(fs.readdirSync(path.join(notesDir, DIR))).toEqual(['note.md'])
    expect(state().ops).toEqual({})
    gh.dismissConflictCopies()
    expect(gh.getSyncStatus().unencryptedCopies).toBeUndefined()
  })

  it('…also when it can’t be deleted at first: one copy, retried, the copy of a later edit apart', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    await encrypt()
    remotePut(REL, 'milk, phone')
    fake.refuse = (method, rel) => (method === 'DELETE' && rel === REL ? 400 : null)
    await fire()
    await settle()
    await load()
    await settle()
    expect(copies().length).toBe(1)
    expect(remote.get(REL)).toBe('milk, phone')
    remotePut(REL, 'milk, phone again')
    fake.refuse = null
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(copies().map((d) => readLocal(`${d}/s1.md`)).sort()).toEqual(['milk, phone', 'milk, phone again'])
    expect(fs.readdirSync(path.join(notesDir, DIR))).toEqual(['note.md'])
    expect(state().ops).toEqual({})
  })

  it('a file edited under the deletion itself is not deleted: that version is kept too', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    await encrypt()
    remotePut(REL, 'milk, phone')
    fake.onRequest = (method, rel) => {
      if (method !== 'DELETE' || rel !== REL) return
      fake.onRequest = null
      remotePut(REL, 'milk, phone again')
    }
    await fire()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(copies().map((d) => readLocal(`${d}/s1.md`)).sort()).toEqual(['milk, phone', 'milk, phone again'])
    expect(state().ops).toEqual({})
  })

  it('a section edited there and note.md only re-stamped: the encryption stands, that edit kept apart unencrypted (as on Cloud)', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    remoteSave(noteFiles(T2, { s1: 'milk, phone', s2: 'eggs' }))
    await encrypt()
    await fire()
    await settle()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(remote.get(ANCHOR)).toMatch(/^encryption:/m)
    expect(copies().map((d) => readLocal(`${d}/s1.md`))).toEqual(['milk, phone'])
    expect(fs.readdirSync(path.join(notesDir, DIR))).toEqual(['note.md'])
  })

  it('note.md changed there (renamed): the encryption still goes up over it, the edit made there kept apart unencrypted (as on Cloud)', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    remoteSave(noteFiles(T2, { s1: 'milk, phone', s2: 'eggs' }, { title: 'Groceries (phone)' }))
    await encrypt()
    await fire()
    await settle()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(remote.get(ANCHOR)).toContain('LOCAL')
    expect(copies().map((d) => readLocal(`${d}/s1.md`))).toEqual(['milk, phone'])
    expect(gh.getSyncStatus().unencryptedCopies).toMatchObject({ count: 1 })
    expect(gh.getSyncStatus().conflictCopies).toBeUndefined()
    expect(fs.readdirSync(path.join(notesDir, DIR))).toEqual(['note.md'])
    expect(state().ops).toEqual({})
  })

  it('…also when a pull comes before the upload: the folder waits for it, the encryption is not turned into a copy', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    remoteSave(noteFiles(T2, { s1: 'milk, phone', s2: 'eggs' }, { title: 'Groceries (phone)' }))
    await encrypt()
    await gh.pullNotes(notesDir)
    expect(readLocal(ANCHOR)).toContain('LOCAL')
    expect(copies()).toEqual([])
    await fire()
    await settle()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(remote.get(ANCHOR)).toContain('LOCAL')
    expect(copies().map((d) => readLocal(`${d}/s1.md`))).toEqual(['milk, phone'])
    expect(state().ops).toEqual({})
  })

  it('a section created there that this disk never had, next to the note encrypted here: kept apart unencrypted, gone from GitHub', async () => {
    await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
    await encrypt()
    await fire()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR])
    // Another device that had not seen the encryption creates a section (a PUT without sha).
    remotePut(`${DIR}/c3.md`, 'bread')
    await settle()
    await settle()
    expect(remoteUnder()).toEqual([ANCHOR])
    expect(copies().map((d) => readLocal(`${d}/s1.md`))).toEqual(['bread'])
    expect(gh.getSyncStatus().unencryptedCopies).toMatchObject({ count: 1 })
    expect(fs.readdirSync(path.join(notesDir, DIR))).toEqual(['note.md'])
    expect(state().ops).toEqual({})
  })

  // F5: such a section, listed by the plain note.md the encryption goes up over, is read before that upload —
  // once the encrypted note.md is up, any device may take it for a leftover of the encryption and delete it
  // (the new phone does) — and kept apart with its name.
  for (const pullFirst of [false, true]) {
    it(`a section created there, the encryption going up over the note.md that lists it${pullFirst ? ' (a pull first)' : ''}: kept apart with its name, though another device deletes it right after`, async () => {
      await synced(noteFiles(T1, { s1: 'milk', s2: 'eggs' }))
      remoteSave(noteFiles(T2, { s1: 'milk', s2: 'eggs', s3: 'bread' }))
      fake.onRequest = () => {
        if (remote.get(ANCHOR)?.includes('LOCAL')) remote.delete(`${DIR}/s3.md`)
      }
      await encrypt()
      if (pullFirst) await gh.pullNotes(notesDir)
      await fire()
      await settle()
      await settle()
      expect(remoteUnder()).toEqual([ANCHOR])
      expect(remote.get(ANCHOR)).toContain('LOCAL')
      expect(copies().map((d) => readLocal(`${d}/s1.md`))).toEqual(['bread'])
      expect(copies().map((d) => readLocal(`${d}/note.md`)).join('\n')).toMatch(/^\s+name: S3$/m)
      expect(gh.getSyncStatus().unencryptedCopies).toMatchObject({ count: 1 })
      expect(state().ops).toEqual({})
    })
  }
})
