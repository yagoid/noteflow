import { Extension, getTextSerializersFromSchema, type Editor as TiptapEditor, type TextSerializer } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'

/**
 * Text-mode sections keep inline image data in their markdown, but the textarea
 * deliberately shows a compact placeholder instead of exposing the data URI.
 */
export function rawSectionDisplayText(content: string): string {
  return content.replace(/!\[([^\]]*)\]\(data:[^)]+\)/g, (_, alt) => `![${alt}]([image])`)
}

/**
 * The section content behind an edit of its text-mode display (rawSectionDisplayText): each
 * `![alt]([image])` placeholder gets back, in order, the data URI it stood for in `previous`.
 * A placeholder with no image left to stand for (typed by hand) stays as written.
 */
export function rawContentFromDisplay(previous: string, display: string): string {
  const sources: string[] = []
  previous.replace(/!\[[^\]]*\]\((data:[^)]+)\)/g, (_, src: string) => { sources.push(src); return '' })
  let index = 0
  return display.replace(/(!\[[^\]]*\])\(\[image\]\)/g, (_, prefix: string) => {
    const src = sources[index++]
    return src ? `${prefix}(${src})` : `${prefix}([image])`
  })
}

type TextEditor = Pick<TiptapEditor, 'state'>

// Every paragraph boundary is a line break in the editor. An empty paragraph
// already adds a blank line, so using two newlines per boundary doubles the spacing.
const BLOCK_SEPARATOR = '\n'

/**
 * The plain text of `doc` between `from` and `to`: one line per text block (paragraph,
 * heading, list item line, table cell) and custom nodes through their renderText.
 * TipTap's getTextBetween adds a separator for every block node, so lists, list items and
 * table rows would add blank lines of their own.
 */
export function editorTextForClipboard(doc: PMNode, from = 0, to = doc.content.size): string {
  const serializers: Record<string, TextSerializer | undefined> = getTextSerializersFromSchema(doc.type.schema)
  const range = { from, to }
  let text = ''
  let hasBlock = false
  doc.nodesBetween(from, to, (node, pos, parent, index) => {
    const serialize = serializers[node.type.name]
    // Text blocks count, but structural wrappers such as lists and list items don't add lines.
    if (node.isTextblock || (node.isBlock && serialize)) {
      if (hasBlock) text += BLOCK_SEPARATOR
      hasBlock = true
    }
    if (serialize && parent) {
      text += serialize({ node, pos, parent, index, range })
      return false
    }
    if (node.isText) text += node.text!.slice(Math.max(from, pos) - pos, to - pos)
  })
  return text
}

/** Copy the whole document, including empty paragraphs and custom node text. */
export function wholeEditorTextForClipboard(doc: PMNode): string {
  return editorTextForClipboard(doc)
}

/**
 * Plain text of a copied or cut selection (Ctrl+C, the context menu), the same lines as
 * «Copiar todo». Replaces TipTap's core clipboardTextSerializer, which the editor disables
 * (`enableCoreExtensions`). A CellSelection never gets here: TableClipboard (higher
 * priority) answers it with TSV first.
 */
export const ClipboardText = Extension.create({
  name: 'noteflowClipboardText',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('noteflowClipboardText'),
        props: {
          clipboardTextSerializer: (_slice, view) => {
            const { ranges } = view.state.selection
            const from = Math.min(...ranges.map((range) => range.$from.pos))
            const to = Math.max(...ranges.map((range) => range.$to.pos))
            return editorTextForClipboard(view.state.doc, from, to)
          },
        },
      }),
    ]
  },
})

/** The exact text shown by the active editor, ready for the system clipboard. */
export function sectionTextForClipboard(
  isRawMode: boolean,
  rawContent: string,
  editor: TextEditor | null | undefined,
): string {
  if (isRawMode) return rawSectionDisplayText(rawContent)
  return editor ? wholeEditorTextForClipboard(editor.state.doc) : ''
}
