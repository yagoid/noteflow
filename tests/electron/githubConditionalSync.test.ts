// QA B3 end to end through electron/githubSync.ts against a SIMULATED GitHub
// (in-memory repo behind a fake `https.request`, Contents + Git Trees API
// semantics incl. the sha concurrency token): another device updates a note on
// GitHub, this device edits it WITHOUT pulling, and its push used to overwrite
// the remote edit everywhere. Now the push is held back (op stale, a pull is
// requested), and the pull MERGES the folder file by file (line merge of the
// sections both sides changed — diff3 with the base blob fetched by sha —,
// both versions between ⚠️ markers where the same lines changed; a conflict
// copy only where it can't merge). Electron is mocked (userData → a temp dir); no network.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serializeNoteFolder, type DiskNote } from '../../electron/noteFormat'
import { mergeSectionText } from '../../electron/cloudSyncLogic'

// ── Simulated GitHub ──────────────────────────────────────────────────────────

const blobSha = (content: string) => {
  const body = Buffer.from(content, 'utf-8')
  return createHash('sha1').update(`blob ${body.length}\0`, 'utf-8').update(body).digest('hex')
}

const remote = new Map<string, string>() // path → content
const puts: string[] = [] // paths successfully PUT (order)
const blobs = new Map<string, string>() // every blob the repo ever held: sha → content (git objects are immutable)
const blobGets: string[] = []
const commitGets: string[] = []
const fake = {
  failDeletes: false,
  /** PUTs of these paths: committed with the answer lost (reset, 502, unreadable), or not committed (rejected, refused). */
  lostPuts: new Map<string, 'reset' | 'http 502' | 'bad json' | 'rejected 502' | 'refused 403' | 'cut'>(),
  /** Lagging reads: the tree and the contents answer this content for the path. */
  staleReads: new Map<string, string>(),
  failCommits: false,
  /** GitHub's clock relative to this one (sent as the Date header); null = no header. */
  clockOffsetMs: null as number | null,
  /** Paths a lagging listing lacks. */
  hidden: new Set<string>(),
  /** Runs once a PUT has been committed, before its answer. */
  onPut: null as null | ((rel: string) => Promise<unknown> | void),
}
/** Commit log of the branch, newest first. */
const commits: Array<{ path: string; date: string }> = []
const commitOf = (rel: string, offsetMs = 0) => commits.unshift({ path: rel, date: new Date(Date.now() + (fake.clockOffsetMs ?? 0) + offsetMs).toISOString() })

function answer(method: string, url: string, body: Record<string, unknown> | undefined): [number, unknown] {
  const base = '/repos/me/notes'
  for (const c of remote.values()) blobs.set(blobSha(c), c)
  if (method === 'GET' && url === base) return [200, { default_branch: 'main' }]
  if (method === 'GET' && url.startsWith(`${base}/git/blobs/`)) {
    const sha = url.slice(`${base}/git/blobs/`.length)
    blobGets.push(sha)
    const c = blobs.get(sha)
    return c === undefined ? [404, { message: 'Not Found' }] : [200, { sha, encoding: 'base64', content: Buffer.from(c).toString('base64') }]
  }
  if (method === 'GET' && url.startsWith(`${base}/commits?`)) {
    commitGets.push(url)
    if (fake.failCommits) return [500, { message: 'Server Error' }]
    const rel = new URLSearchParams(url.slice(`${base}/commits?`.length)).get('path')
    return [200, commits.filter((c) => c.path === rel).slice(0, 1).map((c) => ({ commit: { committer: { date: c.date } } }))]
  }
  if (method === 'GET' && url.startsWith(`${base}/git/trees/`)) {
    return [200, { truncated: false, tree: [...remote].filter(([p]) => !fake.hidden.has(p)).map(([p, c]) => ({ path: p, type: 'blob', sha: blobSha(fake.staleReads.get(p) ?? c) })) }]
  }
  const prefix = `${base}/contents/`
  if (!url.startsWith(prefix)) return [404, { message: 'Not Found' }]
  const rel = url.slice(prefix.length).split('/').map(decodeURIComponent).join('/')
  const current = method === 'GET' ? fake.staleReads.get(rel) ?? remote.get(rel) : remote.get(rel)
  if (method === 'GET') {
    if (current === undefined) return [404, { message: 'Not Found' }]
    // As GitHub answers a file under 1 MB (over it: githubLargeFiles.test.ts).
    return [200, { sha: blobSha(current), size: Buffer.byteLength(current), encoding: 'base64', content: Buffer.from(current).toString('base64') }]
  }
  if (method === 'PUT') {
    const sha = body?.sha as string | undefined
    if (current !== undefined && sha === undefined) return [422, { message: 'Invalid request. "sha" wasn\'t supplied.' }]
    if (current !== undefined && sha !== blobSha(current)) return [409, { message: `${rel} is at ${blobSha(current)} but expected ${sha}` }]
    const content = Buffer.from(body!.content as string, 'base64').toString('utf-8')
    const lost = fake.lostPuts.get(rel)
    if (lost === 'rejected 502') return [502, { message: 'Bad Gateway' }]
    if (lost === 'refused 403') return [403, { message: 'Forbidden' }]
    remote.set(rel, content)
    puts.push(rel)
    commitOf(rel)
    if (lost === 'http 502') return [502, { message: 'Bad Gateway' }]
    return [current === undefined ? 201 : 200, { content: { sha: blobSha(content) } }]
  }
  if (method === 'DELETE') {
    if (fake.failDeletes) return [500, { message: 'Server Error' }]
    if (current === undefined) return [404, { message: 'Not Found' }]
    if (body?.sha !== blobSha(current)) return [409, { message: `${rel} is at ${blobSha(current)} but expected ${String(body?.sha)}` }]
    remote.delete(rel)
    return [200, { commit: {} }]
  }
  return [404, { message: 'Not Found' }]
}

function fakeRequest(opts: { method: string; path: string }, cb: (res: EventEmitter & { statusCode: number }) => void) {
  const req = new EventEmitter() as EventEmitter & {
    setTimeout: () => void
    write: (s: string) => void
    end: () => void
    destroy: () => void
  }
  let payload = ''
  req.setTimeout = () => {}
  req.destroy = () => {}
  req.write = (s: string) => { payload += s }
  req.end = () => {
    setImmediate(async () => {
      const [status, json] = answer(opts.method, opts.path, payload ? JSON.parse(payload) : undefined)
      if (opts.method === 'PUT' && status < 300) {
        const rel = opts.path.split('/contents/')[1]
        if (fake.onPut) await fake.onPut(rel)
        const lost = fake.lostPuts.get(rel)
        if (lost === 'reset') return req.emit('error', new Error('read ECONNRESET'))
        if (lost === 'cut') {
          const res = Object.assign(new EventEmitter(), { statusCode: status })
          cb(res)
          res.emit('data', '{"content":')
          if (res.listenerCount('error') > 0) res.emit('error', new Error('aborted'))
          return
        }
        if (lost === 'bad json') {
          const res = Object.assign(new EventEmitter(), { statusCode: status })
          cb(res)
          res.emit('data', '{"content":')
          res.emit('end')
          return
        }
      }
      const res = new EventEmitter() as EventEmitter & { statusCode: number; headers?: Record<string, string> }
      res.statusCode = status
      if (fake.clockOffsetMs !== null) res.headers = { date: new Date(Date.now() + fake.clockOffsetMs).toUTCString() }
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

// ── Fixture ───────────────────────────────────────────────────────────────────

const DIR = 'groceries-abc12345'
const T1 = '2026-10-01T10:00:00.000Z'
const T2 = '2026-10-02T10:00:00.000Z'
const T3 = '2026-10-03T10:00:00.000Z'
const T4 = '2026-10-04T10:00:00.000Z'

function noteFiles(updated: string, s1: string): Record<string, string> {
  const note: DiskNote = {
    id: 'abc12345',
    title: 'Groceries',
    tags: [],
    created: T1,
    updated,
    sections: [{ id: 's1', name: 'Main', content: s1 }],
  }
  return serializeNoteFolder(note, { preserveUpdated: true }).files
}

function noteFilesTitled(updated: string, s1: string, title: string): Record<string, string> {
  const note: DiskNote = { id: 'abc12345', title, tags: [], created: T1, updated, sections: [{ id: 's1', name: 'Main', content: s1 }] }
  return serializeNoteFolder(note, { preserveUpdated: true }).files
}

let tmp: string
let notesDir: string
let gh: typeof import('../../electron/githubSync')

const flush = async () => {
  for (let i = 0; i < 300; i++) await new Promise((r) => setImmediate(r))
}

function writeLocal(files: Record<string, string>, dir = DIR) {
  fs.mkdirSync(path.join(notesDir, dir), { recursive: true })
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(notesDir, dir, f), c, 'utf-8')
}
const readLocal = (rel: string) => fs.readFileSync(path.join(notesDir, rel), 'utf-8')
const syncState = () => JSON.parse(fs.readFileSync(path.join(env.userData, 'sync-state.json'), 'utf-8'))

function writeSettings(extra: Record<string, unknown> = {}) {
  fs.writeFileSync(
    path.join(env.userData, 'settings.json'),
    JSON.stringify({
      githubSync: {
        enabled: true,
        encryptedToken: Buffer.from('tok').toString('base64'),
        owner: 'me',
        repo: 'notes',
        lastSync: '2026-10-01T12:00:00.000Z', // after T1: the first pull's catch-up has nothing to re-push
      },
      ...extra,
    }),
  )
}

/** Both sides hold the note at T1 and this device has pulled it once (bases cached). */
async function syncedStart() {
  const files = noteFiles(T1, 'milk')
  for (const [f, c] of Object.entries(files)) remote.set(`${DIR}/${f}`, c)
  remote.set('.noteflow-format', '2\n')
  writeLocal(files)
  const res = await gh.pullNotes(notesDir)
  expect(res.errors).toEqual([])
  expect(gh.getSyncStatus().initialPullStatus).toBe('ok')
}

/** "Another device" uploads a newer version of the note (anchor + section). */
function remoteEdit(s1: string) {
  for (const [f, c] of Object.entries(noteFiles(T2, s1))) remote.set(`${DIR}/${f}`, c)
}

/** Local edit as main.ts applyNoteWrite does it: write to disk, then schedulePush per file. */
function localEdit(s1: string, updated = T3) {
  const files = noteFiles(updated, s1)
  writeLocal(files)
  for (const [f, c] of Object.entries(files)) gh.schedulePush(`${DIR}/${f}`, c)
}

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-gh-b3-'))
  env.userData = path.join(tmp, 'userData')
  notesDir = path.join(tmp, 'notes')
  fs.mkdirSync(env.userData, { recursive: true })
  fs.mkdirSync(notesDir, { recursive: true })
  remote.clear()
  puts.length = 0
  blobs.clear()
  blobGets.length = 0
  fake.failDeletes = false
  fake.lostPuts.clear()
  fake.staleReads.clear()
  fake.failCommits = false
  fake.clockOffsetMs = null
  fake.hidden.clear()
  fake.onPut = null
  commits.length = 0
  commitGets.length = 0
  writeSettings()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.resetModules()
  gh = await import('../../electron/githubSync')
  gh.setNotesDir(notesDir)
})

afterEach(() => {
  vi.useRealTimers()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('B3: a push never overwrites a remote edit this device did not pull', () => {
  it('debounced push held back (stale, pull requested) → the pull merges: both versions in the note between markers, no copy', async () => {
    await syncedStart()
    const onConflict = vi.fn()
    gh.onRemoteConflict(onConflict)

    remoteEdit('milk, eggs (other device)')
    localEdit('milk, bread (this device)')
    vi.advanceTimersByTime(5000) // debounce fires
    await flush()

    // The section was not overwritten on GitHub: its op stays journaled as stale and a pull was asked
    // for. note.md only differs in `updated` (the later one went up): nothing to resolve in it.
    expect(remote.get(`${DIR}/s1.md`)).toBe(noteFiles(T2, 'milk, eggs (other device)')['s1.md'])
    expect(puts).toEqual([`${DIR}/note.md`])
    expect(remote.get(`${DIR}/note.md`)).toBe(readLocal(`${DIR}/note.md`))
    const ops = syncState().ops
    expect(ops[`${DIR}/note.md`]).toBeUndefined()
    expect(ops[`${DIR}/s1.md`]).toMatchObject({ op: 'upsert', stale: true })
    expect(onConflict).toHaveBeenCalled()
    expect(gh.getSyncStatus().error).toBeUndefined() // not an error

    // The drain skips stale ops (would be held back again).
    await gh.retrySyncJournal(notesDir)
    expect(puts).toEqual([`${DIR}/note.md`])

    // The pull resolves: the same line changed on both sides → both versions
    // in the note between markers (diff3 against the base blob, fetched by sha).
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    const merged = mergeSectionText(
      noteFiles(T1, 'milk')['s1.md'],
      noteFiles(T3, 'milk, bread (this device)')['s1.md'],
      noteFiles(T2, 'milk, eggs (other device)')['s1.md'],
    )
    expect(merged.conflicts).toBe(1)
    expect(readLocal(`${DIR}/s1.md`)).toBe(merged.content)
    expect(readLocal(`${DIR}/s1.md`)).toContain('> ⚠️ Sync conflict — version already synced:')
    expect(blobGets).toContain(blobSha(noteFiles(T1, 'milk')['s1.md']))
    expect(fs.readdirSync(notesDir)).toEqual([DIR]) // no conflict copy
    expect(gh.getSyncStatus().conflictCopies).toBeUndefined()
    expect(gh.getSyncStatus().conflictMerges).toMatchObject({ count: 1, titles: ['Groceries'] })
    // The merged section is journaled for upload (on top of the remote sha).
    const after = syncState().ops
    expect(Object.keys(after).filter((k) => k.startsWith(`${DIR}/`)).sort()).toEqual([`${DIR}/s1.md`])
    expect(Object.values(after).every((o) => !(o as { stale?: boolean }).stale)).toBe(true)

    // They go up through the normal (conditional) path: accepted (base = remote sha).
    vi.advanceTimersByTime(5000)
    await flush()
    expect(remote.get(`${DIR}/s1.md`)).toBe(merged.content)
    expect(remote.get(`${DIR}/note.md`)).toBe(readLocal(`${DIR}/note.md`))
    expect(syncState().ops).toEqual({})

    gh.dismissConflictCopies()
    expect(gh.getSyncStatus().conflictMerges).toBeUndefined()
  })

  it('the trivial case: a line appended here + a remote change elsewhere → ONE merged note, no markers, no copy', async () => {
    await syncedStart()
    // Base 'milk\nflour'; the other device edits the first line, this one appends.
    const v1 = noteFiles(T1, 'milk\nflour')
    for (const [f, c] of Object.entries(v1)) remote.set(`${DIR}/${f}`, c)
    writeLocal(v1)
    await gh.pullNotes(notesDir)
    for (const [f, c] of Object.entries(noteFiles(T2, 'MILK\nflour'))) remote.set(`${DIR}/${f}`, c)
    localEdit('milk\nflour\nbread')
    vi.advanceTimersByTime(5000)
    await flush()
    expect(puts).toEqual([`${DIR}/note.md`]) // the section, held back
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    expect(readLocal(`${DIR}/s1.md`)).toBe(noteFiles(T3, 'MILK\nflour\nbread')['s1.md'])
    expect(fs.readdirSync(notesDir)).toEqual([DIR])
    expect(gh.getSyncStatus().conflictMerges).toBeUndefined()
    expect(gh.getSyncStatus().conflictCopies).toBeUndefined()
    vi.advanceTimersByTime(5000)
    await flush()
    expect(remote.get(`${DIR}/s1.md`)).toBe(noteFiles(T3, 'MILK\nflour\nbread')['s1.md'])
    expect(syncState().ops).toEqual({})
  })

  it('the 2026-11-06 case: the local file already holds the remote change (written by another client) + one more line', async () => {
    await syncedStart()
    for (const [f, c] of Object.entries(noteFiles(T2, 'milk\neggs'))) remote.set(`${DIR}/${f}`, c)
    // Something else wrote the remote section here; this device's base stays at 'milk'.
    localEdit('milk\neggs\nbread')
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    expect(readLocal(`${DIR}/s1.md`)).toBe(noteFiles(T3, 'milk\neggs\nbread')['s1.md'])
    expect(fs.readdirSync(notesDir)).toEqual([DIR])
    vi.advanceTimersByTime(5000)
    await flush()
    expect(remote.get(`${DIR}/s1.md`)).toBe(noteFiles(T3, 'milk\neggs\nbread')['s1.md'])
  })

  it('base blob unavailable → two-way union (nothing lost, no copy)', async () => {
    await syncedStart()
    remoteEdit('remote')
    localEdit('local')
    blobs.clear()
    const realGet = blobs.get.bind(blobs)
    blobs.get = () => undefined
    const res = await gh.pullNotes(notesDir)
    blobs.get = realGet
    expect(res.errors).toEqual([])
    const s1 = readLocal(`${DIR}/s1.md`)
    expect(s1).toContain('local')
    expect(s1).toContain('remote')
    expect(fs.readdirSync(notesDir)).toEqual([DIR])
  })

  for (const variant of ['journaled delete (failed)', 'unjournaled (the CLI deleted it, app closed)'] as const) {
    it(`a section deleted here (${variant}), unchanged on GitHub, while another section conflicts: stays deleted, then the drain deletes it`, async () => {
      const two = (u: string, a: string, b: string | null) =>
        serializeNoteFolder(
          {
            id: 'abc12345', title: 'G', tags: [], created: T1, updated: u,
            sections: [{ id: 's1', name: 'A', content: a }, ...(b === null ? [] : [{ id: 's2', name: 'B', content: b }])],
          },
          { preserveUpdated: true },
        ).files
      for (const [f, c] of Object.entries(two(T1, 'a', 'b'))) remote.set(`${DIR}/${f}`, c)
      remote.set('.noteflow-format', '2\n')
      writeLocal(two(T1, 'a', 'b'))
      await gh.pullNotes(notesDir)
      const s2Sha = blobSha(remote.get(`${DIR}/s2.md`)!)
      // The other device edits s1 (and bumps note.md); s2 stays at its base on GitHub.
      for (const f of ['note.md', 's1.md']) remote.set(`${DIR}/${f}`, two(T2, 'a remote', 'b')[f])
      // Here: s2 removed and s1 edited.
      const loc = two(T3, 'a local', null)
      fs.rmSync(path.join(notesDir, DIR, 's2.md'))
      writeLocal(loc)
      if (variant === 'journaled delete (failed)') {
        fake.failDeletes = true
        await gh.scheduleDelete(`${DIR}/s2.md`)
        fake.failDeletes = false
        expect(syncState().ops[`${DIR}/s2.md`]).toMatchObject({ op: 'delete' })
        for (const [f, c] of Object.entries(loc)) gh.schedulePush(`${DIR}/${f}`, c)
      }
      const res = await gh.pullNotes(notesDir)
      expect(res.errors).toEqual([])
      // s2 does not come back; a delete op stands (conditional on the remote sha, now the base).
      expect(fs.existsSync(path.join(notesDir, DIR, 's2.md'))).toBe(false)
      const ops = syncState().ops
      expect(ops[`${DIR}/s2.md`]).toMatchObject({ op: 'delete' })
      expect(ops[`${DIR}/s2.md`].stale).toBeUndefined()
      expect(syncState().shas[`${DIR}/s2.md`]).toBe(s2Sha)
      expect(readLocal(`${DIR}/s1.md`)).toContain('a local')
      expect(readLocal(`${DIR}/s1.md`)).toContain('a remote')
      expect(readLocal(`${DIR}/note.md`)).not.toContain('s2.md')
      // A pull BEFORE the drain does not resurrect it.
      const again = await gh.pullNotes(notesDir)
      expect(again.errors).toEqual([])
      expect(fs.existsSync(path.join(notesDir, DIR, 's2.md'))).toBe(false)
      // The merged files go up; the uploaded anchor no longer lists s2.
      vi.advanceTimersByTime(5000)
      await flush()
      expect(remote.get(`${DIR}/note.md`)).toBe(readLocal(`${DIR}/note.md`))
      expect(remote.get(`${DIR}/note.md`)).not.toContain('s2.md')
      // The drain deletes s2 on GitHub (the remote is still at the base sha).
      await gh.retrySyncJournal(notesDir)
      await flush()
      expect(remote.has(`${DIR}/s2.md`)).toBe(false)
      expect(syncState().ops).toEqual({})
      expect(fs.readdirSync(notesDir)).toEqual([DIR])
    })
  }

  it('an encrypted note can not be merged: the historical copy path (remote wins, local kept as a copy)', async () => {
    const enc = (u: string, ct: string) => {
      const note: DiskNote = { id: 'abc12345', title: 'Groceries', tags: [], created: T1, updated: u, sections: [], encryption: { v: 1, ct } } as DiskNote
      return serializeNoteFolder(note, { preserveUpdated: true }).files
    }
    for (const [f, c] of Object.entries(enc(T1, 'c0'))) remote.set(`${DIR}/${f}`, c)
    remote.set('.noteflow-format', '2\n')
    writeLocal(enc(T1, 'c0'))
    await gh.pullNotes(notesDir)
    for (const [f, c] of Object.entries(enc(T2, 'c-remote'))) remote.set(`${DIR}/${f}`, c)
    const loc = enc(T3, 'c-local')
    writeLocal(loc)
    for (const [f, c] of Object.entries(loc)) gh.schedulePush(`${DIR}/${f}`, c)
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    expect(readLocal(`${DIR}/note.md`)).toBe(enc(T2, 'c-remote')['note.md'])
    expect(fs.readdirSync(notesDir).filter((d) => d !== DIR)).toHaveLength(1)
    expect(gh.getSyncStatus().conflictCopies).toMatchObject({ count: 1 })
  })

  it('a section deleted on GitHub and edited here: the deletion applies and the edit goes to a copy of only that section', async () => {
    const two = (u: string, a: string, b: string | null) =>
      serializeNoteFolder(
        {
          id: 'abc12345', title: 'G', tags: [], created: T1, updated: u,
          sections: [{ id: 's1', name: 'A', content: a }, ...(b === null ? [] : [{ id: 's2', name: 'B', content: b }])],
        },
        { preserveUpdated: true },
      ).files
    for (const [f, c] of Object.entries(two(T1, 'a', 'b'))) remote.set(`${DIR}/${f}`, c)
    remote.set('.noteflow-format', '2\n')
    writeLocal(two(T1, 'a', 'b'))
    await gh.pullNotes(notesDir)
    remote.delete(`${DIR}/s2.md`)
    remote.set(`${DIR}/note.md`, two(T2, 'a', null)['note.md'])
    const loc = two(T3, 'a', 'b edited here')
    writeLocal(loc)
    for (const [f, c] of Object.entries(loc)) gh.schedulePush(`${DIR}/${f}`, c)
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    expect(fs.existsSync(path.join(notesDir, DIR, 's2.md'))).toBe(false)
    const copies = fs.readdirSync(notesDir).filter((d) => d !== DIR)
    expect(copies).toHaveLength(1)
    expect(fs.readdirSync(path.join(notesDir, copies[0])).sort()).toEqual(['note.md', 's2.md'])
    expect(readLocal(`${copies[0]}/s2.md`)).toBe(loc['s2.md'])
  })

  it('a section deleted on GitHub, edited here and re-created there by the own push: stays LISTED (never an orphan)', async () => {
    const two = (u: string, a: string, b: string | null) =>
      serializeNoteFolder(
        {
          id: 'abc12345', title: 'G', tags: [], created: T1, updated: u,
          sections: [{ id: 's1', name: 'A', content: a }, ...(b === null ? [] : [{ id: 's2', name: 'B', content: b }])],
        },
        { preserveUpdated: true },
      ).files
    for (const [f, c] of Object.entries(two(T1, 'a', 'b'))) remote.set(`${DIR}/${f}`, c)
    remote.set('.noteflow-format', '2\n')
    writeLocal(two(T1, 'a', 'b'))
    await gh.pullNotes(notesDir)
    remote.delete(`${DIR}/s2.md`)
    remote.set(`${DIR}/note.md`, two(T2, 'a', null)['note.md'])
    const loc = two(T3, 'a', 'b edited here')
    writeLocal(loc)
    for (const [f, c] of Object.entries(loc)) gh.schedulePush(`${DIR}/${f}`, c)
    vi.advanceTimersByTime(5000) // s2.md is absent on GitHub → plain PUT; note.md is held back
    await flush()
    expect(remote.get(`${DIR}/s2.md`)).toBe(loc['s2.md'])
    expect(syncState().ops[`${DIR}/note.md`]).toMatchObject({ op: 'upsert', stale: true })
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    expect(readLocal(`${DIR}/s2.md`)).toBe(loc['s2.md'])
    expect(readLocal(`${DIR}/note.md`)).toContain('s2.md') // still listed: visible in the note
    expect(fs.readdirSync(notesDir)).toEqual([DIR]) // no copy
    vi.advanceTimersByTime(5000)
    await flush()
    expect(remote.get(`${DIR}/note.md`)).toBe(readLocal(`${DIR}/note.md`))
    expect(remote.get(`${DIR}/note.md`)).toContain('s2.md')
  })

  it('a local file that exists but can not be read (EBUSY) is never taken for "deleted here"', async () => {
    const two = (u: string, a: string, b: string) =>
      serializeNoteFolder(
        {
          id: 'abc12345', title: 'G', tags: [], created: T1, updated: u,
          sections: [{ id: 's1', name: 'A', content: a }, { id: 's2', name: 'B', content: b }],
        },
        { preserveUpdated: true },
      ).files
    for (const [f, c] of Object.entries(two(T1, 'a', 'b'))) remote.set(`${DIR}/${f}`, c)
    remote.set('.noteflow-format', '2\n')
    writeLocal(two(T1, 'a', 'b'))
    await gh.pullNotes(notesDir)
    for (const f of ['note.md', 's1.md']) remote.set(`${DIR}/${f}`, two(T2, 'a remote', 'b')[f])
    const loc = two(T3, 'a local', 'b')
    writeLocal(loc)
    const locked = path.join(notesDir, DIR, 's2.md')
    const realRead = fs.readFileSync
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation(((p: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
      if (p === locked) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
      return (realRead as (...a: unknown[]) => unknown)(p, ...rest)
    }) as typeof fs.readFileSync)
    await gh.pullNotes(notesDir)
    spy.mockRestore()
    // Not merged: nothing unlists s2 nor journals its remote delete.
    expect(fs.existsSync(locked)).toBe(true)
    expect(readLocal(`${DIR}/note.md`)).toContain('s2.md')
    expect(syncState().ops[`${DIR}/s2.md`]).toBeUndefined()
    expect(remote.has(`${DIR}/s2.md`)).toBe(true)
  })

  it('a pull between the remote edit and the push ("local strictly newer") resolves it too — no overwrite afterwards', async () => {
    await syncedStart()
    remoteEdit('remote')
    localEdit('local') // timers armed, not fired
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    const merged = readLocal(`${DIR}/s1.md`)
    expect(merged).toContain('local')
    expect(merged).toContain('remote')
    expect(fs.readdirSync(notesDir)).toEqual([DIR]) // no conflict copy
    vi.advanceTimersByTime(5000) // the original timers were cancelled; the merge re-armed them with the merged content
    await flush()
    expect(remote.get(`${DIR}/s1.md`)).toBe(merged) // never the plain local version over the remote edit
  })

  it('no remote change → the push lands as before, and the next push is not a conflict (base = own push)', async () => {
    await syncedStart()
    localEdit('one')
    vi.advanceTimersByTime(5000)
    await flush()
    expect(remote.get(`${DIR}/s1.md`)).toBe(noteFiles(T3, 'one')['s1.md'])
    localEdit('two', T4)
    vi.advanceTimersByTime(5000)
    await flush()
    expect(remote.get(`${DIR}/s1.md`)).toBe(noteFiles(T4, 'two')['s1.md'])
    expect(remote.get(`${DIR}/note.md`)).toBe(noteFiles(T4, 'two')['note.md'])
    expect(syncState().ops).toEqual({})
  })

  it('an own push landing while a pull runs never turns into a spurious conflict later', async () => {
    // Another note, listed BEFORE ours and changed remotely: the pull spends a
    // few round-trips on it, so this device's PUTs land after the tree listing
    // but before the pull reaches our note (whose listed blobs are then older
    // than the bases the PUTs cached).
    const OTHER = 'aaa-other-1234'
    const other = (u: string, s: string) => {
      const f = noteFiles(u, s)
      f['note.md'] = f['note.md'].replace('id: abc12345', 'id: other123')
      return f
    }
    for (const [f, c] of Object.entries(other(T1, 'x'))) remote.set(`${OTHER}/${f}`, c)
    writeLocal(other(T1, 'x'), OTHER)
    await syncedStart()
    for (const [f, c] of Object.entries(other(T2, 'y'))) remote.set(`${OTHER}/${f}`, c)
    localEdit('one')
    vi.advanceTimersByTime(5000) // the pushes start…
    const pull = gh.pullNotes(notesDir) // …while a pull lists the (older) tree
    await flush()
    expect((await pull).errors).toEqual([])
    expect(remote.get(`${DIR}/s1.md`)).toBe(noteFiles(T3, 'one')['s1.md'])
    localEdit('two', T4)
    vi.advanceTimersByTime(5000)
    await flush()
    expect(remote.get(`${DIR}/s1.md`)).toBe(noteFiles(T4, 'two')['s1.md'])
    expect(remote.get(`${DIR}/note.md`)).toBe(noteFiles(T4, 'two')['note.md'])
    expect(syncState().ops).toEqual({})
    expect(fs.readdirSync(notesDir).sort()).toEqual([OTHER, DIR].sort()) // no conflict copy
  })

  it('a remote-only change whose `updated` is NOT newer (clock skew / web-UI edit) is fast-forwarded, never cached and overwritten', async () => {
    await syncedStart()
    // The other device (clock behind) renames the note; `updated` stays T1, body unchanged.
    remote.set(`${DIR}/note.md`, noteFilesTitled(T1, 'milk', 'Groceries RENAMED')['note.md'])
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    // Applied although the timestamps say "not newer" — no copy (nothing local changed).
    expect(readLocal(`${DIR}/note.md`)).toBe(noteFilesTitled(T1, 'milk', 'Groceries RENAMED')['note.md'])
    expect(fs.readdirSync(notesDir)).toEqual([DIR])
    expect(gh.getSyncStatus().conflictCopies).toBeUndefined()
    // The next local edit (made on what the editor now shows) keeps the rename on GitHub.
    const edited = noteFilesTitled(T3, 'milk, bread', 'Groceries RENAMED')
    writeLocal(edited)
    for (const [f, c] of Object.entries(edited)) gh.schedulePush(`${DIR}/${f}`, c)
    vi.advanceTimersByTime(5000)
    await flush()
    expect(remote.get(`${DIR}/note.md`)).toBe(edited['note.md'])
    expect(remote.get(`${DIR}/s1.md`)).toBe(edited['s1.md'])
    expect(syncState().ops).toEqual({})
  })

  it('a half-failed merge is retried by the next pull and keeps every edit (incl. one made in between)', async () => {
    const two = (u: string, a: string, b: string) =>
      serializeNoteFolder(
        { id: 'abc12345', title: 'G', tags: [], created: T1, updated: u, sections: [{ id: 's1', name: 'A', content: a }, { id: 's2', name: 'B', content: b }] },
        { preserveUpdated: true },
      ).files
    for (const [f, c] of Object.entries(two(T1, 'a', 'b'))) remote.set(`${DIR}/${f}`, c)
    remote.set('.noteflow-format', '2\n')
    writeLocal(two(T1, 'a', 'b'))
    await gh.pullNotes(notesDir)
    // Both sides edit s1; this device's edit is journaled (timers armed).
    for (const [f, c] of Object.entries(two(T2, 'a-remote', 'b'))) remote.set(`${DIR}/${f}`, c)
    const loc = two(T3, 'a-local', 'b')
    writeLocal(loc)
    for (const [f, c] of Object.entries(loc)) gh.schedulePush(`${DIR}/${f}`, c)
    // The apply fails halfway (s1.md locked).
    const s1 = path.join(notesDir, DIR, 's1.md')
    fs.chmodSync(s1, 0o444)
    const r1 = await gh.pullNotes(notesDir)
    fs.chmodSync(s1, 0o666)
    expect(r1.errors).toHaveLength(1)
    // The user now edits s2.
    const loc2 = two(T4, 'a-local', 'b-NEW-EDIT')
    writeLocal(loc2)
    for (const [f, c] of Object.entries(loc2)) if (f !== 's1.md') gh.schedulePush(`${DIR}/${f}`, c)
    const r2 = await gh.pullNotes(notesDir)
    expect(r2.errors).toEqual([])
    // Every edit is in the note: s2 (only changed here) and s1 (both versions).
    expect(readLocal(`${DIR}/s2.md`)).toBe(loc2['s2.md'])
    expect(readLocal(`${DIR}/s1.md`)).toContain('a-local')
    expect(readLocal(`${DIR}/s1.md`)).toContain('a-remote')
    expect(fs.readdirSync(notesDir)).toEqual([DIR])
  })

  it('with NoteFlow Cloud enabled GitHub is a write-only mirror: uploads stay unconditional (historical)', async () => {
    await syncedStart()
    remoteEdit('remote')
    writeSettings({ cloudSync: { enabled: true } })
    writeLocal(noteFiles(T3, 'local'))
    await gh.pushPathsNow(notesDir, [`${DIR}/note.md`, `${DIR}/s1.md`])
    expect(remote.get(`${DIR}/s1.md`)).toBe(noteFiles(T3, 'local')['s1.md'])
  })

  it('section delete of a section changed on GitHub is held back (stale delete)', async () => {
    await syncedStart()
    remoteEdit('remote')
    await gh.scheduleDelete(`${DIR}/s1.md`)
    expect(remote.has(`${DIR}/s1.md`)).toBe(true)
    expect(syncState().ops[`${DIR}/s1.md`]).toMatchObject({ op: 'delete', stale: true })
  })

  it('note deletion over a remote edit deletes nothing; the next pull downloads the note again', async () => {
    await syncedStart()
    remoteEdit('remote')
    fs.rmSync(path.join(notesDir, DIR), { recursive: true, force: true })
    await gh.scheduleDeleteDir(DIR)
    expect(remote.has(`${DIR}/note.md`)).toBe(true)
    expect(remote.has(`${DIR}/s1.md`)).toBe(true)
    expect(syncState().ops[DIR]).toBeUndefined() // completed, never retried
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    expect(readLocal(`${DIR}/s1.md`)).toBe(noteFiles(T2, 'remote')['s1.md'])
  })

  it('note deletion without remote changes deletes the whole folder', async () => {
    await syncedStart()
    fs.rmSync(path.join(notesDir, DIR), { recursive: true, force: true })
    await gh.scheduleDeleteDir(DIR)
    expect([...remote.keys()].filter((k) => k.startsWith(`${DIR}/`))).toEqual([])
  })
})

describe('root metadata on a pull this device never reconciled (first connect to a used repo)', () => {
  const json = (v: unknown) => JSON.stringify(v, null, 2)
  const localGroups = json([{ id: 'qa', name: 'QA-Grupo' }])
  const remoteGroups = json([{ id: 'work', name: 'Work' }])
  const localFolders = json([{ id: 'f-qa', name: 'QA-Carpeta', groupId: 'qa' }])
  const localTemplates = json([{ id: 't-qa', name: 'QA-Plantilla' }])
  const backupsDir = () => path.join(env.userData, 'github-metadata-backups')

  function seedRepoAndLocal() {
    remote.set('.noteflow-format', '2\n')
    remote.set('groups.json', remoteGroups)
    remote.set('folders.json', '[]')
    remote.set('templates.json', '[]')
    remote.set('ui-settings.json', '{"theme":"remote"}')
    fs.writeFileSync(path.join(notesDir, 'groups.json'), localGroups, 'utf-8')
    fs.writeFileSync(path.join(notesDir, 'folders.json'), localFolders, 'utf-8')
    fs.writeFileSync(path.join(notesDir, 'templates.json'), localTemplates, 'utf-8')
    fs.writeFileSync(path.join(notesDir, 'ui-settings.json'), '{"theme":"local"}', 'utf-8')
  }

  it('merges groups/folders/templates instead of overwriting them, backs the local files up and uploads the union', async () => {
    seedRepoAndLocal()
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    expect(res.hadMetadataChanges).toBe(true)

    const mergedGroups = json([{ id: 'work', name: 'Work' }, { id: 'qa', name: 'QA-Grupo' }])
    expect(readLocal('groups.json')).toBe(mergedGroups)
    expect(readLocal('folders.json')).toBe(localFolders) // remote was [] → nothing lost
    expect(readLocal('templates.json')).toBe(localTemplates)
    // Not an id array: remote wins (Cloud's first-pull rule), the local one is backed up.
    expect(readLocal('ui-settings.json')).toBe('{"theme":"remote"}')

    const [stamp] = fs.readdirSync(backupsDir())
    const backup = (f: string) => fs.readFileSync(path.join(backupsDir(), stamp, f), 'utf-8')
    expect(backup('groups.json')).toBe(localGroups)
    expect(backup('ui-settings.json')).toBe('{"theme":"local"}')
    // folders/templates were not overwritten (the union IS the local file): no backup needed.
    expect(fs.readdirSync(path.join(backupsDir(), stamp)).sort()).toEqual(['groups.json', 'ui-settings.json'])

    // The union goes up (journaled, debounced) — the repo learns the local entries.
    expect(Object.keys(syncState().ops).sort()).toEqual(['folders.json', 'groups.json', 'templates.json'])
    vi.advanceTimersByTime(5000)
    await flush()
    expect(remote.get('groups.json')).toBe(mergedGroups)
    expect(remote.get('folders.json')).toBe(localFolders)
    expect(remote.get('templates.json')).toBe(localTemplates)
    expect(remote.get('ui-settings.json')).toBe('{"theme":"remote"}')
    expect(syncState().ops).toEqual({})

    // Next pull: everything reconciled — no further merge, backup or upload.
    puts.length = 0
    const again = await gh.pullNotes(notesDir)
    expect(again.errors).toEqual([])
    expect(again.hadMetadataChanges).toBe(false)
    expect(fs.readdirSync(backupsDir())).toHaveLength(1)
    vi.advanceTimersByTime(5000)
    await flush()
    expect(puts).toEqual([])
  })

  it('a pull before the union was uploaded does not merge (nor back up) again', async () => {
    seedRepoAndLocal()
    await gh.pullNotes(notesDir)
    const merged = readLocal('groups.json')
    const again = await gh.pullNotes(notesDir) // the debounced upload has not fired yet
    expect(again.errors).toEqual([])
    expect(readLocal('groups.json')).toBe(merged)
    expect(fs.readdirSync(backupsDir())).toHaveLength(1)
  })

  it('backup fails → the local file is NOT overwritten (logged); the next pull merges once it can', async () => {
    seedRepoAndLocal()
    fs.writeFileSync(backupsDir(), 'not a dir') // mkdir of the backup dir fails
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    expect(readLocal('groups.json')).toBe(localGroups)
    expect(readLocal('ui-settings.json')).toBe('{"theme":"local"}')
    expect(errorSpy.mock.calls.some((c) => String(c[0]).includes('metadata backup failed, groups.json'))).toBe(true)
    // Not cached as reconciled: no upload of anything for it either.
    expect(syncState().shas['groups.json']).toBeUndefined()
    expect(syncState().ops['groups.json']).toBeUndefined()
    errorSpy.mockRestore()

    fs.rmSync(backupsDir())
    await gh.pullNotes(notesDir)
    expect(readLocal('groups.json')).toBe(json([{ id: 'work', name: 'Work' }, { id: 'qa', name: 'QA-Grupo' }]))
    expect(fs.readFileSync(path.join(backupsDir(), fs.readdirSync(backupsDir())[0], 'groups.json'), 'utf-8')).toBe(localGroups)
  })

  it('reconciled and unchanged on GitHub, but deleted locally → the pull restores it', async () => {
    seedRepoAndLocal()
    await gh.pullNotes(notesDir)
    vi.advanceTimersByTime(5000)
    await flush()
    const synced = readLocal('groups.json')
    fs.rmSync(path.join(notesDir, 'groups.json'))
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    expect(readLocal('groups.json')).toBe(synced)
    expect(fs.readdirSync(backupsDir())).toHaveLength(1) // nothing to back up
  })

  it('steady state (already reconciled): a remote change still wins, without backup or upload', async () => {
    seedRepoAndLocal()
    await gh.pullNotes(notesDir)
    vi.advanceTimersByTime(5000)
    await flush()

    // Another device rewrites groups.json (e.g. deleted the QA group there).
    remote.set('groups.json', remoteGroups)
    puts.length = 0
    const res = await gh.pullNotes(notesDir)
    expect(res.errors).toEqual([])
    expect(readLocal('groups.json')).toBe(remoteGroups)
    expect(fs.readdirSync(backupsDir())).toHaveLength(1) // only the first connect's
    vi.advanceTimersByTime(5000)
    await flush()
    expect(puts).toEqual([])
  })
})

describe('false conflict of 2026-11-24: the upload landed but its answer was lost', () => {
  const REL = `${DIR}/s1.md`
  const sec = (s: string) => noteFiles(T1, s)['s1.md']
  const fire = async () => {
    vi.advanceTimersByTime(5000)
    await flush()
  }
  /** Saves `text` and pushes it with the section's answer lost; GitHub holds it (or not: rejected). */
  async function lose(text: string, how: 'reset' | 'http 502' | 'bad json' | 'rejected 502' | 'refused 403' | 'cut' = 'reset') {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fake.lostPuts.set(REL, how)
    localEdit(text)
    await fire()
    fake.lostPuts.clear()
  }
  /** The other device uploads the section, `offsetMs` from now. */
  function otherPut(content: string, offsetMs: number) {
    remote.set(REL, content)
    blobs.set(blobSha(content), content)
    commitOf(REL, offsetMs)
  }
  async function settle() {
    for (let i = 0; i < 3; i++) {
      await gh.retrySyncJournal(notesDir)
      await gh.pullNotes(notesDir)
      await fire()
    }
  }
  afterEach(() => { vi.restoreAllMocks() })

  for (const how of ['reset', 'http 502', 'bad json', 'cut'] as const) {
    for (const order of ['pull first (the tick, with the save still in its debounce)', 'push first', 'drain, then pull (the tick)'] as const) {
      it(`${how} — ${order}: the next save is not merged against this device's own upload`, async () => {
        await syncedStart()
        await lose('milk\none', how)
        expect(remote.get(REL)).toBe(sec('milk\none'))
        if (order.startsWith('drain')) writeLocal(noteFiles(T4, 'milk\ntwo')) // the op of the failed push is pending, no timer
        else localEdit('milk\ntwo', T4)
        if (order.startsWith('pull')) await gh.pullNotes(notesDir)
        else if (order.startsWith('push')) await fire()
        else {
          await gh.retrySyncJournal(notesDir)
          await gh.pullNotes(notesDir)
        }
        await settle()
        expect(readLocal(REL)).toBe(sec('milk\ntwo'))
        expect(remote.get(REL)).toBe(sec('milk\ntwo'))
        expect(gh.getSyncStatus().conflictMerges).toBeUndefined()
        expect(fs.readdirSync(notesDir)).toEqual([DIR])
      })
    }
  }

  it('saved back to the base after the lost upload (A → B → A): the revert goes up, B is not written over it', async () => {
    await syncedStart()
    await lose('milk\nB')
    localEdit('milk', T4)
    await gh.pullNotes(notesDir)
    await settle()
    expect(readLocal(REL)).toBe(sec('milk'))
    expect(remote.get(REL)).toBe(sec('milk'))
  })

  it('a section deleted after its lost upload is deleted on GitHub', async () => {
    await syncedStart()
    await lose('milk\nB')
    fs.rmSync(path.join(notesDir, REL))
    await gh.scheduleDelete(REL)
    expect(remote.has(REL)).toBe(false)
  })

  it('a note deleted after a lost upload stays deleted', async () => {
    await syncedStart()
    await lose('milk\nB')
    fs.rmSync(path.join(notesDir, DIR), { recursive: true })
    await gh.scheduleDeleteDir(DIR)
    expect([...remote.keys()].filter((k) => k.startsWith(`${DIR}/`))).toEqual([])
  })

  it('never landed, and ANOTHER device uploads the same bytes later (A → B → A here): its change is not reverted', async () => {
    await syncedStart()
    await lose('milk\nB', 'rejected 502')
    localEdit('milk', T4)
    otherPut(sec('milk\nB'), 10 * 60_000)
    await settle()
    expect(remote.get(REL)).toBe(sec('milk\nB'))
    expect(readLocal(REL)).toBe(sec('milk\nB'))
  })

  it("refused (4xx) and reverted here; another device uploads the same bytes afterwards: its change is kept", async () => {
    await syncedStart()
    await lose('milk\nB', 'refused 403')
    localEdit('milk', T4)
    otherPut(sec('milk\nB'), 2000)
    await settle()
    expect(remote.get(REL)).toBe(sec('milk\nB'))
  })

  it('landed, then another device changed it and put the same bytes back (ABA): not adopted, both versions kept', async () => {
    await syncedStart()
    await lose('milk\nB')
    otherPut(sec('milk\nX'), 5 * 60_000)
    otherPut(sec('milk\nB'), 10 * 60_000)
    localEdit('milk\nC', T4)
    await settle()
    expect(readLocal(REL)).toContain('B')
    expect(readLocal(REL)).toContain('C')
  })

  it('landed, then another device uploaded something else on top: real conflict, both kept', async () => {
    await syncedStart()
    await lose('milk\nB')
    otherPut(sec('milk\nphone'), 1000)
    localEdit('milk\nC', T4)
    await settle()
    expect(readLocal(REL)).toContain('phone')
    expect(readLocal(REL)).toContain('C')
    expect(remote.get(REL)).toBe(readLocal(REL))
  })

  it('superseded: a later upload landed and another device goes back to the doubtful bytes → its change is applied', async () => {
    await syncedStart()
    await lose('milk\nB', 'rejected 502')
    localEdit('milk\nC', T4)
    await fire()
    expect(remote.get(REL)).toBe(sec('milk\nC'))
    otherPut(sec('milk\nB'), 0)
    await settle()
    expect(readLocal(REL)).toBe(sec('milk\nB'))
    expect(remote.get(REL)).toBe(sec('milk\nB'))
  })

  it('who wrote it can not be told (commits request fails): nothing is merged nor sent, retried later', async () => {
    await syncedStart()
    await lose('milk\none')
    localEdit('milk\ntwo', T4)
    fake.failCommits = true
    const res = await gh.pullNotes(notesDir)
    expect(res.incomplete).toBe(true)
    expect(readLocal(REL)).toBe(sec('milk\ntwo'))
    await fire()
    expect(remote.get(REL)).toBe(sec('milk\none'))
    expect(syncState().ops[REL]).toMatchObject({ op: 'upsert' })
    expect(syncState().ops[REL].stale).toBeUndefined()
    fake.failCommits = false
    await settle()
    expect(remote.get(REL)).toBe(sec('milk\ntwo'))
    expect(readLocal(REL)).toBe(sec('milk\ntwo'))
  })

  it('disconnecting forgets the doubtful uploads (the commits are not even asked)', async () => {
    await syncedStart()
    await lose('milk\nB', 'rejected 502')
    gh.disconnectGitHub()
    writeSettings()
    gh.loadSyncSettings()
    writeLocal(noteFiles(T1, 'milk'))
    remote.set(REL, sec('milk'))
    await gh.pullNotes(notesDir) // same base again
    otherPut(sec('milk\nB'), 0)
    localEdit('milk\nC', T4)
    const asked = commitGets.length
    await settle()
    expect(commitGets.length).toBe(asked)
    expect(readLocal(REL)).toContain('B')
    expect(readLocal(REL)).toContain('C')
  })
})

describe('false conflict of 2026-11-24: what does NOT produce it', () => {
  const REL = `${DIR}/s1.md`
  const sec = (s: string) => noteFiles(T1, s)['s1.md']
  const fire = async () => {
    vi.advanceTimersByTime(5000)
    await flush()
  }

  it('B: a pull that lists and reads the folder while the PUT has landed but its answer is on the way', async () => {
    await syncedStart()
    let pull: Promise<unknown> | null = null
    let release: () => void = () => {}
    fake.onPut = (rel) => {
      if (rel !== REL || pull) return
      localEdit('milk\ntwo', T4) // a newer save: what a merge would fuse with the own PUT
      pull = gh.pullNotes(notesDir)
      return new Promise<void>((r) => { release = r })
    }
    localEdit('milk\none')
    await fire()
    expect(pull).not.toBeNull()
    await pull
    expect(readLocal(REL)).toBe(sec('milk\ntwo'))
    release()
    await flush()
    await fire()
    await gh.pullNotes(notesDir)
    expect(readLocal(REL)).toBe(sec('milk\ntwo'))
    expect(remote.get(REL)).toBe(sec('milk\ntwo'))
    expect(gh.getSyncStatus().conflictMerges).toBeUndefined()
  })

  it('C: the folder conflicts by agent.md / note.md of the CLI — the section keeps the base of its own push', async () => {
    await syncedStart()
    remote.set(`${DIR}/agent.md`, 'report 1\n')
    writeLocal({ 'agent.md': 'report 1\n' })
    await gh.pullNotes(notesDir)
    localEdit('milk\none')
    await fire()
    remote.set(`${DIR}/agent.md`, 'report 1\nreport 2\n')
    remote.set(`${DIR}/note.md`, noteFilesTitled(T3, 'x', 'CLI title')['note.md'])
    writeLocal({ 'agent.md': 'report 1\nreport 3\n' })
    localEdit('milk\ntwo', T4)
    await gh.pullNotes(notesDir)
    await fire()
    expect(readLocal(`${DIR}/note.md`)).toContain('CLI title') // the folder was merged
    expect(readLocal(REL)).toBe(sec('milk\ntwo'))
    expect(remote.get(REL)).toBe(sec('milk\ntwo'))
  })

  it('C: a push that read GitHub before its own previous PUT (lagging read): held back, then re-uploaded, no block', async () => {
    await syncedStart()
    localEdit('milk\none')
    await fire()
    fake.staleReads.set(REL, sec('milk'))
    localEdit('milk\ntwo', T4)
    await fire()
    expect(syncState().ops[REL]).toMatchObject({ stale: true })
    fake.staleReads.clear()
    await gh.pullNotes(notesDir)
    await fire()
    expect(readLocal(REL)).toBe(sec('milk\ntwo'))
    expect(remote.get(REL)).toBe(sec('milk\ntwo'))
  })

  it('D: the journal drain and a pull racing the debounced push of a newer save', async () => {
    await syncedStart()
    localEdit('milk\none')
    vi.advanceTimersByTime(5000)
    const drain = gh.retrySyncJournal(notesDir)
    localEdit('milk\ntwo', T4)
    vi.advanceTimersByTime(5000)
    const pull = gh.pullNotes(notesDir)
    await flush()
    await Promise.all([drain, pull])
    await gh.pullNotes(notesDir)
    await flush()
    expect(readLocal(REL)).toBe(sec('milk\ntwo'))
    expect(remote.get(REL)).toBe(sec('milk\ntwo'))
    expect(gh.getSyncStatus().conflictMerges).toBeUndefined()
  })
})

describe('false conflict of 2026-11-24: another process of this machine uploads a save of the app', () => {
  const REL = `${DIR}/s1.md`
  const sec = (s: string) => noteFiles(T1, s)['s1.md']
  const T5 = '2026-10-05T10:00:00.000Z'
  const fire = async () => {
    vi.advanceTimersByTime(5000)
    await flush()
  }
  function remotePut(rel: string, content: string, offsetMs = 0) {
    remote.set(rel, content)
    blobs.set(blobSha(content), content)
    commitOf(rel, offsetMs)
  }
  async function settle() {
    for (let i = 0; i < 3; i++) {
      await gh.retrySyncJournal(notesDir)
      await gh.pullNotes(notesDir)
      await fire()
    }
  }
  const clean = (text: string) => {
    expect(readLocal(REL)).toBe(sec(text))
    expect(remote.get(REL)).toBe(sec(text))
    expect(gh.getSyncStatus().conflictMerges).toBeUndefined()
    expect(fs.readdirSync(notesDir)).toEqual([DIR])
  }
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => { vi.restoreAllMocks() })

  for (const route of ['pull', 'push'] as const) {
    for (const extra of ['section only', 'note.md of the same save too', 'and its own agent.md'] as const) {
      it(`${route}, ${extra}: the next save goes up, no block`, async () => {
        await syncedStart()
        localEdit('milk\nB')
        remotePut(REL, sec('milk\nB')) // before the app's debounce
        if (extra.startsWith('note.md')) remotePut(`${DIR}/note.md`, readLocal(`${DIR}/note.md`))
        if (extra.startsWith('and')) {
          writeLocal({ 'agent.md': 'report\n' })
          remotePut(`${DIR}/agent.md`, 'report\n')
        }
        localEdit('milk\nC', T4)
        if (route === 'pull') await gh.pullNotes(notesDir)
        else await fire()
        await settle()
        clean('milk\nC')
      })
    }
  }

  it('several saves in between, the uploaded one is an intermediate one', async () => {
    await syncedStart()
    for (const [i, t] of ['one', 'two', 'three', 'four'].entries()) localEdit(`milk\n${t}`, `2026-10-03T10:00:0${i}.000Z`)
    remotePut(REL, sec('milk\ntwo'))
    await gh.pullNotes(notesDir)
    await settle()
    clean('milk\nfour')
  })

  it('a save made while the own PUT of the previous one is on the wire is known too', async () => {
    await syncedStart()
    let done = false
    fake.onPut = (rel) => {
      if (rel !== REL || done) return
      done = true
      localEdit('milk\nC', T4)
    }
    localEdit('milk\nB')
    await fire()
    remotePut(REL, sec('milk\nC'))
    localEdit('milk\nD', T5)
    await gh.pullNotes(notesDir)
    await settle()
    clean('milk\nD')
  })

  it('A → B → A here, B uploaded while it was on disk: the revert goes up', async () => {
    await syncedStart()
    localEdit('milk\nB')
    remotePut(REL, sec('milk\nB'))
    localEdit('milk', T4)
    await settle()
    clean('milk')
  })

  it('A → B → A here, and another device uploads B afterwards: its change is kept', async () => {
    await syncedStart()
    localEdit('milk\nB')
    localEdit('milk', T4)
    remotePut(REL, sec('milk\nB'), 5000)
    await settle()
    clean('milk\nB')
  })

  it('A → B → C here, and another device goes back to B later: a conflict as before, nothing dropped', async () => {
    await syncedStart()
    localEdit('milk\nB')
    localEdit('milk\nC', T4)
    remotePut(REL, sec('milk\nX'), 60_000)
    remotePut(REL, sec('milk\nB'), 10 * 60_000)
    await settle()
    expect(readLocal(REL)).toContain('B')
    expect(readLocal(REL)).toContain('C')
  })

  it("GitHub holds this device's save MERGED with another device's change (not our bytes): never adopted", async () => {
    await syncedStart()
    localEdit('milk\nB')
    remotePut(REL, sec('milk\nB\nphone'))
    localEdit('milk\nC', T4)
    await settle()
    expect(readLocal(REL)).toContain('phone')
    expect(readLocal(REL)).toContain('C')
  })

  it('content the live catch-up scheduled (written by another process) is not a save of the app', async () => {
    await syncedStart()
    // The CLI writes a merge holding another device's change; the app schedules it.
    writeLocal({ 's1.md': sec('milk\nphone') })
    const plan = gh.planLiveCatchUp(notesDir, DIR, new Set([REL]))
    expect(plan.kind).toBe('push')
    if (plan.kind === 'push') for (const f of plan.files) gh.schedulePush(f.relPath, f.content)
    remotePut(REL, sec('milk\nphone'))
    localEdit('milk\nC', T4) // an editor that never had that line
    await settle()
    expect(readLocal(REL)).toContain('phone')
    expect(readLocal(REL)).toContain('C')
    expect(commitGets).toEqual([])
  })

  for (const [at, adopted] of [[-2500, true], [-60_000, false], [19_000, true], [30_000, false]] as const) {
    for (const clockOffsetMs of [0, 3 * 3600_000]) {
      it(`window: commit at ${at} ms, GitHub's clock ${clockOffsetMs} ms ahead → ${adopted ? 'own' : 'not own'}`, async () => {
        fake.clockOffsetMs = clockOffsetMs
        await syncedStart()
        localEdit('milk\nB')
        remotePut(REL, sec('milk\nB'), at)
        localEdit('milk\nC', T4)
        await settle()
        if (adopted) clean('milk\nC')
        else expect(readLocal(REL)).toContain('B')
      })
    }
  }

  it('the REAL CLI: task report over a moved note.md does not upload the section it did not touch, with the app between saves', async () => {
    const nodeRequire = createRequire(import.meta.url)
    const https = nodeRequire('node:https') as { request: unknown }
    const cliPath = nodeRequire.resolve('../../cli/noteflow.js')
    const savedEnv = { ...process.env }
    const savedFetch = globalThis.fetch
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(https as { request: (...a: unknown[]) => unknown }, 'request').mockImplementation(fakeRequest as never)
    try {
      const config = path.join(tmp, 'cli-config')
      fs.mkdirSync(path.join(config, 'noteflow'), { recursive: true })
      process.env.APPDATA = config
      process.env.XDG_CONFIG_HOME = config
      process.env.HOME = tmp
      process.env.USERPROFILE = tmp
      process.env.NOTEFLOW_NO_APP_CHECK = '1'
      globalThis.fetch = () => { throw new Error('no network in tests') }
      process.env.NOTEFLOW_NOTES_DIR = notesDir
      fs.writeFileSync(path.join(config, 'noteflow', 'settings.json'), JSON.stringify({
        language: 'en',
        githubSync: { enabled: true, owner: 'me', repo: 'notes', encryptedToken: Buffer.from('tok').toString('base64') },
      }))
      delete nodeRequire.cache[cliPath]
      const cli = nodeRequire(cliPath)
      // Both synced; then the app uploads a new note.md — the CLI's base of it stays behind.
      await syncedStart()
      localEdit('milk\none', T2)
      await fire()
      await cli.cmdPull()
      localEdit('milk\none', '2026-10-02T11:00:00.000Z')
      await fire()
      expect(remote.get(REL)).toBe(sec('milk\none'))

      // The app saves B; inside its debounce `noteflow task report` pushes note.md + agent.md.
      localEdit('milk\nB')
      const noteMd = readLocal(`${DIR}/note.md`).replace(T3, '2026-10-03T10:00:05.000Z')
      writeLocal({ 'note.md': noteMd, 'agent.md': 'report\n' })
      puts.length = 0
      const { conflicted } = await cli.syncPushNoteFiles(DIR, ['note.md', 'agent.md'])
      expect(conflicted).toBe(true)
      expect(puts).toEqual([`${DIR}/agent.md`, `${DIR}/note.md`]) // (on 2026-11-24 the app's unsent save went up in between)
      expect(remote.get(REL)).toBe(sec('milk\none'))

      localEdit('milk\nC', T4)
      await gh.pullNotes(notesDir)
      await settle()
      clean('milk\nC')
    } finally {
      process.env = savedEnv
      globalThis.fetch = savedFetch
      delete nodeRequire.cache[cliPath]
    }
  })
})

describe('lagging reads: GitHub still answers the blob this device has just replaced', () => {
  const REL = `${DIR}/s1.md`
  const sec = (s: string) => noteFiles(T1, s)['s1.md']
  afterEach(() => { vi.restoreAllMocks() })

  for (const newerLocal of [true, false]) {
    it(`${newerLocal ? 'a newer save pending' : 'disk = own upload'}: the previous version is neither merged in nor adopted as the base`, async () => {
      await syncedStart()
      localEdit('milk\none')
      vi.advanceTimersByTime(5000)
      await flush()
      fake.staleReads.set(REL, sec('milk'))
      if (newerLocal) localEdit('milk\ntwo', T4)
      const res = await gh.pullNotes(notesDir)
      expect(res.incomplete).toBe(true)
      expect(readLocal(REL)).toBe(sec(newerLocal ? 'milk\ntwo' : 'milk\none'))
      expect(syncState().shas[REL]).toBe(blobSha(sec('milk\none')))
      fake.staleReads.clear()
      localEdit('milk\nthree', T4)
      await gh.pullNotes(notesDir)
      vi.advanceTimersByTime(5000)
      await flush()
      expect(readLocal(REL)).toBe(sec('milk\nthree'))
      expect(remote.get(REL)).toBe(sec('milk\nthree'))
    })
  }

  it('another device really reverts to that blob: applied once the window has passed', async () => {
    await syncedStart()
    localEdit('milk\none')
    vi.advanceTimersByTime(5000)
    await flush()
    remote.set(REL, sec('milk'))
    await gh.pullNotes(notesDir)
    expect(readLocal(REL)).toBe(sec('milk\none'))
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
    await gh.pullNotes(notesDir)
    expect(readLocal(REL)).toBe(sec('milk'))
  })

  it('a real revert within the window, with a local edit pending: both kept once it passes', async () => {
    await syncedStart()
    localEdit('milk\none')
    vi.advanceTimersByTime(5000)
    await flush()
    remote.set(REL, sec('milk'))
    commitOf(REL, 30_000)
    localEdit('milk\none\ntwo', T4)
    vi.advanceTimersByTime(5000)
    await flush()
    await gh.pullNotes(notesDir)
    expect(readLocal(REL)).toBe(sec('milk\none\ntwo'))
    expect(remote.get(REL)).toBe(sec('milk'))
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
    await gh.pullNotes(notesDir)
    vi.advanceTimersByTime(5000)
    await flush()
    expect(readLocal(REL)).toContain('two')
    expect(remote.get(REL)).toBe(readLocal(REL))
  })

  it('a listing that lacks a section just created: it stays, with its base', async () => {
    await syncedStart()
    const two = serializeNoteFolder(
      { id: 'abc12345', title: 'Groceries', tags: [], created: T1, updated: T3, sections: [{ id: 's1', name: 'Main', content: 'milk' }, { id: 's2', name: 'B', content: 'b' }] },
      { preserveUpdated: true },
    ).files
    writeLocal(two)
    for (const [f, c] of Object.entries(two)) gh.schedulePush(`${DIR}/${f}`, c)
    vi.advanceTimersByTime(5000)
    await flush()
    fake.hidden.add(`${DIR}/s2.md`)
    const res = await gh.pullNotes(notesDir)
    expect(res.incomplete).toBe(true)
    expect(readLocal(`${DIR}/s2.md`)).toBe(two['s2.md'])
    expect(syncState().shas[`${DIR}/s2.md`]).toBe(blobSha(two['s2.md']))
  })

  it('a listing that lacks a NOTE just created: it is not deleted here', async () => {
    await syncedStart()
    const NEW = 'fresh-note-9999'
    writeLocal(noteFiles(T3, 'new'), NEW)
    for (const [f, c] of Object.entries(noteFiles(T3, 'new'))) gh.schedulePush(`${NEW}/${f}`, c)
    vi.advanceTimersByTime(5000)
    await flush()
    for (const f of ['note.md', 's1.md']) fake.hidden.add(`${NEW}/${f}`)
    await gh.pullNotes(notesDir)
    expect(fs.existsSync(path.join(notesDir, NEW, 'note.md'))).toBe(true)
  })

  it('…nor after a SECOND upload of it inside the window; once it has passed a real deletion applies', async () => {
    await syncedStart()
    const NEW = 'fresh-note-9999'
    const put = async (files: Record<string, string>) => {
      writeLocal(files, NEW)
      for (const [f, c] of Object.entries(files)) gh.schedulePush(`${NEW}/${f}`, c)
      vi.advanceTimersByTime(5000)
      await flush()
    }
    await put(noteFiles(T3, 'new'))
    await put(noteFiles(T4, 'new, edited'))
    expect(remote.get(`${NEW}/s1.md`)).toBe(noteFiles(T4, 'new, edited')['s1.md'])
    for (const f of ['note.md', 's1.md']) fake.hidden.add(`${NEW}/${f}`)
    expect((await gh.pullNotes(notesDir)).incomplete).toBe(true)
    expect(readLocal(`${NEW}/s1.md`)).toBe(noteFiles(T4, 'new, edited')['s1.md'])
    // Deleted for real, the window over.
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
    await gh.pullNotes(notesDir)
    expect(fs.existsSync(path.join(notesDir, NEW))).toBe(false)
  })

  it('two uploads in a row: the blob before the FIRST one is a lagging read too', async () => {
    await syncedStart()
    for (const [text, t] of [['milk\none', T3], ['milk\ntwo', T4]]) {
      localEdit(text, t)
      vi.advanceTimersByTime(5000)
      await flush()
    }
    fake.staleReads.set(REL, sec('milk'))
    expect((await gh.pullNotes(notesDir)).incomplete).toBe(true)
    expect(readLocal(REL)).toBe(sec('milk\ntwo'))
  })
})
