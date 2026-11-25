import { PILL_HEIGHT, PILL_SLOT, pillWidth } from '../../lib/stickyPill'

/**
 * Size of the pill of a note (CSS px) and whether its title is cut. Measured outside the
 * layout, in the font of `.sticky-pill-title` (sticky.css): the fold itself is told the size,
 * before the pill is rendered.
 */
export function measurePill(title: string) {
  const span = document.createElement('span')
  span.className = 'sticky-pill-measure'
  span.textContent = title
  document.body.appendChild(span)
  const { width, truncated } = pillWidth(span.getBoundingClientRect().width)
  span.remove()
  return { size: { width, height: PILL_HEIGHT, slot: PILL_SLOT }, truncated }
}
