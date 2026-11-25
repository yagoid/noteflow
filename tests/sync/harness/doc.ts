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
export const KEY_RE = /\bk\d+\b/
const KEY_ALL_RE = /\bk\d+\b/g
export const WORD_ALL_RE = /\bw\d+\b/g

export type Attr = 'box' | 'text' | 'pos' | 'exist' | 'new' | 'agent' | 'name'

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

/** What the editor writes when a box is ticked (src/lib/agentTaskUi.ts agentCheckEffect, as the audit of the phone describes it). */
function checkLine(line: string): string | null {
  if (!isTask(line) || isChecked(line)) return null
  const mk = markerOf(line)
  if (!mk || mk.state === 'done') return setBox(line, true)
  if (mk.state === 'queued') return stripMarker(line)
  if (mk.state === 'running' || mk.state === 'waiting') return null
  return setBox(setMarker(line, mk.id, 'done'), true)
}

/** The attributes an edit writes on `text` (null: it cannot be done there). */
export function attrsOf(text: string, e: Edit): Array<{ key: string; attr: Attr }> | null {
  const ls = lines(text)
  if (e.k === 'sink') {
    const moved = sink(ls)
    return moved.length ? moved.map((key) => ({ key, attr: 'pos' as Attr })) : null
  }
  if (e.k === 'add') return findKey(ls, e.key) >= 0 || (e.after !== null && findKey(ls, e.after) < 0) ? null : [{ key: e.key, attr: 'new' }]
  const i = findKey(ls, e.key)
  if (i < 0) return null
  const line = ls[i]
  const mk = markerOf(line)
  switch (e.k) {
    case 'check':
    case 'checkMove': {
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
      return j === i ? null : [{ key: e.key, attr: 'pos' }]
    }
    case 'delete':
      return [{ key: e.key, attr: 'exist' }]
    case 'agent':
      return mk ? [{ key: e.key, attr: 'agent' }] : null
  }
}

function target(ls: readonly string[], i: number, to: 'end' | 'top' | 'up' | 'down'): number {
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
    const line = e.task ? `- [ ] item ${e.key}` : `nota ${e.key}`
    const at = e.after === null ? ls.length : findKey(ls, e.after) + 1
    ls.splice(at, 0, line)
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
