// The sidebar's motion when the open post changes: a hand port of the app's
// src/components/Sidebar/NoteSectionFlip.tsx (class components there, whose
// getSnapshotBeforeUpdate measures before React touches the DOM). Here the soft navigation
// (./shell.ts) does the three steps itself, in one task with no paint in between:
// `captureNoteSwitch` → replace the two rows (and run the open map's two-row cap, synchronous) →
// `playNoteSwitch`. Same numbers as the app (the repo test compares them).
//
// - The new open note's line segments unfold into its map's cells (FLIP keyed by `data-flip`, the
//   section slug, measured from the row's `.nsm` box); its labels fade in after the cells.
// - Only a peek over the line (not beside the sidebar, not closing) hands its cells over instead:
//   beside the sidebar it sits outside the boxes that clip the map. The soft navigation measures it
//   at click time, since the peek closes on that click (`capturePeekHandover`).
// - The old open note's cells fold back into its line.
// - Every row on screen slides from its old top to its new one.

import { FLIP_EASE, cancelFlip, captureFlip, playFlip, type FlipSnapshot } from './lib/flip'

/** Line ⇄ open map, peek → open map, and the rows shifting around them. */
const OPEN_DURATION = 460
/** Rows measured at most per change (only the ones on screen are, anyway). */
const MAX_SHIFT_ROWS = 200
const ROW_SHIFT_ID = 'nf-row-shift'

/** Screen top of each note row, before a change that moves them. */
export type RowTops = Map<HTMLElement, number>

/**
 * Tops of the `[data-note-row]` rows under `root` that are laid out and on screen (inside
 * `root`'s box). Cheap before mutating: the layout is clean. Null when none.
 */
export function captureRowTops(root: HTMLElement): RowTops | null {
  const bounds = root.getBoundingClientRect()
  const tops: RowTops = new Map()
  for (const el of root.querySelectorAll<HTMLElement>('[data-note-row]')) {
    const r = el.getBoundingClientRect()
    if (r.height === 0 || r.bottom < bounds.top || r.top > bounds.bottom) continue
    tops.set(el, r.top)
    if (tops.size >= MAX_SHIFT_ROWS) break
  }
  return tops.size > 0 ? tops : null
}

/** Slides each captured row from its old top to where it is now. */
export function playRowShift(tops: RowTops, duration = OPEN_DURATION): void {
  for (const [el, top] of tops) {
    if (!el.isConnected) continue
    for (const a of el.getAnimations()) if (a.id === ROW_SHIFT_ID) a.cancel()
    const dy = top - el.getBoundingClientRect().top
    if (Math.abs(dy) < 0.5) continue
    el.animate(
      [{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
      { duration, easing: FLIP_EASE, id: ROW_SHIFT_ID },
    )
  }
}

/** The `.nsm` box of a note row: origin of its FLIP (it stays put between line and map). */
const nsmOf = (row: Element) => row.querySelector<HTMLElement>('.nsm')

/**
 * Boxes relative to `origin`, without the cells folded behind "+N" (display: none): a segment
 * would grow out of the map's corner. The app never renders those cells.
 */
function boxesOf(source: ParentNode, origin: DOMRect): FlipSnapshot {
  const snap = captureFlip(source, origin)
  for (const [key, box] of snap) if (box.w === 0 && box.h === 0) snap.delete(key)
  return snap
}

/** The cells of the over-the-line peek `link` sits in, if that peek would hand them over. */
export function capturePeekHandover(link: Element): { row: HTMLElement; boxes: FlipSnapshot } | null {
  const peek = link.closest<HTMLElement>('.nsm-peek')
  if (!peek || peek.hidden || peek.classList.contains('is-side') || peek.classList.contains('is-closing')) return null
  const row = peek.closest<HTMLElement>('[data-note-row]')
  const nsm = row && nsmOf(row)
  if (!row || !nsm) return null
  const boxes = boxesOf(peek, nsm.getBoundingClientRect())
  return boxes.size > 0 ? { row, boxes } : null
}

export interface NoteSwitchSnapshot {
  tops: RowTops | null
  /** The note that opens: from its line, or from the peek's cells. */
  opening: FlipSnapshot | null
  fromLine: boolean
  /** The note that closes: its map's cells. */
  closing: FlipSnapshot | null
}

/**
 * The "First" of the switch, before the rows change. `opening` / `closing` are the rows as they
 * are now (the closed row of the note that opens, the open row of the one that closes);
 * `handover`, the peek cells measured on the click, when they belong to `opening`.
 */
export function captureNoteSwitch(
  surface: HTMLElement,
  opening: HTMLElement,
  closing: HTMLElement,
  handover: { row: HTMLElement; boxes: FlipSnapshot } | null,
): NoteSwitchSnapshot {
  const openNsm = nsmOf(opening)
  const closeNsm = nsmOf(closing)
  const fromPeek = handover?.row === opening
  return {
    tops: captureRowTops(surface),
    opening: fromPeek ? handover.boxes : openNsm ? boxesOf(openNsm, openNsm.getBoundingClientRect()) : null,
    fromLine: !fromPeek,
    closing: closeNsm ? boxesOf(closeNsm, closeNsm.getBoundingClientRect()) : null,
  }
}

/**
 * The rows were replaced (`replaced`: old row → its new element, so they slide too, as the app's
 * rows, which React keeps): plays the "Last" + "Play" of every part.
 */
export function playNoteSwitch(
  snap: NoteSwitchSnapshot,
  opened: HTMLElement,
  closed: HTMLElement,
  replaced: Map<HTMLElement, HTMLElement>,
): void {
  const openNsm = nsmOf(opened)
  if (openNsm && snap.opening?.size) {
    cancelFlip(openNsm)
    playFlip(openNsm, snap.opening, openNsm.getBoundingClientRect(), OPEN_DURATION)
    if (snap.fromLine) {
      openNsm.querySelectorAll<HTMLElement>('.nsm-label-text').forEach((el) => {
        el.animate(
          [{ opacity: 0, transform: 'translateY(2px)' }, { opacity: 1, transform: 'none' }],
          { duration: 300, delay: 200, easing: 'ease-out', fill: 'backwards' },
        )
      })
    }
  }
  const closeNsm = nsmOf(closed)
  if (closeNsm && snap.closing?.size) {
    cancelFlip(closeNsm)
    playFlip(closeNsm, snap.closing, closeNsm.getBoundingClientRect(), OPEN_DURATION)
  }
  if (snap.tops) {
    const tops: RowTops = new Map()
    for (const [el, top] of snap.tops) tops.set(replaced.get(el) ?? el, top)
    playRowShift(tops)
  }
}
