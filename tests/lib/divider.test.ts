// @vitest-environment happy-dom
//
// The divider (`---`, components/Editor/Divider.ts): a selected one is never replaced by
// what is typed, pasted or inserted, a line can always be made below it, and none of it
// touches the round-trip. On the editor's real schema, driving ProseMirror's own handlers.

import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import History from '@tiptap/extension-history'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { schemaExtensions } from '../../src/components/Editor/editorExtensions'
import { leaveSelectedAtom } from '../../src/components/Editor/selectedAtom'
import { insertSnippet } from '../../src/components/Editor/snippetCommands'
import { htmlFromMarkdown, htmlToMarkdown } from '../../src/lib/markdownHtml'

let editor: Editor | null = null
afterEach(() => { editor?.destroy(); editor = null })

const md = (e: Editor) => htmlToMarkdown(e.getHTML())
function open(markdown: string, plain = false): Editor {
  editor?.destroy()
  return (editor = new Editor({
    element: document.createElement('div'),
    extensions: [...schemaExtensions({ plain }), History],
    content: htmlFromMarkdown(markdown, { plain }),
  }))
}
const dividers = (e: Editor) => { const all: number[] = []; e.state.doc.forEach((n, pos) => { if (n.type.name === 'horizontalRule') all.push(pos) }); return all }
const select = (e: Editor, nth = 0) => e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, dividers(e)[nth])))
/** A key as it arrives: ProseMirror's own keypress listener, then the browser's insert if it was left alone. */
const type = (e: Editor, text: string) => {
  for (const ch of text) {
    const event = new KeyboardEvent('keypress', { key: ch, bubbles: true, cancelable: true })
    Object.defineProperty(event, 'charCode', { value: ch.charCodeAt(0) })
    e.view.dom.dispatchEvent(event)
    if (event.defaultPrevented) continue
    const { from, to } = e.state.selection
    if (!e.view.someProp('handleTextInput', (f) => f(e.view, from, to, ch))) e.view.dispatch(e.state.tr.insertText(ch, from, to))
  }
}
const press = (e: Editor, init: KeyboardEventInit) =>
  !!e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', init)))

describe('typing with a divider selected', () => {
  it.each([
    ['ending the section', 'a\n\n---', 'a\n\n---\n\nhi'],
    ['before text', 'a\n\n---\n\nb', 'a\n\n---\n\nhi\n\nb'],
    ['before a list', '---\n\n- b', '---\n\nhi\n\n- b'],
    ['before another divider', '---\n\n---', '---\n\nhi\n\n---'],
    ['after text that starts an inline mark', 'see *note\n\n---', 'see *note\n\n---\n\nhi'],
  ])('%s: goes to a line below, the divider stays', (_name, before, after) => {
    const e = open(before)
    select(e)
    type(e, 'hi')
    expect(md(e)).toBe(after)
    expect(e.state.selection).toBeInstanceOf(TextSelection)
  })

  it('also in a linked note (plain Markdown)', () => {
    const e = open('a\n\n---\n\n- b', true)
    select(e)
    type(e, 'hi')
    expect(htmlToMarkdown(e.getHTML(), { plain: true })).toBe('a\n\n---\n\nhi\n\n- b')
  })

  it('one Ctrl+Z takes back the text and its line', () => {
    const e = open('a\n\n---\n\n- b')
    select(e)
    type(e, 'hi')
    e.commands.undo()
    expect(md(e)).toBe('a\n\n---\n\n- b')
  })
})

describe('keys and inserts on a selected divider', () => {
  it.each([
    ['Enter', { key: 'Enter' }],
    ['Shift+Enter', { key: 'Enter', shiftKey: true }],
    ['Ctrl+Enter', { key: 'Enter', ctrlKey: true }],
  ])('%s makes the line below, also when the divider starts the section', (_name, init) => {
    const e = open('---\n\nb')
    select(e)
    expect(press(e, init)).toBe(true)
    type(e, 'x')
    expect(md(e)).toBe('---\n\nx\n\nb')
  })

  it('Backspace removes it', () => {
    const e = open('a\n\n---\n\nb')
    select(e)
    press(e, { key: 'Backspace' })
    expect(md(e)).toBe('a\n\nb')
  })

  it('a snippet or an image goes below', () => {
    const e = open('a\n\n---\n\n- b')
    select(e)
    insertSnippet(e, 'snippet')
    expect(md(e)).toBe('a\n\n---\n\nsnippet\n\n- b')

    const e2 = open('a\n\n---')
    select(e2)
    expect(leaveSelectedAtom(e2)).toBe(true)
    e2.commands.setImage({ src: 'x.png' })
    expect(dividers(e2)).toHaveLength(1)
    expect(md(e2)).toContain('---\n\n![')
  })
})

describe('round-trip', () => {
  it.each(['---', 'a\n\n---', '---\n\na', 'a\n\n---\n\n---\n\n- b', '> a\n>\n> ---\n>\n> b', '---\n\n\n\nb'])('%j', (source) => {
    expect(md(open(source))).toBe(source)
  })
})
