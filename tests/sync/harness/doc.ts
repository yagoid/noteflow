// The text model of a scenario: sections made of lines that each carry a
// unique KEY word (k1, k2…), so the oracle can follow an item through any
// merge by its text alone. Every user operation is a pure function of the
// section text, addressed by key and limited to ONE attribute of ONE item:
//
//   check / uncheck   the box            (attribute `box`; on an agent task in
//                                         review / failed / interrupted the editor
//                                         also writes `done`: attribute `agent`)
//   text              appends a unique word (w1, w2…)        (attribute `text`)
//   move / checkMove  the item's place                        (attribute `pos`)
//   delete / add      the item's existence                    (attribute `exist`)
//   agent             the 🤖 marker's state (what `noteflow task …` writes)
//
// The same function runs on a device's real text and on the IDEAL text (every
// operation applied in order, as if all devices were always in sync), which is
// what the final content is compared with.

export const ROBOT = '\u{1F916}'
const MARKER_RE = /[ \t]\u{1F916}([a-z0-9]{5}):([A-Za-z]+)/u
const MARKER_ALL_RE = /\u{1F916}([a-z0-9]{5}):([A-Za-z]+)/gu
const BOX_RE = /^(\s*[-*+] \[)([ xX])(\])/
/** A twin task (the same text several times, one date each) is told apart by its date alone. */
export const KEY_RE = /\bk\d+\b|📅2026-12-\d\d/u
const KEY_ALL_RE = /\bk\d+\b|📅2026-12-\d\d/gu
export const WORD_ALL_RE = /\bw\d+\b/g

export type Attr = 'box' | 'text' | 'pos' | 'exist' | 'new' | 'agent' | 'name' | 'block' | 'order' | 'title' | 'archived' | 'favorited' | 'group' | 'cipher'

export type Edit =
  | { k: 'check'; key: string }
  | { k: 'uncheck'; key: string }
  | { k: 'text'; key: string; word: string }
  | { k: 'move'; key: string; to: 'end' | 'top' | 'up' | 'down' }
  | { k: 'checkMove'; key: string }
  | { k: 'delete'; key: string }
  | { k: 'add'; key: string; after: string | null; task: boolean }
  | { k: 'sink' }
  | { k: 'agent'; key: string; state: string | null }
  /** The task is handed to an agent: a marker of its own. */
  | { k: 'queue'; key: string; id: string }
  /** The user settles the first ⚠️ block of the section: its first version stays. */
  | { k: 'resolve' }

export function lines(text: string): string[] {
  const out = text.split(/\r?\n/)
  while (out.length > 0 && out[out.length - 1] === '') out.pop()
  return out
}

export const keyOf = (line: string): string | null => KEY_RE.exec(line)?.[0] ?? null
export const keysIn = (text: string): string[] => text.match(KEY_ALL_RE) ?? []
export const markerOf = (line: string): { id: string; state: string } | null => {
  const m = MARKER_RE.exec(line)
  return m ? { id: m[1], state: m[2] } : null
}
export const agentIdsIn = (text: string): string[] => [...text.matchAll(MARKER_ALL_RE)].map((m) => m[1])
const isChecked = (line: string) => /^\s*[-*+] \[[xX]\]/.test(line)
const isTask = (line: string) => BOX_RE.test(line)
const setBox = (line: string, on: boolean) => line.replace(BOX_RE, `$1${on ? 'x' : ' '}$3`)
const stripMarker = (line: string) => line.replace(MARKER_RE, '')
const setMarker = (line: string, id: string, state: string) => `${stripMarker(line)} ${ROBOT}${id}:${state}`

/** Index of the (first) line that carries `key`, outside nothing: a conflict block's copies count too. */
export function findKey(ls: readonly string[], key: string): number {
  return ls.findIndex((l) => keyOf(l) === key)
}

/** The key of the task whose marker carries this agent id. */
export function keyOfAgent(text: string, id: string): string | null {
  for (const l of lines(text)) if (markerOf(l)?.id === id) return keyOf(l)
  return null
}

// ── Structure: a section with tables, paragraphs or a ⚠️ block ────────────────
// There a line only moves among its own kind (rows of a table, loose lines), and
// nothing is typed inside a block.

export const isRow = (line: string) => /^\|.*\|\s*$/.test(line)
const structured = (ls: readonly string[]) => ls.some((l) => l.trim() === '' || isRow(l))

/** [from, to] of every ⚠️ block (complete or not). */
function blockRanges(ls: readonly string[]): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let from = -1
  ls.forEach((l, i) => {
    if ((OPEN_RE.test(l) || MID_RE.test(l)) && from < 0) from = i
    else if (END_RE.test(l) && from >= 0) {
      out.push([from, i])
      from = -1
    }
  })
  if (from >= 0) out.push([from, ls.length - 1])
  return out
}

export function keyInBlock(text: string, key: string): boolean {
  const ls = lines(text)
  return blockRanges(ls).some(([a, b]) => ls.slice(a, b + 1).some((l) => keyOf(l) === key))
}

/** Keys of the lines outside any ⚠️ block. */
export function freeKeys(text: string): string[] {
  const ls = lines(text)
  const ranges = blockRanges(ls)
  return ls.filter((_, i) => !ranges.some(([a, b]) => i >= a && i <= b)).map(keyOf).filter((k): k is string => !!k)
}

const TWIN = 'regar las plantas'

function newLine(key: string, after: string | null, task: boolean): string {
  if (key.startsWith('📅')) return `- [ ] ${TWIN} ${key}`
  if (after !== null && isRow(after)) return `| fila ${key} | dato |`
  return task ? `- [ ] item ${key}` : `nota ${key}`
}
export const twinLine = (key: string) => newLine(key, null, true)

/** What the editor writes when a box is ticked (src/lib/agentTaskUi.ts agentCheckEffect, as the audit of the phone describes it). */
function checkLine(line: string): string | null {
  if (!isTask(line) || isChecked(line)) return null
  const mk = markerOf(line)
  if (!mk || mk.state === 'done') return setBox(line, true)
  if (mk.state === 'queued') return stripMarker(line)
  if (mk.state === 'running' || mk.state === 'waiting') return null
  return setBox(setMarker(line, mk.id, 'done'), true)
}

/**
 * A box ticked on a device whose line did not carry the marker `ideal`'s line carries (another device handed
 * the task to an agent, or moved it on, and this one never saw it): what the device wrote, attribute by
 * attribute — its box, and its marker only if it changed one —, put on the ideal's line. The editor's rule
 * («ticking a queued task unqueues it») is about the marker the device HAD in front; re-running it on one it
 * did not hold invents an intention nobody had (C1-O1). null: not that case (same marker, or no such line).
 */
export function checkAsSeen(ideal: string, seen: string, key: string, move: boolean): string | null {
  const ls = lines(ideal)
  const i = findKey(ls, key)
  const had = lines(seen).find((l) => keyOf(l) === key)
  if (i < 0 || had === undefined) return null
  const same = JSON.stringify(markerOf(had)) === JSON.stringify(markerOf(ls[i]))
  const wrote = checkLine(had)
  if (same || wrote === null) return null
  let line = ls[i]
  if (isChecked(wrote) !== isChecked(had)) line = setBox(line, isChecked(wrote))
  const mk = markerOf(wrote)
  if (JSON.stringify(mk) !== JSON.stringify(markerOf(had))) line = mk ? setMarker(line, mk.id, mk.state) : stripMarker(line)
  ls[i] = line
  if (move && i !== ls.length - 1) ls.push(...ls.splice(i, 1))
  return ls.join('\n') + (/\n$/.test(ideal) && ls.length ? '\n' : '')
}

/** The attributes an edit writes on `text` (null: it cannot be done there). */
export function attrsOf(text: string, e: Edit): Array<{ key: string; attr: Attr }> | null {
  const ls = lines(text)
  if (e.k === 'resolve') return blockRanges(ls).length && scanBlocks(text).malformed.length === 0 ? [{ key: '#block', attr: 'block' }] : null
  if (e.k === 'sink') {
    if (structured(ls)) return null
    const moved = sink(ls)
    return moved.length ? moved.map((key) => ({ key, attr: 'pos' as Attr })) : null
  }
  if (e.k === 'add') {
    const at = e.after === null ? ls.length - 1 : findKey(ls, e.after)
    if (findKey(ls, e.key) >= 0 || (e.after !== null && at < 0)) return null
    // (A loose line right under a table would be a row of it.)
    if (e.after === null && at >= 0 && isRow(ls[at])) return null
    return [{ key: e.key, attr: 'new' }]
  }
  const i = findKey(ls, e.key)
  if (i < 0) return null
  const line = ls[i]
  const mk = markerOf(line)
  switch (e.k) {
    case 'check':
    case 'checkMove': {
      if (e.k === 'checkMove' && structured(ls)) return null
      const next = checkLine(line)
      if (next === null) return null
      const out: Array<{ key: string; attr: Attr }> = []
      if (isChecked(next) !== isChecked(line)) out.push({ key: e.key, attr: 'box' })
      if ((markerOf(next)?.state ?? null) !== (mk?.state ?? null)) out.push({ key: e.key, attr: 'agent' })
      if (e.k === 'checkMove' && i !== ls.length - 1) out.push({ key: e.key, attr: 'pos' })
      return out
    }
    case 'uncheck':
      return isTask(line) && isChecked(line) ? [{ key: e.key, attr: 'box' }] : null
    case 'text':
      return [{ key: e.key, attr: 'text' }]
    case 'move': {
      const j = target(ls, i, e.to)
      return j === i || j < 0 ? null : [{ key: e.key, attr: 'pos' }]
    }
    case 'delete':
      return [{ key: e.key, attr: 'exist' }]
    case 'agent':
      return mk ? [{ key: e.key, attr: 'agent' }] : null
    case 'queue':
      return isTask(line) && !mk && !isChecked(line) ? [{ key: e.key, attr: 'agent' }] : null
  }
}

function target(ls: readonly string[], i: number, to: 'end' | 'top' | 'up' | 'down'): number {
  if (structured(ls)) {
    const ranges = blockRanges(ls)
    const mate = (j: number) => j >= 0 && j < ls.length && keyOf(ls[j]) !== null && isRow(ls[j]) === isRow(ls[i]) && !ranges.some(([a, b]) => j >= a && j <= b)
    let j = i
    const step = to === 'up' || to === 'top' ? -1 : 1
    while (mate(j + step)) {
      j += step
      if (to === 'up' || to === 'down') break
    }
    return j === i ? -1 : j
  }
  if (to === 'end') return ls.length - 1
  if (to === 'top') return 0
  if (to === 'up') return Math.max(0, i - 1)
  return Math.min(ls.length - 1, i + 1)
}

/** "Move completed to the bottom": the keys that changed place. Mutates `ls`. */
function sink(ls: string[]): string[] {
  const sorted = [...ls.filter((l) => !isChecked(l)), ...ls.filter((l) => isChecked(l))]
  const moved = sorted.filter((l, i) => ls[i] !== l && isChecked(l)).map((l) => keyOf(l)).filter((k): k is string => !!k)
  ls.splice(0, ls.length, ...sorted)
  return moved
}

/** "Move completed to the bottom" as a device did it: the keys IT had checked go, whatever is checked here. */
export function sinkKeys(text: string, keys: ReadonlySet<string>): string {
  const ls = lines(text)
  const goes = (l: string) => keys.has(keyOf(l) ?? '')
  return [...ls.filter((l) => !goes(l)), ...ls.filter(goes)].join('\n')
}
export const checkedKeys = (text: string): Set<string> => new Set(lines(text).filter(isChecked).map(keyOf).filter((k): k is string => !!k))

/** Applies an edit to a section text (null: not applicable). The trailing newline of `text` is kept. */
export function applyEdit(text: string, e: Edit): string | null {
  if (attrsOf(text, e) === null) return null
  const ls = lines(text)
  const tail = /\n$/.test(text) ? '\n' : ''
  const done = () => ls.join('\n') + (ls.length ? tail : '')
  if (e.k === 'sink') {
    sink(ls)
    return done()
  }
  if (e.k === 'add') {
    const at = e.after === null ? ls.length : findKey(ls, e.after) + 1
    ls.splice(at, 0, newLine(e.key, e.after === null ? null : ls[at - 1], e.task))
    return done()
  }
  if (e.k === 'resolve') {
    const [a, b] = blockRanges(ls)[0]
    const [first] = scanBlocks(ls.slice(a, b + 1).join('\n')).halves[0]
    ls.splice(a, b - a + 1, ...first)
    return done()
  }
  const i = findKey(ls, e.key)
  const line = ls[i]
  const move = (to: number) => {
    const [l] = ls.splice(i, 1)
    ls.splice(to, 0, l)
  }
  switch (e.k) {
    case 'check':
      ls[i] = checkLine(line) as string
      break
    case 'checkMove':
      ls[i] = checkLine(line) as string
      move(ls.length - 1)
      break
    case 'uncheck':
      ls[i] = setBox(line, false)
      break
    case 'text': {
      if (isRow(line)) {
        ls[i] = line.replace(/\s*\|\s*$/, () => ` ${e.word} |`)
        break
      }
      const mk = markerOf(line)
      const plain = `${stripMarker(line)} ${e.word}`
      ls[i] = mk ? setMarker(plain, mk.id, mk.state) : plain
      break
    }
    case 'move':
      move(target(ls, i, e.to))
      break
    case 'delete':
      ls.splice(i, 1)
      break
    case 'queue':
      ls[i] = setMarker(line, e.id, 'queued')
      break
    case 'agent': {
      const mk = markerOf(line) as { id: string; state: string }
      ls[i] = e.state === null ? stripMarker(line) : setMarker(line, mk.id, e.state)
      break
    }
  }
  return done()
}

// ── Conflict blocks ───────────────────────────────────────────────────────────

const OPEN_RE = /^> ⚠️ .*(version from|versión de)/
const MID_RE = /^> ⚠️ .*(already synced|ya sincronizada)/
const END_RE = /^> ⚠️ (End|Fin)/

export interface BlockScan {
  /** Complete blocks. */
  blocks: number
  /** A block opened inside another one, or a marker with no block around it. */
  malformed: string[]
  /** Lines outside any block. */
  outside: string[]
  /** For each block, its two halves. */
  halves: Array<[string[], string[]]>
}

export function scanBlocks(text: string): BlockScan {
  const out: BlockScan = { blocks: 0, malformed: [], outside: [], halves: [] }
  // The two versions come in an order of their own (the same on every device), so either label may open the block.
  let state: 'out' | 'first' | 'second' = 'out'
  let opened: 'local' | 'remote' = 'local'
  let a: string[] = []
  let b: string[] = []
  for (const l of lines(text)) {
    const label = OPEN_RE.test(l) ? 'local' : MID_RE.test(l) ? 'remote' : null
    if (label) {
      if (state === 'first' && label !== opened) state = 'second'
      else {
        if (state !== 'out') out.malformed.push(`block opened inside a block: ${l}`)
        state = 'first'
        opened = label
        a = []
        b = []
      }
    } else if (END_RE.test(l)) {
      if (state !== 'second') out.malformed.push(`end marker out of place: ${l}`)
      else {
        out.blocks++
        out.halves.push([a, b])
      }
      state = 'out'
    } else if (state === 'out') out.outside.push(l)
    else if (state === 'first') a.push(l)
    else b.push(l)
  }
  if (state !== 'out') out.malformed.push('block never closed')
  return out
}

export const hasMarkers = (text: string): boolean => text.includes('⚠️')

/** Markers without what changes from run to run (time, device name). */
export function normalizeMarkers(text: string): string {
  return text.replace(/^> ⚠️ .*$/gm, (l) => (OPEN_RE.test(l) ? '> ⚠️ OPEN' : MID_RE.test(l) ? '> ⚠️ MID' : '> ⚠️ END'))
}
