// The section merge of the clients before electron/sectionMerge.ts (git 2dda438):
// diff3 by lines, frozen here. The phone still runs it (mergeDifferential.test.ts
// compares the two), and so does every app and CLI not updated yet: the sync
// harness uses it to simulate them. Not mirrored, not maintained.
import { AGENT_MARKER_RE, parseAgentTaskLine, withAgentMarker, type AgentMarker } from '../../../electron/agentTasks'
import { DEFAULT_SECTION_CONFLICT_LABELS, type SectionConflictLabels, type SectionMergeResult } from '../../../electron/sectionMerge'

const AGENT_TASK_LINE_RE = /^([ \t]*[-*+] \[([ xX])\])(?: (.*))?$/
const AGENT_MARKER_ALL_RE = new RegExp(AGENT_MARKER_RE.source, 'gu')

// Rank of a marker state for the sync's line merge (pickAgentTaskLine): how far
// along the task's life the state is. A task goes queued → running ⇄ waiting →
// done / failed / review; 'interrupted' is what the wrapper of a run writes
// over a running / waiting task once its agent has exited, so it is later than
// both; 'review' is a finish that still waits for the user's check, 'done' /
// 'failed' are the agent's last word. States of one rank (running vs waiting,
// done vs failed) are not ordered: the merging device's line wins.
const AGENT_STATE_RANK = new Map<string, number>([
  ['queued', 0], ['running', 1], ['waiting', 1], ['interrupted', 2], ['review', 3], ['done', 4], ['failed', 4],
])

/** A task line with a marker → what must match for two lines to be the same task: the line without its box state and its marker states. */
function agentTaskLineKey(line: string): { id: string; state: string; key: string } | null {
  const m = AGENT_TASK_LINE_RE.exec(line)
  if (!m) return null
  const body = m[3] || ''
  const mk = AGENT_MARKER_RE.exec(body)
  if (!mk) return null
  return { id: mk[2], state: mk[3], key: `${m[1].slice(0, -2)} ]${body.replace(AGENT_MARKER_ALL_RE, '$1🤖$2:')}` }
}

/**
 * Two versions of ONE line that a sync merge found changed on both sides
 * (`local`: the merging device's, `remote`: the one already synced). When they
 * are the same agent task — both task lines, a marker with the same id, the
 * same text once the box state and the marker state are left out — returns the
 * line to keep, WHOLE (its box included):
 *  - `base` (the lines the common base had in that place, when known) holds
 *    one of the two lines literally and not the other → that side did not
 *    touch the task: the OTHER line wins, whatever the states. A state may go
 *    back on purpose — `task start` restarts an interrupted / failed / review
 *    task — and the rank below must never undo that;
 *  - else (both sides changed it, or nothing is known of the base) the one
 *    whose state is further along (AGENT_STATE_RANK); the local one on a tie.
 * One of the two with a marker and the other the SAME checklist line with no
 * marker at all (equal once the marker is removed as withAgentMarker does —
 * its spaces, a marker at the start of the text — and the SAME box state) is
 * the same task too: one side handed it to an agent, or one side dismissed it.
 * The base rule above decides first (a `task dismiss` with a known base is
 * kept); else the line WITH the marker wins. Its box differs → null.
 * Returns null when they are not the same task, or when the rank has to decide
 * and one of the states is unknown to this version (never judged): the merge
 * then keeps both, as before.
 */
function pickAgentTaskLine(local: string, remote: string, base: readonly string[] = []): string | null {
  if (local === remote) return local
  const l = agentTaskLineKey(local)
  const r = agentTaskLineKey(remote)
  if (!l && !r) return null
  if (!l || !r) {
    const marked = l ? local : remote
    const bare = l ? remote : local
    if (!AGENT_TASK_LINE_RE.test(bare) || withAgentMarker(marked, '', null) !== withAgentMarker(bare, '', null)) return null
    const markedUntouched = base.includes(marked)
    if (markedUntouched !== base.includes(bare)) return markedUntouched ? bare : marked
    return marked
  }
  if (l.id !== r.id || l.key !== r.key) return null
  const localUntouched = base.includes(local)
  if (localUntouched !== base.includes(remote)) return localUntouched ? remote : local
  if (l.state === r.state) return local
  const lr = AGENT_STATE_RANK.get(l.state)
  const rr = AGENT_STATE_RANK.get(r.state)
  if (lr === undefined || rr === undefined) return null
  return rr > lr ? remote : local
}

/** Above this many differing lines the middle of a diff is one changed hunk (bounded time and memory). */
const MERGE_MAX_EDIT_DISTANCE = 1500

interface SplitText {
  lines: string[]
  eol: string | null
  finalNewline: boolean
}

/** Lines WITHOUT their terminators (LF or CRLF), its line ending and whether it ends with one. */
function splitLines(text: string): SplitText {
  if (text === '') return { lines: [], eol: null, finalNewline: false }
  const eol = text.includes('\r\n') ? '\r\n' : text.includes('\n') ? '\n' : null
  const lines = text.split(/\r?\n/)
  const finalNewline = lines[lines.length - 1] === ''
  if (finalNewline) lines.pop()
  return { lines, eol, finalNewline }
}

/** Myers diff of the middle (no common prefix/suffix): matched index pairs, ascending. */
function myersMatches(a: readonly string[], b: readonly string[]): Array<[number, number]> {
  const n = a.length
  const m = b.length
  if (n === 0 || m === 0) return []
  const max = n + m
  const off = max + 1
  const v = new Int32Array(2 * max + 3)
  const trace: Int32Array[] = []
  let found = -1
  for (let d = 0; d <= max && found < 0; d++) {
    if (d > MERGE_MAX_EDIT_DISTANCE) return []
    // State before step d, window k ∈ [-d-1, d+1] (what the backtrack reads).
    trace.push(v.slice(off - d - 1, off + d + 2))
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) {
        x++
        y++
      }
      v[off + k] = x
      if (x >= n && y >= m) {
        found = d
        break
      }
    }
  }
  const out: Array<[number, number]> = []
  let x = n
  let y = m
  for (let d = found; d >= 0; d--) {
    const w = trace[d]
    const at = (k: number) => w[k + d + 1]
    const k = x - y
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const prevX = at(prevK)
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      out.push([x - 1, y - 1])
      x--
      y--
    }
    x = prevX
    y = prevY
  }
  return out.reverse()
}

/** Longest-common-subsequence matches of two line arrays (index pairs, ascending). */
function lineMatches(a: readonly string[], b: readonly string[]): Array<[number, number]> {
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const out: Array<[number, number]> = []
  for (let i = 0; i < start; i++) out.push([i, i])
  for (const [i, j] of myersMatches(a.slice(start, endA), b.slice(start, endB))) out.push([i + start, j + start])
  for (let i = 0; i < a.length - endA; i++) out.push([endA + i, endB + i])
  return out
}

type MergePiece =
  | { line: string; side: 'both' | 'local' | 'remote' }
  | { local: string[]; remote: string[] }

function sameLines(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((l, i) => l === b[i])
}

/**
 * A hunk with lines of both sides that is only the SAME agent tasks in two
 * states (a checklist line with a 🤖 marker: one device wrote 'running', the
 * other 'done' and checked the box) → the lines to keep, one per pair: the
 * side that changed it wins — `base`: the base lines of the diff3 chunk the hunk
 * comes from — and, when both did (or the base is unknown), the state further
 * along; whole line (pickAgentTaskLine). A line with a marker against the same
 * checklist line with no marker (same text and box) is the same task too: the
 * base decides as above, else the marked line wins — one side's marker must
 * not turn ten identical lines into a conflict. The same task with its TEXT
 * edited on one side and its state changed on the other is settled too
 * (settleAgentTaskEdit). Only when the two
 * sides pair up line by line — same number of lines, every pair identical or
 * the same task; anything else → null (the hunk is handled as before). Both
 * versions between ⚠️ markers would leave the task id on two lines, which no
 * `noteflow task` command accepts.
 */
function settleAgentTaskHunk(local: readonly string[], remote: readonly string[], base: readonly string[]): string[] | null {
  if (local.length !== remote.length) return null
  const out: string[] = []
  for (let k = 0; k < local.length; k++) {
    const line = pickAgentTaskLine(local[k], remote[k], base) ?? settleAgentTaskEdit(local[k], remote[k], base)
    if (line === null) return null
    out.push(line)
  }
  return out
}

const TASK_BOX_RE = /^([ \t]*[-*+] \[)([ xX])(\])/
const AGENT_MARKER_EVERY_RE = new RegExp(AGENT_MARKER_RE.source, 'gu')

interface AgentTaskParts {
  /** The line with its box blank and no 🤖 marker (as withAgentMarker removes it): what a text edit changes. */
  text: string
  /** Its box and marker: what a task command changes. */
  state: string
  marker: AgentMarker | null
}

/** A checklist line split into its text and its state, or null when it isn't one. */
function agentTaskParts(line: string): AgentTaskParts | null {
  const p = parseAgentTaskLine(line)
  if (!p) return null
  return {
    text: withAgentMarker(line.replace(TASK_BOX_RE, '$1 $3'), '', null),
    state: `${p.checked ? 'x' : ' '}|${p.marker ? `${p.marker.id}:${p.marker.state}` : ''}`,
    marker: p.marker,
  }
}

/** `textLine` (a task line) with the box and the marker of `stateLine`: the marker's state is replaced where it stands, added at the end, or removed. */
function withAgentTaskStateOf(textLine: string, stateLine: string): string {
  const box = (TASK_BOX_RE.exec(stateLine) as RegExpExecArray)[2]
  const line = textLine.replace(TASK_BOX_RE, (_m, open: string, _b: string, close: string) => `${open}${box}${close}`)
  const want = (agentTaskParts(stateLine) as AgentTaskParts).marker
  const own = (agentTaskParts(line) as AgentTaskParts).marker
  if (!want) return own ? withAgentMarker(line, '', null) : line
  if (!own || own.id !== want.id) return withAgentMarker(line, want.id, want.state)
  return line.replace(AGENT_MARKER_EVERY_RE, (m: string, sp: string, id: string) => (id === want.id ? `${sp}🤖${id}:${want.state}` : m))
}

/**
 * Two versions of ONE agent task line whose TEXT differs (pickAgentTaskLine
 * already said null): one side edited the task's text — a person in the app —
 * while the other changed its state — an agent's `task ask` / `finish`. Both
 * checklist lines, a marker on at least one, the same id when both have one,
 * and the base lines of the chunk (`base`) hold the task: the line with that
 * marker id, else the same checklist line with no marker whose text is one of
 * the two. Then the line kept has the text of the side that changed it and
 * the box + marker of the side that changed THOSE (neither → as they are;
 * both → as two versions of one line are judged, pickAgentTaskLine with no
 * base: rank, marked line, local on a tie). Both sides changed the text, the
 * task is not in the base, or no base is known (two-way union: who edited
 * the text can't be told) → null: a conflict, both versions between ⚠️ markers.
 */
function settleAgentTaskEdit(local: string, remote: string, base: readonly string[]): string | null {
  const l = agentTaskParts(local)
  const r = agentTaskParts(remote)
  if (!l || !r || (!l.marker && !r.marker) || l.text === r.text) return null
  if (l.marker && r.marker && l.marker.id !== r.marker.id) return null
  const id = ((l.marker ?? r.marker) as AgentMarker).id
  const parts = base.map(agentTaskParts)
  const b = parts.find((p) => p?.marker?.id === id) ?? parts.find((p) => p && !p.marker && (p.text === l.text || p.text === r.text))
  if (!b) return null
  const localEdited = l.text !== b.text
  if (localEdited && r.text !== b.text) return null
  const textLine = localEdited ? local : remote
  if (l.state === r.state || r.state === b.state) return withAgentTaskStateOf(textLine, local)
  if (l.state === b.state) return withAgentTaskStateOf(textLine, remote)
  return pickAgentTaskLine(withAgentTaskStateOf(textLine, local), withAgentTaskStateOf(textLine, remote))
}

/**
 * Two-way union of local × remote: common lines once; a hunk with lines of
 * only one side is kept (an addition — never lose a line; a deletion on one
 * side comes back); a hunk with lines of both sides is a conflict — unless
 * it is the same agent tasks in two states (settleAgentTaskHunk: one line per
 * task, no conflict), or `insertsOnly` (both sides only ADDED lines there, per
 * the base): then both are kept, the remote's first, no conflict (nothing was
 * overwritten). `base`: the base lines of the chunk (diff3 only).
 */
function unionPieces(
  a: readonly string[],
  b: readonly string[],
  out: MergePiece[],
  insertsOnly = false,
  base: readonly string[] = [],
): void {
  let i = 0
  let j = 0
  const hunk = (ei: number, ej: number) => {
    const la = a.slice(i, ei)
    const lb = b.slice(j, ej)
    if (la.length > 0 && lb.length > 0) {
      const settled = settleAgentTaskHunk(la, lb, base)
      if (settled) {
        for (const line of settled) out.push({ line, side: 'both' })
        return
      }
      if (!insertsOnly) {
        out.push({ local: la, remote: lb })
        return
      }
    }
    for (const line of lb) out.push({ line, side: 'remote' })
    for (const line of la) out.push({ line, side: 'local' })
  }
  for (const [x, y] of lineMatches(a, b)) {
    hunk(x, y)
    out.push({ line: a[x], side: 'both' })
    i = x + 1
    j = y + 1
  }
  hunk(a.length, b.length)
}

/**
 * diff3 of base × local × remote: the base lines both sides kept are stable;
 * between them, a chunk only one side changed takes that side, the same change
 * on both sides is taken once, and a chunk both changed differently is refined
 * with the two-way union (lines common to both versions are not a conflict —
 * e.g. this device appended a line on top of a remote addition it already had;
 * where the base had nothing, both sides only inserted: both kept, remote first).
 */
function diff3Pieces(o: readonly string[], a: readonly string[], b: readonly string[], out: MergePiece[]): void {
  const ma = new Map(lineMatches(o, a))
  const mb = new Map(lineMatches(o, b))
  let io = 0
  let ia = 0
  let ib = 0
  const chunk = (eo: number, ea: number, eb: number) => {
    const co = o.slice(io, eo)
    const ca = a.slice(ia, ea)
    const cb = b.slice(ib, eb)
    if (sameLines(ca, co)) for (const line of cb) out.push({ line, side: sameLines(cb, co) ? 'both' : 'remote' })
    else if (sameLines(cb, co)) for (const line of ca) out.push({ line, side: 'local' })
    else if (sameLines(ca, cb)) for (const line of ca) out.push({ line, side: 'both' })
    else unionPieces(ca, cb, out, co.length === 0, co)
  }
  for (let k = 0; k < o.length; k++) {
    const x = ma.get(k)
    const y = mb.get(k)
    if (x === undefined || y === undefined || x < ia || y < ib) continue
    chunk(k, x, y)
    out.push({ line: o[k], side: 'both' })
    io = k + 1
    ia = x + 1
    ib = y + 1
  }
  chunk(o.length, a.length, b.length)
}

/**
 * Line merge of a section file both sides changed since `base` (null = its
 * content is unknown → two-way union). Lines compare without their
 * terminators: the result uses the remote's line ending (else the local's,
 * else LF) and ends with one when the merged ending says so. A conflict block
 * is surrounded by blank lines (separate markdown blocks) and reads:
 *   > <labels.local>
 *   (the merging device's lines)
 *   > <labels.remote>
 *   (the lines of the version already synced)
 *   > <labels.end>
 */
export function legacyLineMerge(
  base: string | null,
  local: string,
  remote: string,
  labels: SectionConflictLabels = DEFAULT_SECTION_CONFLICT_LABELS,
): SectionMergeResult {
  const l = splitLines(local)
  const r = splitLines(remote)
  const o = base === null ? null : splitLines(base)
  const pieces: MergePiece[] = []
  if (o) diff3Pieces(o.lines, l.lines, r.lines, pieces)
  else unionPieces(l.lines, r.lines, pieces)

  const lines: string[] = []
  let conflicts = 0
  let padNext = false
  for (const p of pieces) {
    if ('line' in p) {
      if (padNext && p.line.trim() !== '') lines.push('')
      padNext = false
      lines.push(p.line)
      continue
    }
    conflicts++
    if (lines.length > 0 && lines[lines.length - 1].trim() !== '') lines.push('')
    lines.push(`> ${labels.local}`, '', ...p.local, '', `> ${labels.remote}`, '', ...p.remote, '', `> ${labels.end}`)
    padNext = true
  }

  let finalNewline: boolean
  const last = pieces[pieces.length - 1]
  if (o) {
    if (l.finalNewline === o.finalNewline) finalNewline = r.finalNewline
    else if (r.finalNewline === o.finalNewline) finalNewline = l.finalNewline
    else finalNewline = l.finalNewline || r.finalNewline
  } else if (last && 'line' in last && last.side === 'local') {
    finalNewline = l.finalNewline
  } else if (last && 'line' in last && last.side === 'remote') {
    finalNewline = r.finalNewline
  } else {
    finalNewline = l.finalNewline || r.finalNewline
  }
  const eol = r.eol ?? l.eol ?? o?.eol ?? '\n'
  const content = lines.length === 0 ? '' : lines.join(eol) + (finalNewline ? eol : '')
  return { content, conflicts }
}

/** An encrypted note's anchor (top-level `encryption:` key): its sections are never merged. */
