// `noteflow` × NoteFlow Cloud never deletes a version this disk did not hold,
// rebuilds lost bases by content, and a note kept over its tombstone can come
// back. Real CLI engine and crypto against an in-memory server.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serializeNoteFolder, NOTE_MD } from '../../electron/noteFormat'
import { deletableRow, tombstonedDirState, hashForBase } from '../../electron/cloudSyncLogic'

const require = createRequire(import.meta.url)
const CLI_PATH = require.resolve('../../cli/noteflow.js')

const USER = 'user-1'
const DIR = 'plan-abc12345'
const ANCHOR = `${DIR}/${NOTE_MD}`
const S1 = `${DIR}/s1.md`
const S2 = `${DIR}/s2.md`
const T0 = '2026-10-30T18:00:00.000Z'

type Row = { path_key: string; path_ct: string; content_ct: string; key_ct: string; updated_at: string; deleted: boolean; seq: number }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cli: any
let tmp: string
let notesDir: string
let configDir: string
let logs: string[]
let rows: Map<string, Row>
let seq: number
let dek: Uint8Array
let noteKey: Uint8Array
let failUpload: ((rel: string) => boolean) | null
/** Status of each conditional delete / listing, in order (missing = normal). */
let failDeletes: (n: number) => number | null
let failListing: boolean
/** Runs before the next conditional delete. */
let beforeDelete: null | (() => Promise<void>)
let deletes: string[]
const savedEnv = { ...process.env }
const savedFetch = globalThis.fetch

const put = (row: Omit<Row, 'seq'>) => rows.set(row.path_key, { ...row, seq: ++seq })
const keyOf = (rel: string) => cli.derivePathKeyHmac(dek, rel)
async function write(rel: string, content: string, updatedAt = new Date().toISOString()) {
  put(await cli.buildFileUpsertRow(dek, noteKey, rel, content, updatedAt))
}
async function nameOf(r: Pick<Row, 'key_ct' | 'path_ct'>): Promise<string> {
  return cli.decryptContent(await cli.unwrapKey(r.key_ct, dek), r.path_ct)
}
/** undefined = no row, null = tombstone. */
async function server(rel: string): Promise<string | null | undefined> {
  const row = rows.get(await keyOf(rel))
  if (!row) return undefined
  return row.deleted ? null : cli.decryptContent(await cli.unwrapKey(row.key_ct, dek), row.content_ct)
}
async function tombstoneAll() {
  for (const rel of [S1, S2, ANCHOR]) {
    const row = rows.get(await keyOf(rel))!
    put({ ...row, deleted: true, content_ct: '', updated_at: new Date().toISOString() })
  }
}
async function handle(url: string, init: { method?: string; body?: string } = {}): Promise<{ status: number; json: unknown }> {
  const u = new URL(url)
  const method = init.method || 'GET'
  const body = init.body ? JSON.parse(init.body) : undefined
  if (u.pathname === '/auth/v1/token') return { status: 200, json: { access_token: 'at', refresh_token: 'rt2' } }
  if (u.pathname === '/rest/v1/user_keys') return { status: 200, json: [{ mode: 'managed' }] }
  if (u.pathname === '/functions/v1/cloud-keys/unlock') return { status: 200, json: { dek: Buffer.from(dek).toString('base64url') } }
  const filter = u.searchParams.get('path_key') || ''
  const wanted = filter.startsWith('eq.') ? [filter.slice(3)] : filter.startsWith('in.(') ? filter.slice(4, -1).split(',').map((k) => k.replace(/^"|"$/g, '')) : null
  if (u.pathname === '/rest/v1/rpc/cloud_upsert_file_v2') {
    if (failUpload?.(await nameOf({ path_ct: body.p_path_ct, key_ct: body.p_key_ct }))) return { status: 400, json: null }
    const row = rows.get(body.p_path_key)
    if (body.p_base_seq !== null) {
      if (row && row.seq !== body.p_base_seq) return { status: 200, json: null }
    } else if ([row, rows.get(body.p_anchor_key)].some((r) => r && Date.parse(r.updated_at) > Date.parse(body.p_updated_at))) {
      return { status: 200, json: null }
    }
    put({ path_key: body.p_path_key, path_ct: body.p_path_ct, content_ct: body.p_content_ct, key_ct: body.p_key_ct, updated_at: body.p_updated_at, deleted: false })
    return { status: 200, json: seq }
  }
  if (u.pathname !== '/rest/v1/files') return { status: 404, json: null }
  if (method === 'POST') {
    const row = { ...body }
    delete row.user_id
    put(row)
    return { status: 201, json: null }
  }
  if (method === 'PATCH' || method === 'DELETE') {
    deletes.push(`${u.pathname}${u.search}`)
    const status = failDeletes(deletes.length)
    if (status !== null) return { status, json: null }
    const race = beforeDelete
    beforeDelete = null
    if (race) await race()
    const cond = u.searchParams.get('seq')
    const hit = (wanted ?? []).filter((k) => rows.has(k) && (!cond || rows.get(k)!.seq === Number(cond.slice(3))))
    for (const k of hit) put({ ...rows.get(k)!, ...body })
    return { status: 200, json: hit.map((k) => ({ path_key: k })) }
  }
  if (failListing && u.searchParams.get('deleted') === 'eq.false') return { status: 400, json: null }
  let out = [...rows.values()].sort((a, b) => a.seq - b.seq)
  if (wanted) out = out.filter((r) => wanted.includes(r.path_key))
  else {
    out = out.filter((r) => r.seq > Number((u.searchParams.get('seq') || 'gt.0').slice(3)))
    if (u.searchParams.get('deleted') === 'eq.false') out = out.filter((r) => !r.deleted)
  }
  return { status: 200, json: out }
}

const readLocal = (rel: string) => fs.readFileSync(path.join(notesDir, rel), 'utf-8')
const existsLocal = (rel: string) => fs.existsSync(path.join(notesDir, rel))
const settingsPath = () => path.join(configDir, 'noteflow', 'settings.json')
const cliCloud = () => JSON.parse(fs.readFileSync(settingsPath(), 'utf-8')).cliCloud
const withUpdated = (text: string, updated: string) => text.replace(/^updated:.*$/m, `updated: "${updated}"`)
const later = (ms: number) => new Date(Date.now() + ms).toISOString()
const load = () => { delete require.cache[CLI_PATH]; cli = require(CLI_PATH) }
async function run(...args: string[]) {
  load()
  const saved = [...process.argv]
  process.argv = [saved[0], CLI_PATH, ...args]
  logs = []
  try { await cli.main() } finally { process.argv = saved }
}
async function phone(rel: string, content: string) {
  await write(rel, content)
  await write(ANCHOR, withUpdated((await server(ANCHOR)) as string, later(1000)))
}

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-clicloud-loss-'))
  notesDir = path.join(tmp, 'notes')
  configDir = path.join(tmp, 'config')
  const home = path.join(tmp, 'home')
  for (const d of [notesDir, home, path.join(configDir, 'noteflow')]) fs.mkdirSync(d, { recursive: true })
  Object.assign(process.env, {
    APPDATA: configDir, XDG_CONFIG_HOME: configDir, HOME: home, USERPROFILE: home, NOTEFLOW_NOTES_DIR: notesDir, NOTEFLOW_NO_APP_CHECK: '1',
  })
  delete process.env.NOTEFLOW_CLOUD_PASSPHRASE
  fs.writeFileSync(settingsPath(), JSON.stringify({
    language: 'en',
    cliAccount: { email: 'me@example.com', userId: USER, refreshToken: Buffer.from('rt').toString('base64') },
    cliCloud: { enabled: true, userId: USER },
  }))
  load()
  expect(cli.NOTES_DIR).toBe(notesDir)
  dek = cli.generateDek()
  noteKey = cli.generateNoteKey()
  rows = new Map()
  seq = 0
  failUpload = null
  failDeletes = () => null
  failListing = false
  beforeDelete = null
  deletes = []
  logs = []
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    const res = await handle(String(url), init)
    return { status: res.status, json: async () => res.json }
  }) as unknown as typeof fetch
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')) })
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')) })
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  const files = serializeNoteFolder({
    id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0,
    sections: [{ id: 's1', name: 'Tasks', content: 'a\nb\nc\nd' }, { id: 's2', name: 'Notes', content: 'old' }],
  }, { preserveUpdated: true }).files
  for (const f of ['s1.md', 's2.md', NOTE_MD]) await write(`${DIR}/${f}`, files[f], T0)
  await run('pull')
  expect(readLocal(S2)).toBe('old')
})
afterEach(() => {
  vi.restoreAllMocks()
  globalThis.fetch = savedFetch
  process.env = { ...savedEnv }
  process.exitCode = undefined
  delete require.cache[CLI_PATH]
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('deletions are conditional on the version they were decided on', () => {
  it('`section delete` of a section edited on the phone deletes it nowhere, and the pull brings the edit', async () => {
    await phone(S2, 'old\nwritten on the phone')
    await run('section', 'delete', 'Plan', 'Notes', '--yes')
    expect(await server(S2)).toContain('written on the phone')
    expect(readLocal(ANCHOR)).toContain('s2.md')
    expect(logs.join('\n')).toContain('not deleted')
    expect(process.exitCode ?? 0).toBe(0)
    await run('pull')
    expect(readLocal(S2)).toContain('written on the phone')
    await run('section', 'delete', 'Plan', 'Notes', '--yes') // now it has been seen
    expect(await server(S2)).toBeNull()
  })

  it('…of one nobody else touched is tombstoned, with its seq as the condition', async () => {
    await run('section', 'delete', 'Plan', 'Notes', '--yes')
    expect(deletes.length).toBe(1)
    expect(deletes[0]).toMatch(/seq=eq\.\d+/)
    expect(await server(S2)).toBeNull()
    expect(await server(ANCHOR)).not.toContain('s2.md')
    expect(existsLocal(S2)).toBe(false)
    await run('pull')
    expect(existsLocal(S2)).toBe(false)
  })

  it('…that the app changed and uploaded (no such base here) is deleted: the disk held exactly that', async () => {
    fs.writeFileSync(path.join(notesDir, S2), 'old, by the app')
    await phone(S2, 'old, by the app')
    await run('section', 'delete', 'Plan', 'Notes', '--yes')
    expect(await server(S2)).toBeNull()
  })

  it('`delete` of a note edited on the phone deletes nothing, and the pull brings it back', async () => {
    await phone(S2, 'old\nwritten on the phone')
    await run('delete', 'Plan', '--yes')
    expect(deletes).toEqual([])
    expect(logs.join('\n')).toContain('Not deleted on NoteFlow Cloud')
    await run('pull')
    expect(readLocal(S2)).toContain('written on the phone')
    expect(readLocal(S1)).toBe('a\nb\nc\nd')
  })

  it('…even when the pull cursor is already past that edit', async () => {
    const before = JSON.parse(fs.readFileSync(settingsPath(), 'utf-8'))
    await phone(S2, 'old\nwritten on the phone')
    before.cliCloud.pullSeq = seq // this machine's cursor, moved by something else
    fs.writeFileSync(settingsPath(), JSON.stringify(before))
    await run('delete', 'Plan', '--yes')
    await run('pull')
    expect(readLocal(S2)).toContain('written on the phone')
    expect(readLocal(S1)).toBe('a\nb\nc\nd')
    expect(cliCloud().pullRetry).toBeUndefined()
  })

  it('`delete` of a note nobody else touched tombstones every row', async () => {
    await run('delete', 'Plan', '--yes')
    expect([await server(ANCHOR), await server(S1), await server(S2)]).toEqual([null, null, null])
    expect(deletes.every((d) => /seq=eq\.\d+/.test(d))).toBe(true)
    await run('pull')
    expect(existsLocal(DIR)).toBe(false)
  })

  it('note.md goes first: an edit of it that lands between the check and the delete stops everything', async () => {
    beforeDelete = async () => { await write(ANCHOR, withUpdated((await server(ANCHOR)) as string, later(1000)).replace('title: Plan', 'title: Renamed').replace('title: "Plan"', 'title: "Renamed"')) }
    await run('delete', 'Plan', '--yes')
    expect(await server(S1)).toBe('a\nb\nc\nd')
    await run('pull')
    expect(readLocal(ANCHOR)).toContain('Renamed')
  })

  describe('`delete` cut half way (note.md deleted, sections alive)', () => {
    const cut = async () => {
      failDeletes = (n) => (n >= 2 ? 400 : null)
      await run('delete', 'Plan', '--yes')
      expect(await server(ANCHOR)).toBeNull()
      expect(await server(S2)).toBe('old')
      expect(logs.join('\n')).toContain("run 'noteflow push'")
      failDeletes = () => null
    }

    it('`push` finishes it', async () => {
      await cut()
      await run('push')
      expect([await server(S1), await server(S2)]).toEqual([null, null])
      expect(cliCloud().pendingDirDeletes).toBeUndefined()
    })

    it('…unless the note came back meanwhile', async () => {
      await cut()
      await write(ANCHOR, serializeNoteFolder({
        id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: later(0), sections: [{ id: 's1', name: 'Tasks', content: 'x' }, { id: 's2', name: 'Notes', content: 'x' }],
      }, { preserveUpdated: true }).files[NOTE_MD])
      await run('push')
      expect([await server(S1), await server(S2)]).toEqual(['a\nb\nc\nd', 'old'])
      expect(cliCloud().pendingDirDeletes).toBeUndefined()
      expect(logs.join('\n')).toContain('Not deleted on NoteFlow Cloud')
    })

    it('…or a section was edited: it stays, marked, and the rest is deleted only by whoever brings the note back', async () => {
      await cut()
      await write(S1, 'a\nb\nc\nd\nphone')
      await run('push')
      expect(await server(S1)).toContain('phone')
      expect(rows.get(await keyOf(S1))!.seq).toBeGreaterThan(rows.get(await keyOf(ANCHOR))!.seq)
      expect(cliCloud().pendingDirDeletes).toBeUndefined()
    })

    it('…or a section was put back exactly as it was: what is there is no longer what was to be deleted', async () => {
      await cut()
      await write(S1, 'a\nb\nc\nd') // same text, another seq
      await run('push')
      expect(await server(S1)).toBe('a\nb\nc\nd')
      expect(await server(S2)).toBe('old')
      expect(logs.join('\n')).toContain('Not deleted on NoteFlow Cloud')
      expect(cliCloud().pendingDirDeletes).toBeUndefined()
    })

    it('…or that happened right under the retry', async () => {
      await cut()
      beforeDelete = async () => { await write(S1, 'a\nb\nc\nd'); await write(S2, 'old') }
      await run('push')
      expect([await server(S1), await server(S2)]).toEqual(['a\nb\nc\nd', 'old'])
    })

    it('nothing deleted, and the note restored exactly as it was: it stays, and the pull brings it back', async () => {
      failDeletes = () => 400
      await run('delete', 'Plan', '--yes')
      failDeletes = () => null
      for (const rel of [S1, S2, ANCHOR]) await write(rel, (await server(rel))!)
      await run('push')
      expect(await server(S1)).toBe('a\nb\nc\nd')
      await run('pull')
      expect(readLocal(S1)).toBe('a\nb\nc\nd')
    })

    it('not even the listing: `push` does it all', async () => {
      failListing = true
      await run('delete', 'Plan', '--yes')
      expect(logs.join('\n')).toContain("run 'noteflow push'")
      failListing = false
      await run('push')
      expect([await server(ANCHOR), await server(S1), await server(S2)]).toEqual([null, null, null])
    })

    it('a row that could not be marked keeps it pending', async () => {
      beforeDelete = () => write(S1, 'a\nb\nc\nd\ncrossed')
      let touches = 0
      const wrapped = globalThis.fetch
      globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
        if (init?.method === 'PATCH' && !JSON.parse(init.body!).deleted && ++touches <= 2) return { status: 500, json: async () => null }
        return wrapped(url, init)
      }) as unknown as typeof fetch
      await run('delete', 'Plan', '--yes')
      expect(logs.join('\n')).toContain("run 'noteflow push'")
      globalThis.fetch = wrapped
      await run('push')
      expect(rows.get(await keyOf(S1))!.seq).toBeGreaterThan(rows.get(await keyOf(ANCHOR))!.seq)
      expect(cliCloud().pendingDirDeletes).toBeUndefined()
    })
  })

  it('`delete` of a note never uploaded sends nothing and fails nothing', async () => {
    await run('new', 'Draft')
    for (const [k, r] of [...rows]) if ((await nameOf(r)).startsWith('draft-')) rows.delete(k)
    await run('delete', 'Draft', '--yes')
    expect(deletes).toEqual([])
    expect(logs.join('\n')).not.toContain('Error')
  })
})

describe('cli-cloud-state.json lost', () => {
  const lose = (how: 'corrupt' | 'missing') => {
    fs.rmSync(`${cli.CLOUD_BASES_PATH}.bak`, { force: true })
    if (how === 'corrupt') fs.writeFileSync(cli.CLOUD_BASES_PATH, '{"userId":"us')
    else fs.rmSync(cli.CLOUD_BASES_PATH)
  }
  for (const how of ['corrupt', 'missing'] as const) {
    it(`${how}, no copy: the next command rebuilds the bases by content before uploading anything`, async () => {
      await phone(S1, 'a phone\nb\nc\nd')
      lose(how)
      await run('add', 'cli line', '--title', 'Plan', '--section', 'Tasks')
      for (const text of [await server(S1), readLocal(S1)]) {
        expect(text).toContain('a phone')
        expect(text).toContain('cli line')
      }
      expect(Object.keys(cli.cliCloudBasesSnapshot()).sort()).toEqual([ANCHOR, S1, S2].sort())
    })
  }

  it('a copy that lacks the note: its bases are rebuilt by content before uploading anything', async () => {
    const st = JSON.parse(fs.readFileSync(cli.CLOUD_BASES_PATH, 'utf-8'))
    for (const rel of [ANCHOR, S1, S2]) delete st.bases[rel]
    st.bases['other-z/note.md'] = { seq: 1, hash: 'h' }
    await phone(S1, 'a phone\nb\nc\nd')
    fs.writeFileSync(`${cli.CLOUD_BASES_PATH}.bak`, JSON.stringify(st))
    fs.writeFileSync(cli.CLOUD_BASES_PATH, '{"userId":"us')
    await run('add', 'cli line', '--title', 'Plan', '--section', 'Tasks')
    expect(await server(S1)).toContain('a phone')
    expect(await server(S1)).toContain('cli line')
  })

  it('its copy is used: the merge keeps its base', async () => {
    await phone(S1, 'a phone\nb\nd')
    fs.writeFileSync(cli.CLOUD_BASES_PATH, '{"userId":"us')
    await run('add', 'cli line', '--title', 'Plan', '--section', 'Tasks')
    await run('pull')
    expect(await server(S1)).toBe('a phone\nb\nd\ncli line')
  })
})

describe('a note deleted on another device', () => {
  it('at what the server knew it is deleted here whatever its date says (a clock ahead), and `push` does not bring it back', async () => {
    await tombstoneAll()
    fs.writeFileSync(path.join(notesDir, ANCHOR), withUpdated(readLocal(ANCHOR), later(3600_000)))
    await run('pull')
    expect(existsLocal(DIR)).toBe(false)
    await run('push')
    expect(await server(S1)).toBeNull()
  })

  it('without any base (state lost) an unsynced edit is not deleted with it: the note stays and goes up again', async () => {
    fs.writeFileSync(path.join(notesDir, S1), 'a\nb\nc\nd\nunsynced')
    await tombstoneAll()
    for (const f of [cli.CLOUD_BASES_PATH, `${cli.CLOUD_BASES_PATH}.bak`]) fs.rmSync(f, { force: true })
    await run('pull')
    expect(readLocal(S1)).toContain('unsynced')
    expect(await server(S1)).toContain('unsynced')
    expect(await server(S2)).toBe('old')
    expect(cliCloud().pendingUpserts ?? []).toEqual([])
  })

  it('a file it never had there (agent.md) goes up with the rest', async () => {
    fs.writeFileSync(path.join(notesDir, DIR, 'agent.md'), 'report\n')
    await tombstoneAll()
    await run('pull')
    expect(await server(`${DIR}/agent.md`)).toBe('report\n')
    expect(await server(S1)).toBe('a\nb\nc\nd')
    expect(cliCloud().pendingUpserts ?? []).toEqual([])
  })

  it('an edit that crossed the deletion: the note comes back whole', async () => {
    await tombstoneAll()
    await write(S1, 'a\nb\nc\nd\ncrossed')
    await run('pull')
    await run('pull')
    expect(readLocal(S1)).toContain('crossed')
    expect(await server(S1)).toContain('crossed')
    expect(await server(S2)).toBe('old')
    expect(await server(ANCHOR)).toBe(readLocal(ANCHOR))
    expect(cliCloud().pullRetry).toBeUndefined()
  })

  it('the machine that deletes marks such an edit, so that the others can tell', async () => {
    beforeDelete = () => write(S1, 'a\nb\nc\nd\ncrossed')
    await run('delete', 'Plan', '--yes')
    expect(await server(ANCHOR)).toBeNull()
    expect(await server(S1)).toContain('crossed')
    expect(rows.get(await keyOf(S1))!.seq).toBeGreaterThan(rows.get(await keyOf(ANCHOR))!.seq)
  })

  it('with text here the server never had: the note stays and goes up again, whole', async () => {
    await tombstoneAll()
    fs.writeFileSync(path.join(notesDir, S1), 'a\nb\nc\nd\nwritten by the app')
    await run('pull')
    expect(await server(S1)).toContain('written by the app')
    expect(await server(S2)).toBe('old')
    expect(await server(ANCHOR)).toBe(readLocal(ANCHOR))
  })

  it('exactly as the server knew it: deleted here', async () => {
    await tombstoneAll()
    await run('pull')
    expect(existsLocal(DIR)).toBe(false)
  })
})

describe('an upload that fails', () => {
  it('does not keep the other files of the command from going up; it stays pending', async () => {
    failUpload = (rel) => rel === ANCHOR
    await run('add', 'x', '--title', 'Plan', '--section', 'Tasks')
    expect(await server(S1)).toContain('x')
    expect(cliCloud().pendingUpserts).toEqual([ANCHOR])
    expect(logs.join('\n')).toContain("run 'noteflow push' to retry")
  })
})

describe('several processes saving at once', () => {
  it('no base and no pending upload is lost', async () => {
    const script = path.join(tmp, 'worker.cjs')
    fs.writeFileSync(script, `const cli = require(${JSON.stringify(CLI_PATH)}); const me = process.argv[2]
      for (let k = 0; k < 15; k++) {
        const rel = 'd' + me + '-' + k + '/s1.md'
        cli.setCliCloudBase(rel, { seq: 1, hash: 'h' })
        cli.flushCliCloudBases()
        cli.patchCliCloud(() => ({ pendingUpserts: cli.nextPendingUpserts(cli.getCliCloud().pendingUpserts, [rel], []) }))
      }`)
    await Promise.all(Array.from({ length: 6 }, (_, i) => new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [script, String(i)], { env: { ...process.env }, stdio: ['ignore', 'ignore', 'pipe'] })
      let text = ''
      child.stderr.on('data', (d) => { text += d })
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(text))))
    })))
    expect(Object.keys(JSON.parse(fs.readFileSync(cli.CLOUD_BASES_PATH, 'utf-8')).bases).filter((k) => /^d\d-/.test(k)).length).toBe(90)
    expect(cliCloud().pendingUpserts.length).toBe(90)
  }, 60_000)

  it('asking whether the bases were lost does not leave this process behind what another one saves', async () => {
    const other = cli
    load() // this process (a `push` about to upload), the other one saves meanwhile
    expect(cli.needsBasesBootstrap(cli.getCliCloud(), { basesLost: cli.cloudBasesLost(cli.getCliCloud()) })).toBe(false)
    other.setCliCloudBase(S1, { seq: 99, hash: 'h' })
    other.flushCliCloudBases()
    expect(cli.cliCloudBasesSnapshot()[S1]).toEqual({ seq: 99, hash: 'h' })
  })
})

describe('CLI ↔ app parity', () => {
  it('deletableRow', () => {
    const base = { seq: 5, hash: 'h' }
    for (const row of [{ seq: 5, hash: 'x' }, { seq: 6, hash: 'h' }, { seq: 6, hash: 'x' }, { seq: null, hash: 'h' }, { seq: 6, hash: '' }]) {
      for (const b of [undefined, base, { seq: 5, hash: '' }, { seq: 5, hash: 'unknown' }]) {
        for (const disk of [undefined, 'x', 'y']) {
          expect(cli.deletableRow(row, b, disk)).toBe(deletableRow(row, b, disk))
        }
      }
    }
    expect(deletableRow({ seq: 6, hash: '' }, { seq: 5, hash: '' }, undefined)).toBe(false) // a tombstone base is no content
    expect(deletableRow({ seq: 6, hash: 'mine' }, base, undefined, ['mine'])).toBe(true)
  })

  it('tombstonedDirState', () => {
    const local = { [ANCHOR]: 'n', [S1]: 'a' }
    const h = (rel: string, text: string) => ({ seq: 1, hash: hashForBase(rel, text) })
    const cases: Array<[Record<string, { seq: number; hash: string }>, Record<string, string>, string]> = [
      [{}, {}, 'unknown'],
      [{ [ANCHOR]: h(ANCHOR, 'n'), [S1]: h(S1, 'a') }, {}, 'at-base'],
      [{ [ANCHOR]: h(ANCHOR, 'n') }, {}, 'edited'],
      [{ [ANCHOR]: h(ANCHOR, 'n'), [S1]: h(S1, 'b') }, {}, 'edited'],
      [{ [ANCHOR]: h(ANCHOR, 'n'), [S1]: h(S1, 'b') }, { [S1]: h(S1, 'a').hash }, 'at-base'],
    ]
    for (const [bases, theirs, expected] of cases) {
      expect(tombstonedDirState(bases, local, theirs)).toBe(expected)
      expect(cli.tombstonedDirState(bases, local, theirs)).toBe(expected)
    }
  })
})
