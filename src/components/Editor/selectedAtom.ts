// Blocks that a node selection can cover whole and that must never be REPLACED by what is
// typed, pasted or inserted: the drawing block, the formula block and the divider. Only
// Backspace / Delete remove them; anything else goes to a paragraph right below.
// ProseMirror's default is to replace the selected node — arrowing onto a divider and
// typing wiped it, and with a drawing ending a section, Ctrl+End and typing did the same.
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, type PluginSpec, type Selection, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { caretBesideBlock } from '../../lib/blockEdges'

export const HORIZONTAL_RULE_NODE_NAME = 'horizontalRule'
const KEPT_NODES: readonly string[] = ['drawingBlock', 'mathBlock', HORIZONTAL_RULE_NODE_NAME]

/** The position of the kept block (of type `name`, or any) the selection is on as a whole, if any. */
export function selectedAtomPos(selection: Selection, name?: string): number | null {
  if (!(selection instanceof NodeSelection)) return null
  const type = selection.node.type.name
  return (name ? type === name : KEPT_NODES.includes(type)) ? selection.from : null
}

/**
 * Before inserting something at the selection on a transaction being built (a command, or
 * an insert made in the same step): if a kept block is node-selected, the insert would
 * REPLACE it — step into a paragraph right below it first.
 */
export function stepOffSelectedAtom(tr: Transaction): Transaction {
  const pos = selectedAtomPos(tr.selection)
  return pos === null ? tr : caretBesideBlock(tr, pos, 'after', '', true)
}

/**
 * The same for an insert from outside ProseMirror's own input (an image read from a pasted
 * or dropped file, a snippet or a section link from the toolbar). True if it moved.
 */
export function leaveSelectedAtom(editor: Editor): boolean {
  if (editor.isDestroyed || selectedAtomPos(editor.state.selection) === null) return false
  editor.view.dispatch(stepOffSelectedAtom(editor.state.tr))
  return true
}

/**
 * Enter (or Shift+Enter) on the selected block: a new line BELOW it — an empty paragraph
 * right after it (the one already there if it is empty) with the caret in it. As the
 * guard's paragraph below, it starts an undo group of its own that the text typed next
 * joins. Always handled while the block is selected: the editor's own Enter would put the
 * paragraph ABOVE a block that starts the note (when more follows it), and its Shift+Enter
 * would replace it with a line break.
 */
export function newLineBelowAtom(editor: Editor, name: string): boolean {
  const pos = selectedAtomPos(editor.state.selection, name)
  if (pos === null) return false
  if (!editor.isEditable) return true
  return editor.commands.command(({ tr }) => {
    closeHistory(caretBesideBlock(tr, pos, 'after', '', true)).scrollIntoView()
    return true
  })
}

/**
 * Plugin props that keep a selected block of type `name` from being replaced by typing,
 * pasting or composing.
 *
 * The guard makes the paragraph below (or takes an empty one already there) and moves the
 * SELECTION into it on the DOM events that are certain to insert something — and lets
 * the input go on from there. It must not wait for handleTextInput: TipTap's input-rules
 * plugin is always first in that chain, and with a node selection it reads the text of
 * the blocks ABOVE as "text before the caret" — a key completing a rule (`*` after
 * "see *note", `#` + space…) replaced that range and the block with it. Once the caret
 * is in a paragraph of its own, rules see only that paragraph.
 *
 * There is nothing temporary about the paragraph: making it is an ordinary edit — a root
 * transaction that changes the document (TipTap emits `update`, so what is saved is
 * always what the editor shows) and that is in the undo history, as the start of a group
 * of its own which the input that follows joins: one Ctrl+Z takes back the text and the
 * paragraph together. Nothing removes it later (no timers, no appended transactions).
 */
export function keepSelectedAtomProps(name: string): NonNullable<PluginSpec<unknown>['props']> {
  const moveBelow = (view: EditorView): boolean => {
    const pos = selectedAtomPos(view.state.selection, name)
    if (pos === null || !view.editable) return false
    view.dispatch(closeHistory(caretBesideBlock(view.state.tr, pos, 'after', '', true)))
    return true
  }
  return {
    // ProseMirror only calls this for a keypress it is going to act on (a charCode,
    // no Ctrl without Alt, no Cmd on macOS — editHandlers.keypress), and with a node
    // selection it then WRITES the character itself unless it is a line break. Same
    // condition here, so the paragraph is made exactly when a character follows —
    // with Alt as well: Option+key on macOS and AltGr elsewhere type [ ] { } # @ | ~.
    handleKeyPress: (view, event) => {
      if (/[\r\n]/.test(String.fromCharCode(event.charCode))) return false
      moveBelow(view)
      return false
    },
    // Text that arrives with no such event (it only runs when no input rule fired).
    handleTextInput: (view, _from, _to, text) => {
      const pos = selectedAtomPos(view.state.selection, name)
      if (pos === null || !view.editable) return false
      view.dispatch(caretBesideBlock(view.state.tr, pos, 'after', text).scrollIntoView())
      return true
    },
    handleDOMEvents: {
      // Before the editor's own paste / IME handling, which then act on the caret in
      // the new paragraph instead of on the selected node. A paste only when it
      // carries text or HTML (an empty one touches nothing); pasted or dropped FILES
      // (images) are inserted by Editor.tsx after reading them, which steps off the
      // selected block itself at that moment (leaveSelectedAtom).
      paste: (view, event) => {
        const data = (event as ClipboardEvent).clipboardData
        if (data && (data.getData('text/plain') || data.getData('text/html'))) moveBelow(view)
        return false
      },
      // A composition that is then cancelled leaves the (empty) paragraph: an
      // ordinary edit, undoable.
      compositionstart: (view) => { moveBelow(view); return false },
    },
  }
}
