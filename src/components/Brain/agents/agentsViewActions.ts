import {
  agentQueuedIds,
  agentBlockMarkers,
  agentBlockTravels,
  agentSectionTasks,
  editAgentViewTask,
  locateAgentViewTask,
  type AgentViewProject,
  type AgentViewTask,
} from '../../../lib/agentsView'
import {
  agentAddTask,
  agentCutTask,
  agentInsertTask,
  agentMoveTaskWithin,
  agentSortOnCheck,
  withAgentTaskDescription,
  withAgentTaskTitle,
  type AgentTaskPlaced,
  type AgentTaskTarget,
} from '../../../lib/agentsViewEdit'
import type { AgentRunOutcome } from '../../../lib/agentRun'
import { useAgentTasksStore } from '../../../stores/agentTasksStore'
import { useEditorSettingsStore } from '../../../stores/editorSettingsStore'
import type { AgentViewTaskRef } from '../../../stores/agentsViewStore'
import { useNotesStore } from '../../../stores/notesStore'
import { agentDisplayStateNow, newAgentTaskIdInWindow, prepareAgentRunFor, requestAgentTasksFor, runAgentTasksFor, type AgentRemoteOutcome } from '../../Editor/useAgentTask'

// What the agents view does to a task, on the note itself: the same lines and
// the same reports the editor touches, with the same rules — only without an
// editor (the line is rewritten through the notes store, as the maintenance of
// the agent tasks does; an editor showing the note takes it as any external
// change). Each action then does what the editor's does to the report
// (agentTasksStore: reconcileTask / dismissTask, which wait for the write).
// The text edits themselves are pure (lib/agentsView.ts, lib/agentsViewEdit.ts).

/** Where a task's first line is after an edit: the view's key of a task follows from it. */
interface Spot {
  noteId: string
  sectionId: string
  index: number
}

/**
 * The view's key of the task whose first line is `spot` (as the note is now).
 * A task without a marker is keyed by its section and its text, so an edit of
 * either gives it a new key: the selection follows it with this.
 */
function keyAt(spot: Spot): AgentViewTaskRef | null {
  const section = useNotesStore.getState().notes.find((n) => n.id === spot.noteId)?.sections.find((s) => s.id === spot.sectionId)
  if (!section) return null
  const task = agentSectionTasks(section.content, spot.noteId, spot.sectionId, (_id, state) => state).find((t) => t.lineIndex === spot.index)
  return task ? { noteId: spot.noteId, key: task.key } : null
}

/**
 * Rewrites the first line of `task` (lib/agentsView.ts → editAgentViewTask) on
 * the latest content of its section. `sort`: when the edit ticks or unticks its
 * box, the task also moves in its list as the editor's checkbox moves it with
 * Settings → Editor → "Move checked items to the bottom" on (agentSortOnCheck,
 * in the same write; the setting is read now, as the editor reads it at click
 * time). Where the task's line is, null when the task is no longer there
 * (nothing is written).
 */
async function writeTask(
  task: AgentViewTask,
  edit: { id: string; state: string | null; checked?: boolean },
  sort = false,
): Promise<Spot | null> {
  const sorting = sort && edit.checked !== undefined && useEditorSettingsStore.getState().moveCheckedToBottom
  let spot: Spot | null = null
  await useNotesStore.getState().mutateSections(task.noteId, (sections) => {
    const at = sections.findIndex((s) => s.id === task.sectionId)
    if (at < 0) return null
    const before = sections[at].content
    let content = editAgentViewTask(before, task, edit)
    if (content === null) return null
    let index = locateAgentViewTask(before, task)
    // Only a box that changes moves the task (a done task already ticked stays: the editor's "Mark as done" too).
    const placed = sorting ? agentSortOnCheck(before, content, index, edit.checked as boolean) : null
    if (placed) ({ content, index } = placed)
    spot = { noteId: task.noteId, sectionId: task.sectionId, index }
    const next = sections.slice()
    next[at] = { ...sections[at], content }
    return next
  })
  // (Assigned inside the callback: TypeScript does not follow it there.)
  return spot as Spot | null
}

const report = (what: string) => (err: unknown) => console.error(`Agents view: failed to ${what}:`, err)

/**
 * Puts a task in the queue: a fresh id (unique in this window, as the editor's)
 * for a task that never had one, its own for a done task opened again — the
 * box unticked. Like the editor's "hand to an agent" (no report yet: nothing
 * to reconcile, unless it had one). Its id, or null when it was not written.
 */
export async function queueAgentViewTask(task: AgentViewTask): Promise<string | null> {
  const id = task.id ?? newAgentTaskIdInWindow()
  const ok = await writeTask(task, { id, state: 'queued', checked: false })
  if (ok && task.id) void useAgentTasksStore.getState().reconcileTask(task.noteId, task.id).catch(report('update the agent report'))
  return ok ? id : null
}

/**
 * Takes a task away from the agents: its marker goes, then its report if it had
 * one — the editor's "Queued" chip (take it back) and the report's "Discard".
 * Where the task is then (without its marker its key is its text: the selection
 * follows it with this), null when nothing was written.
 */
export async function dismissAgentViewTask(task: AgentViewTask): Promise<AgentViewTaskRef | null> {
  if (!task.id) return null
  const spot = await writeTask(task, { id: task.id, state: null })
  if (spot) void useAgentTasksStore.getState().dismissTask(task.noteId, task.id).catch(report('discard the agent report'))
  return spot ? keyAt(spot) : null
}

/** Takes a queued task out of the queue (dismissAgentViewTask). */
export const unqueueAgentViewTask = dismissAgentViewTask

/** A failed / interrupted / to review / silent / accepted task back in the queue, its box unticked (the report's "Back to the queue"). From accepted the line already says so: only the mark of its block goes. */
export async function requeueAgentViewTask(task: AgentViewTask): Promise<boolean> {
  if (!task.id) return false
  if (task.state === 'accepted') {
    void useAgentTasksStore.getState().releaseTask(task.noteId, task.id).catch(report('update the agent report'))
    return true
  }
  const ok = !!await writeTask(task, { id: task.id, state: 'queued', checked: false })
  if (ok) void useAgentTasksStore.getState().reconcileTask(task.noteId, task.id).catch(report('update the agent report'))
  return ok
}

/**
 * Marks a task done — state and box — and its report follows (the report's
 * "Mark as done"). With "Move checked items to the bottom" on, it also goes to
 * the end of its list, as the editor's "Mark as done" moves it (writeTask).
 */
export async function markAgentViewTaskDone(task: AgentViewTask): Promise<boolean> {
  if (!task.id) return false
  const ok = !!await writeTask(task, { id: task.id, state: 'done', checked: true }, true)
  if (ok) void useAgentTasksStore.getState().reconcileTask(task.noteId, task.id).catch(report('update the agent report'))
  return ok
}

/**
 * "Reopen" a done task: its box unticked, its marker (and its report) as they
 * are — the report's "Reopen". With "Move checked items to the bottom" on, it
 * goes back above the checked tasks of its list, as the editor's "Reopen".
 */
export async function reopenAgentViewTask(task: AgentViewTask): Promise<boolean> {
  return !!await writeTask(task, { id: task.id ?? '', state: task.lineState, checked: false }, true)
}

/**
 * Runs `ids` of note `noteId` (in that order) with the agent of the settings,
 * in the note's project folder: main checks everything first (the folder is
 * asked for when it has none), as the editor's Run.
 */
export async function runAgentViewTasks(noteId: string, ids: readonly string[]): Promise<AgentRunOutcome> {
  const blocked = await prepareAgentRunFor(noteId)
  if (blocked) return blocked
  if (ids.length === 0) return { kind: 'error', code: 'no_queued_tasks' }
  return runAgentTasksFor(noteId, null, ids)
}

/** Run on a project: its queued tasks, in the order of the note (the order the user gave them). */
export function runAgentProject(project: AgentViewProject): Promise<AgentRunOutcome> {
  return runAgentViewTasks(project.noteId, agentQueuedIds(project.tasks))
}

/**
 * "Run on <computer>" for a project: its queued tasks, in the order Run takes them, asked of
 * paired computer `hostId` (main signs the request and writes it in agent.md; that computer
 * runs them when it syncs). `ids`: only these (the column leaves out the ones already
 * requested: useAgentRemoteRunPlan). Nothing to ask: 'not_queued', and main is asked nothing.
 */
export function requestAgentProject(project: AgentViewProject, hostId: string, ids: readonly string[] = agentQueuedIds(project.tasks)): Promise<AgentRemoteOutcome> {
  return ids.length > 0 ? requestAgentTasksFor(project.noteId, ids, hostId) : Promise.resolve({ ok: false, code: 'not_queued' })
}

/**
 * Run on every project with something queued, one after another (each one in
 * its own folder: one launch per project). Stops at the first that does not
 * start — a folder dialog closed, an error — and says what happened there; the
 * last outcome otherwise. Null when nothing was queued anywhere.
 */
export async function runAgentProjects(projects: readonly AgentViewProject[]): Promise<{ outcome: AgentRunOutcome; noteId: string } | null> {
  let last: { outcome: AgentRunOutcome; noteId: string } | null = null
  for (const project of projects) {
    const ids = agentQueuedIds(project.tasks)
    if (ids.length === 0) continue
    const outcome = await runAgentViewTasks(project.noteId, ids)
    last = { outcome, noteId: project.noteId }
    if (outcome.kind === 'error' || outcome.kind === 'canceled') break
  }
  return last
}

// ── Edits that move or rewrite a task's lines ───────────────────────────────

/** Rewrites section `sectionId` of note `noteId` with `edit` on its latest content; where the task landed, null when nothing was written. */
async function rewriteSection(noteId: string, sectionId: string, edit: (content: string) => AgentTaskPlaced | null): Promise<Spot | null> {
  let spot: Spot | null = null
  await useNotesStore.getState().mutateSections(noteId, (sections) => {
    const at = sections.findIndex((s) => s.id === sectionId)
    if (at < 0) return null
    const placed = edit(sections[at].content)
    if (!placed || placed.content === sections[at].content) return null
    spot = { noteId, sectionId, index: placed.index }
    const next = sections.slice()
    next[at] = { ...sections[at], content: placed.content }
    return next
  })
  return spot as Spot | null
}

/** The task's title (its first line's text) is now `title`. Where the task is then, null when nothing was written. */
export async function retitleAgentViewTask(task: AgentViewTask, title: string): Promise<AgentViewTaskRef | null> {
  const spot = await rewriteSection(task.noteId, task.sectionId, (content) => {
    const at = locateAgentViewTask(content, task)
    const next = at < 0 ? null : withAgentTaskTitle(content, at, title)
    return next === null ? null : { content: next, index: at }
  })
  return spot ? keyAt(spot) : null
}

/** The task's brief (its continuation lines) is now `text`. False when nothing was written. */
export async function describeAgentViewTask(task: AgentViewTask, text: string): Promise<boolean> {
  const spot = await rewriteSection(task.noteId, task.sectionId, (content) => {
    const at = locateAgentViewTask(content, task)
    const next = at < 0 ? null : withAgentTaskDescription(content, at, text)
    return next === null ? null : { content: next, index: at }
  })
  return spot !== null
}

/**
 * A new task in section `sectionId` of note `noteId`, queued, at the end of the
 * section — above the ticked tasks its last list ends with
 * (lib/agentsViewEdit.ts → agentAddTask: the first line of `text` is
 * its title, the rest its brief). Its id and where it is, null when nothing was
 * written (no title, the section gone, the note locked).
 */
export async function addAgentViewTask(noteId: string, sectionId: string, text: string): Promise<{ id: string; ref: AgentViewTaskRef | null } | null> {
  const id = newAgentTaskIdInWindow()
  const spot = await rewriteSection(noteId, sectionId, (content) => agentAddTask(content, text, id))
  return spot ? { id, ref: keyAt(spot) } : null
}

/** Where a task is moved to: a section of a note, before / after one of its tasks or at its end. */
export interface AgentViewMoveTarget {
  noteId: string
  sectionId: string
  anchor: { task: AgentViewTask; side: 'before' | 'after' } | null
}

/** The target in `content` as it is now: the anchor's first line located again. Null when the anchor is gone. */
function targetIn(content: string, anchor: AgentViewMoveTarget['anchor']): AgentTaskTarget | null {
  if (!anchor) return 'end'
  const at = locateAgentViewTask(content, anchor.task)
  if (at < 0) return null
  return anchor.side === 'before' ? { before: at } : { after: at }
}

/**
 * Moves `task` — its line with its brief and what hangs under it — to `to`:
 * inside its section (reorder), to another section of its note (one write), or
 * to another note (only a block no agent has worked on — the task's marker and
 * its subtasks' — nor has accepted: agentBlockTravels, checked on the lines being moved; the task
 * is written into the new note first and only then taken out of the old one,
 * so a failure in between leaves it twice, never nowhere — and not taken out
 * at all when its lines changed meanwhile). Never a kanban card: it moves in
 * its board (agentCutTask / agentMoveTaskWithin refuse it too). Where the task
 * is then, null when nothing moved.
 */
export async function moveAgentViewTask(task: AgentViewTask, to: AgentViewMoveTarget): Promise<AgentViewTaskRef | null> {
  if (task.inKanban) return null
  if (to.noteId === task.noteId) {
    let spot: Spot | null = null
    await useNotesStore.getState().mutateSections(task.noteId, (sections) => {
      const from = sections.findIndex((s) => s.id === task.sectionId)
      const into = sections.findIndex((s) => s.id === to.sectionId)
      if (from < 0 || into < 0) return null
      const at = locateAgentViewTask(sections[from].content, task)
      if (at < 0) return null
      const next = sections.slice()
      if (from === into) {
        const target = targetIn(sections[from].content, to.anchor)
        const placed = target && agentMoveTaskWithin(sections[from].content, at, target)
        if (!placed) return null
        next[from] = { ...sections[from], content: placed.content }
        spot = { noteId: task.noteId, sectionId: to.sectionId, index: placed.index }
        return next
      }
      const cut = agentCutTask(sections[from].content, at)
      const target = targetIn(sections[into].content, to.anchor)
      const placed = cut && target && agentInsertTask(sections[into].content, cut, target)
      if (!cut || !placed) return null
      next[from] = { ...sections[from], content: cut.content }
      next[into] = { ...sections[into], content: placed.content }
      spot = { noteId: task.noteId, sectionId: to.sectionId, index: placed.index }
      return next
    })
    // (Assigned inside the callback: TypeScript does not follow it there.)
    const moved = spot as Spot | null
    return moved ? keyAt(moved) : null
  }

  const source = useNotesStore.getState().notes.find((n) => n.id === task.noteId)?.sections.find((s) => s.id === task.sectionId)
  const at = source ? locateAgentViewTask(source.content, task) : -1
  const cut = source && at >= 0 ? agentCutTask(source.content, at) : null
  // A report of the block (the task's or a subtask's) would be left behind, an orphan: it stays.
  if (!cut || !agentBlockTravels(cut.lines, agentDisplayStateNow)) return null
  const spot = await rewriteSection(to.noteId, to.sectionId, (content) => {
    const target = targetIn(content, to.anchor)
    return target && agentInsertTask(content, cut, target)
  })
  if (!spot) return null
  await useNotesStore.getState().mutateSections(task.noteId, (sections) => {
    const i = sections.findIndex((s) => s.id === task.sectionId)
    if (i < 0) return null
    const now = locateAgentViewTask(sections[i].content, task)
    const again = now < 0 ? null : agentCutTask(sections[i].content, now)
    if (!again || again.lines.join('\n') !== cut.lines.join('\n')) return null
    const next = sections.slice()
    next[i] = { ...sections[i], content: again.content }
    return next
  })
  // A report left from an earlier attempt — of the task or of a queued subtask — stays in the old
  // note's folder: it goes (dismissTask only acts once the id is gone from that note).
  for (const { id } of agentBlockMarkers(cut.lines)) {
    void useAgentTasksStore.getState().dismissTask(task.noteId, id).catch(report('discard the agent report'))
  }
  return keyAt(spot)
}
