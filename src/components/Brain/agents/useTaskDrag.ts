import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { DRAG_THRESHOLD, edgeScrollVertical, swallowNextClick } from '../../Editor/pointerDrag'

// Reordering the column's tasks by dragging their handle ⋮⋮ (SPEC § 5
// "Reordenar"), the editor's mechanics (pointerDrag.ts: threshold, edge
// auto-scroll, the click after the drop swallowed) with this view's look: a
// copy of the card follows the pointer, the original stays behind at 32 %, an
// amber line with a dot at its start marks where it will land — in its section
// or another one of the project —, the column scrolls by itself near its
// edges, Escape cancels. What it moves is the caller's (onDrop: the task's key
// and the target, a section and the card it goes before, none = its end). A
// kanban card (`data-kanban`) is never dragged (it has no handle) nor a place
// to drop: the line goes before the next card that is not one, or at the end. Not
// React state but for the key being dragged: the copy and the line are DOM of
// their own, measured every frame.

/** Where a dragged task is dropped: a section, before the task with this key (null: at its end). */
export interface TaskDropTarget {
  sectionId: string
  beforeKey: string | null
}

interface Drag {
  key: string
  card: HTMLElement
  pointerId: number
  startY: number
  /** From the pointer to the card's top: the copy keeps it. */
  dy: number
  /** The top of the view the copy is drawn in (it is absolute there: the view is a container, so `fixed` would be relative to it too). */
  viewTop: number
  y: number
  started: boolean
  ghost: HTMLElement | null
  line: HTMLElement | null
  target: TaskDropTarget | null
  frame: number
}

/** The target under `y` in the column `fan`, and where its line goes (fan coordinates). */
function dropAt(fan: HTMLElement, drag: Drag): { target: TaskDropTarget; top: number; left: number; width: number } | null {
  const groups = Array.from(fan.querySelectorAll<HTMLElement>('.av-grp[data-section]'))
  if (groups.length === 0) return null
  let group = groups[0]
  for (const g of groups) if (g.getBoundingClientRect().top <= drag.y) group = g
  const all = Array.from(group.querySelectorAll<HTMLElement>('.av-card[data-key]')).filter((c) => c !== drag.card)
  // Nothing goes among a board's cards (a task with a brief would break the board): only before a task out of it.
  const cards = all.filter((c) => c.dataset.kanban === undefined)
  const before = cards.find((c) => {
    const r = c.getBoundingClientRect()
    return r.top + r.height / 2 > drag.y
  })
  const fr = fan.getBoundingClientRect()
  const own = drag.card.getBoundingClientRect()
  let top: number
  let left: number
  let width: number
  // At the end: after the last task out of a board (where it lands), else after the last card.
  const ref = before ?? cards[cards.length - 1] ?? all[all.length - 1]
  if (ref) {
    const r = ref.getBoundingClientRect()
    top = before ? r.top - 3 : r.bottom + 2
    left = r.left
    width = r.width
  } else {
    const head = (group.querySelector('.av-gh') ?? group).getBoundingClientRect()
    top = head.bottom + 3
    left = head.left + 8
    width = own.width
  }
  return {
    target: { sectionId: group.dataset.section as string, beforeKey: before?.dataset.key ?? null },
    top: top - fr.top + fan.scrollTop - 1,
    left: left - fr.left + fan.scrollLeft,
    width,
  }
}

export function useTaskDrag(
  fanRef: RefObject<HTMLElement | null>,
  onDrop: (key: string, target: TaskDropTarget) => void,
): { draggingKey: string | null; onGrip: (e: ReactPointerEvent<HTMLElement>, key: string) => void } {
  const [draggingKey, setDraggingKey] = useState<string | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const onDropRef = useRef(onDrop)
  useEffect(() => { onDropRef.current = onDrop })

  const end = (drop: boolean) => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    cancelAnimationFrame(drag.frame)
    drag.ghost?.remove()
    drag.line?.remove()
    document.body.classList.remove('av-is-dragging')
    setDraggingKey(null)
    if (drag.started) swallowNextClick()
    if (drop && drag.started && drag.target) onDropRef.current(drag.key, drag.target)
  }

  useEffect(() => {
    const tick = () => {
      const drag = dragRef.current
      const fan = fanRef.current
      if (!drag || !drag.started || !fan) return
      // The column scrolls on its own; in the narrow layout it is the view's single column that does.
      edgeScrollVertical(fan.scrollHeight > fan.clientHeight ? fan : fan.closest<HTMLElement>('.av-layout') ?? fan, drag.y)
      const at = dropAt(fan, drag)
      drag.target = at?.target ?? null
      if (drag.line) {
        drag.line.hidden = !at
        if (at) Object.assign(drag.line.style, { top: `${at.top}px`, left: `${at.left}px`, width: `${at.width}px` })
      }
      drag.frame = requestAnimationFrame(tick)
    }
    const begin = (drag: Drag) => {
      const fan = fanRef.current
      if (!fan) return
      drag.started = true
      const r = drag.card.getBoundingClientRect()
      // The copy lives in the view (its CSS variables and theme), out of the column's scroll and mask.
      const view = fan.closest<HTMLElement>('.agents-view') ?? document.body
      const box = view.getBoundingClientRect()
      drag.viewTop = box.top
      const ghost = drag.card.cloneNode(true) as HTMLElement
      ghost.classList.add('av-ghost')
      ghost.classList.remove('is-sel', 'is-dim', 'is-dragging')
      ghost.removeAttribute('data-key')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.removeAttribute('data-flip')
      // Placed where the card shows (its arc included): not shifted by the arc again.
      ghost.style.translate = ''
      Object.assign(ghost.style, { position: 'absolute', left: `${r.left - box.left}px`, top: `${r.top - box.top}px`, width: `${r.width}px`, margin: '0', zIndex: '60', pointerEvents: 'none' })
      view.appendChild(ghost)
      const line = document.createElement('div')
      line.className = 'av-drop-line'
      line.hidden = true
      fan.appendChild(line)
      drag.ghost = ghost
      drag.line = line
      document.body.classList.add('av-is-dragging')
      setDraggingKey(drag.key)
      drag.frame = requestAnimationFrame(tick)
    }
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || e.pointerId !== drag.pointerId) return
      drag.y = e.clientY
      if (!drag.started) {
        if (Math.abs(e.clientY - drag.startY) < DRAG_THRESHOLD) return
        begin(drag)
      }
      if (drag.ghost) drag.ghost.style.top = `${e.clientY - drag.dy - drag.viewTop}px`
    }
    const onUp = (e: PointerEvent) => { if (dragRef.current?.pointerId === e.pointerId) end(true) }
    const onCancel = (e: PointerEvent) => { if (dragRef.current?.pointerId === e.pointerId) end(false) }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !dragRef.current) return
      e.preventDefault()
      e.stopPropagation()
      end(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      end(false)
    }
    // (`end` only reads refs and a stable setter.)
  }, [fanRef])

  const onGrip = (e: ReactPointerEvent<HTMLElement>, key: string) => {
    if (e.button !== 0 || !e.isPrimary || dragRef.current) return
    const card = (e.currentTarget as HTMLElement).closest<HTMLElement>('.av-card')
    if (!card || card.dataset.kanban !== undefined) return
    e.preventDefault()
    const r = card.getBoundingClientRect()
    dragRef.current = {
      key, card, pointerId: e.pointerId, startY: e.clientY, dy: e.clientY - r.top, viewTop: 0, y: e.clientY,
      started: false, ghost: null, line: null, target: null, frame: 0,
    }
  }

  return { draggingKey, onGrip }
}
