import { useEffect, useMemo, useRef } from 'react'
import { agentProjects, agentRunningCount, type AgentViewProject } from '../../../lib/agentsView'
import { AGENT_NO_SIGNAL } from '../../../lib/agentTasks'
import { resolveAgentDisplayState } from '../../../lib/agentTaskUi'
import { agentDirKey, useAgentTasksStore } from '../../../stores/agentTasksStore'
import { useAgentsViewStore } from '../../../stores/agentsViewStore'
import { useNotesStore } from '../../../stores/notesStore'
import { agentDisplayStateNow } from '../../Editor/useAgentTask'

// The data of the agents view: its projects (lib/agentsView.ts) from the notes
// of the notes store and the project folders of this machine, live — the states
// follow the agent reports of the project notes, read while the view is open
// with the same watch the editor uses (agentTasksStore.watch, ref-counted) — and
// the number of running tasks the title bar's brain button shows.

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

/** Has the user turned agent tasks on (Settings → Agent tasks)? Loads the setting once per window. */
export function useAgentTasksOn(): boolean {
  const ensureLoaded = useAgentTasksStore((s) => s.ensureLoaded)
  useEffect(() => { void ensureLoaded() }, [ensureLoaded])
  return useAgentTasksStore((s) => s.settings.enabled)
}

const NO_PROJECTS: AgentViewProject[] = []

/**
 * The projects of the view, as the notes are now. Recomputed when a note, a
 * folder, the done filter or the agent reports change (the reports decide
 * 'no signal' and 'accepted'). Nothing is read while `active` is false (the view is not on screen).
 */
export function useAgentProjects(active: boolean): AgentViewProject[] {
  const notes = useNotesStore((s) => s.notes)
  const folders = useAgentTasksStore((s) => s.folders)
  const byId = useAgentTasksStore((s) => s.byId)
  const now = useAgentTasksStore((s) => s.now)
  const pendingLoads = useAgentTasksStore((s) => s.pendingLoads)
  const staleMinutes = useAgentTasksStore((s) => s.settings.staleMinutes)
  const showDone = useAgentsViewStore((s) => s.showDone)
  const keepKey = useAgentsViewStore((s) => s.selected?.key ?? null)
  const pinned = useAgentsViewStore((s) => s.pinnedNoteIds)
  const revealed = useAgentsViewStore((s) => s.revealed)
  return useMemo(() => {
    if (!active) return NO_PROJECTS
    const folderNoteIds = new Set(Object.keys(folders).filter((id) => folders[id].folder))
    return agentProjects(notes, agentDisplayStateNow, {
      folderNoteIds,
      showDone,
      keepKey,
      pinnedNoteIds: new Set(pinned),
      revealed,
      compare: collator.compare,
    })
    // byId / now / pendingLoads / staleMinutes: what agentDisplayStateNow reads from the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, notes, folders, showDone, keepKey, pinned, revealed, byId, now, pendingLoads, staleMinutes])
}

/**
 * While the view is open: every project folder of this machine (once), and the
 * agent reports of the projects with agent tasks, live (agentTasksStore.watch,
 * passive: the same reads as a note open in an editor, the maintenance only
 * when due). A project that stops being one is let go; the watches start
 * before the old ones stop, so a note that stays is never read twice.
 */
export function useAgentProjectsWatch(projects: readonly AgentViewProject[]): void {
  const loadAllFolders = useAgentTasksStore((s) => s.loadAllFolders)

  useEffect(() => {
    void loadAllFolders().catch((err) => console.error('Failed to read the project folders:', err))
  }, [loadAllFolders])

  useAgentReportsWatch(projects)
}

/** These surfaces only show the tasks: opening them does not force a maintenance round (an editor opening the note does). */
const PASSIVE = { passive: true } as const

/**
 * The agent reports of the projects with agent tasks, live, while mounted (the
 * part of useAgentProjectsWatch that reads them; the title bar's hover list of
 * the tasks uses it alone: the folders do not change what it lists). The
 * projects that start being watched together are read together and land in
 * the store in one update (watchMany); the store keeps them a while after
 * this unmounts, so a list closed and opened again reads nothing again.
 */
export function useAgentReportsWatch(projects: readonly AgentViewProject[]): void {
  const watchMany = useAgentTasksStore((s) => s.watchMany)
  const stops = useRef(new Map<string, () => void>())

  const watched = projects.filter((p) => p.hasMarkers).map((p) => `${p.noteId}\n${p.filePath}`).join('\n\n')
  useEffect(() => {
    const want = new Map<string, { noteId: string; filePath: string }>()
    for (const entry of watched ? watched.split('\n\n') : []) {
      const [noteId, filePath] = entry.split('\n')
      want.set(entry, { noteId, filePath })
    }
    const fresh = [...want].filter(([entry]) => !stops.current.has(entry))
    if (fresh.length > 0) {
      const started = watchMany(fresh.map(([, p]) => ({ dirPath: p.filePath, noteId: p.noteId })), PASSIVE)
      fresh.forEach(([entry], i) => stops.current.set(entry, started[i]))
    }
    for (const [entry, stop] of [...stops.current]) {
      if (!want.has(entry)) { stop(); stops.current.delete(entry) }
    }
  }, [watched, watchMany])

  useEffect(() => {
    const current = stops.current
    return () => {
      for (const stop of current.values()) stop()
      current.clear()
    }
  }, [])
}

/**
 * How many agent tasks are running now, in any note (from the markers on the
 * lines: the notes need not be open). A task whose note's report this window
 * has read (a note open in an editor, the projects while the agents view is
 * open) is left out when it shows 'no signal' — the same reading as the view
 * and the editor; one of a note not read is counted as its line says. 0 with
 * the feature off — then the notes are not even looked at.
 */
export function useRunningAgentTaskCount(): number {
  const on = useAgentTasksOn()
  const notes = useNotesStore((s) => (on ? s.notes : null))
  const byDir = useAgentTasksStore((s) => s.byDir)
  const byId = useAgentTasksStore((s) => s.byId)
  const now = useAgentTasksStore((s) => s.now)
  const staleMinutes = useAgentTasksStore((s) => s.settings.staleMinutes)
  return useMemo(() => {
    if (!notes) return 0
    return agentRunningCount(notes, (note, id) => {
      if (byDir[agentDirKey(note.filePath)] === undefined) return false
      const block = byId[id]
      return resolveAgentDisplayState('running', {
        hasBlock: block !== undefined,
        lastSignal: block?.meta.lastSignal,
        settled: true,
        staleMinutes,
        nowMs: now,
      }) === AGENT_NO_SIGNAL
    })
  }, [notes, byDir, byId, now, staleMinutes])
}
