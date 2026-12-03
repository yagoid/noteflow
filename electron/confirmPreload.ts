import { ipcRenderer } from 'electron'

// Preload of the in-app confirmation window (confirmWindow.ts), and nothing else: it
// exposes NOTHING to the page (no contextBridge — the page has no script anyway, its CSP
// is `default-src 'none'`). From its isolated world it wires the two buttons, gives Cancel
// the focus and tells main how tall the content is. Main only takes these messages from
// this window's webContents (and Escape / closing the window are caught by main itself).
// Sandboxed: it can only load `electron`. Ids: CONFIRM_IDS in confirmWindowLook.ts.

// The few DOM types it needs, local to this file (electron/ compiles without the DOM lib).
interface Button {
  disabled: boolean
  classList: { add(name: string): void; remove(name: string): void }
  addEventListener(type: string, listener: () => void, options?: { once?: boolean }): void
  focus(): void
  getBoundingClientRect(): { height: number }
}
declare const window: { addEventListener(type: string, listener: () => void): void }
declare const document: { getElementById(id: string): Button | null; activeElement: unknown; body: unknown }

window.addEventListener('DOMContentLoaded', () => {
  const box = document.getElementById('box')
  const cancel = document.getElementById('cancel')
  const confirm = document.getElementById('confirm')
  if (!box || !cancel || !confirm) return

  let answered = false
  const answer = (yes: boolean) => {
    if (answered) return
    answered = true
    cancel.disabled = true
    confirm.disabled = true
    ipcRenderer.send('confirm-window:answer', yes)
  }
  cancel.addEventListener('click', () => answer(false))
  confirm.addEventListener('click', () => answer(true))
  // A yes main did not take (too soon after the window showed): nothing was confirmed — ask again.
  ipcRenderer.on('confirm-window:not-armed', () => {
    answered = false
    cancel.disabled = false
    confirm.disabled = false
  })

  // Cancel has the focus (Enter = Cancel), with its ring shown until the focus moves.
  cancel.classList.add('is-focused')
  cancel.addEventListener('blur', () => cancel.classList.remove('is-focused'), { once: true })
  cancel.focus()
  // The window is shown after this runs: give the focus back to Cancel if it was lost on the way.
  window.addEventListener('focus', () => {
    if (!answered && (document.activeElement === document.body || document.activeElement === null)) cancel.focus()
  })

  // Laid out already (the styles are inline): the size of the window is the size of this.
  ipcRenderer.send('confirm-window:ready', Math.ceil(box.getBoundingClientRect().height))
})
