// The rich editor's side of an external content update: which document the store's content
// is, what it makes of the one being edited (lib/externalContentSync), and putting it in the
// editor without moving the caret. Editor.tsx drives it; tests/components/
// editorExternalContent.test.ts runs it on the real editors.

import { createDocument, getHTMLFromFragment, type Editor as TiptapEditor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model'
import { AllSelection, NodeSelection, Selection, TextSelection } from '@tiptap/pm/state'
import { htmlFromMarkdown, htmlToMarkdown } from '../../lib/markdownHtml'
import {
  mapLineThroughChange, mapOffsetInLine, resolveExternalContent, type ContentSync, type ExternalContentResolution,
} from '../../lib/externalContentSync'

/** Markdown → document of that schema, as the editor opens it. */
export function docFromMarkdown(md: string, schema: Schema, plain: boolean): ProseMirrorNode {
  return createDocument(htmlFromMarkdown(md, { plain }), schema)
}

/** What the editor would save for `md` without any edit. */
export function markdownThroughEditor(md: string, schema: Schema, plain: boolean): string {
  return htmlToMarkdown(getHTMLFromFragment(docFromMarkdown(md, schema, plain).content, schema), { plain })
}

// Per editor (it goes with it — an encrypted note's text must not outlive its lock): the
// content that arrived last, in the editor's form. It is the base of the next merge.
const lastIncoming = new WeakMap<ContentSync, { md: string; out: string }>()

interface TextBlock {
  /** Position of its content. */
  start: number
  text: string
}

/** The text blocks of `doc` touching [from, to]. An inline leaf counts as one character, like its position. */
function textBlocks(doc: ProseMirrorNode, from: number, to: number): TextBlock[] {
  const out: TextBlock[] = []
  doc.nodesBetween(Math.max(0, from), Math.min(doc.content.size, to), (node, pos) => {
    if (!node.isTextblock) return true
    out.push({ start: pos + 1, text: node.textBetween(0, node.content.size, undefined, '\uFFFC') })
    return false
  })
  return out
}

/**
 * Where a caret inside the replaced range goes: it stays in its text block, wherever the new
 * document has it (a ⚠️ block put around the line being typed, a list split in two, a word
 * more in it). Null = no block there is that one any more.
 */
function mapCaretToBlock(
  before: ProseMirrorNode,
  after: ProseMirrorNode,
  range: { start: number; endA: number; endB: number },
  pos: number,
): number | null {
  const a = textBlocks(before, range.start, range.endA)
  const index = a.findIndex((block) => pos >= block.start && pos <= block.start + block.text.length)
  if (index < 0) return null
  const b = textBlocks(after, range.start, range.endB)
  const to = mapLineThroughChange(a.map((block) => block.text), b.map((block) => block.text), index)
  if (!to.like || to.index >= b.length) return null
  return b[to.index].start + mapOffsetInLine(a[index].text, b[to.index].text, pos - a[index].start)
}

/**
 * Replaces the editor's document with `doc` (external content) without emitting
 * an update (it isn't a local edit to save) nor adding it to the undo history
 * (Ctrl+Z must not silently revert the external change and save that). Only the
 * changed range is replaced, so node views outside it (a kanban board with an
 * open card field) survive and undo keeps working for edits outside it. The
 * selection is kept: positions before the change stay, after it shift by the
 * size delta, a caret inside it stays in its text block (mapCaretToBlock) or
 * goes to the change's start. Doesn't take focus.
 * `undoable`: a restored version (lib/sectionRestore) — still no update emitted,
 * but recorded as ONE undo step of its own (history closed before AND after it: never
 * grouped with a keystroke right before or after), so Ctrl+Z takes the restore back.
 */
export function replaceDocKeepingSelection(editor: TiptapEditor, doc: ProseMirrorNode, undoable = false): void {
  const { state } = editor
  const start = state.doc.content.findDiffStart(doc.content)
  if (start == null) return
  const diffEnd = state.doc.content.findDiffEnd(doc.content)
  let endA = diffEnd?.a ?? state.doc.content.size
  let endB = diffEnd?.b ?? doc.content.size
  // findDiffEnd can run past `start` when the change repeats nearby content.
  const overlap = start - Math.min(endA, endB)
  if (overlap > 0) { endA += overlap; endB += overlap }
  let tr = state.tr
  try {
    tr.replace(start, endA, doc.slice(start, endB))
  } catch {
    tr = state.tr
  }
  // The slice must rebuild exactly `doc`; otherwise replace it whole.
  if (!tr.doc.eq(doc)) tr = state.tr.replaceWith(0, state.doc.content.size, doc.content)
  const size = tr.doc.content.size
  const map = (pos: number) =>
    Math.max(0, Math.min(size, pos <= start ? pos : pos >= endA ? pos + endB - endA : start))
  const mapCaret = (pos: number) =>
    (pos <= start || pos >= endA ? null : mapCaretToBlock(state.doc, tr.doc, { start, endA, endB }, pos)) ?? map(pos)
  const sel = state.selection
  let next: Selection
  if (sel instanceof AllSelection) {
    next = new AllSelection(tr.doc)
  } else if (sel instanceof NodeSelection) {
    const pos = map(sel.from)
    const node = tr.doc.nodeAt(pos)
    next = node && node.type === sel.node.type && NodeSelection.isSelectable(node)
      ? NodeSelection.create(tr.doc, pos)
      : Selection.near(tr.doc.resolve(pos))
  } else {
    next = TextSelection.between(tr.doc.resolve(mapCaret(sel.anchor)), tr.doc.resolve(mapCaret(sel.head)))
  }
  tr.setSelection(next).setMeta('preventUpdate', true)
  if (undoable) closeHistory(tr)
  else tr.setMeta('addToHistory', false)
  editor.view.dispatch(tr)
  if (undoable) {
    editor.view.dispatch(closeHistory(editor.state.tr).setMeta('addToHistory', false).setMeta('preventUpdate', true))
  }
}

/**
 * Brings the editor in line with the store's content: one of our own saves coming back, or
 * the same document, changes nothing; genuine external content is shown, merged with the
 * local edit still in flight (`pending`: waiting on its debounce) if there is one. A 'merge'
 * is new local content: the caller saves it.
 */
export function applyStoreContent(
  editor: TiptapEditor,
  sync: ContentSync,
  { incoming, pending, plain }: { incoming: string; pending: boolean; plain: boolean },
): ExternalContentResolution['kind'] {
  const parse = (md: string) => docFromMarkdown(md, editor.schema, plain)
  let incomingDoc: ProseMirrorNode | null = null
  const parsedIncoming = () => (incomingDoc ??= parse(incoming))
  const result = resolveExternalContent(sync, {
    incoming,
    current: htmlToMarkdown(editor.getHTML(), { plain }),
    pending,
    // A different serialization of the same document isn't a change.
    isEquivalent: () => parsedIncoming().eq(editor.state.doc),
    // Merge in the editor's own serialization (the stored markdown may differ).
    normalize: (md) => {
      const known = lastIncoming.get(sync)
      if (known?.md === md) return known.out
      const out = markdownThroughEditor(md, editor.schema, plain)
      if (md === incoming) lastIncoming.set(sync, { md, out })
      return out
    },
  })
  if (result.kind === 'apply') replaceDocKeepingSelection(editor, parsedIncoming())
  else if (result.kind === 'merge') replaceDocKeepingSelection(editor, parse(result.merged))
  return result.kind
}
