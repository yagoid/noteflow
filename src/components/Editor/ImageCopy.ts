import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { copiedImagePos } from '../../lib/imageCopy'
import { isEditorWidgetTarget } from '../../lib/editorFocus'

// ── Copy / cut of a selected image: the bitmap as well ───────────────────────
//
// ProseMirror's own copy only writes HTML and text, which other apps (WhatsApp,
// Word, Paint…) don't paste as a picture. With the selection on one image
// (lib/imageCopy.ts), this lets ProseMirror copy as usual and then writes the
// same HTML and text again, plus the image as PNG, through the async Clipboard
// API: it goes down the same renderer → clipboard pipe as the copy event's
// write, after it, so it replaces it instead of racing it. The HTML keeps
// `data-pm-slice`, so pasting in NoteFlow still takes the node (with its width
// and alt), not the PNG (lib/imagePaste.ts). Any failure leaves ProseMirror's
// copy in place: an image that can't be read (not loaded, or a linked note's /
// web image, which taints the canvas) — the right-click "Copy image" still
// copies those.

/** The image's pixels as PNG, drawn now (a cut removes the <img> right after). */
function pngOf(img: HTMLImageElement): Promise<Blob> | null {
  if (!img.complete || !img.naturalWidth || !img.naturalHeight) return null
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(img, 0, 0)
  // Throws on a tainted canvas (an image of another origin), before any encoding.
  ctx.getImageData(0, 0, 1, 1)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no PNG'))), 'image/png')
  })
}

function copyImageToo(view: EditorView, event: Event): boolean {
  if (isEditorWidgetTarget(event.target) || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false
  const pos = copiedImagePos(view.state)
  if (pos === null) return false
  const dom = view.nodeDOM(pos)
  const img = dom instanceof HTMLImageElement ? dom : (dom as HTMLElement | null)?.querySelector?.('img')
  if (!img) return false
  let png: Promise<Blob> | null
  try {
    png = pngOf(img)
  } catch {
    return false
  }
  if (!png) return false
  const { dom: html, text } = view.serializeForClipboard(view.state.selection.content())
  void navigator.clipboard.write([new ClipboardItem({
    'text/html': new Blob([html.innerHTML], { type: 'text/html' }),
    'text/plain': new Blob([text], { type: 'text/plain' }),
    'image/png': png,
  })]).catch(() => undefined)
  return false
}

export const ImageCopy = Extension.create({
  name: 'imageCopy',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('imageCopy'),
        // Before ProseMirror's own handler, which still runs (false) and writes first.
        props: { handleDOMEvents: { copy: copyImageToo, cut: copyImageToo } },
      }),
    ]
  },
})
