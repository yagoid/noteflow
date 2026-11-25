// The renderer's merge of a section's text: the one of the sync engines and the CLI
// (electron/sectionMerge.ts, pure and without imports), with the marker labels in the
// UI language. Used when a local edit meets a version it wasn't made on:
//   - an editor holding an unsaved edit receives external content (externalContentSync);
//   - a queued save finds the store moved on since the editor handed it off
//     (notesStore.updateSection);
//   - a save main refused is rebased on the disk version (encryptedSession rebaseSections).
// Never on a plain keystroke. Tests: tests/lib/contentMerge.test.ts.

import { mergeSectionText, type SectionConflictLabels } from '../../electron/sectionMerge'
import { useLanguageStore } from '../stores/languageStore'

/**
 * The only normalization of a content compare: the one a re-read from disk applies
 * (parseNoteFolder: BOM stripped, CRLF → LF). Whitespace is content: v2 section files
 * are written verbatim.
 */
function normalizeNewlines(s: string): string {
  return s.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
}

export function sameContent(a: string, b: string): boolean {
  return a === b || normalizeNewlines(a) === normalizeNewlines(b)
}

export interface MergeResult {
  text: string
  /** Both sides wrote the same text differently: both versions are in `text`, between ⚠️ markers. */
  conflict: boolean
}

/**
 * Labels of a conflict block made here. The text is synced like any other: it names
 * what each version is, never "this device". Recognised as main's are (electron/i18n.ts
 * conflictMarkers): version lines end in a colon and the end line is the same one.
 * No time, unlike main's: an editor works out by itself what the store will make of a
 * save in flight (externalContentSync), and both must write the same block.
 */
const conflictLabels = (): SectionConflictLabels => useLanguageStore.getState().dict.editor.conflictMarkers

/** Are the lines of `small` all in `big`, in order? (Only lines were added between the two.) */
function onlyAddsLines(small: readonly string[], big: readonly string[]): boolean {
  let i = 0
  for (const line of big) if (i < small.length && small[i] === line) i++
  return i === small.length
}

/** Three-way merge of a section's text: `local` (the edit) and `remote` were both made from `base`. */
export function mergeContent(base: string, local: string, remote: string): MergeResult {
  if (local === remote || remote === base) return { text: local, conflict: false }
  if (local === base) return { text: remote, conflict: false }
  // One side already took the other's additions in and added its own (text typed right under
  // a line of the CLI reads as that line's own text: merged as blocks, the line would be there twice).
  const [b, l, r] = [base, local, remote].map((text) => text.split('\n'))
  if (onlyAddsLines(b, r) && onlyAddsLines(r, l)) return { text: local, conflict: false }
  if (onlyAddsLines(b, l) && onlyAddsLines(l, r)) return { text: remote, conflict: false }
  const { content, conflicts } = mergeSectionText(base, local, remote, conflictLabels())
  return { text: content, conflict: conflicts > 0 }
}

/** Does `content` already hold what `saved` changed from `base`? */
export function holdsSave(base: string, saved: string, content: string): boolean {
  const m = mergeContent(base, saved, content)
  return !m.conflict && sameContent(m.text, content)
}

/** With this many versions handed off and not seen back, only the newest ones are looked for. */
const MAX_HELD_CHECKS = 8

/**
 * Index in `saves` (oldest first, made one after another from `base`) of the newest
 * one `content` already holds, or -1. `content` is then a change made on top of that
 * save — not an alien version of it: merging against an older base would put the
 * editor's own text against itself.
 */
export function newestHeld(base: string, saves: readonly string[], content: string): number {
  for (let i = saves.length - 1; i >= 0 && i >= saves.length - MAX_HELD_CHECKS; i--) {
    if (!sameContent(saves[i], base) && holdsSave(base, saves[i], content)) return i
  }
  return -1
}

/**
 * An edit meeting a version that isn't the one it was made on. `history`: what the
 * editor knows the store to have held, oldest first — the last confirmed content and
 * what it expected of the saves handed off since. Text equal to any of them is our own:
 * the edit goes as it is. Otherwise `theirs` is merged in, from the newest version it holds.
 */
export function rebaseContent(
  history: readonly string[],
  ours: string,
  theirs: string,
  merge: (base: string, ours: string, theirs: string) => MergeResult = mergeContent,
): MergeResult {
  if (history.length === 0 || sameContent(theirs, ours) || history.some((h) => sameContent(h, theirs))) return { text: ours, conflict: false }
  const [base, ...saves] = history
  const held = newestHeld(base, saves, theirs)
  return merge(held < 0 ? base : saves[held], ours, theirs)
}

// ── The rich editor's serialization ──────────────────────────────────────────

let normalizer: ((md: string) => string) | null = null

/** Editor.tsx registers how it would save `md` unedited (markdown → document → markdown). */
export function setSectionNormalizer(fn: (md: string) => string): void {
  normalizer = fn
}

/** Is `saved` the text `base` with nothing changed but, at most, its Markdown put in the editor's form? */
export function sameTextInEditor(base: string, saved: string): boolean {
  if (sameContent(base, saved)) return true
  try {
    return normalizer !== null && sameContent(normalizer(base), saved)
  } catch {
    return false
  }
}

/**
 * mergeContent of an edit the rich editor may have made: its first save rewrites the
 * whole section in its own markdown (bullets, continuation lines, blank lines…), which
 * next to a base and a disk version in somebody else's would read as a change of every
 * such line. When `ours` is in the editor's form, the other two are put in it as well.
 * Not for a section in text mode nor a linked file: those are saved as typed.
 */
export function mergeInEditorForm(base: string, ours: string, theirs: string): MergeResult {
  if (!normalizer || ours === theirs || theirs === base || ours === base) return mergeContent(base, ours, theirs)
  try {
    const b = normalizer(base)
    const t = normalizer(theirs)
    if ((b === base && t === theirs) || normalizer(ours) !== ours) return mergeContent(base, ours, theirs)
    return mergeContent(b, ours, t)
  } catch {
    return mergeContent(base, ours, theirs)
  }
}
