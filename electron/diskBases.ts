// The app's side of the base store (baseStore.ts): the disk, the locks of the
// CLI's settings dir, and the copy of the bases each sync engine works with
// (BaseView). The CLI's counterpart is in cli/noteflow.js ("Shared bases").
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createHash, randomBytes } from 'crypto'
import { agentLockDirFor, releaseAgentLock, tryAgentLock, type AgentLockEnv } from './agentLock'
import { cliSettingsPath } from './cliConnectLogic'
import { writeFileAtomicSync } from './settingsFile'
import { gitBlobSha } from './mirrorPlan'
import { hashForBase } from './cloudSyncLogic'
import { normalizeNotesDir, sameNotesDir } from './syncOrigin'
import {
  BaseStoreUnavailableError,
  applyBaseMoves,
  forgetStoresOfDir,
  openBaseStore,
  parseFileBase,
  sameFileBase,
  type BaseMove,
  type BaseState,
  type BaseStore,
  type BaseStoreIo,
  type FileBase,
  type LegacySource,
} from './baseStore'

/**
 * How long the main process may wait for the lock of the store (held for
 * milliseconds; a dead holder's is taken over at once). Busy after it: nothing is
 * written, the caller keeps its changes and tries again a moment later.
 */
const STORE_LOCK_WAIT_MS = 60

/** At most this many writes of the sent versions wait for the lock (the oldest go first). */
const MAX_QUEUED_ALSO = 500
const STORE_LOCK_RETRY_MS = 5

function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

// Lock folders already there (made once per process: a lock is taken per note on every pull).
const lockDirsMade = new Set<string>()

export function nodeAgentLockEnv(): AgentLockEnv {
  return {
    io: {
      mkdirp: (dir) => {
        if (lockDirsMade.has(dir) && fs.existsSync(dir)) return
        fs.mkdirSync(dir, { recursive: true })
        lockDirsMade.add(dir)
      },
      createExclusive: (file, text) => { fs.writeFileSync(file, text, { encoding: 'utf-8', flag: 'wx' }) },
      readText: (file) => fs.readFileSync(file, 'utf-8'),
      mtimeMs: (file) => fs.statSync(file).mtimeMs,
      unlink: (file) => { fs.unlinkSync(file) },
    },
    lockDir: agentLockDirFor(process.platform, process.env, os.homedir()),
    pid: process.pid,
    host: os.hostname(),
    now: () => Date.now(),
    newToken: () => randomBytes(8).toString('hex'),
    pidAlive: (pid) => {
      try {
        process.kill(pid, 0)
        return true
      } catch (err) {
        return (err as NodeJS.ErrnoException | null)?.code === 'EPERM'
      }
    },
  }
}

/**
 * Runs `work` holding the lock of a note folder, without waiting for it: a pull
 * plans and applies a folder under it. Null = busy (another process of this
 * computer is writing that note): the folder is left for the next cycle. With no
 * folder for the locks nobody holds any: it runs.
 */
export function withNoteLockNow<T>(dirname: string, work: () => T): { value: T } | null {
  const lock = takeNoteLock(dirname)
  if (!lock) return null
  try {
    return { value: work() }
  } finally {
    lock.release()
  }
}

/** withNoteLockNow for a block that is not one function (synchronous all the same: nothing awaited before release). */
export function takeNoteLock(dirname: string): { release: () => void } | null {
  const env = nodeAgentLockEnv()
  let attempt = tryAgentLock(env, dirname)
  if (attempt.status === 'busy' && attempt.clearedStale) attempt = tryAgentLock(env, dirname)
  if (attempt.status === 'busy') return null
  if (attempt.status === 'unavailable') return { release: () => {} }
  const { lock } = attempt
  return { release: () => releaseAgentLock(env, lock) }
}

function withStoreLock<T>(name: string, fn: (held: boolean) => T): T {
  const env = nodeAgentLockEnv()
  const asked = Number(process.env.NOTEFLOW_STATE_LOCK_WAIT_MS) // test hook, the CLI's
  let sleeps = Math.ceil((asked > 0 ? asked : STORE_LOCK_WAIT_MS) / STORE_LOCK_RETRY_MS)
  for (;;) {
    const attempt = tryAgentLock(env, name)
    if (attempt.status === 'taken') {
      try {
        return fn(true)
      } finally {
        releaseAgentLock(env, attempt.lock)
      }
    }
    if (attempt.status === 'unavailable' || sleeps-- <= 0) return fn(false)
    if (!attempt.clearedStale) pause(STORE_LOCK_RETRY_MS)
  }
}

export const baseStoreIo: BaseStoreIo = {
  readText: (file) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return fs.readFileSync(file, 'utf-8')
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null
        if (attempt >= 5) throw err
        pause(STORE_LOCK_RETRY_MS) // Windows, while another process replaces it
      }
    }
  },
  writeAtomic: (file, text) => {
    // A file not there yet (the text of a base, mostly: many in a first pull) has
    // nothing to resolve nor to keep: written aside and put in place.
    if (fs.existsSync(file)) return writeFileAtomicSync(file, text)
    const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`)
    try {
      fs.writeFileSync(tmp, text, { encoding: 'utf-8', mode: 0o600, flag: 'wx' })
      fs.renameSync(tmp, file)
    } catch (err) {
      try {
        fs.unlinkSync(tmp)
      } catch { /* never made */ }
      throw err
    }
  },
  signature: (file) => {
    try {
      const st = fs.statSync(file)
      return `${st.mtimeMs}:${st.size}:${st.ino}`
    } catch {
      return ''
    }
  },
  mtimeMs: (file) => fs.statSync(file).mtimeMs,
  touch: (file) => {
    const now = new Date()
    fs.utimesSync(file, now, now)
  },
  mkdirp: (dir) => { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }) },
  rename: (from, to) => { fs.renameSync(from, to) },
  remove: (target) => {
    try {
      fs.rmSync(target, { recursive: true, force: true })
    } catch { /* in use: tried again next time */ }
  },
  list: (dir) => {
    try {
      return fs.readdirSync(dir)
    } catch {
      return []
    }
  },
  withLock: withStoreLock,
  sha256: (text) => createHash('sha256').update(text, 'utf8').digest('hex'),
  gitBlobSha,
  now: () => Date.now(),
  warn: (text) => console.warn(text),
  caseInsensitive: process.platform === 'win32' || process.platform === 'darwin',
  sep: path.sep,
}

function cliSettingsDir(): string {
  return path.dirname(cliSettingsPath(process.platform, process.env, os.homedir()))
}

export function syncBasesRoot(): string {
  return path.join(cliSettingsDir(), 'sync-bases')
}

const realDirs = new Map<string, string>()

/**
 * The notes dir as the stores name it: the real one (links, drive letters and short
 * names resolved) — of a dir not created yet, its nearest existing parent's, plus
 * the rest as written, so that the name does not change once it exists. The CLI
 * does the same.
 */
export function storeNotesDir(notesDir: string): string {
  const known = realDirs.get(notesDir)
  if (known) return known
  const full = normalizeNotesDir(notesDir)
  const rest: string[] = []
  for (let at = full; ; at = path.dirname(at)) {
    try {
      const real = normalizeNotesDir(path.join(fs.realpathSync.native(at), ...rest))
      if (rest.length === 0) realDirs.set(notesDir, real)
      return real
    } catch {
      if (path.dirname(at) === at) return full
      rest.unshift(path.basename(at))
    }
  }
}

/**
 * A state file of an earlier version as a source of bases. `ownSig`: its signature
 * as this process last wrote it (nothing new in it). `here` false = maybe of other
 * notes: only the bases this disk is exactly are taken.
 */
function legacySource(
  file: string,
  ownSig: string,
  isLocal: (rel: string, base: FileBase) => boolean,
  parse: (data: Record<string, unknown>) => { here: boolean; bases: Record<string, FileBase> } | null,
): LegacySource {
  const sig = baseStoreIo.signature(file)
  return {
    id: file,
    sig: sig === ownSig ? '' : sig,
    read: () => {
      try {
        const data = JSON.parse(baseStoreIo.readText(file) ?? 'null') as unknown
        if (typeof data !== 'object' || data === null || Array.isArray(data)) return null
        const obj = data as Record<string, unknown>
        const got = parse(obj)
        if (!got) return null
        const entries = got.here ? got.bases : Object.fromEntries(Object.entries(got.bases).filter(([rel, base]) => isLocal(rel, base)))
        return { entries, shared: obj.sharedBases === true }
      } catch {
        return null
      }
    },
  }
}

/** `shas` of a GitHub state file, as bases. */
export function shaBases(v: unknown): Record<string, FileBase> {
  const out: Record<string, FileBase> = {}
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out
  for (const [rel, sha] of Object.entries(v)) if (typeof sha === 'string' && sha) out[rel] = { sha }
  return out
}

/** `bases` of a Cloud state file. */
export function cloudBases(v: unknown): Record<string, FileBase> {
  const out: Record<string, FileBase> = {}
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out
  for (const [rel, raw] of Object.entries(v)) {
    const base = parseFileBase('cloud', raw)
    if (base) out[rel] = base
  }
  return out
}

/** Was this state file of the CLI written for these notes? One from before it said so: for the default dir. */
function ofThisDir(data: Record<string, unknown>, notesDir: string, defaultDir: string): boolean {
  if (typeof data.notesDir === 'string') return sameNotesDir(data.notesDir, notesDir)
  return data.notesDir === undefined && sameNotesDir(notesDir, defaultDir)
}

export interface AppStoreOptions {
  backend: 'github' | 'cloud'
  notesDir: string
  defaultDir: string
  /** GitHub: owner/repo. Cloud: user id. */
  remote: string
  repoId?: number
  userData: string
  /** The bases of the app's own state file, when it describes this remote (else null). */
  ownBases: (data: Record<string, unknown>) => Record<string, FileBase> | null
  /** Its signature as this process last wrote it. */
  ownSig: () => string
}

export function openAppBaseStore(o: AppStoreOptions): BaseStore {
  const ownFile = path.join(o.userData, o.backend === 'github' ? 'sync-state.json' : 'cloud-sync-state.json')
  const cliFile = path.join(cliSettingsDir(), o.backend === 'github' ? 'cli-github-state.json' : 'cli-cloud-state.json')
  const ofCli = (data: Record<string, unknown>): { here: boolean; bases: Record<string, FileBase> } | null => {
    const here = ofThisDir(data, o.notesDir, o.defaultDir)
    if (o.backend === 'cloud') return data.userId === o.remote ? { here, bases: cloudBases(data.bases) } : null
    return `${String(data.owner)}/${String(data.repo)}`.toLowerCase() === o.remote.toLowerCase() ? { here, bases: shaBases(data.shas) } : null
  }
  const ofApp = (data: Record<string, unknown>): { here: boolean; bases: Record<string, FileBase> } | null => {
    const bases = o.ownBases(data)
    return bases && { here: true, bases }
  }
  const isLocal = (rel: string, base: FileBase): boolean => {
    try {
      const text = fs.readFileSync(path.join(o.notesDir, rel), 'utf-8')
      return 'sha' in base ? gitBlobSha(text) === base.sha : hashForBase(rel, text) === base.hash
    } catch {
      return false
    }
  }
  return openBaseStore(baseStoreIo, {
    root: syncBasesRoot(),
    id: {
      backend: o.backend, notesDir: storeNotesDir(o.notesDir), remote: o.remote, ...(o.repoId !== undefined ? { repoId: o.repoId } : {}),
    },
    legacy: () => [legacySource(ownFile, o.ownSig(), isLocal, ofApp), legacySource(cliFile, '', isLocal, ofCli)],
    isLocal,
    ...(o.backend === 'cloud'
      ? { contentDirs: [path.join(o.userData, 'cloud-base-content'), path.join(cliSettingsDir(), 'cli-cloud-base-content')] }
      : {}),
  })
}

/** Every store of this notes dir and backend but `keep`'s: they no longer describe these notes. */
export function forgetAppStores(backend: 'github' | 'cloud', notesDir: string, keep?: string): void {
  forgetStoresOfDir(baseStoreIo, syncBasesRoot(), backend, storeNotesDir(notesDir), keep)
}

/**
 * The bases an engine works with: a plain record it reads and edits, kept equal
 * to the store. `pull` brings what other processes moved (its own unsaved edits
 * stay on top); `push` saves its edits, each one only while nobody moved that
 * base meanwhile.
 */
export class BaseView<T> {
  private seen: Record<string, FileBase> = {}
  private from: BaseState | null = null
  /** What else went with a push that could not be saved (the sent versions): it goes with the next one, in order. */
  private queued: Array<(state: BaseState) => boolean> = []

  constructor(
    readonly store: BaseStore,
    private readonly toBase: (value: T) => FileBase,
    private readonly ofBase: (base: FileBase) => T,
  ) {}

  private moves(current: Readonly<Record<string, T>>): Array<[string, BaseMove]> {
    const out: Array<[string, BaseMove]> = []
    for (const rel of Object.keys(current)) {
      const to = this.toBase(current[rel])
      if (!sameFileBase(this.seen[rel], to)) out.push([rel, { from: [this.seen[rel] ?? null], to }])
    }
    for (const rel of Object.keys(this.seen)) if (current[rel] === undefined) out.push([rel, { from: [this.seen[rel]], to: null }])
    return out
  }

  private taken(state: BaseState, files: Readonly<Record<string, FileBase>> = state.files): Record<string, T> {
    this.from = state
    this.seen = state.files
    const out: Record<string, T> = {}
    for (const rel of Object.keys(files)) out[rel] = this.ofBase(files[rel])
    return out
  }

  /** The last pull could not read the store (what the view has is of before): nothing destructive is decided on it. */
  get stale(): boolean {
    return this.store.stale
  }

  /**
   * `maxAgeMs`: a reading this recent is good enough — never inside a note's lock.
   * The store unreadable for a moment: what this view has (and `stale`).
   */
  pull(current: Record<string, T>, maxAgeMs = 0): Record<string, T> {
    let state: BaseState
    try {
      state = this.store.read(maxAgeMs)
    } catch (err) {
      if (err instanceof BaseStoreUnavailableError) return current
      throw err
    }
    if (state === this.from) return current
    const moves = this.from ? this.moves(current) : []
    const next: BaseState = { ...state, files: { ...state.files }, sent: {} }
    applyBaseMoves(next, moves)
    return this.taken(state, next.files)
  }

  /**
   * `also`: what else goes in the same write (the sent versions). Throws when it can't
   * be saved — BaseStoreBusyError without the lock: the edits stay here, and `also`
   * goes with the next push (the changes of the sent versions are idempotent).
   */
  push(current: Record<string, T>, also?: (state: BaseState) => boolean): Record<string, T> {
    if (also) this.queued = [...this.queued, also].slice(-MAX_QUEUED_ALSO)
    const mine = this.from ? current : this.pull(current)
    const moves = this.moves(mine)
    const extra = this.queued
    if (moves.length === 0 && extra.length === 0) return mine
    const next = this.taken(this.store.update((s) => {
      const moved = applyBaseMoves(s, moves)
      let changed = false
      for (const change of extra) changed = change(s) || changed
      return changed || moved
    }))
    this.queued = this.queued.slice(extra.length)
    return next
  }
}

/** The note files the CLI has not been able to upload to Cloud yet, for this account (cliCloud.pendingUpserts in its settings.json). */
export function cliCloudPending(userId: string | null): Set<string> {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(cliSettingsDir(), 'settings.json'), 'utf-8')) as {
      cliCloud?: { userId?: unknown; pendingUpserts?: unknown } | null
    }
    const c = data?.cliCloud
    if (!c || !userId || c.userId !== userId || !Array.isArray(c.pendingUpserts)) return new Set()
    return new Set(c.pendingUpserts.filter((rel): rel is string => typeof rel === 'string'))
  } catch {
    return new Set()
  }
}

/** Is the repo of a state file of the CLI the connected one? GitHub's owner/repo names ignore case (as the base store's key). */
function sameGithubRepo(data: { owner?: unknown; repo?: unknown } | null | undefined, remote: { owner: string; repo: string }): boolean {
  return typeof data?.owner === 'string' && typeof data.repo === 'string' &&
    data.owner.toLowerCase() === remote.owner.toLowerCase() && data.repo.toLowerCase() === remote.repo.toLowerCase()
}

/**
 * The note files the CLI has not been able to upload to GitHub yet, for this repo and
 * notes dir (pendingUpserts of its cli-github-state.json; without its notes dir, none).
 * Best effort: unreadable → none.
 */
export function cliGithubPending(remote: { owner: string; repo: string; notesDir: string }): Set<string> {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(cliSettingsDir(), 'cli-github-state.json'), 'utf-8')) as {
      owner?: unknown; repo?: unknown; notesDir?: unknown; pendingUpserts?: unknown
    }
    if (!sameGithubRepo(data, remote) || !Array.isArray(data.pendingUpserts)) return new Set()
    if (typeof data.notesDir !== 'string' || storeNotesDir(data.notesDir) !== storeNotesDir(remote.notesDir)) return new Set()
    return new Set(data.pendingUpserts.filter((rel): rel is string => typeof rel === 'string'))
  } catch {
    return new Set()
  }
}

/**
 * The note folders `noteflow delete` removed from this disk and has not deleted
 * on the remote yet (its `pendingDirDeletes`, written BEFORE the folder goes),
 * each with the versions it is deleting: settings.json's cliCloud for this
 * account (path → seq), or cli-github-state.json for this repo and notes dir
 * (path → blob sha; without its notes dir, none). The app does not download such
 * a folder again while the remote still holds exactly those versions — it would
 * undo that deletion before the CLI resumes it ('noteflow push' / 'pull') — see
 * cliDeletionStands. Best effort: unreadable → none.
 */
export function cliPendingDirDeletes(
  remote: { backend: 'cloud'; userId: string | null } | { backend: 'github'; owner: string; repo: string; notesDir: string },
): Map<string, Record<string, string | number>> {
  const out = new Map<string, Record<string, string | number>>()
  const versions = (v: unknown): Record<string, string | number> => {
    const res: Record<string, string | number> = {}
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [rel, x] of Object.entries(v)) if (typeof x === 'string' || typeof x === 'number') res[rel] = x
    }
    return res
  }
  try {
    if (remote.backend === 'cloud') {
      const data = JSON.parse(fs.readFileSync(path.join(cliSettingsDir(), 'settings.json'), 'utf-8')) as {
        cliCloud?: { userId?: unknown; pendingDirDeletes?: unknown } | null
      }
      const c = data?.cliCloud
      const all = c && remote.userId && c.userId === remote.userId ? c.pendingDirDeletes : null
      if (all && typeof all === 'object') {
        for (const [dir, entry] of Object.entries(all as Record<string, unknown>)) out.set(dir, versions((entry as { rows?: unknown } | null)?.rows))
      }
      return out
    }
    const data = JSON.parse(fs.readFileSync(path.join(cliSettingsDir(), 'cli-github-state.json'), 'utf-8')) as {
      owner?: unknown; repo?: unknown; notesDir?: unknown; pendingDirDeletes?: unknown
    }
    if (!sameGithubRepo(data, remote)) return out
    if (typeof data.notesDir !== 'string' || storeNotesDir(data.notesDir) !== storeNotesDir(remote.notesDir)) return out
    if (data.pendingDirDeletes && typeof data.pendingDirDeletes === 'object') {
      for (const [dir, left] of Object.entries(data.pendingDirDeletes as Record<string, unknown>)) out.set(dir, versions(left))
    }
    return out
  } catch {
    return out
  }
}

/**
 * Does the deletion `noteflow delete` journaled for a folder (its versions,
 * cliPendingDirDeletes) still stand against what the remote holds of it now
 * (`there`: path → sha / seq, alive files only)? Not when anything there is
 * another version, or a file it did not delete: somebody wrote the note since
 * — that edit beats the deletion, the note comes back here (and the CLI drops
 * the entry when it resumes it).
 */
export function cliDeletionStands(versions: Readonly<Record<string, string | number>>, there: ReadonlyMap<string, string | number>): boolean {
  for (const [rel, v] of there) if (versions[rel] !== v) return false
  return true
}

/** What the CLI gave up sending is not waited for longer than this (SENDING_STALE_MS in cli/noteflow.js). */
const CLI_SENDING_STALE_MS = 5 * 60_000

/** The files of a note folder a command of the CLI is sending right now (the '<folder>.<token>.sending' marks next to the locks). */
export function cliSending(dirname: string): Set<string> {
  const out = new Set<string>()
  const { lockDir, host, pidAlive } = nodeAgentLockEnv()
  const prefix = `${encodeURIComponent(dirname)}.`
  for (const name of baseStoreIo.list(lockDir)) {
    if (!name.startsWith(prefix) || !name.endsWith('.sending')) continue
    try {
      const info = JSON.parse(fs.readFileSync(path.join(lockDir, name), 'utf-8')) as Record<string, unknown>
      const age = Date.now() - Date.parse(String(info.at))
      if (!(age >= -CLI_SENDING_STALE_MS && age <= CLI_SENDING_STALE_MS) || info.unsent === true || !Array.isArray(info.files)) continue
      if (info.host === host && Number.isInteger(info.pid) && !pidAlive(info.pid as number)) continue
      for (const f of info.files) if (typeof f === 'string') out.add(f)
    } catch { /* gone meanwhile */ }
  }
  return out
}
