import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

// FLIP for a column of the agents view (SPEC § 10): after each render, every
// element with a `data-flip` key inside `box` that changed its place in the
// column slides there from where it was (0.38 s) instead of jumping — a task
// reordered, the cards under one that grew, the ganglia under the one that
// opened. Where they were is read from the layout (offsetTop: neither the
// column's scroll, nor a running slide, nor the arc's `translate` count). A new
// element is not slid (it rises in, by its CSS). Nothing with reduced motion.
// A resize of the column (the window, the detail opening) re-reads the places
// without sliding: what moves then is the layout, not a task.

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const DURATION_MS = 380

/** The top of `el` in the layout of its offsetParent chain up to `box` (transforms and scroll left out). */
function layoutTop(el: HTMLElement, box: HTMLElement): number {
  let top = 0
  let node: HTMLElement | null = el
  while (node && node !== box) {
    top += node.offsetTop
    const parent: Element | null = node.offsetParent
    if (!parent || !(parent instanceof HTMLElement) || !box.contains(parent)) break
    node = parent
  }
  return top
}

/** Where each keyed element of `root` is now. */
function placesIn(root: HTMLElement): Map<string, number> {
  const out = new Map<string, number>()
  for (const el of root.querySelectorAll<HTMLElement>('[data-flip]')) out.set(el.dataset.flip as string, layoutTop(el, root))
  return out
}

export function useFlip(box: RefObject<HTMLElement | null>): void {
  const places = useRef(new Map<string, number>())

  useEffect(() => {
    const root = box.current
    if (!root) return
    const ro = new ResizeObserver(() => { places.current = placesIn(root) })
    ro.observe(root)
    return () => ro.disconnect()
  }, [box])

  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const next = new Map<string, number>()
    for (const el of root.querySelectorAll<HTMLElement>('[data-flip]')) {
      const key = el.dataset.flip as string
      const top = layoutTop(el, root)
      next.set(key, top)
      const was = places.current.get(key)
      if (reduced || was === undefined || Math.abs(was - top) <= 1 || !el.animate) continue
      // The original of a card being dragged stays where it is (the copy is what moves).
      if (el.classList.contains('is-dragging')) continue
      el.animate([{ transform: `translateY(${was - top}px)` }, { transform: 'none' }], { duration: DURATION_MS, easing: EASE })
    }
    places.current = next
  })
}
