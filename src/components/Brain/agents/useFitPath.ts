import { useLayoutEffect, useState, type RefObject } from 'react'
import { abbreviatePathMiddle } from '../../../lib/agentRun'

// A path shortened in the middle to the width it has (the folder line of the
// column, which follows the width of the view): abbreviatePathMiddle — the one
// the editor's Run ▾ uses — with as many characters as fit, so its end (what
// tells two projects apart) stays in sight instead of the CSS ellipsis cutting it.

let canvas: HTMLCanvasElement | null = null

function textWidth(text: string, font: string): number {
  canvas ??= document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return 0
  ctx.font = font
  return ctx.measureText(text).width
}

/**
 * `path` shortened to fit `text` — the element that shows it, inside `box` —
 * when `box` gives it all its width: the width of `box` less what `box` holds
 * besides `text` (an icon, paddings). `fallback` characters until it is measured.
 */
export function useFitPath(
  path: string | null,
  box: RefObject<HTMLElement | null>,
  text: RefObject<HTMLElement | null>,
  fallback = 48,
): string | null {
  const [max, setMax] = useState(fallback)
  useLayoutEffect(() => {
    const outer = box.current
    if (!path || !outer) return
    const measure = () => {
      const inner = text.current
      const holder = inner?.parentElement
      if (!inner || !holder) return
      const font = getComputedStyle(inner).font
      const room = outer.clientWidth - (holder.offsetWidth - inner.offsetWidth)
      const charWidth = textWidth('0', font)
      if (room <= 0 || charWidth <= 0) return
      let fits = Math.max(8, Math.floor(room / charWidth))
      while (fits > 8 && textWidth(abbreviatePathMiddle(path, fits), font) > room) fits--
      setMax(fits)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(outer)
    // The column's monospace font may arrive after the first measure.
    void document.fonts?.ready.then(measure)
    return () => observer.disconnect()
  }, [path, box, text])
  return path ? abbreviatePathMiddle(path, max) : null
}
