// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, Fragment } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { CellSelection } from '@tiptap/pm/tables'
import { TableContextMenu } from '../../src/components/Editor/TableContextMenu'
import { TextContextMenu } from '../../src/components/TextContextMenu'
import { schemaExtensions } from '../../src/components/Editor/editorExtensions'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

type Answer = { word: string; suggestions: string[]; x: number; y: number }

let root: Root
let editor: Editor
const answers = new Set<(a: Answer) => void>()
const spellcheckAddWord = vi.fn()

/** The position of `text` in the document. */
function posOf(text: string): number {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    const i = node.isText ? node.text!.indexOf(text) : -1
    if (i >= 0 && at < 0) at = pos + i
  })
  return at
}
const cells = () => Array.from(editor.view.dom.querySelectorAll<HTMLElement>('th, td'))
const entries = () => Array.from(document.querySelectorAll<HTMLElement>('[data-entry]'))
const ids = () => entries().map((el) => el.dataset.entry)
const entry = (id: string) => entries().find((el) => el.dataset.entry === id)!
const wait = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)))

/** A right click on `word`, selected as Chromium does with a misspelled one (`select`). */
function rightClick(cell: HTMLElement, word: string, select: boolean): MouseEvent {
  const at = posOf(word)
  // No layout here: where the click lands is told.
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: at + 1, inside: at })
  if (select) editor.commands.setTextSelection({ from: at, to: at + word.length })
  const e = new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'mouse', button: 2, clientX: 5, clientY: 5 })
  act(() => { (cell.querySelector('p') ?? cell).dispatchEvent(e) })
  return e
}
const reply = (word: string, suggestions: string[]) => act(() => {
  for (const cb of [...answers]) cb({ word, suggestions, x: 5, y: 5 })
})

beforeEach(() => {
  spellcheckAddWord.mockClear()
  Object.assign(window, {
    noteflow: {
      editCommand: vi.fn(), spellcheckAddWord,
      onSpellcheckContext: (cb: (a: Answer) => void) => { answers.add(cb); return () => { answers.delete(cb) } },
    },
  })
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: schemaExtensions(),
    content: '<p>a wrogn one</p><table><tr><th>haedr</th><th>fine</th></tr><tr><td>a <strong>txet</strong> here</td><td>good</td></tr></table>',
  })
  root = createRoot(document.body.appendChild(document.createElement('div')))
  act(() => root.render(createElement(Fragment, null, createElement(TextContextMenu), createElement(TableContextMenu, { editor }))))
})

afterEach(() => {
  act(() => root.unmount())
  editor.destroy()
  document.body.innerHTML = ''
  expect(answers.size).toBe(0)
})

describe('TableContextMenu with spell check', () => {
  it('leads the cell menu with the fix of the misspelled word, and applies it', async () => {
    // Cancelled, Chromium would never tell main the word.
    expect(rightClick(cells()[2], 'txet', true).defaultPrevented).toBe(false)
    expect(ids()).toEqual([])
    reply('txet', ['text', 'test'])
    await wait(5)
    expect(ids().slice(0, 5)).toEqual(['suggest', 'ignoreWord', 'cut', 'copy', 'paste'])
    expect(ids()).toContain('insertRowBelow')
    expect(ids()).toContain('deleteTable')
    // One menu only.
    expect(document.querySelectorAll('[role="menu"]')).toHaveLength(1)
    expect(entry('suggest').textContent).toBe('text')
    act(() => entry('suggest').click())
    expect(cells()[2].querySelector('strong')!.textContent).toBe('text')
    expect(cells()[2].textContent).toBe('a text here')
    expect(ids()).toEqual([])
  })

  it('works on a header cell; without a fix the word can be ignored', () => {
    rightClick(cells()[0], 'haedr', true)
    reply('haedr', [])
    expect(entry('suggest').getAttribute('aria-disabled')).toBe('true')
    act(() => entry('ignoreWord').click())
    expect(spellcheckAddWord).toHaveBeenCalledWith('haedr')
    expect(editor.getText()).toContain('haedr')
  })

  it('on a well written word, or with no answer, it is the cell menu alone', async () => {
    rightClick(cells()[3], 'good', false)
    reply('', [])
    expect(ids().slice(0, 2)).toEqual(['paste', 'insertRowAbove'])
    act(() => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    rightClick(cells()[3], 'good', false)
    expect(ids()).toEqual([])
    await wait(200)
    expect(ids().slice(0, 2)).toEqual(['paste', 'insertRowAbove'])
    expect(document.querySelectorAll('[role="menu"]')).toHaveLength(1)
  })

  it('drops an answer about another word', () => {
    rightClick(cells()[3], 'good', false)
    reply('txet', ['text'])
    expect(ids()[0]).toBe('paste')
  })

  describe('while it waits for main', () => {
    const paragraph = () => editor.view.dom.querySelector<HTMLElement>(':scope > p')!
    const textMenu = () => document.querySelectorAll('.text-menu-item').length

    it('a right click on a paragraph leaves only the text menu', async () => {
      rightClick(cells()[2], 'txet', true)
      rightClick(paragraph(), 'wrogn', true)
      await wait(200)
      expect(ids()).toEqual([])
      expect(textMenu()).toBeGreaterThan(0)
      expect(document.querySelectorAll('[role="menu"]')).toHaveLength(1)
    })

    it('a right click on a cell after one on a paragraph leaves only the cell menu', async () => {
      rightClick(paragraph(), 'wrogn', true)
      rightClick(cells()[2], 'txet', true)
      await wait(200)
      expect(ids()).toContain('deleteTable')
      expect(textMenu()).toBe(0)
      expect(document.querySelectorAll('[role="menu"]')).toHaveLength(1)
    })

    const leave: [string, () => void][] = [
      ['a press elsewhere', () => paragraph().dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))],
      ['a scroll that moves the cell', () => editor.view.dom.dispatchEvent(new Event('scroll'))],
      ['a resize', () => window.dispatchEvent(new Event('resize'))],
      ['the window losing the focus', () => window.dispatchEvent(new Event('blur'))],
    ]
    for (const [name, leaveIt] of leave) {
      it(`${name} calls it off, and the caret stays where it was put`, async () => {
        rightClick(cells()[2], 'txet', true)
        act(leaveIt)
        expect(answers.size).toBe(0)
        editor.commands.setTextSelection(2)
        await wait(200)
        expect(ids()).toEqual([])
        expect(editor.state.selection.from).toBe(2)
      })
    }

    it('a scroll somewhere else does not', async () => {
      const other = document.body.appendChild(document.createElement('div'))
      rightClick(cells()[2], 'txet', true)
      act(() => { other.dispatchEvent(new Event('scroll')) })
      reply('txet', ['text'])
      expect(ids()[0]).toBe('suggest')
    })
  })

  it('keeps a selection of several cells and opens at once, without spelling', () => {
    const at = (cell: HTMLElement) => editor.view.posAtDOM(cell, 0) - 1
    const { state } = editor
    const $cell = (i: number) => state.doc.resolve(state.doc.resolve(at(cells()[i]) + 1).before(3))
    editor.view.dispatch(state.tr.setSelection(new CellSelection($cell(2), $cell(3))))
    const e = rightClick(cells()[2], 'txet', false)
    expect(e.defaultPrevented).toBe(true)
    expect(ids()[0]).toBe('cut')
    expect(ids()).toContain('clearCells')
    expect(editor.state.selection).toBeInstanceOf(CellSelection)
  })
})
