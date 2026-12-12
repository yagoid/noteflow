// Hover engine of the sidebar's section peek: a hand port of the app's
// src/components/Sidebar/sectionPeekEngine.ts (not a generated copy: the app's module imports its
// overlay registry). Same timings and rules — rest 300 ms on a row to open, 50 ms to switch with a
// peek up (or closed < 450 ms ago), the aim triangle that lets the pointer cross rows on its way to
// the peek (280 ms resting inside it hands over), 160 ms of grace to cross the gap, and the
// dismissals (blur, resize, drag, right click, a scroll that moves the row, a key). Change it
// together with the app's.
//
// Differences, all because the web has no React tree and adds a keyboard path the app lacks: the
// peek lives inside its row (its <li>), so keys pressed inside that row don't close it (the row's
// script handles Tab, Escape…), `openSectionPeekNow` opens one at once for keyboard focus, and the
// pointer leaving doesn't close a peek whose cell has the keyboard focus. Rows come and go with the
// soft navigation between posts (`unregisterSectionPeek`).

import { aimTriangle, pointInTriangle, scrollMovesRows, type Point } from './lib/sectionPeek'

export interface SectionPeekTarget {
  /** The row (`[data-note-row]`): resting anywhere on it opens the peek. */
  row: HTMLElement
  open: () => void
  /** Hides it: faded, or at once. Doesn't call back into the engine. */
  close: (immediate: boolean) => void
  panel: () => HTMLElement | null
  /** The peek sits beside the list (the aim triangle applies), not over the line. */
  beside: () => boolean
}

const OPEN_DELAY = 300
const SWITCH_DELAY = 50
const WARM_WINDOW = 450
const AIM_REST = 280
const LEAVE_GRACE = 160
const LEAVE_ON_ROW = 60
const LEAVE_WINDOW = 120

const ROW_SELECTOR = '[data-note-row]'

const targets = new Map<HTMLElement, SectionPeekTarget>()
let openTarget: SectionPeekTarget | null = null
let pendTimer: number | null = null
let pendTarget: SectionPeekTarget | null = null
let pendKind: 'normal' | 'aim' | null = null
let closeTimer: number | null = null
let warmUntil = 0
let apex: Point | null = null
let lastPoint: Point | null = null

function cancelPending(): void {
  if (pendTimer !== null) window.clearTimeout(pendTimer)
  pendTimer = null
  pendTarget = null
  pendKind = null
}

function cancelClose(): void {
  if (closeTimer !== null) window.clearTimeout(closeTimer)
  closeTimer = null
}

function schedule(target: SectionPeekTarget | null, ms: number, kind: 'normal' | 'aim'): void {
  cancelPending()
  pendTarget = target
  pendKind = kind
  pendTimer = window.setTimeout(() => {
    pendTimer = null
    pendTarget = null
    pendKind = null
    if (!target) closePeek()
    else openPeek(target)
  }, ms)
}

function scheduleClose(ms: number): void {
  if (closeTimer !== null || !openTarget) return
  // Web: while the keyboard focus is on one of the peek's cells, moving the mouse away does not
  // hide it (that would drop the focus to <body>); focusout and Escape close it instead.
  if (openTarget.panel()?.contains(document.activeElement)) return
  closeTimer = window.setTimeout(() => {
    closeTimer = null
    closePeek()
  }, ms)
}

function openPeek(target: SectionPeekTarget): void {
  if (targets.get(target.row) !== target || !target.row.isConnected) return
  cancelClose()
  if (openTarget && openTarget !== target) openTarget.close(true)
  openTarget = target
  apex = lastPoint
  target.open()
}

function closePeek(): void {
  cancelPending()
  cancelClose()
  const target = openTarget
  if (!target) return
  openTarget = null
  apex = null
  warmUntil = Date.now() + WARM_WINDOW
  target.close(false)
}

function inAimTriangle(p: Point): boolean {
  const target = openTarget
  if (!target || !apex || !target.beside()) return false
  const panel = target.panel()
  if (!panel) return false
  return pointInTriangle(p, aimTriangle(apex, panel.getBoundingClientRect()))
}

function onPointerMove(e: PointerEvent): void {
  if (e.pointerType === 'touch') return
  lastPoint = { x: e.clientX, y: e.clientY }
  const el = e.target
  if (!(el instanceof Element)) return
  if (e.buttons !== 0) {
    cancelPending()
    return
  }
  const open = openTarget
  if (open?.panel()?.contains(el)) {
    cancelClose()
    if (pendKind === 'aim') cancelPending()
    return
  }
  const row = el.closest<HTMLElement>(ROW_SELECTOR)
  if (open && row === open.row) {
    apex = lastPoint
    cancelClose()
    cancelPending()
    return
  }
  const target = row ? targets.get(row) ?? null : null
  if (open && inAimTriangle(lastPoint)) {
    cancelClose()
    schedule(target, AIM_REST, 'aim')
    return
  }
  if (target) {
    cancelClose()
    if (pendTarget === target && pendKind === 'normal') return
    const fast = !!open || Date.now() < warmUntil
    schedule(target, fast ? SWITCH_DELAY : OPEN_DELAY, 'normal')
    return
  }
  cancelPending()
  if (open) scheduleClose(row ? LEAVE_ON_ROW : LEAVE_GRACE)
}

function onWindowLeave(): void {
  cancelPending()
  scheduleClose(LEAVE_WINDOW)
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Shift' || e.key === 'Alt') return
  // Web only: a key inside the open peek's row is the keyboard path through it (see top).
  if (e.target instanceof Node && openTarget?.row.contains(e.target)) return
  closePeek()
}

function dismissNow(): void {
  cancelPending()
  cancelClose()
  const target = openTarget
  if (!target) return
  openTarget = null
  apex = null
  target.close(true)
}

function onContextMenu(e: MouseEvent): void {
  if (e.target instanceof Node && openTarget?.panel()?.contains(e.target)) {
    cancelPending()
    return
  }
  dismissNow()
}

function onScroll(e: Event): void {
  const t = e.target
  const scroller = t === document || t === document.documentElement ? 'document' : t instanceof Element ? t : null
  if (!scroller || !scrollMovesRows(scroller, [pendTarget?.row, openTarget?.row])) return
  dismissNow()
}

export function registerSectionPeek(target: SectionPeekTarget): void {
  if (targets.size === 0) {
    window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true })
    document.documentElement.addEventListener('pointerleave', onWindowLeave)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('blur', dismissNow)
    window.addEventListener('resize', dismissNow)
    window.addEventListener('dragstart', dismissNow, true)
    window.addEventListener('contextmenu', onContextMenu, true)
  }
  targets.set(target.row, target)
}

/**
 * Web only: `target`'s row stops being a closed note (the soft navigation between posts swaps it
 * for the open note's row). Drops its pending or open peek and, with no rows left, the listeners.
 */
export function unregisterSectionPeek(target: SectionPeekTarget): void {
  if (targets.get(target.row) !== target) return
  if (pendTarget === target) cancelPending()
  if (openTarget === target) dismissNow()
  targets.delete(target.row)
  if (targets.size > 0) return
  window.removeEventListener('pointermove', onPointerMove, { capture: true })
  document.documentElement.removeEventListener('pointerleave', onWindowLeave)
  window.removeEventListener('keydown', onKeyDown, true)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('blur', dismissNow)
  window.removeEventListener('resize', dismissNow)
  window.removeEventListener('dragstart', dismissNow, true)
  window.removeEventListener('contextmenu', onContextMenu, true)
}

/** Web only: closes whatever peek is up or about to open, at once (a soft navigation starts). */
export function dismissSectionPeeks(): void {
  dismissNow()
}

/** Web only: opens `target`'s peek now (keyboard focus on its row), closing any other. */
export function openSectionPeekNow(target: SectionPeekTarget): void {
  cancelPending()
  if (openTarget === target) { cancelClose(); return }
  openPeek(target)
}

/** Closes `target`'s peek if it is the open one (focus left its row, Escape, a cell clicked). */
export function closeSectionPeek(target: SectionPeekTarget, immediate = false): void {
  if (pendTarget === target) cancelPending()
  if (openTarget !== target) return
  if (immediate) dismissNow()
  else closePeek()
}

export function isSectionPeekOpen(target: SectionPeekTarget): boolean {
  return openTarget === target
}
