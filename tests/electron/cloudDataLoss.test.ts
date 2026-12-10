// NoteFlow Cloud never uploads nor deletes over a version this disk did not
// hold: lost bases, deletions conditional on the row they were decided on, and
// a note kept over its tombstone that a later edit must bring back. Real engine
// (electron/cloudSync.ts) and crypto, simulated PostgREST.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serializeNoteFolder } from '../../electron/noteFormat'
import { buildFileUpsertRow, decryptFileRow, hashForBase, type CloudFileUpsertRow } from '../../electron/cloudSyncLogic'
import { decryptContent, generateDek, unwrapKey } from '../../electron/cloudCrypto'

type UploadBody = {
  p_path_key: string
  p_path_ct: string
  p_content_ct: string
  p_key_ct: string
  p_updated_at: string
  p_base_seq: number | null
  p_anchor_key: string | null
}
type Opts = { method?: string; body?: unknown }

const env = vi.hoisted(() => ({
  userData: '',
  dek: null as Uint8Array | null,
  rest: null as null | ((endpoint: string, opts?: { method?: string; body?: unknown }) => Promise<{ status: number; json: unknown }>),
}))
vi.mock('electron', () => ({
  app: { getPath: () => env.userData, getVersion: () => '0.0.0', isPackaged: false },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: () => Buffer.from(''), decryptString: () => '' },
  net: { isOnline: () => true, fetch: () => Promise.reject(new Error('offline in tests')) },
  powerMonitor: { on: () => {} },
}))
vi.mock('../../electron/account', () => ({
  getAccountStatus: () => ({ signedIn: true, entitlementsKnown: true, entitlements: { ai: false, cloud: true } }),
  getUserId: () => 'user-1',
  areEntitlementsFromCache: () => false,
  refreshEntitlements: async () => {},
  getAccessTokenResult: async () => ({ ok: true, token: 't' }),
}))
vi.mock('../../electron/cloudKeys', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../electron/cloudKeys')>()
  return { ...real, getDek: () => env.dek, supabaseRest: (endpoint: string, opts?: Opts) => env.rest!(endpoint, opts) }
})

vi.setConfig({ testTimeout: 20_000 })

const DIR = 'plan-bbbb2222'
const S1 = `${DIR}/s1.md`
const S2 = `${DIR}/s2.md`
const ANCHOR = `${DIR}/note.md`
const T = '2026-11-21T10:00:00.000Z'
const ONE = 'a\nb\nc\nd\ne\n'
const TWO = 'second\n'

interface ServerRow extends CloudFileUpsertRow { seq: number }
let tmp: string
let notesDir: string
let cloud: typeof import('../../electron/cloudSync')
let rows: Map<string, ServerRow>
let lastSeq: number
let offline: boolean
/** Every PATCH/DELETE of files. */
let deletes: string[]
/** Runs before each conditional delete (another device writing right then). */
let beforeDelete: null | (() => Promise<void>)

const put = (row: CloudFileUpsertRow) => rows.set(row.path_key, { ...row, seq: ++lastSeq })
async function nameOf(row: CloudFileUpsertRow): Promise<string> {
  return decryptContent(await unwrapKey(row.key_ct, env.dek!), row.path_ct)
}
async function rowOf(rel: string): Promise<ServerRow> {
  for (const row of rows.values()) if ((await nameOf(row)) === rel) return row
  throw new Error(`no row for ${rel}`)
}
/** undefined = no row, null = tombstone. */
async function server(rel: string): Promise<string | null | undefined> {
  for (const row of rows.values()) if ((await nameOf(row)) === rel) return row.deleted ? null : (await decryptFileRow(env.dek!, row)).content
  return undefined
}
async function otherDevice(rel: string, content: string, updatedAt = new Date().toISOString()) {
  const anchor = await rowOf(ANCHOR)
  put(await buildFileUpsertRow(env.dek!, await unwrapKey(anchor.key_ct, env.dek!), rel, content, updatedAt))
}
async function otherDeviceDeletes(dir: string) {
  for (const row of [...rows.values()]) {
    if ((await nameOf(row)).startsWith(`${dir}/`)) put({ ...row, deleted: true, content_ct: '', updated_at: new Date().toISOString() })
  }
}
function upsert(b: UploadBody): number | null {
  const current = rows.get(b.p_path_key)
  if (b.p_base_seq !== null) {
    if (current && current.seq !== b.p_base_seq) return null
  } else if ([current, b.p_anchor_key ? rows.get(b.p_anchor_key) : undefined].some((r) => r && Date.parse(r.updated_at) > Date.parse(b.p_updated_at))) {
    return null
  }
  put({ path_key: b.p_path_key, path_ct: b.p_path_ct, content_ct: b.p_content_ct, key_ct: b.p_key_ct, updated_at: b.p_updated_at, deleted: false })
  return lastSeq
}

const disk = (rel: string) => fs.readFileSync(path.join(notesDir, rel), 'utf-8')
const onDisk = (rel: string) => fs.existsSync(path.join(notesDir, rel))
const statePath = () => path.join(env.userData, 'cloud-sync-state.json')
const state = () => JSON.parse(fs.readFileSync(statePath(), 'utf-8'))
const withUpdated = (text: string, updated: string) => text.replace(/^updated:.*$/m, `updated: '${updated}'`)
const later = (ms: number) => new Date(Date.now() + ms).toISOString()
function save(rel: string, content: string) {
  fs.writeFileSync(path.join(notesDir, rel), content, 'utf-8')
  cloud.schedulePush(rel, content)
}
const tick = () => new Promise<void>((r) => setImmediate(r))
/**
 * Limit of the waits below, in REAL time (performance.now() is not faked), not in
 * ticks: an upload encrypts with WebCrypto off the event loop, and on a loaded CI
 * runner that outlasts a few thousand ticks.
 */
const WAIT_MS = 5_000
async function idle() {
  const deadline = performance.now() + WAIT_MS
  for (let i = 1; cloud.hasPendingRemoteMutations() && performance.now() < deadline; i++) {
    await tick()
    if (i % 200 === 0) await vi.advanceTimersByTimeAsync(1000) // a retry waiting on the fake clock
  }
}
/** Waits for work whose retries run on the fake clock. */
async function settled(p: Promise<unknown>) {
  let done = false
  void p.finally(() => { done = true })
  const deadline = performance.now() + WAIT_MS
  for (let i = 0; !done && performance.now() < deadline; i++) {
    await tick()
    if (i % 20 === 0) await vi.advanceTimersByTimeAsync(1000)
  }
  expect(done).toBe(true)
}
/** Sync cycles as main.ts runs them, with the debounced uploads after each. */
async function cycles(n = 2) {
  for (let i = 0; i < n; i++) {
    await cloud.pullNotes(notesDir)
    await cloud.retrySyncJournal(notesDir)
    await vi.advanceTimersByTimeAsync(6000)
    await idle()
  }
}
async function load() {
  vi.resetModules()
  cloud = await import('../../electron/cloudSync')
  cloud.initCloudSync(notesDir)
}
const filesOf = (sections: Record<string, string>, updated = T) => serializeNoteFolder({
  id: 'bbbb2222', title: 'Plan', tags: [], created: T, updated,
  sections: Object.entries(sections).map(([id, content]) => ({ id, name: id.toUpperCase(), content })),
}, { preserveUpdated: true }).files
/** The deletion of the note as main.ts does it. */
async function deleteNote() {
  const contents: Record<string, string> = {}
  for (const f of fs.readdirSync(path.join(notesDir, DIR))) contents[`${DIR}/${f}`] = disk(`${DIR}/${f}`)
  fs.rmSync(path.join(notesDir, DIR), { recursive: true })
  await cloud.scheduleDeleteDir(DIR, contents)
}
/** The deletion of section s2 as main.ts does it. */
async function deleteS2() {
  const text = disk(S2)
  fs.rmSync(path.join(notesDir, S2))
  save(ANCHOR, filesOf({ s1: ONE }, later(1000))['note.md'])
  await cloud.scheduleDelete(S2, { [S2]: text })
}

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-cloud-loss-'))
  env.userData = path.join(tmp, 'userData')
  notesDir = path.join(tmp, 'notes')
  fs.mkdirSync(env.userData, { recursive: true })
  fs.mkdirSync(path.join(notesDir, DIR), { recursive: true })
  for (const [f, c] of Object.entries(filesOf({ s1: ONE, s2: TWO }))) fs.writeFileSync(path.join(notesDir, DIR, f), c)
  env.dek = generateDek()
  rows = new Map()
  lastSeq = 0
  offline = false
  deletes = []
  beforeDelete = null
  env.rest = async (endpoint, opts) => {
    if (offline) throw new TypeError('fetch failed')
    if (endpoint.startsWith('/rest/v1/rpc/cloud_upsert_file_v2')) return { status: 200, json: upsert(opts!.body as UploadBody) }
    const method = opts?.method ?? 'GET'
    const one = /path_key=eq\.([^&]+)/.exec(endpoint)
    const many = /path_key=in\.\(([^)]*)\)/.exec(endpoint)
    const wanted = one ? [decodeURIComponent(one[1])] : many ? many[1].split(',').map((k) => k.replace(/"/g, '')) : null
    if (method === 'POST') {
      const row = { ...(opts!.body as CloudFileUpsertRow & { user_id?: string }) }
      delete row.user_id
      put(row)
      return { status: 201, json: null }
    }
    if (method === 'PATCH' || method === 'DELETE') {
      deletes.push(endpoint)
      const race = beforeDelete
      beforeDelete = null
      if (race) await race()
      const seq = /[?&]seq=eq\.(\d+)/.exec(endpoint)
      const hit = (wanted ?? []).filter((k) => rows.has(k) && (!seq || rows.get(k)!.seq === Number(seq[1])))
      for (const k of hit) {
        if (method === 'DELETE') rows.delete(k)
        else put({ ...rows.get(k)!, ...(opts!.body as object) })
      }
      return { status: 200, json: hit.map((k) => ({ path_key: k })) }
    }
    let out = [...rows.values()].sort((a, b) => a.seq - b.seq)
    const after = /[?&]seq=gt\.(\d+)/.exec(endpoint)
    if (after) out = out.filter((r) => r.seq > Number(after[1]))
    if (wanted) out = out.filter((r) => wanted.includes(r.path_key))
    if (endpoint.includes('deleted=eq.false')) out = out.filter((r) => !r.deleted)
    return { status: 200, json: out }
  }
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
  fs.writeFileSync(path.join(env.userData, 'settings.json'), JSON.stringify({ cloudSync: { enabled: true } }))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  await load()
  await cycles(1)
  await cloud.pullNotes(notesDir)
  expect(state().ops).toEqual({})
  expect(await server(S1)).toBe(ONE)
})
afterEach(() => {
  vi.clearAllTimers()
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

describe('cloud-sync-state.json lost', () => {
  const lose = (variant: 'corrupt' | 'missing') => {
    fs.rmSync(`${statePath()}.bak`, { force: true })
    fs.rmSync(path.join(process.env.APPDATA as string, 'noteflow', 'sync-bases'), { recursive: true, force: true }) // the shared bases too
    if (variant === 'corrupt') fs.writeFileSync(statePath(), '{"version":1,"ops":{"pl')
    else fs.rmSync(statePath())
  }
  for (const variant of ['corrupt', 'missing'] as const) {
    it(`${variant}, with no copy either: the edit of the phone and the one made here both survive, everywhere`, async () => {
      save(ANCHOR, withUpdated(disk(ANCHOR), later(2000)))
      save(S1, ONE.replace('e\n', 'e here\n'))
      vi.clearAllTimers() // the app dies before the upload
      await otherDevice(S1, ONE.replace('a\n', 'a phone\n'))
      lose(variant)
      await load()
      await cycles(3)
      for (const text of [disk(S1), await server(S1)]) {
        expect(text).toContain('a phone')
        expect(text).toContain('e here')
      }
      expect(disk(S1)).toBe(await server(S1))
      expect(state().ops).toEqual({})
    })

    it(`${variant}, nothing edited here: the version of the phone is taken, nothing is uploaded`, async () => {
      await otherDevice(S1, ONE.replace('b\n', ''))
      lose(variant)
      await load()
      const seq = lastSeq
      await cycles(2)
      expect(disk(S1)).toBe(ONE.replace('b\n', ''))
      expect(lastSeq).toBe(seq)
    })
  }

  it('the copy of the state is used: the merge keeps its base', async () => {
    await load() // another session: the copy is the last state written
    save(ANCHOR, withUpdated(disk(ANCHOR), later(2000)))
    save(S1, ONE.replace('b\n', '')) // "b" deleted here
    vi.clearAllTimers()
    await otherDevice(S1, ONE.replace('e\n', 'e phone\n'))
    fs.writeFileSync(statePath(), '{"version":1,')
    await load()
    await cycles(3)
    expect(await server(S1)).toBe('a\nc\nd\ne phone\n')
  })

  it('no bases because there is nothing on the server: no full re-read on every pull', async () => {
    rows.clear()
    lose('missing')
    await load()
    const seen: string[] = []
    const rest = env.rest!
    env.rest = (endpoint, opts) => { seen.push(endpoint); return rest(endpoint, opts) }
    for (let i = 0; i < 3; i++) await cloud.pullNotes(notesDir)
    expect(seen.filter((e) => e.includes('seq=gt.0')).length).toBe(1)
  })
})

describe('deletions are conditional on the version they were decided on', () => {
  it('a section edited on another device is not deleted: it comes back, listed', async () => {
    await otherDevice(S2, 'second, edited on the phone\n')
    await deleteS2()
    expect(await server(S2)).toBe('second, edited on the phone\n')
    await cycles(3)
    expect(disk(S2)).toBe('second, edited on the phone\n')
    expect(disk(ANCHOR)).toContain('s2.md')
    expect(await server(ANCHOR)).toContain('s2.md')
    expect(state().ops).toEqual({})
  })

  it('…also when the pull had already gone past that version while the deletion was pending', async () => {
    offline = true
    await settled(deleteS2())
    offline = false
    await otherDevice(S2, 'second, edited on the phone\n')
    await cycles(3)
    expect(await server(S2)).toBe('second, edited on the phone\n')
    expect(disk(S2)).toBe('second, edited on the phone\n')
    expect(state().ops).toEqual({})
  })

  it('a section nobody else touched is tombstoned, with its seq as the condition', async () => {
    await deleteS2()
    expect(deletes.length).toBe(1)
    expect(deletes.every((d) => /seq=eq\.\d+/.test(d))).toBe(true)
    await cycles(2)
    expect(await server(S2)).toBeNull()
    expect(onDisk(S2)).toBe(false)
    expect(state().ops).toEqual({})
  })

  it('a section the CLI of this PC changed and uploaded is deleted (the disk held exactly that)', async () => {
    fs.writeFileSync(path.join(notesDir, S2), 'second, by the agent\n')
    await otherDevice(S2, 'second, by the agent\n')
    await deleteS2()
    await cycles(2)
    expect(await server(S2)).toBeNull()
    expect(onDisk(S2)).toBe(false)
  })

  it('a lost answer: the retry finds its own tombstone', async () => {
    const rest = env.rest!
    let lost = false
    env.rest = async (endpoint, opts) => {
      const res = await rest(endpoint, opts)
      if (opts?.method === 'PATCH' && !lost) {
        lost = true
        throw new TypeError('fetch failed')
      }
      return res
    }
    await settled(deleteS2())
    await cycles(2)
    expect(await server(S2)).toBeNull()
    expect(onDisk(S2)).toBe(false)
    expect(state().ops).toEqual({})
  })

  it('a note edited on another device is not deleted, not even in part, and comes back', async () => {
    await otherDevice(S1, `${ONE}typed on the phone\n`)
    await deleteNote()
    expect(deletes).toEqual([])
    await cycles(2)
    expect(disk(S1)).toContain('typed on the phone')
    expect(disk(S2)).toBe(TWO)
    expect(disk(ANCHOR)).toContain('s2.md')
    expect(state().ops).toEqual({})
  })

  it('…also when the pull had already gone past that edit while the deletion was pending', async () => {
    offline = true
    await settled(deleteNote())
    offline = false
    await otherDevice(S1, `${ONE}typed on the phone\n`)
    await cycles(3)
    expect(disk(S1)).toContain('typed on the phone')
    expect(disk(S2)).toBe(TWO)
    expect(state().ops).toEqual({})
  })

  it('a note.md that only moved its date does not keep the note alive', async () => {
    await otherDevice(ANCHOR, withUpdated(disk(ANCHOR), later(1000)))
    await deleteNote()
    await cycles(2)
    expect([await server(ANCHOR), await server(S1), await server(S2)]).toEqual([null, null, null])
    expect(onDisk(DIR)).toBe(false)
  })

  it('note.md goes first: an edit of it that lands between the check and the delete stops everything', async () => {
    const renamed = disk(ANCHOR).replace('title: Plan', 'title: Renamed')
    beforeDelete = () => otherDevice(ANCHOR, renamed)
    await deleteNote()
    expect(await server(S1)).toBe(ONE)
    await cycles(2)
    expect(disk(ANCHOR)).toContain('Renamed')
    expect(disk(S1)).toBe(ONE)
    expect(state().ops).toEqual({})
  })

  it('a note never uploaded is deleted with nothing left pending', async () => {
    const files = filesOf({ s1: 'draft' })
    fs.mkdirSync(path.join(notesDir, 'draft-q'))
    for (const [f, c] of Object.entries(files)) save(`draft-q/${f}`, c)
    fs.rmSync(path.join(notesDir, 'draft-q'), { recursive: true })
    await cloud.scheduleDeleteDir('draft-q', Object.fromEntries(Object.entries(files).map(([f, c]) => [`draft-q/${f}`, c])))
    await cycles(1)
    expect(state().ops).toEqual({})
    expect(await server('draft-q/s1.md')).toBeUndefined()
  })

  it('a note whose first upload is on its way when it is deleted does not come back', async () => {
    const files = filesOf({ s1: 'draft' })
    fs.mkdirSync(path.join(notesDir, 'draft-q'))
    for (const [f, c] of Object.entries(files)) save(`draft-q/${f}`, c)
    vi.advanceTimersByTime(5000) // the timers fire: the uploads are on their way
    fs.rmSync(path.join(notesDir, 'draft-q'), { recursive: true })
    await cloud.scheduleDeleteDir('draft-q', Object.fromEntries(Object.entries(files).map(([f, c]) => [`draft-q/${f}`, c])))
    await idle()
    await cycles(2)
    expect(await server('draft-q/s1.md')).toBeNull()
    expect(onDisk('draft-q')).toBe(false)
    expect(state().ops).toEqual({})
  })

  for (const [name, there, after] of [['a row equal to what the disk held is deleted', TWO, null], ['any other one is not', 'third\n', 'third\n']] as const) {
    it(`without a base, ${name}`, async () => {
      const st = state()
      delete st.bases[S2]
      fs.writeFileSync(statePath(), JSON.stringify(st))
      await load()
      await cloud.pullNotes(notesDir)
      expect(state().bases[S2]).toBeUndefined()
      if (there !== TWO) await otherDevice(S2, there)
      fs.rmSync(path.join(notesDir, S2))
      await cloud.scheduleDelete(S2, { [S2]: TWO })
      expect(await server(S2)).toBe(after)
    })
  }
})

describe('a note deleted on another device', () => {
  it('at what the server knew it is deleted here whatever its date says (a clock ahead), and does not come back', async () => {
    await otherDeviceDeletes(DIR)
    fs.writeFileSync(path.join(notesDir, ANCHOR), withUpdated(disk(ANCHOR), later(3600_000)))
    await cycles(1)
    expect(onDisk(DIR)).toBe(false)
    await load()
    await cycles(2)
    expect(await server(S1)).toBeNull()
    expect(state().ops).toEqual({})
  })

  it('a tombstone base left in the state is not uploaded by its date at the next start', async () => {
    await otherDeviceDeletes(DIR)
    const st = state()
    for (const rel of [ANCHOR, S1, S2]) st.bases[rel] = { seq: (await rowOf(rel)).seq, hash: '' }
    fs.writeFileSync(statePath(), JSON.stringify(st))
    fs.writeFileSync(path.join(notesDir, ANCHOR), withUpdated(disk(ANCHOR), later(3600_000)))
    const settings = JSON.parse(fs.readFileSync(path.join(env.userData, 'settings.json'), 'utf-8'))
    settings.cloudSync.pullSeq = lastSeq // the tombstones were read already
    fs.writeFileSync(path.join(env.userData, 'settings.json'), JSON.stringify(settings))
    await load()
    await cycles(2)
    expect(await server(S1)).toBeNull()
  })

  it('without any base (state lost) an unsynced edit is not deleted with it: the note stays and goes up again', async () => {
    fs.writeFileSync(path.join(notesDir, S1), `${ONE}unsynced\n`)
    await otherDeviceDeletes(DIR)
    fs.rmSync(`${statePath()}.bak`, { force: true })
    fs.rmSync(statePath())
    await load()
    await cycles(3)
    expect(disk(S1)).toContain('unsynced')
    expect(await server(S1)).toContain('unsynced')
    expect(await server(S2)).toBe(TWO)
    expect(state().ops).toEqual({})
  })

  // An edit here whose upload the deletion itself refused ('lost': stale): whoever deleted the note
  // never saw it. It beats the deletion: the note comes back in its place, whole — as on GitHub — no copy.
  const refusedByTheDeletion = async () => {
    await otherDeviceDeletes(DIR)
    save(S2, 'second, edited here\n')
    await vi.advanceTimersByTimeAsync(6000)
    await idle()
    expect(state().ops[S2]).toMatchObject({ op: 'upsert', stale: true })
  }
  const copies = () => fs.readdirSync(notesDir).filter((d) => d !== DIR && fs.existsSync(path.join(notesDir, d, 'note.md')))

  it("an edit refused by the deletion itself ('lost'): the note comes back in its place, whole, no copy (F3, C2-P1)", async () => {
    await refusedByTheDeletion()
    await cycles(4)
    expect(await server(ANCHOR)).toBe(disk(ANCHOR))
    expect(await server(S1)).toBe(ONE)
    expect(await server(S2)).toBe('second, edited here\n')
    expect(copies()).toEqual([])
    expect(state().ops).toEqual({})
  })

  it("…also with no base left for any of its files ('lost' and unknown, review F3-3): it comes back, nothing deleted, no copy", async () => {
    await refusedByTheDeletion()
    const st = state()
    for (const rel of Object.keys(st.bases)) if (rel.startsWith(`${DIR}/`)) delete st.bases[rel]
    fs.writeFileSync(statePath(), JSON.stringify(st))
    fs.rmSync(`${statePath()}.bak`, { force: true })
    fs.rmSync(path.join(process.env.APPDATA as string, 'noteflow', 'sync-bases'), { recursive: true, force: true }) // the shared bases too
    fs.rmSync(path.join(env.userData, 'cloud-base-content'), { recursive: true, force: true })
    await load()
    await cycles(4)
    expect(disk(S2)).toBe('second, edited here\n')
    expect(await server(S1)).toBe(ONE)
    expect(await server(S2)).toBe('second, edited here\n')
    expect(await server(ANCHOR)).toBe(disk(ANCHOR))
    expect(copies()).toEqual([])
    expect(state().ops).toEqual({})
  })

  it('a file it never had there (agent.md) goes up with the rest, nothing stays pending for ever', async () => {
    fs.writeFileSync(path.join(notesDir, DIR, 'agent.md'), 'report\n')
    await otherDeviceDeletes(DIR)
    await cycles(4)
    expect(await server(`${DIR}/agent.md`)).toBe('report\n')
    expect(await server(S1)).toBe(ONE)
    expect(state().ops).toEqual({})
  })

  it('an edit that crossed the deletion (a section written after note.md was deleted): the note comes back whole', async () => {
    await otherDeviceDeletes(DIR)
    await otherDevice(S1, `${ONE}crossed\n`) // its seq is above the tombstone's
    await cycles(4)
    expect(disk(S1)).toBe(`${ONE}crossed\n`)
    expect(await server(S1)).toBe(`${ONE}crossed\n`)
    expect(await server(S2)).toBe(TWO)
    expect(await server(ANCHOR)).toBe(disk(ANCHOR))
    expect(state().ops).toEqual({})
  })

  it('…also with a pending edit of another section here', async () => {
    save(S2, 'second, edited here\n')
    vi.clearAllTimers()
    await load()
    await otherDeviceDeletes(DIR)
    await otherDevice(S1, `${ONE}crossed\n`)
    await cycles(4)
    expect(await server(S1)).toBe(`${ONE}crossed\n`)
    expect(await server(S2)).toBe('second, edited here\n')
    expect(state().ops).toEqual({})
  })

  it('…even if it could not at first: the deletion stays pending until the edit is marked', async () => {
    beforeDelete = () => otherDevice(S1, `${ONE}crossed\n`)
    const rest = env.rest!
    let refused = 0
    env.rest = async (endpoint, opts) => {
      if (opts?.method === 'PATCH' && !(opts.body as { deleted?: boolean }).deleted && ++refused <= 2) return { status: 500, json: null }
      return rest(endpoint, opts)
    }
    await settled(deleteNote())
    expect((await rowOf(S1)).seq).toBeLessThan((await rowOf(ANCHOR)).seq)
    expect(Object.keys(state().ops)).toContain(DIR)
    await cloud.retrySyncJournal(notesDir)
    expect((await rowOf(S1)).seq).toBeGreaterThan((await rowOf(ANCHOR)).seq)
    expect(await server(S1)).toContain('crossed')
    expect(state().ops).toEqual({})
  })

  it('the device that deletes marks such an edit, so that the others can tell', async () => {
    // The hard case: it lands after this device has checked every row, yet
    // before note.md's tombstone in the order of seqs.
    beforeDelete = () => otherDevice(S1, `${ONE}crossed\n`)
    await deleteNote()
    expect(await server(ANCHOR)).toBeNull()
    expect(await server(S1)).toContain('crossed')
    expect((await rowOf(S1)).seq).toBeGreaterThan((await rowOf(ANCHOR)).seq)
  })

  it('with text here the server never had (no journal, older date): the note stays and goes up again, whole', async () => {
    await otherDeviceDeletes(DIR)
    fs.writeFileSync(path.join(notesDir, S1), `${ONE}written by another process\n`)
    await cycles(3)
    expect(disk(S1)).toContain('written by another process')
    expect(await server(S1)).toContain('written by another process')
    expect(await server(S2)).toBe(TWO)
    expect(await server(ANCHOR)).toBe(disk(ANCHOR))
    expect(state().ops).toEqual({})
  })

  it('exactly as the server knew it: deleted here and it does not come back', async () => {
    await otherDeviceDeletes(DIR)
    await cycles(2)
    expect(onDisk(DIR)).toBe(false)
    expect(await server(S1)).toBeNull()
  })

  it('exactly as the CLI of this PC uploaded it: deleted here too', async () => {
    const text = `${ONE}by the agent\n`
    fs.writeFileSync(path.join(notesDir, S1), text)
    await otherDevice(S1, text)
    fs.writeFileSync(cliStateFile('cli-cloud-state.json'), JSON.stringify({
      userId: 'user-1', bases: { [S1]: { seq: lastSeq, hash: hashForBase(S1, text) } },
    }))
    if (process.platform !== 'win32') return // elsewhere the CLI's settings dir is not the app's userData
    await otherDeviceDeletes(DIR)
    await cycles(2)
    expect(onDisk(DIR)).toBe(false)
    expect(await server(S1)).toBeNull()
  })

  it('deleting it here right after leaves nothing pending', async () => {
    fs.writeFileSync(path.join(notesDir, S1), `${ONE}here\n`)
    await otherDeviceDeletes(DIR)
    await cloud.pullNotes(notesDir)
    await settled(deleteNote())
    await cycles(2)
    expect(state().ops).toEqual({})
    expect(onDisk(DIR)).toBe(false)
  })
})

describe('the copy of cloud-sync-state.json', () => {
  it('a note it does not know yet, edited on both sides: nothing is lost', async () => {
    const st = state()
    for (const rel of [ANCHOR, S1, S2]) delete st.bases[rel]
    st.bases['other-z/note.md'] = { seq: 1, hash: 'h' } // it is not empty: just incomplete
    await otherDevice(S1, ONE.replace('a\n', 'a phone\n'))
    await otherDevice(ANCHOR, withUpdated(disk(ANCHOR), later(5000)))
    fs.writeFileSync(path.join(notesDir, S1), ONE.replace('e\n', 'e here\n'))
    fs.writeFileSync(path.join(notesDir, ANCHOR), withUpdated(disk(ANCHOR), later(2000)))
    fs.writeFileSync(`${statePath()}.bak`, JSON.stringify(st))
    fs.writeFileSync(statePath(), '{"ver')
    await load()
    await cycles(3)
    for (const text of [disk(S1), await server(S1)]) {
      expect(text).toContain('a phone')
      expect(text).toContain('e here')
    }
    expect(state().ops).toEqual({})
  })

  it('…also when the app dies before that first pull (the state file looks whole again)', async () => {
    const st = state()
    for (const rel of [ANCHOR, S1, S2]) delete st.bases[rel]
    st.bases['other-z/note.md'] = { seq: 1, hash: 'h' }
    await otherDevice(S1, ONE.replace('a\n', 'a phone\n'))
    await otherDevice(ANCHOR, withUpdated(disk(ANCHOR), later(5000)))
    fs.writeFileSync(`${statePath()}.bak`, JSON.stringify(st))
    fs.writeFileSync(statePath(), '{"ver')
    await load()
    fs.writeFileSync(path.join(notesDir, ANCHOR), withUpdated(disk(ANCHOR), later(2000)))
    save(S1, ONE.replace('e\n', 'e here\n')) // journaled: the state file is written
    vi.clearAllTimers()
    fs.rmSync(`${statePath()}.bak`, { force: true })
    await load()
    await cycles(3)
    expect(await server(S1)).toContain('a phone')
    expect(await server(S1)).toContain('e here')
  })

  it('a deletion it holds, carried out long ago, is not run again over the note another device put back', async () => {
    const st = state()
    fs.rmSync(path.join(notesDir, DIR), { recursive: true })
    st.ops = { [DIR]: { op: 'deleteDir', queuedAt: T, attempts: 0 } }
    fs.writeFileSync(`${statePath()}.bak`, JSON.stringify(st))
    fs.writeFileSync(statePath(), '{"ver')
    await load()
    await cycles(2)
    expect(await server(S1)).toBe(ONE)
    expect(disk(S1)).toBe(ONE)
  })
})

describe('a note encrypted here while another device edits it', () => {
  const enc = () => `---\nid: bbbb2222\ntitle: Plan\ncreated: '${T}'\nupdated: '${later(60_000)}'\nencryption:\n  ciphertext: LOCAL\n---\n`
  async function encrypt() {
    const text = enc()
    fs.writeFileSync(path.join(notesDir, ANCHOR), text)
    const texts = { [S1]: disk(S1), [S2]: disk(S2) }
    for (const rel of [S1, S2]) fs.rmSync(path.join(notesDir, rel))
    await Promise.all([S1, S2].map((rel) => cloud.scheduleDelete(rel, { [rel]: texts[rel] })))
    cloud.schedulePush(ANCHOR, text)
  }
  const others = () => fs.readdirSync(notesDir).filter((d) => d !== DIR)
  const allText = () => others().flatMap((d) => fs.readdirSync(path.join(notesDir, d)).map((f) => disk(`${d}/${f}`))).join('\n')

  it('nobody else touches it: the sections go once the encrypted note.md is up', async () => {
    await encrypt()
    expect(deletes).toEqual([])
    await cycles(3)
    expect(await server(ANCHOR)).toContain('LOCAL')
    expect([await server(S1), await server(S2)]).toEqual([null, null])
    expect(state().ops).toEqual({})
  })

  it('the plain sections go as soon as the encrypted note.md is confirmed, not at the next cycle', async () => {
    await encrypt()
    await vi.advanceTimersByTimeAsync(6000)
    await idle()
    expect(await server(ANCHOR)).toContain('LOCAL')
    expect([await server(S1), await server(S2)]).toEqual([null, null])
    expect(state().ops).toEqual({})
  })

  it('that deletion survives in the copy of the state: plain text must not stay up', async () => {
    await encrypt()
    const st = state()
    vi.clearAllTimers()
    fs.writeFileSync(`${statePath()}.bak`, JSON.stringify(st))
    fs.writeFileSync(statePath(), '{"ver')
    await load()
    await cycles(4)
    expect(await server(ANCHOR)).toContain('LOCAL')
    expect([await server(S1), await server(S2)]).toEqual([null, null])
  })

  it('the row of a kept edit that can’t be deleted yet does not make a copy at every drain', async () => {
    await otherDevice(S1, `${ONE}phone\n`)
    await otherDevice(ANCHOR, withUpdated(disk(ANCHOR), later(1000)))
    await encrypt()
    const rest = env.rest!
    let refuse = true
    env.rest = async (endpoint, opts) => {
      if (refuse && opts?.method === 'PATCH' && (opts.body as { deleted?: boolean }).deleted) {
        const row = [...rows.values()].find((r) => endpoint.includes(encodeURIComponent(r.path_key)))
        // Only against the row as it is now: one against an older seq matches nothing, as usual.
        if (row && endpoint.includes(`seq=eq.${row.seq}`) && (await nameOf(row)) === S1) return { status: 400, json: null }
      }
      return rest(endpoint, opts)
    }
    await cycles(4)
    await load() // not even after a restart
    await cycles(3)
    expect(others().length).toBe(1)
    refuse = false
    await cycles(2)
    expect(others().length).toBe(1)
    expect(await server(S1)).toBeNull()
    expect(state().ops).toEqual({})
  })

  it('a section edited there (its note.md only moved its date): encrypted here, and that edit is kept as a note', async () => {
    await otherDevice(S1, `${ONE}phone\n`)
    await otherDevice(ANCHOR, withUpdated(disk(ANCHOR), later(1000)))
    await encrypt()
    await cycles(5)
    expect(await server(ANCHOR)).toContain('LOCAL')
    expect([await server(S1), await server(S2)]).toEqual([null, null])
    expect(fs.readdirSync(path.join(notesDir, DIR))).toEqual(['note.md'])
    expect(allText()).toContain('phone')
    expect(others().length).toBe(1)
    // Said as what it is: a copy that is NOT encrypted.
    expect(cloud.getCloudSyncStatus().unencryptedCopies).toMatchObject({ count: 1, titles: [expect.stringContaining('unencrypted copy')] })
    expect(cloud.getCloudSyncStatus().conflictCopies).toBeUndefined()
    cloud.dismissConflictCopies()
    expect(cloud.getCloudSyncStatus().unencryptedCopies).toBeUndefined()
    expect(state().ops).toEqual({})
  })

  it('its note.md changed there too (renamed): the encryption still goes up over it, and the edit made there is kept apart, unencrypted (as on GitHub)', async () => {
    await otherDevice(S1, `${ONE}phone\n`)
    await otherDevice(ANCHOR, withUpdated(disk(ANCHOR), later(1000)).replace('title: Plan', 'title: Renamed'))
    await encrypt()
    await cycles(5)
    expect(await server(ANCHOR)).toContain('LOCAL')
    expect(disk(ANCHOR)).toContain('LOCAL')
    expect([await server(S1), await server(S2)]).toEqual([null, null])
    expect(fs.readdirSync(path.join(notesDir, DIR))).toEqual(['note.md'])
    expect(allText()).toContain('phone')
    expect(others().length).toBe(1)
    expect(cloud.getCloudSyncStatus().unencryptedCopies).toMatchObject({ count: 1, titles: [expect.stringContaining('unencrypted copy')] })
    expect(cloud.getCloudSyncStatus().conflictCopies).toBeUndefined()
    expect(state().ops).toEqual({})
  })

  it('a section created there meanwhile (listed by the note.md there): kept apart, unencrypted — never left in plain next to the ciphertext', async () => {
    const S3 = `${DIR}/s3.md`
    await otherDevice(S3, 'nota nueva\n')
    await otherDevice(ANCHOR, filesOf({ s1: ONE, s2: TWO, s3: 'nota nueva\n' }, later(1000))['note.md'])
    await encrypt()
    await cycles(6)
    expect(await server(ANCHOR)).toContain('LOCAL')
    expect([await server(S1), await server(S2), await server(S3)]).toEqual([null, null, null])
    expect(fs.readdirSync(path.join(notesDir, DIR))).toEqual(['note.md'])
    expect(allText()).toContain('nota nueva')
    expect(cloud.getCloudSyncStatus().unencryptedCopies).toMatchObject({ count: 1 })
    expect(state().ops).toEqual({})
  })

  // F5: such a section is read while the plain note.md there still lists it — before the encrypted one is
  // up, when any device may take it for a leftover of the encryption and delete it (the new phone does) —
  // and kept apart with its name.
  async function createdThere(): Promise<string> {
    const S3 = `${DIR}/s3.md`
    await otherDevice(S3, 'nota nueva\n')
    await otherDevice(ANCHOR, filesOf({ s1: ONE, s2: TWO, s3: 'nota nueva\n' }, later(1000))['note.md'])
    return S3
  }
  /** Another device deletes `rel` as soon as the encrypted note.md is on the server. */
  function deletedOnceEncrypted(rel: string) {
    const rest = env.rest!
    env.rest = async (endpoint, opts) => {
      const res = await rest(endpoint, opts)
      if (endpoint.startsWith('/rest/v1/rpc/cloud_upsert_file_v2') && (await server(ANCHOR))?.includes('LOCAL') && (await server(rel))) {
        put({ ...(await rowOf(rel)), deleted: true, content_ct: '', updated_at: new Date().toISOString() })
      }
      return res
    }
  }
  const copyAnchors = () => others().map((d) => disk(`${d}/note.md`)).join('\n')

  it('a section created there, the encryption going up over the note.md that lists it: kept apart with its name, though another device deletes it right after', async () => {
    const S3 = await createdThere()
    deletedOnceEncrypted(S3)
    await encrypt()
    await vi.advanceTimersByTimeAsync(6000) // its upload, before any pull
    await idle()
    await cycles(4)
    expect(await server(ANCHOR)).toContain('LOCAL')
    expect(await server(S3)).toBeNull()
    expect(allText()).toContain('nota nueva')
    expect(copyAnchors()).toMatch(/^\s+name: S3$/m)
    expect(cloud.getCloudSyncStatus().unencryptedCopies).toMatchObject({ count: 1 })
    expect(state().ops).toEqual({})
  })

  it('…and with a pull before that upload (it goes up over the note.md that pull brought): the same', async () => {
    const S3 = await createdThere()
    deletedOnceEncrypted(S3)
    await encrypt()
    await cycles(5) // the pull first
    expect(await server(ANCHOR)).toContain('LOCAL')
    expect(await server(S3)).toBeNull()
    expect(allText()).toContain('nota nueva')
    expect(copyAnchors()).toMatch(/^\s+name: S3$/m)
    expect(cloud.getCloudSyncStatus().unencryptedCopies).toMatchObject({ count: 1 })
    expect(state().ops).toEqual({})
  })
})
