import { agentViewNoteEligible } from '../../../lib/agentsView'
import { useAgentTasksStore } from '../../../stores/agentTasksStore'
import { useAgentsViewStore } from '../../../stores/agentsViewStore'
import { useBrainSettingsStore } from '../../../stores/brainSettingsStore'
import { getWindowRole, useNotesStore } from '../../../stores/notesStore'

// The way from a note to the agents view of the brain: the queue bar by the
// note's title ("open this note in the agents view") and the report of a task
// ("view this task in the agents view") go there through here. The brain view
// opens in its Agents mode (the mode is remembered, as the view's own switch
// does), on the note's project and, given a task, with its detail open.
// Only from the MAIN window — the one that has the brain view — with agent
// tasks on, for a note the view lists (agentViewNoteEligible: not linked,
// encrypted nor archived).

/** Where to go: a note (its project) and, optionally, one of its tasks (its view key: lib/agentsView.ts → AgentViewTask.key). */
export interface AgentsViewTarget {
  noteId: string
  /** The task whose detail opens. For a task with a 🤖 marker, the marker's id. */
  taskKey?: string | null
}

/** The rule of both: this window has the brain view, the feature is on and the view lists the note. */
function canOpen(enabled: boolean, eligible: boolean): boolean {
  return enabled && eligible && getWindowRole() === 'main'
}

/** Can note `noteId` be opened in the agents view from here, now? */
export function canOpenInAgentsView(noteId: string | null | undefined): boolean {
  const note = noteId ? useNotesStore.getState().notes.find((n) => n.id === noteId) : undefined
  return canOpen(useAgentTasksStore.getState().settings.enabled, !!note && agentViewNoteEligible(note))
}

/** canOpenInAgentsView, following the setting and the note (archived, encrypted… later). */
export function useCanOpenInAgentsView(noteId: string | null | undefined): boolean {
  const enabled = useAgentTasksStore((s) => s.settings.enabled)
  const eligible = useNotesStore((s) => {
    const note = noteId ? s.notes.find((n) => n.id === noteId) : undefined
    return !!note && agentViewNoteEligible(note)
  })
  return canOpen(enabled, eligible)
}

/**
 * Opens the brain view in its Agents mode on `noteId`'s project — with the
 * detail of `taskKey` open when given; without one, no detail (one left open
 * on another task would hide the project asked for). The view's state is set
 * BEFORE the brain view mounts: nothing there resets it on opening (only its
 * close forgets the pinned notes and a revealed section). A done task shows
 * even with the done ones hidden: the selected one is kept (agentProjects'
 * keepKey) and the detail reads every task of the project.
 */
export function openInAgentsView({ noteId, taskKey = null }: AgentsViewTarget): void {
  const view = useAgentsViewStore.getState()
  view.focusProject(noteId)
  view.selectTask(taskKey ? { noteId, key: taskKey } : null)
  view.setListOpen(false)
  view.setRunMenuOpen(false)
  if (useBrainSettingsStore.getState().viewMode !== 'agents') useBrainSettingsStore.getState().setViewMode('agents')
  useNotesStore.getState().setBrainView(true)
}

/**
 * Opens the brain view in its Agents mode on whatever project it shows (no
 * note asked for): Settings → Agent tasks' "Open agents view". Its menus start
 * closed, as with openInAgentsView. Only from the MAIN window.
 */
export function openAgentsView(): void {
  if (getWindowRole() !== 'main') return
  const view = useAgentsViewStore.getState()
  view.setListOpen(false)
  view.setRunMenuOpen(false)
  if (useBrainSettingsStore.getState().viewMode !== 'agents') useBrainSettingsStore.getState().setViewMode('agents')
  useNotesStore.getState().setBrainView(true)
}
