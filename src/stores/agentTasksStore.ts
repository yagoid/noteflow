import { create } from 'zustand'
import {
  DEFAULT_AGENT_TASK_SETTINGS,
  agentIdsIn,
  type AgentBlock,
  type AgentTaskSettings,
} from '../lib/agentTasks'
import { agentMaintenanceDue, confirmedAgentDiscards, hasLiveAgentBlocks, withoutAgentMarkers } from '../lib/agentTaskUi'
import type { AgentMarkerChanges } from '../lib/agentTaskNodes'
import { hasPendingEdits } from '../lib/pendingEdits'
import { settleNoteWrites, useNotesStore } from './notesStore'

// Agent tasks, live: the `agentTasks` settings of this machine and the blocks of
// agent.md of every note an editor of this window is showing ("watched"). The
// state of a task lives on its LINE (the taskItem's attributes); this store adds
// what only the block knows — the last signal (for the derived 'no signal'),
// the progress, the question, the report.
//
//   - A note is watched while an editor shows it AND it carries some 🤖 marker
//     or the feature is on (Editor → useAgentTasksWatch), and — passively —
//     while the agents view or the title bar's list of the tasks shows its
//     project. Its blocks are read then and again on every
//     `agent-tasks:changed` of its folder. A watch nobody holds any more is
//     kept (and kept live) for AGENT_WATCH_RELEASE_GRACE_MS before its blocks
//     go: closing and reopening the list reads nothing again (an editor
//     opening a note always reads it: its forced maintenance needs a fresh
//     answer). Watches started together (watchMany) land in one update.
//   - `now` is the clock the chips derive 'no signal' and 'accepted' from. It only
//     ticks (once a minute) while some watched block is running / waiting, or
//     queued with an acceptance that can expire.
//   - "Run" (launch an agent from the app): whether this build can open a
//     terminal with the CLI (`runTerminal` / `runNode`: asked when it loads and again when the feature or the launch mode changes) and the project folder
//     of each note that asked for it (`folders`, local to this machine).
//   - "Open in Claude": this machine's name (`host`, with every read) decides
//     whether a block's Claude Desktop session is here; `openSession` asks main
//     to open it.
//   - The block follows the line: every edit of an editor that changes a
//     task's marker (an action of the report, the checkbox, an undo / redo)
//     ends in `followLines` → `reconcileTask`, so a Ctrl+Z never leaves the
//     line and agent.md saying different things. A report discarded from this
//     window comes back when an undo returns its marker (main keeps the block:
//     agentTasksFile.ts → dismissedBlocks). The writes of one note to agent.md
//     run one after another (`serial`), in the order they were asked.
//   - Maintenance (orphans + discard by age) runs after a read, with the feature
//     on only, never twice at once, never while the note has an edit waiting on
//     its debounce, and at most once a minute per note unless an editor just
//     opened it: the refresh our own write causes cannot start another round,
//     and a passive watch (the agents view, the title bar's list) only runs it
//     when it is due.
//
// Docs: `.agents/context/agent-tasks/ui.md` § "Estados en vivo: `agentTasksStore`".

const TICK_MS = 60_000
/** A write of main that found the note's lock busy (an agent's CLI was writing) is tried once more, this much later. */
const BUSY_RETRY_MS = 1500
/** Minimum gap between two maintenance rounds of one note (a round started by opening the note ignores it). */
export const AGENT_MAINTENANCE_INTERVAL_MS = 60_000
/**
 * How long a note's watch outlives its last watcher: its blocks stay (and keep
 * following `agent-tasks:changed`): the title bar's list hovered again within it
 * reads nothing again, and a note reopened shows its blocks at once (the editor
 * still reads it, for its forced maintenance).
 */
export const AGENT_WATCH_RELEASE_GRACE_MS = 60_000

interface Watch {
  /** What the IPC takes: the note folder's absolute path. */
  dirPath: string
  noteId: string
  count: number
  /** Of `count`, the watchers that OPEN the note (an editor), as opposed to the passive ones. */
  openers: number
  /** Bumped per read: a late answer never overwrites a newer one. */
  seq: number
  /** Reads in flight. */
  reading: number
  /** The next read that lands runs the maintenance regardless of its interval (an editor opened the note). */
  forceMaintain: boolean
  /** Some read of this watch has landed (its blocks are in the store). */
  loaded: boolean
  /** While nobody holds the watch: the timer that drops it at the end of the grace. */
  release: ReturnType<typeof setTimeout> | null
}

/** How a surface watches a note's agent.md. */
export interface AgentWatchOptions {
  /**
   * A surface that only SHOWS the tasks (the agents view, the title bar's
   * list): its first read runs the maintenance only when it is due by its
   * interval, not forced as an editor opening the note does.
   */
  passive?: boolean
}

/** A note to watch: its folder's absolute path and its id. */
export interface AgentWatchTarget {
  dirPath: string
  noteId: string
}

/** The project folder of a note for "Run": its path (null without one) and whether it is still there. */
export interface AgentRunFolder {
  folder: string | null
  exists: boolean
}

/** Runs a write of main again, once, when it answered `busy` (the note's lock was taken): nothing was written the first time. */
async function retryWhenBusy<T extends { ok: boolean; busy?: boolean }>(write: () => Promise<T>): Promise<T> {
  const first = await write()
  if (first.ok || !first.busy) return first
  await new Promise((resolve) => setTimeout(resolve, BUSY_RETRY_MS))
  return write()
}

/** Watched notes, by folder NAME (main and the store may spell the same path with different separators). */
const watches = new Map<string, Watch>()
/**
 * When each note's maintenance last ran (by folder name), across watches: a
 * watch dropped and started again (a passive surface reopened) still knows the
 * interval has not passed.
 */
const maintainedAt = new Map<string, number>()
/** The notes (by folder name) with a maintenance round running: never two at once, even across a watch dropped and started again. */
const maintaining = new Set<string>()
/**
 * Ids whose report THIS window discarded and that has not come back yet: an
 * undo that returns the marker is reconciled even without a block here, and
 * main brings the report back. Forgotten once it is back — from then on the
 * task is like any other.
 */
const discardedIds = new Set<string>()
/** Per note: the tail of its chain of agent.md operations (dismiss / reconcile), so they reach main in order. */
const agentOps = new Map<string, Promise<void>>()

/** Runs `op` after the operations of the same note asked before it (a failed one does not stop the next). */
function serial(noteId: string, op: () => Promise<void>): Promise<void> {
  const run = (agentOps.get(noteId) ?? Promise.resolve()).then(op)
  const tail = run.catch(() => undefined)
  agentOps.set(noteId, tail)
  void tail.then(() => { if (agentOps.get(noteId) === tail) agentOps.delete(noteId) })
  return run
}
let loadPromise: Promise<void> | null = null
let ticker: ReturnType<typeof setInterval> | null = null
/** Test hook of the "Run" info (set by the store): forgets what was asked. */
let resetRunInfo: () => void = () => undefined

/** The folder name of a note folder path: what identifies a note's agent.md in this store. */
export function agentDirKey(dirPath: string): string {
  return dirPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? dirPath
}

interface AgentTasksState {
  settings: AgentTaskSettings
  settingsLoaded: boolean
  /** Folder name → the blocks of that note's agent.md (watched notes only). */
  byDir: Record<string, AgentBlock[]>
  /** Task id → its block, over every watched note (an id is unique across the notes dir). */
  byId: Record<string, AgentBlock>
  /** Reads in flight for notes not read yet: a task without a block is not "lost" until they land. */
  pendingLoads: number
  /** The clock 'no signal' and 'accepted' are derived from (epoch ms). */
  now: number
  /** "Run" in a terminal is possible in this build (false in the Microsoft Store one); null until main answers. */
  runTerminal: boolean | null
  /** There is something to run the CLI with in that terminal (false on Windows without Node.js 18+); null until main answers. */
  runNode: boolean | null
  /** Note id → its project folder, for the notes that asked (loadFolder). */
  folders: Record<string, AgentRunFolder>
  /** This machine's name as main reports it with each read (a block's `machine` is the CLI's hostname); null until one lands. */
  host: string | null

  /** First call loads the settings and subscribes to main's events; later calls are no-ops. */
  ensureLoaded: () => Promise<void>
  /**
   * Reads the settings from main again. "Run" calls it when main answered
   * 'disabled': what this window holds (read at load, then pushed on every
   * change) can be stale — settings.json rewritten from outside, e.g. by the
   * CLI — and the switch must stop showing "on" when main has it off.
   */
  reloadSettings: () => Promise<void>
  setSettings: (patch: Partial<AgentTaskSettings>) => Promise<void>
  /**
   * Resolves once every setSettings already asked for has landed (or failed). "Run" waits for it:
   * a field written as its menu closed — the click on Run itself closing it — goes in first.
   */
  settingsSettled: () => Promise<void>
  /**
   * Starts watching a note's agent.md (ref-counted; kept AGENT_WATCH_RELEASE_GRACE_MS
   * after its last watcher stops). Returns the function that stops it.
   */
  watch: (dirPath: string, noteId: string, options?: AgentWatchOptions) => () => void
  /**
   * watch() for several notes at once: their first reads land in the store in
   * ONE update (a list of N projects re-renders once, not N times). Returns the
   * stop functions, in the order of `targets`.
   */
  watchMany: (targets: readonly AgentWatchTarget[], options?: AgentWatchOptions) => Array<() => void>
  /** Re-reads a watched note's blocks; `opened`: the note was just opened (maintenance runs regardless of its interval). */
  refresh: (dirPath: string, opened?: boolean) => Promise<void>
  /**
   * Removes the report of task `id` — AFTER the note's writes have landed, and
   * only if no line of the note carries the id any more: the caller removes the
   * marker first (an undo in between keeps the report).
   */
  dismissTask: (noteId: string, id: string) => Promise<void>
  /**
   * The app changed the state on the line of task `id`: once that edit is
   * written, main makes the task's block mirror its line (state, and
   * `finishedAt` when it becomes done) — so the discard by age sees a task
   * closed from the app as finished — or brings back the block this app
   * discarded, when an undo returned the line's marker.
   */
  reconcileTask: (noteId: string, id: string) => Promise<void>
  /**
   * "Back to the queue" of an ACCEPTED task: its line already says queued, so
   * nothing of the note changes — main drops the `accepted` mark of its block.
   */
  releaseTask: (noteId: string, id: string) => Promise<void>
  /**
   * An edit of an editor showing note `noteId` changed its agent markers
   * (lib/agentTaskNodes.ts → agentMarkerChanges; DeadlineTaskItem calls this
   * for every local edit, undo and redo included): a task whose state changed
   * or that came back is reconciled — when it has a report, here or discarded
   * by this window (then main brings it back). A marker that goes does nothing
   * here: whatever removed it (typing, a cut to paste it elsewhere, the redo of
   * a discard), its report is left to the orphan rule, as for any task.
   */
  followLines: (noteId: string, changes: Pick<AgentMarkerChanges, 'changed' | 'appeared'>) => void
  /**
   * Opens the Claude Desktop session task `id` was started from (its block's
   * `desktopSession`). Only names the watched note that holds the block and the
   * task: main reads, checks and builds the link.
   */
  openSession: (id: string) => Promise<{ ok: true } | { ok: false; code: 'no_session' | 'open_failed' }>
  /** Reads the project folder of a note from main (again each time: another window may have changed it). */
  loadFolder: (noteId: string) => Promise<void>
  /**
   * Reads the project folders of EVERY note at once (the agents view of the
   * brain: a note with a folder is a project). Replaces what `folders` held:
   * a note no longer listed has no folder.
   */
  loadAllFolders: () => Promise<void>
  /** Records the folder main just confirmed for a note (the preflight of a run). */
  setFolder: (noteId: string, folder: string) => void
  /** Asks for another folder (the native dialog). */
  pickFolder: (noteId: string) => Promise<void>
  clearFolder: (noteId: string) => Promise<void>
}

function indexById(byDir: Record<string, AgentBlock[]>): Record<string, AgentBlock> {
  const byId: Record<string, AgentBlock> = {}
  for (const blocks of Object.values(byDir)) for (const b of blocks) byId[b.id] ??= b
  return byId
}

export const useAgentTasksStore = create<AgentTasksState>((set, get) => {
  /** The minute timer runs only while the state shown of some watched block depends on the clock. */
  const syncTicker = () => {
    const needed = Object.values(get().byDir).some(hasLiveAgentBlocks)
    if (needed && !ticker) {
      ticker = setInterval(() => set({ now: Date.now() }), TICK_MS)
    } else if (!needed && ticker) {
      clearInterval(ticker)
      ticker = null
    }
  }

  const setBlocks = (key: string, blocks: AgentBlock[] | null) => {
    const byDir = { ...get().byDir }
    if (blocks === null) delete byDir[key]
    else byDir[key] = blocks
    set({ byDir, byId: indexById(byDir), now: Date.now() })
    syncTicker()
  }

  /**
   * Orphans + discard by age of one watched note. Order of the discard, so no
   * step can race the editor: the markers leave the lines through the store's
   * queued write (the open editor takes it as any external change), and only
   * then, for the ids really gone, the blocks are removed.
   */
  const maintain = async (key: string, watch: Watch, blocks: AgentBlock[], discardable: string[], force: boolean) => {
    if (!get().settings.enabled || blocks.length === 0) return
    const due = agentMaintenanceDue({
      running: maintaining.has(key),
      pendingEdits: hasPendingEdits(watch.noteId),
      lastRunAt: maintainedAt.get(key),
      nowMs: Date.now(),
      minIntervalMs: AGENT_MAINTENANCE_INTERVAL_MS,
      force,
    })
    if (!due) return
    const noteNow = () => useNotesStore.getState().notes.find((n) => n.id === watch.noteId)
    const note = noteNow()
    if (!note || note.encryption || note.linked) return
    maintaining.add(key)
    try {
      const res = await window.noteflow.agentTasksMaintain(watch.dirPath, [...agentIdsIn(note.sections)])
      if (watches.get(key) !== watch) return
      if (res.ok && res.changed) setBlocks(key, res.blocks)

      const ids = confirmedAgentDiscards(discardable, noteNow()?.sections)
      if (ids.length === 0 || hasPendingEdits(watch.noteId)) return
      await useNotesStore.getState().mutateSections(watch.noteId, (sections) => {
        const next = withoutAgentMarkers(sections, ids)
        return next === sections ? null : next
      })
      const still = agentIdsIn(noteNow()?.sections)
      for (const id of ids) {
        if (!still.has(id)) await window.noteflow.agentTasksDismiss(watch.dirPath, id)
      }
    } catch (err) {
      console.error('Agent tasks maintenance failed:', err)
    } finally {
      maintaining.delete(key)
      maintainedAt.set(key, Date.now())
    }
  }

  // "Run": what main says about this build and this computer ('agent-run:info'). Main only looks
  // for Node.js (Windows) with the feature on and the terminal mode chosen, so the answer is asked
  // again when either changes — the latest answer wins.
  let infoSeq = 0
  let infoKey: string | null = null
  const refreshRunInfo = () => {
    const seq = ++infoSeq
    void Promise.resolve()
      .then(() => window.noteflow.agentRunInfo())
      .then((info) => { if (seq === infoSeq) set({ runTerminal: info.terminal, runNode: info.node !== false }) })
      .catch(() => { if (seq === infoSeq) set({ runTerminal: false, runNode: null }) })
  }
  resetRunInfo = () => { infoSeq++; infoKey = null }
  // The setSettings in flight, chained: settingsSettled waits for all of them.
  let settingsWrites: Promise<unknown> = Promise.resolve()
  /** Stores the settings; when what main's answer depends on changed, asks main again. */
  const applySettings = (settings: AgentTaskSettings) => {
    const key = `${settings.enabled}|${settings.launch === 'terminal'}`
    const changed = infoKey !== null && infoKey !== key
    infoKey = key
    set({ settings, settingsLoaded: true })
    if (changed) refreshRunInfo()
  }

  /**
   * reconcileTask's work, once the operations asked before it are done.
   * `onlyKnown`: skipped for a task without a report here nor discarded by this
   * window (a task just queued: no IPC for it). `release`: releaseTask.
   */
  const reconcile = async (noteId: string, id: string, onlyKnown: boolean, release = false) => {
    // Checked first: nothing to reconcile must not flush the editor's pending save.
    if (onlyKnown && get().byId[id] === undefined && !discardedIds.has(id)) return
    await settleNoteWrites(noteId)
    const note = useNotesStore.getState().notes.find((n) => n.id === noteId)
    if (!note || note.linked || note.encryption || !agentIdsIn(note.sections).has(id)) return
    const res = await retryWhenBusy(() => (release
      ? window.noteflow.agentTasksReconcile(note.filePath, id, true)
      : window.noteflow.agentTasksReconcile(note.filePath, id)))
    if (res.ok && res.changed) discardedIds.delete(id)
  }

  /**
   * Reads the blocks of these watched notes and puts every answer that is
   * still wanted into the store in ONE update; then each note's maintenance
   * (forced for a note an editor just opened: `forceMaintain`).
   */
  const readMany = async (keys: readonly string[]) => {
    const jobs: Array<{ key: string; watch: Watch; seq: number }> = []
    let firsts = 0
    const byDirNow = get().byDir
    for (const key of keys) {
      const watch = watches.get(key)
      if (!watch) continue
      jobs.push({ key, watch, seq: ++watch.seq })
      watch.reading++
      if (byDirNow[key] === undefined) firsts++
    }
    if (jobs.length === 0) return
    if (firsts > 0) set((s) => ({ pendingLoads: s.pendingLoads + firsts }))
    const answers = await Promise.all(jobs.map(async ({ watch }) => {
      try {
        return await window.noteflow.agentTasksRead(watch.dirPath)
      } catch (err) {
        console.error('Failed to read agent tasks:', err)
        return null
      } finally {
        watch.reading--
      }
    }))
    const landed: Array<{ key: string; watch: Watch; blocks: AgentBlock[]; discardable: string[] }> = []
    let host: string | null = null
    for (let i = 0; i < jobs.length; i++) {
      const { key, watch, seq } = jobs[i]
      const res = answers[i]
      if (!res || watches.get(key) !== watch || watch.seq !== seq) continue
      if (res.host) host = res.host
      watch.loaded = true
      landed.push({ key, watch, blocks: res.blocks, discardable: res.discardable })
    }
    if (landed.length > 0) {
      const byDir = { ...get().byDir }
      for (const l of landed) byDir[l.key] = l.blocks
      set((s) => ({
        byDir,
        byId: indexById(byDir),
        now: Date.now(),
        pendingLoads: Math.max(0, s.pendingLoads - firsts),
        ...(host && host !== s.host ? { host } : {}),
      }))
      syncTicker()
    } else if (firsts > 0) {
      set((s) => ({ pendingLoads: Math.max(0, s.pendingLoads - firsts) }))
    }
    for (const l of landed) {
      const force = l.watch.forceMaintain
      l.watch.forceMaintain = false
      void maintain(l.key, l.watch, l.blocks, l.discardable, force)
    }
  }

  const read = (key: string) => readMany([key])

  /**
   * Starts (or joins) the watch of one note. A note not watched yet is pushed
   * to `toRead`; one still held in its grace is reused as it is (no read for a
   * passive watch; the first editor reads it again, see below).
   */
  const startWatch = (target: AgentWatchTarget, passive: boolean, toRead: string[]): () => void => {
    const key = agentDirKey(target.dirPath)
    let watch = watches.get(key)
    if (!watch) {
      watch = {
        dirPath: target.dirPath, noteId: target.noteId, count: 0, openers: 0, seq: 0, reading: 0,
        forceMaintain: false, loaded: false, release: null,
      }
      watches.set(key, watch)
      toRead.push(key)
    } else if (watch.release) {
      clearTimeout(watch.release)
      watch.release = null
    }
    // A watch whose reads all failed (no answer, none on the way) has nothing to show: read it again.
    if (!watch.loaded && watch.reading === 0 && !toRead.includes(key)) toRead.push(key)
    watch.count++
    // An editor opening the note reads it and forces one maintenance round, as it always did. It still
    // does when the note was already watched by a passive surface only (the agents view, the title
    // bar's list) or kept in its grace: "first opener", not "first watcher". A second editor of the
    // same note (a split pane) forces nothing. The forced round ALWAYS works on a read asked now:
    // what main calls discardable depends on `discardAfterDays` as it was at that read, and changing
    // the setting neither re-reads nor emits agent-tasks:changed — an older answer could discard by a
    // setting no longer in force. (A read already on the way loses to this one: `seq`.)
    if (!passive && watch.openers++ === 0) {
      watch.forceMaintain = true
      if (!toRead.includes(key)) toRead.push(key)
    }
    const held = watch
    let stopped = false
    return () => {
      if (stopped) return
      stopped = true
      if (watches.get(key) !== held) return
      if (!passive) held.openers--
      if (--held.count > 0) return
      held.release = setTimeout(() => {
        held.release = null
        if (watches.get(key) !== held || held.count > 0) return
        watches.delete(key)
        setBlocks(key, null)
      }, AGENT_WATCH_RELEASE_GRACE_MS)
    }
  }

  const watchMany = (targets: readonly AgentWatchTarget[], options?: AgentWatchOptions): Array<() => void> => {
    const toRead: string[] = []
    const stops = targets.map((t) => startWatch(t, options?.passive === true, toRead))
    if (toRead.length > 0) void readMany(toRead)
    return stops
  }

  return {
    settings: DEFAULT_AGENT_TASK_SETTINGS,
    settingsLoaded: false,
    byDir: {},
    byId: {},
    pendingLoads: 0,
    now: Date.now(),
    runTerminal: null,
    runNode: null,
    folders: {},
    host: null,

    ensureLoaded: () => {
      if (loadPromise) return loadPromise
      // Every watch in `watches` follows its folder — also one kept in its grace after its last watcher left.
      window.noteflow.onAgentTasksChanged((dirPath) => { void read(agentDirKey(dirPath)) })
      window.noteflow.onAgentTasksSettingsChanged(applySettings)
      refreshRunInfo()
      loadPromise = window.noteflow.agentTasksGetSettings()
        .then(applySettings)
        .catch((err) => {
          console.error('Failed to load the agent tasks settings:', err)
          set({ settingsLoaded: true })
        })
      return loadPromise
    },

    reloadSettings: async () => {
      try {
        applySettings(await window.noteflow.agentTasksGetSettings())
      } catch (err) {
        console.error('Failed to reload the agent tasks settings:', err)
      }
    },

    setSettings: (patch) => {
      // Asked now (in order with whatever main is asked next); a throw becomes a rejection.
      const write = new Promise<AgentTaskSettings>((resolve) => resolve(window.noteflow.agentTasksSetSettings(patch))).then(applySettings)
      settingsWrites = Promise.allSettled([settingsWrites, write])
      return write
    },

    settingsSettled: () => settingsWrites.then(() => undefined),

    watch: (dirPath, noteId, options) => watchMany([{ dirPath, noteId }], options)[0],

    watchMany,

    refresh: (dirPath, opened = false) => {
      const key = agentDirKey(dirPath)
      const watch = watches.get(key)
      if (watch && opened) watch.forceMaintain = true
      return read(key)
    },

    dismissTask: (noteId, id) => serial(noteId, async () => {
      await settleNoteWrites(noteId)
      const note = useNotesStore.getState().notes.find((n) => n.id === noteId)
      if (!note || note.linked || agentIdsIn(note.sections).has(id)) return
      const res = await retryWhenBusy(() => window.noteflow.agentTasksDismiss(note.filePath, id))
      if (res.ok && res.removed) discardedIds.add(id)
    }),

    reconcileTask: (noteId, id) => serial(noteId, () => reconcile(noteId, id, false)),

    releaseTask: (noteId, id) => serial(noteId, () => reconcile(noteId, id, false, true)),

    followLines: (noteId, changes) => {
      const fail = (err: unknown) => { console.error('Failed to update the agent report:', err) }
      for (const id of [...changes.changed, ...changes.appeared]) {
        void serial(noteId, () => reconcile(noteId, id, true)).catch(fail)
      }
    },

    openSession: async (id) => {
      const key = Object.keys(get().byDir).find((k) => get().byDir[k].some((b) => b.id === id))
      const watch = key === undefined ? undefined : watches.get(key)
      if (!watch) return { ok: false, code: 'no_session' }
      return window.noteflow.agentTasksOpenSession(watch.dirPath, id)
    },

    loadFolder: async (noteId) => {
      const state = await window.noteflow.agentRunGetFolder(noteId)
      set((s) => ({ folders: { ...s.folders, [noteId]: state } }))
    },

    loadAllFolders: async () => {
      const listed = await window.noteflow.agentRunListFolders()
      set((s) => {
        const folders: Record<string, AgentRunFolder> = {}
        for (const noteId of Object.keys(s.folders)) folders[noteId] = { folder: null, exists: false }
        for (const [noteId, state] of Object.entries(listed)) folders[noteId] = { folder: state.folder, exists: state.exists }
        return { folders }
      })
    },

    setFolder: (noteId, folder) => set((s) => ({ folders: { ...s.folders, [noteId]: { folder, exists: true } } })),

    pickFolder: async (noteId) => {
      const res = await window.noteflow.agentRunPickFolder(noteId)
      if ('folder' in res) set((s) => ({ folders: { ...s.folders, [noteId]: { folder: res.folder, exists: true } } }))
    },

    clearFolder: async (noteId) => {
      await window.noteflow.agentRunClearFolder(noteId)
      set((s) => ({ folders: { ...s.folders, [noteId]: { folder: null, exists: false } } }))
    },
  }
})

/** Test hook: forgets every watch, the timer and the one-time load (the module state is shared across tests). */
export function resetAgentTasksStoreForTests(): void {
  resetRunInfo()
  for (const watch of watches.values()) if (watch.release) clearTimeout(watch.release)
  watches.clear()
  maintainedAt.clear()
  maintaining.clear()
  discardedIds.clear()
  agentOps.clear()
  loadPromise = null
  if (ticker) clearInterval(ticker)
  ticker = null
  useAgentTasksStore.setState({
    settings: DEFAULT_AGENT_TASK_SETTINGS, settingsLoaded: false, byDir: {}, byId: {}, pendingLoads: 0, now: Date.now(),
    runTerminal: null, runNode: null, folders: {}, host: null,
  })
}
