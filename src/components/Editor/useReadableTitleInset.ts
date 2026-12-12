import { useLayoutEffect, useState } from 'react'

/**
 * Readable width: the note's title + date block starts where the text starts — the left edge of
 * the reading column. That edge comes from CSS the block can't see (the ProseMirror's padding,
 * which moves with the TOC, the floating sidebar and the folded toolbar; the column centred in
 * what's left; the scrollbar), so it is measured and written as `--title-inset` on the block,
 * relative to its own left edge; the rows read it as their left padding.
 *
 * Re-measured when the block or the text's content box resizes (window, split, scrollbar, and
 * every padding change shrinks the content box) and when `contentKey` changes: the editor
 * remounting (note, section, text mode) or the font size (the column is 52em of it, with no
 * resize). Per instance: each pane measures its own editor.
 */
export function useReadableTitleInset(enabled: boolean, contentKey: string) {
  const [block, setBlock] = useState<HTMLElement | null>(null)
  const [pane, setPane] = useState<HTMLElement | null>(null)

  useLayoutEffect(() => {
    if (!enabled || !block || !pane) return
    // Text mode: the textarea centres the column with its own padding. Markdown mode: the
    // blocks are centred with max-width: --readable-col inside the ProseMirror's padding.
    const content = pane.querySelector<HTMLElement>(
      'textarea.raw-editor, .editor-scroll > .prose-editor > .ProseMirror',
    )
    if (!content) return

    const measure = () => {
      const style = getComputedStyle(content)
      const padL = parseFloat(style.paddingLeft) || 0
      let left = content.getBoundingClientRect().left + content.clientLeft + padL
      if (content.tagName !== 'TEXTAREA') {
        const col = parseFloat(style.getPropertyValue('--readable-col'))
        const inner = content.clientWidth - padL - (parseFloat(style.paddingRight) || 0)
        if (col > 0) left += Math.max(0, (inner - col) / 2)
      }
      const inset = Math.max(0, left - block.getBoundingClientRect().left)
      block.style.setProperty('--title-inset', `${inset}px`)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(block)
    observer.observe(content)
    return () => {
      observer.disconnect()
      block.style.removeProperty('--title-inset')
    }
  }, [enabled, block, pane, contentKey])

  return { titleBlockRef: setBlock, editorPaneRef: setPane }
}
