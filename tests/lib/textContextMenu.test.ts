// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import { TextSelection } from '@tiptap/pm/state'
import { undo } from '@tiptap/pm/history'
import {
  bestSuggestion, isTextField, pointInRects, spellingDistance, suggestionOf, textMenuGroups,
} from '../../src/lib/textContextMenu'
import { misspellingRange, replaceMisspelling, runTextCommand, spellingFits, textMenuContext } from '../../src/lib/textCommands'
import { copy, destroyEditor, makeEditor, markdown, selectCells } from '../helpers/tableEditor'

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

describe('textMenuGroups — spelling', () => {
  const editor = { kind: 'editor', editable: true, hasSelection: true, hasContent: true } as const

  it('puts the likeliest suggestion and "ignore" first', () => {
    // The checker's order with es+en: its first is not the fix.
    const spelling = { word: 'escrtio', suggestions: ['secretion', 'escrito', 'section', 'escrow', 'excretion'] }
    const groups = textMenuGroups({ ...editor, spelling })
    expect(groups[0]).toEqual(['suggest', 'ignoreWord'])
    expect(groups.slice(1)).toEqual([['cut', 'copy', 'paste'], ['selectAll']])
    expect(suggestionOf('suggest', spelling)).toBe('escrito')
    expect(suggestionOf('copy', spelling)).toBeNull()
  })

  it('offers to ignore the word without suggestions, and nothing on correct or read-only text', () => {
    expect(textMenuGroups({ ...editor, spelling: { word: 'zxq', suggestions: [] } })[0]).toEqual(['ignoreWord'])
    expect(textMenuGroups({ ...editor, spelling: { word: '', suggestions: [] } })[0]).toEqual(['cut', 'copy', 'paste'])
    expect(textMenuGroups({ ...editor, editable: false, spelling: { word: 'zxq', suggestions: ['a'] } })).toEqual([['copy']])
  })
})

describe('misspellingRange / replaceMisspelling', () => {
  afterEach(() => destroyEditor())

  it('replaces the selected word, keeping its marks, as one undo step', () => {
    const ed = makeEditor('Un texto **escrtio** aquí.')
    const at = ed.state.doc.textContent.indexOf('escrtio') + 1
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at, at + 7)))
    expect(replaceMisspelling(ed, 'escrtio', 'escrito', null)).toBe(true)
    expect(markdown(ed)).toBe('Un texto **escrito** aquí.')
    undo(ed.state, ed.view.dispatch)
    expect(markdown(ed)).toBe('Un texto **escrtio** aquí.')
  })

  it('finds the whole word nearest the point clicked when the selection moved', () => {
    const ed = makeEditor('helo world, helo again, hellothere')
    const second = ed.state.doc.textContent.indexOf('helo again') + 1
    expect(misspellingRange(ed.state, 'helo', second + 2)).toEqual({ from: second, to: second + 4 })
    expect(misspellingRange(ed.state, 'helo', 2)).toEqual({ from: 1, to: 5 })
    expect(misspellingRange(ed.state, 'nope', 2)).toBeNull()
    expect(replaceMisspelling(ed, 'helo', 'hello', second)).toBe(true)
    expect(markdown(ed)).toBe('helo world, hello again, hellothere')
  })

  it('tells whether an answer of main is about the word selected', () => {
    const ed = makeEditor('helo world, wrold')
    const at = ed.state.doc.textContent.indexOf('wrold') + 1
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at, at + 5)))
    const ctx = textMenuContext(ed.view.dom, -1, -1)!
    expect(spellingFits(ctx, 'wrold')).toBe(true)
    expect(spellingFits(ctx, 'helo')).toBe(false)
    expect(spellingFits(ctx, '')).toBe(false)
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

describe('editor clipboard commands from the context menu', () => {
  function copyAllFromMenu(ed: Editor): DataTransfer {
    const clipboardData = new DataTransfer()
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => ed.view.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true })),
    })
    // The clipboard event must bubble to the window, as it does from a mounted editor.
    document.body.append(ed.options.element)
    try {
      runTextCommand(textMenuContext(ed.view.dom, 0, 0)!, 'copyAll')
    } finally {
      Reflect.deleteProperty(document, 'execCommand')
      ed.options.element.remove()
    }
    return clipboardData
  }

  afterEach(() => {
    destroyEditor()
    vi.unstubAllGlobals()
  })

  it.each(['copy', 'cut'] as const)('uses the editor clipboard event for %s', (command) => {
    const ed = makeEditor('', { html: '<p>First</p><p></p><p><strong>Second</strong></p>' })
    ed.commands.selectAll()
    const editCommand = vi.fn((action: 'copy' | 'cut') => copy(ed, action))
    vi.stubGlobal('noteflow', { editCommand })

    runTextCommand(textMenuContext(ed.view.dom, 0, 0)!, command)

    expect(editCommand).toHaveBeenCalledWith(command)
    expect(editCommand.mock.results[0]?.value.text).toBe('First\n\nSecond')
    expect(editCommand.mock.results[0]?.value.html).toContain('<strong>Second</strong>')
  })

  it.each(['text', 'cells'] as const)('copies all text and rich HTML with an active %s selection', (kind) => {
    const ed = makeEditor('First\n\n\n\n**Second**\n\n| A | B |\n| --- | --- |\n| a | b |')
    if (kind === 'text') ed.commands.setTextSelection({ from: 1, to: 4 })
    else selectCells(ed, [1, 0], [1, 1])
    const selection = ed.state.selection
    const clipboardData = copyAllFromMenu(ed)

    expect(clipboardData.getData('text/plain')).toBe('First\n\nSecond\nA\nB\na\nb')
    expect(clipboardData.getData('text/html')).toContain('<strong>Second</strong>')
    expect(clipboardData.getData('text/html')).toContain('<table')
    expect(ed.state.selection.eq(selection)).toBe(true)
  })

  it('adds no blank lines for list containers when copying all from a caret', () => {
    const ed = makeEditor('- First\n- Second')
    expect(ed.state.selection.empty).toBe(true)

    const clipboardData = copyAllFromMenu(ed)

    expect(clipboardData.getData('text/plain')).toBe('First\nSecond')
    expect(clipboardData.getData('text/html')).toContain('<li><p>First</p></li>')
  })
})

describe('bestSuggestion', () => {
  it('takes the nearest: a swap counts one, a missing accent little, a split more', () => {
    expect(bestSuggestion('escrtio', ['secretion', 'escrito', 'section'])).toBe('escrito')
    expect(bestSuggestion('hosue', ['hose', 'house', 'horse'])).toBe('house')
    expect(bestSuggestion('tanbien', ['tan bien', 'también', 'tambor'])).toBe('también')
    expect(spellingDistance('tambien', 'también')).toBeLessThan(1)
    expect(spellingDistance('Escrtio', 'escrito')).toBe(1)
  })

  it("keeps the checker's order in a tie, and the word's capitals", () => {
    expect(bestSuggestion('cas', ['caso', 'casa'])).toBe('caso')
    expect(bestSuggestion('Escrtio', ['secretion', 'escrito'])).toBe('Escrito')
    expect(bestSuggestion('ESCRTIO', ['escrito'])).toBe('ESCRITO')
    expect(bestSuggestion('githb', ['GitHub'])).toBe('GitHub')
    expect(bestSuggestion('zxq', [])).toBeNull()
  })
})
