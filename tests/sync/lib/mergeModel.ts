// Sync audit — MODEL of what two devices do to one section between two syncs.
//
// A seeded generator of (base, local, remote) triples for mergeSectionText that
// KNOWS the truth: every line carries an id that never reaches the text, and
// every operation says which lines it touches. From that the checks of
// mergeFuzz.ts can tell a false conflict (the two sides touched different
// lines) from a true one, and a lost / duplicated line from a legitimate one.
//
// Nothing here imports production code: the model must not inherit its bugs.
// The few rules it copies from the app are named where they are copied.

// ── PRNG (deterministic; never Math.random) ──────────────────────────────────

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Rng {
  private readonly next: () => number
  constructor(seed: number) {
    this.next = mulberry32(seed)
  }
  float(): number {
    return this.next()
  }
  /** Integer in [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n)
  }
  chance(p: number): boolean {
    return this.next() < p
  }
  pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)]
  }
  weighted<T>(items: ReadonlyArray<readonly [T, number]>): T {
    let total = 0
    for (const [, w] of items) total += w
    let at = this.next() * total
    for (const [item, w] of items) {
      at -= w
      if (at < 0) return item
    }
    return items[items.length - 1][0]
  }
  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items]
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1)
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
  }
}

// ── Lines ────────────────────────────────────────────────────────────────────

export type Eol = '\n' | '\r\n'

export interface Line {
  /** Identity of the line across base / local / remote. Never in the text. */
  id: number
  text: string
}

export const AGENT_STATES = ['queued', 'running', 'waiting', 'interrupted', 'review', 'done', 'failed'] as const

const TASK_RE = /^([ \t]*[-*+] \[)([ xX])(\])(?: (.*))?$/
const MARKER_RE = /(^|[ \t])🤖([a-z0-9]{5}):([A-Za-z][A-Za-z0-9_-]*)(?=[ \t]|$)/u
const MARKER_ALL_RE = new RegExp(MARKER_RE.source, 'gu')
const LIST_ITEM_RE = /^[ \t]*(?:[-*+]|\d+\.)(?:[ \t]|$)/

export function isTask(line: string): boolean {
  return TASK_RE.test(line)
}
export function isChecked(line: string): boolean {
  const m = TASK_RE.exec(line)
  return !!m && m[2] !== ' '
}
export function markerOf(line: string): { id: string; state: string } | null {
  if (!isTask(line)) return null
  const m = MARKER_RE.exec(line)
  return m ? { id: m[2], state: m[3] } : null
}
/** Every agent id written on a line (task line or not). */
export function markerIdsIn(line: string): string[] {
  return [...line.matchAll(MARKER_ALL_RE)].map((m) => m[2])
}
function stripMarker(line: string): string {
  return line.replace(MARKER_ALL_RE, '').replace(/[ \t]+$/, '')
}
function withMarker(line: string, id: string, state: string): string {
  return `${stripMarker(line)} 🤖${id}:${state}`
}
function withBox(line: string, checked: boolean): string {
  return line.replace(TASK_RE, (_m, open: string, _b: string, close: string, body?: string) => `${open}${checked ? 'x' : ' '}${close}${body === undefined ? '' : ` ${body}`}`)
}
/** The words of a line a person edits: a task without its box state and its marker; any other line as it is. */
export function textKey(line: string): string {
  if (!isTask(line)) return line.replace(/[ \t]+$/, '')
  return stripMarker(withBox(line, false))
}
function editBody(line: string, body: string): string {
  const m = TASK_RE.exec(line)
  if (!m) return body
  const mk = markerOf(line)
  const indent = /^[ \t]*/.exec(line)?.[0] ?? ''
  const plain = `${m[1]}${m[2]}${m[3]} ${body.replace(/^[ \t]+/, '')}`
  void indent
  return mk ? withMarker(plain, mk.id, mk.state) : plain
}
function indentOf(line: string): number {
  return (/^[ \t]*/.exec(line) as RegExpExecArray)[0].length
}
function isListItem(line: string): boolean {
  return LIST_ITEM_RE.test(line)
}
function isFence(line: string): boolean {
  return /^[ \t]*(`{3,}|~{3,})/.test(line)
}
/** A line that carries on the list item above it (the app's agentTaskContinues, simplified). */
function continues(line: string): boolean {
  return line.trim() !== '' && !isListItem(line) && !isFence(line) && !/^[ \t]*(#|\||>|<!--)/.test(line)
}

/** End (exclusive) of the block a list item drags with it: nested items and continuation lines. */
function blockEnd(lines: readonly Line[], i: number): number {
  let j = i + 1
  if (!isListItem(lines[i].text)) return j
  const own = indentOf(lines[i].text)
  while (j < lines.length) {
    const t = lines[j].text
    if (isListItem(t) ? indentOf(t) > own : !continues(t)) break
    j++
  }
  return j
}

export function renderLines(lines: readonly string[], eol: Eol, finalNewline: boolean): string {
  if (lines.length === 0) return ''
  return lines.join(eol) + (finalNewline ? eol : '')
}
export function render(lines: readonly Line[], eol: Eol, finalNewline: boolean): string {
  return renderLines(lines.map((l) => l.text), eol, finalNewline)
}
/** Lines of a text without their terminators (LF or CRLF), final newline dropped. */
export function splitText(text: string): string[] {
  if (text === '') return []
  const lines = text.split(/\r?\n/)
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

// ── Operations ───────────────────────────────────────────────────────────────

export type Op =
  /** Tick the box. On an agent task the marker follows (rule copied from src/lib/agentTaskUi.ts agentCheckEffect). */
  | { k: 'check'; id: number }
  | { k: 'uncheck'; id: number }
  /** New words for the line; a task keeps its box and its marker. */
  | { k: 'edit'; id: number; body: string }
  /** `noteflow task start / ask / finish / fail`: the marker's state; `check` = finish with onFinish 'check'. */
  | { k: 'state'; id: number; state: string; check?: boolean }
  /** `task dismiss`: the marker goes. */
  | { k: 'dismiss'; id: number }
  /** Hand a task to an agent: marker `queued`. */
  | { k: 'queue'; id: number; agentId: string }
  | { k: 'insert'; after: number | null; lines: Line[] }
  | { k: 'delete'; ids: number[] }
  /** Move a block (a line with what hangs from it) to right after `after` (null = top). */
  | { k: 'move'; ids: number[]; after: number | null }
  /** A run of sibling lines in a new order (`ids` = the new order). */
  | { k: 'reorder'; ids: number[] }
  /** "Move completed to the bottom" on every run of top-level tasks. */
  | { k: 'sink' }

/** Applies one op. An op whose lines are gone (shrunk away, deleted before) does nothing. `moved` collects the ids it moved. */
export function applyOp(lines: readonly Line[], op: Op, moved: Set<number>): Line[] {
  const at = (id: number) => lines.findIndex((l) => l.id === id)
  const replace = (id: number, fn: (text: string) => string | null): Line[] => {
    const i = at(id)
    if (i < 0) return [...lines]
    const text = fn(lines[i].text)
    if (text === null) return [...lines]
    const out = [...lines]
    out[i] = { id, text }
    return out
  }
  switch (op.k) {
    case 'check':
      return replace(op.id, (t) => {
        if (!isTask(t) || isChecked(t)) return null
        const mk = markerOf(t)
        if (!mk || mk.state === 'done') return withBox(t, true)
        if (mk.state === 'queued') return stripMarker(t) // out of the queue, box left unticked
        if (mk.state === 'running' || mk.state === 'waiting') return null // blocked: an agent is on it
        if (mk.state === 'review' || mk.state === 'failed' || mk.state === 'interrupted') return withBox(withMarker(t, mk.id, 'done'), true)
        return withBox(t, true)
      })
    case 'uncheck':
      return replace(op.id, (t) => (isTask(t) && isChecked(t) ? withBox(t, false) : null))
    case 'edit':
      return replace(op.id, (t) => editBody(t, op.body))
    case 'state':
      return replace(op.id, (t) => {
        const mk = markerOf(t)
        if (!mk) return null
        const next = withMarker(t, mk.id, op.state)
        return op.check ? withBox(next, true) : next
      })
    case 'dismiss':
      return replace(op.id, (t) => (markerOf(t) ? stripMarker(t) : null))
    case 'queue':
      return replace(op.id, (t) => (isTask(t) && !markerOf(t) ? withMarker(t, op.agentId, 'queued') : null))
    case 'insert': {
      const i = op.after === null ? -1 : at(op.after)
      if (op.after !== null && i < 0) return [...lines]
      const fresh = op.lines.filter((l) => at(l.id) < 0)
      return [...lines.slice(0, i + 1), ...fresh, ...lines.slice(i + 1)]
    }
    case 'delete':
      return lines.filter((l) => !op.ids.includes(l.id))
    case 'move': {
      const block = lines.filter((l) => op.ids.includes(l.id))
      if (block.length === 0 || (op.after !== null && (op.ids.includes(op.after) || at(op.after) < 0))) return [...lines]
      const rest = lines.filter((l) => !op.ids.includes(l.id))
      const i = op.after === null ? -1 : rest.findIndex((l) => l.id === op.after)
      const out = [...rest.slice(0, i + 1), ...block, ...rest.slice(i + 1)]
      if (out.some((l, k) => l.id !== lines[k].id)) for (const l of block) moved.add(l.id)
      return out
    }
    case 'reorder': {
      const slots = op.ids.map(at)
      if (slots.some((s) => s < 0)) return [...lines]
      slots.sort((a, b) => a - b)
      const out = [...lines]
      op.ids.forEach((id, k) => {
        if (lines[slots[k]].id !== id) moved.add(id)
        out[slots[k]] = lines[at(id)]
      })
      return out
    }
    case 'sink': {
      const out = [...lines]
      let i = 0
      while (i < out.length) {
        const top = (k: number) => k < out.length && isTask(out[k].text) && indentOf(out[k].text) === 0
        if (!top(i)) {
          i++
          continue
        }
        let j = i
        while (top(j)) j++
        const run = out.slice(i, j)
        const sorted = [...run.filter((l) => !isChecked(l.text)), ...run.filter((l) => isChecked(l.text))]
        sorted.forEach((l, k) => {
          if (out[i + k].id !== l.id && isChecked(l.text)) moved.add(l.id)
        })
        out.splice(i, run.length, ...sorted)
        i = j
      }
      return out
    }
  }
}

// ── A case and its truth ─────────────────────────────────────────────────────

export interface MergeCase {
  seed: number
  base: Line[]
  opsL: Op[]
  opsR: Op[]
  eol: Eol
  finalNewline: boolean
  /** Kinds of the operations generated for each side (for the tables; stale after shrinking). */
  labelsL: string[]
  labelsR: string[]
}

export interface SideTruth {
  lines: Line[]
  /** Base ids whose text changed. */
  edited: Set<number>
  /** Base ids that are gone. */
  deleted: Set<number>
  /** New ids, in document order. */
  inserted: number[]
  /** Base ids whose place in the order changed. */
  moved: Set<number>
  /** edited ∪ deleted ∪ moved. */
  touched: Set<number>
  /** Base gaps (g = between base lines g and g+1; -1 = top) the insertions fall in. */
  gaps: Set<number>
  /** Did this side touch a task that carries (or gets) a 🤖 marker? */
  agent: boolean
}

function longestIncreasing(seq: readonly number[]): Set<number> {
  const n = seq.length
  const len = new Array<number>(n).fill(1)
  const prev = new Array<number>(n).fill(-1)
  let best = -1
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (seq[j] < seq[i] && len[j] + 1 > len[i]) {
        len[i] = len[j] + 1
        prev[i] = j
      }
    }
    if (best < 0 || len[i] > len[best]) best = i
  }
  const keep = new Set<number>()
  for (let i = best; i >= 0; i = prev[i]) keep.add(seq[i])
  return keep
}

export function sideTruth(base: readonly Line[], ops: readonly Op[]): SideTruth {
  const declared = new Set<number>()
  let lines: Line[] = [...base]
  for (const op of ops) lines = applyOp(lines, op, declared)
  const baseIndex = new Map(base.map((l, i) => [l.id, i]))
  const now = new Map(lines.map((l) => [l.id, l.text]))
  const edited = new Set<number>()
  const deleted = new Set<number>()
  let agent = false
  for (const l of base) {
    const t = now.get(l.id)
    if (t === undefined) deleted.add(l.id)
    else if (t !== l.text) edited.add(l.id)
    if (t !== l.text && (markerOf(l.text) || (t !== undefined && markerOf(t)))) agent = true
  }
  const inserted = lines.filter((l) => !baseIndex.has(l.id)).map((l) => l.id)
  // Moved: what the ops declared, when the order of the surviving base lines
  // really changed; plus whatever else is still out of order without them.
  const order = lines.filter((l) => baseIndex.has(l.id)).map((l) => baseIndex.get(l.id) as number)
  const moved = new Set<number>()
  if (order.some((v, i) => i > 0 && order[i - 1] > v)) {
    for (const id of declared) if (now.has(id) && baseIndex.has(id)) moved.add(id)
    const rest = order.filter((ix) => !moved.has(base[ix].id))
    const keep = longestIncreasing(rest)
    for (const ix of rest) if (!keep.has(ix)) moved.add(base[ix].id)
  }
  const gaps = new Set<number>()
  lines.forEach((l, i) => {
    if (baseIndex.has(l.id)) return
    let pb = -1
    for (let k = i - 1; k >= 0; k--) if (baseIndex.has(lines[k].id)) { pb = baseIndex.get(lines[k].id) as number; break }
    let sb = base.length
    for (let k = i + 1; k < lines.length; k++) if (baseIndex.has(lines[k].id)) { sb = baseIndex.get(lines[k].id) as number; break }
    for (let g = Math.min(pb, sb); g <= Math.max(pb, sb) - 1; g++) gaps.add(g)
    if (pb >= sb) gaps.add(pb)
  })
  return { lines, edited, deleted, inserted, moved, touched: new Set([...edited, ...deleted, ...moved]), gaps, agent }
}

export interface CaseTruth {
  base: string
  local: string
  remote: string
  L: SideTruth
  R: SideTruth
  /** A line some side touched (or added) has the text of ANOTHER line: the expected result is not defined by text alone. */
  ambiguous: boolean
  /** Both sides touched disjoint sets of base lines and inserted in different gaps. */
  disjoint: boolean
  /** Smallest distance in base lines between something local touched and something remote touched (Infinity = one side did nothing). */
  distance: number
}

export function caseTruth(c: MergeCase): CaseTruth {
  const L = sideTruth(c.base, c.opsL)
  const R = sideTruth(c.base, c.opsR)
  const count = (lines: readonly Line[]) => {
    const m = new Map<string, number>()
    for (const l of lines) m.set(l.text, (m.get(l.text) ?? 0) + 1)
    return m
  }
  const counts = [count(c.base), count(L.lines), count(R.lines)]
  const all = new Map<string, Set<number>>()
  for (const l of [...c.base, ...L.lines, ...R.lines]) {
    if (!all.has(l.text)) all.set(l.text, new Set())
    ;(all.get(l.text) as Set<number>).add(l.id)
  }
  const dup = (text: string) => counts.some((m) => (m.get(text) ?? 0) > 1) || (all.get(text)?.size ?? 0) > 1
  let ambiguous = false
  const baseText = new Map(c.base.map((l) => [l.id, l.text]))
  for (const side of [L, R]) {
    const now = new Map(side.lines.map((l) => [l.id, l.text]))
    for (const id of side.touched) {
      if (dup(baseText.get(id) as string)) ambiguous = true
      const t = now.get(id)
      if (t !== undefined && dup(t)) ambiguous = true
    }
    for (const id of side.inserted) if (dup(now.get(id) as string)) ambiguous = true
  }
  const disjoint = ![...L.touched].some((id) => R.touched.has(id)) && ![...L.gaps].some((g) => R.gaps.has(g))
  const baseIndex = new Map(c.base.map((l, i) => [l.id, i]))
  const places = (s: SideTruth) => [...[...s.touched].map((id) => baseIndex.get(id) as number), ...[...s.gaps].map((g) => g + 0.5)]
  let distance = Infinity
  for (const a of places(L)) for (const b of places(R)) distance = Math.min(distance, Math.ceil(Math.abs(a - b)))
  return {
    base: render(c.base, c.eol, c.finalNewline),
    local: render(L.lines, c.eol, c.finalNewline),
    remote: render(R.lines, c.eol, c.finalNewline),
    L, R, ambiguous, disjoint, distance,
  }
}

// ── Generator ────────────────────────────────────────────────────────────────

const NOUNS = ['informe', 'demo', 'factura', 'reunión', 'backup', 'diseño', 'pruebas', 'correo', 'release', 'presupuesto', 'guion', 'migración']
const VERBS = ['revisar', 'preparar', 'enviar', 'cerrar', 'probar', 'escribir', 'llamar', 'ordenar', 'publicar', 'medir']

interface GenCtx {
  rng: Rng
  /** Next free line id. */
  nextId: number
  /** Next free word number (every generated text is unique unless a duplicate is asked for). */
  word: number
  tag: string
  taken: Set<string>
}

function phrase(ctx: GenCtx): string {
  return `${ctx.rng.pick(VERBS)} ${ctx.rng.pick(NOUNS)} ${ctx.tag}${ctx.word++}`
}
function agentId(ctx: GenCtx): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let id: string
  do {
    id = ''
    for (let i = 0; i < 5; i++) id += abc[ctx.rng.int(abc.length)]
  } while (ctx.taken.has(id))
  ctx.taken.add(id)
  return id
}
function taskLine(ctx: GenCtx, indent = ''): string {
  const { rng } = ctx
  const checked = rng.chance(0.15)
  let line = `${indent}- [${checked ? 'x' : ' '}] ${phrase(ctx)}`
  if (rng.chance(0.2)) line += ` 📅2026-12-${String(1 + rng.int(28)).padStart(2, '0')}`
  if (rng.chance(0.4)) {
    const state = checked ? 'done' : rng.pick(AGENT_STATES.filter((s) => s !== 'done'))
    line += ` 🤖${agentId(ctx)}:${state}`
  }
  return line
}

export function genBase(rng: Rng, taken: Set<string> = new Set()): Line[] {
  const ctx: GenCtx = { rng, nextId: 0, word: 1, tag: '', taken }
  const out: string[] = []
  const target = 1 + rng.int(14)
  const checklist = rng.chance(0.6)
  while (out.length < target) {
    const kind = rng.weighted<string>(
      checklist
        ? [['task', 10], ['text', 1], ['heading', 0.7], ['blank', 1.2], ['bullet', 0.6], ['code', 0.2], ['table', 0.2]]
        : [['task', 4], ['text', 3], ['heading', 1.2], ['blank', 2.5], ['bullet', 1.5], ['code', 0.8], ['table', 0.6]],
    )
    if (kind === 'task') {
      out.push(taskLine(ctx))
      if (rng.chance(0.15)) out.push(`sigue ${phrase(ctx)}`)
      if (rng.chance(0.2)) {
        const n = 1 + rng.int(2)
        for (let i = 0; i < n; i++) out.push(rng.chance(0.6) ? taskLine(ctx, '  ') : `  - nota ${phrase(ctx)}`)
      }
    } else if (kind === 'text') {
      out.push(rng.chance(0.06) && out.length > 0 ? rng.pick(out) : `Texto: ${phrase(ctx)}.`)
    } else if (kind === 'heading') {
      out.push(`## ${phrase(ctx)}`)
    } else if (kind === 'blank') {
      out.push('')
    } else if (kind === 'bullet') {
      out.push(`- ${phrase(ctx)}`)
    } else if (kind === 'code') {
      out.push('```js')
      const n = 1 + rng.int(3)
      for (let i = 0; i < n; i++) out.push(`const v${ctx.word++} = ${rng.int(100)}`)
      out.push('```')
    } else {
      out.push(`| ${phrase(ctx)} | valor |`, '| --- | --- |')
      const n = 1 + rng.int(2)
      for (let i = 0; i < n; i++) out.push(`| ${phrase(ctx)} | ${rng.int(100)} |`)
    }
  }
  return out.map((text, id) => ({ id, text }))
}

export const OP_KINDS = ['check', 'check+move', 'uncheck', 'edit', 'state', 'dismiss', 'queue', 'insert', 'delete', 'move', 'reorder', 'sink'] as const
export type OpKind = (typeof OP_KINDS)[number]

const OP_WEIGHTS: ReadonlyArray<readonly [OpKind, number]> = [
  ['check', 3], ['check+move', 1.5], ['uncheck', 0.8], ['edit', 3], ['state', 3.5], ['dismiss', 0.7], ['queue', 1],
  ['insert', 2.5], ['delete', 1.5], ['move', 2.5], ['reorder', 0.7], ['sink', 0.7],
]

/** The ops of one generated operation of kind `kind` on `doc`, or null when the doc has nothing to apply it to. Never touches a line in `avoid`. */
function genOp(ctx: GenCtx, doc: readonly Line[], kind: OpKind, avoid: ReadonlySet<number>): Op[] | null {
  const { rng } = ctx
  const free = (l: Line) => !avoid.has(l.id)
  const pickLine = (ok: (text: string) => boolean): Line | null => {
    const c = doc.filter((l) => free(l) && ok(l.text))
    return c.length ? rng.pick(c) : null
  }
  const blockOf = (l: Line): Line[] => {
    const i = doc.findIndex((x) => x.id === l.id)
    return doc.slice(i, blockEnd(doc, i))
  }
  const checkable = (t: string) => {
    if (!isTask(t) || isChecked(t)) return false
    const st = markerOf(t)?.state
    return st !== 'running' && st !== 'waiting'
  }
  /** Where a block goes: the end / top of its run of non-blank lines, or one sibling up / down. */
  const moveOf = (l: Line, mode: 'end' | 'top' | 'up' | 'down'): Op | null => {
    const block = blockOf(l)
    if (!block.every(free)) return null
    const ids = block.map((x) => x.id)
    const rest = doc.filter((x) => !ids.includes(x.id))
    const i = doc.findIndex((x) => x.id === l.id)
    const before = i - 1 // index in doc of the line right above the block
    const afterIx = i + block.length // … and right below
    let after: number | null
    if (mode === 'end') {
      let k = afterIx
      while (k < doc.length && doc[k].text.trim() !== '') k++
      if (k === afterIx) return null
      after = doc[k - 1].id
    } else if (mode === 'top') {
      let k = before
      while (k >= 0 && doc[k].text.trim() !== '') k--
      if (k === before) return null
      after = k < 0 ? null : doc[k].id
    } else if (mode === 'down') {
      if (afterIx >= doc.length || doc[afterIx].text.trim() === '') return null
      after = doc[blockEnd(doc, afterIx) - 1].id
    } else {
      if (before < 0 || doc[before].text.trim() === '') return null
      let k = before
      while (k > 0 && indentOf(doc[k].text) > indentOf(l.text) && doc[k - 1].text.trim() !== '') k--
      after = k === 0 ? null : doc[k - 1].id
    }
    if (after !== null && !rest.some((x) => x.id === after)) return null
    return { k: 'move', ids, after }
  }
  switch (kind) {
    case 'check': {
      const l = pickLine(checkable)
      return l && [{ k: 'check', id: l.id }]
    }
    case 'check+move': {
      // The app's "move checked to the bottom" setting: tick, and the task goes to the end of its list.
      const l = pickLine((t) => checkable(t) && markerOf(t)?.state !== 'queued')
      const mv = l && moveOf(l, 'end')
      return l && mv ? [{ k: 'check', id: l.id }, mv] : null
    }
    case 'uncheck': {
      const l = pickLine((t) => isTask(t) && isChecked(t))
      return l && [{ k: 'uncheck', id: l.id }]
    }
    case 'edit': {
      const l = pickLine((t) => t.trim() !== '' && !isFence(t) && !/^\| ---/.test(t))
      if (!l) return null
      if (isTask(l.text)) return [{ k: 'edit', id: l.id, body: phrase(ctx) }]
      const prefix = /^([ \t]*(?:[-*+] |#+ )?)/.exec(l.text)?.[1] ?? ''
      return [{ k: 'edit', id: l.id, body: /^\|/.test(l.text) ? `| ${phrase(ctx)} | editado |` : `${prefix}${phrase(ctx)}` }]
    }
    case 'state': {
      const l = pickLine((t) => markerOf(t) !== null)
      if (!l) return null
      const cur = (markerOf(l.text) as { state: string }).state
      const state = rng.pick(AGENT_STATES.filter((s) => s !== cur && s !== 'queued'))
      return [{ k: 'state', id: l.id, state, ...(state === 'done' && rng.chance(0.5) ? { check: true } : {}) }]
    }
    case 'dismiss': {
      const l = pickLine((t) => markerOf(t) !== null)
      return l && [{ k: 'dismiss', id: l.id }]
    }
    case 'queue': {
      const l = pickLine((t) => isTask(t) && !isChecked(t) && markerOf(t) === null)
      return l && [{ k: 'queue', id: l.id, agentId: agentId(ctx) }]
    }
    case 'insert': {
      const i = rng.int(doc.length + 1) - 1
      const near = doc[Math.max(i, 0)]?.text ?? ''
      const n = rng.chance(0.75) ? 1 : 2
      const lines: Line[] = []
      for (let k = 0; k < n; k++) {
        const text = isTask(near) || rng.chance(0.4) ? `- [ ] ${phrase(ctx)}` : rng.chance(0.08) ? '' : `Nota: ${phrase(ctx)}.`
        lines.push({ id: ctx.nextId++, text })
      }
      return [{ k: 'insert', after: i < 0 ? null : doc[i].id, lines }]
    }
    case 'delete': {
      const l = pickLine(() => true)
      if (!l) return null
      const block = blockOf(l)
      return block.every(free) ? [{ k: 'delete', ids: block.map((x) => x.id) }] : null
    }
    case 'move': {
      const l = pickLine((t) => isListItem(t)) ?? pickLine((t) => t.trim() !== '' && !isFence(t))
      const mv = l && moveOf(l, rng.pick(['end', 'top', 'up', 'down'] as const))
      return mv ? [mv] : null
    }
    case 'reorder': {
      const runs: Line[][] = []
      let run: Line[] = []
      doc.forEach((l, i) => {
        const single = isTask(l.text) && indentOf(l.text) === 0 && blockEnd(doc, i) === i + 1 && free(l)
        if (single) run.push(l)
        else {
          if (run.length > 1) runs.push(run)
          run = []
        }
      })
      if (run.length > 1) runs.push(run)
      if (runs.length === 0) return null
      const chosen = rng.pick(runs)
      const start = rng.int(chosen.length - 1)
      const part = chosen.slice(start, start + 2 + rng.int(3))
      const order = rng.shuffle(part)
      if (order.every((l, i) => l.id === part[i].id)) order.reverse()
      return [{ k: 'reorder', ids: order.map((l) => l.id) }]
    }
    case 'sink': {
      const moved = new Set<number>()
      applyOp(doc, { k: 'sink' }, moved)
      return moved.size > 0 && ![...moved].some((id) => avoid.has(id)) ? [{ k: 'sink' }] : null
    }
  }
}

function genSide(rng: Rng, base: readonly Line[], side: 'L' | 'R', groups: number, avoid: ReadonlySet<number>, taken: Set<string>): { ops: Op[]; labels: string[] } {
  const ctx: GenCtx = { rng, nextId: side === 'L' ? 1000 : 2000, word: 1, tag: side, taken }
  const ops: Op[] = []
  const labels: string[] = []
  let doc: Line[] = [...base]
  for (let g = 0; g < groups; g++) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const kind = rng.weighted(OP_WEIGHTS)
      const made = genOp(ctx, doc, kind, avoid)
      if (!made) continue
      let next = doc
      for (const op of made) next = applyOp(next, op, new Set())
      if (next.length === doc.length && next.every((l, i) => l === doc[i])) continue
      doc = next
      ops.push(...made)
      labels.push(kind)
      break
    }
  }
  return { ops, labels }
}

/** The case of a seed. Half the cases are ONE operation per side (the tables by kind of operation); three in four keep the remote off the lines local touched. */
export function genCase(seed: number): MergeCase {
  const rng = new Rng(seed)
  const taken = new Set<string>()
  const base = genBase(rng, taken)
  const eol: Eol = rng.chance(0.2) ? '\r\n' : '\n'
  const finalNewline = rng.chance(0.7)
  const single = rng.chance(0.5)
  const apart = rng.chance(0.75)
  const nL = single ? 1 : rng.int(4)
  const nR = single ? 1 : rng.int(4)
  const L = genSide(rng, base, 'L', nL, new Set(), taken)
  const avoid = apart ? sideTruth(base, L.ops).touched : new Set<number>()
  const R = genSide(rng, base, 'R', nR, avoid, taken)
  return { seed, base, opsL: L.ops, opsR: R.ops, eol, finalNewline, labelsL: L.labels, labelsR: R.labels }
}

// ── Shrinking ────────────────────────────────────────────────────────────────

function caseSize(c: MergeCase): number {
  return c.base.length * 10 + c.opsL.length * 7 + c.opsR.length * 7 + (c.eol === '\n' ? 0 : 1) + (c.finalNewline ? 1 : 0)
}

/**
 * The smallest case (fewest base lines, then fewest ops per side) that still
 * `fails`. Greedy to a fixpoint: drop ops, drop base lines (halves first),
 * one-line insertions, LF, no final newline. `fails` must be deterministic.
 */
export function shrinkCase(start: MergeCase, fails: (c: MergeCase) => boolean, budget = 4000): MergeCase {
  let best = start
  let left = budget
  const attempt = (c: MergeCase): boolean => {
    if (left-- <= 0 || caseSize(c) >= caseSize(best)) return false
    let ok = false
    try {
      ok = fails(c)
    } catch {
      ok = false
    }
    if (ok) best = c
    return ok
  }
  let progress = true
  while (progress && left > 0) {
    progress = false
    for (const side of ['opsL', 'opsR'] as const) {
      for (let i = best[side].length - 1; i >= 0; i--) {
        if (attempt({ ...best, [side]: best[side].filter((_, k) => k !== i) })) progress = true
      }
    }
    for (let size = Math.max(1, Math.floor(best.base.length / 2)); size >= 1; size = Math.floor(size / 2)) {
      for (let i = best.base.length - size; i >= 0; i -= size) {
        if (i + size > best.base.length) continue
        if (attempt({ ...best, base: [...best.base.slice(0, i), ...best.base.slice(i + size)] })) progress = true
      }
      if (size === 1) break
    }
    for (const side of ['opsL', 'opsR'] as const) {
      best[side].forEach((op, i) => {
        if (op.k !== 'insert' || op.lines.length < 2) return
        for (let drop = op.lines.length - 1; drop >= 0; drop--) {
          const cur = best[side][i]
          if (!cur || cur.k !== 'insert' || cur.lines.length < 2) return
          const ops = best[side].map((o, k) => (k === i ? { ...cur, lines: cur.lines.filter((_, d) => d !== drop) } : o))
          if (attempt({ ...best, [side]: ops })) progress = true
        }
      })
    }
    // Ops that no longer do anything (their line was shrunk away) only add noise.
    for (const side of ['opsL', 'opsR'] as const) {
      const kept: Op[] = []
      let doc: Line[] = [...best.base]
      for (const op of best[side]) {
        const next = applyOp(doc, op, new Set())
        if (next.length !== doc.length || next.some((l, i) => l !== doc[i])) kept.push(op)
        doc = next
      }
      if (kept.length < best[side].length) best = { ...best, [side]: kept }
    }
    if (best.eol !== '\n' && attempt({ ...best, eol: '\n' })) progress = true
    if (best.finalNewline && attempt({ ...best, finalNewline: false })) progress = true
  }
  return best
}

// ── Printing ─────────────────────────────────────────────────────────────────

function describeOp(op: Op): string {
  switch (op.k) {
    case 'insert':
      return `insert(${op.lines.length} tras ${op.after === null ? 'inicio' : `#${op.after}`})`
    case 'delete':
      return `delete(${op.ids.map((i) => `#${i}`).join(',')})`
    case 'move':
      return `move(${op.ids.map((i) => `#${i}`).join(',')} tras ${op.after === null ? 'inicio' : `#${op.after}`})`
    case 'reorder':
      return `reorder(${op.ids.map((i) => `#${i}`).join(',')})`
    case 'sink':
      return 'sink'
    case 'state':
      return `state(#${op.id}→${op.state}${op.check ? '+[x]' : ''})`
    case 'edit':
      return `edit(#${op.id})`
    default:
      return `${op.k}(#${op.id})`
  }
}

function literal(lines: readonly string[], eol: Eol, finalNewline: boolean): string {
  const body = lines.map((l) => `  ${JSON.stringify(l)},`).join('\n')
  const join = `.join(${JSON.stringify(eol)})${finalNewline && lines.length > 0 ? ` + ${JSON.stringify(eol)}` : ''}`
  return lines.length === 0 ? "''" : `[\n${body}\n]${join}`
}

/** A case as text ready to paste into a test (#n = index of the line in the base). */
export function formatCase(c: MergeCase): string {
  const t = caseTruth(c)
  const ix = new Map(c.base.map((l, i) => [l.id, i]))
  const renumber = (op: Op): Op => JSON.parse(JSON.stringify(op), (key, v) => (typeof v === 'number' && (key === 'id' || key === 'after') ? ix.get(v) ?? v : v)) as Op
  const ops = (list: readonly Op[]) =>
    list.map((op) => {
      const r = renumber(op)
      if (r.k === 'delete' || r.k === 'move' || r.k === 'reorder') r.ids = r.ids.map((i) => ix.get(i) ?? i)
      return describeOp(r)
    }).join(' · ') || '(nada)'
  return [
    `// semilla ${c.seed} · local: ${ops(c.opsL)} · remoto: ${ops(c.opsR)}`,
    `const base = ${literal(c.base.map((l) => l.text), c.eol, c.finalNewline)}`,
    `const local = ${literal(t.L.lines.map((l) => l.text), c.eol, c.finalNewline)}`,
    `const remote = ${literal(t.R.lines.map((l) => l.text), c.eol, c.finalNewline)}`,
  ].join('\n')
}
