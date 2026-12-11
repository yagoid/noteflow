// The agents view of the brain — the edits of a section's markdown its actions
// make, pure: a task's title (its first line), its brief (the continuation lines
// under it), a new task at the end of a section (above the ticked ones its last
// list ends with), and moving a task — with what hangs under it — before /
// after another one or to the end of a section, in the same section or into another one (never a kanban card, nor into a board:
// a card is moved in its board). The view writes them through the notes
// store (components/Brain/agents/agentsViewActions.ts); the editor reads them as
// any external change. Covered by tests/lib/agentsViewEdit.test.ts.
//
// The reading is the app's (lib/agentTasks.ts): a task's text goes on over the
// lines right below it that can continue it (agentTaskContinues), at any
// indentation — the editor writes a line break inside a task that way, at
// column 0 —, and its annotations and 🤖 marker are on its first line.

import {
  agentInKanbanBoard,
  agentMarkerText,
  agentTaskContinues,
  agentTaskLines,
} from './agentTasks'
import { extractDeadlineAnnotations, taskAnnotationsToMd } from './markdownInline'

const TASK_LINE_RE = /^([ \t]*[-*+] \[[ xX]\])(?: (.*))?$/
const LIST_ITEM_RE = /^[ \t]*(?:[-*+]|\d+\.)(?:[ \t]|$)/

/** A section's text as lines without their CR, with what to give back when it is written. */
interface Lines {
  lines: string[]
  bom: string
  eol: string
}

function readLines(content: string): Lines {
  const text = String(content ?? '')
  const bom = text.startsWith('﻿') ? '﻿' : ''
  return {
    lines: text.slice(bom.length).split('\n').map((l) => l.replace(/\r$/, '')),
    bom,
    eol: text.includes('\r\n') ? '\r\n' : '\n',
  }
}

function writeLines({ lines, bom, eol }: Lines): string {
  return bom + lines.join(eol)
}

const leadOf = (line: string): string => (/^[ \t]*/.exec(line) as RegExpExecArray)[0]
const widthOf = (line: string): number => leadOf(line).replace(/\t/g, '    ').length
const blank = (line: string | undefined): boolean => !line || !line.trim()

/**
 * The lines of the task whose first line is `index`: [index, descEnd) is the
 * task and its continuation lines (its brief); [index, end) adds what hangs
 * under it — its subtasks and anything indented deeper, with their own
 * continuation lines (a blank line inside it only when more of it follows).
 * Inside a kanban board only the lines no deeper than the card continue it (a
 * deeper one hangs under it), as agentTaskLines reads them. `board`: whether
 * the task is in one, when the caller knows it already (it is read otherwise:
 * a walk up the section).
 */
export function agentTaskBlock(
  lines: readonly string[],
  index: number,
  board: boolean = agentInKanbanBoard([...lines], index),
): { descEnd: number; end: number } {
  const first = lines[index] ?? ''
  const own = widthOf(first)
  let descEnd = index + 1
  while (descEnd < lines.length) {
    const next = lines[descEnd]
    if ((board && leadOf(next).length > leadOf(first).length) || !agentTaskContinues(next)) break
    descEnd++
  }
  let end = descEnd
  while (end < lines.length) {
    const line = lines[end]
    if (blank(line)) {
      let more = end + 1
      while (more < lines.length && blank(lines[more])) more++
      if (more < lines.length && widthOf(lines[more]) > own) {
        end = more
        continue
      }
      break
    }
    if (widthOf(line) > own) {
      end++
      continue
    }
    // At the task's depth or left of it: a lazy continuation of the line above carries it on
    // (it follows a line of the block: a blank line was never crossed to reach it); a list
    // item, a fence or a comment ends it.
    if (end > descEnd && !LIST_ITEM_RE.test(line) && agentTaskContinues(line)) {
      end++
      continue
    }
    break
  }
  return { descEnd, end }
}

/** The brief of task `index`: its continuation lines as written, each trimmed, one per line. */
export function agentTaskDescription(content: string, index: number): string {
  const { lines } = readLines(content)
  if (!TASK_LINE_RE.test(lines[index] ?? '')) return ''
  const { descEnd } = agentTaskBlock(lines, index)
  return lines.slice(index + 1, descEnd).map((l) => l.trim()).filter(Boolean).join('\n')
}

/** The longest run of backticks in `text`. */
function longestTicks(text: string): number {
  let best = 0
  for (const run of text.match(/`+/g) ?? []) best = Math.max(best, run.length)
  return best
}

/**
 * A brief typed by the user as the continuation lines of a task: each line
 * trimmed, the blank ones dropped (a blank line would end the task). A line
 * that would start a block of its own instead of carrying the task on — a list
 * item, a code fence, an HTML comment — is written so it reads the same and
 * stays text: a bullet's marker becomes "•", a number's "1." becomes "1)", and
 * anything else goes in an inline code span.
 */
export function agentDescriptionLines(text: string): string[] {
  const out: string[] = []
  for (const raw of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (agentTaskContinues(line)) {
      out.push(line)
      continue
    }
    const item = /^(?:([-*+])|(\d+)\.)(?:[ \t]+(.*))?$/.exec(line)
    if (item) {
      const rest = (item[3] ?? '').trim()
      out.push(item[2] !== undefined ? `${item[2]})${rest ? ` ${rest}` : ''}` : `•${rest ? ` ${rest}` : ''}`)
      continue
    }
    const ticks = '`'.repeat(longestTicks(line) + 1)
    out.push(`${ticks} ${line} ${ticks}`)
  }
  return out
}

/**
 * The text of a task's first line as the user writes it: without its 📅 ⏰ 🔺
 * annotations and its 🤖 marker, inline marks kept. '' when `line` is not a task.
 */
export function agentTaskTitleText(line: string): string {
  const m = TASK_LINE_RE.exec(String(line ?? '').replace(/\r$/, ''))
  if (!m) return ''
  return extractDeadlineAnnotations(m[2] ?? '').text.replace(/\s+/g, ' ').trim()
}

/**
 * `content` with the text of task `index`'s first line replaced by `title`
 * (one line): its box, its annotations and its marker stay, written as the
 * editor writes them. Null when there is nothing to write (no task there, an
 * empty title, the same text).
 */
export function withAgentTaskTitle(content: string, index: number, title: string): string | null {
  const text = String(title ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return null
  const doc = readLines(content)
  const m = TASK_LINE_RE.exec(doc.lines[index] ?? '')
  if (!m) return null
  const a = extractDeadlineAnnotations(m[2] ?? '')
  doc.lines[index] = `${m[1]} ${text}${taskAnnotationsToMd(a.due, a.alarm, a.importance, a.agentId, a.agentState)}`
  const next = writeLines(doc)
  return next === content ? null : next
}

/**
 * `content` with the brief of task `index` (its continuation lines) replaced by
 * `text` (agentDescriptionLines). Null when there is nothing to write, or for a
 * kanban card: a card is one line.
 */
export function withAgentTaskDescription(content: string, index: number, text: string): string | null {
  const doc = readLines(content)
  if (!TASK_LINE_RE.test(doc.lines[index] ?? '') || agentInKanbanBoard(doc.lines, index)) return null
  const { descEnd } = agentTaskBlock(doc.lines, index)
  doc.lines.splice(index + 1, descEnd - index - 1, ...agentDescriptionLines(text))
  const next = writeLines(doc)
  return next === content ? null : next
}

// ── New tasks and moves ─────────────────────────────────────────────────────

/** Where lines go: before line `at`, the first one at indentation `indent`, after a blank line when `gap`. */
interface Place {
  at: number
  indent: string
  gap: boolean
}

/** The last task outside a kanban board among the least indented ones (the one appendPlace goes after); -1 without one. */
function lastOuterTask(lines: readonly string[]): number {
  const tasks = agentTaskLines(lines.join('\n')).filter((t) => !agentInKanbanBoard([...lines], t.index))
  if (tasks.length === 0) return -1
  const least = Math.min(...tasks.map((t) => widthOf(lines[t.index])))
  return ([...tasks].reverse().find((t) => widthOf(lines[t.index]) === least) as (typeof tasks)[number]).index
}

/**
 * Where a task goes at the END of a section: after the last task outside a
 * kanban board among the least indented ones (with what hangs under it), at its
 * indentation; without one, after the last line of text — a blank line between
 * when that line is not a task (the task starts a list of its own).
 */
function appendPlace(lines: readonly string[]): Place {
  const last = lastOuterTask(lines)
  if (last >= 0) return { at: agentTaskBlock(lines, last).end, indent: leadOf(lines[last]), gap: false }
  let at = lines.length
  while (at > 0 && blank(lines[at - 1])) at--
  return { at, indent: '', gap: at > 0 && !TASK_LINE_RE.test(lines[at - 1]) }
}

/** `block` (a task with what hangs under it, written at `from`) moved to indentation `to`: its first line and every line deeper than it. */
function reindent(block: readonly string[], from: string, to: string): string[] {
  if (from === to) return [...block]
  return block.map((line, i) => {
    if (i > 0 && (!line.startsWith(from) || leadOf(line).length <= from.length)) return line
    return to + line.slice(from.length)
  })
}

/** Inserts `block` (first line at `from`) at `place`; the index of its first line. */
function insertAt(lines: string[], place: Place, block: readonly string[], from: string): number {
  const moved = reindent(block, from, place.indent)
  if (lines.length === 1 && blank(lines[0])) {
    lines.splice(0, 1, ...moved)
    return 0
  }
  const add = place.gap ? ['', ...moved] : moved
  lines.splice(place.at, 0, ...add)
  return place.at + (place.gap ? 1 : 0)
}

/** Where a task goes in a section: before or after another task (by the index of its first line), or at the end. */
export type AgentTaskTarget = { before: number } | { after: number } | 'end'

/**
 * The place of `target` in `lines`, null when it cannot take a task: its
 * anchor is not a task, or sits in a kanban board (a card is one line, in a
 * column: a task with a brief would break the board).
 */
function placeOf(lines: readonly string[], target: AgentTaskTarget): Place | null {
  if (target === 'end') return appendPlace(lines)
  const anchor = 'before' in target ? target.before : target.after
  if (!TASK_LINE_RE.test(lines[anchor] ?? '') || agentInKanbanBoard([...lines], anchor)) return null
  return {
    at: 'before' in target ? anchor : agentTaskBlock(lines, anchor).end,
    indent: leadOf(lines[anchor]),
    gap: false,
  }
}

/** The result of an edit that puts a task somewhere: the new content and the index of the task's first line in it. */
export interface AgentTaskPlaced {
  content: string
  index: number
}

/**
 * Where a NEW task goes: at the end of the section (appendPlace) — but when the
 * list it would close ends with ticked tasks, before the first of that run,
 * where an unticked task sits with the editor's "Move checked items to the
 * bottom" (and where the user looks for the pending ones either way).
 */
function addPlace(lines: readonly string[]): Place {
  const place = appendPlace(lines)
  const last = lastOuterTask(lines)
  if (last < 0) return place
  const list = agentTaskSiblings(lines, last)
  let first = list.length
  while (first > 0 && checkedLine(lines[list[first - 1]])) first--
  return first === list.length ? place : { ...place, at: list[first] }
}

/**
 * A new task at the end of a section, above the ticked tasks its last list
 * ends with (addPlace), queued with id `id`: the first line of `text` is its
 * title, the rest its brief (agentDescriptionLines). Null without a title.
 */
export function agentAddTask(content: string, text: string, id: string): AgentTaskPlaced | null {
  const typed = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  while (typed.length > 0 && blank(typed[0])) typed.shift()
  const title = (typed[0] ?? '').replace(/\s+/g, ' ').trim()
  const marker = agentMarkerText(id, 'queued')
  if (!title || !marker) return null
  const block = [`- [ ] ${title} ${marker}`, ...agentDescriptionLines(typed.slice(1).join('\n'))]
  const doc = readLines(content)
  const index = insertAt(doc.lines, addPlace(doc.lines), block, '')
  return { content: writeLines(doc), index }
}

/** A task taken out of a section: what is left, and its lines (first one at `indent`). */
export interface AgentTaskCut {
  content: string
  lines: string[]
  indent: string
}

/**
 * Task `index` taken out of `content` with what hangs under it (agentTaskBlock).
 * Null when there is no task there, or for a kanban card: a card stays in its
 * board (out of it, it would be a task with a column's indentation in a
 * plain list; the board is where it moves).
 */
export function agentCutTask(content: string, index: number): AgentTaskCut | null {
  const doc = readLines(content)
  if (!TASK_LINE_RE.test(doc.lines[index] ?? '') || agentInKanbanBoard(doc.lines, index)) return null
  const { end } = agentTaskBlock(doc.lines, index)
  const lines = doc.lines.splice(index, end - index)
  if (doc.lines.length === 0) doc.lines.push('')
  return { content: writeLines(doc), lines, indent: leadOf(lines[0]) }
}

/** A cut task (agentCutTask) put into `content` at `target`. Null when the target cannot take it. */
export function agentInsertTask(content: string, cut: Pick<AgentTaskCut, 'lines' | 'indent'>, target: AgentTaskTarget): AgentTaskPlaced | null {
  const doc = readLines(content)
  const place = placeOf(doc.lines, target)
  if (!place) return null
  const index = insertAt(doc.lines, place, cut.lines, cut.indent)
  return { content: writeLines(doc), index }
}

/**
 * Task `index` moved inside its own section, with what hangs under it, to
 * `target` (whose index is read in `content` as it is). Null when nothing
 * would change, the target is inside the task itself or cannot take it, or
 * the task is a kanban card (it stays in its board: agentCutTask).
 */
export function agentMoveTaskWithin(content: string, index: number, target: AgentTaskTarget): AgentTaskPlaced | null {
  const doc = readLines(content)
  if (!TASK_LINE_RE.test(doc.lines[index] ?? '') || agentInKanbanBoard(doc.lines, index)) return null
  const { end } = agentTaskBlock(doc.lines, index)
  let shifted: AgentTaskTarget = target
  if (target !== 'end') {
    const anchor = 'before' in target ? target.before : target.after
    if (anchor >= index && anchor < end) return null
    const at = anchor >= end ? anchor - (end - index) : anchor
    shifted = 'before' in target ? { before: at } : { after: at }
  }
  const block = doc.lines.splice(index, end - index)
  const place = placeOf(doc.lines, shifted)
  if (!place) return null
  const placed = insertAt(doc.lines, place, block, leadOf(block[0]))
  const next = writeLines(doc)
  return next === content ? null : { content: next, index: placed }
}

// ── "Move checked items to the bottom" ──────────────────────────────────────

const checkedLine = (line: string): boolean => /^[ \t]*[-*+] \[[xX]\]/.test(line)

/**
 * Whether the box of task `index` of `content` is ticked (a BOM on the first
 * line does not count); null when line `index` is not a task.
 */
export function agentTaskCheckedAt(content: string, index: number): boolean | null {
  const line = readLines(content).lines[index] ?? ''
  return TASK_LINE_RE.test(line) ? checkedLine(line) : null
}

/**
 * The first lines of the siblings of task `index` — the tasks of its own list,
 * at its depth (under the same parent: a shallower line ends the list), one
 * right after the block of the other (agentTaskBlock): a blank line, a line of
 * another kind or a shallower one ends the list. The task is not a kanban card
 * (the caller checks it): neither is any of them, a board's markers end a list.
 * One walk down the section: a list that does not hold the task is skipped whole.
 */
function agentTaskSiblings(lines: readonly string[], index: number): number[] {
  const own = widthOf(lines[index] ?? '')
  const sibling = (i: number) => TASK_LINE_RE.test(lines[i] ?? '') && widthOf(lines[i]) === own
  for (let start = 0; start <= index;) {
    if (!sibling(start)) {
      start++
      continue
    }
    const chain: number[] = []
    let at = start
    while (at < lines.length && sibling(at)) {
      chain.push(at)
      at = agentTaskBlock(lines, at, false).end
    }
    if (chain.includes(index)) return chain
    // Nothing in [start, at) starts a list of that depth (it is this list's tasks and what hangs under them).
    start = at
  }
  return []
}

/**
 * Task `index` (just checked / unchecked, as `content` already says) moved in
 * its list as the editor's "Move checked items to the bottom" moves it
 * (lib/listItemMove.ts → sortedIndexOnToggle), with what hangs under it:
 * checked → after its last sibling; unchecked → right before its first checked
 * sibling (none: it stays). Null when it does not move, or for a kanban card
 * (its board moves it).
 */
export function agentSortCheckedTask(content: string, index: number): AgentTaskPlaced | null {
  const { lines } = readLines(content)
  if (!TASK_LINE_RE.test(lines[index] ?? '') || agentInKanbanBoard(lines, index)) return null
  const others = agentTaskSiblings(lines, index).filter((i) => i !== index)
  if (others.length === 0) return null
  if (checkedLine(lines[index])) {
    const last = others[others.length - 1]
    return last < index ? null : agentMoveTaskWithin(content, index, { after: last })
  }
  const firstChecked = others.find((i) => checkedLine(lines[i]))
  return firstChecked === undefined ? null : agentMoveTaskWithin(content, index, { before: firstChecked })
}

/**
 * The view's edit of task `index` from `before` to `after` (its box set to
 * `checked`), then sorted as the editor sorts it (agentSortCheckedTask) — only
 * when the box changed: a done task already ticked stays where it is, as with
 * the editor's "Mark as done". Null when it does not move.
 */
export function agentSortOnCheck(before: string, after: string, index: number, checked: boolean): AgentTaskPlaced | null {
  const was = agentTaskCheckedAt(before, index)
  return was === null || was === checked ? null : agentSortCheckedTask(after, index)
}
