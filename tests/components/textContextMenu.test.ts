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
