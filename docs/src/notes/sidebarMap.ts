// Section cells of the open note in the sidebar, capped at two rows as in the app (OpenSectionMap in
// src/components/Sidebar/NoteSectionMap.tsx): every cell is measured at its natural width on a
// hidden layer, planSectionMap (./lib/sectionMap.ts, the app's module) decides how many fit, and
// the rest fold into a "+N" cell that unfolds them; a chevron folds them back. The open section
// always stays visible (visibleSectionIndices moves it in place of the last visible one; a visual
// move only). Without JS every cell shows, wrapping freely.

import { planSectionMap, visibleSectionIndices } from './lib/sectionMap'

/** Rows of the open note's cells (OPEN_MAP_MAX_ROWS in the app). */
const MAX_ROWS = 2
/** `gap` of .nsm-map. */
const GAP = 3

export interface SidebarMapLabels {
  moreSections: { one: string; other: string }
  lessSections: string
}

const CHEVRON_UP =
  '<svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>'

export function initSidebarMap(map: HTMLElement, labels: SidebarMapLabels, reduceMotion: MediaQueryList) {
  const cells = Array.from(map.querySelectorAll<HTMLAnchorElement>(':scope > a.nsm-cell'))
  const total = cells.length
  const measureBox = document.createElement('div')
  measureBox.className = 'nsm-measure'
  measureBox.setAttribute('aria-hidden', 'true')
  const measureRow = document.createElement('div')
  measureBox.appendChild(measureRow)
  map.after(measureBox)

  const pill = document.createElement('button')
  pill.type = 'button'
  pill.className = 'nsm-cell nsm-pill'

  let expanded = false
  let signature = ''

  const activeIndex = () => cells.findIndex((c) => c.hasAttribute('aria-current'))

  /** Natural widths of every cell (in its current state) and of the widest "+N". */
  const measure = () => {
    measureRow.replaceChildren(
      ...cells.map((c) => {
        const clone = c.cloneNode(true) as HTMLElement
        clone.removeAttribute('href')
        clone.removeAttribute('data-flip')
        clone.querySelector('.nsm-label-text')?.remove()
        clone.hidden = false
        return clone
      }),
    )
    const more = document.createElement('span')
    more.className = 'nsm-cell nsm-pill'
    more.textContent = `+${total}`
    measureRow.appendChild(more)
    return Array.from(measureRow.children, (el) => el.getBoundingClientRect().width)
  }

  const render = () => {
    if (total === 0) return
    const widths = measure()
    const open = activeIndex()
    const plan = planSectionMap({
      tabWidths: widths.slice(0, total),
      pinned: open >= 0 ? [open] : [],
      moreWidth: widths[total],
      containerWidth: map.getBoundingClientRect().width,
      gap: GAP,
      maxRows: MAX_ROWS,
    })
    const folded = plan.overflowing && !expanded
    const shown = folded
      ? visibleSectionIndices(total, open >= 0 ? [open] : [], plan.visibleCount)
      : cells.map((_, i) => i)
    const next = `${plan.overflowing}|${expanded}|${shown.join(',')}`
    if (next === signature) return
    const wasHidden = new Set(cells.filter((c) => c.hidden))
    const hadFocus = document.activeElement === pill
    signature = next

    const hidden = cells.filter((_, i) => !shown.includes(i))
    cells.forEach((c) => (c.hidden = hidden.includes(c)))
    if (folded) {
      const n = hidden.length
      const label = (n === 1 ? labels.moreSections.one : labels.moreSections.other).replace('{count}', String(n))
      pill.textContent = `+${n}`
      pill.title = label
      pill.setAttribute('aria-label', label)
      pill.setAttribute('aria-expanded', 'false')
    } else if (plan.overflowing) {
      pill.innerHTML = CHEVRON_UP
      pill.title = labels.lessSections
      pill.setAttribute('aria-label', labels.lessSections)
      pill.setAttribute('aria-expanded', 'true')
    }
    // Visible cells in display order, the pill, then the hidden ones (keyboard order = what's seen).
    map.replaceChildren(...shown.map((i) => cells[i]), ...(plan.overflowing ? [pill] : []), ...hidden)
    if (hadFocus && plan.overflowing) pill.focus()
    if (!reduceMotion.matches) {
      shown.forEach((i) => {
        if (wasHidden.has(cells[i])) cells[i].animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' })
      })
    }
  }

  pill.addEventListener('click', () => {
    expanded = !expanded
    render()
  })

  // The sidebar's width (window, the mobile panel) and late font loads change what fits.
  let width = -1
  let alive = true
  const observer = new ResizeObserver(() => {
    const w = map.getBoundingClientRect().width
    if (w === width) return
    width = w
    render()
  })
  observer.observe(map)
  document.fonts?.ready.then(() => { if (alive) { signature = ''; render() } })

  return {
    /** The open section changed (its cell is wider and must stay visible). Synchronous. */
    refresh: () => render(),
    /** The map leaves the page (another note opened). */
    destroy: () => { alive = false; observer.disconnect() },
  }
}

export type SidebarMap = ReturnType<typeof initSidebarMap>
