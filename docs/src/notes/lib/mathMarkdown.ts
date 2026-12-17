// GENERATED — copied from src/lib/mathMarkdown.ts by docs/scripts/notes-sync.mjs.
// Do not edit here: change the app's module and run `npm run notes` in docs/.

// ── LaTeX formulas in markdown ───────────────────────────────────────────────
//
// How `$…$`, `` $`…`$ `` and `$$…$$` are found in a line or a block, and how any
// TeX is written so that it reads back. The TeX is kept VERBATIM: opening and
// saving a note never respells a formula. Leaf module (no imports), shared by
// markdownInline.ts, markdownHtml.ts, linkedMarkdown.ts and the editor's math
// nodes. Reader and writer ask the same two functions (readMathSpan,
// matchMathBlock), so what one writes the other reads. Rules and their reasons:
// `.agents/context/editor/math.md`.

/** The delimiter of an inline formula. `$$` = display style; `` $` `` closes with `` `$ ``. */
export type MathDelim = '$' | '$$' | '$`'

export interface InlineMath { tex: string; delim: MathDelim }

/** An inline formula of a line. */
export interface MathSpan extends InlineMath {
  /** Exclusive. */
  end: number
}

// `$…$` only counts where no price, shell or PHP variable puts its dollars.
// Latin letters only, not \p{L}: Chinese or Japanese is written without spaces
// around a formula (`设$x$为实数`).
const WORD = '\\p{Script=Latin}\\p{N}_$'
const NO_OPEN_AFTER_RE = new RegExp(`[${WORD}]`, 'u')
// …nor `{` / `(` after the closing one: `${a}/${b}`, `$(a)$(b)`, `$HOME/$(whoami)`.
const NO_CLOSE_BEFORE_RE = new RegExp(`[${WORD}{(]`, 'u')

/** The last character of `before`, the backslashes after it left out (they may be an escape). */
function lastChar(before: string): string {
  let i = before.length - 1
  while (before[i] === '\\') i--
  // Whole, when it takes two UTF-16 units.
  return /[\uDC00-\uDFFF]/.test(before[i] ?? '') ? before.slice(Math.max(0, i - 1), i + 1) : before[i] ?? ''
}

/** The first unescaped backtick from `from`, or -1. */
function closingBacktick(s: string, from: number): number {
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') i++
    else if (s[i] === '`') return i
  }
  return -1
}

/**
 * Whether `s.slice(at, end)` starts inside a link or an image (`[text](url)`) and ends
 * outside it, or the other way round: those dollars are text (`[$5](url) or $10`), as
 * one inside a code span is. `before`: the line before `at`. Only looks at what escaping
 * a text leaves as it was, so reader and writer see the same.
 */
function crossesLink(s: string, at: number, end: number, before: string): boolean {
  if (s.indexOf(')', at) === -1) return false
  const inner = s.slice(at, end)
  // Opens inside a URL and goes past its `)`.
  if (inner.includes(')')) {
    const url = before.lastIndexOf('](')
    if (url !== -1 && before.indexOf(')', url) === -1) return true
  }
  const inText = before.lastIndexOf('[') > before.lastIndexOf(']')
  let open = 0
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '[') open++
    if (inner[i] !== ']') continue
    if (inner[i + 1] === '(') {
      const close = s.indexOf(')', at + i + 2)
      // The text of a link it opened in, or a URL it closes in.
      if (close > at + i + 2 && (open === 0 ? inText : close >= end)) return true
    }
    open = Math.max(0, open - 1)
  }
  // Closes inside the text of a link.
  return open > 0 && /^[^[\]]*\]\([^)]+\)/.test(s.slice(end))
}

/**
 * How much of the end of a line is known to have no closing `$` or `$$`, so that a line
 * with thousands of dollars isn't searched to its end for each of them. For the calls over
 * one line, read from either side; undefined (nothing is remembered) when it has backticks:
 * what closes depends then on where the search starts.
 */
export interface DeadEnds { 1: number; 2: number }
export const deadEnds = (line: string): DeadEnds | undefined => (line.includes('`') ? undefined : { 1: 0, 2: 0 })

/**
 * The first unescaped `$` (`size` 1) or `$$` (2) from `from`, or -1. In TeX a
 * backslash takes the next character with it (`\$`, `\\`). `code`: a closing
 * delimiter inside a code span doesn't count, and there is no formula then
 * (`` $HOME or `$` ``).
 */
function closingDollar(s: string, from: number, size: 1 | 2, code = true, ends?: DeadEnds): number {
  const stop = s.length - (ends?.[size] ?? 0)
  for (let i = from; i < stop; i++) {
    if (s[i] === '\\') { i++; continue }
    if (s[i] === '$' && (size === 1 || s[i + 1] === '$')) return i
    if (code && s[i] === '`') {
      const end = s.indexOf('`', i + 1)
      if (end <= i + 1) continue
      if (closingDollar(s.slice(i + 1, end), 0, size, false) !== -1) return -1
      i = end
    }
  }
  if (ends) ends[size] = Math.max(ends[size], s.length - from)
  return -1
}

/**
 * The formula that opens at the `$` at `at` of a line of markdown, or null when
 * that dollar is text. `before` is the line before it, when it isn't that of `s`:
 * the writer's, where `s` starts at the formula, or with the formulas already read
 * taken out (a `](` of their TeX is no link). Called only if it's needed.
 *   - `` $`…`$ ``: the first unescaped backtick closes it, if a `$` follows; whatever
 *     is around it (what the writer can always fall back to);
 *   - `$$…$$`: up to the first unescaped `$$`;
 *   - `$…$`: the opener isn't after a Latin letter, a digit, `_` or `$`, nor
 *     before a space; the first unescaped `$` closes it, and if that one is after
 *     a space or before one of those characters (or `{`, `(`) there is no formula.
 * The last two, never across the edge of a link (crossesLink).
 */
export function readMathSpan(s: string, at: number, before: string | (() => string) = s.slice(0, at), ends?: DeadEnds): MathSpan | null {
  const next = s[at + 1]
  const span = (delim: MathDelim, close: number): MathSpan | null => {
    const tex = close === -1 ? '' : s.slice(at + delim.length, close)
    if (!tex.trim()) return null
    const end = close + delim.length
    return delim !== '$`' && crossesLink(s, at, end, typeof before === 'string' ? before : before()) ? null : { end, tex, delim }
  }
  if (next === '`') {
    const close = closingBacktick(s, at + 2)
    return span('$`', s[close + 1] === '$' ? close : -1)
  }
  if (next === '$') return s[at + 2] === '$' ? null : span('$$', closingDollar(s, at + 2, 2, true, ends))
  if (next === undefined || /\s/.test(next) || NO_OPEN_AFTER_RE.test(lastChar(typeof before === 'string' ? before : s.slice(0, at)))) return null
  const close = closingDollar(s, at + 1, 1, true, ends)
  if (close === -1 || /\s/.test(s[close - 1]) || NO_CLOSE_BEFORE_RE.test(String.fromCodePoint(s.codePointAt(close + 1) ?? 32))) return null
  return span('$', close)
}

const isBlank = (line: string) => !line.trim()
// A line that can't be inside a formula block: a code fence, or a NoteFlow block
// (a board, a drawing). The writer indents such a line of TeX by a space.
const FOREIGN_LINE_RE = /^(?:```|<!--)/

/**
 * The `$$` block that starts at line `at` (column 0), or null. `end` is its last
 * line; `tex`, everything between the two `$$`, line breaks included. It ends at
 * the first unescaped `$$`, with nothing but spaces after it. Blank lines are
 * only allowed when both `$$` are alone on their lines. In that form, after a blank
 * line, it may be indented (indentedMathBlock).
 */
export function matchMathBlock(lines: readonly string[], at: number): { end: number; tex: string } | null {
  const first = lines[at]
  if (first[0] === ' ') return indentedMathBlock(lines, at)
  if (!first.startsWith('$$') || first[2] === '$') return null
  const alone = isBlank(first.slice(2))
  const body: string[] = []
  let blanks = false
  for (let k = at; k < lines.length; k++) {
    const line = k === at ? first.slice(2) : lines[k]
    // (\x00: a line another pre-pass of htmlFromMarkdown holds.)
    if (line.includes('\x00') || (k > at && FOREIGN_LINE_RE.test(line))) return null
    if (k > at && isBlank(line)) {
      if (!alone) return null
      blanks = true
    }
    const close = closingDollar(line, 0, 2, false)
    if (close === -1) { body.push(line); continue }
    if (!isBlank(line.slice(close + 2)) || (blanks && !isBlank(line.slice(0, close)))) return null
    body.push(line.slice(0, close))
    const tex = body.join('\n')
    return k === at && isBlank(tex) ? null : { end: k, tex }
  }
  return null
}

const INDENTED_FENCE_RE = /^ *\$\$[ \t]*$/

/**
 * The same block with its two `$$` alone on their lines and indented, after a blank
 * line: how LLMs put one under a list item. Its TeX comes without the indentation
 * its lines share.
 */
function indentedMathBlock(lines: readonly string[], at: number): { end: number; tex: string } | null {
  if (!INDENTED_FENCE_RE.test(lines[at]) || (at > 0 && !isBlank(lines[at - 1]))) return null
  let end = at + 1
  while (end < lines.length && !INDENTED_FENCE_RE.test(lines[end])) end++
  if (end === lines.length) return null
  const inner = lines.slice(at + 1, end)
  const indents = inner.filter((l) => !isBlank(l)).map((l) => l.length - l.trimStart().length)
  const shared = indents.length ? Math.min(...indents) : 0
  const block = matchMathBlock(['$$', ...inner.map((l) => (isBlank(l) ? '' : l.slice(shared))), '$$'], 0)
  return block?.end === end - at ? { end, tex: block.tex } : null
}

// ── Writing ──────────────────────────────────────────────────────────────────

/** Start of the first TeX comment of a line (an unescaped `%`), or -1. */
export function texCommentAt(line: string): number {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') i++
    else if (line[i] === '%') return i
  }
  return -1
}

/** TeX on one line: the line breaks become spaces, and the comments go together at the end. */
export function oneLineTex(tex: string): string {
  if (!/[\r\n]/.test(tex)) return tex
  const code: string[] = []
  const comments: string[] = []
  for (const line of tex.split(/\r\n?|\n/)) {
    const at = texCommentAt(line)
    code.push((at === -1 ? line : line.slice(0, at)).trim())
    if (at !== -1) comments.push(line.slice(at).trim())
  }
  return [...code, ...comments].join(' ')
}

/**
 * `tex` with no unescaped `$$`, no dollar touching the delimiters and no last
 * backslash that would escape them: a space (nothing, in TeX) goes in between.
 */
function separateDollars(tex: string): string {
  let out = ''
  let glued = true
  for (let i = 0; i < tex.length; i++) {
    if (tex[i] === '\\') {
      out += tex[i] + (tex[i + 1] ?? ' ')
      glued = false
      i++
      continue
    }
    if (tex[i] === '$' && glued) out += ' '
    out += tex[i]
    glued = tex[i] === '$'
  }
  return glued && out ? `${out} ` : out
}

/** `tex` with `\lq` for each backtick, the same in TeX. Not the one of `` \` ``, the grave accent. */
const withoutBackticks = (tex: string): string => tex.replace(/\\[\s\S]|`/g, (m) => (m === '`' ? '\\lq ' : m))

/**
 * The markdown of an inline formula between `before` and `rest` (the line before it
 * and after it): read there, it gives the
 * same formula back. `$…$` becomes `` $`…`$ `` where its neighbours wouldn't let
 * it be read; the TeX only changes when nothing else can hold it. '' if empty.
 */
export function writeMathSpan({ tex: raw, delim }: InlineMath, before = '', rest = ''): string {
  const tex = oneLineTex(raw)
  if (!tex.trim()) return ''
  const reads = (source: string, inner: string) => {
    const span = readMathSpan(source + rest, 0, before)
    return span?.end === source.length && span.delim === delim && span.tex === inner
  }
  if (delim === '$' && reads(`$${tex}$`, tex)) return `$${tex}$`
  if (delim === '$$') {
    const spaced = separateDollars(tex)
    // A lone backtick pairs up with one of the text after it; a `](`, with a link around.
    for (const t of [tex, spaced, withoutBackticks(spaced).replace(/\]\(/g, '] (')]) if (reads(`$$${t}$$`, t)) return `$$${t}$$`
  }
  const plain = withoutBackticks(tex)
  // A last backslash would escape the backtick that closes it.
  return `$\`${plain}${closingBacktick(`${plain}\``, 0) === plain.length ? '' : ' '}\`$`
}

/** Whether two inline TeX are the same one but for what writeMathSpan respells so that it reads back. */
export function sameStoredTex(a: string, b: string): boolean {
  const stored = (tex: string) => withoutBackticks(separateDollars(oneLineTex(tex))).replace(/\]\(/g, '] (').trim()
  return a === b || stored(a) === stored(b)
}

/** The TeX to keep in a formula block for any `tex` (typed, pasted…): the same one unless it couldn't be read back. */
export function mathBlockTex(tex: string): string {
  const reads = (t: string) => {
    const lines = `$$${t}$$`.split('\n')
    const block = matchMathBlock(lines, 0)
    return block?.end === lines.length - 1 && block.tex === t
  }
  const clean = tex.replace(/\r\n?/g, '\n').split('\x00').join('')
  if (reads(clean)) return clean
  if (isBlank(clean)) return '\n\n'
  const lines = separateDollars(clean).split('\n')
  if (lines.slice(1, -1).some(isBlank)) {
    if (!isBlank(lines[0])) lines.unshift('')
    if (lines[lines.length - 1] !== '') lines.push('')
  }
  return lines.map((l, i) => (i > 0 && FOREIGN_LINE_RE.test(l) ? ` ${l}` : l)).join('\n')
}

/** The markdown of a formula block (no separator after it). */
export const writeMathBlock = (tex: string): string => `$$${mathBlockTex(tex)}$$`

// ── HTML ─────────────────────────────────────────────────────────────────────
//
// `<nf-math data-tex data-delim>` inline, `<nf-math data-display="block" data-tex>`
// for a block. The attributes are the formula; the text inside, its source.

/** A formula of the document: inline, or a `$$` block. */
export type MathData = InlineMath | { tex: string; block: true }

const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The attributes of a formula's element, unescaped. */
export function mathAttributes(math: MathData): Record<string, string> {
  return 'block' in math ? { 'data-display': 'block', 'data-tex': math.tex } : { 'data-tex': math.tex, 'data-delim': math.delim }
}

/** Its markdown on its own (copied as text, or shown where nothing typesets it). */
export function mathSource(math: MathData): string {
  return 'block' in math ? writeMathBlock(math.tex) : writeMathSpan(math)
}

export function mathToHtml(math: MathData): string {
  const attrs = Object.entries(mathAttributes(math))
    .map(([name, value]) => ` ${name}="${escapeText(value).replace(/"/g, '&quot;').replace(/\n/g, '&#10;')}"`).join('')
  return `<nf-math${attrs}>${escapeText(mathSource(math))}</nf-math>`
}

/**
 * The formula an element stands for: our own `<nf-math>`, or what KaTeX and other
 * MathML writers leave in a page (ChatGPT, Notion's export…), whose source is in
 * an annotation; without one, null. Such a page repeats the formula as text.
 */
export function mathFromElement(el: Element): MathData | null {
  const tag = el.tagName.toLowerCase()
  if (tag === 'nf-math') {
    const tex = el.getAttribute('data-tex') ?? ''
    if (el.getAttribute('data-display') === 'block') return { tex, block: true }
    const delim = el.getAttribute('data-delim')
    return { tex: oneLineTex(tex), delim: delim === '$$' || delim === '$`' ? delim : '$' }
  }
  const classes = (el.getAttribute('class') ?? '').split(/\s+/)
  const display = classes.includes('katex-display')
  if (!display && tag !== 'math' && !classes.includes('katex')) return null
  const source = Array.from(el.querySelectorAll('annotation')).find((a) => a.getAttribute('encoding') === 'application/x-tex')
  const tex = source?.textContent?.trim()
  if (!tex) return null
  if (display || el.getAttribute('display') === 'block') return { tex: mathBlockTex(`\n${tex}\n`), block: true }
  return { tex: oneLineTex(tex), delim: '$' }
}

/** A formula as inline content: a block becomes `$$…$$` on one line. */
export const asInlineMath = (math: MathData): InlineMath =>
  ('block' in math ? { tex: oneLineTex(math.tex).trim(), delim: '$$' } : math)
