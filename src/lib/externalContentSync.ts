// ── Syncing an editor with external content updates ─────────────────────────
//
// Every editor mirrors one section's content from the store and writes back
// through a (usually debounced) save. A new `content` from the store is then
// either:
//   - the ECHO of one of our own saves coming back through the store write queue
//     (async — slow for encrypted notes). It can be older than what the editor
//     shows: applying it would drop the keystrokes typed since that save;
//   - or a GENUINE external update (another pane/window, a sync pull, the CLI…).
//     Ignoring it while the editor is focused let the next keystroke's save write
//     the stale text over it, silently.
// So each editor keeps an outbox of the contents it handed to the store, and
// treats anything else as external: applied as is when there's no local edit in
// flight, three-way merged with the local edit otherwise.
//
// Pure (no DOM, no TipTap): components/Editor/Editor.tsx, NoteEditor.tsx (raw
// mode) and StickyApp.tsx (raw textarea) drive it. Tests: tests/lib/externalContentSync.test.ts.
//
// Contents are compared exactly — whitespace included (lib/contentMerge sameContent): v2
// section files are written verbatim, so an edit that only indents the first line or adds a
// leading blank line is a real change that must be saved.

import { mergeContent, newestHeld, sameContent } from './contentMerge'
import type { NoteSection } from '../types'

export { sameContent }

/**
 * How many unconfirmed saves an editor remembers. Every editor debounces its saves
 * (≥ 400 ms apart) and each echo comes back after one queued write, so reaching
 * this many in flight would take minutes of backlog — it only bounds entries
 * whose write never echoes (e.g. refused). An evicted entry whose echo did come
 * back would be taken for an external update and merged (duplicated text), hence
 * a bound far above anything reachable rather than a tight one.
 */
export const OUTBOX_LIMIT = 200

export interface ContentSync {
  /**
   * The last content the store confirmed for this editor (the initial content,
   * an echo, an applied or merged external update): the base of a merge.
   */
  base: string
  /** Contents handed to the store whose echo hasn't come back yet, oldest first. */
  outbox: string[]
  /**
   * For each of them, what the store will hold once it lands: the save itself, or — external
   * content having reached the editor meanwhile — that content with the save merged in, which
   * is what the store makes of it (notesStore.updateSection, rebaseSections).
   */
  expected: string[]
}

/** Forgets every save in flight (a restored version replaced the text). */
export function resetContentSync(sync: ContentSync, content: string): void {
  sync.base = content
  dropSaves(sync, sync.outbox.length)
}

function dropSaves(sync: ContentSync, count: number): void {
  sync.outbox.splice(0, count)
  sync.expected.splice(0, count)
}

export function createContentSync(initial: string): ContentSync {
  return { base: initial, outbox: [], expected: [] }
}

/**
 * What the store will hold once our writes in flight land, or the store's content
 * when nothing is in flight. "Equal to the
 * store" is NOT "nothing to write" while saves are in flight: typing "b" then
 * Backspace returns to the store's "a" while the write of "ab" is still queued —
 * skipping the "a" write would leave "ab" in the store and on disk.
 */
export function lastHandedOff(sync: ContentSync, storeContent: string): string {
  return sync.expected.at(-1) ?? storeContent
}

/**
 * Whether handing `content` to the store would change anything (callers skip the
 * write otherwise). Compared against lastHandedOff, not the store.
 */
export function needsSave(sync: ContentSync, content: string, storeContent: string): boolean {
  return !sameContent(content, lastHandedOff(sync, storeContent))
}

/**
 * Remembers a content the editor is handing to the store. Skipped when it's what
 * the store will hold anyway (lastHandedOff): that write changes nothing, so no
 * echo will ever come back — and a stale entry would later swallow a genuine
 * update that happens to revert to it.
 * → what goes with the write (notesStore.updateSection).
 */
export function recordSave(sync: ContentSync, saved: string, storeContent: string): SectionSave {
  const save: SectionSave = {
    history: [sync.base, ...sync.expected],
    onLanded: () => noteLanded(sync, saved),
    onFailed: () => noteFailed(sync, saved),
    isLatest: () => latestSave.get(sync) === save,
  }
  latestSave.set(sync, save)
  if (!needsSave(sync, saved, storeContent)) return save
  sync.outbox.push(saved)
  sync.expected.push(saved)
  if (sync.outbox.length > OUTBOX_LIMIT) dropSaves(sync, sync.outbox.length - OUTBOX_LIMIT)
  return save
}

const latestSave = new WeakMap<ContentSync, SectionSave>()

/** What an editor's save of a section's content takes to the store with it. */
export interface SectionSave {
  /**
   * The versions the store may hold that this content already takes in, oldest first (the
   * last confirmed one and the saves in flight): a queued write that finds the store with any
   * OTHER text merges it in instead of replacing it (contentMerge rebaseContent).
   */
  history: readonly string[]
  /** Called once the write has landed, right before the store changes. */
  onLanded: () => void
  /** Called when it was given up for now (refused over and over): the text is unsaved again. */
  onFailed?: () => void
  /** Whether the editor hasn't saved anything newer since. */
  isLatest?: () => boolean
  /** The section as the editor knew it: what brings it back if it was deleted elsewhere meanwhile. */
  section?: NoteSection
}

/**
 * A save of ours has landed: what comes from the store from now on was written on top of it.
 * The editor hears it from the write itself, not from its echo — which may never be seen as
 * such (the store already holds something newer, the editor can't take content right now) and
 * would leave the text already sent to meet itself as somebody else's.
 */
function noteLanded(sync: ContentSync, saved: string): void {
  const index = sync.outbox.indexOf(saved)
  if (index < 0) return
  sync.base = sync.expected[index]
  dropSaves(sync, index + 1)
}

/** The save of ours `incoming` is (-1: none). The OLDEST match: echoes come back in order, so
 *  a content saved twice (typed away and back) is most likely the first one still in flight. */
function echoIndex(sync: ContentSync, incoming: string): number {
  return sync.outbox.findIndex((saved, i) => sameContent(saved, incoming) || sameContent(sync.expected[i], incoming))
}

/** A save of ours won't land: what is on screen needs saving again. */
function noteFailed(sync: ContentSync, saved: string): void {
  const index = sync.outbox.lastIndexOf(saved)
  if (index < 0) return
  sync.outbox.splice(index, 1)
  sync.expected.splice(index, 1)
}

export type ExternalContentDecision =
  /** One of our saves coming back (`index` in the outbox): ignore it. */
  | { kind: 'echo'; index: number }
  /** The editor already shows it, or what it shows was made on it: nothing to do. */
  | { kind: 'same' }
  /** Genuine external content and no local edit in flight: show it as is. */
  | { kind: 'apply' }
  /** Genuine external content while a local edit is in flight: three-way merge. */
  | { kind: 'merge' }

export interface ExternalContentInput {
  /** The content the store has now. */
  incoming: string
  /** What the editor shows now (its own serialization). */
  current: string
  /** Whether a local edit is waiting on the save debounce. */
  pending: boolean
  /**
   * Optional deeper check for `current` vs `incoming` when the strings differ:
   * e.g. the rich editor parses `incoming` and compares documents, so a different
   * serialization of the same doc doesn't count as a change (no caret jump).
   */
  isEquivalent?: () => boolean
}

export function decideExternalContent(input: ExternalContentInput & { sync: ContentSync }): ExternalContentDecision {
  const { incoming, current, sync, pending, isEquivalent } = input
  const index = echoIndex(sync, incoming)
  if (index >= 0) return { kind: 'echo', index }
  if (sameContent(sync.base, incoming) || sameContent(current, incoming) || isEquivalent?.()) return { kind: 'same' }
  // A save of ours still on its way to the store counts as a local edit too:
  // showing the external content as is would drop it from the editor, and it
  // would then land in the store over the external one.
  return pending || sync.outbox.length > 0 ? { kind: 'merge' } : { kind: 'apply' }
}

export type ExternalContentResolution =
  | { kind: 'echo' }
  | { kind: 'same' }
  | { kind: 'apply' }
  | { kind: 'merge'; merged: string; conflict: boolean }

/**
 * Decides what to do with `incoming` and updates `sync` accordingly:
 *   - echo  → that entry and every older one leave the outbox;
 *   - apply → only reached with an empty outbox (no save of ours in flight);
 *   - merge → `merged` = the local text with `incoming` merged in, the new local content the
 *             caller shows and saves (with a ⚠️ block where both wrote one text differently:
 *             `conflict`).
 * The saves in flight that `incoming` already holds leave the outbox; the others stay, and
 * what is expected back of each is worked out again, as the store will: on top of `incoming`.
 * Either way the text the editor already sent is never taken for somebody else's.
 * In every case the base becomes `incoming`: it's what the store holds now.
 * `normalize` maps base and incoming into the editor's serialization before
 * merging (the rich editor's markdown may differ from the stored one).
 */
export function resolveExternalContent(
  sync: ContentSync,
  input: ExternalContentInput & { normalize?: (content: string) => string },
): ExternalContentResolution {
  const decision = decideExternalContent({ ...input, sync })
  const previousBase = sync.base
  sync.base = input.incoming
  if (decision.kind === 'echo') {
    dropSaves(sync, decision.index + 1)
    return { kind: 'echo' }
  }
  if (decision.kind === 'apply' || (decision.kind === 'same' && sync.outbox.length === 0)) return { kind: decision.kind }
  if (decision.kind === 'same' && sameContent(previousBase, input.incoming)) return { kind: 'same' }
  const normalize = input.normalize ?? ((content: string) => content)
  // `from` → `to`: what the texts below were made on, and what they are put on now.
  let from = normalize(previousBase)
  const incoming = normalize(input.incoming)
  let to = incoming
  // The store may hand back one of our saves already combined with an external change (a
  // queued save merged with it, or a write refused by main and rebased on the disk version):
  // not an echo, but it contains that save. Its own won't come back: it leaves the outbox.
  const held = newestHeld(from, sync.expected, incoming)
  if (held >= 0) {
    from = sync.expected[held]
    dropSaves(sync, held + 1)
  }
  let conflict = false
  const put = (text: string) => {
    const m = mergeContent(from, text, to)
    conflict ||= m.conflict
    return m.text
  }
  sync.expected = sync.expected.map((save) => {
    to = put(save)
    from = save
    return to
  })
  if (decision.kind === 'same') return { kind: 'same' }
  return { kind: 'merge', merged: put(input.current), conflict }
}

// ── Line diff ────────────────────────────────────────────────────────────────
// Not a merge: what changed between two texts, for the caret mapping below, linked
// notes (lib/linkedMarkdown.ts, their compare view) and the version history.

/** A changed range: base lines [baseStart, baseEnd) became side lines [sideStart, sideEnd). */
interface Hunk {
  baseStart: number
  baseEnd: number
  sideStart: number
  sideEnd: number
}

/**
 * Above this many differing lines (Myers edit distance) the changed middle is
 * taken as one hunk: the search keeps O(D²) state.
 */
const MAX_EDIT_DISTANCE = 2000

/** The hunks, and whether the search fell back to one hunk past MAX_EDIT_DISTANCE. */
function diffLinesDetailed(a: readonly string[], b: readonly string[]): { hunks: Hunk[]; truncated: boolean } {
  // Edits are usually local: strip the common prefix/suffix first.
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  if (start === endA && start === endB) return { hunks: [], truncated: false }
  const whole: Hunk[] = [{ baseStart: start, baseEnd: endA, sideStart: start, sideEnd: endB }]
  const n = endA - start
  const m = endB - start
  if (n === 0 || m === 0) return { hunks: whole, truncated: false }
  const ops = myersOps(a.slice(start, endA), b.slice(start, endB))
  if (!ops) return { hunks: whole, truncated: true }
  const hunks: Hunk[] = []
  let open: Hunk | null = null
  let i = start
  let j = start
  for (const op of ops) {
    if (op === 'match') {
      if (open) { hunks.push(open); open = null }
      i++
      j++
      continue
    }
    if (!open) open = { baseStart: i, baseEnd: i, sideStart: j, sideEnd: j }
    if (op === 'del') open.baseEnd = ++i
    else open.sideEnd = ++j
  }
  if (open) hunks.push(open)
  return { hunks, truncated: false }
}

/**
 * Shortest edit script from `a` to `b` (Myers' O(ND) diff), as one op per step;
 * null when the edit distance exceeds MAX_EDIT_DISTANCE.
 */
function myersOps(a: readonly string[], b: readonly string[]): ('match' | 'del' | 'ins')[] | null {
  const n = a.length
  const m = b.length
  const max = n + m
  const offset = max + 1
  // v[offset + k] = furthest x reached on diagonal k (y = x - k).
  const v = new Int32Array(2 * max + 3)
  // trace[d] = v[k] for k in [-d - 1, d + 1] at the start of round d (index k + d + 1).
  const trace: Int32Array[] = []
  let done = -1
  for (let d = 0; d <= max && done < 0; d++) {
    if (d > MAX_EDIT_DISTANCE) return null
    trace.push(v.slice(offset - d - 1, offset + d + 2))
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
        ? v[offset + k + 1]
        : v[offset + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) { x++; y++ }
      v[offset + k] = x
      if (x >= n && y >= m) { done = d; break }
    }
  }
  const ops: ('match' | 'del' | 'ins')[] = []
  let x = n
  let y = m
  for (let d = done; d >= 0; d--) {
    const row = trace[d]
    const at = (k: number) => row[k + d + 1]
    const k = x - y
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const prevX = at(prevK)
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) { ops.push('match'); x--; y-- }
    if (d > 0) {
      if (x === prevX) { ops.push('ins'); y-- } else { ops.push('del'); x-- }
    }
  }
  return ops.reverse()
}

/**
 * Changed ranges between two sequences of strings (lines, blocks…): each hunk is
 * a[aStart, aEnd) replaced by b[bStart, bEnd); everything outside the hunks is
 * equal (Myers; one hunk past MAX_EDIT_DISTANCE). Used by
 * linked notes (lib/linkedMarkdown.ts) and their compare view.
 */
export function diffSequences(a: readonly string[], b: readonly string[]): Array<{ aStart: number; aEnd: number; bStart: number; bEnd: number }> {
  return diffSequencesWithStatus(a, b).hunks
}

/**
 * diffSequences, plus `truncated`: the edit distance went past MAX_EDIT_DISTANCE and
 * the changed middle came back as ONE hunk (correct, but not a readable line diff).
 * The version history (lib/versionHistory.ts) shows a preview instead then.
 */
export function diffSequencesWithStatus(a: readonly string[], b: readonly string[]): {
  hunks: Array<{ aStart: number; aEnd: number; bStart: number; bEnd: number }>
  truncated: boolean
} {
  const { hunks, truncated } = diffLinesDetailed(a, b)
  return { hunks: hunks.map((h) => ({ aStart: h.baseStart, aEnd: h.baseEnd, bStart: h.sideStart, bEnd: h.sideEnd })), truncated }
}

// ── Caret mapping ────────────────────────────────────────────────────────────

/** Words two lines share, 0–1, plus (half as much) the start and end they share — all there is
 *  of a line with one word half typed. */
function lineLikeness(a: string, b: string): number {
  const max = Math.min(a.length, b.length)
  let prefix = 0
  while (prefix < max && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (suffix < max - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++
  const words = (s: string) => s.match(/[\p{L}\p{N}_]+/gu) ?? []
  const [x, y] = [words(a), words(b)]
  const left = new Map<string, number>()
  for (const w of x) left.set(w, (left.get(w) ?? 0) + 1)
  let shared = 0
  for (const w of y) {
    const n = left.get(w) ?? 0
    if (n > 0) { shared++; left.set(w, n - 1) }
  }
  return (2 * shared) / (x.length + y.length || 1) + (prefix + suffix) / (a.length + b.length || 1)
}

/** Maps an offset of one line to another version of it: what is before a changed span stays,
 *  what is after it shifts, what is inside goes to its start. */
export function mapOffsetInLine(before: string, after: string, offset: number): number {
  let shift = 0
  for (const h of diffSequences(before.split(''), after.split(''))) {
    if (offset <= h.aStart) break
    if (offset < h.aEnd) return h.bStart
    shift = h.bEnd - h.aEnd
  }
  return Math.max(0, Math.min(after.length, offset + shift))
}

/**
 * Where line `index` of `before` is in `after`: the same line where the change left it, or
 * else the one among the lines that replaced it most like it (a ⚠️ block put around the line
 * being typed, its box ticked by an agent…). `like: false` = nothing there is that line any
 * more; `index` is then the place it was (possibly after.length).
 */
export function mapLineThroughChange(before: readonly string[], after: readonly string[], index: number): { index: number; like: boolean } {
  let shift = 0
  for (const h of diffSequences(before, after)) {
    if (index < h.aStart) break
    if (index < h.aEnd) {
      let best = -1
      let bestScore = 0
      for (let j = h.bStart; j < h.bEnd; j++) {
        const score = lineLikeness(before[index], after[j])
        if (score > bestScore) { best = j; bestScore = score }
      }
      return best < 0 ? { index: h.bStart, like: false } : { index: best, like: true }
    }
    shift = h.bEnd - h.aEnd
  }
  return { index: index + shift, like: true }
}

/**
 * Maps a caret offset in `before` to `after` when the text is replaced from outside: it
 * stays in its line, wherever the change left it (mapLineThroughChange). In a line that is
 * gone, it goes to where the line was.
 */
export function mapOffsetThroughChange(before: string, after: string, offset: number): number {
  if (before === after) return offset
  const a = before.split('\n')
  const b = after.split('\n')
  const startOf = (lines: readonly string[], index: number) => {
    let start = 0
    for (let i = 0; i < index; i++) start += lines[i].length + 1
    return start
  }
  const line = before.slice(0, offset).split('\n').length - 1
  const to = mapLineThroughChange(a, b, line)
  if (to.index >= b.length) return after.length
  const start = startOf(b, to.index)
  return to.like ? start + mapOffsetInLine(a[line], b[to.index], offset - startOf(a, line)) : start
}
