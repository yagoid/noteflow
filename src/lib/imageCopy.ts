// ── Copying an image out of the editor ───────────────────────────────────────
//
// ProseMirror copies a selected image as HTML only (an <img> with its data URI):
// NoteFlow pastes it back, but WhatsApp, Word, Paint… want the bitmap. When the
// selection is just one image, ImageCopy.ts also puts the picture on the
// clipboard. Pure: which image a selection copies. Decisions:
// `.agents/context/editor/tables.md` § "Copiar una imagen del editor".

import type { EditorState } from '@tiptap/pm/state'

/**
 * Position of the image a copy of the selection would carry, when that image is
 * all it carries: one image node, no other leaf (a drawing, a divider…) and no
 * text but whitespace. Null otherwise — the copy stays ProseMirror's alone.
 */
export function copiedImagePos(state: EditorState): number | null {
  const { from, to, empty } = state.selection
  if (empty || state.doc.textBetween(from, to, ' ').trim()) return null
  let image: number | null = null
  let other = false
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (other) return false
    if (node.type.name === 'image') {
      if (image !== null) other = true
      else image = pos
      return false
    }
    if (node.isLeaf && !node.isText) other = true
    return !other
  })
  return other ? null : image
}
