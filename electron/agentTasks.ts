// Agent tasks — pure logic (no fs, no Electron, no Node-only API).
//
// A checklist task ('- [ ] …') can be handed to an external AI agent through
// the CLI ('noteflow task …', cli/noteflow.js section "Agent tasks"). Two
// pieces, both synced:
//  - the STATE travels on the task's own line, as a marker written after the
//    📅/⏰/🔺 annotations:  - [ ] Fix X 📅2026-12-01 🔺high 🤖k3f9a:running
//  - the DETAIL lives in the note folder's reserved agent.md (AGENT_MD — NOT a
//    section, never listed in note.md), one block per task:
//        <!-- task:k3f9a -->
//        key: value
//        ---
//        …markdown report…
//        <!-- /task:k3f9a -->
// The LINE is the source of truth for the state; 'no-signal' and 'accepted' are
// derived and never written on it. Docs: `.agents/context/agent-tasks/format.md`.
//
// ⚠️ MIRRORS: this file and src/lib/agentTasks.ts are the SAME text below the
// marker line (electron/ does not import from src/ and vice versa), and both
// must behave exactly like the CLI's functions of the same name. Pinned by
// tests/electron/agentTasks.test.ts (file identity + parity with the CLI).
// ── mirrored below this line ──

/** Reserved file of a note folder: the agent-task reports. Not a section. */
export const AGENT_MD = 'agent.md'

export const AGENT_TASK_STATES = ['queued', 'running', 'waiting', 'review', 'done', 'failed', 'interrupted'] as const
export const AGENT_LIVE_STATES: readonly string[] = ['running', 'waiting']
/** States of a task whose agent is through with it: their blocks may be discarded by age. */
export const AGENT_FINISHED_STATES: readonly string[] = ['done', 'failed']
export const AGENT_NO_SIGNAL = 'no-signal'
/** Shown for a queued task an agent already took and has not started (agentAcceptance). Derived too: never written on a line. */
export const AGENT_ACCEPTED = 'accepted'
export const AGENT_STALE_MINUTES = 90
export const AGENT_DISCARD_AFTER_DAYS = 30
export const AGENT_ORPHAN_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const AGENT_ID_RE = /^[a-z0-9]{5}$/
export const AGENT_STATE_RE = /^[A-Za-z][A-Za-z0-9_-]*$/
const AGENT_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

// THE marker: '🤖<id>:<state>' as its own word of a task line. Written at the
// end of the line; read anywhere in it. The state is any word: an unknown one
// (a newer client) is kept as opaque text and never overwritten.
export const AGENT_MARKER_RE = /(^|[ \t])🤖([a-z0-9]{5}):([A-Za-z][A-Za-z0-9_-]*)(?=[ \t]|$)/u
const AGENT_MARKER_ALL_RE = new RegExp(AGENT_MARKER_RE.source, 'gu')
// The same marker in a text of several lines (LF or CRLF).
const AGENT_MARKER_LINES_RE = /(^|[ \t])🤖([a-z0-9]{5}):([A-Za-z][A-Za-z0-9_-]*)(?=[ \t\r]|$)/gmu
const AGENT_TASK_LINE_RE = /^([ \t]*[-*+] \[([ xX])\])(?: (.*))?$/
// Same annotations as extractDeadlineAnnotations (src/lib/markdownInline.ts).
const AGENT_ANNOTATIONS_RE = /📅\d{4}-\d{2}-\d{2}|⏰\d{2}:\d{2}|🔺(?:low|medium|high)/gu

export interface AgentMarker {
  id: string
  state: string
}

export interface AgentTaskLine {
  line: string
  checked: boolean
  body: string
  /**
   * The task's text as shown to people: no 🤖 marker, no 📅/⏰/🔺 annotations,
   * ONE line. From agentTaskLines: the whole task — its first line and its
   * continuation lines (`more`), joined with spaces.
   */
  text: string
  marker: AgentMarker | null
  /** 0-based line index in the section of the task's first line (agentTaskLines only). */
  index: number
  /**
   * The text (as `text`) of each continuation line of the task, in order: a
   * line break inside the task (agentTaskContinues). [] for a one-line task
   * (agentTaskLines only).
   */
  more: string[]
}

/** One block of agent.md. `meta` values are single-line strings. */
export interface AgentBlock {
  id: string
  meta: Record<string, string>
  body: string
}

/** Is this file name (inside a note folder) the reserved agent-task file? */
export function isAgentFile(name: string): boolean {
  return name === AGENT_MD
}

/** Is this notes-dir-relative path ('<dir>/<file>') a note folder's agent.md? */
export function isAgentFilePath(relPath: string): boolean {
  const i = relPath.indexOf('/')
  return i > 0 && relPath.slice(i + 1) === AGENT_MD
}

/** The marker text of a task: '🤖<id>:<state>', or '' when either part is not writable. */
export function agentMarkerText(id: string | null | undefined, state: string | null | undefined): string {
  return id && state && AGENT_ID_RE.test(id) && AGENT_STATE_RE.test(state) ? `🤖${id}:${state}` : ''
}

/**
 * `text` (any number of lines) without its agent markers: each one goes with
 * the whitespace right before it, nothing else changes. For every place that
 * shows or counts the text of a note outside the editor: search, word counts,
 * snippets, notifications, the semantic index. Never for text that is saved.
 */
export function stripAgentMarkers(text: string): string {
  if (!text.includes('🤖')) return text
  return text.replace(AGENT_MARKER_LINES_RE, '')
}

/** A task's text as shown to people and agents — no 🤖 marker, no 📅/⏰/🔺 annotations. */
export function agentTaskText(body: string): string {
  return String(body || '').replace(AGENT_MARKER_ALL_RE, ' ').replace(AGENT_ANNOTATIONS_RE, ' ').replace(/\s+/g, ' ').trim()
}

/** One physical line as a checklist task, or null when it isn't one. */
export function parseAgentTaskLine(line: string): Omit<AgentTaskLine, 'index' | 'more'> | null {
  const m = AGENT_TASK_LINE_RE.exec(line)
  if (!m) return null
  const body = m[3] || ''
  const mk = AGENT_MARKER_RE.exec(body)
  return { line, checked: m[2] !== ' ', body, text: agentTaskText(body), marker: mk ? { id: mk[2], state: mk[3] } : null }
}

/**
 * `line` (a task line) with its marker set to '🤖<id>:<state>' at the END of
 * the line — after the 📅/⏰/🔺 annotations — or removed (`state` null). Any
 * marker already there is dropped first. Not a task line → unchanged.
 */
export function withAgentMarker(line: string, id: string, state: string | null): string {
  const m = AGENT_TASK_LINE_RE.exec(line)
  if (!m) return line
  const raw = m[3] || ''
  let body = raw.replace(AGENT_MARKER_ALL_RE, '').replace(/[ \t]+$/, '')
  if (/^🤖/u.test(raw)) body = body.replace(/^[ \t]+/, '')
  return [m[1], body, state ? `🤖${id}:${state}` : ''].filter(Boolean).join(' ')
}

/**
 * Can `line` (no CR) carry on the text of the list item right above it — a
 * lazy continuation line? The editor writes a line break inside a task (a hard
 * break) as the rest of the text on the next line, NOT indented, and reads any
 * such line of a list back into the item above. It can't when it is blank (the
 * end of the paragraph), a list item of its own (any marker, any depth, an
 * empty one too), a code fence (as agentTaskLines reads them) or a line that
 * starts with `<!--` (the kanban / drawing markers among them).
 */
export function agentTaskContinues(line: string): boolean {
  if (!line.trim() || /^[ \t]*(?:[-*+]|\d+\.)(?:[ \t]|$)/.test(line) || /^[ \t]*<!--/.test(line)) return false
  const f = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line)
  return !f || (f[1][0] === '`' && f[2].includes('`'))
}

// A kanban board's markers, at column 0 (KANBAN_OPEN_RE / KANBAN_CLOSE_RE of src/lib/kanban.ts).
const KANBAN_OPEN_LINE_RE = /^<!--[ \t]*kanban(?:[ \t]+(.*?))?[ \t]*-->[ \t]*$/
const KANBAN_CLOSE_LINE_RE = /^<!--[ \t]*\/kanban[ \t]*-->[ \t]*$/

/**
 * Whether line `index` of `lines` sits inside a kanban board: the nearest
 * board marker above it opens one. Mirror of agentInKanbanBoard in
 * cli/noteflow.js (and the same code in the other app mirror).
 */
export function agentInKanbanBoard(lines: string[], index: number): boolean {
  for (let i = index - 1; i >= 0; i--) {
    const line = lines[i].replace(/\r$/, '')
    if (KANBAN_CLOSE_LINE_RE.test(line)) return false
    if (KANBAN_OPEN_LINE_RE.test(line)) return true
  }
  return false
}

/**
 * The checklist tasks of a section's markdown, in document order. Lines
 * inside a fenced code block are not tasks. CRLF tolerant.
 *
 * A task's text goes on over the lines right below its first one that can
 * continue it (agentTaskContinues), at ANY indentation — what the editor shows
 * (src/lib/markdownHtml.ts parseMdListItems adds every such line to the item
 * above, and the save writes it back at column 0): `more`, and `text` is the
 * whole task in one line. Inside a kanban board only the lines indented no
 * deeper than the card continue it: a deeper one is the card's `extra`
 * (src/lib/kanban.ts), what hangs under it (the CLI's agentTaskChildren). The
 * 🤖 marker is read on the first line only.
 */
export function agentTaskLines(content: string): AgentTaskLine[] {
  const lines = String(content || '').split('\n')
  const tasks: AgentTaskLine[] = []
  const width = (s: string) => (/^[ \t]*/.exec(s) as RegExpExecArray)[0].length
  // The open fenced code block, CommonMark's rules: it closes on a line of
  // only the same character, at least as long; a backtick line with another
  // backtick after the run ('```x``` inline') opens nothing.
  let fence: { char: string; len: number } | null = null
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\r$/, '')
    if (i === 0) line = line.replace(/^\uFEFF/, '') // a BOM is not part of the first line
    const f = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (f && f[1][0] === fence.char && f[1].length >= fence.len && !f[2].trim()) fence = null
      continue
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = { char: f[1][0], len: f[1].length }
      continue
    }
    const task = parseAgentTaskLine(line)
    if (!task) continue
    const more: string[] = []
    const board = agentInKanbanBoard(lines, i)
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].replace(/\r$/, '')
      if ((board && width(next) > width(line)) || !agentTaskContinues(next)) break
      const text = agentTaskText(next)
      if (text) more.push(text)
    }
    tasks.push({ ...task, text: [task.text, ...more].filter(Boolean).join(' '), index: i, more })
  }
  return tasks
}

/**
 * `content` (a section's markdown) with the marker of task `id` set to `state`
 * — or removed (`state` null) — on EVERY task line that carries that id
 * (strict reading: agentTaskLines). Each line keeps its own line ending; the
 * rest of the text is untouched. Returns the same string when nothing changed.
 */
export function setAgentMarkerInContent(content: string, id: string, state: string | null): string {
  const targets = new Set(agentTaskLines(content).filter((t) => t.marker?.id === id).map((t) => t.index))
  if (targets.size === 0) return content
  const lines = content.split('\n')
  for (const i of targets) {
    const cr = lines[i].endsWith('\r') ? '\r' : ''
    const bom = i === 0 && lines[i].startsWith('\uFEFF') ? '\uFEFF' : ''
    const bare = lines[i].slice(bom.length, lines[i].length - cr.length)
    lines[i] = `${bom}${withAgentMarker(bare, id, state)}${cr}`
  }
  return lines.join('\n')
}

/**
 * `content` with EVERY agent marker removed from its task lines (strict
 * reading). For a COPY of a section or note: the copy must not claim the
 * tasks of the original (a task id is unique across the notes dir).
 */
export function clearAgentMarkersInContent(content: string): string {
  if (!content.includes('🤖')) return content
  let out = content
  for (const id of new Set(agentTaskLines(content).filter((t) => t.marker).map((t) => (t.marker as AgentMarker).id))) {
    out = setAgentMarkerInContent(out, id, null)
  }
  return out
}

/** The state to SHOW — 'no-signal' for a running / waiting task whose last signal is older than `staleMinutes` (or unknown). */
export function agentDisplayState(state: string, lastSignal: string | undefined, staleMinutes: number, nowMs: number): string {
  if (!AGENT_LIVE_STATES.includes(state)) return state
  const at = Date.parse(lastSignal || '')
  return Number.isFinite(at) && nowMs - at <= staleMinutes * 60000 ? state : AGENT_NO_SIGNAL
}

// agent.md ─ parser / writer

const AGENT_BLOCK_OPEN_RE = /^<!-- task:([a-z0-9]{5}) -->[ \t]*$/
const AGENT_BLOCK_CLOSE_RE = /^<!-- \/task:([a-z0-9]{5}) -->[ \t]*$/
const AGENT_META_RE = /^([A-Za-z][A-Za-z0-9]*):[ \t]?(.*)$/
const AGENT_BODY_SEPARATOR = '---'
// Written in this order (the same on every machine, so the line merge of the
// sync sees aligned headers); keys this version does not know follow, as read.
export const AGENT_META_KEYS: readonly string[] = [
  'title', 'section', 'state', 'createdAt', 'startedAt', 'finishedAt', 'lastSignal', 'machine', 'agent', 'cwd',
  'onFinish', 'batch', 'progress', 'question', 'failReason',
  'gitBranch', 'gitStartHead', 'gitEndHead', 'gitCommits', 'gitFilesChanged', 'orphanedAt',
]

/**
 * The Claude Desktop session a task's agent works in: the optional
 * `desktopSession` key (CLI 2.21.0, `task start` from a Claude Code that Claude
 * Desktop launched — CLAUDE_CODE_HOST_SESSION_ID). Out of AGENT_META_KEYS like
 * `run` and `model`. Its link, `claude://code/continue?session=<id>`, is built
 * by main only, from an id that passes this — the same rule as the CLI's and
 * as Claude Desktop's own check of that link.
 */
export const AGENT_DESKTOP_SESSION_RE = /^local_[A-Za-z0-9-]{1,64}$/

/** Does a machine name of a block (`machine`, the CLI's hostname) name this one (`host`)? Hostnames ignore case. */
export function agentSameMachine(machine: string | null | undefined, host: string | null | undefined): boolean {
  const a = String(machine ?? '').trim().toLowerCase()
  return a !== '' && a === String(host ?? '').trim().toLowerCase()
}

/**
 * The Claude Desktop session of a block that can be opened on this computer
 * (`host` = its hostname): a valid `desktopSession` of a task started HERE —
 * the session lives in the Claude Desktop of the machine the agent ran on.
 * Null otherwise (no session, a malformed one, another machine).
 */
export function agentDesktopSessionHere(meta: Readonly<Record<string, string>> | null | undefined, host: string | null | undefined): string | null {
  const session = String(meta?.desktopSession ?? '').trim()
  if (!AGENT_DESKTOP_SESSION_RE.test(session)) return null
  return agentSameMachine(meta?.machine, host) ? session : null
}

/**
 * The optional `accepted` key of a block: an agent took this task TOGETHER with
 * others and has not started it — `task start a b c` on all but the first,
 * `noteflow run`, `task accept`. One line, because a merge of agent.md takes a
 * key whole:
 *   accepted: <ISO> ids=<id>,<id>,… [machine=…] [agent=…] [session=local_…] [run=<token>]
 * Out of AGENT_META_KEYS, like `run`: a version that does not know it keeps it
 * as read — and also never clears it, so what it says is judged by its time
 * (agentAcceptance).
 */
export interface AgentAccepted {
  /** When the group was taken (ISO). */
  at: string
  /** Every task of the group, this one and the one it starts with included. */
  ids: string[]
  machine: string
  agent: string
  /** The Claude Desktop session that took it (AGENT_DESKTOP_SESSION_RE), '' for none. */
  session: string
  /** The token of the `noteflow run` that took it, '' outside one. */
  run: string
}

const AGENT_ISO_RE = /^\d{4}-\d{2}-\d{2}T\S+$/
const AGENT_RUN_TOKEN_RE = /^[a-f0-9]{16}$/
/** How far ahead of this clock a time of another device is still taken as it says (its clock off a little). */
export const AGENT_CLOCK_SLACK_MS = 5 * 60000

/**
 * The `accepted` value of a block, or null when it can't be read: no date
 * first, no valid id. Tolerant with the rest: words it does not know are
 * skipped, a malformed session or run reads ''. It is synced content.
 */
export function parseAgentAccepted(value: string | null | undefined): AgentAccepted | null {
  const [at, ...words] = String(value ?? '').trim().split(/\s+/)
  if (!AGENT_ISO_RE.test(at) || !Number.isFinite(Date.parse(at))) return null
  const read: Record<string, string> = {}
  for (const word of words) {
    const eq = word.indexOf('=')
    if (eq > 0) read[word.slice(0, eq)] = word.slice(eq + 1)
  }
  const ids = [...new Set((read.ids || '').split(',').filter((id) => AGENT_ID_RE.test(id)))]
  if (ids.length === 0) return null
  const decode = (v: string | undefined) => agentOneLine((v || '').replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try { return decodeURIComponent(run) } catch { return run }
  }))
  return {
    at,
    ids,
    machine: decode(read.machine),
    agent: decode(read.agent),
    session: AGENT_DESKTOP_SESSION_RE.test(read.session || '') ? read.session : '',
    run: AGENT_RUN_TOKEN_RE.test(read.run || '') ? read.run : '',
  }
}

/** The inverse of parseAgentAccepted. White space, control characters and '%' of a value go as %XX: a space ends a word. */
export function serializeAgentAccepted(a: Pick<AgentAccepted, 'at' | 'ids'> & Partial<AgentAccepted>): string {
  // eslint-disable-next-line no-control-regex
  const encode = (v: string | undefined) => agentOneLine(v).replace(/[%\s\x00-\x1f\x7f]/g, (ch) => encodeURIComponent(ch))
  const words = [a.at, `ids=${a.ids.join(',')}`]
  if (encode(a.machine)) words.push(`machine=${encode(a.machine)}`)
  if (encode(a.agent)) words.push(`agent=${encode(a.agent)}`)
  if (a.session) words.push(`session=${a.session}`)
  if (a.run) words.push(`run=${a.run}`)
  return words.join(' ')
}

/**
 * Is the task of a block (`meta`) accepted right now? Only for a task whose
 * line says `queued` and is not ticked (agentTaskDisplayState checks it).
 * Returns what its `accepted` key says, or null:
 *   - without the key, or with one older than the block's own `startedAt`: the
 *     task was started since, by a version that does not know the key;
 *   - with a request to run it on another computer, pending or refused
 *     (`runOn` / `runRejected`): that is what the task is waiting on;
 *   - once nothing has been heard of its GROUP for `staleMinutes`: the latest of
 *     the time it was taken and any later `lastSignal` / `finishedAt` of the
 *     blocks of `ids` (`metaOf`; one that is not known says nothing). A time
 *     further ahead than AGENT_CLOCK_SLACK_MS says nothing either: a wrong
 *     clock would hold the task for hours.
 */
export function agentAcceptance(
  meta: Readonly<Record<string, string>> | null | undefined,
  metaOf: (id: string) => Readonly<Record<string, string>> | null | undefined,
  staleMinutes: number,
  nowMs: number,
): AgentAccepted | null {
  if (!meta || meta.runOn || meta.runRejected) return null
  const accepted = parseAgentAccepted(meta.accepted)
  if (!accepted) return null
  const at = Date.parse(accepted.at)
  const startedAt = Date.parse(meta.startedAt || '')
  if (at - nowMs > AGENT_CLOCK_SLACK_MS || (Number.isFinite(startedAt) && at < startedAt)) return null
  let last = at
  for (const id of accepted.ids) {
    const mate = metaOf(id)
    for (const value of [mate?.lastSignal, mate?.finishedAt]) {
      const ms = Date.parse(value || '')
      if (Number.isFinite(ms) && ms > last && ms - nowMs <= AGENT_CLOCK_SLACK_MS) last = ms
    }
  }
  return nowMs - last <= staleMinutes * 60000 ? accepted : null
}

/**
 * The state to SHOW of a task: `state` and `checked` are its LINE's, `meta`
 * its block's. The two derived ones: 'accepted' for a queued, unticked task an
 * agent has taken (agentAcceptance) and 'no-signal' (agentDisplayState).
 */
export function agentTaskDisplayState(
  state: string,
  checked: boolean,
  meta: Readonly<Record<string, string>> | null | undefined,
  metaOf: (id: string) => Readonly<Record<string, string>> | null | undefined,
  staleMinutes: number,
  nowMs: number,
): string {
  if (state === 'queued') return !checked && agentAcceptance(meta, metaOf, staleMinutes, nowMs) ? AGENT_ACCEPTED : state
  return agentDisplayState(state, meta?.lastSignal, staleMinutes, nowMs)
}

/**
 * The Claude Desktop session that accepted the task of a block, when it can be
 * opened on this computer (`host`): as agentDesktopSessionHere, from the
 * `accepted` key instead of the block's own (those are of an earlier attempt).
 */
export function agentAcceptedSessionHere(accepted: AgentAccepted | null | undefined, host: string | null | undefined): string | null {
  return accepted?.session && agentSameMachine(accepted.machine, host) ? accepted.session : null
}

/** Any value as the one line a header key holds. */
function agentOneLine(value: unknown): string {
  return String(value ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim()
}

/**
 * agent.md → blocks. Tolerant: text outside a block is ignored, a block left
 * open ends at the next one, a repeated id keeps its first block, header lines
 * that are not 'key: value' (the ⚠️ markers of a sync conflict) are skipped
 * and a repeated key keeps its LAST value.
 */
export function parseAgentDoc(text: string): AgentBlock[] {
  const lines = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n')
  const blocks: AgentBlock[] = []
  const seen = new Set<string>()
  let i = 0
  while (i < lines.length) {
    const open = AGENT_BLOCK_OPEN_RE.exec(lines[i])
    i++
    if (!open) continue
    const inner: string[] = []
    while (i < lines.length && !AGENT_BLOCK_OPEN_RE.test(lines[i])) {
      const close = AGENT_BLOCK_CLOSE_RE.exec(lines[i])
      if (close && close[1] === open[1]) { i++; break }
      inner.push(lines[i])
      i++
    }
    if (seen.has(open[1])) continue
    seen.add(open[1])
    const sep = inner.indexOf(AGENT_BODY_SEPARATOR)
    const meta: Record<string, string> = {}
    for (const line of sep < 0 ? inner : inner.slice(0, sep)) {
      const m = AGENT_META_RE.exec(line)
      if (m) meta[m[1]] = m[2].trim()
    }
    const body = sep < 0 ? '' : inner.slice(sep + 1).join('\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '')
    blocks.push({ id: open[1], meta, body })
  }
  return blocks
}

/** The inverse of parseAgentDoc ('' for no blocks). A body line that looks like a block delimiter is escaped. */
export function serializeAgentDoc(blocks: readonly AgentBlock[]): string {
  const parts: string[] = []
  for (const b of blocks) {
    const keys = [...AGENT_META_KEYS, ...Object.keys(b.meta).filter((k) => !AGENT_META_KEYS.includes(k))]
    const lines = [`<!-- task:${b.id} -->`]
    for (const key of keys) {
      const value = b.meta[key] === undefined || b.meta[key] === null ? '' : agentOneLine(b.meta[key])
      if (value !== '') lines.push(`${key}: ${value}`)
    }
    lines.push(AGENT_BODY_SEPARATOR)
    const body = String(b.body || '').replace(/\r\n?/g, '\n').replace(/\s+$/, '')
    if (body) {
      for (const line of body.split('\n')) {
        lines.push(AGENT_BLOCK_OPEN_RE.test(line) || AGENT_BLOCK_CLOSE_RE.test(line) ? `\\${line}` : line)
      }
    }
    lines.push(`<!-- /task:${b.id} -->`)
    parts.push(lines.join('\n'))
  }
  return parts.length ? parts.join('\n\n') + '\n' : ''
}

/** Does this agent.md text carry the ⚠️ markers a sync merge left in it? (They go with the next canonical write.) */
export function agentDocHasConflictMarks(text: string): boolean {
  return /^> ⚠/mu.test(text)
}

/**
 * Orphan bookkeeping of a note's blocks. `liveIds` = the task ids the note
 * still mentions (agentIdsIn). A block whose id is gone gets `orphanedAt` the
 * first time this sees it and is dropped once that is AGENT_ORPHAN_TTL_MS old;
 * an id that came back loses the stamp. MUTATES the blocks it keeps. Returns
 * { blocks, changed }.
 */
export function maintainAgentBlocks(
  blocks: AgentBlock[],
  liveIds: ReadonlySet<string>,
  nowMs: number,
): { blocks: AgentBlock[]; changed: boolean } {
  const kept: AgentBlock[] = []
  let changed = false
  for (const b of blocks) {
    if (liveIds.has(b.id)) {
      if (b.meta.orphanedAt !== undefined) { delete b.meta.orphanedAt; changed = true }
      kept.push(b)
      continue
    }
    const at = Date.parse(b.meta.orphanedAt || '')
    if (!Number.isFinite(at)) {
      b.meta.orphanedAt = new Date(nowMs).toISOString()
      changed = true
    } else if (nowMs - at >= AGENT_ORPHAN_TTL_MS) {
      changed = true
      continue
    }
    kept.push(b)
  }
  return { blocks: kept, changed }
}

/**
 * The task ids a note still MENTIONS — '🤖<id>:' anywhere in any of
 * `sections`. Conservative on purpose (it decides whether a block is an
 * orphan → deleted after a week): a marker on a line that no longer reads as
 * a task — its box removed, inside a quote or a code block — still keeps its
 * report alive.
 */
export function agentIdsIn(sections: ReadonlyArray<{ content?: string | null }> | null | undefined): Set<string> {
  const ids = new Set<string>()
  for (const s of sections || []) {
    for (const m of String(s.content || '').matchAll(/🤖([a-z0-9]{5}):/gu)) ids.add(m[1])
  }
  return ids
}

/**
 * `doc` (an agent.md) with the `state` of each block set to the state on its
 * task's LINE — the first task line that carries its id, in the order of
 * `sections` (strict reading: agentTaskLines). The line is the source of truth
 * for a task's state (reconcileAgentBlocks writes it into the block on every
 * write); a merge of a note's files ends with this, so that the two never
 * disagree because each was merged on its own (a block without a base, made
 * from an older line, is no vote on the state). A block without a line keeps
 * its own. Returns `doc` itself when nothing changes — and when it holds what
 * a rewrite would lose: the ⚠️ marks of an old line merge or one id in two
 * blocks (parseAgentDoc keeps the first; the other one's report would go).
 */
export function agentDocWithLineStates(doc: string, sections: ReadonlyArray<string | null | undefined>): string {
  if (agentDocHasConflictMarks(doc)) return doc
  const ids = String(doc || '').split(/\r?\n/).map((l) => AGENT_BLOCK_OPEN_RE.exec(l)?.[1]).filter((id): id is string => !!id)
  if (new Set(ids).size !== ids.length) return doc
  const states = new Map<string, string>()
  for (const content of sections) {
    for (const t of agentTaskLines(content ?? '')) if (t.marker && !states.has(t.marker.id)) states.set(t.marker.id, t.marker.state)
  }
  const blocks = parseAgentDoc(doc)
  let changed = false
  for (const b of blocks) {
    const state = states.get(b.id)
    if (state === undefined || b.meta.state === state) continue
    b.meta.state = state
    changed = true
  }
  return changed ? serializeAgentDoc(blocks) : doc
}

/**
 * The ids of the FINISHED blocks ('done' / 'failed', by the block's `state`)
 * older than `discardAfterDays` — measured from `finishedAt`, else
 * `lastSignal`, else `createdAt`; a block with none of them is never
 * discarded. 0 (or anything not a positive number) = never. `lineStates`
 * (id → the state on the task's LINE, which rules over the block's): a task
 * whose line says anything but done / failed is kept — it was reopened.
 *
 * Coordination (no race with the editor): main only REPORTS these ids
 * ('agent-tasks:read'); the renderer removes the marker from the task's line
 * (it owns the note's content) and THEN asks for the block's removal
 * ('agent-tasks:dismiss'). A crash in between leaves a block without a marker
 * — an orphan, dropped a week later — never a marker without its block's
 * removal being intended.
 */
export function discardableAgentIds(
  blocks: readonly AgentBlock[],
  discardAfterDays: number,
  nowMs: number,
  lineStates?: ReadonlyMap<string, string>,
): string[] {
  if (!Number.isFinite(discardAfterDays) || discardAfterDays <= 0) return []
  const ttl = discardAfterDays * 24 * 60 * 60 * 1000
  const ids: string[] = []
  for (const b of blocks) {
    const state = lineStates?.get(b.id) ?? b.meta.state ?? ''
    if (!AGENT_FINISHED_STATES.includes(state)) continue
    const at = [b.meta.finishedAt, b.meta.lastSignal, b.meta.createdAt].map((v) => Date.parse(v || '')).find((v) => Number.isFinite(v))
    if (at !== undefined && nowMs - at >= ttl) ids.push(b.id)
  }
  return ids
}

/**
 * Orphan bookkeeping of a whole agent.md (`text`) against the note's
 * `sections` — plus `extraLiveIds`, ids the caller still holds elsewhere (an
 * editor with unsaved changes): never orphaned. `rewrite`: the file must be
 * written again — a block changed, or the text carries the ⚠️ marks of a sync
 * merge (they go with the first canonical write; nothing is rewritten just to
 * tidy a file without blocks).
 */
export function maintainAgentDoc(
  text: string,
  sections: ReadonlyArray<{ content?: string | null }> | null | undefined,
  extraLiveIds: Iterable<unknown> | null | undefined,
  nowMs: number,
): { blocks: AgentBlock[]; rewrite: boolean } {
  const live = agentIdsIn(sections)
  for (const id of extraLiveIds ?? []) if (typeof id === 'string' && AGENT_ID_RE.test(id)) live.add(id)
  const res = maintainAgentBlocks(parseAgentDoc(text), live, nowMs)
  return { blocks: res.blocks, rewrite: res.changed || (res.blocks.length > 0 && agentDocHasConflictMarks(text)) }
}

/** What leaving agent.md as `blocks` does to the file (`current`: its text now, null = no file). */
export type AgentFileWrite = { kind: 'none' } | { kind: 'write'; content: string } | { kind: 'delete' }

/** The file is written in LF; without blocks it is removed; identical content is left alone. */
export function planAgentFileWrite(current: string | null, blocks: readonly AgentBlock[]): AgentFileWrite {
  const content = serializeAgentDoc(blocks)
  if (content === '') return current === null ? { kind: 'none' } : { kind: 'delete' }
  return current === content ? { kind: 'none' } : { kind: 'write', content }
}

/** `blocks` without the block of task `id` (the same array when it has none). */
export function withoutAgentBlock(blocks: AgentBlock[], id: string): AgentBlock[] {
  return blocks.some((b) => b.id === id) ? blocks.filter((b) => b.id !== id) : blocks
}

/**
 * A fresh task id: 5 chars [a-z0-9], not in `taken`. `randomByte` returns an
 * integer 0…255 (crypto in the main process; Math.random elsewhere is fine —
 * uniqueness comes from `taken`, not from the entropy).
 */
export function newAgentTaskId(
  taken: ReadonlySet<string>,
  randomByte: () => number = () => Math.floor(Math.random() * 256),
): string {
  let id: string
  do {
    id = ''
    for (let i = 0; i < 5; i++) id += AGENT_ID_ALPHABET[randomByte() % AGENT_ID_ALPHABET.length]
  } while (taken.has(id))
  return id
}

// Settings ─ settings.json `agentTasks` (local to the machine, never synced).
// The CLI reads `onFinish`, `commit`, `staleMinutes`, `agent` and
// `agentCommand` from the same object (on Windows it is the same file). `batchMode`, `models` and
// `efforts` are the app's alone: they reach `noteflow run` as its --parallel,
// --model and --effort flags.

/** How several tasks sent together are done: one after another in the agent's session, or one subagent per task at the same time. */
export type AgentBatchMode = 'sequential' | 'parallel'

/** How "Run" launches an agent: the bundled CLI in a terminal window, or a desktop app through a link. */
export type AgentLaunchMode = 'terminal' | 'claude-desktop' | 'codex-app' | 'opencode-app' | 'custom-url'
export const AGENT_LAUNCH_MODES: readonly AgentLaunchMode[] = ['terminal', 'claude-desktop', 'codex-app', 'opencode-app', 'custom-url']

/** The agent `noteflow run` launches in a terminal: a preset of the CLI, or 'custom' (the template in `agentCommand`). */
export type AgentRunPreset = 'claude' | 'codex' | 'gemini' | 'opencode' | 'custom'
export const AGENT_RUN_PRESET_NAMES: readonly AgentRunPreset[] = ['claude', 'codex', 'gemini', 'opencode', 'custom']
/** Other names the CLI takes for its presets (AGENT_RUN_ALIASES in cli/noteflow.js). */
const AGENT_RUN_PRESET_ALIASES: Readonly<Record<string, AgentRunPreset>> = { 'claude-code': 'claude', 'codex-cli': 'codex', 'gemini-cli': 'gemini' }
/** Longest command / link template kept. */
export const AGENT_TEMPLATE_MAX = 2000

/**
 * The presets that take a model (`noteflow run --model`, AGENT_RUN_MODEL_FLAGS
 * of the CLI). Not OpenCode: its interactive session has no model flag (only
 * `opencode run` and `opencode mini` take one — `opencode --help`, v2.3.2).
 */
export type AgentModelPreset = 'claude' | 'codex' | 'gemini'
export const AGENT_MODEL_PRESETS: readonly AgentModelPreset[] = ['claude', 'codex', 'gemini']
/**
 * A model name as one argument of an agent CLI (`opus`, `gpt-5-codex`,
 * `gemini-2.5-pro`, `sonnet[1m]`, `provider/model`): starts with a letter or digit, no
 * spaces, quotes, `%`, `!`, `^` nor anything a shell or a batch file acts on
 * beyond what its launcher escapes. The same rule in the CLI (AGENT_MODEL_RE).
 */
export const AGENT_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]{0,99}$/

/**
 * The presets that take a reasoning effort (`noteflow run --effort`,
 * AGENT_RUN_EFFORT_FLAGS of the CLI): Claude Code only — `claude --help`:
 * "--effort <level>  Effort level for the current session (low, medium, high,
 * xhigh, max)". The other presets get none from here.
 */
export type AgentEffortPreset = 'claude'
export const AGENT_EFFORT_PRESETS: readonly AgentEffortPreset[] = ['claude']
/** The levels `claude --effort` takes, lowest first: a closed list (AGENT_EFFORT_LEVELS of the CLI). */
export type AgentEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export const AGENT_EFFORT_LEVELS: readonly AgentEffort[] = ['low', 'medium', 'high', 'xhigh', 'max']

/** Is `value` one of AGENT_EFFORT_LEVELS, exactly? */
export function isAgentEffort(value: unknown): value is AgentEffort {
  return typeof value === 'string' && (AGENT_EFFORT_LEVELS as readonly string[]).includes(value)
}

export interface AgentTaskSettings {
  /** The feature's UI is on (off by default: nothing of it shows). */
  enabled: boolean
  /**
   * What `task finish` does: 'check' → done + box checked; 'review' → review,
   * unchecked (the default: only an explicit 'check' in the file reads so).
   */
  onFinish: 'check' | 'review'
  /** Minutes without a signal after which a running / waiting task shows as 'no-signal'. */
  staleMinutes: number
  /** Days after which a finished (done / failed) block is discarded. 0 = never. */
  discardAfterDays: number
  /** What "Run" opens. */
  launch: AgentLaunchMode
  /** Terminal: which agent. The key `noteflow run` reads. */
  agent: AgentRunPreset
  /** Terminal, 'custom': the command template ({prompt} / {promptFile}). The key `noteflow run` reads. */
  agentCommand: string
  /** Desktop app, 'custom-url': the link template ({prompt} / {folder}, URL-encoded when filled in). */
  agentUrl: string
  /**
   * How an agent does SEVERAL tasks sent together (2+; one task is the same
   * either way): 'sequential' → one after another in its session (one
   * `task start <ids>`, a batch); 'parallel' → one subagent per task, each
   * starting its own (the prompt says so; `noteflow run --parallel`). The
   * default is 'parallel'; only an explicit 'sequential' in the file reads so.
   */
  batchMode: AgentBatchMode
  /**
   * Whether the agent commits its changes when the folder it works in is a git
   * repository: `task start` tells it to commit them (true) or to leave them
   * uncommitted (false, the default). Outside a repository nothing is said.
   * In a parallel batch (`task start --parallel`, or `run --parallel`) the
   * subagents are told not to commit: the main agent commits at the end.
   * Only an explicit `true` in the file reads as true.
   */
  commit: boolean
  /**
   * Terminal, a preset: the model each agent starts with (`noteflow run
   * --model`), by agent — the names are not interchangeable. An agent left out
   * starts with its own default. A desktop app, a custom command and OpenCode
   * take none (AGENT_MODEL_PRESETS).
   */
  models: Partial<Record<AgentModelPreset, string>>
  /**
   * Terminal, Claude Code: the reasoning effort it starts with (`noteflow run
   * --effort`), by agent like `models`. Left out: the agent's own default.
   * Every other agent takes none (AGENT_EFFORT_PRESETS).
   */
  efforts: Partial<Record<AgentEffortPreset, AgentEffort>>
}

export const DEFAULT_AGENT_TASK_SETTINGS: AgentTaskSettings = {
  enabled: false,
  onFinish: 'review',
  staleMinutes: AGENT_STALE_MINUTES,
  discardAfterDays: AGENT_DISCARD_AFTER_DAYS,
  launch: 'terminal',
  agent: 'claude',
  agentCommand: '',
  agentUrl: '',
  batchMode: 'parallel',
  commit: false,
  models: {},
  efforts: {},
}

/** The keys of how "Run" launches (and `commit`): only written to settings.json when a patch names them (patchAgentTaskSettings). */
const AGENT_LAUNCH_KEYS = ['launch', 'agent', 'agentCommand', 'agentUrl', 'batchMode', 'commit', 'models', 'efforts'] as const

/** A plain object, or {} for anything else. */
function plainObject(value: unknown): Record<string, unknown> {
  return (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>
}

/** `models` as kept: only the presets' keys, each a trimmed name that passes AGENT_MODEL_RE (anything else is dropped). */
function sanitizeAgentModels(raw: unknown): Partial<Record<AgentModelPreset, string>> {
  const s = plainObject(raw)
  const models: Partial<Record<AgentModelPreset, string>> = {}
  for (const name of AGENT_MODEL_PRESETS) {
    const value = Object.prototype.hasOwnProperty.call(s, name) && typeof s[name] === 'string' ? (s[name] as string).trim() : ''
    if (AGENT_MODEL_RE.test(value)) models[name] = value
  }
  return models
}

/**
 * The model "Run" passes to `noteflow run`, or null: only in a terminal, with a
 * preset that takes one and has one set (a desktop app's link, a custom command
 * and OpenCode take none).
 */
export function agentRunModel(settings: Pick<AgentTaskSettings, 'launch' | 'agent' | 'models'>): string | null {
  if (settings.launch !== 'terminal') return null
  const agent = AGENT_MODEL_PRESETS.find((name) => name === settings.agent)
  const model = agent ? settings.models[agent] : undefined
  return model && AGENT_MODEL_RE.test(model) ? model : null
}

/** `efforts` as kept: only the presets' own keys, each exactly one of AGENT_EFFORT_LEVELS (anything else is dropped). */
function sanitizeAgentEfforts(raw: unknown): Partial<Record<AgentEffortPreset, AgentEffort>> {
  const s = plainObject(raw)
  const efforts: Partial<Record<AgentEffortPreset, AgentEffort>> = {}
  for (const name of AGENT_EFFORT_PRESETS) {
    const value = Object.prototype.hasOwnProperty.call(s, name) ? s[name] : undefined
    if (isAgentEffort(value)) efforts[name] = value
  }
  return efforts
}

/**
 * The effort "Run" passes to `noteflow run`, or null: only in a terminal, with
 * a preset that takes one (Claude Code) and has one set.
 */
export function agentRunEffort(settings: Pick<AgentTaskSettings, 'launch' | 'agent' | 'efforts'>): AgentEffort | null {
  if (settings.launch !== 'terminal') return null
  const agent = AGENT_EFFORT_PRESETS.find((name) => name === settings.agent)
  const effort = agent ? settings.efforts[agent] : undefined
  return isAgentEffort(effort) ? effort : null
}

/** One line, trimmed, no control characters, at most AGENT_TEMPLATE_MAX: what a template field keeps. */
function agentTemplateText(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\p{Cc}+/gu, ' ').trim().slice(0, AGENT_TEMPLATE_MAX)
}

/**
 * Tolerant read of settings.json `agentTasks` (same rules as the CLI's
 * agentTaskSettings for the keys it shares). `agent`: the CLI also takes a
 * command or a template of its own there (written by hand); the app shows that
 * as 'custom', with the text as its command when `agentCommand` is empty.
 */
export function sanitizeAgentTaskSettings(raw: unknown): AgentTaskSettings {
  const s = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const stale = Number(s.staleMinutes)
  const discard = Number(s.discardAfterDays)
  const rawAgent = typeof s.agent === 'string' ? s.agent.trim() : ''
  const named = rawAgent.toLowerCase()
  const preset: AgentRunPreset | undefined = AGENT_RUN_PRESET_ALIASES[named] ?? AGENT_RUN_PRESET_NAMES.find((name) => name === named)
  const agentCommand = agentTemplateText(s.agentCommand)
  return {
    enabled: s.enabled === true,
    onFinish: s.onFinish === 'check' ? 'check' : 'review',
    staleMinutes: Number.isFinite(stale) && stale > 0 ? stale : AGENT_STALE_MINUTES,
    discardAfterDays:
      s.discardAfterDays !== undefined && s.discardAfterDays !== null && Number.isFinite(discard) && discard >= 0
        ? discard
        : AGENT_DISCARD_AFTER_DAYS,
    launch: AGENT_LAUNCH_MODES.find((mode) => mode === s.launch) ?? 'terminal',
    agent: rawAgent === '' ? 'claude' : preset ?? 'custom',
    agentCommand: agentCommand || (rawAgent !== '' && preset === undefined ? agentTemplateText(rawAgent) : ''),
    agentUrl: agentTemplateText(s.agentUrl),
    batchMode: s.batchMode === 'sequential' ? 'sequential' : 'parallel',
    commit: s.commit === true,
    models: sanitizeAgentModels(s.models),
    efforts: sanitizeAgentEfforts(s.efforts),
  }
}

/**
 * The stored `agentTasks` object after applying `patch`: the sanitized result
 * on top of whatever other keys the stored object holds (a newer build's, the
 * CLI's, the per-note `folders`) — those are never dropped. The launch keys
 * (`launch`, `agent`, `agentCommand`, `agentUrl`) are only written when the
 * patch names them: an `agent` the user set by hand for the CLI (a command of
 * its own) is not rewritten by toggling something else. Same for `onFinish`
 * (an absent one reads as 'review', the default: only a choice the user made
 * is ever written, and it is kept), `batchMode` (likewise, 'parallel'),
 * `commit` (likewise) and
 * `models` / `efforts`, which a patch MERGES by agent: `{ models: { claude: 'opus' } }` leaves the others'
 * as they are, and an empty value takes that agent back to its default.
 */
export function patchAgentTaskSettings(stored: unknown, patch: unknown): Record<string, unknown> {
  const base = (stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}) as Record<string, unknown>
  const p = (patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {}) as Record<string, unknown>
  const picked: Record<string, unknown> = {}
  for (const key of ['enabled', 'onFinish', 'staleMinutes', 'discardAfterDays', ...AGENT_LAUNCH_KEYS]) if (key in p) picked[key] = p[key]
  if ('models' in picked) picked.models = { ...sanitizeAgentModels(base.models), ...plainObject(picked.models) }
  if ('efforts' in picked) picked.efforts = { ...sanitizeAgentEfforts(base.efforts), ...plainObject(picked.efforts) }
  const clean = sanitizeAgentTaskSettings({ ...base, ...picked })
  const next: Record<string, unknown> = {
    ...base,
    enabled: clean.enabled,
    staleMinutes: clean.staleMinutes,
    discardAfterDays: clean.discardAfterDays,
  }
  if ('onFinish' in picked) next.onFinish = clean.onFinish
  for (const key of AGENT_LAUNCH_KEYS) if (key in picked) next[key] = clean[key]
  return next
}

// Sync ─ rules of agent.md that every backend shares.

/**
 * A local agent.md the remote folder lacks: was it DELETED there? True only
 * when this device had reconciled it (a base) and has not changed it since
 * (`local` equals the base — same kind of value: a git blob sha, a content
 * hash). False when the remote just does not have it yet (no base) or it
 * changed here: a pull that takes the remote's folder must then KEEP it.
 */
export function agentFileDeletedRemotely(base: string | undefined, local: string | null): boolean {
  return base !== undefined && local !== null && local === base
}

/**
 * Section FILENAMES to tell the user about (merged with conflict blocks, kept
 * in a partial conflict copy): never agent.md — the user never sees that
 * file, its reader resolves the ⚠️ marks by itself (parseAgentDoc) and a copy
 * note holding only it would have no sections.
 */
export function userFacingSectionFiles(files: readonly string[]): string[] {
  return files.filter((f) => f !== AGENT_MD)
}
