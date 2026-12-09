// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { schemaExtensions } from '../../src/components/Editor/editorExtensions'
import { htmlFromMarkdown } from '../../src/lib/markdownHtml'
import { rawContentFromDisplay, rawSectionDisplayText, sectionTextForClipboard, wholeEditorTextForClipboard } from '../../src/lib/sectionClipboard'

const editors: Editor[] = []

function editorFor(markdown: string): Editor {
  const editor = new Editor({ extensions: schemaExtensions(), content: htmlFromMarkdown(markdown) })
  editors.push(editor)
  return editor
}

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy())
})

describe('section clipboard text', () => {
  it('copies visible markdown-mode blocks with one newline between them', () => {
    const editor = editorFor('# Heading\n\nFirst paragraph\n\nSecond paragraph')

    expect(sectionTextForClipboard(false, 'stale markdown source', editor)).toBe(
      'Heading\nFirst paragraph\nSecond paragraph',
    )
  })

  it('requests TipTap text with a single-newline block separator', () => {
    const getText = vi.fn(() => 'visible text')

    expect(sectionTextForClipboard(false, '', { getText })).toBe('visible text')
    expect(getText).toHaveBeenCalledWith({ blockSeparator: '\n' })
  })

  it('copies the text-mode view without leaking inline image data URIs', () => {
    const raw = [
      '# Source stays markdown',
      '',
      '![diagram](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA)',
      '',
      '![remote](https://example.com/image.png)',
    ].join('\n')

    const expected = [
      '# Source stays markdown',
      '',
      '![diagram]([image])',
      '',
      '![remote](https://example.com/image.png)',
    ].join('\n')

    expect(rawSectionDisplayText(raw)).toBe(expected)
    expect(sectionTextForClipboard(true, raw, undefined)).toBe(expected)
  })
})

describe('whole editor clipboard text', () => {
  it('keeps empty paragraphs at both edges and hard breaks within a paragraph', () => {
    const editor = editorFor('')
    editor.commands.setContent('<p></p><p></p><p>First<br>Second</p><p></p><p></p>')

    expect(wholeEditorTextForClipboard(editor.state.doc)).toBe('\n\nFirst\nSecond\n\n')
  })

  it('copies a kanban board and a drawing through their renderText methods once each', () => {
    const board = '<!-- kanban -->\n- Todo\n  - [ ] One card\n<!-- /kanban -->'
    const source = 'flowchart TD\n  A[Start] --> B[End]'
    const drawing = '<!-- drawing -->\n```mermaid\n' + source + '\n```\n<!-- /drawing -->'
    const editor = editorFor(`Before\n\n${board}\n\n${drawing}\n\nAfter`)

    expect(wholeEditorTextForClipboard(editor.state.doc)).toBe(`Before\n${board}\n${source}\nAfter`)
  })
})

describe('text-mode display back to content', () => {
  const a = 'data:image/png;base64,AAAA'
  const b = 'data:image/jpeg;base64,BBBB'

  it('gives each placeholder back its data URI, in order', () => {
    const content = `Intro\n\n![one](${a})\n\n![two](${b})`
    const display = rawSectionDisplayText(content)
    expect(display).toBe('Intro\n\n![one]([image])\n\n![two]([image])')
    expect(rawContentFromDisplay(content, display)).toBe(content)
    // Text typed around the images keeps them.
    expect(rawContentFromDisplay(content, `New ${display} end`)).toBe(`New ${content} end`)
  })

  it('keeps an extra placeholder typed by hand as written, and leaves other links alone', () => {
    const content = `![one](${a})`
    const display = `${rawSectionDisplayText(content)}\n![x]([image]) [link](https://example.com)`
    expect(rawContentFromDisplay(content, display)).toBe(`![one](${a})\n![x]([image]) [link](https://example.com)`)
  })

  it('is the identity for text without images', () => {
    expect(rawContentFromDisplay('plain', 'plain edited')).toBe('plain edited')
  })
})
