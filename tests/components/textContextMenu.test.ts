// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { TextContextMenu } from '../../src/components/TextContextMenu'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let popover: HTMLElement
let field: HTMLInputElement
const editCommand = vi.fn()
const undo: (() => void)[] = []

function listen(target: EventTarget, type: string, fn: (e: Event) => void, capture = false) {
  target.addEventListener(type, fn, capture)
  undo.push(() => target.removeEventListener(type, fn, capture))
}

/** A popover that goes away when `type` happens outside it (how the app's ones do). */
function closeOn(target: EventTarget, type: string, capture: boolean) {
  listen(target, type, (e) => { if (!popover.contains(e.target as Node)) popover.remove() }, capture)
}

const fire = (el: EventTarget, type: string, init: PointerEventInit = {}) => act(() => {
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', ...init }))
})
const items = () => Array.from(document.querySelectorAll<HTMLElement>('.text-menu-item'))
const item = (command: string) => document.querySelector<HTMLElement>(`[data-command="${command}"]`)!

async function rightClick(el: Element) {
  fire(el, 'pointerdown', { button: 2 })
  fire(el, 'mousedown', { button: 2 })
  fire(el, 'contextmenu', { button: 2 })
  await act(() => new Promise((done) => setTimeout(done, 5)))
}

/**
 * The events of a press, all on the same node even if it goes away meanwhile (a real one
 * would get no click then): the `isConnected` checks are what tells.
 */
function press(el: HTMLElement) {
  fire(el, 'pointerover')
  fire(el, 'mouseover')
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) fire(el, type)
}

beforeEach(() => {
  editCommand.mockClear()
  Object.assign(window, { noteflow: { editCommand } })
  root = createRoot(document.body.appendChild(document.createElement('div')))
  // Before the popovers' own listeners, as in main.tsx.
  act(() => root.render(createElement(TextContextMenu)))
  popover = document.body.appendChild(document.createElement('div'))
  popover.innerHTML = '<input value="text">'
  field = popover.querySelector('input')!
  field.focus()
  field.setSelectionRange(4, 4)
})

afterEach(() => {
  act(() => root.unmount())
  undo.splice(0).forEach((fn) => fn())
  document.body.innerHTML = ''
})

describe('TextContextMenu over a popover', () => {
  const closers: [string, () => void][] = [
    ['a mousedown on document', () => closeOn(document, 'mousedown', false)],
    ['a mousedown on document, capturing', () => closeOn(document, 'mousedown', true)],
    ['a pointerdown on window, capturing', () => closeOn(window, 'pointerdown', true)],
    ['a click on window, capturing', () => closeOn(window, 'click', true)],
  ]
  for (const [name, setUp] of closers) {
    it(`runs the pressed entry before a popover closed by ${name} goes`, async () => {
      setUp()
      await rightClick(field)
      expect(popover.isConnected).toBe(true)
      press(item('paste'))
      expect(popover.isConnected).toBe(true)
      expect(editCommand).toHaveBeenCalledWith('paste')
      expect(document.activeElement).toBe(field)
      expect(items()).toHaveLength(0)
      // The popover still closes on a real press outside.
      for (const type of ['pointerdown', 'mousedown', 'click']) fire(document.body, type)
      expect(popover.isConnected).toBe(false)
    })
  }

  it('moving onto the menu is not leaving the popover under it', async () => {
    const left = vi.fn()
    listen(document, 'mouseout', left)
    listen(window, 'mousemove', left, true)
    await rightClick(field)
    fire(field, 'mouseout', { relatedTarget: item('paste') })
    fire(item('paste'), 'mousemove')
    expect(left).not.toHaveBeenCalled()
    expect(item('paste').classList.contains('is-focused')).toBe(true)
    fire(item('paste'), 'mouseout', { relatedTarget: document.body })
    expect(item('paste').classList.contains('is-focused')).toBe(false)
    fire(field, 'mouseout', { relatedTarget: document.body })
    expect(left).toHaveBeenCalledTimes(1)
  })

  it('closes on a press outside, and on a scroll only if it moves what was clicked', async () => {
    const other = document.body.appendChild(document.createElement('div'))
    await rightClick(field)
    fire(other, 'scroll')
    expect(items().length).toBeGreaterThan(0)
    fire(popover, 'scroll')
    expect(items()).toHaveLength(0)
    await rightClick(field)
    fire(other, 'mousedown')
    expect(items()).toHaveLength(0)
  })

  it('leaves a click alone that another menu took, except in a field', async () => {
    const row = document.body.appendChild(document.createElement('div'))
    row.innerHTML = '<div class="chat-md">answer</div><input value="name">'
    const rowMenu = vi.fn((e: Event) => e.preventDefault())
    listen(row, 'contextmenu', rowMenu)
    await rightClick(row.querySelector('.chat-md')!)
    expect(rowMenu).toHaveBeenCalledTimes(1)
    expect(items()).toHaveLength(0)
    await rightClick(row.querySelector('input')!)
    expect(rowMenu).toHaveBeenCalledTimes(1)
    expect(items().length).toBeGreaterThan(0)
  })
})

describe('TextContextMenu with spell check', () => {
  let answer: ((spelling: { word: string; suggestions: string[]; x: number; y: number }) => void) | null = null
  const spellcheckReplace = vi.fn()
  const spellcheckAddWord = vi.fn()

  beforeEach(() => {
    spellcheckReplace.mockClear()
    spellcheckAddWord.mockClear()
    act(() => root.unmount())
    Object.assign(window, {
      noteflow: {
        editCommand, spellcheckReplace, spellcheckAddWord,
        onSpellcheckContext: (cb: typeof answer) => { answer = cb; return () => { answer = null } },
      },
    })
    root = createRoot(document.body.appendChild(document.createElement('div')))
    act(() => root.render(createElement(TextContextMenu)))
    // Chromium selects the misspelled word a right click lands on.
    field.value = 'a txet zxqv'
    field.setSelectionRange(2, 6)
  })

  /** Main's answer to a click at (0, 0) (where fire() clicks). */
  const reply = (word: string, suggestions: string[], x = 0, y = 0) => act(() => answer?.({ word, suggestions, x, y }))
  const commands = () => items().map((el) => el.dataset.command ?? el.textContent)
  const contextMenu = (el: Element) => {
    const e = new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'mouse', button: 2 })
    act(() => { el.dispatchEvent(e) })
    return e
  }
  const wait = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)))

  it("leaves an editable field's right click to Chromium and puts main's suggestions first", async () => {
    fire(field, 'pointerdown', { button: 2 })
    fire(field, 'mousedown', { button: 2 })
    expect(contextMenu(field).defaultPrevented).toBe(false)
    await wait(5)
    // Nothing until main answers.
    expect(items()).toHaveLength(0)
    reply('txet', ['text', 'test'])
    await wait(5)
    expect(commands()).toEqual(['suggest:0', 'suggest:1', 'addToDictionary', 'cut', 'copy', 'paste', 'selectAll'])
    expect(item('suggest:0').textContent).toBe('text')
    press(item('suggest:0'))
    expect(spellcheckReplace).toHaveBeenCalledWith('text')
    expect(document.activeElement).toBe(field)
  })

  it('says there are no suggestions and can keep the word', async () => {
    field.setSelectionRange(7, 11)
    await rightClick(field)
    reply('zxqv', [])
    await wait(5)
    expect(commands()).toEqual(['No suggestions', 'addToDictionary', 'cut', 'copy', 'paste', 'selectAll'])
    press(item('addToDictionary'))
    expect(spellcheckAddWord).toHaveBeenCalledWith('zxqv')
  })

  it("opens anyway if main doesn't answer, and still cancels a password field's click", async () => {
    await rightClick(field)
    await wait(200)
    expect(commands()).toEqual(['cut', 'copy', 'paste', 'selectAll'])
    reply('txet', ['text'])
    await wait(5)
    expect(commands()).toEqual(['cut', 'copy', 'paste', 'selectAll'])

    const secret = popover.appendChild(document.createElement('input'))
    secret.type = 'password'
    secret.value = 'x'
    expect(contextMenu(secret).defaultPrevented).toBe(true)
  })

  it("doesn't take a late answer of an earlier click for its own", async () => {
    const click = (x: number) => {
      for (const type of ['pointerdown', 'mousedown', 'contextmenu']) fire(field, type, { button: 2, clientX: x, clientY: 10 })
    }
    // A: main is busy, the menu opens without suggestions and is closed.
    click(10)
    await wait(200)
    expect(commands()).toEqual(['cut', 'copy', 'paste', 'selectAll'])
    fire(document.body, 'mousedown')
    // B, on the other word: main's answer to A arrives first, then B's.
    field.setSelectionRange(7, 11)
    click(80)
    reply('txet', ['text'], 10, 10)
    await wait(5)
    expect(items()).toHaveLength(0)
    reply('zxqv', ['zxq'], 80, 10)
    await wait(5)
    expect(item('suggest:0').textContent).toBe('zxq')
    press(item('suggest:0'))
    expect(spellcheckReplace).toHaveBeenCalledWith('zxq')
  })

  it('drops an answer whose word is not the one clicked', async () => {
    // Same point (the menu key gives Chromium's own), another word: no suggestions.
    await rightClick(field)
    reply('zxqv', ['zxq'])
    await wait(5)
    expect(commands()).toEqual(['cut', 'copy', 'paste', 'selectAll'])
  })
})
