// ── Which version of a copied image is pasted ────────────────────────────────
//
// "Copy image" puts the same image on the clipboard twice: an <img> in the HTML
// and the bitmap as a file. ProseMirror pastes the HTML and Editor.tsx the file,
// so both ask here which of them does. Decisions:
// `.agents/context/editor/tables.md` § "Pegar imágenes".

import { isProseMirrorHtml, isTablePicture } from './tablePaste'

/**
 * - `file`: only the image file (Editor.tsx); the HTML is ignored.
 * - `html`: only the HTML / text (ProseMirror); the file repeats it.
 * - `both`: the text is pasted, and the image after it (the HTML has no image to paste).
 */
export type ImagePaste = 'file' | 'html' | 'both'

/** An image source that still shows once pasted (not a `file:`, `cid:` or `blob:` of the app it came from). */
const PORTABLE_SRC = /^(https?:|data:image\/|\/\/)/i

/**
 * How to paste a clipboard that carries an image file next to `text` / `html`.
 * `embed`: an <img> with a data URI can be pasted as is — not in a linked note, whose images
 * live in files, nor in a code block, which takes no HTML.
 */
export function imagePasteSource(text: string, html: string, { embed = true } = {}): ImagePaste {
  // A copy from a NoteFlow editor, or Excel / Numbers cells with their picture.
  if (isProseMirrorHtml(html) || isTablePicture(text, html)) return 'html'
  if (!/<img[\s/]/i.test(html)) return 'both'
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('style, script, title').forEach((el) => el.remove())
  const srcs = Array.from(doc.querySelectorAll('img'), (img) => (img.getAttribute('src') ?? '').trim())
  if (!doc.body.textContent?.trim() && srcs.length === 1) {
    // The file is self-contained and a link may die. Embedded already: the HTML keeps the
    // original (the file is a re-encoded PNG) with its alt and width.
    return embed && /^data:image\//i.test(srcs[0]) ? 'html' : 'file'
  }
  return srcs.some((src) => PORTABLE_SRC.test(src)) ? 'html' : 'both'
}

/** {@link imagePasteSource} of a paste event's data, or null when it carries no image file. */
export function imagePasteOf(data: DataTransfer | null, opts?: { embed?: boolean }): ImagePaste | null {
  if (!data || !Array.from(data.items).some((i) => i.kind === 'file' && i.type.startsWith('image/'))) return null
  return imagePasteSource(data.getData('text/plain'), data.getData('text/html'), opts)
}
