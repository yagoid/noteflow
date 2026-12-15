// The agents view of the brain — pure logic: which notes are PROJECTS, their
// sections and tasks as the view shows them (in the order of the note), the
// counts of the header's pill, the signals of a project's ganglion, and the
// edits of a task's line the view's actions make. The view keeps nothing of
// its own: it reads and writes the same checklist lines (with their 🤖 marker)
// the editor does. Covered by tests/lib/agentsView.test.ts.
// Docs: `.agents/context/agent-tasks/agents-view.md` and the SPEC of the prototype.

import {
  AGENT_ACCEPTED,
  AGENT_MARKER_RE,
  AGENT_NO_SIGNAL,
  AGENT_TASK_STATES,
  agentInKanbanBoard,
  agentTaskLines,
  agentTaskText,
  parseAgentTaskLine,
  withAgentMarker,
  type AgentTaskLine,
} from './agentTasks'
import type { AgentDisplayOf } from './agentSend'
import { plainInlineMarkdown } from './agentTaskList'
import { agentCutTask } from './agentsViewEdit'

/**
 * The state the view shows for a task: `open` = no agent has it (no marker, or
 * a done task unticked by hand: open again); the agent states as the editor
 * names them, `no-signal` and `accepted` derived from the block; `unknown` = a state a newer
 * client wrote.
 */
export type AgentViewState =
  | 'open' | 'queued' | 'accepted' | 'running' | 'waiting' | 'review' | 'failed' | 'interrupted' | 'no-signal' | 'done' | 'unknown'

export type AgentViewImportance = 'low' | 'medium' | 'high'

/** A task of a project as the view shows it. */
export interface AgentViewTask {
  /**
   * Stable key of the task for the view (React, the selection): its marker id
   * when it has one; otherwise its section, its text and which occurrence of
   * that text it is — it survives lines inserted above it.
   */
  key: string
  noteId: string
  sectionId: string
  /** 0-based index in the section of its first line, when it was read (it moves as the note changes). */
  lineIndex: number
  /** That first line as it was read: an action checks it is still there before writing. */
  line: string
  /** The marker id, null without one. */
  id: string | null
  /** The state written on the line (its marker), null without one. */
  lineState: string | null
  checked: boolean
  state: AgentViewState
  /** The title: the text of the task's FIRST line, without marker, annotations or inline marks. */
  title: string
  /** Its brief: the text of each of its continuation lines (AgentTaskLine.more), in order. */
  description: string[]
  /**
   * A kanban card: one line in a board's column. No brief of its own, and the
   * view does not move it — not to another place, section or note, and nothing
   * is dropped among a board's cards: a card moves in its board (agentCutTask).
   */
  inKanban: boolean
  importance: AgentViewImportance | null
  /** 📅 date (YYYY-MM-DD), null without one. */
  due: string | null
  /** Checklist lines nested under it (its subtasks, any depth). */
  subtasks: number
}

export interface AgentViewSection {
  id: string
  name: string
  /** The tasks the view shows, in the order of the note (done ones only when shown). */
  tasks: AgentViewTask[]
  /** Tasks of the section that are not done (the number next to its name). */
  openCount: number
  /** Done tasks of the section (hidden while the done ones are hidden). */
  doneCount: number
}

export interface AgentViewProject {
  noteId: string
  title: string
  /** The note folder (agentTasksStore.watch needs it). */
  filePath: string
  /** Group id of the note, undefined when ungrouped (its colour comes from it). */
  group?: string
  /** Whether some task of the note carries a 🤖 marker (its agent.md is worth reading). */
  hasMarkers: boolean
  /**
   * The sections the view shows: those with a task an agent has (a 🤖 marker,
   * any state — also when all of them are done and hidden) and the one the user
   * revealed when it has something to show (agentProjects).
   */
  sections: AgentViewSection[]
  /**
   * Every section of the note, in its order, shown or not: where a task can be
   * added or moved to. `hasAgentTasks`: some task of it carries a 🤖 marker.
   */
  allSections: Array<{ id: string; name: string; hasAgentTasks: boolean }>
  /**
   * Every task of the sections the view counts (with an agent task, or
   * revealed), shown or not — the done ones while hidden too: counts and Run
   * read them. The tasks of the other sections are not in it.
   */
  tasks: AgentViewTask[]
  counts: AgentViewCounts
}

export type AgentViewCounts = Record<AgentViewState, number>

/** The notes the view reads: what it needs of a note of the notes store. */
export interface AgentViewNote {
  id: string
  title: string
  filePath: string
  group?: string
  archived?: boolean
  encryption?: unknown
  linked?: unknown
  sections: ReadonlyArray<{ id: string; name: string; content: string }>
}

const KNOWN_STATES: readonly string[] = AGENT_TASK_STATES
/** States that, with the box ticked by the user, are over: shown as done. */
const DONE_WHEN_CHECKED: readonly string[] = ['queued', 'review', 'failed', 'interrupted', 'done']

/**
 * The state the view shows for a task line. No marker: open, or done with its
 * box ticked. With a marker, the same reading as the editor's list
 * (agentListGroupOf): a running / waiting task shows its display state (no
 * signal), whatever the box says — an agent still has it; a queued one, unticked,
 * shows its own too (accepted); a queued / to
 * review / failed / interrupted / done task with its box ticked is done; a
 * done task unticked by hand is open again.
 */
export function agentViewTaskState(marker: { id: string; state: string } | null, checked: boolean, displayOf: AgentDisplayOf): AgentViewState {
  if (!marker) return checked ? 'done' : 'open'
  const { id, state } = marker
  if (state === 'running' || state === 'waiting') {
    const shown = displayOf(id, state)
    return shown === AGENT_NO_SIGNAL ? 'no-signal' : shown === 'waiting' ? 'waiting' : 'running'
  }
  if (!KNOWN_STATES.includes(state)) return 'unknown'
  if (checked && DONE_WHEN_CHECKED.includes(state)) return 'done'
  if (state === 'done') return 'open'
  if (state === 'queued') return displayOf(id, state) === AGENT_ACCEPTED ? 'accepted' : 'queued'
  return state as AgentViewState
}

const LIST_ITEM_RE = /^([ \t]*)(?:[-*+]|\d+\.)(?:[ \t]|$)/
const FENCE_RE = /^[ \t]*(`{3,}|~{3,})/

const indentOf = (line: string): number => (/^[ \t]*/.exec(line) as RegExpExecArray)[0].replace(/\t/g, '    ').length

/**
 * For each task line (agentTaskLines), the index (in that list) of the task it
 * is nested under, or -1 when it is not under a task: at the top of its list,
 * under a plain bullet, or a kanban card (cards hang from their column's
 * bullet). Walks up from the task to the nearest list item less indented than
 * it; the lines that carry an item on (lazy continuations) are walked through,
 * a paragraph after a blank line or a code fence ends the walk.
 */
function parentTasks(lines: readonly string[], tasks: readonly AgentTaskLine[]): number[] {
  const taskAt = new Map<number, number>()
  tasks.forEach((t, i) => taskAt.set(t.index, i))
  return tasks.map((task) => {
    const own = indentOf(lines[task.index])
    if (own === 0) return -1
    let blankBelow = false
    // The last line walked through was a paragraph less indented than the task: a blank line
    // above it means that paragraph stands on its own, out of any list.
    let paragraphBelow = false
    for (let j = task.index - 1; j >= 0; j--) {
      const line = lines[j].replace(/\r$/, '')
      if (!line.trim()) {
        if (paragraphBelow) return -1
        blankBelow = true
        continue
      }
      if (FENCE_RE.test(line)) return -1
      const item = LIST_ITEM_RE.exec(line)
      if (!item) {
        // A paragraph: it carries the item above on (a lazy continuation) unless a blank line
        // separates it from what follows.
        if (blankBelow) return -1
        paragraphBelow = indentOf(line) < own
        continue
      }
      blankBelow = false
      paragraphBelow = false
      if (indentOf(line) >= own) continue
      return taskAt.get(j) ?? -1
    }
    return -1
  })
}

/** A key that survives lines inserted above the task: its section, its text and which occurrence of that text it is. */
function textKey(sectionId: string, title: string, seen: Map<string, number>): string {
  const n = seen.get(title) ?? 0
  seen.set(title, n + 1)
  return `s:${sectionId}:${n}:${title}`
}

/**
 * The tasks of a section as the view shows them, in the order of the note:
 * every checklist task at the top of its list (a kanban card counts), and a
 * nested one only when it carries a marker of its own (an agent has it).
 * Nested checklist lines count as the subtasks of the task above them.
 */
export function agentSectionTasks(
  content: string,
  noteId: string,
  sectionId: string,
  displayOf: AgentDisplayOf,
): AgentViewTask[] {
  const lines = String(content || '').split('\n')
  const all = agentTaskLines(content)
  if (all.length === 0) return []
  const parents = parentTasks(lines, all)
  const subtasks = new Array<number>(all.length).fill(0)
  for (let i = 0; i < all.length; i++) {
    for (let p = parents[i]; p !== -1; p = parents[p]) subtasks[p]++
  }
  const seen = new Map<string, number>()
  const out: AgentViewTask[] = []
  all.forEach((task, i) => {
    if (parents[i] !== -1 && !task.marker) return
    const title = plainInlineMarkdown(agentTaskText(task.body))
    const annotations = /📅(\d{4}-\d{2}-\d{2})/u.exec(task.body)
    const importance = /🔺(low|medium|high)/u.exec(task.body)
    out.push({
      key: task.marker ? task.marker.id : textKey(sectionId, title, seen),
      noteId,
      sectionId,
      lineIndex: task.index,
      line: lines[task.index].replace(/\r$/, ''),
      id: task.marker?.id ?? null,
      lineState: task.marker?.state ?? null,
      checked: task.checked,
      state: agentViewTaskState(task.marker, task.checked, displayOf),
      title,
      description: task.more,
      inKanban: agentInKanbanBoard(lines, task.index),
      importance: importance ? (importance[1] as AgentViewImportance) : null,
      due: annotations ? annotations[1] : null,
      subtasks: subtasks[i],
    })
  })
  return out
}

/** Every state at 0. */
export function emptyAgentViewCounts(): AgentViewCounts {
  return { open: 0, queued: 0, accepted: 0, running: 0, waiting: 0, review: 0, failed: 0, interrupted: 0, 'no-signal': 0, done: 0, unknown: 0 }
}

export function agentViewCounts(tasks: readonly Pick<AgentViewTask, 'state'>[]): AgentViewCounts {
  const counts = emptyAgentViewCounts()
  for (const task of tasks) counts[task.state]++
  return counts
}

/** Does any section of the note carry a 🤖 marker on one of its task lines? */
export function noteHasAgentTasks(sections: ReadonlyArray<{ content: string }>): boolean {
  return sections.some((s) => s.content.includes('🤖') && agentTaskLines(s.content).some((t) => t.marker !== null))
}

/**
 * Can the view show this note at all? Not a linked note (no agent tasks
 * there), not an encrypted one (an agent's CLI cannot read it: nothing of it
 * can be handed over — locked or not), not an archived one.
 */
export function agentViewNoteEligible(note: Pick<AgentViewNote, 'archived' | 'encryption' | 'linked'>): boolean {
  return !note.linked && !note.encryption && !note.archived
}

/**
 * Is this note a PROJECT of the view? One that used the feature — some task
 * with a 🤖 marker — or that has Run's project folder on this machine
 * (`hasFolder`), or that the view itself just created (`pinned`). Only an
 * eligible note (agentViewNoteEligible).
 */
export function isAgentProject(note: AgentViewNote, hasFolder: boolean, pinned = false): boolean {
  if (!agentViewNoteEligible(note)) return false
  return pinned || hasFolder || noteHasAgentTasks(note.sections)
}

export interface AgentProjectsOptions {
  /** Note ids with a project folder on this machine. */
  folderNoteIds: ReadonlySet<string>
  /** Show the done tasks (the header's toggle). */
  showDone: boolean
  /** A task shown even while done ones are hidden (the selected one). */
  keepKey?: string | null
  /** Notes that count as projects anyway (created from the view in this session). */
  pinnedNoteIds?: ReadonlySet<string>
  /**
   * A section shown even without an agent task (the user asked for it from its
   * ganglion: its tasks show, not handed over yet, and a new one can go there).
   */
  revealed?: { noteId: string; sectionId: string } | null
  /** Folds a title for sorting; the locale's comparison by default. */
  compare?: (a: string, b: string) => number
}

/**
 * The projects of the view, sorted by title (a stable order: the notes'
 * updates — an agent writing its state — never make the ganglia jump). Of each
 * one, only the sections with a task an agent has (a 🤖 marker, in any state,
 * done too) count — and the one revealed (`revealed`); a section with plain
 * checklists only is left out, its tasks too (nor in the counts). A section
 * with a task an agent has always shows — with only done tasks while they are
 * hidden too, with no task but its «N done» and its + (it was used for agents:
 * more can go there); a revealed one, only when it has something to show.
 * Inside a section every task shows, those without a marker as not handed
 * over yet.
 */
export function agentProjects(
  notes: readonly AgentViewNote[],
  displayOf: AgentDisplayOf,
  options: AgentProjectsOptions,
): AgentViewProject[] {
  const compare = options.compare ?? ((a, b) => a.localeCompare(b))
  const projects: AgentViewProject[] = []
  for (const note of notes) {
    const pinned = options.pinnedNoteIds?.has(note.id) ?? false
    if (!isAgentProject(note, options.folderNoteIds.has(note.id), pinned)) continue
    const tasks: AgentViewTask[] = []
    const sections: AgentViewSection[] = []
    let hasMarkers = false
    const allSections: AgentViewProject['allSections'] = []
    for (const section of note.sections) {
      const all = agentSectionTasks(section.content, note.id, section.id, displayOf)
      const hasAgentTasks = all.some((t) => t.id !== null)
      allSections.push({ id: section.id, name: section.name, hasAgentTasks })
      if (hasAgentTasks) hasMarkers = true
      const revealed = options.revealed?.noteId === note.id && options.revealed.sectionId === section.id
      if (!hasAgentTasks && !revealed) continue
      tasks.push(...all)
      const shown = options.showDone ? all : all.filter((t) => t.state !== 'done' || t.key === options.keepKey)
      // A section that has had tasks for agents stays even with all of them done and hidden: more
      // can go there. A revealed one with nothing yet shows only while its new task field is open.
      if (shown.length === 0 && !hasAgentTasks) continue
      const doneCount = all.filter((t) => t.state === 'done').length
      sections.push({ id: section.id, name: section.name, tasks: shown, openCount: all.length - doneCount, doneCount })
    }
    projects.push({
      noteId: note.id,
      title: note.title,
      filePath: note.filePath,
      group: note.group,
      hasMarkers,
      sections,
      allSections,
      tasks,
      counts: agentViewCounts(tasks),
    })
  }
  return projects.sort((a, b) => compare(a.title, b.title) || a.noteId.localeCompare(b.noteId))
}

/** The task `ref` points at among `projects` (by its note and its key), null when it is not there any more. */
export function findAgentViewTask(
  projects: readonly AgentViewProject[],
  ref: { noteId: string; key: string } | null | undefined,
): { project: AgentViewProject; task: AgentViewTask } | null {
  if (!ref) return null
  const project = projects.find((p) => p.noteId === ref.noteId)
  const task = project?.tasks.find((t) => t.key === ref.key)
  return project && task ? { project, task } : null
}

/** The 🤖 markers on the task lines of `lines` — a task's block (agentCutTask): its own and those of what hangs under it. */
export function agentBlockMarkers(lines: readonly string[]): Array<{ id: string; state: string }> {
  return agentTaskLines(lines.join('\n')).flatMap((t) => (t.marker ? [t.marker] : []))
}

/**
 * Can this task's block (its lines with what hangs under it: agentCutTask) go
 * to ANOTHER note? A report (agent.md) lives in its note's folder and does not
 * travel: only when no agent has worked on any task of the block — every
 * marker in it, the task's and its subtasks', is queued (a report left from
 * an earlier attempt shows nothing then: it is discarded with the move) or
 * there is none. Nor when one of them is accepted (`displayOf`): an agent has
 * it, and would not find it where it took it.
 */
export function agentBlockTravels(lines: readonly string[], displayOf: AgentDisplayOf): boolean {
  return agentTaskLines(lines.join('\n')).every(({ marker, checked }) => (
    !marker || (marker.state === 'queued' && (checked || displayOf(marker.id, marker.state) === 'queued'))
  ))
}

/**
 * Can task `task` go to another note, as section `content` is now? Not a
 * kanban card (it moves in its board), and its block travels
 * (agentBlockTravels). False when it is not there any more.
 */
export function agentViewTaskTravels(
  content: string,
  task: Pick<AgentViewTask, 'id' | 'lineIndex' | 'line' | 'inKanban'>,
  displayOf: AgentDisplayOf,
): boolean {
  if (task.inKanban) return false
  const at = locateAgentViewTask(content, task)
  const cut = at < 0 ? null : agentCutTask(content, at)
  return cut !== null && agentBlockTravels(cut.lines, displayOf)
}

/**
 * What the detail remembers of the task it shows, to tell it is still that one
 * before it writes. A task with a marker is its id. One without is keyed by
 * its section, its text and which occurrence of that text it is
 * (AgentViewTask.key): if another window or the CLI adds a task with the same
 * text above it, the key now names that one — the detail would show, and act
 * on, the neighbour. `twins` (how many tasks without a marker of the section
 * have its text) and where its line was tell that apart.
 */
export interface AgentViewTaskPin {
  key: string
  lineIndex: number
  line: string
  twins: number
}

function twinsOf(tasks: readonly AgentViewTask[], task: AgentViewTask): number {
  return tasks.filter((t) => t.id === null && t.sectionId === task.sectionId && t.title === task.title).length
}

/** The pin of `task` among the tasks of its project (AgentViewProject.tasks), as they are now. */
export function agentViewTaskPin(tasks: readonly AgentViewTask[], task: AgentViewTask): AgentViewTaskPin {
  return { key: task.key, lineIndex: task.lineIndex, line: task.line, twins: twinsOf(tasks, task) }
}

/**
 * Is `task` (what the key of `pin` names now) still the task that was pinned?
 * Yes with a marker; without one, when as many tasks share its text as then
 * and — when it is not the only one — its line is where it was. A task moved
 * by lines written above it while it has a twin is not told apart from its
 * twin: no (the detail asks again rather than act on the wrong one).
 */
export function agentViewTaskPinHolds(pin: AgentViewTaskPin, tasks: readonly AgentViewTask[], task: AgentViewTask): boolean {
  if (task.id) return true
  if (task.key !== pin.key) return false
  const twins = twinsOf(tasks, task)
  if (twins !== pin.twins) return false
  return twins === 1 || (task.lineIndex === pin.lineIndex && task.line === pin.line)
}

/** The order of the header's pill and of the list it opens: what needs the user first. Done and open are not in it. */
export const AGENT_VIEW_PILL_ORDER = ['waiting', 'running', 'no-signal', 'accepted', 'queued', 'review', 'failed', 'interrupted'] as const satisfies readonly AgentViewState[]

/** A state of that list (and of the pill). */
export type AgentViewListState = (typeof AGENT_VIEW_PILL_ORDER)[number]

/** A row of the list of handed-over tasks: the task, its project and, when queued, its place in its project's queue (1 = next). */
export interface AgentViewListRow {
  project: AgentViewProject
  task: AgentViewTask
  queuePosition: number | null
}

/**
 * The list of every handed-over task of every project, grouped by state in
 * the pill's order (the agents view's header and the title bar's agents
 * button show it): only the groups with rows, the projects in their order and
 * each project's tasks in the order of its note. A task without a marker id is
 * left out (the rows open its report by id). The place in the queue is the one
 * Run hands its project's queue over in (agentQueuedIds).
 */
export function agentViewListGroups(projects: readonly AgentViewProject[]): Array<{ state: AgentViewListState; rows: AgentViewListRow[] }> {
  return AGENT_VIEW_PILL_ORDER.map((state) => ({
    state,
    rows: projects.flatMap((project) => {
      let position = 0
      return project.tasks.flatMap((task) => {
        if (task.state === 'queued') position++
        if (task.state !== state || !task.id) return []
        return [{ project, task, queuePosition: state === 'queued' ? position : null }]
      })
    }),
  })).filter((g) => g.rows.length > 0)
}

/** The order a ganglion picks its signals in (SPEC § 4): needs you, failed, running, to review, accepted, queued. */
export const AGENT_VIEW_SIGNAL_ORDER = ['waiting', 'failed', 'interrupted', 'running', 'no-signal', 'review', 'accepted', 'queued'] as const satisfies readonly AgentViewState[]

/** The signals of a ganglion: the most urgent states of the project with their number, at most `max`. */
export function agentProjectSignals(counts: AgentViewCounts, max = 2): Array<{ state: (typeof AGENT_VIEW_SIGNAL_ORDER)[number]; count: number }> {
  return AGENT_VIEW_SIGNAL_ORDER.filter((s) => counts[s] > 0).slice(0, max).map((state) => ({ state, count: counts[state] }))
}

/** The queued tasks of a project, in the order of the note, without the accepted ones: what Run hands over (an id seen twice, once). */
export function agentQueuedIds(tasks: readonly Pick<AgentViewTask, 'id' | 'state'>[]): string[] {
  const ids: string[] = []
  for (const task of tasks) {
    if (task.state === 'queued' && task.id && !ids.includes(task.id)) ids.push(task.id)
  }
  return ids
}

/**
 * How many task lines say `running`, across the notes the view can read
 * (agentViewNoteEligible): the brain button of the title bar shows it. From
 * the lines — the notes need not be open — less those `silent` says have no
 * recent signal (their report, when it was read, says the agent went quiet:
 * 'no signal' is not running).
 */
export function agentRunningCount(
  notes: readonly AgentViewNote[],
  silent: (note: AgentViewNote, id: string) => boolean = () => false,
): number {
  let count = 0
  for (const note of notes) {
    if (!agentViewNoteEligible(note)) continue
    for (const section of note.sections) {
      if (!section.content.includes(':running')) continue
      for (const task of agentTaskLines(section.content)) {
        if (task.marker?.state === 'running' && !silent(note, task.marker.id)) count++
      }
    }
  }
  return count
}

// ── Edits of a task's line (the view's actions, through the notes store) ─────

/**
 * The index of task `task`'s first line in `content` NOW, or -1 when it is
 * gone. By its marker id when it has one; otherwise the line it was read from,
 * at the same index or — the note changed meanwhile — the nearest line equal
 * to it.
 */
export function locateAgentViewTask(content: string, task: Pick<AgentViewTask, 'id' | 'lineIndex' | 'line'>): number {
  const lines = content.split('\n').map((l) => l.replace(/\r$/, ''))
  const tasks = agentTaskLines(content)
  if (task.id) return tasks.find((t) => t.marker?.id === task.id)?.index ?? -1
  if (lines[task.lineIndex] === task.line && parseAgentTaskLine(task.line)) return task.lineIndex
  let best = -1
  for (const t of tasks) {
    if (lines[t.index] !== task.line) continue
    if (best === -1 || Math.abs(t.index - task.lineIndex) < Math.abs(best - task.lineIndex)) best = t.index
  }
  return best
}

/** `line` (a task line) with its box ticked or not. Not a task line → unchanged. */
export function withTaskChecked(line: string, checked: boolean): string {
  return line.replace(/^([ \t]*[-*+] \[)[ xX](\])/, `$1${checked ? 'x' : ' '}$2`)
}

/**
 * `content` with the first line of task `task` rewritten: its marker set to
 * `id`:`state` (or removed, `state` null) and, when `checked` is given, its box
 * ticked or not. Keeps the line ending and a BOM. Null when the task is not
 * there any more (nothing is written then).
 */
export function editAgentViewTask(
  content: string,
  task: Pick<AgentViewTask, 'id' | 'lineIndex' | 'line'>,
  edit: { id: string; state: string | null; checked?: boolean },
): string | null {
  const at = locateAgentViewTask(content, task)
  if (at < 0) return null
  const lines = content.split('\n')
  const cr = lines[at].endsWith('\r') ? '\r' : ''
  const bom = at === 0 && lines[at].startsWith('﻿') ? '﻿' : ''
  let line = lines[at].slice(bom.length, lines[at].length - cr.length)
  // The marker is read anywhere in the line and written at its end (withAgentMarker), one per task.
  if (edit.state !== null || AGENT_MARKER_RE.test(line)) line = withAgentMarker(line, edit.id, edit.state)
  if (edit.checked !== undefined) line = withTaskChecked(line, edit.checked)
  lines[at] = `${bom}${line}${cr}`
  const next = lines.join('\n')
  return next === content ? null : next
}
