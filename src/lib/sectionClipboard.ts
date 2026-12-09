import { getTextSerializersFromSchema, type Editor as TiptapEditor, type TextSerializer } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'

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

type TextEditor = Pick<TiptapEditor, 'getText'>

// Every paragraph boundary is a line break in the editor. An empty paragraph
// already adds a blank line, so using two newlines per boundary doubles the spacing.
export const editorClipboardTextOptions = { blockSeparator: '\n' }

/** Copy the whole document, including empty paragraphs and custom node text. */
export function wholeEditorTextForClipboard(doc: PMNode): string {
  const serializers: Record<string, TextSerializer | undefined> = getTextSerializersFromSchema(doc.type.schema)
  const range = { from: 0, to: doc.content.size }
  let text = ''
  let hasBlock = false
  doc.descendants((node, pos, parent, index) => {
    const serialize = serializers[node.type.name]
    // Text blocks count, but structural wrappers such as lists and list items don't add lines.
    if (node.isTextblock || (node.isBlock && serialize)) {
      if (hasBlock) text += editorClipboardTextOptions.blockSeparator
      hasBlock = true
    }
    if (serialize && parent) {
      text += serialize({ node, pos, parent, index, range })
      return false
    }
    if (node.isText) text += node.text
  })
  return text
}

/** The exact text shown by the active editor, ready for the system clipboard. */
export function sectionTextForClipboard(
  isRawMode: boolean,
  rawContent: string,
  editor: TextEditor | null | undefined,
): string {
  if (isRawMode) return rawSectionDisplayText(rawContent)
  return editor?.getText(editorClipboardTextOptions) ?? ''
}
