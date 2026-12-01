// `noteflow` × GitHub never uploads nor deletes over a version this disk did not
// hold, and says so when something did not go up: files without a base, an
// unreadable state file, a base blob that can't be downloaded, 409s, cut answers.
// Real CLI loaded as a module, https.request simulated.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serializeNoteFolder, NOTE_MD } from '../../electron/noteFormat'
import { gitBlobSha } from '../../electron/mirrorPlan'
import { planGithubDirMerge, type GithubMergeFile } from '../../electron/githubMerge'

const require = createRequire(import.meta.url)
const CLI_PATH = require.resolve('../../cli/noteflow.js')
const https = require('node:https') as { request: (...a: unknown[]) => unknown }

const DIR = 'plans-abc12345'
const ANCHOR = `${DIR}/${NOTE_MD}`
const S1 = `${DIR}/s1.md`
const S2 = `${DIR}/s2.md`
const AGENT = `${DIR}/agent.md`
const at = (h: number) => `2026-11-20T${String(h).padStart(2, '0')}:00:00.000Z`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cli: any
let tmp: string
let notesDir: string
let configDir: string
let logs: string[]
let files: Map<string, string>
let blobs: Map<string, string>
let calls: string[]
let brokenBlobs: Set<string>
let commitDates: Map<string, string>
/** `${method} ${rel}` → how that request fails: an HTTP status, 'reset', 'cut' (half an answer) or 'lost' (done, no answer). */
let fail: Map<string, number | 'reset' | 'cut' | 'lost'>
/** Runs before a request is handled (another device moving something). */
let before: null | ((method: string, rel: string) => void)
const savedEnv = { ...process.env }

const put = (rel: string, content: string) => { files.set(rel, content); blobs.set(gitBlobSha(content), content) }
const noteFiles = (updated: string, sections: Record<string, string>, extra: Record<string, unknown> = {}) =>
  serializeNoteFolder({
    id: 'abc12345', title: 'Plans', tags: [], created: at(0), updated,
    sections: Object.entries(sections).map(([id, content]) => ({ id, name: id.toUpperCase(), content })), ...extra,
  }, { preserveUpdated: true }).files
const remoteSave = (f: Record<string, string>, dir = DIR) => { for (const [n, c] of Object.entries(f)) put(`${dir}/${n}`, c) }
const writeLocal = (f: Record<string, string>, dir = DIR) => {
  fs.mkdirSync(path.join(notesDir, dir), { recursive: true })
  for (const [n, c] of Object.entries(f)) fs.writeFileSync(path.join(notesDir, dir, n), c)
}
const readLocal = (rel: string) => fs.readFileSync(path.join(notesDir, rel), 'utf-8')
const existsLocal = (rel: string) => fs.existsSync(path.join(notesDir, rel))
const statePath = () => path.join(configDir, 'noteflow', 'cli-github-state.json')
const cliState = () => JSON.parse(fs.readFileSync(statePath(), 'utf-8'))
const load = () => { delete require.cache[CLI_PATH]; cli = require(CLI_PATH) }
const patchSettings = (fn: (s: Record<string, Record<string, unknown>>) => void) => {
  const p = path.join(configDir, 'noteflow', 'settings.json')
  const s = JSON.parse(fs.readFileSync(p, 'utf-8'))
  fn(s)
  fs.writeFileSync(p, JSON.stringify(s))
}
async function run(...args: string[]) {
  load()
  const saved = [...process.argv]
  process.argv = [saved[0], CLI_PATH, ...args]
  logs = []
  try { await cli.main() } finally { process.argv = saved }
}
/** Both sides hold the note and this CLI has pulled it. */
async function synced(f: Record<string, string>) {
  remoteSave(f)
  await run('pull')
  expect(readLocal(ANCHOR)).toBe(f[NOTE_MD])
}
/** The desktop app's own state of this notes dir: what it has reconciled. */
function appState(shas: Record<string, string>) {
  patchSettings((s) => { (s as Record<string, unknown>).syncOrigin = { github: { owner: 'me', repo: 'notes', repoId: 7, notesDir } } })
  const p = path.join(path.dirname(cli.desktopSettingsCandidates(process.platform, process.env, os.homedir())[0]), 'sync-state.json')
  fs.mkdirSync(path.dirname(p), { recursive: true })
  const settings = path.join(path.dirname(p), 'settings.json')
  if (!fs.existsSync(settings)) fs.copyFileSync(path.join(configDir, 'noteflow', 'settings.json'), settings)
  fs.writeFileSync(p, JSON.stringify({ version: 1, ops: {}, shas, githubRemote: { owner: 'me', repo: 'notes', repoId: 7 } }))
}

function handle(method: string, endpoint: string, body: Record<string, unknown> | undefined): { status: number; json: unknown; rel: string } {
  const p = new URL(endpoint, 'https://api.github.com').pathname
  const base = '/repos/me/notes'
  const r = (status: number, json: unknown, rel = p.replace(base, '')) => ({ status, json, rel })
  if (p === base) return r(200, { id: 7, default_branch: 'main' })
  if (p === `${base}/git/trees/main`) return r(200, { tree: [...files].map(([path, c]) => ({ path, type: 'blob', sha: gitBlobSha(c) })) })
  if (p.startsWith(`${base}/git/blobs/`)) {
    const sha = p.slice(`${base}/git/blobs/`.length)
    if (brokenBlobs.has(sha)) return r(502, { message: 'Bad Gateway' })
    const c = blobs.get(sha)
    return c === undefined ? r(404, { message: 'Not Found' }) : r(200, { encoding: 'base64', content: Buffer.from(c).toString('base64') })
  }
  if (p === `${base}/commits`) {
    const date = commitDates.get(new URL(endpoint, 'https://api.github.com').searchParams.get('path')!)
    return r(200, date ? [{ commit: { committer: { date } } }] : [])
  }
  const rel = p.slice(`${base}/contents/`.length).split('/').map(decodeURIComponent).join('/')
  before?.(method, rel)
  calls.push(`${method} ${rel}`)
  const status = fail.get(`${method} ${rel}`)
  if (typeof status === 'number') return r(status, { message: status === 409 ? `${rel} does not match` : 'Server Error' }, rel)
  const cur = files.get(rel)
  const curSha = cur === undefined ? undefined : gitBlobSha(cur)
  if (method === 'GET') {
    return cur === undefined
      ? r(404, { message: 'Not Found' }, rel)
      : r(200, { sha: curSha, size: Buffer.byteLength(cur), encoding: 'base64', content: Buffer.from(cur).toString('base64') }, rel)
  }
  if (body?.sha !== curSha) return r(409, { message: `${rel} does not match ${String(body?.sha)}` }, rel) // GitHub's wording
  if (method === 'PUT') put(rel, Buffer.from(String(body?.content), 'base64').toString('utf-8'))
  else files.delete(rel)
  return r(200, {}, rel)
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-cligh-loss-'))
  notesDir = path.join(tmp, 'notes')
  configDir = path.join(tmp, 'config')
  const home = path.join(tmp, 'home')
  for (const d of [path.join(configDir, 'noteflow'), notesDir, home]) fs.mkdirSync(d, { recursive: true })
  Object.assign(process.env, {
    APPDATA: configDir, XDG_CONFIG_HOME: configDir, HOME: home, USERPROFILE: home, NOTEFLOW_NOTES_DIR: notesDir, NOTEFLOW_NO_APP_CHECK: '1',
  })
  fs.writeFileSync(path.join(configDir, 'noteflow', 'settings.json'), JSON.stringify({
    language: 'en', githubSync: { enabled: true, owner: 'me', repo: 'notes', repoId: 7, encryptedToken: Buffer.from('t').toString('base64') },
  }))
  files = new Map()
  blobs = new Map()
  calls = []
  brokenBlobs = new Set()
  commitDates = new Map()
  fail = new Map()
  before = null
  logs = []
  vi.spyOn(https, 'request').mockImplementation(((opts: { method: string; path: string }, cb: (res: unknown) => void) => {
    const req = new EventEmitter() as EventEmitter & Record<string, unknown>
    let payload = ''
    req.setTimeout = () => req
    req.destroy = () => undefined
    req.write = (chunk: string) => { payload += chunk }
    req.end = () => queueMicrotask(() => {
      const r = handle(opts.method, opts.path, payload ? JSON.parse(payload) : undefined)
      const how = fail.get(`${opts.method} ${r.rel}`)
      if (how === 'reset' || how === 'lost') {
        req.emit('error', Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }))
        return
      }
      const res = Object.assign(new EventEmitter(), { statusCode: r.status })
      cb(res)
      if (how === 'cut') {
        res.emit('data', '{"con')
        if (res.listenerCount('error') > 0) res.emit('error', Object.assign(new Error('aborted'), { code: 'ECONNRESET' }))
        return
      }
      res.emit('data', JSON.stringify(r.json))
      res.emit('end')
    })
    return req
  }) as never)
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')) })
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { logs.push(a.join(' ')) })
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  load()
  expect(cli.NOTES_DIR).toBe(notesDir)
})
afterEach(() => {
  vi.restoreAllMocks()
  process.env = { ...savedEnv }
  process.exitCode = undefined
  delete require.cache[CLI_PATH]
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('a file this CLI has no base for', () => {
  it('a section created and uploaded by the app, edited on the phone since: `add` does not overwrite the phone’s line', async () => {
    await synced(noteFiles(at(1), { s1: 'one' }))
    const withS2 = noteFiles(at(2), { s1: 'one', s2: 'a\nb' })
    remoteSave(withS2)
    writeLocal(withS2)
    remoteSave(noteFiles(at(3), { s1: 'one', s2: 'a\nphone line\nb' }))
    await run('add', 'cli line', '--title', 'Plans', '--section', 'S2')
    for (const text of [files.get(S2)!, readLocal(S2)]) {
      expect(text).toContain('phone line')
      expect(text).toContain('cli line')
    }
  })

  it('…and only the app has synced it, nothing newer on GitHub: uploaded as the edit it is', async () => {
    await synced(noteFiles(at(1), { s1: 'one' }))
    const withS2 = noteFiles(at(2), { s1: 'one', s2: 'a\nb' })
    remoteSave(withS2)
    writeLocal(withS2)
    appState(Object.fromEntries(Object.entries(withS2).map(([f, c]) => [`${DIR}/${f}`, gitBlobSha(c)])))
    await run('set', 'Plans', 'S2', '--text', 'a\nb changed')
    expect(files.get(S2)).toBe('a\nb changed')
    expect(readLocal(S2)).toBe('a\nb changed')
  })

  it('a note this CLI never pulled: a section added on the phone stays listed', async () => {
    const f = noteFiles(at(1), { s1: 'one' })
    remoteSave(f)
    writeLocal(f)
    remoteSave(noteFiles(at(2), { s1: 'one', s2: 'from the phone' }))
    await run('add', 'cli line', '--title', 'Plans', '--section', 'S1')
    expect(files.get(ANCHOR)).toContain('s2.md')
    expect(files.get(S2)).toBe('from the phone')
    expect(files.get(S1)).toContain('cli line')
  })

  it('`noteflow pull` merges it instead of letting the newer note.md win', async () => {
    const f = noteFiles(at(2), { s1: 'one\ntwo' })
    writeLocal(noteFiles(at(3), { s1: 'one\ntwo\nhere' }))
    remoteSave(f)
    remoteSave(noteFiles(at(4), { s1: 'there\none\ntwo' }))
    await run('pull')
    for (const line of ['there', 'here']) expect(readLocal(S1)).toContain(line)
  })

  it('…but takes GitHub’s version when nothing was edited here since the last sync', async () => {
    remoteSave(noteFiles(at(2), { s1: 'one\ntwo' }))
    writeLocal(noteFiles(at(2), { s1: 'one\ntwo' }))
    remoteSave(noteFiles(at(4), { s1: 'one' }))
    patchSettings((s) => { s.githubSync.lastSync = at(3) })
    await run('pull')
    expect(readLocal(S1)).toBe('one')
    expect(readLocal(ANCHOR)).toBe(files.get(ANCHOR))
  })
})

describe('cli-github-state.json unreadable', () => {
  const truncate = () => fs.writeFileSync(statePath(), '{"owner":"me","repo":"no')
  async function twoNotes() {
    remoteSave(noteFiles(at(1), { s1: 'other' }, { id: 'zzz', title: 'Other' }), 'other-zzz')
    await synced(noteFiles(at(1), { s1: 'one\ntwo' }))
    expect(Object.keys(cliState().shas).length).toBe(4)
  }

  it('its copy is used: nothing is lost and the merge keeps its base', async () => {
    await twoNotes()
    remoteSave(noteFiles(at(2), { s1: 'one phone\ntwo\nfour' }))
    truncate()
    await run('add', 'cli line', '--title', 'Plans', '--section', 'S1')
    // Both sides appended: every line once, in the merge's own order.
    expect(files.get(S1)!.split('\n').filter(Boolean).sort()).toEqual(['cli line', 'four', 'one phone', 'two'])
    expect(Object.keys(cliState().shas)).toContain('other-zzz/s1.md')
  })

  it('no copy either: kept aside, never overwritten with part of it; the phone’s line survives', async () => {
    await twoNotes()
    remoteSave(noteFiles(at(2), { s1: 'one phone\ntwo\nthree\nfour' }))
    truncate()
    fs.rmSync(`${statePath()}.bak`)
    await run('add', 'cli line', '--title', 'Plans', '--section', 'S1')
    expect(files.get(S1)).toContain('one phone')
    expect(files.get(S1)).toContain('cli line')
    expect(fs.readdirSync(path.dirname(statePath())).some((f) => f.startsWith('cli-github-state.json.corrupt-'))).toBe(true)
  })

  it('what another process saved meanwhile is not dropped', async () => {
    await twoNotes()
    before = (method, rel) => {
      if (method !== 'PUT' || rel !== S1) return
      before = null
      for (const [k, dir] of fs.readdirSync(path.join(path.dirname(statePath()), 'sync-bases')).entries()) {
        if (k > 0) break
        const file = path.join(path.dirname(statePath()), 'sync-bases', dir, 'state.json')
        const st = JSON.parse(fs.readFileSync(file, 'utf-8'))
        st.files['third-yyy/s1.md'] = { sha: gitBlobSha('x') }
        st.files['other-zzz/s1.md'] = { sha: gitBlobSha('newer') }
        fs.writeFileSync(file, JSON.stringify(st))
      }
    }
    await run('add', 'cli line', '--title', 'Plans', '--section', 'S1')
    expect(cliState().shas).toMatchObject({ 'third-yyy/s1.md': gitBlobSha('x'), 'other-zzz/s1.md': gitBlobSha('newer'), [S1]: gitBlobSha(files.get(S1)!) })
    expect(cliState().notesDir).toBe(notesDir)
  })
})

/** The texts of the bases kept on this computer go: GitHub is asked for them. */
function forgetTexts(): void {
  const root = path.join(path.dirname(statePath()), 'sync-bases')
  for (const dir of fs.readdirSync(root)) fs.rmSync(path.join(root, dir, 'content'), { recursive: true, force: true })
}

describe('a base whose blob can not be downloaded', () => {
  const base = 'one\ntwo\nthree\nfour\nfive'
  async function conflict() {
    await synced(noteFiles(at(1), { s1: base }))
    remoteSave(noteFiles(at(2), { s1: `${base} edited there` }))
    writeLocal(noteFiles(at(3), { s1: base.replace('two\n', '') })) // "two" deleted here
  }

  for (const command of ['push', 'pull']) {
    it(`\`noteflow ${command}\` leaves the folder as it is (disk, base, GitHub) and says so; the next one merges it`, async () => {
      await conflict()
      brokenBlobs.add(gitBlobSha(base))
      forgetTexts()
      const baseSha = cliState().shas[S1]
      await run(command)
      expect(readLocal(S1)).toBe(base.replace('two\n', ''))
      expect(files.get(S1)).toBe(`${base} edited there`)
      expect(cliState().shas[S1]).toBe(baseSha)
      expect(logs.join('\n')).toMatch(/not uploaded|could not download/)
      brokenBlobs.clear()
      await run('pull')
      await run('push')
      expect(files.get(S1)).toBe('one\nthree\nfour\nfive edited there')
      expect(readLocal(S1)).toBe(files.get(S1))
    })
  }

  it('a blob GitHub does not have (404) is an unknown base: merged two-way', async () => {
    await conflict()
    blobs.delete(gitBlobSha(base))
    await run('push')
    expect(files.get(S1)).toContain('five edited there')
    expect(files.get(S1)).toBe(readLocal(S1))
  })
})

describe('requests', () => {
  it('an answer cut half way never ends the command in silence: GitHub is read again, and holds what was sent', async () => {
    await synced(noteFiles(at(1), { s1: 'one' }))
    fail.set(`PUT ${ANCHOR}`, 'cut')
    await run('add', 'x', '--title', 'Plans', '--section', 'S1')
    expect(logs.join('\n')).toContain('Synced to GitHub')
    expect(files.get(ANCHOR)).toBe(readLocal(ANCHOR))
    expect(files.get(S1)).toContain('x')
  })

  it('a file that fails does not keep the others of the command from going up, and the exit code does not change', async () => {
    await synced(noteFiles(at(1), { s1: 'one' }))
    fail.set(`PUT ${ANCHOR}`, 500)
    await run('add', 'x', '--title', 'Plans', '--section', 'S1')
    expect(files.get(S1)).toContain('x')
    expect(files.get(ANCHOR)).not.toBe(readLocal(ANCHOR))
    expect(logs.join('\n')).toContain("note.md not uploaded to GitHub")
    expect(logs.join('\n')).not.toContain('Synced to GitHub')
    expect(process.exitCode ?? 0).toBe(0)
  })

  it('a 409 (GitHub’s wording: «does not match») is retried', async () => {
    await synced(noteFiles(at(1), { s1: 'one' }))
    let once = true
    before = (method, rel) => {
      if (method === 'PUT' && rel === S1 && once) {
        once = false
        fail.set(`PUT ${S1}`, 409)
        queueMicrotask(() => queueMicrotask(() => fail.delete(`PUT ${S1}`)))
      }
    }
    await run('add', 'x', '--title', 'Plans', '--section', 'S1')
    expect(files.get(S1)).toContain('x')
    expect(logs.join('\n')).toContain('Synced to GitHub')
  })
})

describe('deletions', () => {
  const two = (u: string, s2: string) => noteFiles(u, { s1: 'one', s2 })

  it('`section delete` of a section edited on the phone deletes it nowhere', async () => {
    await synced(two(at(1), 'old'))
    put(S2, 'old\nwritten on the phone')
    await run('section', 'delete', 'Plans', 'S2', '--yes')
    expect(files.get(S2)).toContain('written on the phone')
    expect(files.get(ANCHOR)).toContain('s2.md')
    expect(readLocal(ANCHOR)).toContain('s2.md')
    expect(logs.join('\n')).toContain('not deleted')
    await run('pull')
    expect(readLocal(S2)).toContain('written on the phone')
  })

  it('`section delete` of one nobody else touched deletes it on both sides', async () => {
    await synced(two(at(1), 'old'))
    await run('section', 'delete', 'Plans', 'S2', '--yes')
    expect(files.has(S2)).toBe(false)
    expect(existsLocal(S2)).toBe(false)
  })

  it('a delete that fails is not taken for "already gone": it is said', async () => {
    await synced(two(at(1), 'old'))
    fail.set(`DELETE ${S2}`, 502)
    await run('section', 'delete', 'Plans', 'S2', '--yes')
    expect(files.has(S2)).toBe(true)
    expect(logs.join('\n')).toContain("Section not deleted on GitHub: Server Error — run 'noteflow push' to retry")
    // …and `push` does retry it.
    before = null
    fail.clear()
    await run('push')
    expect(files.has(S2)).toBe(false)
    expect(cliState().pendingDeletes).toBeUndefined()
    await run('pull')
    expect(existsLocal(S2)).toBe(false)
  })

  it('a retried deletion is still conditional, and dropped when the file is back here', async () => {
    for (const how of ['changed', 'back'] as const) {
      await run('pull')
      remoteSave(two(how === 'changed' ? at(1) : at(5), 'old'))
      await run('pull')
      fail.set(`DELETE ${S2}`, 500)
      await run('section', 'delete', 'Plans', 'S2', '--yes')
      expect(Object.keys(cliState().pendingDeletes)).toEqual([S2])
      fail.clear()
      if (how === 'changed') put(S2, 'edited on the phone meanwhile')
      else writeLocal({ 's2.md': 'old' })
      await run('push')
      expect(files.get(S2)).toBe(how === 'changed' ? 'edited on the phone meanwhile' : 'old')
      expect(cliState().pendingDeletes).toBeUndefined()
    }
  })

  it('`delete` cut half way: said, and `push` finishes it', async () => {
    await synced(two(at(1), 'old'))
    fail.set(`DELETE ${S2}`, 502)
    await run('delete', 'Plans', '--yes')
    expect(logs.join('\n')).toMatch(/not deleted on GitHub: Server Error — run 'noteflow push' to retry/)
    expect(logs.join('\n')).not.toContain('Deleted from GitHub')
    fail.clear()
    await run('push')
    expect([...files.keys()].filter((k) => k.startsWith(`${DIR}/`))).toEqual([])
  })

  describe('`delete` that failed, and the note came back or changed meanwhile: `push` deletes nothing and says so', () => {
    const note = (u: string, s1: string, extra: Record<string, unknown> = {}) => noteFiles(u, { s1, s2: 'old' }, extra)
    const all = [ANCHOR, S1, S2]
    const cases: Array<[string, string[], () => void]> = [
      ['half done; restored elsewhere with an edit', [S2], () => remoteSave(note(at(3), 'one, edited there'))],
      ['half done; put back elsewhere exactly as it was', [S2], () => remoteSave(note(at(1), 'one'))],
      ['nothing done; a section edited elsewhere', all, () => remoteSave(note(at(3), 'one, edited there'))],
      ['nothing done; only renamed elsewhere', all, () => remoteSave(note(at(3), 'one', { title: 'Renamed' }))],
      ['nothing done; a section added elsewhere', all, () => remoteSave(noteFiles(at(3), { s1: 'one', s2: 'old', s3: 'new' }))],
    ]
    for (const [name, failing, meanwhile] of cases) {
      it(name, async () => {
        await synced(note(at(1), 'one'))
        for (const rel of failing) fail.set(`DELETE ${rel}`, 500)
        await run('delete', 'Plans', '--yes')
        expect(logs.join('\n')).toContain("run 'noteflow push' to retry")
        fail.clear()
        meanwhile()
        const there = new Map(files)
        await run('push')
        expect([...files].filter(([k]) => k.startsWith(`${DIR}/`))).toEqual([...there].filter(([k]) => k.startsWith(`${DIR}/`)))
        expect(logs.join('\n')).toMatch(/not deleted on GitHub/i)
        expect(cliState().pendingDirDeletes).toBeUndefined()
        await run('pull')
        expect(readLocal(S2)).toBe('old')
      })
    }
  })

  it('`push` finishing a deletion while another device puts note.md back: what it had deleted is put back', async () => {
    await synced(two(at(1), 'old'))
    for (const rel of [S1, S2]) fail.set(`DELETE ${rel}`, 500)
    const anchor = files.get(ANCHOR)!
    await run('delete', 'Plans', '--yes')
    fail.clear()
    expect(files.has(ANCHOR)).toBe(false)
    before = (method, rel) => {
      if (method !== 'DELETE' || rel !== S2) return
      before = null
      put(ANCHOR, anchor)
    }
    await run('push')
    expect([...files.keys()].filter((k) => k.startsWith(`${DIR}/`)).sort()).toEqual([ANCHOR, S1, S2])
    expect(logs.join('\n')).toMatch(/not deleted on GitHub/i)
    expect(cliState().pendingDirDeletes).toBeUndefined()
  })

  it('a conflict GitHub answers although the file is still the same (another commit landing) is retried once', async () => {
    await synced(two(at(1), 'old'))
    let n = 0
    before = (method, rel) => {
      if (method !== 'DELETE' || rel !== S2) return
      if (++n === 1) fail.set(`DELETE ${S2}`, 409)
      else fail.clear()
    }
    await run('delete', 'Plans', '--yes')
    expect([...files.keys()].filter((k) => k.startsWith(`${DIR}/`))).toEqual([])
    expect(logs.join('\n')).not.toMatch(/not deleted on GitHub/i)
  })

  it('a pending section delete is dropped when GitHub’s note.md lists the section', async () => {
    await synced(two(at(1), 'old'))
    fail.set(`DELETE ${S2}`, 500)
    await run('section', 'delete', 'Plans', 'S2', '--yes')
    fail.clear()
    remoteSave(two(at(5), 'old')) // another device put the section back
    fs.rmSync(path.join(notesDir, DIR), { recursive: true }) // (nothing of the note here: the push has no say)
    await run('push')
    expect(files.get(S2)).toBe('old')
    expect(cliState().pendingDeletes).toBeUndefined()
  })

  it('`delete` with a file written on the phone in the middle: undone, the pull brings the note back', async () => {
    await synced(two(at(1), 'old'))
    before = (method, rel) => {
      if (method !== 'DELETE' || rel !== ANCHOR) return
      before = null
      put(S2, 'old, edited on the phone')
    }
    await run('delete', 'Plans', '--yes')
    expect(files.get(ANCHOR)).toContain('s2.md')
    expect(logs.join('\n')).toContain('Not deleted on GitHub')
    await run('pull')
    expect(readLocal(S2)).toBe('old, edited on the phone')
    expect(readLocal(S1)).toBe('one')
  })

  for (const [name, age, left] of [['a recent orphan keeps the note alive', 5_000, 4], ['an old one does not', 3600_000, 0]] as const) {
    it(name, async () => {
      await synced(two(at(1), 'old'))
      put(`${DIR}/zz9.md`, 'left over')
      commitDates.set(`${DIR}/zz9.md`, new Date(Date.now() - age).toISOString())
      await run('delete', 'Plans', '--yes')
      expect([...files.keys()].filter((k) => k.startsWith(`${DIR}/`)).length).toBe(left)
    })
  }

  it('`delete` of a note with something this disk never held deletes nothing on GitHub; the pull brings it back', async () => {
    await synced(two(at(1), 'old'))
    put(`${DIR}/s9.md`, 'half uploaded by the phone')
    await run('delete', 'Plans', '--yes')
    expect([...files.keys()].filter((k) => k.startsWith(`${DIR}/`)).length).toBe(4)
    expect(logs.join('\n')).toContain('Not deleted on GitHub')
    await run('pull')
    expect(readLocal(S1)).toBe('one')
  })

  it('`delete` of a note the app synced and edited here (no base in this CLI) deletes it: the disk held it', async () => {
    const f = { ...two(at(1), 'old'), 'agent.md': 'report\n' }
    remoteSave(f)
    writeLocal(f)
    await run('delete', 'Plans', '--yes')
    expect([...files.keys()].filter((k) => k.startsWith(`${DIR}/`))).toEqual([])
    expect(files.has(AGENT)).toBe(false)
  })

  it('a note whose folder can’t be listed on GitHub: said, journaled before the folder went, and `noteflow push` deletes it', async () => {
    await synced(two(at(1), 'old'))
    const online = vi.mocked(https.request).getMockImplementation()
    vi.mocked(https.request).mockImplementation((() => { throw new Error('no network') }) as never)
    await run('delete', 'Plans', '--yes')
    expect(logs.join('\n')).toMatch(/Not deleted on GitHub yet: .* — run 'noteflow push' to retry/)
    expect(Object.keys(cliState().pendingDirDeletes ?? {})).toEqual([DIR])
    vi.mocked(https.request).mockImplementation(online as never)
    await run('push')
    expect([...files.keys()].filter((k) => k.startsWith(`${DIR}/`))).toEqual([])
    expect(cliState().pendingDirDeletes).toBeUndefined()
  })

})

describe('a note deleted on another device and edited here comes back whole', () => {
  const deletedThere = () => { for (const k of [...files.keys()]) if (k.startsWith(`${DIR}/`)) files.delete(k) }
  for (const command of ['add', 'push']) {
    it(`\`noteflow ${command}\`, then \`noteflow pull\``, async () => {
      await synced(noteFiles(at(1), { s1: 'one', s2: 'two' }))
      deletedThere()
      calls = []
      if (command === 'add') await run('add', 'edited here', '--title', 'Plans', '--section', 'S1')
      else {
        writeLocal(noteFiles(at(2), { s1: 'one\nedited here', s2: 'two' }))
        await run('push')
      }
      expect(files.get(S1)).toContain('edited here')
      expect(files.get(S2)).toBe('two')
      const order = calls.filter((c) => c.startsWith(`PUT ${DIR}/`))
      expect(order.indexOf(`PUT ${ANCHOR}`)).toBe(order.length - 1)
      await run('pull')
      expect(readLocal(S2)).toBe('two')
      expect(readLocal(S1)).toContain('edited here')
    })
  }

  it('its note.md only: what is still there is left as it is', async () => {
    await synced(noteFiles(at(1), { s1: 'one', s2: 'two' }))
    files.delete(ANCHOR)
    put(S2, 'two, edited there')
    await run('add', 'edited here', '--title', 'Plans', '--section', 'S1')
    expect(files.get(S1)).toContain('edited here')
    expect(files.get(S2)).toContain('edited there')
    expect(files.has(ANCHOR)).toBe(true)
  })
})

/** Several noteflow processes at once, each running `body` against the real module (env as set up by the test). */
async function inProcesses(n: number, body: string): Promise<void> {
  const script = path.join(tmp, 'worker.cjs')
  fs.writeFileSync(script, `const cli = require(${JSON.stringify(CLI_PATH)}); const me = Number(process.argv[2]);\n${body}`)
  await Promise.all(Array.from({ length: n }, (_, i) => new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [script, String(i)], { env: { ...process.env }, stdio: ['ignore', 'ignore', 'pipe'] })
    let text = ''
    child.stderr.on('data', (d) => { text += d })
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(text))))
  })))
}

describe('several processes saving at once', () => {
  it('no base is lost', async () => {
    await inProcesses(6, `
      const sync = { owner: 'me', repo: 'notes' }
      for (let k = 0; k < 15; k++) {
        const bases = cli.loadGithubBases(sync)
        bases['d' + me + '-' + k + '/s1.md'] = 'a'.repeat(40)
        cli.saveGithubBases(sync, bases)
      }`)
    expect(Object.keys(cliState().shas).length).toBe(90)
    expect(fs.readdirSync(path.join(configDir, 'noteflow', 'agent-locks'))).toEqual([])
  }, 60_000)
})

describe('CLI ↔ app parity', () => {
  it('sections of a note made apart on two machines (v1 notes migrated twice)', () => {
    const here = noteFiles(at(1), { x: 'first', y: 'second, edited' })
    const there = noteFiles(at(1), { x: 'first', y: 'second' })
    const rename = (text: string) => text.replace(/\bx\b/g, 'p').replace(/\by\b/g, 'q')
    const side = (f: string, content: string) => ({ f, content })
    const locals = [side(NOTE_MD, here[NOTE_MD]), side('x.md', 'first'), side('y.md', 'second, edited')]
    const remotes = [side(NOTE_MD, rename(there[NOTE_MD])), side('p.md', 'first'), side('q.md', 'second')]
    const list: GithubMergeFile[] = [...new Set([...locals, ...remotes].map((s) => s.f))].map((f) => {
      const l = locals.find((s) => s.f === f)?.content ?? null
      const r = remotes.find((s) => s.f === f)?.content
      return {
        path: `${DIR}/${f}`, base: undefined, remote: r === undefined ? null : { sha: gitBlobSha(r), content: r },
        local: l, localSha: l === null ? null : gitBlobSha(l),
      }
    })
    const app = planGithubDirMerge({ dir: DIR, files: list, nowIso: at(2) })!
    const mine = cli.planGithubDirMerge({ dir: DIR, files: list, nowIso: at(2) })
    for (const plan of [app, mine]) {
      expect(Object.keys(plan.final).sort()).toEqual([`${DIR}/note.md`, `${DIR}/p.md`, `${DIR}/q.md`, `${DIR}/y.md`])
      expect(plan.removes).toEqual([`${DIR}/x.md`])
      expect(cli.listAnchorSections(plan.final[ANCHOR]).map((s: { file: string }) => s.file)).toEqual(['p.md', 'q.md', 'y.md'])
    }
  })
})
