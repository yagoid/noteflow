import HorizontalRule from '@tiptap/extension-horizontal-rule'
import { NodeSelection, Plugin, PluginKey, Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { HORIZONTAL_RULE_NODE_NAME, keepSelectedAtomProps, newLineBelowAtom } from './selectedAtom'

/** The two top-level blocks `y` falls between, or null on a block or past the first / last one. */
function gapAt(view: EditorView, y: number): { above: number; below: number; top: number; bottom: number } | null {
  let above = -1
  let top = 0
  let gap: { above: number; below: number; top: number; bottom: number } | null = null
  let done = false
  view.state.doc.forEach((_node, pos) => {
    if (done) return
    const dom = view.nodeDOM(pos)
    if (!(dom instanceof HTMLElement)) return
    const box = dom.getBoundingClientRect()
    if (box.bottom <= y) {
      above = pos
      top = box.bottom
      return
    }
    done = true
    if (box.top >= y && above >= 0) gap = { above, below: pos, top, bottom: box.top }
  })
  return gap
}

/**
 * A plain click in the empty band above or below a divider (its margins, which are wide).
 * Left to the browser the caret went to the block BELOW from either side, and nothing could
 * be put between a divider and what follows it when that isn't a paragraph:
 * - above the divider, after text or a list: the caret at the end of it;
 * - between two dividers, or just below a divider followed by anything but a paragraph (a
 *   list, a table, a heading…; only the half of the band next to the divider): the divider
 *   is selected, so Enter or typing writes right below it. The click itself inserts nothing.
 * A paragraph below keeps the browser's caret; past the first / last block it is
 * BlockEdges' click.
 */
function clickBesideDivider(view: EditorView, event: MouseEvent): boolean {
  if (!view.editable || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false
  if (event.target !== view.dom) return false
  const gap = gapAt(view, event.clientY)
  if (!gap) return false
  const { doc } = view.state
  const above = doc.nodeAt(gap.above)!
  const below = doc.nodeAt(gap.below)!
  const isDivider = (node: typeof above) => node.type.name === HORIZONTAL_RULE_NODE_NAME
  let selection: Selection
  if (isDivider(above)) {
    if (below.type.name === 'paragraph') return false
    if (!isDivider(below) && event.clientY - gap.top > gap.bottom - event.clientY) return false
    selection = NodeSelection.create(doc, gap.above)
  } else if (isDivider(below) && !above.isAtom && above.type.spec.tableRole !== 'table') {
    selection = Selection.near(doc.resolve(gap.below), -1)
  } else {
    return false
  }
  view.dispatch(view.state.tr.setSelection(selection))
  view.focus()
  return true
}

/**
 * The divider (`---`). A selected one is never replaced by what is typed or pasted, and a
 * line can always be made below it (selectedAtom.ts). Schema, command and input rules are
 * TipTap's.
 */
export const Divider = HorizontalRule.extend({
  // Above the default 100: HardBreak's Mod-Enter / Shift-Enter would replace the selected divider.
  priority: 110,

  addKeyboardShortcuts() {
    const below = () => newLineBelowAtom(this.editor, this.name)
    return { Enter: below, 'Shift-Enter': below, 'Mod-Enter': below }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('dividerGuard'),
        props: {
          ...keepSelectedAtomProps(this.name),
          handleClick: (view, _pos, event) => clickBesideDivider(view, event),
        },
      }),
    ]
  },
})
