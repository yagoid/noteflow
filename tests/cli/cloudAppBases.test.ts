// The desktop app's Cloud base as the base of a CLI merge (cli/noteflow.js,
// adoptAppCloudBases) — the Cloud twin of githubAppBases.test.ts. The app and
// the CLI keep separate bases over the same notes dir: after the app pulled a
// version the server has already moved on from, the CLI merged it against its
// OLDER base (⚠️ blocks, duplicated lines, re-uploaded) with no local change in
// it. Danger the other way: the app may be BEHIND the CLI.
//
// The real engine and crypto against the in-memory server of
// cloudThreeWayPull.test.ts; HOME, APPDATA / XDG, the notes dir and the app's
// userData are throwaway, `fetch` is mocked: nothing touches the real Cloud.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serializeNoteFolder, NOTE_MD, type DiskNote } from '../../electron/noteFormat'
import { serializeSyncState, emptySyncState, type SyncState, type CloudBase } from '../../electron/syncState'
import { hashForBase } from '../../electron/cloudSyncLogic'

const require = createRequire(import.meta.url)
const CLI_PATH = require.resolve('../../cli/noteflow.js')

const USER = 'user-1'
const DIR = 'noteflow-abc12345'
const ANCHOR = `${DIR}/${NOTE_MD}`
const S1 = `${DIR}/s1.md`
const S2 = `${DIR}/s2.md`
const S3 = `${DIR}/s3.md`
const AGENT = `${DIR}/agent.md`
const at = (h: number) => `2026-11-20T${String(h).padStart(2, '0')}:00:00.000Z`

type Row = {
  path_key: string; path_ct: string; content_ct: string; key_ct: string
  updated_at: string; deleted: boolean; seq: number
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cli = any

/** public.files of ONE user + the RPCs, as PostgREST would answer them. */
class Server {
  rows = new Map<string, Row>()
  seq = 0
  v2Missing = false
  v1Missing = false
  failUploads = false
  offline = false
  calls: string[] = []
  versions: Array<Row & { id: number; reason: string; size: number; created_at: string }> = []
  snapshots = 0
  /** Runs once a plain (forced) upload has been written. */
  onPlain: (() => void) | null = null
  v2BaseSeqs: Array<number | null> = []
  constructor(private cli: Cli, readonly dek: Uint8Array) {}

  private write(r: Omit<Row, 'seq'>): number {
    const seq = ++this.seq
    this.rows.set(r.path_key, { ...r, seq })
    return seq
  }

  /** A write of another device (the "PC"): straight into the table. */
  async put(noteKey: Uint8Array, relPath: string, content: string, updatedAt: string) {
    const row = await this.cli.buildFileUpsertRow(this.dek, noteKey, relPath, content, updatedAt)
    return this.write(row)
  }

  /** The tombstone PATCH of a section delete on another device (updated_at = deletion time). */
  async tombstone(relPath: string, at: string) {
    const key = await this.cli.derivePathKeyHmac(this.dek, relPath)
    const row = this.rows.get(key)
    if (row) this.write({ ...row, deleted: true, content_ct: '', updated_at: at })
  }

  async relPath(row: Row): Promise<string> {
    return this.cli.decryptContent(await this.cli.unwrapKey(row.key_ct, this.dek), row.path_ct)
  }

  async seqOf(relPath: string): Promise<number | undefined> {
    return this.rows.get(await this.cli.derivePathKeyHmac(this.dek, relPath))?.seq
  }

  async content(relPath: string): Promise<string | null | undefined> {
    const key = await this.cli.derivePathKeyHmac(this.dek, relPath)
    const row = this.rows.get(key)
    if (!row) return undefined
    if (row.deleted) return null
    const noteKey = await this.cli.unwrapKey(row.key_ct, this.dek)
    return this.cli.decryptContent(noteKey, row.content_ct)
  }

  private newest(keys: Array<string | null>): number {
    let max = -Infinity
    for (const k of keys) {
      const row = k ? this.rows.get(k) : undefined
      if (row) max = Math.max(max, Date.parse(row.updated_at))
    }
    return max
  }

  async handle(url: string, init: { method?: string; body?: string } = {}): Promise<{ status: number; json: unknown }> {
    const u = new URL(url)
    const method = init.method || 'GET'
    const body = init.body ? JSON.parse(init.body) : undefined
    const p = u.pathname
    if (p === '/auth/v1/token') return { status: 200, json: { access_token: 'at', refresh_token: 'rt2' } }
    if (p === '/rest/v1/user_keys') return { status: 200, json: [{ mode: 'managed' }] }
    if (p === '/functions/v1/cloud-keys/unlock') return { status: 200, json: { dek: Buffer.from(this.dek).toString('base64url') } }
    if (p === '/rest/v1/rpc/cloud_upsert_file_v2') {
      this.calls.push(`v2 ${body.p_path_key}`)
      if (this.v2Missing) return { status: 404, json: { code: 'PGRST202' } }
      if (this.failUploads) return { status: 400, json: null }
      this.v2BaseSeqs.push(body.p_base_seq)
      const row = this.rows.get(body.p_path_key)
      if (body.p_base_seq !== null) {
        if (row && row.seq !== body.p_base_seq) return { status: 200, json: null }
      } else if (this.newest([body.p_path_key, body.p_anchor_key]) > Date.parse(body.p_updated_at)) {
        return { status: 200, json: null }
      }
      return { status: 200, json: this.write(this.rowOf(body)) }
    }
    if (p === '/rest/v1/rpc/cloud_upsert_file') {
      this.calls.push(`v1 ${body.p_path_key}`)
      if (this.v1Missing) return { status: 404, json: { code: 'PGRST202' } }
      if (this.failUploads) return { status: 400, json: null }
      if (this.newest([body.p_path_key, body.p_anchor_key]) > Date.parse(body.p_updated_at)) return { status: 200, json: false }
      this.write(this.rowOf(body))
      return { status: 200, json: true }
    }
    if (p === '/rest/v1/file_versions') {
      const id = u.searchParams.get('id')
      return { status: 200, json: this.versions.filter((v) => !id || v.id === Number(id.slice(3))) }
    }
    if (p === '/rest/v1/rpc/cloud_snapshot_file') {
      this.snapshots++
      return { status: 200, json: true }
    }
    if (p === '/rest/v1/files' && method === 'POST') {
      this.calls.push(`plain ${body.path_key}`)
      if (this.failUploads) return { status: 400, json: null }
      const { user_id: _u, ...row } = body
      this.write(row)
      this.onPlain?.()
      return { status: 201, json: null }
    }
    if (p === '/rest/v1/files' && method === 'PATCH') {
      for (const key of this.pathKeysOf(u)) {
        const row = this.rows.get(key)
        if (row) this.write({ ...row, ...body })
      }
      return { status: 204, json: null }
    }
    if (p === '/rest/v1/files' && method === 'GET') {
      const keyFilter = u.searchParams.get('path_key')
      let rows = [...this.rows.values()]
      if (keyFilter) {
        const keys = new Set(this.pathKeysOf(u))
        rows = rows.filter((r) => keys.has(r.path_key))
      } else {
        const after = Number((u.searchParams.get('seq') || 'gt.0').slice(3))
        rows = rows.filter((r) => r.seq > after)
        if (u.searchParams.get('deleted') === 'eq.false') rows = rows.filter((r) => !r.deleted)
        rows.sort((a, b) => a.seq - b.seq)
        rows = rows.slice(0, Number(u.searchParams.get('limit') || 1000))
      }
      return { status: 200, json: rows.map((r) => ({ ...r })) }
    }
    return { status: 404, json: { message: `unexpected ${method} ${p}` } }
  }

  private rowOf(body: Record<string, unknown>): Omit<Row, 'seq'> {
    return {
      path_key: body.p_path_key as string, path_ct: body.p_path_ct as string, content_ct: body.p_content_ct as string,
      key_ct: body.p_key_ct as string, updated_at: new Date(body.p_updated_at as string).toISOString(), deleted: false,
    }
  }

  private pathKeysOf(u: URL): string[] {
    const v = u.searchParams.get('path_key') || ''
    if (v.startsWith('eq.')) return [v.slice(3)]
    if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map((k) => k.replace(/^"|"$/g, ''))
    return []
  }
}

let tmp: string
let notesDir: string
let configDir: string
let cli: Cli
let server: Server
let noteKey: Uint8Array
let logs: string[]
let appBases: Record<string, CloudBase>
const savedEnv = { ...process.env }
const savedFetch = globalThis.fetch

const cliSettingsPath = () => path.join(configDir, 'noteflow', 'settings.json')
const appSettingsPath = () => cli.desktopSettingsCandidates(process.platform, process.env, os.homedir())[0] as string
const appStatePath = () => path.join(path.dirname(appSettingsPath()), 'cloud-sync-state.json')
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const readJson = (p: string): any => JSON.parse(fs.readFileSync(p, 'utf-8'))
const cliCloud = () => readJson(cliSettingsPath()).cliCloud
/** Edits a settings.json (on Windows the app's IS the CLI's). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function patchJson(p: string, patch: (s: any) => void) {
  const s = fs.existsSync(p) ? readJson(p) : {}
  patch(s)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify(s))
}

function note(updated: string, sections: Record<string, string>, extra?: Partial<DiskNote>): DiskNote {
  return {
    id: 'abc12345', title: 'NOTEFLOW', tags: [], created: at(0), updated,
    sections: Object.entries(sections).map(([id, content]) => ({ id, name: id.toUpperCase(), content })),
    ...extra,
  }
}
const filesOf = (n: DiskNote) => serializeNoteFolder(n, { preserveUpdated: true }).files
const readLocal = (rel: string) => fs.readFileSync(path.join(notesDir, rel), 'utf-8')
const writeLocal = (rel: string, content: string) => fs.writeFileSync(path.join(notesDir, rel), content)
const existsLocal = (rel: string) => fs.existsSync(path.join(notesDir, rel))
const otherDirs = () => fs.readdirSync(notesDir).filter((d) => d !== DIR && fs.statSync(path.join(notesDir, d)).isDirectory())

/** The phone saves a version of the note: what changed, sections first. */
async function phone(n: DiskNote) {
  const files = filesOf(n)
  for (const name of [...Object.keys(files).filter((f) => f !== NOTE_MD), NOTE_MD]) {
    if ((await server.content(`${DIR}/${name}`)) !== files[name]) await server.put(noteKey, `${DIR}/${name}`, files[name], n.updated)
  }
}
function writeAppState(patch: Partial<SyncState> = {}) {
  fs.writeFileSync(appStatePath(), serializeSyncState({ ...emptySyncState(), bases: appBases, ...patch }))
}
/** The app's pull: the server's note on disk, then its bases. */
async function appPull() {
  fs.mkdirSync(path.join(notesDir, DIR), { recursive: true })
  for (const row of server.rows.values()) {
    const rel = await server.relPath(row)
    if (row.deleted) {
      delete appBases[rel]
      fs.rmSync(path.join(notesDir, rel), { force: true })
      continue
    }
    const content = (await server.content(rel)) as string
    writeLocal(rel, content)
    appBases[rel] = { seq: row.seq, hash: hashForBase(rel, content) }
  }
  writeAppState()
}
/** The app uploads the files as they are on disk (base recorded when they land). */
async function appUpload(...rels: string[]) {
  for (const rel of rels) {
    const seq = await server.put(noteKey, rel, readLocal(rel), at(2))
    appBases[rel] = { seq, hash: hashForBase(rel, readLocal(rel)) }
  }
  writeAppState()
}
const uploads = () => server.calls.length

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-cloudapp-'))
  notesDir = path.join(tmp, 'notes')
  configDir = path.join(tmp, 'config')
  const home = path.join(tmp, 'home')
  for (const d of [notesDir, home, path.join(configDir, 'noteflow')]) fs.mkdirSync(d, { recursive: true })
  process.env.APPDATA = configDir
  process.env.XDG_CONFIG_HOME = configDir
  process.env.HOME = home
  process.env.USERPROFILE = home
  process.env.NOTEFLOW_NOTES_DIR = notesDir
  delete process.env.NOTEFLOW_CLOUD_PASSPHRASE
  fs.writeFileSync(cliSettingsPath(), JSON.stringify({
    language: 'en',
    cliAccount: { email: 'me@example.com', userId: USER, refreshToken: Buffer.from('rt').toString('base64') },
    cliCloud: { enabled: true, userId: USER },
  }))
  delete require.cache[CLI_PATH]
  cli = require(CLI_PATH)
  expect(cli.NOTES_DIR).toBe(notesDir)
  expect(cli.SETTINGS_PATH.startsWith(tmp)).toBe(true)
  expect(appSettingsPath().startsWith(tmp)).toBe(true)
  patchJson(appSettingsPath(), (s) => {
    s.account = { userId: USER, email: 'me@example.com' }
    s.cloudSync = { enabled: true, userId: USER, pullSeq: 1, lastSync: at(1), basesBootstrapped: true }
    s.syncOrigin = { cloud: { userId: USER, notesDir } }
  })
  const dek = cli.generateDek()
  noteKey = cli.generateNoteKey()
  server = new Server(cli, dek)
  appBases = {}
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    const res = await server.handle(String(url), init)
    return { status: res.status, json: async () => res.json }
  }) as unknown as typeof fetch
  logs = []
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')) })
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')) })
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
})

afterEach(() => {
  vi.restoreAllMocks()
  globalThis.fetch = savedFetch
  process.env = { ...savedEnv }
  delete require.cache[CLI_PATH]
  fs.rmSync(tmp, { recursive: true, force: true })
})

const LR = '- [ ] Dividers 🤖lr5xq:queued\n- [ ] Imagenes 🤖gyd8a:queued\n- [ ] Sticky'
const CASES: Record<string, { base: string; local: string; remote: string }> = {
  'Errors: duplicated lines': {
    base: '- [ ] A',
    local: '- [ ] A\n- [ ] B\n- [ ] C',
    remote: '- [ ] A\n- [ ] B 🤖8t6fq:queued\n- [ ] C largo 🤖1785a:queued',
  },
  'Improvements: base without the last two tasks': {
    base: '- [ ] Dividers\n- [ ] Imagenes\n- [ ] Sticky',
    local: `${LR}\n- [ ] Diagramas\n- [ ] Tokens cuando dice eso, ha sido eso`,
    remote: `${LR}\n- [ ] Diagramas 🤖0p2vh:queued\n- [ ] Tokens cuando dice eso, significa eso a precio oficial`,
  },
  'Improvements: base half way through "Tokens cuando"': {
    base: '- [ ] Dividers\n- [ ] Imagenes\n- [ ] Sticky\n- [ ] Tokens cuando',
    local: `${LR}\n- [ ] Diagramas\n- [ ] Tokens cuando dice eso, ha sido eso`,
    remote: `${LR}\n- [ ] Diagramas 🤖0p2vh:queued\n- [ ] Tokens cuando dice eso, significa eso a precio oficial`,
  },
}
const ERR = CASES['Errors: duplicated lines']

/** CLI (and app) synced at `a`; the phone saved `b`, the app pulled it; the phone saved `c`. */
async function staleCliBase(a: string, b: string, c: string) {
  await phone(note(at(1), { s1: a, s2: 'same' }))
  await appPull()
  await cli.cloudPullNow()
  await phone(note(at(2), { s1: b, s2: 'same' }, { tags: ['b'] }))
  await appPull()
  await phone(note(at(3), { s1: c, s2: 'same' }, { tags: ['c'] }))
  server.calls = []
  logs = []
}
const errMerge = () => cli.mergeSectionText(ERR.base, ERR.local, ERR.remote).content as string

describe('the app pulled a version the CLI never saw, the server moved on', () => {
  for (const [name, t] of Object.entries(CASES)) {
    it(`${name}: a false conflict against the CLI's own base`, () => {
      expect(cli.mergeSectionText(t.base, t.local, t.remote).content).not.toBe(t.remote)
    })

    it(`${name}: pull takes the server's version and uploads nothing`, async () => {
      await staleCliBase(t.base, t.local, t.remote)
      const appState = fs.readFileSync(appStatePath(), 'utf-8')
      const res = await cli.cloudPullNow()
      expect(res).toMatchObject({ errors: 0, uploaded: 0 })
      expect(readLocal(S1)).toBe(t.remote)
      expect(readLocal(ANCHOR)).toBe(await server.content(ANCHOR))
      expect(uploads()).toBe(0)
      expect(cli.cliCloudBasesSnapshot()[S1]).toEqual({ seq: await server.seqOf(S1), hash: hashForBase(S1, t.remote) })
      expect(fs.readFileSync(appStatePath(), 'utf-8')).toBe(appState) // read only
      expect(logs.some((l) => l.includes('onflict'))).toBe(false)
      expect(await cli.cloudPullNow()).toMatchObject({ pulled: 0, uploaded: 0 })
    })

    it(`${name}: push (stale against the old base) and then pull`, async () => {
      await staleCliBase(t.base, t.local, t.remote)
      await cli.cmdCloudPush()
      expect(cliCloud().pendingUpserts).toBeUndefined()
      expect(await server.content(S1)).toBe(t.remote)
      await cli.cloudPullNow()
      expect(readLocal(S1)).toBe(t.remote)
      expect(readLocal(ANCHOR)).toBe(await server.content(ANCHOR))
      expect(cliCloud().heldUpserts).toBeUndefined()
      await cli.cmdCloudPush()
      expect(await server.content(S1)).toBe(t.remote)
      expect(uploads()).toBe(0)
    })

    it(`${name}: a command that edited ANOTHER section goes stale on note.md, the pull keeps both`, async () => {
      await staleCliBase(t.base, t.local, t.remote)
      for (const [f, c] of Object.entries(filesOf(note(at(4), { s1: t.local, s2: 'edited here' }, { tags: ['b'] })))) writeLocal(`${DIR}/${f}`, c)
      await cli.syncPushNoteFiles(DIR, [NOTE_MD, 's2.md'])
      expect(readLocal(S1)).toBe(t.remote)
      expect(await server.content(S1)).toBe(t.remote)
      expect(await server.content(S2)).toBe('edited here')
      expect(readLocal(ANCHOR)).toBe(await server.content(ANCHOR))
    })

    it(`${name}: touch of a note with another section edited by hand`, async () => {
      await staleCliBase(t.base, t.local, t.remote)
      writeLocal(S2, 'edited here')
      await cli.cmdTouch('NOTEFLOW')
      await cli.cloudPullNow()
      expect(readLocal(S1)).toBe(t.remote)
      expect(await server.content(S1)).toBe(t.remote)
      expect(await server.content(S2)).toBe('edited here')
    })
  }

  it('round after round: pull, push and commands all keep adopting', async () => {
    let cur = '- [ ] A'
    let s2 = 'same'
    await phone(note(at(1), { s1: cur, s2 }))
    await appPull()
    await cli.cloudPullNow()
    for (const [i, how] of ['pull', 'push', 'command', 'push', 'pull', 'command', 'pull', 'pull'].entries()) {
      const r1 = `${cur}\n- [ ] B${i}\n- [ ] C${i}`
      const r2 = `${cur}\n- [ ] B${i} 🤖8t6f${i}:queued\n- [ ] C${i} texto largo 🤖1785${i}:queued`
      const t = (m: number) => `2026-11-21T${String(i).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`
      await phone(note(t(1), { s1: r1, s2 }))
      await appPull()
      await phone(note(t(2), { s1: r2, s2 }))
      if (how === 'command') {
        s2 = `edited ${i}`
        for (const [f, c] of Object.entries(filesOf(note(t(3), { s1: r1, s2 })))) writeLocal(`${DIR}/${f}`, c)
        await cli.syncPushNoteFiles(DIR, [NOTE_MD, 's2.md'])
      } else if (how === 'push') await cli.cmdCloudPush()
      await cli.cloudPullNow()
      expect([i, how, readLocal(S1), await server.content(S1)]).toEqual([i, how, r2, r2])
      expect(await server.content(S2)).toBe(s2)
      await appPull()
      if (i % 2) await cli.cmdCloudPush()
      cur = r2
    }
  }, 20_000)

  it('agent.md too', async () => {
    await phone(note(at(1), { s1: 'a' }))
    await server.put(noteKey, AGENT, 'x: one', at(1))
    await appPull()
    await cli.cloudPullNow()
    await server.put(noteKey, AGENT, 'x: two', at(2))
    await appPull()
    await server.put(noteKey, AGENT, 'x: three', at(3))
    server.calls = []
    await cli.cloudPullNow()
    expect(readLocal(AGENT)).toBe('x: three')
    expect(uploads()).toBe(0)
  })

  const encrypted = (updated: string, body: string) =>
    filesOf(note(updated, {}))[NOTE_MD].replace(/^title:/m, `encryption: "${body}"\ntitle:`)
  it('an encrypted note (not mergeable): the server wins with no conflict copy', async () => {
    await server.put(noteKey, ANCHOR, encrypted(at(1), 'one'), at(1))
    await appPull()
    await cli.cloudPullNow()
    await server.put(noteKey, ANCHOR, encrypted(at(2), 'two'), at(2))
    await appPull()
    await server.put(noteKey, ANCHOR, encrypted(at(3), 'three'), at(3))
    await cli.cloudPullNow()
    expect(readLocal(ANCHOR)).toContain('three')
    expect(otherDirs()).toEqual([])
  })

  it('an encrypted note with any other change here: as before (whole copy)', async () => {
    await server.put(noteKey, ANCHOR, encrypted(at(1), 'one'), at(1))
    await server.put(noteKey, AGENT, 'a', at(1))
    await appPull()
    await cli.cloudPullNow()
    await server.put(noteKey, ANCHOR, encrypted(at(2), 'two'), at(2))
    await appPull()
    writeLocal(AGENT, 'edited here')
    await server.put(noteKey, ANCHOR, encrypted(at(3), 'three'), at(3))
    await cli.cloudPullNow()
    expect(otherDirs().length).toBe(1)
  })
})

describe('a local change is never discarded', () => {
  it('the local file is not the app’s version → merged and uploaded', async () => {
    await staleCliBase('one\ntwo\nthree', 'one\ntwo\nTHREE', 'ONE\ntwo\nTHREE')
    writeLocal(S1, 'one\ntwo\nTHREE\nmine')
    await cli.cloudPullNow()
    expect(readLocal(S1)).toContain('mine')
    expect(await server.content(S1)).toBe(readLocal(S1))
  })

  it('note.md and a section adopted, another edited outside, another new on the server', async () => {
    await staleCliBase(ERR.base, ERR.local, ERR.remote)
    writeLocal(S2, 'edited outside')
    await phone(note(at(4), { s1: ERR.remote, s2: 'same', s3: 'new' }, { tags: ['c', 'd'] }))
    await cli.cloudPullNow()
    expect(readLocal(S1)).toBe(ERR.remote)
    expect(readLocal(S2)).toBe('edited outside')
    await cli.cmdCloudPush()
    expect(await server.content(S2)).toBe('edited outside')
    expect(readLocal(S3)).toBe('new')
    for (const f of ['s1.md', 's2.md', 's3.md']) expect(readLocal(ANCHOR)).toContain(f)
    expect(readLocal(ANCHOR)).toBe(await server.content(ANCHOR))
  })

  // The CLI uploaded B, the app is still at A, the file goes back to A, the server → C.
  async function reverted() {
    await phone(note(at(1), { s1: 'x\nA\ny\nz' }))
    await appPull()
    await cli.cloudPullNow()
    writeLocal(S1, 'x\nB\ny\nz')
    await cli.syncPushNoteFiles(DIR, [NOTE_MD, 's1.md']) // the app not told
    expect(await server.content(S1)).toBe('x\nB\ny\nz')
    writeLocal(S1, 'x\nA\ny\nz')
    await server.put(noteKey, S1, 'x\nB\ny\nC', at(3))
  }
  for (const how of ['pull', 'push'] as const) {
    it(`the app is behind this CLI: a revert to its version survives a ${how}`, async () => {
      await reverted()
      if (how === 'push') await cli.cmdCloudPush()
      await cli.cloudPullNow()
      expect(readLocal(S1)).toBe('x\nA\ny\nC')
      expect(await server.content(S1)).toBe('x\nA\ny\nC')
    })
  }

  it('the app behind a version this CLI PULLED: the same', async () => {
    await phone(note(at(1), { s1: 'x\nA\ny\nz' }))
    await appPull()
    await cli.cloudPullNow()
    await server.put(noteKey, S1, 'x\nB\ny\nz', at(2))
    await cli.cloudPullNow()
    writeLocal(S1, 'x\nA\ny\nz')
    await server.put(noteKey, S1, 'x\nB\ny\nC', at(3))
    await cli.cloudPullNow()
    expect(readLocal(S1)).toBe('x\nA\ny\nC')
  })

  it('a pull killed before its bases were saved: a revert to the app’s version is not lost', async () => {
    await staleCliBase('x\nO\ny\nz', 'x\nA\ny\nz', 'x\nB\ny\nz')
    const before = readJson(cli.CLOUD_BASES_PATH)
    const settings = fs.readFileSync(cliSettingsPath(), 'utf-8')
    // Killed right after the merge wrote: the bases and the cursor of before, with the floors.
    let floors: Record<string, number> | undefined
    const write = fs.writeFileSync
    const spy = vi.spyOn(fs, 'writeFileSync').mockImplementation(((p: fs.PathOrFileDescriptor, d: string, o?: fs.WriteFileOptions) => {
      if (String(p).includes('cli-cloud-state.json')) floors = floors ?? JSON.parse(d).floors
      return write(p, d, o)
    }) as typeof fs.writeFileSync)
    await cli.cloudPullNow()
    spy.mockRestore()
    expect(readLocal(S1)).toBe('x\nB\ny\nz')
    expect(floors?.[S1]).toBe(await server.seqOf(S1))
    fs.writeFileSync(cli.CLOUD_BASES_PATH, JSON.stringify({ ...before, floors }))
    fs.writeFileSync(cliSettingsPath(), settings)
    delete require.cache[CLI_PATH]
    cli = require(CLI_PATH)
    writeLocal(S1, 'x\nA\ny\nz') // the revert
    await cli.cloudPullNow()
    expect(readLocal(S1)).toBe(cli.mergeSectionText('x\nO\ny\nz', 'x\nA\ny\nz', 'x\nB\ny\nz', cli.conflictMarkerLabels()).content)
    expect(readJson(cli.CLOUD_BASES_PATH).floors).toBeUndefined() // reached by its base
  })

  it('a command that writes the app’s version on purpose uploads it', async () => {
    await staleCliBase('a', 'b', 'c')
    writeLocal(S1, 'b')
    fs.utimesSync(path.join(notesDir, S1), new Date(), new Date(Date.now() + 60_000)) // edited by hand, after note.md
    await cli.cmdTouch('NOTEFLOW')
    await cli.cloudPullNow()
    expect(readLocal(S1)).toContain('c')
    expect(await server.content(S1)).toBe(readLocal(S1))
  })

  it('a section listed only here and never synced by the CLI stays listed', async () => {
    await phone(note(at(1), { s1: 'a' }))
    await appPull()
    await cli.cloudPullNow()
    // The app uploads a note.md listing s3 (its section still on the way); the phone drops it.
    for (const [f, c] of Object.entries(filesOf(note(at(2), { s1: 'a', s3: 'mine' })))) writeLocal(`${DIR}/${f}`, c)
    await appUpload(ANCHOR)
    await phone(note(at(3), { s1: 'a' }, { tags: ['p'] }))
    await cli.cloudPullNow()
    expect(readLocal(S3)).toBe('mine')
    expect(readLocal(ANCHOR)).toContain('s3.md')
  })
})

describe('a forced upload (a note kept over a tombstone) whose base was not saved', () => {
  const O = 'x\nO\ny\nz', A = 'x\nA\ny\nz', C = 'x\nB\ny\nC'
  /** Base O here, the app at A, B pending here, the note deleted on the phone. */
  async function aboutToResurrect() {
    await phone(note(at(1), { s1: O }))
    await appPull()
    await cli.cloudPullNow()
    await server.put(noteKey, S1, A, at(2))
    await appPull()
    writeLocal(S1, 'x\nB\ny\nz')
    patchJson(cliSettingsPath(), (s) => { s.cliCloud.pendingUpserts = [S1] })
    for (const rel of [S1, ANCHOR]) await server.tombstone(rel, at(3))
  }
  function restart() {
    delete require.cache[CLI_PATH]
    cli = require(CLI_PATH)
  }
  function failStateWrites() {
    const write = fs.writeFileSync
    return vi.spyOn(fs, 'writeFileSync').mockImplementation(((p: fs.PathOrFileDescriptor, d: string, o?: fs.WriteFileOptions) => {
      if (String(p).includes('cli-cloud-state.json') && server.calls.some((c) => c.startsWith('plain'))) throw new Error('disk full')
      return write(p, d, o)
    }) as typeof fs.writeFileSync)
  }
  async function flushFails() {
    await aboutToResurrect()
    const spy = failStateWrites()
    await cli.cloudPullNow()
    spy.mockRestore()
    expect(await server.content(S1)).toBe('x\nB\ny\nz')
    expect(cli.readDesktopCloudState(USER).bases[S1].seq).toBeGreaterThan(readJson(cli.CLOUD_BASES_PATH).bases[S1].seq)
    restart()
  }

  it('flush failed: stays pending, not forced; a revert to the app’s version is not lost', async () => {
    await flushFails()
    expect(cliCloud().pendingUpserts.sort()).toEqual([ANCHOR, S1])
    expect(cliCloud().forceUpserts).toBeUndefined()
    writeLocal(S1, A)
    await server.put(noteKey, S1, C, at(5))
    await cli.cloudPullNow()
    expect(readLocal(S1)).toContain('A')
    expect(readLocal(S1)).toContain('C')
  })

  for (const first of ['pull', 'push'] as const) {
    it(`flush failed: no loop — a ${first} next, then nothing left to upload`, async () => {
      await flushFails()
      server.calls = []
      if (first === 'push') await cli.cmdCloudPush()
      await cli.cloudPullNow()
      expect(cliCloud().pendingUpserts).toBeUndefined()
      expect(readLocal(S1)).toBe('x\nB\ny\nz')
      expect(server.calls.some((c) => c.startsWith('plain'))).toBe(false)
      server.calls = []
      await cli.cmdCloudPush()
      expect(await cli.cloudPullNow()).toMatchObject({ pulled: 0, errors: 0, uploaded: 0 })
      expect(uploads()).toBe(0)
    })
  }

  it('flush failed: a push next does not overwrite a newer edit of the phone', async () => {
    await flushFails()
    await server.put(noteKey, S1, 'x\nB\ny\nphone', at(5))
    await cli.cmdCloudPush()
    expect(await server.content(S1)).toBe('x\nB\ny\nphone')
    await cli.cloudPullNow()
    expect(readLocal(S1)).toContain('phone')
    expect(readLocal(S1)).toContain('B')
  })

  it('killed between the forced upload and the flush: the revert is not lost', async () => {
    await aboutToResurrect()
    let settings = '', state = ''
    server.onPlain = () => {
      settings = fs.readFileSync(cliSettingsPath(), 'utf-8')
      state = fs.readFileSync(cli.CLOUD_BASES_PATH, 'utf-8')
    }
    await cli.cloudPullNow()
    expect(settings).not.toBe('')
    fs.writeFileSync(cliSettingsPath(), settings)
    fs.writeFileSync(cli.CLOUD_BASES_PATH, state)
    restart()
    expect(cliCloud().forceUpserts).toContain(S1)
    writeLocal(S1, A)
    await server.put(noteKey, S1, C, at(5))
    await cli.cloudPullNow()
    expect(readLocal(S1)).toContain('A')
  })
})

describe('history --restore over content a push held back', () => {
  async function heldThen(remote: string) {
    await staleCliBase('a', 'b', remote)
    await cli.cmdCloudPush()
    expect(cliCloud().heldUpserts[S1]).toBeDefined()
    const row = await cli.buildFileUpsertRow(server.dek, noteKey, S1, 'a', at(1))
    server.versions.push({ ...row, seq: 1, id: 7, reason: 'edit', size: 10, created_at: at(1), deleted: false })
    server.calls = []
  }
  const restore = () => cli.cmdHistory('NOTEFLOW', 'S1', { restore: '1' })

  it('the server holds that content: snapshot kept, restored', async () => {
    await heldThen('b')
    await restore()
    expect(server.snapshots).toBe(1)
    expect(readLocal(S1)).toBe('a')
  })

  it('the server moved on: stops, nothing written', async () => {
    await heldThen('c')
    await expect(restore()).rejects.toMatchObject({ exitCode: 1 })
    process.exitCode = undefined
    expect(logs.some((l) => l.includes("NoteFlow Cloud has a newer version of it — run 'noteflow pull' first"))).toBe(true)
    expect(server.snapshots).toBe(0)
    expect(readLocal(S1)).toBe('b')
    expect(await server.content(S1)).toBe('c')
    await cli.cloudPullNow() // what it asks for
    expect(readLocal(S1)).toBe('c')
  })
})

describe('not adopted: exactly the behaviour of before', () => {
  const blockers: Record<string, () => void> = {
    'another account in the app’s sync state': () => patchJson(appSettingsPath(), (s) => { s.cloudSync.userId = 'user-2' }),
    'another account signed in in the app': () => patchJson(appSettingsPath(), (s) => { s.account.userId = 'user-2' }),
    'the app signed out': () => patchJson(appSettingsPath(), (s) => { delete s.account }),
    'no owner in the app’s sync state': () => patchJson(appSettingsPath(), (s) => { delete s.cloudSync.userId }),
    'Cloud off in the app': () => patchJson(appSettingsPath(), (s) => { s.cloudSync.enabled = false }),
    'first pull of the app to do': () => patchJson(appSettingsPath(), (s) => { delete s.cloudSync.pullSeq }),
    'bases bootstrap of the app to do': () => patchJson(appSettingsPath(), (s) => { delete s.cloudSync.basesBootstrapped }),
    'bootstrap of this folder to do in the app': () => patchJson(appSettingsPath(), (s) => {
      s.cloudSync.basesBootstrapPending = { seenSeq: 1, lastSyncMs: 1, retryKeys: [], dirs: [DIR] }
    }),
    'this folder in the app’s retry set': () => patchJson(appSettingsPath(), (s) => {
      s.cloudSync.pullRetry = { k: { relPath: S2, attempts: 1 } }
    }),
    'the app’s origin is another notes dir': () => patchJson(appSettingsPath(), (s) => { s.syncOrigin.cloud.notesDir = path.join(tmp, 'other') }),
    'no origin recorded': () => patchJson(appSettingsPath(), (s) => { delete s.syncOrigin }),
    'state absent': () => fs.unlinkSync(appStatePath()),
    'state corrupt': () => fs.writeFileSync(appStatePath(), '{"version":1,"ops":{},"bas'),
    'state of another version': () => patchJson(appStatePath(), (s) => { s.version = 2 }),
    'the app’s upload of the file pending': () => writeAppState({ ops: { [S1]: { op: 'upsert', queuedAt: at(4), attempts: 0 } } }),
    'the app’s deletion of the folder pending': () => writeAppState({ ops: { [DIR]: { op: 'deleteDir', queuedAt: at(4), attempts: 0 } } }),
    'malformed base': () => patchJson(appStatePath(), (s) => { s.bases[S1].seq = 'x' }),
    'tombstone base': () => patchJson(appStatePath(), (s) => { s.bases[S1].hash = '' }),
    'unknown base': () => patchJson(appStatePath(), (s) => { s.bases[S1].hash = 'unknown' }),
    'pending upload here': () => patchJson(cliSettingsPath(), (s) => { s.cliCloud.pendingUpserts = [S1] }),
    'the app’s seq above the server’s (sequence reset)': () => patchJson(appStatePath(), (s) => { s.bases[S1].seq = 9999 }),
  }
  for (const [name, block] of Object.entries(blockers)) {
    it(name, async () => {
      await staleCliBase(ERR.base, ERR.local, ERR.remote)
      block()
      await cli.cloudPullNow()
      expect(readLocal(S1)).toBe(errMerge())
    })
  }

  it('forced upload pending here', async () => {
    await staleCliBase(ERR.base, ERR.local, ERR.remote)
    patchJson(cliSettingsPath(), (s) => { s.cliCloud.forceUpserts = [S1] })
    await cli.cloudPullNow()
    expect(readLocal(S1)).toBe(errMerge())
  })

  it('a push uploads (and keeps pending) what can’t be verified', async () => {
    await staleCliBase(ERR.base, ERR.local, ERR.remote)
    patchJson(appSettingsPath(), (s) => { s.cloudSync.userId = 'user-2' })
    await cli.cmdCloudPush()
    expect(cliCloud().pendingUpserts.sort()).toEqual([ANCHOR, S1])
    expect(cliCloud().heldUpserts).toBeUndefined()
  })
})

describe('deletions decide with the CLI’s own bases', () => {
  it('a section the app pulled and the phone deleted is kept, as before', async () => {
    await staleCliBase('a', 'b', 'c')
    await server.tombstone(S1, at(5))
    await cli.cloudPullNow()
    expect(readLocal(S1)).toBe('b')
    expect(readLocal(ANCHOR)).toContain('s1.md')
    expect(await server.content(S1)).toBe('b')
  })

  it('a section missing here with an adoptable note.md: note.md is judged with the CLI’s base', async () => {
    await staleCliBase('a', 'b', 'c')
    fs.unlinkSync(path.join(notesDir, S2))
    const o = {
      dir: DIR, local: { [ANCHOR]: readLocal(ANCHOR), [S1]: readLocal(S1) },
      remote: [
        { relPath: ANCHOR, seq: await server.seqOf(ANCHOR), content: await server.content(ANCHOR), updatedAtMs: 0 },
        { relPath: S1, seq: await server.seqOf(S1), content: 'c', updatedAtMs: 0 },
      ],
      bases: cli.cliCloudBasesSnapshot(), pending: new Set(), cliSeq: () => 0, app: cli.readDesktopCloudState(USER),
    }
    const res = cli.adoptAppCloudBases(o)
    expect(res[ANCHOR]).toEqual(o.bases[ANCHOR])
    expect(res[S1]).toEqual(appBases[S1])
    // Its tombstone in the batch: nothing left to judge.
    const tomb = { ...o, remote: [...o.remote, { relPath: S2, seq: 99, content: null, updatedAtMs: 0 }] }
    expect(cli.adoptAppCloudBases(tomb)[ANCHOR]).toEqual(appBases[ANCHOR])
  })

  it('a note deleted elsewhere after a push that held its files is kept, as the stale upload kept it', async () => {
    await staleCliBase('a', 'b', 'c')
    await cli.cmdCloudPush()
    expect(Object.keys(cliCloud().heldUpserts).sort()).toEqual([ANCHOR, S1])
    for (const rel of [S1, S2, ANCHOR]) await server.tombstone(rel, at(6))
    await cli.cloudPullNow()
    expect(readLocal(S1)).toBe('b')
    expect(await server.content(S1)).toBe('b')
    await cli.cloudPullNow()
    expect(cliCloud().heldUpserts).toBeUndefined()
  })

  it('…and one nothing was pushed of is deleted, as before', async () => {
    await staleCliBase('a', 'b', 'c')
    for (const rel of [S1, S2, ANCHOR]) await server.tombstone(rel, at(6))
    await cli.cloudPullNow()
    expect(existsLocal(ANCHOR)).toBe(false)
  })
})
