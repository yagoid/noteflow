import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n/useT'
import { clipboardKey } from '../lib/platform'
import { menuKeyAction, stepFocus } from '../lib/tableControls'
import { runTextCommand, spellingFits, textFieldOf, textMenuContext, type TextMenuContext } from '../lib/textCommands'
import { suggestionOf, textMenuGroups, type TextMenuCommand, type TextMenuSpelling } from '../lib/textContextMenu'
import { ContextMenu } from './ContextMenu'

const KEYS: Partial<Record<TextMenuCommand, string>> = { cut: 'X', copy: 'C', paste: 'V', selectAll: 'A' }
const POINTER_EVENTS = [
  'pointerdown', 'pointerup', 'pointermove', 'pointerover', 'pointerout',
  'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'click', 'dblclick', 'auxclick', 'contextmenu',
] as const
const OVERLAY = '[role="menu"], [data-overlay]'
/** How long a right click on editable text waits for main's spelling answer, at most. */
const SPELLING_WAIT_MS = 150
/** How far (CSS px) main's point of the click may be from the page's: rounding and zoom. */
const SPELLING_POINT_SLACK = 3

/** Opened with the menu key / Shift+F10 (Chromium gives that event no pointer). */
const isFromKeyboard = (e: MouseEvent) => (e as PointerEvent).pointerType === ''

/**
 * The right-click menu over text, in every window (main.tsx): the note editor, any text
 * field and selected or chat text. A click another menu took (preventDefault) isn't its
 * own — except in a text field, whose menu wins over the one of the row it sits in. The
 * focus and the selection stay where they were; the keys are read in the capture phase,
 * by a listener registered before the app's own (it must render before <App />). So are
 * the pointer events on the menu: nobody else sees them, so a popover that closes on a
 * press outside or when the pointer leaves it stays up under its own text's menu.
 *
 * On editable text the right click is NOT cancelled: only then does Chromium tell main the
 * misspelled word under it (`spellcheck:context`), which the menu waits for, briefly, to
 * offer its suggestions on top. Electron draws no menu of its own meanwhile.
 */
export function TextContextMenu() {
  const t = useT()
  const [menu, setMenu] = useState<TextMenuContext | null>(null)
  const [focus, setFocus] = useState(-1)
  const boxRef = useRef<HTMLDivElement>(null)

  const groups = menu ? textMenuGroups(menu.target) : []
  const spelling = menu?.target.spelling
  const items = groups.flat()
  const run = (command: TextMenuCommand) => {
    setMenu(null)
    if (menu) runTextCommand(menu, command)
  }
  // What was clicked: only a scroll that moves it closes the menu.
  const clickedRef = useRef<Element | null>(null)
  const live = useRef({ open: false, items, focus, run })
  useEffect(() => { live.current = { open: menu !== null, items, focus, run } })

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // The right click waiting for main's spelling answer (spellcheck:context). A late answer of an
    // earlier click (main was busy) must not be taken for it: they are paired by the point clicked
    // (not for the menu key, whose point is Chromium's), and the word must be the one there (show).
    let spellingWait: { x: number; y: number; byKeyboard: boolean; done: (spelling: TextMenuSpelling | null) => void } | null = null
    const close = () => { clearTimeout(timer); spellingWait = null; setMenu(null) }
    const offSpelling = window.noteflow.onSpellcheckContext?.(({ word, suggestions, x, y }) => {
      const wait = spellingWait
      if (!wait) return
      if (!wait.byKeyboard && (Math.abs(x - wait.x) > SPELLING_POINT_SLACK || Math.abs(y - wait.y) > SPELLING_POINT_SLACK)) return
      wait.done(word ? { word, suggestions } : null)
    })

    const open = (e: MouseEvent) => {
      const byKeyboard = isFromKeyboard(e)
      // The menu key acts on what has the focus, wherever Chromium points it.
      const focused = document.activeElement
      const el = byKeyboard && focused && focused !== document.body ? focused : e.target
      if (!(el instanceof Element)) return
      // Other menus don't take text clicks (a field inside one does).
      if (!textFieldOf(el) && el.closest(OVERLAY)) return
      if (byKeyboard && document.querySelector(OVERLAY)) return
      const first = textMenuContext(el, e.clientX, e.clientY, byKeyboard)
      if (!first) return
      // Editable text: main is told about the click only if nobody cancels it.
      const spellable = !!offSpelling && first.target.editable && !first.target.secret
      if (!spellable) e.preventDefault()
      // The sidebar's context menus close on a window click, which a right click isn't.
      const others = Array.from(document.querySelectorAll('[data-overlay]'))
      if (others.some((o) => !o.contains(el))) document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      clearTimeout(timer)
      spellingWait = null
      // Once the selection the press has just made has reached the editor.
      const show = (spelling: TextMenuSpelling | null) => {
        spellingWait = null
        clearTimeout(timer)
        timer = setTimeout(() => {
          const ctx = textMenuContext(el, e.clientX, e.clientY, byKeyboard)
          if (!ctx) return
          if (spelling && ctx.target.editable && spellingFits(ctx, spelling.word)) ctx.target.spelling = spelling
          if (textMenuGroups(ctx.target).length === 0) return
          clickedRef.current = el
          setFocus(byKeyboard ? 0 : -1)
          setMenu(ctx)
        }, 0)
      }
      if (!spellable) return show(null)
      spellingWait = { x: e.clientX, y: e.clientY, byKeyboard, done: show }
      timer = setTimeout(() => spellingWait?.done(null), SPELLING_WAIT_MS)
    }
    const onFieldContextMenu = (e: MouseEvent) => {
      const el = isFromKeyboard(e) ? document.activeElement : e.target
      const field = textFieldOf(el)
      if (!field || field.closest('.excalidraw')) return
      e.stopPropagation()
      open(e)
    }
    const onContextMenu = (e: MouseEvent) => {
      if (!e.defaultPrevented) open(e)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const { open: isOpen, items, focus, run } = live.current
      if (!isOpen) return
      const action = menuKeyAction(e)
      if (action === 'pass') {
        if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) close()
        return
      }
      if (action === 'dismiss') { close(); return }
      e.preventDefault()
      e.stopImmediatePropagation()
      if (action === 'close') close()
      else if (action === 'run') {
        if (items[focus]) run(items[focus])
        else close()
      } else setFocus((f) => stepFocus(f, items.length, action === 'next' ? 1 : -1))
    }
    const inMenu = (node: EventTarget | null) => node instanceof Node && !!boxRef.current?.parentElement?.contains(node)
    const onPointer = (e: MouseEvent) => {
      if (!boxRef.current) return
      if (!inMenu(e.target)) {
        // Moving onto the menu isn't leaving what is under it (the hover watchdogs of the
        // sidebar still see the pointer once it is elsewhere).
        if ((e.type === 'mouseout' || e.type === 'pointerout') && inMenu(e.relatedTarget)) e.stopImmediatePropagation()
        else if (e.type === 'mousedown') close()
        return
      }
      e.stopImmediatePropagation()
      const { items, run } = live.current
      const item = (e.target as Element).closest('[data-command]')?.getAttribute('data-command') as TextMenuCommand | undefined
      if (e.type === 'click') { if (item) run(item) }
      else if (e.type === 'mousemove') setFocus(item ? items.indexOf(item) : -1)
      else if (e.type === 'mouseout') { if (!inMenu(e.relatedTarget)) setFocus(-1) }
      // Keeps the focus and the selection (and the mouse's back / forward buttons quiet).
      else if (e.type === 'mousedown' || e.type === 'mouseup' || e.type === 'contextmenu') e.preventDefault()
    }
    const onScroll = (e: Event) => {
      if (inMenu(e.target)) return
      if (e.target instanceof Element && !e.target.contains(clickedRef.current)) return
      close()
    }
    for (const type of POINTER_EVENTS) window.addEventListener(type, onPointer, true)
    window.addEventListener('contextmenu', onFieldContextMenu, true)
    window.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      clearTimeout(timer)
      offSpelling?.()
      for (const type of POINTER_EVENTS) window.removeEventListener(type, onPointer, true)
      window.removeEventListener('contextmenu', onFieldContextMenu, true)
      window.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [])

  if (!menu) return null
  return (
    <ContextMenu x={menu.x} y={menu.y} className="text-menu">
      <div ref={boxRef} role="menu" aria-label={t.textMenu.label} className="text-menu-box">
        {groups.map((group, g) => (
          <div key={g} role="group" className="text-menu-group">
            {group[0] === 'addToDictionary' && (
              <div role="menuitem" aria-disabled="true" className="text-menu-item is-note">{t.textMenu.noSuggestions}</div>
            )}
            {group.map((command) => {
              const suggestion = suggestionOf(command, spelling)
              return (
                <button
                  key={command}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  // Pressed and hovered through the window listeners above.
                  data-command={command}
                  className={`text-menu-item${suggestion !== null ? ' is-suggestion' : ''}${items[focus] === command ? ' is-focused' : ''}`}
                >
                  <span>{suggestion ?? t.textMenu[command as Exclude<TextMenuCommand, `suggest:${number}`>]}</span>
                  {KEYS[command] && <kbd>{clipboardKey(KEYS[command])}</kbd>}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </ContextMenu>
  )
}
