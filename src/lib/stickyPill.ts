// Measures of the folded sticky ("pill"), in CSS px. main only gets the resulting sizes
// (electron/stickyPill.ts does the geometry of the window); the rest is Sticky/sticky.css,
// which takes them as variables.

export const PILL_HEIGHT = 31
/** Room its buttons add when it expands (minimize + close, and the gap to the title). */
export const PILL_SLOT = 46
/** Padding of the title. The right one leaves room for the section's triangle. */
export const PILL_PAD_LEFT = 12
export const PILL_PAD_RIGHT = 16
/** At rest; expanded it is PILL_SLOT wider (266). */
export const PILL_MAX_WIDTH = 220
// Something to point at when the title is a letter or two.
const PILL_MIN_TITLE = 16

export type PillSide = 'left' | 'right'

/** Rest width of a pill whose title measures `titleWidth`, and whether the title is cut. */
export function pillWidth(titleWidth: number): { width: number; truncated: boolean } {
  const pad = PILL_PAD_LEFT + PILL_PAD_RIGHT
  const natural = Math.max(PILL_MIN_TITLE, Math.ceil(titleWidth)) + pad
  return { width: Math.min(PILL_MAX_WIDTH, natural), truncated: natural > PILL_MAX_WIDTH }
}

/**
 * Where the rest area starts inside the window. Mirror of `pillFrame` + `pillOffset`
 * (electron/stickyPill.ts): room for the buttons on both sides except on Linux, and on Windows
 * a hidden margin of 6 DIPs (hence the zoom: it isn't a size of the page).
 */
export function pillStart(side: PillSide, platform: string, zoom: number): { x: number; y: number } {
  const margin = platform === 'win32' ? 6 / zoom : 0
  return { x: margin + (platform !== 'linux' || side === 'right' ? PILL_SLOT : 0), y: margin }
}
