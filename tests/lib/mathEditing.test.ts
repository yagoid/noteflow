// @vitest-environment happy-dom
//
// Writing formulas in the editor (MathEditing.ts, MathPopover.tsx, the paste of
// tableClipboard.ts): on the real schema, with TipTap's own input rules and undo, checking
// the markdown it would save.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import History from '@tiptap/extension-history'
import Placeholder from '@tiptap/extension-placeholder'
import { DOMParser as PMDOMParser, DOMSerializer, Slice } from '@tiptap/pm/model'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { ActiveTableCell } from '../../src/components/Editor/ActiveTableCell'
import { AiGhostText, completionContext } from '../../src/components/Editor/AiGhostText'
import { AutoCloseBrackets } from '../../src/components/Editor/AutoCloseBrackets'
import { BlockEdges } from '../../src/components/Editor/BlockEdges'
import { applyStoreContent } from '../../src/components/Editor/externalDoc'
import { ImageCopy } from '../../src/components/Editor/ImageCopy'
import { ListItemMove } from '../../src/components/Editor/ListItemMove'
import { SearchHighlight, type SearchHighlightStorage } from '../../src/components/Editor/SearchHighlightExtension'
import { SlashCommands } from '../../src/components/Editor/SlashCommands'
import { insertSnippet } from '../../src/components/Editor/snippetCommands'
import { SpellcheckScope } from '../../src/components/Editor/SpellcheckScope'
import { TableClipboard, handleEditorPaste } from '../../src/components/Editor/tableClipboard'
import { TableColumnResize } from '../../src/components/Editor/TableColumnResize'
import { TableKeymap } from '../../src/components/Editor/TableKeymap'
import { MathEditing, changeFormula, fieldTextOf, insertFormula, leaveFormula, openFormula, openFormulaOf, withoutDelimiters } from '../../src/components/Editor/MathEditing'
import { MathPopover } from '../../src/components/Editor/MathPopover'
import { schemaExtensions } from '../../src/components/Editor/editorExtensions'
import { isEditorWidgetTarget } from '../../src/lib/editorFocus'
import { createContentSync, recordSave } from '../../src/lib/externalContentSync'
import { htmlFromMarkdown, htmlToMarkdown } from '../../src/lib/markdownHtml'
import { dollarsFromTexDelimiters } from '../../src/lib/mathDelimiters'
import { AUTOCOMPLETE_PAUSE_MS } from '../../src/lib/aiAutocomplete'
import { loadKatex } from '../../src/lib/mathRender'
import { ClipboardText, editorTextForClipboard } from '../../src/lib/sectionClipboard'
import { insertTableTr } from '../../src/lib/tableInsert'
import { useAiAutocompleteStore } from '../../src/stores/aiAutocompleteStore'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// What SpellcheckScope, SlashCommands and AiGhostText ask main for.
const aiComplete = vi.fn(async () => ({ ok: true, text: '' }))
Object.assign(window, { noteflow: {
  aiComplete, aiCompleteCancel: () => {}, onAiCompletePartial: () => () => {}, onAiAutocompleteChanged: () => () => {},
  aiAutocompleteGet: async () => ({ enabled: false, available: false }),
  onSpellcheckChanged: () => () => {}, spellcheckGet: async () => ({}), getSnippets: async () => [],
} })

let editor: Editor | null = null
let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  editor?.destroy()
  editor = null
  document.body.replaceChildren()
})

// Those of Editor.tsx, in its order: which one sees a key or a text first is part of what is
// tested. (The AI's ghost text is inert until its switch is on; only the tasks' decorations are left out.)
const extensions = () => [
  ...schemaExtensions(), History, ClipboardText, Placeholder, SearchHighlight, SpellcheckScope, AutoCloseBrackets, ListItemMove,
  BlockEdges, MathEditing, ActiveTableCell, TableColumnResize, TableKeymap, TableClipboard, ImageCopy,
  AiGhostText.configure({ isAllowed: () => true }), SlashCommands.configure({ getLabels: () => [] }),
]

const md = (e: Editor) => htmlToMarkdown(e.getHTML())
function open(markdown = '', editable = true): Editor {
  editor?.destroy()
  const host = document.body.appendChild(document.createElement('div'))
  editor = new Editor({ element: host, editable, extensions: extensions(), content: htmlFromMarkdown(markdown) })
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  return editor
}
/** A character as the browser types it: the text-input chain (input rules first), else a plain insert. */
function type(e: Editor, text: string): Editor {
  for (const ch of text) {
    const { from, to } = e.state.selection
    const deflt = () => e.state.tr.insertText(ch, from, to)
    if (!e.view.someProp('handleTextInput', (f) => f(e.view, from, to, ch, deflt))) e.view.dispatch(deflt())
  }
  return e
}
const press = (e: Editor, key: string, mod: KeyboardEventInit = {}) =>
  !!e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key, ...mod })))
const typed = (text: string, markdown = '') => md(type(open(markdown), text))
const nodes = (e: Editor) => { const out: string[] = []; e.state.doc.descendants((n) => { if (n.type.name.startsWith('math')) out.push(n.type.name) }); return out }
const mathPos = (e: Editor) => { let at = -1; e.state.doc.descendants((n, pos) => { if (at < 0 && n.type.name.startsWith('math')) at = pos }); return at }

describe('typing `$…$`', () => {
  const formulas: [string, string][] = [
    ['$x^2$', '$x^2$'],
    ['Sea $x$ y $y$.', 'Sea $x$ y $y$.'],
    ['5 € ($\\frac{a}{b}$)', '5 € ($\\frac{a}{b}$)'],
    ['con $$x$$ dentro', 'con $$x$$ dentro'],
    ['$$x$$', '$$x$$'],
    ['$$x$$y', '$$x$$\n\ny'],
  ]
  for (const [text, want] of formulas) it(`${text} is a formula`, () => {
    expect(typed(text)).toBe(want)
    expect(nodes(editor!).length).toBeGreaterThan(0)
  })

  // Text as it is typed, whatever formula the last `$` seemed to close.
  for (const text of ['$HOME/$USER', '$a$b', '$a$2', '$a$_x', 'cuesta $5 y $10', '$ x$', '$x $', '${a}/${b}', '$(a)$(b)', '$HOME/$(whoami)', '\\$x$', '`$x$', 'a$x$']) {
    it(`${text} stays text`, () => {
      type(open(), text)
      expect(nodes(editor!)).toEqual([])
      expect(editor!.state.doc.textContent).toBe(text)
    })
  }

  it('back to text, the bracket closes itself as ever', () => {
    const e = type(open(), '$HOME/$(')
    expect(nodes(e)).toEqual([])
    expect(e.state.doc.textContent).toBe('$HOME/$()')
    type(e, 'whoami) y (x')
    expect(e.state.doc.textContent).toBe('$HOME/$(whoami) y (x)')
    expect(md(type(open(), 'a $x$ (b'))).toBe('a $x$ (b)')
    expect(md(type(open(), '($x$)'))).toBe('($x$)')
  })

  it('a text of several characters that ends in the `$` (a dictation, an autocorrection)', () => {
    const insert = (markdown: string, text: string, from?: number, to?: number) => {
      const e = open(markdown)
      if (from !== undefined) e.commands.setTextSelection({ from, to: to! })
      const sel = e.state.selection
      const deflt = () => e.state.tr.insertText(text, sel.from, sel.to)
      if (!e.view.someProp('handleTextInput', (f) => f(e.view, sel.from, sel.to, text, deflt))) e.view.dispatch(deflt())
      return md(e)
    }
    expect(insert('', '$x^2$')).toBe('$x^2$')
    expect(nodes(editor!)).toEqual(['mathInline'])
    expect(insert('uno $a', '+b$')).toBe('uno $a+b$')
    expect(nodes(editor!)).toEqual(['mathInline'])
    expect(insert('$a dos tres', '+b$', 4, 7)).toBe('$a +b$ tres')
    expect(insert('$a dos tres', '+b$', 3, 7)).toBe('$a+b$ tres')
    expect(nodes(editor!)).toEqual(['mathInline'])
    expect(insert('uno', ' son 5$')).toBe('uno son 5$')
    expect(insert('', '$$x$$')).toBe('$$x$$')
    expect(nodes(editor!)).toEqual(['mathBlock'])
    press(editor!, 'Backspace')
    expect(nodes(editor!)).toEqual([])
    expect(editor!.state.doc.textContent).toBe('$$x$$')
  })

  it('goes back to text only for the character right after', () => {
    const e = type(open(), '$a$')
    e.commands.setTextSelection(1)
    e.commands.setTextSelection(2)
    type(e, 'b')
    expect(md(e)).toBe('$`a`$b')
  })

  it('Backspace undoes the rule, Ctrl+Z too', () => {
    const e = type(open(), 'a $x$')
    expect(press(e, 'Backspace')).toBe(true)
    expect(e.state.doc.textContent).toBe('a $x$')
    expect(nodes(e)).toEqual([])
    expect(nodes(type(e, ' b'))).toEqual([])
    const e2 = type(open(), 'a $x$')
    e2.commands.undo()
    expect(nodes(e2)).toEqual([])
  })

  it('with text after the caret, reads it as the note will', () => {
    const at = (text: string) => { const e = open(text); e.commands.setTextSelection(3); return md(type(e, '$')) }
    expect(at('$x y')).toBe('$x$ y')
    expect(at('$xy')).toBe('$x$y')
  })

  it('not in code, and a block only where one fits', () => {
    expect(typed('$x$', '```\na\n```')).toBe('```\na$x$\n```')
    expect(nodes(editor!)).toEqual([])
    type(open('- a'), ' $$x$$')
    expect(nodes(editor!)).toEqual(['mathInline'])
    expect(typed('$$x$$', '- [ ] ')).toContain('$$x$$')
    const e = open('> a')
    e.commands.deleteRange({ from: 2, to: 3 })
    expect(nodes(type(e, '$$x$$'))).toEqual(['mathBlock'])
  })

  it('a mark closed around a formula formats its text, not what is before', () => {
    expect(typed('uno dos **tres $x^2+y^2$ cuatro** y `co` fin')).toBe('uno dos **tres $x^2+y^2$ cuatro** y `co` fin')
  })
})

describe('`$$` on an empty line', () => {
  it('and Enter or a space: an empty block, its field open', () => {
    const e = type(open(), '$$')
    expect(press(e, 'Enter')).toBe(true)
    expect(nodes(e)).toEqual(['mathBlock'])
    expect(openFormulaOf(e.state)?.pos).toBe(0)
    const e2 = type(open('a\n\n'), '$$ ')
    expect(nodes(e2)).toEqual(['mathBlock'])
  })

  it('not with text before it, nor in a list', () => {
    const e = type(open(), 'a $$')
    press(e, 'Enter')
    expect(nodes(e)).toEqual([])
    expect(nodes(type(open('- '), '$$ '))).toEqual([])
  })
})

describe('the command', () => {
  it('a block on an empty line, inline in a text, a list or a cell', () => {
    const kind = (markdown: string) => { const e = open(markdown); insertFormula(e); expect(openFormulaOf(e.state)).not.toBeNull(); return nodes(e)[0] }
    expect(kind('')).toBe('mathBlock')
    expect(kind('a')).toBe('mathInline')
    expect(kind('- ')).toBe('mathInline')
    expect(kind('| a |\n| --- |\n|  |')).toBe('mathInline')
    const e = open('```\na\n```')
    insertFormula(e)
    expect(nodes(e)).toEqual([])
  })
})

describe('a selected formula', () => {
  it('Enter edits it; a block is never replaced by typing, and has a line below', () => {
    const e = open('$$x$$\n\na')
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, 0)))
    expect(press(e, 'Enter')).toBe(true)
    expect(openFormulaOf(e.state)?.pos).toBe(0)
    leaveFormula(e.view, 'on')
    expect(e.state.selection instanceof NodeSelection).toBe(true)
    type(e, 'b')
    expect(md(e)).toBe('$$x$$\n\nb\n\na')
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, 0)))
    press(e, 'Enter', { shiftKey: true })
    expect(md(e)).toContain('$$x$$')
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, 0)))
    press(e, 'Backspace')
    expect(nodes(e)).toEqual([])
  })

  it('a read-only editor opens nothing', () => {
    const e = open('$x$', false)
    expect(openFormula(e.view, 1)).toBe(false)
    expect(openFormulaOf(e.state)).toBeNull()
  })

  it('its search matches are in its TeX', () => {
    const e = open('a $\\alpha + \\alpha$ alpha')
    e.commands.setSearchTerm('ALPHA', false)
    expect((e.storage as unknown as { searchHighlight: SearchHighlightStorage }).searchHighlight.matchCount).toBe(3)
    expect(e.view.dom.querySelector('nf-math')!.className).toContain('nf-search-match-active')
  })
})

describe('the AI autocomplete', () => {
  it('gets the formulas around the caret as their source', () => {
    const { doc } = open('Sea $x^2$ y $$\\frac12$$ con\n\n$$\ny\n$$\n\nfin').state
    const at = mathPos(editor!) + 1
    expect(completionContext(doc, at)).toEqual({ before: 'Sea $x^2$', after: ' y $$\\frac12$$ con\n$$\ny\n$$\nfin' })
  })

  /** Types `text` and takes with Tab the suggestion `suggested` for what follows. */
  async function accept(text: string, suggested: string): Promise<Editor> {
    vi.useFakeTimers()
    try {
      const e = open()
      await vi.advanceTimersByTimeAsync(0)
      useAiAutocompleteStore.setState({ enabled: true, available: true, blockedUntil: 0 })
      aiComplete.mockResolvedValueOnce({ ok: true, text: suggested })
      e.view.focus()
      type(e, text)
      await vi.advanceTimersByTimeAsync(AUTOCOMPLETE_PAUSE_MS + 10)
      expect(e.view.dom.querySelector('.nf-ai-ghost')?.textContent).toBe(suggested)
      expect(press(e, 'Tab')).toBe(true)
      expect(e.view.dom.querySelector('.nf-ai-ghost')).toBeNull()
      return e
    } finally {
      useAiAutocompleteStore.setState({ enabled: false, available: false })
      vi.useRealTimers()
    }
  }

  it('the formulas of an accepted suggestion are formulas, also one the user had started', async () => {
    const START = 'Sea la ecuación de siempre, '
    for (const [text, suggested, count] of [
      ['con', ' $x^2$ y $$\\frac12$$ fin', 2], ['con $x', '^2$', 1], ['con $x', '^2$ y $y$.', 2], ['con $', 'x^2$', 1],
      ['con $a$ y', ' $b$', 2], ['con **negrita** y', ' $b$ fin', 1],
    ] as const) {
      const e = await accept(START + text, suggested)
      expect(md(e), text).toBe(START + text + suggested)
      expect(nodes(e), text).toHaveLength(count)
      expect(e.state.selection.empty && e.state.selection.from, text).toBe(e.state.doc.content.size - 1)
      // One undo step, only the suggestion.
      e.commands.undo()
      expect(md(e).replace(/\\\$/g, '$'), text).toBe(START + text)
    }
  })

  it('without a whole formula, it is text as ever', async () => {
    const START = 'Cuesta lo de siempre, unos '
    for (const [text, suggested] of [['cinco', ' euros'], ['$5', ' y luego $10 más'], ['con `cat', ' $x$`'], ['$a', ' y más']] as const) {
      const e = await accept(START + text, suggested)
      expect(nodes(e), text).toEqual([])
      expect(e.state.doc.textContent, text).toBe(START + text + suggested)
    }
  })
})

describe('changing a formula', () => {
  it('keeps the form of a block, and makes room for several lines', () => {
    const change = (markdown: string, text: string) => { const e = open(markdown); changeFormula(e.view, mathPos(e), text); return md(e) }
    expect(change('$$x$$', 'y')).toBe('$$y$$')
    expect(change('$$x$$', 'y\nz')).toBe('$$\ny\nz\n$$')
    expect(change('$$\nx\n$$', 'y')).toBe('$$\ny\n$$')
    expect(change('$$\nx\n$$', 'a $$ b')).toBe('$$\na $ $ b\n$$')
    expect(change('a $x$', ' y ')).toBe('a $y$')
    expect(change('a $$x$$ b', 'y\nz')).toBe('a $$y z$$ b')
  })

  it('opening and leaving without a change saves nothing different', () => {
    for (const markdown of ['$$\\begin{a}\nb$$', '$$\n\nx\n\n$$', 'a $` x `$ b', '$$ x $$']) {
      const e = open(markdown)
      const doc = e.state.doc
      openFormula(e.view, mathPos(e))
      expect(fieldTextOf(doc.nodeAt(mathPos(e))!).startsWith('\n\n')).toBe(false)
      leaveFormula(e.view, 'after')
      expect(md(e)).toBe(markdown)
    }
  })

  it('whole delimiters in the field are taken out', () => {
    for (const s of ['$x+1$', '$$x+1$$', '$$\nx+1\n$$', '\\(x+1\\)', '\\[\nx+1\n\\]', ' $x+1$ ']) expect(withoutDelimiters(s), s).toBe('x+1')
    for (const s of ['x', '$x$ y', '$x', 'a \\(x\\)', '\\$5', '$']) expect(withoutDelimiters(s), s).toBe(s)
  })

  it('is undone as any other edit', () => {
    const e = open('a $x$')
    openFormula(e.view, mathPos(e))
    changeFormula(e.view, mathPos(e), 'xy')
    leaveFormula(e.view, 'after')
    expect(md(e)).toBe('a $xy$')
    e.commands.undo()
    expect(md(e)).toBe('a $x$')
  })

  it('an edit elsewhere keeps the field on its formula; its removal closes it', () => {
    const e = open('a $x$ b')
    openFormula(e.view, mathPos(e))
    e.view.dispatch(e.state.tr.insertText('zz', 1))
    expect(openFormulaOf(e.state)?.pos).toBe(mathPos(e))
    e.view.dispatch(e.state.tr.insertText('q', mathPos(e)))
    expect(openFormulaOf(e.state)?.pos).toBe(mathPos(e))
    e.view.dispatch(e.state.tr.delete(mathPos(e), mathPos(e) + 1))
    expect(openFormulaOf(e.state)).toBeNull()
  })
})

describe('the field', () => {
  const field = () => document.querySelector<HTMLTextAreaElement>('.math-popover textarea')
  const write = (text: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), text)
    field()!.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const key = (init: KeyboardEventInit) => act(() => { field()!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })) })
  function mount(markdown: string): Editor {
    act(() => root?.unmount())
    const e = open(markdown)
    const host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    act(() => root!.render(createElement(MathPopover, { editor: e })))
    act(() => { openFormula(e.view, mathPos(e)) })
    return e
  }

  it('writes every keystroke to the note, without the note moving what is typed', () => {
    const e = mount('a $x$ b')
    expect(field()!.value).toBe('x')
    expect(isEditorWidgetTarget(field())).toBe(true)
    write('x + \\')
    expect(field()!.value).toBe('x + \\')
    write('x + \\pi ')
    expect(field()!.value).toBe('x + \\pi ')
    expect(md(e)).toBe('a $x + \\pi$ b')
    key({ key: 'Enter' })
    expect(field()).toBeNull()
    expect(e.state.selection.from).toBe(mathPos(e) + 1)
  })

  it('in a block Enter is a line break, and Ctrl+Enter goes to the line below', () => {
    const e = mount('$$\nx\n$$')
    expect(field()!.value).toBe('x')
    key({ key: 'Enter' })
    expect(field()).not.toBeNull()
    key({ key: 'Enter', ctrlKey: true })
    expect(field()).toBeNull()
    expect(md(type(e, 'z'))).toBe('$$\nx\n$$\n\nz')
  })

  it('leaves by the side of the arrow, and Backspace in an empty one removes the formula', () => {
    const e = mount('a $x$ b')
    act(() => field()!.setSelectionRange(0, 0))
    key({ key: 'ArrowLeft' })
    expect(e.state.selection.from).toBe(mathPos(e))
    act(() => { openFormula(e.view, mathPos(e)) })
    write('')
    key({ key: 'Backspace' })
    expect(md(type(e, 'Z'))).toBe('a Z b')
  })

  it('closes with a press outside, keeping what was written', () => {
    const e = mount('a $x$ b')
    write('y')
    act(() => { e.view.dom.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(field()).toBeNull()
    expect(md(e)).toBe('a $y$ b')
  })

  it('closed by a press outside, the caret is behind the formula: the next insert never takes it away', async () => {
    const closed = (markdown: string) => {
      const e = mount(markdown)
      act(() => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
      expect(field()).toBeNull()
      return e
    }
    const e = closed('a $x$ b')
    expect(e.state.selection.empty && e.state.selection.from).toBe(mathPos(e) + 1)
    expect(md(type(e, '.'))).toBe('a $x$. b')
    const e2 = closed('a $x$ b')
    insertSnippet(e2, '**s**')
    expect(md(e2)).toBe('a $x$**s** b')
    for (const markdown of ['a $x$ b', '$$x$$']) {
      const e3 = closed(markdown)
      e3.view.dispatch(insertTableTr(e3.state, { rows: 2, cols: 2 }))
      expect(nodes(e3), markdown).toHaveLength(1)
    }
    // The focus leaving by itself.
    const e4 = mount('a $x$ b')
    const other = document.body.appendChild(document.createElement('input'))
    await act(() => new Promise((r) => setTimeout(r, 40))) // (the field takes the focus again a frame after opening)
    await act(async () => { other.focus(); await new Promise((r) => setTimeout(r, 5)) })
    expect(field()).toBeNull()
    expect(document.activeElement).toBe(other)
    expect(e4.state.selection.empty && e4.state.selection.from).toBe(mathPos(e4) + 1)
  })

  it('a space typed where the note would put one too is kept', () => {
    const e = mount('a $x$ b')
    write('a](b')
    write('a] (b')
    expect(e.state.doc.nodeAt(mathPos(e))!.attrs.tex).toBe('a] (b')
    expect(field()!.value).toBe('a] (b')
  })

  it('several lines pasted in an inline one: a TeX comment swallows nothing', () => {
    const e = mount('a $x$ b')
    write('\\frac{a}{b} % half\n+ c')
    expect(md(e)).toBe('a $\\frac{a}{b} + c % half$ b')
  })

  it('writes where the formula is now, not where it was drawn', () => {
    const e = mount('a $x$ $y$ b')
    const value = field()!
    act(() => {
      e.view.dispatch(e.state.tr.insertText('1234', 1))
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(value, 'xz')
      value.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(md(e)).toBe('1234a $xz$ $y$ b')
  })

  it('shows the TeX another change leaves, and goes with its formula', () => {
    const e = mount('a $x$ b')
    act(() => { const pos = mathPos(e); e.view.dispatch(e.state.tr.setNodeMarkup(pos, undefined, { tex: 'q', delim: '$' })) })
    expect(field()!.value).toBe('q')
    act(() => { e.commands.clearContent() })
    expect(field()).toBeNull()
  })

  // What another window, an agent or a sync writes, as Editor.tsx brings it in.
  describe('with the note changing from outside', () => {
    /** Opens the field on the formula `n` of `markdown`; `arrives` is another writer's text. */
    function live(markdown: string, n = 0) {
      const e = mount(markdown)
      const sync = createContentSync(md(e))
      const at = (k: number) => { const all: number[] = []; e.state.doc.descendants((node, pos) => { if (node.type.name.startsWith('math')) all.push(pos) }); return all[k] }
      act(() => { openFormula(e.view, at(n)) })
      const saved = () => recordSave(sync, md(e), '')
      const arrives = (incoming: string, pending = false) => act(() => { applyStoreContent(e, sync, { incoming, pending, plain: false }) })
      return { e, saved, arrives }
    }

    it('its formula gone: closes, and the focus is in the editor, on no other one', () => {
      const { e, arrives } = live('- $a$\n- $b$')
      arrives('- $b$')
      expect(field()).toBeNull()
      expect(e.state.selection instanceof NodeSelection).toBe(false)
      expect(e.view.dom.contains(document.activeElement)).toBe(true)
      type(e, '. ')
      expect(md(e)).toBe('- . $b$')
      for (const [before, n, after] of [
        ['- uno $a$\n- tres $a$', 0, '- tres! $a$'], ['$$a$$\n\n$$b$$', 0, '$$b$$'], ['$$a$$\n\n$$b+1$$', 0, '$$b+2$$'], ['uno $a$ dos $a$', 0, 'dos $a$'], ['$a$ y $b$', 1, '$a$ y'],
      ] as const) {
        const other = live(before, n)
        other.arrives(after)
        expect(field(), before).toBeNull()
        expect(md(other.e), before).toBe(after)
        expect(other.e.state.selection instanceof NodeSelection && other.e.state.selection.node.type.name === 'mathInline', before).toBe(false)
      }
    })

    it('its formula gone next to a board: the caret goes to the nearest text, never onto the board', () => {
      const BOARD = '<!-- kanban -->\n- Todo\n  - [ ] a\n<!-- /kanban -->'
      for (const [before, after, typed] of [
        [`uno\n\n$$x$$\n\n${BOARD}`, `uno\n\n${BOARD}`, `unoZ\n\n${BOARD}`],
        [`${BOARD}\n\n$$x$$\n\nuno`, `${BOARD}\n\nuno`, `${BOARD}\n\nZuno`],
        [`uno\n\n${BOARD}\n\n$$x$$\n\n${BOARD}`, `uno\n\n${BOARD}\n\n${BOARD}`, `unoZ\n\n${BOARD}\n\n${BOARD}`],
        [`uno\n\n$$x$$\n\n---\n\ndos`, `uno\n\n---\n\ndos`, `unoZ\n\n---\n\ndos`],
      ]) {
        const { e, arrives } = live(before)
        arrives(after)
        expect(field(), before).toBeNull()
        expect(e.state.selection instanceof TextSelection, before).toBe(true)
        expect(e.view.dom.contains(document.activeElement), before).toBe(true)
        expect(md(type(e, 'Z')), before).toBe(typed)
      }
      // Nowhere to write: the editor doesn't get the keys.
      const { e, arrives } = live(`$$x$$\n\n${BOARD}`)
      arrives(BOARD)
      expect(field()).toBeNull()
      expect(e.view.dom.contains(document.activeElement)).toBe(false)
      expect(md(e)).toBe(BOARD)
    })

    it('its formula still there: stays open on it, wherever it is now', () => {
      for (const [before, n, after, want] of [
        ['uno\n\na $x$ b\n\ndos', 0, 'uno!\n\na $x$ b\n\ndos!', 'uno!\n\na $xz$ b\n\ndos!'],
        ['uno\n\na $x$ b\n\ndos', 0, 'uno!\n\na $x$ b más\n\ndos!', 'uno!\n\na $xz$ b más\n\ndos!'],
        ['- $a$\n- $x$\n- $x$', 2, '- $c$\n- $x$\n- $x$\n- $d$', '- $c$\n- $x$\n- $xz$\n- $d$'],
        ['uno $x$ dos $x$', 1, 'cero uno $x$ dos $x$ tres', 'cero uno $x$ dos $xz$ tres'],
        ['uno\n\n$$\nx\n$$\n\ndos', 0, 'uno!\n\n$$\nx\n$$\n\ndos!', 'uno!\n\n$$\nxz\n$$\n\ndos!'],
        ['| a | b |\n| --- | --- |\n| $x$ | 1 |', 0, '| A | b |\n| --- | --- |\n| $x$ | 2 |', '| A | b |\n| --- | --- |\n| $xz$ | 2 |'],
      ] as const) {
        const { e, arrives } = live(before, n)
        const input = field()
        arrives(after)
        expect(field(), before).toBe(input)
        expect(e.state.selection.from, before).toBe(openFormulaOf(e.state)!.pos)
        write('xz')
        expect(md(e), before).toBe(want)
      }
    })

    it('its TeX changed there: shows it', () => {
      const { arrives } = live('a $x$ b')
      arrives('a $y$ b')
      expect(field()!.value).toBe('y')
    })

    it('half typed, the field keeps its text and its caret', () => {
      for (const half of ['x + \\', 'x `', 'x ']) {
        const { e, saved, arrives } = live('uno\n\na $x$ b\n\ndos')
        write(half)
        act(() => field()!.setSelectionRange(1, 1))
        saved()
        arrives(`uno!\n\n${md(e).split('\n\n')[1]}\n\ndos!`)
        expect(field()!.value).toBe(half)
        expect(field()!.selectionStart).toBe(1)
        write(`${half}pi`)
        // Nor is the delimiter it needed half typed left behind.
        if (!half.includes('`')) expect(md(e)).toContain(`a $${half}pi$ b`)
        expect(md(e).split('\n\n')[0]).toBe('uno!')
        expect(nodes(e)).toEqual(['mathInline'])
      }
    })

    it('a local edit on its way merges with it, the field open', () => {
      const { e, arrives } = live('uno\n\na $x$ b\n\ndos')
      write('x+1')
      arrives('uno!\n\na $x$ b\n\ndos!', true)
      expect(field()!.value).toBe('x+1')
      expect(md(e)).toBe('uno!\n\na $x+1$ b\n\ndos!')
    })
  })

  it("says KaTeX's error under it", async () => {
    await loadKatex()
    const e = mount('a $x$ b')
    expect(document.querySelector('.math-popover-error')).toBeNull()
    write('\\frac{a')
    expect(document.querySelector('.math-popover-error')!.textContent).toMatch(/expected '\}'/)
    expect(md(e)).toBe('a $\\frac{a$ b')
  })
})

describe('pasting', () => {
  function paste(data: Record<string, string>, markdown = ''): string {
    const e = open(markdown)
    const event = Object.assign(new Event('paste'), { clipboardData: { files: [], types: Object.keys(data), getData: (t: string) => data[t] ?? '' } }) as unknown as ClipboardEvent
    const source = document.createElement('div')
    source.innerHTML = data['text/html'] ?? `<p>${(data['text/plain'] ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').split('\n').join('</p><p>')}</p>`
    const parsed = e.state.schema.topNodeType.createAndFill()! && e.view.someProp('clipboardParser', (p) => p)
    const slice = (parsed ?? DOMParserOf(e)).parseSlice(source)
    if (!handleEditorPaste(e.view, event, slice)) e.view.dispatch(e.state.tr.replaceSelection(slice))
    return md(e)
  }
  const DOMParserOf = (e: Editor) => ({ parseSlice: (dom: HTMLElement): Slice => e.view.state.schema.cached.domParser.parseSlice(dom) })

  it('formulas of plain text', () => {
    open() // (fills schema.cached.domParser)
    expect(paste({ 'text/plain': 'Sea $x^2$ y no' })).toBe('Sea $x^2$ y no')
    expect(paste({ 'text/plain': '$$\nx\n$$' })).toBe('$$\nx\n$$')
    expect(paste({ 'text/plain': 'cuesta $5 y $10' })).toBe('cuesta $5 y $10')
    expect(paste({ 'text/plain': 'La raíz es:\n\n\\[\n\\sqrt{x}\n\\]\n\ncon \\(x\\)' })).toBe('La raíz es:\n\n$$\n\\sqrt{x}\n$$\n\ncon $x$')
    expect(paste({ 'text/plain': '$x$' }, '```\na\n```')).toBe('```\na$x$\n```')
  })

  describe('rich HTML (a chat, a page) with the formulas as text', () => {
    const rich = (html: string, markdown = '') => paste({ 'text/html': html, 'text/plain': 'x' }, markdown)

    it('a paragraph that is just `$$…$$`: a block; inside a text, inline', () => {
      open()
      expect(rich('<p>$$1 + 2 + \\dots + n = \\frac{n(n+1)}{2}$$</p><p>Es la suma de los primeros <em>n</em> números, <strong>ojo</strong>.</p>'))
        .toBe('$$1 + 2 + \\dots + n = \\frac{n(n+1)}{2}$$\n\nEs la suma de los primeros *n* números, **ojo**.')
      expect(nodes(editor!)).toEqual(['mathBlock'])
      expect(rich('<p>Sea <strong>x</strong> con $x^2$ dentro.</p>')).toBe('Sea **x** con $x^2$ dentro.')
      expect(rich('<p><strong>Sea</strong> $$x^2$$ dentro</p>')).toBe('**Sea** $$x^2$$ dentro')
      expect(nodes(editor!)).toEqual(['mathInline'])
      expect(rich('<p><em>Sea</em></p><p>$$<br>x^2<br>$$</p>')).toBe('*Sea*\n\n$$\nx^2\n$$')
      expect(rich('<blockquote><p>$$x^2$$</p></blockquote>')).toBe('> $$x^2$$')
      expect(nodes(editor!)).toEqual(['mathBlock'])
      expect(rich('<p>Sea <strong>$y$</strong> y <a href="https://a.b">$z$</a></p>')).toBe('Sea **$y$** y [$z$](https://a.b)')
    })

    it('a block pasted after text goes below it', () => {
      open()
      expect(rich('<p>$$x^2$$</p><p><b>fin</b></p>', 'Hola')).toBe('Hola\n\n$$x^2$$\n\n**fin**')
    })

    it('the same strict rules for a `$` as anywhere', () => {
      open()
      for (const text of ['cuesta $5 y $10', '$HOME/$USER', 'C:\\$Recycle.Bin', '${a}/${b}', '$(a)$(b)']) {
        expect(rich(`<p><strong>Ojo:</strong> ${text}</p>`)).toBe(`**Ojo:** ${text}`)
        expect(nodes(editor!)).toEqual([])
      }
      // The dollar after a bold word is read after its letters, as the page shows it: text
      // (saved escaped, as after `**` it would open one).
      expect(rich('<p><strong>US</strong>$5 y 6$</p>')).toBe('**US**\\$5 y 6$')
      expect(nodes(editor!)).toEqual([])
      // One that takes two texts with different marks stays text.
      expect(nodes((rich('<p>$a <em>b</em> c$ y $d$</p>'), editor!))).toEqual(['mathInline'])
    })

    it('nothing in code', () => {
      open()
      expect(nodes((rich('<p><strong>a</strong> <code>$x$</code> y</p><pre><code>$$y$$</code></pre>'), editor!))).toEqual([])
      expect(nodes((rich('<p><b>a</b> `$HOME` o $x$</p>'), editor!))).toEqual([])
    })

    it('KaTeX already painted is read from its annotation, next to formulas as text', () => {
      open()
      const katex = '<span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span><span class="katex-html">x2</span></span>'
      expect(rich(`<p><strong>Sea</strong> ${katex} y $z$</p>`)).toBe('**Sea** $x^2$ y $z$')
      expect(rich(`<p><strong>Sea</strong></p><span class="katex-display">${katex}</span>`)).toBe('**Sea**\n\n$$\nx^2\n$$')
    })

    it('`\\(…\\)` and `\\[…\\]`, with what was pasted as the text around each pair', () => {
      open()
      expect(rich('<p>Sea <em>n</em> con \\(x\\) y \\(\\frac{a}{b}\\)</p>')).toBe('Sea *n* con $x$ y $\\frac{a}{b}$')
      expect(rich('<p><b>a</b> \\(x\\)</p><p>\\[\\sqrt{2}\\]</p>')).toBe('**a** $x$\n\n$$\\sqrt{2}$$')
      expect(rich('<p><b>a</b>\\(x_{1}\\)b</p>')).toBe('**a**$`x_{1}`$b')
      expect(nodes((rich('<p><b>usa</b> \\(foo\\|bar\\) o \\[\\w+\\]</p>'), editor!))).toEqual([])
    })

    it('in a list item, a heading or a table, a `$$` paragraph stays inline', () => {
      open()
      expect(nodes((rich('<p>$$x^2$$</p><p><b>y</b></p>', '- uno'), editor!))).toEqual(['mathInline'])
      expect(nodes((rich('<p>$$x^2$$</p><p><b>y</b></p>', '## Título'), editor!))).toEqual(['mathInline'])
      const table = '| a | b |\n| --- | --- |\n| c | d |'
      expect(rich('<p><strong>$$x^2$$</strong></p>', table)).toBe('| a | b |\n| --- | --- |\n| c | d**$$x^2$$** |')
      expect(nodes(editor!)).toEqual(['mathInline'])
    })

    it('in a linked note (plain Markdown) too', () => {
      editor?.destroy()
      const e = editor = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions: [...schemaExtensions({ plain: true }), MathEditing, TableClipboard] })
      const source = document.createElement('div')
      source.innerHTML = '<p>$$x^2$$</p><p>Sea <strong>y</strong> con $z$</p>'
      const event = Object.assign(new Event('paste'), { clipboardData: { getData: (t: string) => (t === 'text/html' ? source.innerHTML : 'x') } }) as unknown as ClipboardEvent
      expect(handleEditorPaste(e.view, event, PMDOMParser.fromSchema(e.schema).parseSlice(source), { plain: true })).toBe(true)
      expect(nodes(e)).toEqual(['mathBlock', 'mathInline'])
    })
  })

  it('what was copied has the source as text and the formula as HTML', () => {
    const e = open('Sea $x^2$ y\n\n$$\ny\n$$')
    expect(editorTextForClipboard(e.state.doc)).toBe('Sea $x^2$ y\n$$\ny\n$$')
    const holder = document.createElement('div')
    holder.append(DOMSerializer.fromSchema(e.schema).serializeFragment(e.state.doc.content))
    expect(paste({ 'text/html': holder.innerHTML, 'text/plain': 'x' })).toBe('Sea $x^2$ y\n\n$$\ny\n$$')
  })
})

describe('`\\(…\\)` and `\\[…\\]`', () => {
  const same = [
    'grep "\\(foo\\|bar\\)" f', 's/\\(.*\\)\\1/x/', '\\[\\w+\\]', '\\[a-z\\]', 'ver \\[1\\] y \\[2\\]', '\\[nota\\](url)', 'sed "s/\\(^a\\)/b/"',
    '`\\(x^2\\)`', '```\n\\(x^2\\)\n```', 'C:\\(x^2', '\\(a b\\)', '/^\\(\\d+\\)$/', '\\(\\bword\\b\\)', 'x\\[i\\]', '\\\\(x^2\\\\)',
  ]
  for (const text of same) it(`${JSON.stringify(text)} isn't TeX`, () => expect(dollarsFromTexDelimiters(text)).toBe(text))

  const tex: [string, string][] = [
    ['con \\(a \\neq 0\\) y \\(x\\)', 'con $a \\neq 0$ y $x$'],
    ['\\[ x^2 \\]', '$$ x^2 $$'],
    ['  \\[\n  \\frac12\n  \\]', '  $$\n  \\frac12\n  $$'],
    ['sea \\[x^2\\] dentro', 'sea $$x^2$$ dentro'],
    ['a\\(x_{1}\\)b', 'a$`x_{1}`$b'],
  ]
  for (const [text, want] of tex) it(`${JSON.stringify(text)} is`, () => expect(dollarsFromTexDelimiters(text)).toBe(want))
})
