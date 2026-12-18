import { Extension, InputRule, type Editor } from '@tiptap/core'
import type { Node as PMNode, ResolvedPos, Schema } from '@tiptap/pm/model'
import { Fragment, Slice } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { caretBesideBlock } from '../../lib/blockEdges'
import { matchMathBlock, mathBlockTex, mathSource, oneLineTex, readMathSpan, type InlineMath, type MathSpan } from '../../lib/mathMarkdown'
import { texDelimiterEdits } from '../../lib/mathDelimiters'
import { isSameFormula, locateFormula } from './locateFormula'
import { MATH_BLOCK_NODE_NAME, MATH_INLINE_NODE_NAME, mathOfNode, mathPosOf } from './MathNodes'
import { keepSelectedAtomProps, newLineBelowAtom } from './selectedAtom'

// Writing formulas: what is typed or pasted as `$x$` becomes one, and which one is being
// edited (MathPopover.tsx shows its field). Behaviour and reasons:
// `.agents/context/editor/math.md` § "Escribir y editar".

export const isMathNode = (node: PMNode | null | undefined): boolean =>
  node?.type.name === MATH_INLINE_NODE_NAME || node?.type.name === MATH_BLOCK_NODE_NAME

/** The formula whose field is open. `session`: another one every time a field opens. */
export interface OpenFormula { pos: number; session: number }

interface MathEditState {
  open: OpenFormula | null
  /** The inline formula the last keystroke closed: the next character may say it wasn't one. */
  closed: number | null
}

interface MathEditMeta {
  open?: number | null
  /** The open one was changed where it is. */
  kept?: boolean
  closed?: number
}

const mathEditKey = new PluginKey<MathEditState>('mathEditing')
let sessions = 0

/** Whether a transaction opens or closes a field on purpose (and not because its formula is gone). */
export const opensOrCloses = (tr: Transaction): boolean => 'open' in ((tr.getMeta(mathEditKey) as MathEditMeta | undefined) ?? {})

export const openFormulaOf = (state: EditorState): OpenFormula | null => mathEditKey.getState(state)?.open ?? null

/**
 * Whether the field is open on an inline formula with nothing in it: it isn't in the markdown
 * (nor the item or the line it may be alone in), so external content would take it away.
 */
export function emptyFormulaOpen(state: EditorState): boolean {
  const open = openFormulaOf(state)
  const node = open && state.doc.nodeAt(open.pos)
  return node?.type.name === MATH_INLINE_NODE_NAME && !(node.attrs.tex as string).trim()
}

const setMeta = (tr: Transaction, meta: MathEditMeta) => tr.setMeta(mathEditKey, meta)

// ── Opening, changing and leaving a formula ──────────────────────────────────

/** Opens the field of the formula at `pos`, selected meanwhile. */
export function openFormula(view: EditorView, pos: number): boolean {
  if (!view.editable || !isMathNode(view.state.doc.nodeAt(pos))) return false
  view.dispatch(setMeta(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)), { open: pos }).scrollIntoView())
  return true
}

/** The text of a formula's field: the TeX without the line breaks a fenced block has around it. */
export function fieldTextOf(node: PMNode): string {
  const tex = node.attrs.tex as string
  return node.type.name === MATH_BLOCK_NODE_NAME ? tex.replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, '') : tex
}

/** `$x$`, `$$x$$`, `\(x\)` or `\[x\]` typed or pasted whole in the field: the TeX inside. */
export function withoutDelimiters(text: string): string {
  const trimmed = text.trim()
  const pair = /^(?:\\\(([\s\S]+)\\\)|\\\[([\s\S]+)\\\])$/.exec(trimmed)
  if (pair) return (pair[1] ?? pair[2]).trim()
  if (!trimmed.startsWith('$')) return text
  const oneLine = trimmed.replace(/\n/g, ' ')
  const span = readMathSpan(oneLine, 0)
  if (span?.end !== oneLine.length) return text
  return trimmed.slice(span.delim.length, trimmed.length - span.delim.length).trim()
}

/** The field's text into the open formula, as its markdown can hold it. Returns the TeX kept. */
export function changeFormula(view: EditorView, pos: number, text: string): string | null {
  const node = view.state.doc.nodeAt(pos)
  if (!node || !isMathNode(node)) return null
  let tex: string
  if (node.type.name === MATH_INLINE_NODE_NAME) tex = oneLineTex(text).trim()
  else {
    // Keeps the form it had: on one line, or its two `$$` on lines of their own.
    const fenced = text.includes('\n') || !text.trim() || /^[ \t]*\n/.test(node.attrs.tex as string)
    tex = mathBlockTex(fenced ? `\n${text}\n` : text)
  }
  if (tex !== node.attrs.tex) {
    const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, tex })
    setMeta(tr, { kept: true }).setSelection(NodeSelection.create(tr.doc, pos))
    view.dispatch(tr)
  }
  return tex
}

/**
 * Closes the field. `to`: where the caret goes — after or before the formula (for a block,
 * the line below or above), on the formula itself, or null: the focus is going somewhere
 * else, so it neither takes it nor scrolls, and an inline formula is left with the caret
 * behind it. A formula left empty is removed; a block leaves an empty line, where it was typed.
 */
export function leaveFormula(view: EditorView, to: 'after' | 'before' | 'on' | null): void {
  const open = openFormulaOf(view.state)
  if (!open) return
  const { pos } = open
  const { tr, selection } = view.state
  const node = tr.doc.nodeAt(pos)
  // Still where opening the field put it.
  const onIt = selection instanceof NodeSelection && selection.from === pos
  setMeta(tr, { open: null })
  if (node && isMathNode(node)) {
    const block = node.type.name === MATH_BLOCK_NODE_NAME
    if (!(node.attrs.tex as string).trim()) {
      if (block) tr.replaceWith(pos, pos + node.nodeSize, view.state.schema.nodes.paragraph.create())
      else tr.delete(pos, pos + node.nodeSize)
      if (to || onIt) tr.setSelection(TextSelection.create(tr.doc, block ? pos + 1 : pos))
    } else if (block) {
      if (to === 'after') caretBesideBlock(tr, pos, 'after')
      else if (to === 'before') {
        const above = Selection.findFrom(tr.doc.resolve(pos), -1)
        if (above) tr.setSelection(above)
        else caretBesideBlock(tr, pos, 'before')
      }
    } else if (to || onIt) {
      // Never left selected: the next key, or the next insert from the toolbar, would replace it.
      tr.setSelection(TextSelection.create(tr.doc, to === 'before' ? pos : pos + node.nodeSize))
    }
  }
  view.dispatch(to ? tr.scrollIntoView() : tr)
  if (to) view.focus()
}

/**
 * True where a formula block can go: a paragraph of the note or of a quote, or between their
 * blocks (all selected). In a list, a cell or a heading they are inline.
 */
function blockFits($pos: ResolvedPos): boolean {
  const inText = $pos.parent.isTextblock
  if (inText && $pos.parent.type.name !== 'paragraph') return false
  for (let d = $pos.depth - (inText ? 1 : 0); d > 0; d--) if ($pos.node(d).type.name !== 'blockquote') return false
  return true
}

/** An empty block in place of the paragraph around `$pos`, its field open. */
function emptyBlockInstead(tr: Transaction, $pos: ResolvedPos, schema: Schema): Transaction {
  const pos = $pos.before()
  tr.replaceWith(pos, $pos.after(), schema.nodes[MATH_BLOCK_NODE_NAME].create({ tex: '\n\n' }))
  return setMeta(tr.setSelection(NodeSelection.create(tr.doc, pos)), { open: pos })
}

/** A new formula at the caret, its field open: a block on an empty line, else inline. */
export function insertFormula(editor: Editor): void {
  const { state, view } = editor
  const { $from } = state.selection
  if (!view.editable || !$from.parent.isTextblock || $from.parent.type.spec.code) return
  const { tr, schema } = state
  if ($from.parent.content.size === 0 && blockFits($from)) {
    view.dispatch(emptyBlockInstead(tr, $from, schema).scrollIntoView())
    return
  }
  tr.replaceSelectionWith(schema.nodes[MATH_INLINE_NODE_NAME].create({ tex: '', delim: '$' }), false)
  const pos = tr.selection.from - 1
  if (!isMathNode(tr.doc.nodeAt(pos))) return
  view.dispatch(setMeta(tr.setSelection(NodeSelection.create(tr.doc, pos)), { open: pos }).scrollIntoView())
}

// ── Typing `$…$` ─────────────────────────────────────────────────────────────

/** The plain text around an offset of a text block: up to the nearest node that isn't text (or is code) on each side. */
function textAround(block: PMNode, from: number, to: number): { before: string; after: string } {
  let before = ''
  let after = ''
  let ended = false
  block.forEach((child, offset) => {
    const text = child.isText && !child.marks.some((m) => m.type.spec.code) ? child.text! : null
    if (offset < from) before = text === null ? '' : before + text.slice(0, from - offset)
    const end = offset + child.nodeSize
    if (end > to && !ended) {
      if (text === null) ended = true
      else after += text.slice(Math.max(0, to - offset))
    }
  })
  return { before, after }
}

/** Every formula of a plain text, read from the left as the markdown reader does. */
function formulasIn(text: string): (MathSpan & { start: number })[] {
  const out: (MathSpan & { start: number })[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue }
    if (text[i] !== '$') continue
    const span = readMathSpan(text, i)
    if (!span) {
      while (text[i + 1] === '$') i++
      continue
    }
    out.push({ ...span, start: i })
    i = span.end - 1
  }
  return out
}

/** The formula that a `$` written right after `before` closes, if any. */
export function formulaClosedBy(before: string, after: string): (InlineMath & { start: number }) | null {
  // Inside a code span not closed yet: code.
  if ((before.match(/`/g)?.length ?? 0) % 2) return null
  return formulasIn(`${before}$${after}`).find((f) => f.end === before.length + 1 && f.delim !== '$`') ?? null
}

/**
 * Where the `$` goes. TipTap counts the range back from the `$` with the text not in the
 * document yet: when more came with it (`x$` at once: a dictation, an autocorrection), the
 * range is past the caret — that text goes in first. Null = not typed at the selection.
 */
function typedBefore(tr: Transaction, range: { from: number; to: number }, input: string): { from: number; to: number } | null {
  const { from, to, $from } = tr.selection
  const extra = range.from - from
  if (extra <= 0) return range
  const { before } = textAround($from.parent, $from.parentOffset, $from.parentOffset)
  if (to !== range.to || !input.slice(0, -extra - 1).endsWith(before.slice(-100))) return null
  tr.insertText(input.slice(-extra - 1, -1), from, to)
  return { from: from + extra, to: from + extra }
}

const closeFormulaRule = new InputRule({
  find: (text) => (text.endsWith('$') ? { index: text.length - 1, text: '$' } : null),
  handler: ({ state, range: matched, match }) => {
    const { tr, schema } = state
    const range = typedBefore(tr, matched, match.input ?? '')
    if (!range) return null
    const $at = tr.doc.resolve(range.from)
    const block = $at.parent
    const start = $at.start()
    const { before, after } = textAround(block, range.from - start, range.to - start)
    const formula = formulaClosedBy(before, after)
    if (!formula) return null
    const { tex, delim } = formula
    const from = range.from - (before.length - formula.start)
    if (delim === '$$' && before.length - formula.start === range.from - start && range.to === $at.end() && blockFits($at)) {
      const pos = $at.before()
      tr.replaceWith(pos, $at.after(), schema.nodes[MATH_BLOCK_NODE_NAME].create({ tex }))
      caretBesideBlock(tr, pos, 'after')
      return undefined
    }
    const marks = tr.doc.resolve(from + 1).marks()
    tr.replaceWith(from, range.to, schema.nodes[MATH_INLINE_NODE_NAME].create({ tex, delim }, null, marks))
    tr.setSelection(TextSelection.create(tr.doc, from + 1))
    setMeta(tr, { closed: from })
    return undefined
  },
})

/** `$$` and Enter or a space, alone on a line: an empty block. */
const openBlockRule = new InputRule({
  find: /^\$\$[ \n]$/,
  handler: ({ state, range }) => {
    const { tr, schema } = state
    const $at = tr.doc.resolve(range.from)
    if ($at.parent.textContent !== '$$' || !blockFits($at)) return null
    emptyBlockInstead(tr, $at, schema)
    return undefined
  },
})

/**
 * A character typed right behind the formula the previous keystroke closed, with which the
 * `$` doesn't close one (`$HOME/$USER`, `$a$b`): it was text, and goes back to it. The
 * character then goes the way of any other, behind that text.
 */
function backToText(view: EditorView, from: number, to: number, text: string, deflt: () => Transaction): boolean {
  const pos = mathEditKey.getState(view.state)?.closed
  if (pos == null || from !== to || from !== pos + 1 || view.composing) return false
  const node = view.state.doc.nodeAt(pos)
  if (!node || !isMathNode(node)) return false
  const source = mathSource(mathOfNode(node))
  if (readMathSpan(source + text, 0, ' ')) return false
  view.dispatch(view.state.tr.replaceWith(pos, pos + 1, view.state.schema.text(source, node.marks)))
  const at = view.state.selection.from
  if (!view.someProp('handleTextInput', (handle) => handle(view, at, at, text, deflt))) {
    view.dispatch(view.state.tr.insertText(text).scrollIntoView())
  }
  return true
}

/** backToText, above whatever treats a character as it is typed: AutoCloseBrackets (200) takes the `(` of `$HOME/$(`. */
const BackToText = Extension.create({
  name: 'mathBackToText',
  priority: 210,
  addProseMirrorPlugins() {
    return [new Plugin({ key: new PluginKey('mathBackToText'), props: { handleTextInput: backToText } })]
  },
})

// ── Pasting ──────────────────────────────────────────────────────────────────

/** Text a formula can be read from: any text but code. */
const isProse = (node: PMNode): boolean => node.isText && !node.marks.some((m) => m.type.spec.code)

/** Whether `text` may hold a formula: a `$`, or (`delimited`) a `\(` or `\[`. */
const mayHoldFormula = (text: string, delimited: boolean) =>
  text.includes('$') || (delimited && (text.includes('\\(') || text.includes('\\[')))

/** Where each of `texts` starts in them joined, and where the last one ends. */
function startsOf(texts: readonly string[]): number[] {
  const starts = [0]
  for (const text of texts) starts.push(starts[starts.length - 1] + text.length)
  return starts
}

/** The one of the texts at `starts` that [from, to) is inside of; -1 if it takes more than one. */
function textHolding(starts: readonly number[], from: number, to: number): number {
  let i = 0
  while (starts[i + 1] <= from) i++
  return to <= starts[i + 1] ? i : -1
}

/**
 * Consecutive text nodes of a text block, whatever their marks (the text of a paste with
 * bold in it), read as the line of markdown they would be: their `\(…\)` / `\[…\]` first
 * (`delimited`: what was pasted has some with clearly TeX in them), then their formulas.
 * Only what falls inside one node is taken, with its marks; the same nodes when there's none.
 */
function proseWithFormulas(run: PMNode[], schema: Schema, delimited: boolean): PMNode[] {
  const line = run.map((node) => node.text!).join('')
  // Nothing in a text with code in backticks: which is which is for the markdown reader.
  if (!mayHoldFormula(line, delimited) || line.includes('`')) return run
  const texts = run.map((node) => node.text!)
  if (delimited) {
    const starts = startsOf(texts)
    for (const edit of texDelimiterEdits(line, true).reverse()) {
      const i = textHolding(starts, edit.from, edit.to)
      if (i >= 0) texts[i] = texts[i].slice(0, edit.from - starts[i]) + edit.text + texts[i].slice(edit.to - starts[i])
    }
  }
  const starts = startsOf(texts)
  const formulas = formulasIn(texts.join(''))
    .map((formula) => ({ ...formula, node: textHolding(starts, formula.start, formula.end) }))
    .filter((formula) => formula.node >= 0)
  if (!formulas.length && texts.every((text, i) => text === run[i].text)) return run
  const mathInline = schema.nodes[MATH_INLINE_NODE_NAME]
  return run.flatMap((node, i) => {
    const out: PMNode[] = []
    const piece = (from: number, to: number) => { if (to > from) out.push(schema.text(texts[i].slice(from, to), node.marks)) }
    let at = 0
    for (const { start, end, tex, delim } of formulas.filter((formula) => formula.node === i)) {
      piece(at, start - starts[i])
      out.push(mathInline.create({ tex, delim }, null, node.marks))
      at = end - starts[i]
    }
    if (!at && texts[i] === node.text) return [node]
    piece(at, texts[i].length)
    return out
  })
}

/** The inline `content` of a text block with its formulas (proseWithFormulas); the same one when it has none. */
function inlineWithFormulas(content: Fragment, schema: Schema, delimited: boolean): Fragment {
  const out: PMNode[] = []
  let run: PMNode[] = []
  let changed = false
  const flush = () => {
    const done = proseWithFormulas(run, schema, delimited)
    if (done !== run) changed = true
    out.push(...done)
    run = []
  }
  content.forEach((node) => {
    if (isProse(node)) {
      run.push(node)
      return
    }
    flush()
    out.push(node)
  })
  flush()
  return changed ? Fragment.fromArray(out) : content
}

/**
 * A paragraph whose whole text is a `$$` block (matchMathBlock, the lines being its line
 * breaks) as that block; null for any other.
 */
function asMathBlock(paragraph: PMNode, schema: Schema): PMNode | null {
  let source = ''
  let other = false
  paragraph.forEach((node) => {
    if (isProse(node)) source += node.text
    else if (node.type.name === 'hardBreak') source += '\n'
    else if (node.type.name === MATH_INLINE_NODE_NAME) source += mathSource(mathOfNode(node))
    else other = true
  })
  const lines = source.trim().split('\n')
  if (other || !lines[0].startsWith('$$')) return null
  const block = matchMathBlock(lines, 0)
  return block?.end === lines.length - 1 ? schema.nodes[MATH_BLOCK_NODE_NAME].create({ tex: block.tex }) : null
}

/** How far an edge of `content` stays open: not into a leaf, such as a paragraph that became a block. */
function openTo(content: Fragment, open: number, side: 'firstChild' | 'lastChild'): number {
  let node = content[side]
  for (let depth = 0; depth < open; depth++) {
    if (!node || node.isLeaf) return depth
    node = node[side]
  }
  return open
}

/**
 * `slice` with the formulas its text has (inlineWithFormulas): code blocks and code marks are
 * left alone, and the formulas of HTML (KaTeX, MathML) are nodes already. `blocks`: a
 * paragraph that is just a `$$` block (asMathBlock), outside lists and the like, becomes one.
 */
function sliceWithFormulas(slice: Slice, schema: Schema, blocks: boolean, delimited: boolean): Slice {
  if (!schema.nodes[MATH_INLINE_NODE_NAME]) return slice
  const walk = (content: Fragment, blockHere: boolean): Fragment => {
    if (content.firstChild?.isInline) return inlineWithFormulas(content, schema, delimited)
    let changed = false
    const out: PMNode[] = []
    content.forEach((node) => {
      let next = node
      if (node.isTextblock && !node.type.spec.code) {
        const inline = inlineWithFormulas(node.content, schema, delimited)
        next = inline === node.content ? node : node.copy(inline)
        if (blockHere && node.type.name === 'paragraph') next = asMathBlock(next, schema) ?? next
      } else if (!node.isLeaf && !node.type.spec.code) {
        const inner = walk(node.content, blockHere && node.type.name === 'blockquote')
        if (inner !== node.content) next = node.copy(inner)
      }
      if (next !== node) changed = true
      out.push(next)
    })
    return changed ? Fragment.fromArray(out) : content
  }
  const content = walk(slice.content, blocks && !!schema.nodes[MATH_BLOCK_NODE_NAME])
  if (content === slice.content) return slice
  return new Slice(content, openTo(content, slice.openStart, 'firstChild'), openTo(content, slice.openEnd, 'lastChild'))
}

/** `slice`, plain text already in the document, with its `$…$` as formulas; the same one when it has none. */
export const withFormulas = (slice: Slice, schema: Schema): Slice => sliceWithFormulas(slice, schema, false, false)

/**
 * `slice`, about to be pasted at `$at`, as the markdown its text would be: its `$…$`, `$$…$$`,
 * `\(…\)` and `\[…\]` as formulas (the last two only if its text has clearly TeX in them, as
 * when pasting the text), and a paragraph that is just a `$$` block, a block where one fits.
 * Whatever its marks: rich HTML (a chat, a page) has its formulas as text too.
 */
export function withPastedFormulas(slice: Slice, $at: ResolvedPos): Slice {
  let text = ''
  slice.content.descendants((node) => {
    if (isProse(node)) text += `${node.text}\n`
    return !node.type.spec.code
  })
  if (!mayHoldFormula(text, true)) return slice
  return sliceWithFormulas(slice, $at.doc.type.schema, blockFits($at), texDelimiterEdits(text).length > 0)
}

/**
 * Turns into formulas the ones that end in the text just inserted at [from, to], at the end
 * of its text block — also one that starts in the text already there (`$x` + `^2$`).
 */
export function formulasInInserted(tr: Transaction, from: number, to: number): Transaction {
  const $to = tr.doc.resolve(to)
  const { before } = textAround($to.parent, $to.parentOffset, $to.parentOffset)
  if (before.includes('`')) return tr
  const first = formulasIn(before).find((f) => f.end > before.length - (to - from))
  if (!first) return tr
  const start = to - (before.length - first.start)
  const slice = tr.doc.slice(start, to)
  const converted = withFormulas(slice, tr.doc.type.schema)
  if (converted === slice) return tr
  tr.replace(start, to, converted)
  return tr.setSelection(TextSelection.create(tr.doc, start + converted.size))
}

// ── Extension ────────────────────────────────────────────────────────────────

function applyMeta(tr: Transaction, prev: MathEditState, before: EditorState): MathEditState {
  const meta = tr.getMeta(mathEditKey) as MathEditMeta | undefined
  const closed = meta?.closed ?? (tr.docChanged || tr.selectionSet ? null : prev.closed)
  if (meta && 'open' in meta) {
    return { closed, open: meta.open == null ? null : { pos: meta.open, session: ++sessions } }
  }
  if (!prev.open || !tr.docChanged) return closed === prev.closed ? prev : { ...prev, closed }
  if (meta?.kept) return { ...prev, closed }
  // Moved by what changed around it: the very same node. Or inside what was replaced (an undo, a sync).
  const moved = tr.mapping.map(prev.open.pos, 1)
  const pos = tr.doc.nodeAt(moved) === before.doc.nodeAt(prev.open.pos) ? moved : locateFormula(before.doc, tr.doc, prev.open.pos)
  return { closed, open: pos === null ? null : { ...prev.open, pos } }
}

/**
 * After a change of the note that isn't the field's: the selection goes on being the open
 * formula; once that one is gone, the nearest text, never the node that is there now (another
 * formula, a board: the next key would replace it). With no text in the note, that node stays
 * selected, and MathPopover doesn't give the editor the focus. Half
 * typed (`x + \`), the note keeps it in another spelling: it goes on as it is being typed.
 */
function followFormula(trs: readonly Transaction[], before: EditorState, state: EditorState): Transaction | null {
  const prev = openFormulaOf(before)
  if (!prev || !trs.some((tr) => tr.docChanged) || trs.some((tr) => opensOrCloses(tr) || (tr.getMeta(mathEditKey) as MathEditMeta | undefined)?.kept)) return null
  const { doc, selection, tr } = state
  const open = openFormulaOf(state)
  const selected = selection instanceof NodeSelection ? selection : null
  if (open) {
    const typed = before.doc.nodeAt(prev.pos)!
    const node = doc.nodeAt(open.pos)!
    const respelled = !node.eq(typed) && isSameFormula(node, typed) && (node.attrs.delim === typed.attrs.delim || node.attrs.delim === '$`')
    if (respelled) setMeta(tr.setNodeMarkup(open.pos, undefined, typed.attrs), { kept: true }).setMeta('addToHistory', false)
    const wasOnIt = before.selection instanceof NodeSelection && before.selection.from === prev.pos
    if (wasOnIt && (respelled || selected?.from !== open.pos)) tr.setSelection(NodeSelection.create(tr.doc, open.pos))
    return tr.docChanged || tr.selectionSet ? tr : null
  }
  if (!selected) return null
  const after = Selection.findFrom(selected.$from, 1, true)
  const above = Selection.findFrom(selected.$from, -1, true)
  const nearest = after && above && selected.from - above.from < after.from - selected.from ? above : after ?? above
  return nearest && tr.setSelection(nearest)
}

/** The formula being edited, and the ones a selection of text takes whole (the browser would only tint their glyphs). */
function formulaDecorations(state: EditorState): DecorationSet | null {
  const { selection, doc } = state
  const decos: Decoration[] = []
  const open = openFormulaOf(state)
  const node = open && doc.nodeAt(open.pos)
  if (open && node) decos.push(Decoration.node(open.pos, open.pos + node.nodeSize, {}, { mathEditing: true }))
  if (!selection.empty && !(selection instanceof NodeSelection)) {
    for (const { $from, $to } of selection.ranges) {
      doc.nodesBetween($from.pos, $to.pos, (child, pos) => {
        if (isMathNode(child)) decos.push(Decoration.node(pos, pos + child.nodeSize, { class: 'nf-math-selected' }))
      })
    }
  }
  return decos.length ? DecorationSet.create(doc, decos) : null
}

export const MathEditing = Extension.create({
  name: 'mathEditing',

  // As the divider: above HardBreak's Mod-Enter / Shift-Enter, which would replace a selected formula.
  priority: 110,

  addExtensions() {
    return [BackToText]
  },

  addInputRules() {
    return [closeFormulaRule, openBlockRule]
  },

  addKeyboardShortcuts() {
    const below = () => newLineBelowAtom(this.editor, MATH_BLOCK_NODE_NAME)
    return {
      Enter: () => {
        const { state, view } = this.editor
        const { selection } = state
        if (!(selection instanceof NodeSelection) || !isMathNode(selection.node)) return false
        return openFormula(view, selection.from) || below()
      },
      'Shift-Enter': below,
      'Mod-Enter': below,
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({ key: new PluginKey('mathBlockGuard'), props: keepSelectedAtomProps(MATH_BLOCK_NODE_NAME) }),
      new Plugin<MathEditState>({
        key: mathEditKey,
        state: {
          init: () => ({ open: null, closed: null }),
          apply: applyMeta,
        },
        appendTransaction: followFormula,
        props: {
          decorations: formulaDecorations,
          // A plain click on a formula edits it.
          handleClick(view, _pos, event) {
            if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false
            const pos = mathPosOf(event.target)
            return pos !== null && openFormula(view, pos)
          },
          handleDOMEvents: {
            // A right click selects it, so the menu's Cut and Copy are about it.
            mousedown(view, event) {
              if (event.button !== 2) return false
              const pos = mathPosOf(event.target)
              const { selection, doc } = view.state
              if (pos === null || (!selection.empty && selection.from <= pos && pos < selection.to)) return false
              event.preventDefault()
              view.dispatch(view.state.tr.setSelection(NodeSelection.create(doc, pos)))
              view.focus()
              return true
            },
          },
        },
      }),
    ]
  },
})
