// The app's right-click menu over text (components/TextContextMenu.tsx): what it offers
// for what was clicked. Pure; the DOM side is in lib/textCommands.ts.

export type TextMenuCommand =
  | 'cut' | 'copy' | 'paste' | 'copyAll' | 'selectAll' | 'copyLink' | 'copyImage'
  /** The likeliest fix of the misspelled word (bestSuggestion), and leaving the word as it is. */
  | 'suggest' | 'ignoreWord'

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

export const isSpellingCommand = (c: TextMenuCommand): c is 'suggest' | 'ignoreWord' =>
  c === 'suggest' || c === 'ignoreWord'

const stripMarks = (c: string) => c.normalize('NFD').replace(/\p{M}/gu, '')
const isGap = (c: string) => c === ' ' || c === '-'
/** Adding or dropping a space or hyphen: splitting a word is rarer than a slip of a key. */
const GAP_COST = 1.5
/** Two letters that differ only in an accent: the likeliest slip of all. */
const ACCENT_COST = 0.25

/**
 * Damerau-Levenshtein distance (optimal string alignment: a swap of two neighbours costs 1),
 * blind to case, where an accent costs little and a space or hyphen more.
 */
export function spellingDistance(a: string, b: string): number {
  const x = Array.from(a.normalize('NFC').toLowerCase())
  const y = Array.from(b.normalize('NFC').toLowerCase())
  const sub = (p: string, q: string) => (p === q ? 0 : stripMarks(p) === stripMarks(q) ? ACCENT_COST : 1)
  const gap = (c: string) => (isGap(c) ? GAP_COST : 1)
  const d: number[][] = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0))
  for (let i = 1; i <= x.length; i++) d[i][0] = d[i - 1][0] + gap(x[i - 1])
  for (let j = 1; j <= y.length; j++) d[0][j] = d[0][j - 1] + gap(y[j - 1])
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + gap(x[i - 1]), d[i][j - 1] + gap(y[j - 1]), d[i - 1][j - 1] + sub(x[i - 1], y[j - 1]))
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[x.length][y.length]
}

/** The suggestion written like the word: Escrtio → Escrito, ESCRTIO → ESCRITO. */
function matchCase(word: string, suggestion: string): string {
  if (suggestion !== suggestion.toLowerCase()) return suggestion
  if (word.length > 1 && word === word.toUpperCase() && word !== word.toLowerCase()) return suggestion.toUpperCase()
  const first = Array.from(word)[0] ?? ''
  return first !== first.toLowerCase() ? suggestion.charAt(0).toUpperCase() + suggestion.slice(1) : suggestion
}

/**
 * The one suggestion the menu offers: the nearest to the word (spellingDistance), then the
 * one as long as the word (a swap or a wrong key over a missing or extra letter), then the
 * checker's order — which alone is no guide: with es+en, «escrtio» gets "secretion" first.
 */
export function bestSuggestion(word: string, suggestions: readonly string[]): string | null {
  let best: { s: string; d: number; len: number } | null = null
  for (const s of suggestions) {
    if (!s) continue
    const d = spellingDistance(word, s)
    const len = Math.abs(Array.from(s).length - Array.from(word).length)
    if (!best || d < best.d || (d === best.d && len < best.len)) best = { s, d, len }
  }
  return best ? matchCase(word, best.s) : null
}

/** The suggestion the `suggest` command stands for. */
export function suggestionOf(command: TextMenuCommand, spelling: TextMenuSpelling | undefined): string | null {
  return command === 'suggest' && spelling ? bestSuggestion(spelling.word, spelling.suggestions) : null
}

/** The menu's commands, in groups (drawn with a line between them). Empty: no menu. */
export function textMenuGroups(t: TextMenuTarget): TextMenuCommand[][] {
  // The fix first: a misspelled word is why the menu was opened.
  const spelling: TextMenuCommand[] = t.editable && t.spelling?.word
    ? [...(suggestionOf('suggest', t.spelling) !== null ? ['suggest' as const] : []), 'ignoreWord']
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
