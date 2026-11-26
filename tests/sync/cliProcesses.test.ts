// Several REAL `noteflow` processes at once on one notes dir (what a few agents do),
// against the simulated GitHub / NoteFlow Cloud served on this machine. The rest of
// tests/sync runs its "processes" inside one: here the locks, the atomic writes and
// the state files are the ones of the operating system.
import { describe, it, expect, afterEach } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { FakeGithub, OWNER, REPO } from './harness/github'
import { FakeCloud } from './harness/cloud'
import { Prng } from './harness/prng'
import { ROBOT, lines, scanBlocks } from './harness/doc'
import { serializeNoteFolder } from '../../electron/noteFormat'
import { buildFileUpsertRow, decryptFileRow } from '../../electron/cloudSyncLogic'
import { generateDek, generateNoteKey } from '../../electron/cloudCrypto'
import { defaultNotesDir } from '../../electron/syncOrigin'
import type { Backend } from './harness/sim'

const CLI = process.env.SYNC_HARNESS_CLI || path.resolve(__dirname, '../../cli/noteflow.js')
const PRELOAD = path.resolve(__dirname, 'lib/localRemote.cjs')
const DIR = 'plan-abc12345'
const T0 = '2026-11-20T10:00:00.000Z'
const IDS = ['aaaaa', 'bbbbb', 'ccccc', 'ddddd', 'eeeee']

class Remote {
  readonly gh = new FakeGithub(() => Date.now())
  readonly cloud = new FakeCloud(generateDek())
  private readonly key = generateNoteKey()
  private readonly rng = new Prng(11)
  private readonly server: http.Server
  port = 0
  /** Writes of this process (NF_TEST_WHO) get no answer; `seen` when the first arrives. */
  hang: { who: string; seen: () => void } | null = null

  constructor(readonly backend: Backend) {
    this.server = http.createServer((req, res) => {
      let body = ''
      req.on('data', (d) => { body += d })
      req.on('end', () => void this.answer(req, res, body))
    })
  }

  async listen(): Promise<void> {
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', () => r()))
    this.port = (this.server.address() as { port: number }).port
  }

  close(): void {
    this.server.closeAllConnections()
    this.server.close()
  }

  private async answer(req: http.IncomingMessage, res: http.ServerResponse, body: string): Promise<void> {
    // A little latency, different each time: the processes get to overlap.
    await new Promise((r) => setTimeout(r, this.rng.range(1, 40)))
    const url = req.url ?? ''
    const github = url.startsWith('/github')
    const method = req.method ?? 'GET'
    const writes = github ? method !== 'GET' : method === 'PATCH' || url.includes('/rpc/')
    if (this.hang && writes && req.headers['x-test-who'] === this.hang.who) {
      this.hang.seen()
      return
    }
    const request = {
      n: 0, backend: this.backend, method, path: url.slice(github ? '/github'.length : '/cloud'.length),
      body: body ? JSON.parse(body) : undefined, headers: req.headers as Record<string, string>,
    }
    const out = github ? this.gh.handle(request, false) : this.cloud.handle(request)
    res.writeHead(out.status, { 'content-type': 'application/json', ...(out.headers ?? {}) })
    res.end(out.status === 204 || out.status === 304 ? undefined : JSON.stringify(out.json))
  }

  async put(rel: string, content: string): Promise<void> {
    if (this.backend === 'github') this.gh.seed(rel, content)
    else this.cloud.seed(await buildFileUpsertRow(this.cloud.dek, this.key, rel, content, new Date().toISOString()))
  }

  async files(): Promise<Map<string, string>> {
    if (this.backend === 'github') return new Map([...this.gh.files].filter(([p]) => p.includes('/')))
    const out = new Map<string, string>()
    for (const row of this.cloud.rows.values()) {
      if (row.deleted) continue
      const f = await decryptFileRow(this.cloud.dek, row)
      if (f.relPath.includes('/')) out.set(f.relPath, f.content)
    }
    return out
  }
}

let remote: Remote | null = null
let root = ''
/** Every `noteflow` process a test started that has not ended. */
const alive = new Set<ChildProcess>()
afterEach(async () => {
  // A test that failed half way leaves commands running: they end before their files go.
  await Promise.all([...alive].map((child) => new Promise<void>((resolve) => {
    child.once('close', () => resolve())
    child.kill('SIGKILL')
  })))
  remote?.close()
  remote = null
  if (root) fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  root = ''
})

/** All of them, to the end, even when one fails; then the first failure. */
async function settled(work: Array<Promise<unknown>>): Promise<void> {
  const res = await Promise.allSettled(work)
  const bad = res.find((r): r is PromiseRejectedResult => r.status === 'rejected')
  if (bad) throw bad.reason
}

async function start(backend: Backend) {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-procs-')))
  const appData = path.join(root, 'appdata')
  const home = path.join(root, 'home')
  const notes = defaultNotesDir(home)
  for (const d of [notes, path.join(appData, 'noteflow')]) fs.mkdirSync(d, { recursive: true })
  const settings = backend === 'github'
    ? { language: 'en', githubSync: { enabled: true, owner: OWNER, repo: REPO, repoId: 7, encryptedToken: Buffer.from('ghp_test').toString('base64') } }
    : { language: 'en', cliAccount: { email: 'me@example.com', userId: 'user-1', refreshToken: Buffer.from('rt').toString('base64') }, cliCloud: { enabled: true, userId: 'user-1' } }
  fs.writeFileSync(path.join(appData, 'noteflow', 'settings.json'), JSON.stringify(settings))
  const r = new Remote(backend)
  remote = r
  await r.listen()
  const { files } = serializeNoteFolder({
    id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0,
    sections: [
      { id: 's1', name: 'Tasks', content: IDS.slice(0, 3).map((id, i) => `- [ ] item k${i + 11} ${ROBOT}${id}:queued`).join('\n') },
      { id: 's2', name: 'More', content: IDS.slice(3).map((id, i) => `- [ ] item k${i + 21} ${ROBOT}${id}:queued`).join('\n') },
      { id: 's3', name: 'Notes', content: 'nota k31\nnota k32' },
    ],
  }, { preserveUpdated: true })
  for (const [f, content] of Object.entries(files)) await r.put(`${DIR}/${f}`, content)

  const launch = (args: string[], name = 'cli'): { child: ChildProcess; done: Promise<{ code: number | null; out: string }> } => {
    // Nothing of a run, nor a passphrase, comes from the environment of whoever runs the tests.
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('NOTEFLOW_')))
    const child = spawn(process.execPath, ['-r', PRELOAD, CLI, ...args], {
      cwd: root,
      env: {
        ...inherited, APPDATA: appData, XDG_CONFIG_HOME: appData, HOME: home, USERPROFILE: home, NOTEFLOW_NOTES_DIR: notes,
        NOTEFLOW_NO_APP_CHECK: '1', NF_TEST_REMOTE_PORT: String(r.port), NF_TEST_WHO: name,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    alive.add(child)
    child.once('close', () => alive.delete(child))
    let out = ''
    child.stdout?.on('data', (d) => { out += d })
    child.stderr?.on('data', (d) => { out += d })
    return { child, done: new Promise((resolve) => child.on('close', (code) => resolve({ code, out }))) }
  }
  const said: string[] = []
  const run = async (...args: string[]) => {
    const res = await launch(args).done
    said.push(`$ noteflow ${args.join(' ')}  [exit ${res.code}]\n${res.out}`)
    return res
  }
  const cli = async (...args: string[]) => {
    const res = await run(...args)
    expect(res.code, `noteflow ${args.join(' ')}\n${res.out}`).toBe(0)
    return res.out
  }
  const read = (f: string) => fs.readFileSync(path.join(notes, DIR, f), 'utf-8')
  const pending = () => {
    const file = path.join(appData, 'noteflow', backend === 'github' ? 'cli-github-state.json' : 'settings.json')
    const state = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, unknown>
    const own = (backend === 'github' ? state : state.cliCloud) as { pendingUpserts?: string[] }
    return own.pendingUpserts ?? []
  }
  return { r, cli, run, launch, read, pending, said }
}

/** Nothing lost, nothing twice, no marks; the disk is the remote. */
async function check(t: Awaited<ReturnType<typeof start>>, want: { review: string[]; added: string[] }) {
  const files = await t.r.files()
  const log = t.said.join('\n')
  for (const f of ['note.md', 'agent.md', 's1.md', 's2.md', 's3.md']) expect(t.read(f), `${f}\n${log}`).toBe(files.get(`${DIR}/${f}`))
  const text = ['s1.md', 's2.md', 's3.md'].map((f) => t.read(f)).join('\n')
  expect(scanBlocks(text).blocks).toBe(0)
  expect(text).not.toContain('⚠️')
  for (const id of IDS) expect(text.split(`${ROBOT}${id}:`), id).toHaveLength(2)
  for (const id of want.review) {
    expect(text).toContain(`${ROBOT}${id}:review`)
    expect(t.read('agent.md'), id).toContain(`report of ${id}`)
  }
  for (const line of want.added) expect(lines(text).filter((l) => l === line), `${line}\n${log}`).toHaveLength(1)
  expect(t.pending()).toEqual([])
}

describe.each(['github', 'cloud'] as Backend[])('real processes of the CLI at once, on %s', (backend) => {
  it('five agents and two writers on one note, another device editing meanwhile', async () => {
    const t = await start(backend)
    await t.cli('pull')
    // The claims one after another: a `task start` whose upload is refused half way can find its own claim
    // there and refuse itself (seen once under load, see the report of the harness) — not what this test is about.
    for (const id of IDS) await t.cli('task', 'start', id)
    const agent = async (id: string) => {
      await t.cli('task', 'report', id, `working on ${id}`)
      await t.cli('task', 'finish', id, '--summary', `report of ${id}`)
    }
    const writer = async (name: string) => {
      for (let i = 0; i < 4; i++) await t.cli('add', `nota ${name}${i}`, '--title', DIR, '--section', 'Notes')
    }
    const elsewhere = async () => {
      await new Promise((r) => setTimeout(r, 700))
      const s1 = (await t.r.files()).get(`${DIR}/s1.md`) as string
      await t.r.put(`${DIR}/s1.md`, `${s1}\n- [ ] item k15`)
    }
    await settled([...IDS.map(agent), writer('x'), writer('y'), elsewhere()])
    await t.cli('pull')
    await t.cli('push')
    await check(t, { review: IDS, added: ['- [ ] item k15', ...['x', 'y'].flatMap((n) => [0, 1, 2, 3].map((i) => `nota ${n}${i}`))] })
  }, 120_000)

  it('one of them is killed in the middle of its upload: the rest go on, and what it wrote goes up later', async () => {
    const t = await start(backend)
    await t.cli('pull')
    const hung = new Promise<void>((seen) => { t.r.hang = { who: 'victim', seen } })
    const victim = t.launch(['add', 'nota victim', '--title', DIR, '--section', 'Notes'], 'victim')
    await hung
    t.r.hang = null
    victim.child.kill('SIGKILL')
    await victim.done
    for (const id of IDS.slice(0, 3)) await t.cli('task', 'start', id)
    await settled(IDS.slice(0, 3).map((id) => t.cli('task', 'finish', id, '--summary', `report of ${id}`)))
    expect(t.read('s3.md')).toContain('nota victim')
    await t.cli('pull')
    await t.cli('push')
    await check(t, { review: IDS.slice(0, 3), added: ['nota victim'] })
  }, 120_000)

  // The use the user cares about: several agents claim tasks of one note at the same moment. A claim is
  // the task's line (running) AND its block in agent.md (state, who, where, since when): on the disk and
  // on the remote, the two must say the same, and no command may refuse a task nobody else claimed.
  // (Once, under load, a `task start` refused itself — "already running … as it is on NoteFlow Cloud now" —
  // leaving the line running and a block without startedAt/machine/cwd: see the report of the harness.)
  it('five claims at the same moment, three times: every line has the block of its claim', async () => {
    for (let round = 0; round < 3; round++) {
      const t = await start(backend)
      await t.cli('pull')
      const res = await Promise.all(IDS.map((id) => t.run('task', 'start', id)))
      const log = t.said.join('\n')
      await t.cli('pull')
      const files = await t.r.files()
      for (const [where, text, agent] of [['disk', t.read('s1.md') + '\n' + t.read('s2.md'), t.read('agent.md')], ['remote', `${files.get(`${DIR}/s1.md`)}\n${files.get(`${DIR}/s2.md`)}`, files.get(`${DIR}/agent.md`) ?? '']] as const) {
        for (const id of IDS) {
          const state = new RegExp(`\u{1F916}${id}:(\\w+)`, 'u').exec(text)?.[1]
          const block = new RegExp(`<!-- task:${id} -->\\n([\\s\\S]*?)\\n---`).exec(agent)?.[1] ?? ''
          if (state === 'running') {
            expect(block, `${where} ${id}: its line says running\n${log}`).toMatch(/^state: running$/m)
            for (const key of ['startedAt', 'machine', 'cwd']) expect(block, `${where} ${id}: ${key}\n${log}`).toMatch(new RegExp(`^${key}: `, 'm'))
          }
        }
      }
      for (const [i, r] of res.entries()) expect(r.code, `noteflow task start ${IDS[i]}\n${log}`).toBe(0)
      remote?.close()
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      root = ''
    }
  }, 180_000)
})
