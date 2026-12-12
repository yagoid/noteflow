// The closed notes' rows in the sidebar: the folded line and the peek, as in the app's
// NoteSectionMap.tsx (line mode). Resting the pointer on a row with 2+ sections floats its map with
// names right of the sidebar (timing in ./sectionPeekEngine.ts); with no room there it opens over
// the line. The cells glide out of the line's segments (FLIP, ./lib/flip.ts), a cell under the
// pointer lights its segment, and a segment or a cell opens that section of the note
// (/notes/<slug>/#<section>). The row keeps its hover look while its peek is up ([data-peeking]).
//
// Web only (the app's peek can't be reached with the keyboard): the peek is the row's next sibling
// in the DOM, so keyboard focus on the row opens it and Tab walks into its cells; Escape closes it
// and returns to the row. Touch never opens it (the engine ignores touch pointers) and a tap on the
// row just opens the note. Without JS the rows are plain links and the peeks stay hidden.
//
// Rows are wired one by one (`initSidebarRow`): the soft navigation between posts replaces the row
// of the note that opens and of the one that closes, and disposes / wires just those.

import { captureFlip, playFlip } from './lib/flip'
import { SECTION_PEEK_MARGIN, sectionPeekSideSpan, sectionPeekSideTop } from './lib/sectionPeek'
import {
  closeSectionPeek, openSectionPeekNow, registerSectionPeek, unregisterSectionPeek, type SectionPeekTarget,
} from './sectionPeekEngine'

// The app's NoteSectionMap.tsx: over-the-line padding and the cells' glide out of the line.
const PEEK_PAD = 4
const PEEK_FLIP_SIDE = 420
const PEEK_FLIP_OVER = 380
const ORIGIN = new DOMRect(0, 0, 0, 0)

export interface SidebarRowOptions {
  /** Where the peek floats beside (the sidebar). */
  surface: HTMLElement
  reduceMotion: MediaQueryList
  /** Opens a URL of another post (the soft navigation; it falls back to a page load). */
  navigate: (url: string) => void
}

const disposers = new WeakMap<HTMLElement, () => void>()

/** Wires every closed note's row under `root`. */
export function initSidebarRows(root: HTMLElement, options: SidebarRowOptions) {
  root.querySelectorAll<HTMLElement>('[data-note-row][data-peekable]').forEach((row) => initSidebarRow(row, options))
}

/** Unwires a row about to leave the page (its peek target leaves the engine). */
export function disposeSidebarRow(row: HTMLElement) {
  disposers.get(row)?.()
  disposers.delete(row)
}

/** Wires one closed note's row (with 2+ sections; others have no peek and need nothing). */
export function initSidebarRow(row: HTMLElement, { surface, reduceMotion, navigate }: SidebarRowOptions) {
  if (!row.hasAttribute('data-peekable') || disposers.has(row)) return
  const link = row.querySelector<HTMLAnchorElement>(':scope > a.nfn-row-btn')
  const line = row.querySelector<HTMLElement>('.nsm-line')
  const spine = row.querySelector<HTMLElement>('.nsm-spine')
  const panel = row.querySelector<HTMLElement>(':scope > .nsm-peek')
  if (!link || !line || !spine || !panel) return

  let placement: 'side' | 'over' = 'side'
  let span: { left: number; width: number } | null = null
  let closing: Animation | null = null
  /** Escape returns focus to the row: that focus must not reopen the peek. */
  let refocusing = false

  const markPeeking = (on: boolean) => {
    row.toggleAttribute('data-peeking', on)
    line.classList.toggle('is-covered', on && placement === 'over')
  }
  const lightSection = (key: string | null) => {
    spine.classList.toggle('has-lit', key !== null)
    spine.querySelectorAll<HTMLElement>('.nsm-seg').forEach((seg) => seg.classList.toggle('is-lit', seg.dataset.flip === key))
  }

  /** Positions the panel (fixed): beside the sidebar, level with the row; or over the line. */
  const place = () => {
    const vh = window.innerHeight
    if (placement === 'side' && span) {
      panel.style.left = `${span.left}px`
      panel.style.width = `${span.width}px`
      panel.style.top = `${sectionPeekSideTop(row.getBoundingClientRect().top, panel.offsetHeight, vh)}px`
    } else {
      const z = line.getBoundingClientRect()
      panel.style.left = `${z.left - PEEK_PAD}px`
      panel.style.width = `${z.width + PEEK_PAD * 2}px`
      let top = z.top - PEEK_PAD - 2
      const h = panel.offsetHeight
      if (top + h > vh - SECTION_PEEK_MARGIN) top = Math.max(SECTION_PEEK_MARGIN, z.bottom + PEEK_PAD + 2 - h)
      panel.style.top = `${top}px`
    }
  }

  const open = () => {
    if (closing) {
      // Back on the row while it was fading out: keep the same peek.
      closing.cancel()
      closing = null
      panel.classList.remove('is-closing')
      markPeeking(true)
      return
    }
    const overWidth = line.getBoundingClientRect().width + PEEK_PAD * 2
    span = sectionPeekSideSpan(surface.getBoundingClientRect().right, window.innerWidth, overWidth)
    placement = span ? 'side' : 'over'
    panel.classList.toggle('is-side', placement === 'side')
    panel.hidden = false
    place()
    markPeeking(true)
    if (!reduceMotion.matches) {
      const side = placement === 'side'
      playFlip(panel, captureFlip(line, ORIGIN), ORIGIN, side ? PEEK_FLIP_SIDE : PEEK_FLIP_OVER)
      panel.animate(
        [{ opacity: 0, transform: side ? 'translateX(-4px)' : 'none' }, { opacity: 1, transform: 'none' }],
        { duration: side ? 150 : 160, easing: 'ease-out' },
      )
    }
  }

  const hide = () => {
    closing = null
    panel.classList.remove('is-closing')
    panel.hidden = true
  }
  const close = (immediate: boolean) => {
    markPeeking(false)
    lightSection(null)
    if (panel.hidden) return
    if (immediate || reduceMotion.matches) {
      closing?.cancel()
      hide()
      return
    }
    if (closing) return
    panel.classList.add('is-closing')
    const anim = panel.animate(
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: placement === 'side' ? 'translateX(-3px)' : 'translateY(-3px)' }],
      { duration: 130, easing: 'ease-in', fill: 'forwards' },
    )
    closing = anim
    anim.finished.then(() => {
      if (closing !== anim) return
      anim.cancel()
      hide()
    }, () => { /* cancelled: re-opened or closed at once */ })
  }

  const target: SectionPeekTarget = {
    row,
    open,
    close,
    panel: () => (panel.hidden ? null : panel),
    beside: () => placement === 'side',
  }
  registerSectionPeek(target)
  disposers.set(row, () => unregisterSectionPeek(target))

  panel.addEventListener('pointerover', (e) => {
    const cell = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-flip]') : null
    // Between cells the last one stays lit: no flicker while sweeping.
    if (cell?.dataset.flip) lightSection(cell.dataset.flip)
  })
  panel.addEventListener('pointerleave', () => lightSection(null))
  panel.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a')) closeSectionPeek(target, true)
  })

  // A segment opens its section (the row's link would open the first one).
  spine.addEventListener('click', (e) => {
    const seg = (e.target as Element).closest<HTMLElement>('.nsm-seg')
    if (!seg?.dataset.href || e.button !== 0) return
    e.preventDefault()
    closeSectionPeek(target, true)
    if (e.ctrlKey || e.metaKey || e.shiftKey) window.open(seg.dataset.href, '_blank', 'noopener')
    else navigate(seg.dataset.href)
  })

  // Keyboard: focus on the row opens its peek, Tab goes on into the cells, Escape closes it.
  link.addEventListener('focus', () => {
    if (!refocusing && link.matches(':focus-visible')) openSectionPeekNow(target)
    refocusing = false
  })
  row.addEventListener('focusout', (e) => {
    if (!(e.relatedTarget instanceof Node) || !row.contains(e.relatedTarget)) closeSectionPeek(target, true)
  })
  row.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return
    e.stopPropagation()
    closeSectionPeek(target, true)
    if (document.activeElement !== link) {
      refocusing = true
      link.focus()
    }
  })
}
