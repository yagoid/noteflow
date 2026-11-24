import { Node } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { NodeSelection, Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import {
  drawingFromHtmlData,
  drawingHtmlDataFromElement,
  drawingHtmlDataToMarkdown,
  drawingText,
  drawingToHtml,
  type DrawingHtmlData,
} from '../../lib/drawing/drawingBlock'
import { DrawingBlockView } from './DrawingBlockView'
import { DRAWING_NODE_NAME, caretBesideDrawing, editDrawingAt, selectedDrawingPos } from './drawingCommands'
import { keepSelectedAtomProps, newLineBelowAtom } from './selectedAtom'

export { DRAWING_NODE_NAME }

// In-note drawing block (format + md↔html: lib/drawing/drawingBlock.ts). A block ATOM:
// the whole block lives in one JSON-safe attribute (`drawing`: kind, marker attributes
// and the fence content), which the React NodeView (DrawingBlockView.tsx) changes only
// through updateAttributes — every edit is one ordinary transaction (undo/redo, autosave).
//
// Lossless round-trip, like the kanban board: parseHTML reads the data-* attributes of
// htmlFromMarkdown's `div[data-type="drawing"]` (drawingHtmlDataFromElement) and
// renderHTML writes back exactly that HTML, which editor.getHTML() → htmlToMarkdown()
// saves. Without this node ProseMirror would drop the div, and with it the drawing.
/** Arrow out of a selected drawing at the edge of the document: a paragraph is made there. */
function leaveDrawing(editor: import('@tiptap/core').Editor, side: 'after' | 'before'): boolean {
  const pos = selectedDrawingPos(editor.state.selection)
  if (pos === null) return false
  const { doc } = editor.state
  const atEdge = side === 'after' ? pos + doc.nodeAt(pos)!.nodeSize >= doc.content.size : pos === 0
  if (!atEdge) return false
  // Through a command (its own transaction): also right when run inside another command.
  return editor.commands.command(({ tr }) => {
    caretBesideDrawing(tr, pos, side).scrollIntoView()
    return true
  })
}

/** Ctrl+End / Ctrl+Home when the document ends / starts with a drawing: the caret goes beyond it. */
function pastEdgeDrawing(editor: import('@tiptap/core').Editor, side: 'after' | 'before'): boolean {
  const { doc } = editor.state
  const edge = side === 'after' ? doc.lastChild : doc.firstChild
  if (!edge || edge.type.name !== DRAWING_NODE_NAME) return false
  const pos = side === 'after' ? doc.content.size - edge.nodeSize : 0
  return editor.commands.command(({ tr }) => {
    caretBesideDrawing(tr, pos, side).scrollIntoView()
    return true
  })
}

/** A drop (drag and drop inside the editor) that leaves the document exactly as it was. */
export function isNoopDrop(tr: Transaction, doc: PMNode): boolean {
  return tr.getMeta('uiEvent') === 'drop' && tr.docChanged && tr.doc.eq(doc)
}

export const DrawingBlock = Node.create({
  name: DRAWING_NODE_NAME,
  // Top level only, as boards (see editorExtensions.ts → TopLevelDocument).
  group: 'topBlock',
  atom: true,
  selectable: true,
  draggable: false,

  // The section this editor shows (set by Editor.tsx): a drawing session writes to it by
  // identity when its node view is gone (see stores/drawingEditorStore.ts).
  addStorage() {
    return { target: null as { noteId: string; sectionId: string | null } | null }
  },

  addAttributes() {
    return {
      drawing: {
        default: { kind: 'mermaid', attrs: '', body: '' } satisfies DrawingHtmlData,
        parseHTML: (el) => drawingHtmlDataFromElement(el),
        // Rendered as a whole by renderHTML below.
        renderHTML: () => ({}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="drawing"]' }]
  },

  renderHTML({ node }) {
    const data = node.attrs.drawing as DrawingHtmlData
    const block = drawingFromHtmlData(data)
    const el = document.createElement('div')
    if (block) {
      const template = document.createElement('template')
      template.innerHTML = drawingToHtml(block)
      return template.content.firstElementChild as HTMLElement
    }
    // A body that doesn't parse (never from our own HTML): keep the data as it is.
    el.setAttribute('data-type', 'drawing')
    el.setAttribute('data-kind', data.kind)
    el.setAttribute('data-attrs', data.attrs)
    el.setAttribute('data-body', data.body)
    return el
  },

  // Plain-text form (clipboard text/plain, editor.getText()): what the drawing says.
  renderText({ node }) {
    const data = node.attrs.drawing as DrawingHtmlData
    const block = drawingFromHtmlData(data)
    return block ? drawingText(block) : drawingHtmlDataToMarkdown(data)
  },

  addKeyboardShortcuts() {
    return {
      // Enter on the selected drawing starts a line below it, as on any text: a note that
      // opens with the drawing selected (it is its first block) can be written right away.
      // Ctrl/Cmd+Enter opens it (as do a double click and its Edit button); Backspace /
      // Delete remove it, as any atom.
      Enter: ({ editor }) => newLineBelowAtom(editor, DRAWING_NODE_NAME),
      'Shift-Enter': ({ editor }) => newLineBelowAtom(editor, DRAWING_NODE_NAME),
      'Mod-Enter': ({ editor }) => {
        const { selection } = editor.state
        if (!(selection instanceof NodeSelection) || selection.node.type.name !== DRAWING_NODE_NAME) return false
        // Handled even if there is nothing to open: the editor's own Mod-Enter (a line
        // break) would replace the selected drawing.
        editDrawingAt(editor, selection.from)
        return true
      },
      // At the edge of the document there is no block to move the caret to: the arrows
      // make one (elsewhere they move as usual).
      ArrowDown: ({ editor }) => leaveDrawing(editor, 'after'),
      ArrowRight: ({ editor }) => leaveDrawing(editor, 'after'),
      ArrowUp: ({ editor }) => leaveDrawing(editor, 'before'),
      ArrowLeft: ({ editor }) => leaveDrawing(editor, 'before'),
      // Ctrl+End / Ctrl+Home go to the last / first TEXT position, which is above a drawing
      // that ends the document (below one that starts it): go past the drawing instead.
      'Mod-End': ({ editor }) => pastEdgeDrawing(editor, 'after'),
      'Mod-Home': ({ editor }) => pastEdgeDrawing(editor, 'before'),
    }
  },

  // A selected drawing is never REPLACED by what is typed, pasted or composed: only
  // Backspace / Delete remove it (the guard is selectedAtom.ts, shared with the divider).
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('drawingBlockGuard'),
        // A selected drawing can be dragged elsewhere (ProseMirror makes a node selection
        // draggable). Dropped back where it was, its move (delete + insert) changes nothing
        // but was still an undo step: such a drop is discarded (isNoopDrop).
        filterTransaction: (tr, state) => !isNoopDrop(tr, state.doc),
        props: keepSelectedAtomProps(DRAWING_NODE_NAME),
      }),
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(DrawingBlockView, {
      // The node view's own controls (edit button, resize handle) keep their events;
      // everywhere else ProseMirror handles them (a click selects the node).
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null
        return !!target?.closest?.('[data-drawing-interactive]')
      },
      ignoreMutation: () => true,
    })
  },
})
