// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import { isTextField, pointInRects, textMenuGroups } from '../../src/lib/textContextMenu'
import { runTextCommand, textMenuContext } from '../../src/lib/textCommands'

describe('textMenuGroups', () => {
  const editor = { kind: 'editor', editable: true, hasSelection: false, hasContent: true } as const

  it('offers cut and copy with a selection, "copy all" without one', () => {
    expect(textMenuGroups({ ...editor, hasSelection: true })).toEqual([['cut', 'copy', 'paste'], ['selectAll']])
    expect(textMenuGroups(editor)).toEqual([['paste', 'copyAll'], ['selectAll']])
    expect(textMenuGroups({ ...editor, hasContent: false })).toEqual([['paste']])
  })

  it('adds the link and the image under the pointer', () => {
    expect(textMenuGroups({ ...editor, link: true, image: true })).toEqual([
      ['paste', 'copyAll'], ['copyLink', 'copyImage'], ['selectAll'],
    ])
  })

  it('never edits read-only text', () => {
    expect(textMenuGroups({ ...editor, editable: false })).toEqual([['copyAll']])
    expect(textMenuGroups({ ...editor, editable: false, hasSelection: true })).toEqual([['copy']])
    expect(textMenuGroups({ kind: 'field', editable: false, hasSelection: true, hasContent: true })).toEqual([['copy'], ['selectAll']])
    expect(textMenuGroups({ kind: 'text', editable: false, hasSelection: true, hasContent: false })).toEqual([['copy']])
    expect(textMenuGroups({ kind: 'text', editable: false, hasSelection: false, hasContent: false })).toEqual([])
  })

  it('never copies a password', () => {
    const field = { kind: 'field', editable: true, hasContent: true, secret: true } as const
    expect(textMenuGroups({ ...field, hasSelection: true })).toEqual([['paste'], ['selectAll']])
    expect(textMenuGroups({ ...field, hasSelection: false })).toEqual([['paste'], ['selectAll']])
  })
})

describe('isTextField / pointInRects', () => {
  it('takes only fields with text', () => {
    expect(isTextField({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isTextField({ tagName: 'input', type: 'password' })).toBe(true)
    expect(isTextField({ tagName: 'INPUT', type: 'checkbox' })).toBe(false)
    expect(isTextField({ tagName: 'INPUT', type: 'text', disabled: true })).toBe(false)
    expect(isTextField({ tagName: 'DIV' })).toBe(false)
  })

  it('knows whether a point is on a selection', () => {
    const rects = [{ left: 0, top: 0, right: 10, bottom: 10 }, { left: 0, top: 10, right: 4, bottom: 20 }]
    expect(pointInRects(3, 15, rects)).toBe(true)
    expect(pointInRects(8, 15, rects)).toBe(false)
  })
})

describe('textMenuContext', () => {
  let root: HTMLElement
  beforeEach(() => { root = document.body.appendChild(document.createElement('div')) })
  afterEach(() => { root.remove(); vi.unstubAllGlobals() })

  it('acts on a field, also inside an editor widget', () => {
    root.innerHTML = '<div class="ProseMirror"><div data-kanban-interactive><textarea>card</textarea><b>x</b></div></div>'
    const field = root.querySelector('textarea')!
    field.setSelectionRange(0, 0)
    expect(textMenuContext(field, 0, 0)).toMatchObject({ owner: { kind: 'field' }, target: { hasSelection: false, hasContent: true } })
    field.setSelectionRange(0, 2)
    expect(textMenuContext(field, 0, 0)?.target.hasSelection).toBe(true)
    expect(textMenuContext(root.querySelector('b')!, 0, 0)).toBeNull()
  })

  it('leaves the drawing canvas and plain UI alone', () => {
    root.innerHTML = '<div class="excalidraw"><textarea>t</textarea></div><button>Save</button>'
    expect(textMenuContext(root.querySelector('textarea')!, 0, 0)).toBeNull()
    expect(textMenuContext(root.querySelector('button')!, 0, 0)).toBeNull()
  })

  it('tells the live editor from the static HTML of a chat answer', () => {
    root.innerHTML = '<div class="chat-md"><div class="ProseMirror"><p>hi <a href="https://x.test">l</a></p></div></div>'
    expect(textMenuContext(root.querySelector('a')!, 0, 0)).toMatchObject({ owner: { kind: 'text' }, link: 'https://x.test' })
    const el = root.appendChild(document.createElement('div'))
    const editor = new Editor({ element: el, extensions: [Document, Paragraph, Text], content: '<p>hello</p>' })
    expect(textMenuContext(el.querySelector('p')!, 0, 0)).toMatchObject({ owner: { kind: 'editor' }, target: { editable: true, hasContent: true } })
    editor.setEditable(false)
    expect(textMenuContext(el.querySelector('p')!, 0, 0)?.target.editable).toBe(false)
    editor.destroy()
  })

  it('pastes through the editing command of main, with the focus in the field', () => {
    const editCommand = vi.fn()
    Object.assign(window, { noteflow: { editCommand } })
    root.innerHTML = '<input value="a"><button>b</button>'
    const field = root.querySelector('input')!
    const ctx = textMenuContext(field, 0, 0)!
    root.querySelector('button')!.focus()
    runTextCommand(ctx, 'paste')
    expect(editCommand).toHaveBeenCalledWith('paste')
    expect(document.activeElement).toBe(field)
    field.remove()
    runTextCommand(ctx, 'cut')
    expect(editCommand).toHaveBeenCalledTimes(1)
  })
})
