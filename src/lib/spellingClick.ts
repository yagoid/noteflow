// A right click on editable text that waits for main to say which misspelled word is under it
// (`spellcheck:context`). Shared by the menus that offer its fix: the text one
// (components/TextContextMenu.tsx) and a table cell's (components/Editor/TableContextMenu.tsx).
// Why it works this way: `.agents/context/editor/spellcheck.md`.

import type { TextMenuSpelling } from './textContextMenu'

/** How long a right click waits for main's answer, at most. */
const SPELLING_WAIT_MS = 150
/** How far (CSS px) main's point of the click may be from the page's: rounding and zoom. */
const SPELLING_POINT_SLACK = 3

/** Opened with the menu key / Shift+F10 (Chromium gives that event no pointer). */
export const isFromKeyboard = (e: MouseEvent) => (e as PointerEvent).pointerType === ''

export const canAskSpelling = () => typeof window.noteflow.onSpellcheckContext === 'function'

/**
 * Calls `done` once, with the misspelled word of the click `e` or null (none, or no answer in
 * time). Main only answers if nobody cancels `e`. A late answer of an earlier click must not be
 * taken for this one's: they are paired by the point clicked (not for the menu key, whose point
 * is Chromium's), and the caller still has to check the word (textCommands.ts spellingFits).
 * Whatever the user does next ends the wait without calling `done`: another press or right click
 * anywhere, what was clicked scrolling away, the window resizing or losing the focus. A menu opened
 * after that would be about a place they have left. Returns how to stop waiting.
 */
export function askSpelling(e: MouseEvent, done: (spelling: TextMenuSpelling | null) => void): () => void {
  const { clientX, clientY } = e
  const byKeyboard = isFromKeyboard(e)
  const ended = new AbortController()
  const stop = () => { clearTimeout(timer); off(); ended.abort() }
  const finish = (spelling: TextMenuSpelling | null) => { stop(); done(spelling) }
  const off = window.noteflow.onSpellcheckContext(({ word, suggestions, x, y }) => {
    if (!byKeyboard && (Math.abs(x - clientX) > SPELLING_POINT_SLACK || Math.abs(y - clientY) > SPELLING_POINT_SLACK)) return
    finish(word ? { word, suggestions } : null)
  })
  const timer = setTimeout(() => finish(null), SPELLING_WAIT_MS)
  const { signal } = ended
  const onPress = (next: Event) => { if (next !== e) stop() }
  const onScroll = (s: Event) => { if (s.target instanceof Node && e.target instanceof Node && s.target.contains(e.target)) stop() }
  window.addEventListener('mousedown', onPress, { capture: true, signal })
  window.addEventListener('contextmenu', onPress, { capture: true, signal })
  window.addEventListener('scroll', onScroll, { capture: true, signal })
  window.addEventListener('resize', stop, { signal })
  // Not capturing: the window's own blur, not that of the elements in it.
  window.addEventListener('blur', stop, { signal })
  return stop
}

const claimed = new WeakSet<Event>()

/**
 * Takes a right click for another menu WITHOUT cancelling it, so main still answers: the text
 * menu leaves it alone, as it does a cancelled one.
 */
export const claimContextMenu = (e: Event) => { claimed.add(e) }
export const isContextMenuTaken = (e: Event) => e.defaultPrevented || claimed.has(e)
