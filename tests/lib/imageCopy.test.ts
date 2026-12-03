// @vitest-environment happy-dom
//
// Which selection copies an image as a picture too (lib/imageCopy.ts), on the editor's real schema.

import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { AllSelection, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { schemaExtensions } from '../../src/components/Editor/editorExtensions'
import { copiedImagePos } from '../../src/lib/imageCopy'
import { htmlFromMarkdown } from '../../src/lib/markdownHtml'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

let editor: Editor | null = null
afterEach(() => { editor?.destroy(); editor = null })

function open(markdown: string): Editor {
  editor?.destroy()
  return (editor = new Editor({
    element: document.createElement('div'),
    extensions: schemaExtensions({}),
    content: htmlFromMarkdown(markdown, {}),
  }))
}
const images = (e: Editor) => {
  const all: number[] = []
  e.state.doc.descendants((n, pos) => { if (n.type.name === 'image') all.push(pos) })
  return all
}
const selectText = (e: Editor, from: number, to: number) => e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, to)))

describe('copiedImagePos', () => {
  it('is the image of a node selection on it', () => {
    const e = open(`Before\n\n![pic](${PNG})\n\nAfter`)
    const [pos] = images(e)
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, pos)))
    expect(copiedImagePos(e.state)).toBe(pos)
  })

  it('is the image of a text selection that holds only it', () => {
    const e = open(`Before\n\n![pic](${PNG})\n\nAfter`)
    const [pos] = images(e)
    // From the end of "Before" to the start of "After": empty paragraph edges around the image.
    selectText(e, pos - 1, pos + 2)
    expect(copiedImagePos(e.state)).toBe(pos)
  })

  it('is the image when the whole note is just it', () => {
    const e = open(`![pic](${PNG})`)
    e.view.dispatch(e.state.tr.setSelection(new AllSelection(e.state.doc)))
    expect(copiedImagePos(e.state)).toBe(images(e)[0])
  })

  it('is null with text, a second image or no image', () => {
    const e = open(`Hi ![pic](${PNG}) there\n\n![b](${PNG})`)
    const [first, second] = images(e)
    selectText(e, first - 2, first + 1)
    expect(copiedImagePos(e.state)).toBeNull()
    selectText(e, first, second + 1)
    expect(copiedImagePos(e.state)).toBeNull()
    selectText(e, 1, 3)
    expect(copiedImagePos(e.state)).toBeNull()
    selectText(e, 2, 2)
    expect(copiedImagePos(e.state)).toBeNull()
  })

  it('is null when another block comes with the image', () => {
    const e = open(`![pic](${PNG})\n\n---\n\nEnd`)
    const [pos] = images(e)
    let hr = -1
    e.state.doc.forEach((n, p) => { if (n.type.name === 'horizontalRule') hr = p })
    selectText(e, pos, hr + 2)
    expect(copiedImagePos(e.state)).toBeNull()
  })
})
