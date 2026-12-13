import { useLayoutEffect } from 'react'
import { notifySidebarAnchors } from '../Sidebar/sidebarAnchor'

/**
 * The note header inside the editor's scroller (Editor's `header`: the title + date block, then
 * the pinned toolbar row). It scrolls away with the text, so what sits outside the scroller and
 * used to start below it reads its height from CSS vars written on the scroller's wrapper
 * (`anchor`, the floating sidebar's content anchor):
 *
 * - `--note-title-h`: the title block alone. The scroll range over which the toolbar and the
 *   agent queue bar turn into floating pills (index.css § note header), and the agent layer's
 *   offset back to the scroller's top.
 * - `--note-head-h`: title block + toolbar row, where the text starts at rest. The TOC and the
 *   floating sidebar's mini-view start there, as they did when the header sat above the scroller.
 * - `--agent-bar-room`: the room the title row keeps for the agent queue bar, which lives in a
 *   sticky layer of its own (it floats on once the title has gone).
 * - `--ftb-float-shift` / `--ftb-float-max`: how far left the floating toolbar pill moves, and
 *   how narrow it gets (it then scrolls sideways), so it never runs under the agent pill on the
 *   same line. Zero / unbounded while there is room for both centred.
 *
 * `onTitleHeight` hands the title block's height to NoteEditor, whose chat tab (outside the
 * scroller, it never scrolls away) spans that band so the chat panel hangs where it did.
 */
export function useNoteHead(
  anchor: HTMLElement | null,
  enabled: boolean,
  layoutKey: string,
  onTitleHeight?: (px: number) => void,
) {
  useLayoutEffect(() => {
    if (!enabled || !anchor) return
    const scroller = anchor.querySelector<HTMLElement>(':scope > .editor-scroll')
    const head = scroller?.querySelector<HTMLElement>(':scope > .note-head')
    if (!scroller || !head) return
    const toolbar = scroller.querySelector<HTMLElement>(':scope > .ftb-bar')
    const strip = toolbar?.querySelector<HTMLElement>(':scope > .ftb-strip') ?? null
    const cells = strip?.querySelector<HTMLElement>(':scope > .ftb-scroll') ?? null
    const layer = scroller.querySelector<HTMLElement>(':scope > .note-head-float')
    const agent = layer?.querySelector<HTMLElement>('.agent-float') ?? null
    let lastHead = -1
    let lastTitle = -1
    const set = (name: string, value: string) => {
      if (anchor.style.getPropertyValue(name) !== value) anchor.style.setProperty(name, value)
    }

    const measure = () => {
      const title = head.offsetHeight
      const total = title + (toolbar?.offsetHeight ?? 0)
      const bar = Math.ceil(agent?.firstElementChild?.getBoundingClientRect().width ?? 0)
      set('--note-title-h', `${title}px`)
      set('--note-head-h', `${total}px`)
      // The title row's flex gap (gap-2) only counts while there is a bar.
      set('--agent-bar-room', bar > 0 ? `${bar + 8}px` : '0px')
      // Floating toolbar vs agent pill, in the toolbar row's content box. The strip's natural
      // width is its cells' scrollWidth plus its padding (the animated max-width doesn't change it).
      let shift = 0
      let max = '100%'
      if (toolbar && strip && cells && layer && bar > 0) {
        const tb = getComputedStyle(toolbar)
        const padL = parseFloat(tb.paddingLeft) || 0
        const row = toolbar.clientWidth - padL - (parseFloat(tb.paddingRight) || 0)
        const sp = getComputedStyle(strip)
        const pill = Math.min(cells.scrollWidth + (parseFloat(sp.paddingLeft) || 0) + (parseFloat(sp.paddingRight) || 0), row)
        // Free up to the agent pill's left edge (bar + its 3px padding; the layer's right padding
        // already keeps the chat tab's room), less a 12px gap between the two pills.
        const free = toolbar.clientWidth - (parseFloat(getComputedStyle(layer).paddingRight) || 0) - bar - 3 - 12 - padL
        const over = Math.max(0, (row + pill) / 2 - free)
        if (over <= (row - pill) / 2) {
          shift = over
        } else {
          // Not even flush left: narrower, from the row's left edge to the gap.
          const width = Math.max(0, Math.floor(free))
          shift = (row - width) / 2
          max = `${width}px`
        }
      }
      set('--ftb-float-shift', `${Math.ceil(shift)}px`)
      set('--ftb-float-max', max)
      if (total !== lastHead) {
        lastHead = total
        notifySidebarAnchors()
      }
      if (title !== lastTitle) {
        lastTitle = title
        onTitleHeight?.(title)
      }
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(head)
    if (toolbar) observer.observe(toolbar)
    if (cells) observer.observe(cells)
    if (agent) observer.observe(agent)
    return () => {
      observer.disconnect()
      for (const name of ['--note-title-h', '--note-head-h', '--agent-bar-room', '--ftb-float-shift', '--ftb-float-max']) {
        anchor.style.removeProperty(name)
      }
      notifySidebarAnchors()
    }
  }, [anchor, enabled, layoutKey, onTitleHeight])
}
