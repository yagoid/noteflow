// One simulated installation: a backend (GitHub or NoteFlow Cloud) and the
// devices that sync against it, all driven by a World (see world.ts).
//
//   Pc      a computer: the desktop app's REAL sync engine (electron/githubSync.ts
//           or electron/cloudSync.ts, one fresh module graph per app run) and the
//           REAL CLI (cli/noteflow.js, one fresh module instance per command, run
//           through its main() with a real command line; either may be the files
//           of an earlier version: startApp / cli take their path). App and CLI share the
//           notes dir and the settings dir, as on Windows (%APPDATA%\noteflow).
//   Mobile  a MODEL of the phone (mobile.ts) — not its code.
//
// What is NOT the real thing on a Pc: electron/main.ts. The glue it holds is
// re-stated here in a few lines and named after it:
//   save()   = applyNoteWrite: note.md first (with `updated: now`), then the
//              changed sections, one schedulePush per file written;
//   tick()   = autoSyncTickBody (GitHub: drain the journal, stand down while
//              mutations are pending, head check + pull) / runCloudSyncCycleOnce
//              (Cloud: stand down while mutations are pending, pull, drain);
//   the renderer is "an editor that has reloaded the file": a save starts from
//   what is on disk. Its own three-way merge (merge3) is not exercised.
import { vi } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { World, NetFault, ProcessKilled, type ArmOptions, type Op, type Proc } from './world'
import { FakeGithub, OWNER, REPO } from './github'
import { FakeCloud, type CloudRow } from './cloud'
import { serializeNoteFolder, type DiskNote } from '../../../electron/noteFormat'
import { buildFileUpsertRow, decryptFileRow } from '../../../electron/cloudSyncLogic'
import { generateDek, generateNoteKey } from '../../../electron/cloudCrypto'
import { defaultNotesDir } from '../../../electron/syncOrigin'

const require = createRequire(import.meta.url)

/** The engines under test. SYNC_HARNESS_ELECTRON / SYNC_HARNESS_CLI point them at another checkout. */
// Resolved: with forward slashes on Windows the key of require.cache would not match and every command after the first
// would run the module of the first one (another notes dir, another settings dir).
export const ELECTRON_DIR = path.resolve(process.env.SYNC_HARNESS_ELECTRON || path.join(__dirname, '../../../electron'))
export const CLI_PATH = path.resolve(process.env.SYNC_HARNESS_CLI || path.join(__dirname, '../../../cli/noteflow.js'))
/** The CLI as SYNC_HARNESS_CLI says right now (a test may point it at a mutant for one scenario). */
export const cliPathNow = (): string => path.resolve(process.env.SYNC_HARNESS_CLI || path.join(__dirname, '../../../cli/noteflow.js'))

export type Backend = 'github' | 'cloud'
const USER_ID = 'user-1'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Engine = any
/* eslint-enable @typescript-eslint/no-explicit-any */

const importEngine = (file: string, dir = ELECTRON_DIR): Promise<Engine> => import(/* @vite-ignore */ pathToFileURL(path.join(dir, file)).href)

export class Sim {
  readonly world: World
  readonly gh: FakeGithub
  readonly cloud: FakeCloud
  readonly noteKeys = new Map<string, Uint8Array>()
  readonly pcs: Pc[] = []

  constructor(readonly backend: Backend, seed: number, label = backend) {
    this.world = new World(seed, label)
    this.gh = new FakeGithub(() => this.world.now)
    this.cloud = new FakeCloud(generateDek())
    this.world.githubHandler = (_proc, req, stale) => this.gh.handle(req, stale)
    this.world.cloudHandler = (_proc, req) => this.cloud.handle(req)
  }

  dispose(): void {
    this.world.dispose()
    vi.doUnmock('electron')
    vi.resetModules()
  }

  /** Puts a note on the remote as if a device had uploaded it long ago. */
  async seedNote(dir: string, note: DiskNote): Promise<void> {
    const files = serializeNoteFolder(note, { preserveUpdated: true }).files
    for (const [name, content] of Object.entries(files)) await this.seedFile(`${dir}/${name}`, content, note.updated)
  }

  async seedFile(rel: string, content: string, updatedAt: string): Promise<void> {
    if (this.backend === 'github') {
      this.gh.seed(rel, content)
      return
    }
    const dir = rel.split('/')[0]
    if (!this.noteKeys.has(dir)) this.noteKeys.set(dir, generateNoteKey())
    const row = await buildFileUpsertRow(this.cloud.dek, this.noteKeys.get(dir) as Uint8Array, rel, content, updatedAt)
    this.cloud.seed(row)
  }

  /** What the remote holds now: relPath → content (Cloud: live rows, decrypted). */
  async remoteFiles(): Promise<Map<string, string>> {
    if (this.backend === 'github') return new Map([...this.gh.files].filter(([p]) => p.includes('/')))
    const out = new Map<string, string>()
    for (const row of this.cloud.rows.values()) {
      if (row.deleted) continue
      const f = await decryptFileRow(this.cloud.dek, row)
      if (f.relPath.includes('/')) out.set(f.relPath, f.content)
    }
    return out
  }

  /** A root metadata file (groups.json…) as the remote holds it (null = absent). */
  async remoteRoot(name: string): Promise<string | null> {
    if (this.backend === 'github') return this.gh.files.get(name) ?? null
    for (const row of this.cloud.rows.values()) {
      if (row.deleted) continue
      const f = await decryptFileRow(this.cloud.dek, row)
      if (f.relPath === name) return f.content
    }
    return null
  }

  /** How many versions the remote has taken: a mark for versionsSince. */
  remoteMark(): number {
    return this.backend === 'github' ? this.gh.commits.length : this.cloud.history.length
  }

  /** Every version of `rel` the remote has held since `mark` (the one it held then included; null = absent). */
  async versionsSince(rel: string, mark: number): Promise<Array<string | null>> {
    if (this.backend === 'github') return this.gh.commits.slice(Math.max(0, mark - 1)).map((c) => c.files.get(rel) ?? null)
    let before: string | null = null
    const out: Array<string | null> = []
    const { dek, history } = this.cloud
    for (let i = 0; i < history.length; i++) {
      const row = history[i]
      if ((await this.cloudPath(row)) !== rel) continue
      const text = row.deleted ? null : (await decryptFileRow(dek, row)).content
      if (i < mark) before = text
      else out.push(text)
    }
    return [before, ...out]
  }

  private readonly cloudPaths = new Map<string, string>()
  private async cloudPath(row: CloudRow): Promise<string> {
    const known = this.cloudPaths.get(row.path_key)
    if (known !== undefined) return known
    const rel = (await decryptFileRow(this.cloud.dek, { ...row, content_ct: '' })).relPath
    this.cloudPaths.set(row.path_key, rel)
    return rel
  }

  /** Number of writes the remote has taken so far. */
  remoteWrites(): number {
    return this.backend === 'github' ? this.gh.mutations.length : this.cloud.mutations.length
  }

  newPc(name: string): Pc {
    const pc = new Pc(this, name)
    this.pcs.push(pc)
    return pc
  }
}

export class Pc {
  readonly root: string
  readonly notesDir: string
  readonly appData: string
  readonly userData: string
  readonly env: Record<string, string>
  skewMs = 0
  app: Engine = null
  appProc: Proc
  /** Output of the CLI commands run on this computer, newest last. */
  cliLogs: string[] = []
  private cliSeq = 0

  constructor(readonly sim: Sim, readonly name: string) {
    this.root = path.join(sim.world.root, name)
    this.appData = path.join(this.root, 'appdata')
    this.userData = path.join(this.appData, 'noteflow')
    const home = path.join(this.root, 'home')
    // The DEFAULT notes dir of this "user": only there do the app and the CLI keep the origin
    // record that lets each of them trust the other's bases — as on a real computer.
    this.notesDir = defaultNotesDir(home)
    for (const d of [this.notesDir, this.userData, home]) fs.mkdirSync(d, { recursive: true })
    // This harness models the shared Windows settings directory. On Linux the
    // CLI looks for desktop state under NoteFlow, but its own files under noteflow.
    // Alias only this simulated PC's directory on case-sensitive filesystems.
    const desktopDir = path.join(this.appData, 'NoteFlow')
    if (process.platform === 'linux' && !fs.existsSync(desktopDir)) {
      fs.symlinkSync(this.userData, desktopDir, 'dir')
    }
    this.env = {
      APPDATA: this.appData, XDG_CONFIG_HOME: this.appData, HOME: home, USERPROFILE: home,
      NOTEFLOW_NOTES_DIR: this.notesDir, NOTEFLOW_NO_APP_CHECK: '1',
      // A killed process keeps its locks here (it shares a pid with the rest): nobody waits for them in real time.
      NOTEFLOW_STATE_LOCK_WAIT_MS: '100',
    }
    const settings: Record<string, unknown> = { language: 'en' }
    if (sim.backend === 'github') {
      settings.githubSync = { enabled: true, owner: OWNER, repo: REPO, repoId: 7, encryptedToken: Buffer.from('ghp_test').toString('base64') }
    } else {
      settings.cloudSync = { enabled: true }
      // What electron/account.ts keeps of the session (the module itself is mocked: no network login here).
      settings.account = { userId: USER_ID, email: 'me@example.com' }
      settings.cliAccount = { email: 'me@example.com', userId: USER_ID, refreshToken: Buffer.from('rt').toString('base64') }
      settings.cliCloud = { enabled: true, userId: USER_ID }
    }
    fs.writeFileSync(path.join(this.userData, 'settings.json'), JSON.stringify(settings))
    this.appProc = this.newAppProc()
  }

  private newAppProc(): Proc {
    return this.sim.world.newProc('app', `${this.name}.app`, this.env, this.notesDir, this.skewMs)
  }

  setSkew(ms: number): void {
    this.skewMs = ms
    this.appProc.skewMs = ms
  }

  // ── The desktop app ─────────────────────────────────────────────────────────

  /** Starts the app: a fresh module graph of the real engine (`electronDir`: of another version), then its first pull. */
  async startApp(electronDir = ELECTRON_DIR): Promise<void> {
    const { world, backend } = this.sim
    const proc = this.appProc
    const userData = this.userData
    world.enter(null)
    vi.resetModules()
    vi.doMock('electron', () => ({
      app: { getPath: () => userData, getVersion: () => '0.0.0', isPackaged: false },
      safeStorage: { isEncryptionAvailable: () => false, encryptString: () => Buffer.from(''), decryptString: () => '' },
      net: { isOnline: () => true, fetch: () => Promise.reject(new Error('offline in tests')) },
      powerMonitor: { on: () => {} },
    }))
    if (backend === 'cloud') {
      const dek = this.sim.cloud.dek
      vi.doMock(path.join(electronDir, 'account'), () => ({
        getAccountStatus: () => ({ signedIn: true, entitlementsKnown: true, entitlements: { ai: false, cloud: true } }),
        getUserId: () => USER_ID,
        areEntitlementsFromCache: () => false,
        refreshEntitlements: async () => {},
        getAccessTokenResult: async () => ({ ok: true, token: 't' }),
      }))
      vi.doMock(path.join(electronDir, 'cloudKeys'), async (importOriginal) => {
        const real = await importOriginal<Record<string, unknown>>()
        return {
          ...real,
          getDek: () => dek,
          supabaseRest: async (endpoint: string, opts?: { method?: string; body?: unknown; headers?: Record<string, string> }) => {
            try {
              const r = await world.request(proc, 'cloud', opts?.method ?? 'GET', endpoint, opts?.body, opts?.headers)
              return { status: r.status, json: r.json }
            } catch (e) {
              if (e instanceof NetFault) throw new TypeError('fetch failed')
              throw e
            }
          },
        }
      })
      this.app = await importEngine('cloudSync.ts', electronDir)
      vi.doUnmock(path.join(electronDir, 'account'))
      vi.doUnmock(path.join(electronDir, 'cloudKeys'))
    } else {
      this.app = await importEngine('githubSync.ts', electronDir)
    }
    const op = await world.exec(proc, async () => {
      // main.ts at boot: the notes dir, then (Cloud) the signed-in account owns the sync state.
      if (backend === 'cloud') {
        this.app.initCloudSync(this.notesDir)
        this.app.bindCloudSyncToAccount(USER_ID)
      } else this.app.setNotesDir(this.notesDir)
      await this.app.pullNotes(this.notesDir)
      // What main.ts runs after the boot pull: the journal a previous run left.
      await this.app.retrySyncJournal(this.notesDir)
    })
    if (op.state === 'failed') throw op.error
  }

  /** The app dies (crash, update, shutdown): its timers and its memory are gone; disk and state files stay. */
  killApp(): void {
    this.sim.world.kill(this.appProc)
    this.app = null
    this.appProc = this.newAppProc()
    this.dropDeadLocks()
  }

  /** A dead holder's lock is taken over at once (its pid is gone); here every "process" shares one pid. */
  private dropDeadLocks(): void {
    fs.rmSync(path.join(this.userData, 'agent-locks'), { recursive: true, force: true })
  }

  /** After an operation that may have killed the app at a disk step: forget the dead process. */
  reapApp(): boolean {
    if (!this.appProc.killed) return false
    this.app = null
    this.appProc = this.newAppProc()
    this.dropDeadLocks()
    return true
  }

  get appRunning(): boolean {
    return this.app !== null
  }

  readFile(rel: string): string | null {
    try {
      return fs.readFileSync(path.join(this.notesDir, rel), 'utf-8')
    } catch {
      return null
    }
  }

  /** Every note file on this computer's disk: relPath → content. */
  diskFiles(): Map<string, string> {
    const out = new Map<string, string>()
    for (const dir of fs.readdirSync(this.notesDir, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue
      for (const f of fs.readdirSync(path.join(this.notesDir, dir.name))) {
        if (f.endsWith('.md')) out.set(`${dir.name}/${f}`, fs.readFileSync(path.join(this.notesDir, dir.name, f), 'utf-8'))
      }
    }
    return out
  }

  /**
   * A save of the editor (main.ts applyNoteWrite): note.md with `updated: now`
   * first, then the sections given, one schedulePush each. Synchronous, as there.
   * With the app closed nothing can be saved: returns false.
   */
  save(dir: string, sections: Record<string, string>, anchorEdit: (anchor: string) => string = (a) => a): boolean {
    if (!this.app) return false
    const { world } = this.sim
    world.nested(this.appProc, () => {
      const anchorPath = path.join(this.notesDir, dir, 'note.md')
      const anchor = anchorEdit(fs.readFileSync(anchorPath, 'utf-8')).replace(/^updated:.*$/m, `updated: "${new Date().toISOString()}"`)
      const writes: Array<[string, string]> = [['note.md', anchor], ...Object.entries(sections)]
      for (const [f, content] of writes) fs.writeFileSync(path.join(this.notesDir, dir, f), content, 'utf-8')
      for (const [f, content] of writes) this.app.schedulePush(`${dir}/${f}`, content)
    })
    return true
  }

  /**
   * A note write of any kind (applyNoteWrite): `files` (note.md first), then the
   * files in `deletes` go — their remote deletion starts right away (no debounce)
   * and is what the returned op waits for. Without deletions it is synchronous (null).
   */
  async write(dir: string, files: Record<string, string>, deletes: string[] = [], arm: ArmOptions = {}): Promise<Op | null> {
    if (!this.app) return null
    const { world } = this.sim
    const doWrite = (): Promise<unknown>[] => {
      fs.mkdirSync(path.join(this.notesDir, dir), { recursive: true })
      const writes = Object.entries(files).sort(([a], [b]) => Number(b === 'note.md') - Number(a === 'note.md'))
      for (const [f, content] of writes) fs.writeFileSync(path.join(this.notesDir, dir, f), content, 'utf-8')
      const contents: Record<string, string> = {}
      const gone = deletes.filter((f) => fs.existsSync(path.join(this.notesDir, dir, f)))
      for (const f of gone) {
        contents[`${dir}/${f}`] = fs.readFileSync(path.join(this.notesDir, dir, f), 'utf-8')
        fs.unlinkSync(path.join(this.notesDir, dir, f))
      }
      const work = gone.map((f) => Promise.resolve(this.app.scheduleDelete(`${dir}/${f}`, { [`${dir}/${f}`]: contents[`${dir}/${f}`] })).catch(() => {}))
      for (const [f, content] of writes) this.app.schedulePush(`${dir}/${f}`, content)
      return work
    }
    if (deletes.length === 0) {
      world.nested(this.appProc, () => void doWrite())
      return null
    }
    world.arm(this.appProc, arm)
    return world.exec(this.appProc, async () => {
      await Promise.all(doWrite())
    })
  }

  /** The note is deleted in the app (applyNoteDelete). */
  async removeNote(dir: string, arm: ArmOptions = {}): Promise<Op | null> {
    if (!this.app) return null
    const { world } = this.sim
    world.arm(this.appProc, arm)
    return world.exec(this.appProc, async () => {
      const contents: Record<string, string> = {}
      for (const f of fs.readdirSync(path.join(this.notesDir, dir))) {
        if (f.endsWith('.md')) contents[`${dir}/${f}`] = fs.readFileSync(path.join(this.notesDir, dir, f), 'utf-8')
      }
      fs.rmSync(path.join(this.notesDir, dir), { recursive: true, force: true })
      await Promise.resolve(this.app.scheduleDeleteDir(dir, contents)).catch(() => {})
    })
  }

  /** A root metadata file saved by the app (groups.json: applyGroupsSet). Synchronous. */
  writeRoot(file: string, content: string): boolean {
    if (!this.app) return false
    this.sim.world.nested(this.appProc, () => {
      fs.writeFileSync(path.join(this.notesDir, file), content, 'utf-8')
      this.app.schedulePush(file, content)
    })
    return true
  }

  /** The sync state of the app / the CLI is gone (a cleaned profile, a damaged disk): the file and its copy. */
  loseState(who: 'app' | 'cli'): void {
    const file = this.sim.backend === 'github' ? { app: 'sync-state.json', cli: 'cli-github-state.json' }[who] : { app: 'cloud-sync-state.json', cli: 'cli-cloud-state.json' }[who]
    for (const f of [file, `${file}.bak`]) fs.rmSync(path.join(this.userData, f), { force: true })
    // Cloud keeps the content of its bases apart: gone with them.
    if (this.sim.backend === 'cloud') fs.rmSync(path.join(this.userData, who === 'app' ? 'cloud-base-content' : 'cli-cloud-base-content'), { recursive: true, force: true })
  }

  /** What the app / the CLI still hold as "not sent" in their state files. */
  journals(): { app: string[]; cli: string[] } {
    const read = (file: string): Record<string, unknown> => {
      try {
        return JSON.parse(fs.readFileSync(path.join(this.userData, file), 'utf-8')) as Record<string, unknown>
      } catch {
        return {}
      }
    }
    const names = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v && typeof v === 'object' ? Object.keys(v) : [])
    const github = this.sim.backend === 'github'
    const app = names(read(github ? 'sync-state.json' : 'cloud-sync-state.json').ops)
    const cli = github ? read('cli-github-state.json') : ((read('settings.json').cliCloud ?? {}) as Record<string, unknown>)
    // A claim of the CLI whose upload could not be confirmed, still to be finished by its next pull or push.
    let claims: string[] = []
    try { claims = fs.readdirSync(path.join(this.userData, 'agent-locks')).filter((n) => n.endsWith('.claim')) } catch { /* none */ }
    return {
      app,
      cli: [
        ...['pendingUpserts', 'forceUpserts', 'heldUpserts', 'pendingDeletes', 'pendingDirDeletes'].flatMap((k) => names(cli[k]).map((n) => `${k}:${n}`)),
        ...claims.map((n) => `unconfirmedClaim:${n}`),
      ],
    }
  }

  /** Lets `ms` pass for the app: its debounced pushes (5 s) and any other timer due fire. */
  async runAppTimers(ms: number, arm: ArmOptions = {}): Promise<void> {
    if (!this.app) return
    this.sim.world.arm(this.appProc, arm)
    await this.sim.world.runTimers(this.appProc, ms)
  }

  /** One automatic sync cycle of the app (see the header). The returned op may be parked at a held request. */
  async tick(arm: ArmOptions = {}): Promise<Op | null> {
    if (!this.app) return null
    const { world, backend } = this.sim
    const app = this.app
    world.arm(this.appProc, arm)
    return world.exec(this.appProc, async () => {
      if (backend === 'github') {
        await app.retrySyncJournal(this.notesDir).catch(() => {})
        if (app.hasPendingRemoteMutations()) return
        await app.autoPullNotes(this.notesDir).catch(() => {})
      } else {
        if (app.hasPendingRemoteMutations()) return
        await app.pullNotes(this.notesDir).catch(() => {})
        await app.retrySyncJournal(this.notesDir).catch(() => {})
      }
    })
  }

  /** A manual / conflict pull: no head check (GitHub) — always lists. */
  async pull(arm: ArmOptions = {}): Promise<Op | null> {
    if (!this.app) return null
    const { world, backend } = this.sim
    const app = this.app
    world.arm(this.appProc, arm)
    return world.exec(this.appProc, async () => {
      if (backend === 'github') await app.retrySyncJournal(this.notesDir).catch(() => {})
      if (app.hasPendingRemoteMutations()) return
      await app.pullNotes(this.notesDir).catch(() => {})
      if (backend === 'cloud') await app.retrySyncJournal(this.notesDir).catch(() => {})
    })
  }

  appPending(): boolean {
    if (!this.app) return false
    return Boolean(this.app.hasPendingRemoteMutations()) || this.sim.world.hasTimers(this.appProc)
  }

  // ── The CLI ─────────────────────────────────────────────────────────────────

  /**
   * Runs one `noteflow <args>` as a new process (a fresh instance of the real
   * CLI module, through its main()). The returned op is finished unless `arm`
   * parks one of its requests: then the caller interleaves and `world.resume`s it.
   */
  async cli(args: string[], arm: ArmOptions = {}, cliPath = cliPathNow()): Promise<CliRun> {
    const { world } = this.sim
    const proc = world.newProc('cli', `${this.name}.cli${++this.cliSeq}`, this.env, this.notesDir, this.skewMs)
    world.arm(proc, arm)
    const run: CliRun = { proc, args, op: null as unknown as Op, exitCode: 0 }
    run.op = await world.exec(proc, async () => {
      delete require.cache[require.resolve(cliPath)]
      if (require.cache[require.resolve(cliPath)]) throw new Error('the CLI module is still cached')
      const mod = require(cliPath) as { main: () => Promise<void> }
      const argv = process.argv
      process.argv = [argv[0], cliPath, ...args]
      try {
        await mod.main()
      } catch (e) {
        if (e instanceof ProcessKilled) throw e
        const code = (e as { exitCode?: number }).exitCode
        proc.logs.push(`! ${(e as Error).message ?? String(e)}`)
        run.exitCode = typeof code === 'number' ? code : 1
      } finally {
        process.argv = argv
        process.exitCode = undefined
      }
    })
    if (run.op.state !== 'running') this.cliDone(run)
    return run
  }

  /** Runs something of the CLI module itself as a process (a piece no command line reaches: the heartbeat of a run). */
  async call(fn: (cli: Engine) => Promise<unknown>): Promise<void> {
    const proc = this.sim.world.newProc('cli', `${this.name}.cli${++this.cliSeq}`, this.env, this.notesDir, this.skewMs)
    const op = await this.sim.world.exec(proc, () => {
      const cliPath = cliPathNow()
      delete require.cache[require.resolve(cliPath)]
      if (require.cache[require.resolve(cliPath)]) throw new Error('the CLI module is still cached')
      return fn(require(cliPath) as Engine)
    })
    this.sim.world.exited(proc)
    if (op.state === 'failed') throw op.error
  }

  /** Lets a parked CLI command run to its end. */
  async cliResume(run: CliRun): Promise<void> {
    await this.sim.world.resume(run.op)
    this.cliDone(run)
  }

  private cliDone(run: CliRun): void {
    const { world } = this.sim
    if (run.op.state === 'killed' || run.proc.killed) {
      this.dropDeadLocks()
    }
    world.exited(run.proc)
    this.cliLogs.push(`$ noteflow ${run.args.join(' ')}  [${run.op.state}${run.exitCode ? ` exit ${run.exitCode}` : ''}]`, ...run.proc.logs.map((l) => `  ${l.trimEnd()}`))
  }
}

export interface CliRun {
  proc: Proc
  args: string[]
  op: Op
  exitCode: number
}
