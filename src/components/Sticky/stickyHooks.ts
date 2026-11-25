import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useThemeStore } from '../../stores/themeStore'
import { rgbTripleToHex } from '../../lib/colorUtils'

/** How long the pointer can be away before a sticky takes it as gone. */
const HOVER_GRACE_MS = 120

const DRAG_THRESHOLD_PX = 4
// A finger or a pen shakes more.
const TOUCH_DRAG_THRESHOLD_PX = 10

/** Hover with a short grace on leaving: `set(false)` waits, `set(false, true)` doesn't. */
export function useHover() {
  const [hovered, setHovered] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const set = useCallback((next: boolean, immediate = false) => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
    if (next || immediate) setHovered(next)
    else timerRef.current = setTimeout(() => setHovered(false), HOVER_GRACE_MS)
  }, [])
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current) }, [])
  // Minimized: the pointer never "leaves" a window that is gone.
  useEffect(() => {
    const onVisibility = () => { if (document.hidden) set(false, true) }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [set])
  return [hovered, set] as const
}

/** Whether this window has the OS focus and whether the pointer is over it. */
export function useWindowActivity() {
  const [focused, setFocused] = useState(() => document.hasFocus())
  const [hovered, setHovered] = useHover()
  useEffect(() => {
    const onFocus = () => setFocused(true)
    const onBlur = () => setFocused(false)
    const onEnter = () => setHovered(true)
    const onLeave = () => setHovered(false)
    const root = document.documentElement
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)
    root.addEventListener('mouseenter', onEnter)
    root.addEventListener('mousemove', onEnter)
    root.addEventListener('mouseleave', onLeave)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
      root.removeEventListener('mouseenter', onEnter)
      root.removeEventListener('mousemove', onEnter)
      root.removeEventListener('mouseleave', onLeave)
    }
  }, [setHovered])
  return { focused, hovered }
}

/**
 * Opacity of the whole window. main fades it where Electron can (Windows, macOS); on Linux
 * it is the returned style, for the root element of the (transparent) window.
 */
export function useStickyOpacity(opacity: number): CSSProperties | undefined {
  useEffect(() => { window.noteflow.stickyOpacity(opacity) }, [opacity])
  return window.noteflow.platform === 'linux' ? { opacity, transition: 'opacity 180ms ease' } : undefined
}

/** Colour of the window under the page, shown while it grows faster than the page paints. */
export function useStickyBackground(cssVar: '--bg-0' | '--bg-editor'): void {
  const themeId = useThemeStore((s) => s.activeThemeId)
  useEffect(() => {
    const color = getComputedStyle(document.documentElement).getPropertyValue(cssVar)
    if (color.trim()) window.noteflow.stickyBackground(rgbTripleToHex(color))
  }, [cssVar, themeId])
}

/**
 * Makes an element drag the window: the pointer is captured here and main moves the window
 * with the cursor (startStickyDrag), which a finger or a pen doesn't move: those send their
 * position. Not `-webkit-app-region: drag`, which on Windows takes
 * the element's hover and clicks. A press that stays under the threshold never moves the
 * window; after one that did, `wasDrag()` is true until its click has passed. Other buttons
 * inside the element and anything under `[data-no-drag]` don't start a drag.
 */
export function useStickyDrag() {
  const pressRef = useRef<{ pointerId: number; x: number; y: number; dragging: boolean } | null>(null)
  const wasDragRef = useRef(false)

  const end = useCallback(() => {
    const press = pressRef.current
    pressRef.current = null
    if (!press?.dragging) return
    window.noteflow.stickyDrag(false)
    // The click of this release comes right after.
    setTimeout(() => { wasDragRef.current = false }, 0)
  }, [])

  useEffect(() => {
    window.addEventListener('blur', end)
    return () => {
      window.removeEventListener('blur', end)
      end()
    }
  }, [end])

  const isDragging = useCallback(() => pressRef.current?.dragging === true, [])

  const startsDrag = (e: ReactPointerEvent | ReactMouseEvent) => {
    const target = e.target as Element
    const button = target.closest('button')
    return e.button === 0 && (!button || button === e.currentTarget) && !target.closest('[data-no-drag]')
  }

  return {
    isDragging,
    wasDrag: () => wasDragRef.current,
    handlers: {
      onPointerDown: (e: ReactPointerEvent) => {
        if (!e.isPrimary || !startsDrag(e)) return
        pressRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, dragging: false }
        wasDragRef.current = false
        e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove: (e: ReactPointerEvent) => {
        const press = pressRef.current
        if (!press || press.pointerId !== e.pointerId) return
        const isMouse = e.pointerType === 'mouse'
        if (!press.dragging) {
          const threshold = isMouse ? DRAG_THRESHOLD_PX : TOUCH_DRAG_THRESHOLD_PX
          if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < threshold) return
          press.dragging = true
          wasDragRef.current = true
        } else if (isMouse) {
          return
        }
        window.noteflow.stickyDrag(true, isMouse ? undefined : { x: e.screenX, y: e.screenY })
      },
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
      // Keeps the focus where it is (the editor, or nothing).
      onMouseDown: (e: ReactMouseEvent) => { if (startsDrag(e)) e.preventDefault() },
    },
  }
}
