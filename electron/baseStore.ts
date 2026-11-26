// The bases of a notes dir, shared by every process of this computer — the app,
// each command of the CLI, a development build: one store per (notes dir,
// backend, repo or account), under the CLI's settings dir:
//
//   sync-bases/<key>/state.json     what this DISK descends from (+ .bak)
//   sync-bases/<key>/content/<hash> the texts behind those bases
//
// `files[rel]` = the version of the remote the file on this disk descends from.
// It is a fact of the disk, not of each of them. Rules:
//   I1  a base moves only once the disk holds that version (or a descendant);
//   I2  file by file, as each upload is confirmed;
//   I3  plan (disk + base) and apply (disk, then base) happen under the note's
//       lock (agentLock.ts), never across a request;
//   I4  a base that moved after a listing was read is not used with it.
// `sent[rel]` = versions this disk held that are, or may be, on the remote
// without their answer having been seen: found there, they are its own.
//
// Pure logic over an injected IO, no imports: scripts/gen-cli-section-merge.cjs
// writes this module into cli/noteflow.js, so both sides read and write one format.
//
// The state files of earlier versions (sync-state.json, cli-github-state.json,
// cloud-sync-state.json, cli-cloud-state.json) are still written, each by its
// process, with `sharedBases: true`: an earlier version finds its state there,
// and its own write drops that mark, so what it did is imported (importLegacy).

export interface GithubFileBase { sha: string }
export interface CloudFileBase { seq: number; hash: string }
export type FileBase = GithubFileBase | CloudFileBase

export interface BaseStoreId {
  backend: 'github' | 'cloud'
  /** Absolute, resolved (no trailing separator). */
  notesDir: string
  /** GitHub: 'owner/repo'. Cloud: the account's user id. */
  remote: string
  /** GitHub: the repo's numeric id, when known — it survives a rename. */
  repoId?: number
}

/** A version sent from this disk and not confirmed. `stamp`: Cloud, the `updated_at` (ms) of its row. */
export interface SentVersion { hash: string; at: number; stamp?: number }

/** See BaseState.revived. */
export interface RevivedMark { at: number; anchor: string }

/** What was last read of a state file of an earlier version. */
interface LegacySeen { sig: string; entries?: Record<string, FileBase> }

export interface BaseState {
  version: 1
  backend: 'github' | 'cloud'
  notesDir: string
  remote: string
  repoId?: number
  files: Record<string, FileBase>
  sent: Record<string, SentVersion[]>
  legacy: Record<string, LegacySeen>
  /** Read from the copy (the state was unusable): it may lack bases. Cleared once they are rebuilt. */
  restored?: true
  /**
   * Section files this disk wrote back over a deletion made elsewhere (an edit
   * beat it: `keep-local`) → when (ms) and the base of the folder's note.md
   * then (`anchor`: its sha, or its Cloud seq). The proof that edit leaves:
   * once uploaded, its version is a plain base, and a note.md that drops it
   * would pass for a deletion on its way. Kept until a later note.md (another
   * base than `anchor`) that lists it is reconciled here, or the file is gone.
   * An earlier client that rewrites the store drops it (only the proof).
   */
  revived?: Record<string, RevivedMark>
}

/** Only while the saved base is one of `from` (null = none), or already `to`. */
export interface BaseMove { from: ReadonlyArray<FileBase | null>; to: FileBase | null }

/** A state file of an earlier version, as it is now. `shared`: written by this version (its bases say nothing new). */
export interface LegacySource {
  id: string
  /** Changes when the file does; '' = nothing to read. */
  sig: string
  read(): { entries: Record<string, FileBase>; shared: boolean } | null
}

const SENT_PER_FILE = 16
const REVIVED_TTL_MS = 30 * 24 * 3600_000
const SENT_TTL_MS = 7 * 24 * 3600_000
const CONTENT_GRACE_MS = 10 * 60_000
const BAK_INTERVAL_MS = 60_000
const CONTENT_NAME_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export function parseFileBase(backend: 'github' | 'cloud', v: unknown): FileBase | null {
  if (!isRecord(v)) return null
  if (backend === 'github') return typeof v.sha === 'string' && v.sha ? { sha: v.sha } : null
  const { seq, hash } = v
  return typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 0 && typeof hash === 'string' ? { seq, hash } : null
}

export function sameFileBase(a: FileBase | null | undefined, b: FileBase | null | undefined): boolean {
  if (!a || !b) return !a && !b
  if ('sha' in a) return 'sha' in b && a.sha === b.sha
  return 'seq' in b && a.seq === b.seq && a.hash === b.hash
}

export function emptyBaseState(id: BaseStoreId): BaseState {
  return {
    version: 1, backend: id.backend, notesDir: id.notesDir, remote: id.remote,
    ...(id.repoId !== undefined ? { repoId: id.repoId } : {}), files: {}, sent: {}, legacy: {},
  }
}

function cloneState(state: BaseState): BaseState {
  return {
    ...state, files: { ...state.files }, legacy: { ...state.legacy },
    sent: Object.fromEntries(Object.entries(state.sent).map(([rel, list]) => [rel, [...list]])),
    ...(state.revived ? { revived: { ...state.revived } } : {}),
  }
}

function parseBases(backend: 'github' | 'cloud', v: unknown): Record<string, FileBase> {
  const out: Record<string, FileBase> = {}
  if (!isRecord(v)) return out
  for (const [rel, raw] of Object.entries(v)) {
    const base = parseFileBase(backend, raw)
    if (base) out[rel] = base
  }
  return out
}

/** The state in `raw`, or null when it can't be used (not JSON, another shape, another backend). */
export function parseBaseState(raw: string | null, id: BaseStoreId): BaseState | null {
  if (raw === null) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(data) || data.version !== 1 || data.backend !== id.backend || !isRecord(data.files)) return null
  const state = emptyBaseState(id)
  if (id.repoId === undefined && typeof data.repoId === 'number') state.repoId = data.repoId
  state.files = parseBases(id.backend, data.files)
  if (isRecord(data.sent)) {
    for (const [rel, list] of Object.entries(data.sent)) {
      if (!Array.isArray(list)) continue
      const good: SentVersion[] = []
      for (const s of list) {
        if (!isRecord(s) || typeof s.hash !== 'string' || typeof s.at !== 'number') continue
        good.push({ hash: s.hash, at: s.at, ...(typeof s.stamp === 'number' ? { stamp: s.stamp } : {}) })
      }
      if (good.length > 0) state.sent[rel] = good
    }
  }
  if (isRecord(data.legacy)) {
    for (const [key, v] of Object.entries(data.legacy)) {
      if (!isRecord(v) || typeof v.sig !== 'string') continue
      state.legacy[key] = { sig: v.sig, ...(isRecord(v.entries) ? { entries: parseBases(id.backend, v.entries) } : {}) }
    }
  }
  if (data.restored === true) state.restored = true
  if (isRecord(data.revived)) {
    const now = Date.now()
    for (const [rel, mark] of Object.entries(data.revived)) {
      if (!isRecord(mark) || typeof mark.at !== 'number' || typeof mark.anchor !== 'string' || now - mark.at >= REVIVED_TTL_MS) continue
      ;(state.revived ??= {})[rel] = { at: mark.at, anchor: mark.anchor }
    }
  }
  return state
}

/** A section file this disk wrote back over a deletion (see BaseState.revived). Returns whether the state changed. */
export function markRevived(state: BaseState, rel: string, mark: RevivedMark): boolean {
  const now = state.revived?.[rel]
  if (now !== undefined && now.anchor === mark.anchor) return false
  ;(state.revived ??= {})[rel] = mark
  return true
}

/** Its proof is not needed any more: a later note.md that lists it was reconciled, or the file is gone. Returns whether the state changed. */
export function clearRevived(state: BaseState, rel: string): boolean {
  if (state.revived?.[rel] === undefined) return false
  delete state.revived[rel]
  if (Object.keys(state.revived).length === 0) delete state.revived
  return true
}

/** What names the store of `id`: hashed into its folder. `caseInsensitive`: the filesystem's (win32, darwin). */
export function baseStoreKeyText(id: BaseStoreId, caseInsensitive: boolean): string {
  const dir = caseInsensitive ? id.notesDir.toLowerCase() : id.notesDir
  const remote = id.backend === 'github' ? id.remote.toLowerCase() : id.remote
  return JSON.stringify([dir, id.backend, remote])
}

/** What was sent up to this version is settled; a version that is not one of them settles all. */
function settleSent(state: BaseState, rel: string, base: FileBase | null): void {
  const list = state.sent[rel]
  if (!list) return
  const i = base ? list.map((s) => s.hash).lastIndexOf('sha' in base ? base.sha : base.hash) : -1
  const left = i < 0 ? [] : list.slice(i + 1)
  if (left.length > 0) state.sent[rel] = left
  else delete state.sent[rel]
}

/**
 * Applies `moves` in place; returns whether anything changed. One whose base
 * another process moved meanwhile (none of `from`) is left: what that process
 * recorded came after what this one saw. Cloud's seq says it by itself.
 */
export function applyBaseMoves(state: BaseState, moves: Iterable<readonly [string, BaseMove]>): boolean {
  let changed = false
  for (const [rel, { from, to }] of moves) {
    const now = state.files[rel] ?? null
    if (sameFileBase(now, to)) {
      if (state.sent[rel]) {
        settleSent(state, rel, to)
        changed = true
      }
      continue
    }
    const newer = now !== null && to !== null && 'seq' in now && 'seq' in to && to.seq > now.seq
    if (!newer && !from.some((f) => sameFileBase(f, now))) continue
    if (to === null) delete state.files[rel]
    else state.files[rel] = to
    settleSent(state, rel, to)
    changed = true
  }
  return changed
}

/** Before a version of `rel` this disk holds is sent. Returns whether the state changed. */
export function addSent(state: BaseState, rel: string, version: SentVersion): boolean {
  const list = (state.sent[rel] ?? []).filter((s) => version.at - s.at < SENT_TTL_MS)
  if (list.some((s) => s.hash === version.hash && s.stamp === version.stamp)) return false
  state.sent[rel] = [...list, version].slice(-SENT_PER_FILE)
  return true
}

/** The remote refused it, or it certainly never got there. */
export function dropSent(state: BaseState, rel: string, hash: string, stamp?: number): boolean {
  const list = state.sent[rel]
  if (!list) return false
  const left = list.filter((s) => s.hash !== hash || (stamp !== undefined && s.stamp !== stamp))
  if (left.length === list.length) return false
  if (left.length > 0) state.sent[rel] = left
  else delete state.sent[rel]
  return true
}

/**
 * Takes the bases of state files of earlier versions, in place. Of each file
 * whose entry is new there (of an untrusted source — a copy this version wrote —
 * only one the disk is exactly): the only base known; of several, the one this disk
 * is exactly (`isLocal`); else the older one on Cloud (a smaller seq: at worst
 * a merge), none on GitHub (a blob sha says nothing of order).
 */
export function importLegacy(
  state: BaseState,
  sources: ReadonlyArray<{ id: string; sig: string; entries: Record<string, FileBase> | null; keep: boolean; trusted?: boolean }>,
  isLocal: (rel: string, base: FileBase) => boolean,
): void {
  const found = new Map<string, FileBase[]>()
  for (const { id, sig, entries, keep, trusted = true } of sources) {
    const seen = state.legacy[id]?.entries
    for (const [rel, base] of Object.entries(entries ?? {})) {
      if (seen && sameFileBase(seen[rel], base)) continue
      if (!trusted && !isLocal(rel, base)) continue
      const list = found.get(rel) ?? []
      if (!list.some((b) => sameFileBase(b, base))) list.push(base)
      found.set(rel, list)
    }
    // (An entry an earlier version dropped is not followed: a base it had is still one this disk held.)
    if (sig === '') delete state.legacy[id]
    else state.legacy[id] = { sig, ...(keep && entries ? { entries } : {}) }
  }
  const pick = (from: FileBase[]): FileBase | null => {
    if (from.length === 1) return from[0]
    if (state.backend === 'github') return null
    return from.reduce((a, b) => ((b as CloudFileBase).seq < (a as CloudFileBase).seq ? b : a))
  }
  for (const [rel, list] of found) {
    const known = state.files[rel]
    const all = known && !list.some((b) => sameFileBase(b, known)) ? [...list, known] : list
    const exact = all.length > 1 ? all.filter((b) => isLocal(rel, b)) : all
    const next = pick(exact.length > 0 ? exact : all)
    if (next) state.files[rel] = next
    else delete state.files[rel]
  }
}

export interface BaseStoreIo {
  /** null = not there; throws when it can't be read. */
  readText(file: string): string | null
  /** Replaces the file in one step (Windows' refusals retried). Throws. */
  writeAtomic(file: string, text: string): void
  /** Changes when the file does; '' = not there. */
  signature(file: string): string
  mtimeMs(file: string): number
  touch(file: string): void
  mkdirp(dir: string): void
  rename(from: string, to: string): void
  /** Recursive, best effort. */
  remove(target: string): void
  list(dir: string): string[]
  /** Runs `fn` holding the lock `name`; `held` false when it could not be had. */
  withLock<T>(name: string, fn: (held: boolean) => T): T
  sha256(text: string): string
  gitBlobSha(text: string): string
  now(): number
  warn(text: string): void
  caseInsensitive: boolean
  sep: string
}

export interface BaseStoreOptions {
  /** `<CLI settings dir>/sync-bases`. */
  root: string
  id: BaseStoreId
  /** The state files of earlier versions, as they are now. */
  legacy: () => LegacySource[]
  /** Is the file on this disk exactly that version? */
  isLocal: (rel: string, base: FileBase) => boolean
  /**
   * Cloud: where the texts of the bases are kept — the folder this process used
   * before first (written, pruned), the other process' after it (read). Default: the store's.
   */
  contentDirs?: string[]
}

/** The lock of the store could not be had: nothing was written (the caller keeps its changes and tries again later). */
export class BaseStoreBusyError extends Error {
  constructor() {
    super('the shared base state is busy')
    this.name = 'BaseStoreBusyError'
  }
}

/** The state file is there and can't be read now (Windows, while another process replaces it): nothing is decided from it. */
export class BaseStoreUnavailableError extends Error {
  constructor(detail: string) {
    super(`the shared base state can't be read now (${detail})`)
    this.name = 'BaseStoreUnavailableError'
  }
}

export interface BaseStore {
  readonly key: string
  readonly id: BaseStoreId
  /**
   * The state as it is on disk (read again only when it changed). `maxAgeMs`: a
   * reading this recent is good enough (no stat) — never inside a note's lock.
   * Throws BaseStoreUnavailableError when it can't be read and nothing was read before;
   * with a reading of before, that one — and `stale` says so.
   */
  read(maxAgeMs?: number): BaseState
  /** The last read could not read the file (what it gave is an earlier reading): nothing destructive is decided on it. */
  readonly stale: boolean
  /** Read-modify-write under the lock; `change` answers whether it changed anything. Throws BaseStoreBusyError without it. */
  update(change: (state: BaseState) => boolean): BaseState
  /** Starts over with no base: another remote or account, or the notes replaced. Throws when it can't be written. */
  reset(): void
  /** Keeps the text behind a base (best effort). */
  putContent(text: string): void
  /** The text behind a base hash (GitHub: blob sha), verified; null = unknown. */
  getContent(hash: string): string | null
  hasContent(hash: string): boolean
  /** Drops the texts no base needs (`keep`: the hashes of the bases), never a recent one. */
  pruneContent(keep: ReadonlySet<string>): number
}

/** The legacy state files are looked at again at most this often (only earlier versions write them). */
const LEGACY_CHECK_MS = 2000

export function openBaseStore(io: BaseStoreIo, opts: BaseStoreOptions): BaseStore {
  const { id } = opts
  const join = (...parts: string[]): string => parts.join(io.sep)
  const key = io.sha256(baseStoreKeyText(id, io.caseInsensitive)).slice(0, 32)
  const dir = join(opts.root, key)
  const file = join(dir, 'state.json')
  // Cloud: the texts stay where this process kept them before (an earlier version
  // merges with them); the folder of the other process is read too. GitHub: in the store.
  const contentDir = opts.contentDirs?.[0] ?? join(dir, 'content')
  const lockName = `:sync-bases-${key}`
  let cached: { sig: string; state: BaseState; at: number } | null = null
  let legacyOk: string | null = null // the signatures of the legacy files already looked at
  let legacyAt = -Infinity
  let lastBak = 0
  let contentDirMade = false // (the folder of the texts, made by this process)
  let stale = false // the last read could not read the file

  /** null = not there; throws BaseStoreUnavailableError when it is there and can't be read. */
  const textOf = (f: string): string | null => {
    try {
      return io.readText(f)
    } catch (e) {
      throw new BaseStoreUnavailableError(String(e))
    }
  }
  const maybeText = (f: string): string | null => {
    try {
      return io.readText(f)
    } catch {
      return null
    }
  }
  /**
   * From disk. `missing`: neither it nor a usable copy; `corrupt`: it was read and is
   * not a state (only then is its copy used and it kept aside). Throws
   * BaseStoreUnavailableError when it can't be read now.
   */
  const load = (): { state: BaseState; missing: boolean; corrupt: boolean; copy: boolean } => {
    const sig = io.signature(file)
    if (cached && sig !== '' && cached.sig === sig) {
      cached.at = io.now()
      return { state: cached.state, missing: false, corrupt: false, copy: false }
    }
    const raw = sig === '' ? null : textOf(file)
    const main = parseBaseState(raw, id)
    if (main) {
      cached = { sig, state: main, at: io.now() }
      return { state: main, missing: false, corrupt: false, copy: false }
    }
    cached = null
    const corrupt = raw !== null
    const copy = parseBaseState(maybeText(`${file}.bak`), id)
    if (!copy) return { state: emptyBaseState(id), missing: true, corrupt, copy: false }
    io.warn('[sync] the shared base state is missing or unreadable: using its copy')
    copy.restored = true
    return { state: copy, missing: false, corrupt, copy: true }
  }
  /** Only under the lock. */
  const save = (state: BaseState, corrupt: boolean, fresh = false): void => {
    io.mkdirp(dir)
    const json = JSON.stringify(state)
    const now = io.now()
    if (corrupt) {
      // Kept aside, never overwritten.
      try {
        io.rename(file, `${file}.corrupt-${now}`)
      } catch { /* replaced below */ }
    }
    if (fresh) io.writeAtomic(`${file}.bak`, json)
    io.writeAtomic(file, json)
    cached = { sig: io.signature(file), state, at: now }
    if (!fresh && now >= lastBak && now - lastBak < BAK_INTERVAL_MS) return
    lastBak = now
    if (fresh) return
    try {
      io.writeAtomic(`${file}.bak`, json)
    } catch { /* the main file is what counts */ }
  }
  /** The bases of another name of the same repo (renamed, transferred), when its id says so. */
  const renamed = (): BaseState | null => {
    if (id.backend !== 'github' || id.repoId === undefined) return null
    const ofDir = (notesDir: string): string => baseStoreKeyText({ ...id, notesDir, remote: '' }, io.caseInsensitive)
    for (const name of io.list(opts.root)) {
      if (name === key) continue
      const raw = maybeText(join(opts.root, name, 'state.json'))
      const other = parseBaseState(raw, { ...id, repoId: undefined })
      if (!other || other.repoId !== id.repoId) continue
      const saved = JSON.parse(raw as string) as { notesDir?: unknown }
      if (typeof saved.notesDir === 'string' && ofDir(saved.notesDir) === ofDir(id.notesDir)) return { ...other, repoId: id.repoId }
    }
    return null
  }
  /** The state with what earlier versions left since it was last looked at; null = nothing to take. */
  const imported = (loaded: { state: BaseState; missing: boolean }, sources: LegacySource[]): BaseState | null => {
    const known = loaded.state.legacy
    const wanted = sources.filter((s) => s.sig !== '' && (loaded.missing || known[s.id]?.sig !== s.sig))
    if (wanted.length === 0 && !loaded.missing) return null
    const take = []
    for (const s of wanted) {
      const got = s.read()
      if (got === null) continue // unreadable now, or of another remote: looked at again when it changes
      // Written by this version: nothing new in it, unless there is nothing else (the store was lost).
      if (got.shared && !loaded.missing && !known[s.id]) continue
      take.push({
        id: s.id, sig: got.shared ? '' : s.sig, keep: !got.shared,
        entries: got.shared && !loaded.missing ? null : got.entries,
        // A copy this version wrote may be behind the store that was lost: only what the disk is exactly.
        trusted: !got.shared,
      })
    }
    const from = loaded.missing ? renamed() : null
    if (take.length === 0 && !from) return null
    const state = cloneState(from ?? loaded.state)
    importLegacy(state, take, opts.isLocal)
    return state
  }

  const read = (maxAgeMs = 0): BaseState => {
    const now = io.now()
    if (cached && maxAgeMs > 0 && now >= cached.at && now - cached.at <= maxAgeMs) return cached.state
    let loaded: ReturnType<typeof load>
    try {
      loaded = load()
      stale = false
    } catch (e) {
      stale = true
      if (cached) return cached.state
      throw e
    }
    // (Only earlier versions write those: for a recent-enough reading, looked at now and then.)
    if (maxAgeMs > 0 && !loaded.copy && !loaded.missing && legacyOk !== null && now >= legacyAt && now - legacyAt < LEGACY_CHECK_MS) return loaded.state
    legacyAt = now
    const sources = opts.legacy()
    const sigs = JSON.stringify(sources.map((s) => [s.id, s.sig]))
    if (!loaded.copy && legacyOk === sigs) return loaded.state
    if (!loaded.missing && !loaded.copy && imported(loaded, sources) === null) {
      legacyOk = sigs
      return loaded.state
    }
    // Saved only under the lock; without it what was found is used, and looked at again next time.
    return io.withLock(lockName, (held) => {
      const again = held ? load() : loaded
      const next = imported(again, sources) ?? (again.copy ? cloneState(again.state) : null)
      if (next === null) {
        if (held) legacyOk = sigs // (nothing anywhere: nothing to save until there is a base)
        return again.state
      }
      if (!held) return next
      try {
        save(next, again.corrupt)
        legacyOk = sigs
      } catch (e) {
        io.warn(`[sync] could not write the shared base state: ${String(e)}`)
      }
      return next
    })
  }

  const update = (change: (state: BaseState) => boolean): BaseState => {
    read()
    return io.withLock(lockName, (held) => {
      // Never written without the lock: what another process saved with it would be lost.
      if (!held) throw new BaseStoreBusyError()
      const loaded = load()
      const state = cloneState(loaded.state)
      if (!change(state)) return loaded.state
      save(state, loaded.corrupt)
      return state
    })
  }

  const textDirs = (): string[] => [contentDir, ...(opts.contentDirs?.slice(1) ?? [])]
  return {
    key,
    id,
    read,
    get stale() {
      return stale
    },
    update,
    reset: () => {
      const state = emptyBaseState(id)
      // What the state files of earlier versions say now is of before this reset.
      for (const s of opts.legacy()) if (s.sig !== '') state.legacy[s.id] = { sig: s.sig }
      io.withLock(lockName, (held) => {
        if (!held) throw new BaseStoreBusyError()
        save(state, false, true)
        if (!opts.contentDirs) {
          io.remove(contentDir)
          contentDirMade = false
        }
      })
      legacyOk = null
    },
    putContent: (content) => {
      const target = join(contentDir, id.backend === 'github' ? io.gitBlobSha(content) : io.sha256(content))
      try {
        // Referenced again from now: young again for the prune's grace period.
        if (io.signature(target) !== '') {
          io.touch(target)
          return
        }
        try {
          if (!contentDirMade) io.mkdirp(contentDir)
          contentDirMade = true
          io.writeAtomic(target, content)
        } catch {
          io.mkdirp(contentDir) // (removed meanwhile: made again, once)
          io.writeAtomic(target, content)
        }
      } catch { /* only a text to merge with is lost */ }
    },
    getContent: (hash) => {
      if (!CONTENT_NAME_RE.test(hash)) return null
      for (const where of textDirs()) {
        const content = maybeText(join(where, hash))
        if (content !== null && (id.backend === 'github' ? io.gitBlobSha(content) : io.sha256(content)) === hash) return content
      }
      return null
    },
    hasContent: (hash) => CONTENT_NAME_RE.test(hash) && textDirs().some((where) => io.signature(join(where, hash)) !== ''),
    pruneContent: (keep) => {
      // No base known is far more likely a state that could not be read.
      if (keep.size === 0) return 0
      const now = io.now()
      let removed = 0
      for (const name of io.list(contentDir)) {
        if (keep.has(name)) continue
        try {
          if (now - io.mtimeMs(join(contentDir, name)) < CONTENT_GRACE_MS) continue
          io.remove(join(contentDir, name))
          removed++
        } catch { /* gone meanwhile */ }
      }
      return removed
    },
  }
}

/** Removes every store of this notes dir and backend, whatever its remote, except `keep` (a key): its notes belong to another one now. */
export function forgetStoresOfDir(io: BaseStoreIo, root: string, backend: 'github' | 'cloud', notesDir: string, keep?: string): void {
  const norm = (dir: string): string => (io.caseInsensitive ? dir.toLowerCase() : dir)
  for (const name of io.list(root)) {
    if (name === keep) continue
    let data: unknown = null
    try {
      data = JSON.parse(io.readText([root, name, 'state.json'].join(io.sep)) ?? 'null')
    } catch {
      continue
    }
    if (isRecord(data) && data.backend === backend && typeof data.notesDir === 'string' && norm(data.notesDir) === norm(notesDir)) {
      io.remove([root, name].join(io.sep))
    }
  }
}
