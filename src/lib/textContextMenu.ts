// The app's right-click menu over text (components/TextContextMenu.tsx): what it offers
// for what was clicked. Pure; the DOM side is in lib/textCommands.ts.

export type TextMenuCommand =
  | 'cut' | 'copy' | 'paste' | 'copyAll' | 'selectAll' | 'copyLink' | 'copyImage'
  /** The spell checker's i-th suggestion for the misspelled word, and keeping the word. */
  | `suggest:${number}` | 'addToDictionary'

/** Suggestions the menu offers, at most (the checker's best first). */
export const MAX_SPELLING_SUGGESTIONS = 5

/** The misspelled word under the pointer (spell check, `spellcheck:context`). */
export interface TextMenuSpelling {
  word: string
  suggestions: string[]
}

export interface TextMenuTarget {
  /** The note editor, a text field, or read-only text (a chat answer). */
  kind: 'editor' | 'field' | 'text'
  editable: boolean
  hasSelection: boolean
  /** There is something to copy or select without a selection. */
  hasContent: boolean
  /** A password field: its text is never copied. */
  secret?: boolean
  /** The click was on a link / an image. */
  link?: boolean
  image?: boolean
  /** The click was on a misspelled word. */
  spelling?: TextMenuSpelling
}

export const isSpellingCommand = (c: TextMenuCommand): c is `suggest:${number}` | 'addToDictionary' =>
  c === 'addToDictionary' || c.startsWith('suggest:')

/** The suggestion a `suggest:i` command stands for. */
export function suggestionOf(command: TextMenuCommand, spelling: TextMenuSpelling | undefined): string | null {
  const m = /^suggest:(\d+)$/.exec(command)
  return m ? spelling?.suggestions[Number(m[1])] ?? null : null
}

/** The menu's commands, in groups (drawn with a line between them). Empty: no menu. */
export function textMenuGroups(t: TextMenuTarget): TextMenuCommand[][] {
  // The fix first: a misspelled word is why the menu was opened.
  const spelling: TextMenuCommand[] = t.editable && t.spelling?.word
    ? [
      ...t.spelling.suggestions.slice(0, MAX_SPELLING_SUGGESTIONS).map((_, i): TextMenuCommand => `suggest:${i}`),
      'addToDictionary',
    ]
    : []
  const main: TextMenuCommand[] = []
  if (t.hasSelection && !t.secret) {
    if (t.editable) main.push('cut')
    main.push('copy')
  }
  if (t.editable) main.push('paste')
  if (!t.hasSelection && t.hasContent && !t.secret) main.push('copyAll')
  const extra: TextMenuCommand[] = []
  if (t.link) extra.push('copyLink')
  if (t.image) extra.push('copyImage')
  const select: TextMenuCommand[] = t.hasContent && (t.kind === 'field' || t.editable) ? ['selectAll'] : []
  return [spelling, main, extra, select].filter((g) => g.length > 0)
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'email', 'password', 'tel', 'number'])

/** Is this element a field whose text can be selected (not a checkbox, a slider…)? */
export function isTextField(el: { tagName: string; type?: string; disabled?: boolean }): boolean {
  if (el.disabled) return false
  const tag = el.tagName.toUpperCase()
  return tag === 'TEXTAREA' || (tag === 'INPUT' && TEXT_INPUT_TYPES.has(el.type ?? 'text'))
}

/** Is the point on one of these rectangles (a selection's, line by line)? */
export function pointInRects(
  x: number, y: number, rects: Iterable<{ left: number; top: number; right: number; bottom: number }>,
): boolean {
  for (const r of rects) if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true
  return false
}
