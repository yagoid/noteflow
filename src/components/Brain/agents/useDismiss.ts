import { useEffect, type RefObject } from 'react'

/**
 * While `open`: a press outside every one of `refs` or Escape calls `onClose`
 * (Escape also gives the focus back to `returnFocus`). The popovers of the
 * agents view (the list of tasks, the Run ▾).
 */
export function useDismiss(
  open: boolean,
  refs: ReadonlyArray<RefObject<HTMLElement | null>>,
  onClose: () => void,
  returnFocus?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (refs.some((r) => r.current?.contains(target))) return
      onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
      returnFocus?.current?.focus()
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown, true)
    }
    // The refs are stable objects; onClose may be a new function each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
}
