import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { ChevronDown } from 'lucide-react'
import { useT } from '../../i18n/useT'
import { tf } from '../../i18n/format'
import { useDismiss } from '../Brain/agents/useDismiss'
import { SnippetsButton } from './SnippetsButton'
import { TableButton } from './TableButton'
import { BlockList, LinkField, ToolCell } from './toolbarParts'
import { pressProps, useHoverOpen, useToolbarItems } from './toolbarItems'

// Hover delays of the narrow row's line-type dropdown (same feel as the folded card).
const OPEN_DELAY = 140
const CLOSE_DELAY = 200

// Geometry of the row (editorToolbar.css: .ftb-cell, .ftb-cell-chevron, .ftb-group, .ftb-strip),
// to know without measuring whether every line type fits.
const CELL = 30
const CHEVRON = 16
const CELL_GAP = 2
const GROUP_GAP = 10
const STRIP_PAD = 3
const groupWidth = (cells: number) => cells * CELL + (cells - 1) * CELL_GAP

interface ToolbarProps {
  editor: Editor
  /** The note editor's row, which floats as a pill once scrolled and is compact then, whatever the
   *  width: both forms of the line types are drawn and the scroll morphs one into the other
   *  (index.css § note header). */
  morphOnScroll?: boolean
}

/**
 * The formatting toolbar, always visible (Settings → Editor → Formatting toolbar): one row
 * under the note title, above the text, which starts below it. Once the title scrolls away the
 * row sticks to the top of the editor as a floating pill over the text (index.css § note
 * header). Groups of icon cells — line type, format, insert, and a quiet one with undo / redo / settings / the
 * pin, which folds it (ToolbarLineTag.tsx). No band nor divider: the row sits on the editor
 * background. When the row doesn't fit, the line types fold into one cell with a dropdown and
 * the row scrolls sideways, its edges faded.
 */
export function EditorToolbar({ editor, morphOnScroll = false }: ToolbarProps) {
  const t = useT()
  const { kind, blocks, formatting, insert, quiet, link } = useToolbarItems(editor)
  const barRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const oneRef = useRef<HTMLButtonElement>(null)
  const dropRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(Number.POSITIVE_INFINITY)
  const drop = useHoverOpen(OPEN_DELAY, CLOSE_DELAY)
  const current = blocks.find((b) => b.id === kind) ?? blocks[0]
  const quietCells = quiet(true)

  // The whole row with every line type: insert has the table and the snippets' two cells too.
  const fullWidth = groupWidth(blocks.length) + groupWidth(formatting.length)
    + groupWidth(insert.length + 2) + CELL_GAP + CHEVRON + groupWidth(quietCells.length) + 3 * GROUP_GAP + 2 * STRIP_PAD
  // Too narrow at rest: compact for good. Wide enough in the note editor: both forms, morphed by
  // the scroll. Either way the compact cell and its dropdown exist.
  const narrow = width < fullWidth
  const morph = morphOnScroll && !narrow
  const compact = narrow || morph

  const updateFades = useCallback(() => {
    const sc = scrollRef.current
    if (!sc) return
    sc.classList.toggle('fade-start', sc.scrollLeft > 1)
    sc.classList.toggle('fade-end', sc.scrollLeft + sc.clientWidth < sc.scrollWidth - 1)
  }, [])

  // The dropdown hangs under the compact cell, wherever the row is scrolled to.
  // Measured on screen: the strip can be scrolled sideways and moved aside (the floating pill).
  const placeDrop = useCallback(() => {
    const bar = barRef.current
    const one = oneRef.current
    if (!bar || !one || !dropRef.current) return
    dropRef.current.style.left = `${Math.max(0, one.getBoundingClientRect().left - bar.getBoundingClientRect().left)}px`
  }, [])

  useEffect(() => {
    const sc = scrollRef.current
    const bar = barRef.current
    if (!sc || !bar) return
    // The room is the bar's: the cells' strip is only as wide as its cells (the floating pill).
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(bar)
      setWidth(bar.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0))
      updateFades()
    })
    observer.observe(bar)
    observer.observe(sc)
    // A vertical wheel scrolls the row sideways while it overflows.
    const onWheel = (e: WheelEvent) => {
      if (sc.scrollWidth <= sc.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      sc.scrollLeft += e.deltaY
      e.preventDefault()
    }
    const onScroll = () => { updateFades(); placeDrop() }
    sc.addEventListener('wheel', onWheel, { passive: false })
    sc.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      observer.disconnect()
      sc.removeEventListener('wheel', onWheel)
      sc.removeEventListener('scroll', onScroll)
    }
  }, [updateFades, placeDrop])

  const dropOpen = compact && drop.open
  // After a switch to or from compact, the fades and the dropdown's place change with the row.
  useLayoutEffect(() => {
    updateFades()
    placeDrop()
  }, [compact, dropOpen, updateFades, placeDrop])
  useDismiss(dropOpen, [oneRef, dropRef], () => drop.setOpen(false))
  const hoverDrop = { onMouseEnter: () => drop.hover(true), onMouseLeave: () => drop.hover(false) }
  const oneTitle = tf(t.editor.toolbar.lineType, { name: current.name })

  return (
    <div ref={barRef} className="ftb ftb-bar" role="toolbar" aria-label={t.editor.toolbar.label}>
      {/* The strip (the floating pill) holds the row that scrolls sideways: its faded edges stay
          inside the pill's ring and shadow. */}
      <div className="ftb-strip">
      <div ref={scrollRef} className="ftb-scroll">
        {compact && (
          <div className={`ftb-group${morph ? ' ftb-morph-one' : ''}`} role="group" aria-label={t.editor.toolbar.groupBlocks}>
            <button
              ref={oneRef}
              type="button"
              {...pressProps(() => drop.setOpen(!drop.open))}
              {...hoverDrop}
              title={oneTitle}
              aria-label={oneTitle}
              aria-haspopup="true"
              aria-expanded={dropOpen}
              className="ftb-cell ftb-one"
            >
              <current.Icon size={15} />
              <ChevronDown size={12} />
            </button>
          </div>
        )}
        {!narrow && (
          <div
            className={`ftb-group${morph ? ' ftb-morph-blocks' : ''}`}
            role="group"
            aria-label={t.editor.toolbar.groupBlocks}
            style={morph ? { '--ftb-blocks-w': `${groupWidth(blocks.length)}px` } as React.CSSProperties : undefined}
          >
            {blocks.map((item) => <ToolCell key={item.id} item={item} />)}
          </div>
        )}
        <div className="ftb-group" role="group" aria-label={t.editor.toolbar.groupFormat}>
          {formatting.map((item) => <ToolCell key={item.id} item={item} />)}
        </div>
        <div className="ftb-group" role="group" aria-label={t.editor.toolbar.groupInsert}>
          <TableButton editor={editor} />
          {insert.map((item) => <ToolCell key={item.id} item={item} />)}
          <SnippetsButton editor={editor} />
        </div>
        <div className="ftb-group is-quiet">
          {quietCells.map((item) => <ToolCell key={item.id} item={item} />)}
        </div>
      </div>
      </div>

      {compact && (
        <div
          ref={dropRef}
          {...hoverDrop}
          className={`ftb-pop ftb-drop${dropOpen ? ' is-open' : ''}`}
        >
          <BlockList blocks={blocks} onPick={() => drop.setOpen(false)} />
        </div>
      )}

      <LinkField link={link} className="ftb-link-row" />
    </div>
  )
}
