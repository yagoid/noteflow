import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { NodeSelection } from '@tiptap/pm/state'
import { useT } from '../../i18n/useT'
import { tf } from '../../i18n/format'
import { LINE_TAG_GLYPH, lineTone, placeLineCard } from '../../lib/lineTag'
import { useDismiss } from '../Brain/agents/useDismiss'
import { SnippetsButton } from './SnippetsButton'
import { TableButton } from './TableButton'
import { BlockList, LinkField, ToolCell } from './toolbarParts'
import { pressProps, useHoverOpen, useToolbarItems } from './toolbarItems'

/** Height (px) of the tag; its CSS (.ftb-tag) has the same. */
const TAG_HEIGHT = 19
/** Hover delays (ms): brushing past the tag doesn't pop the card; moving from the tag to the card doesn't close it. */
const OPEN_DELAY = 140
const CLOSE_DELAY = 200
/** Below this editor width the card stacks its two columns and lists the line types as icons. */
const CARD_WIDE_MIN = 420

interface ToolbarLineTagProps {
  editor: Editor
  /** The editor's scroller: the tag and the card are placed in its parent (Editor.tsx's
   *  positioning context), over the text, and follow the cursor line as it scrolls. */
  scrollRef: RefObject<HTMLDivElement | null>
}

/**
 * The formatting toolbar, folded (Settings → Editor → Formatting toolbar). No bar: a small tag
 * in the left margin, level with the cursor line, shows the kind of line (¶, H1, •…) with a
 * 1 px line of its colour family on its right edge. Hovering or clicking it opens a card over
 * the text — the line types with their names; format, insert and the quiet row (undo, redo,
 * settings, the pin, which pins the toolbar back as a row) — that closes on leaving it, Escape
 * or a click elsewhere. It never takes the editor's focus nor moves the text (the editor keeps
 * room for the tag in its left padding: `.line-tag-on`, editorToolbar.css).
 */
export function ToolbarLineTag({ editor, scrollRef }: ToolbarLineTagProps) {
  const t = useT()
  const { kind, blocks, formatting, insert, quiet, link } = useToolbarItems(editor)
  const tagRef = useRef<HTMLButtonElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const hover = useHoverOpen(OPEN_DELAY, CLOSE_DELAY)
  const [focusWithin, setFocusWithin] = useState(false)
  // The table picker / menu, the snippets menu / modal and the link field live outside the
  // card (portals) or take the focus: the card stays open while one of them is.
  const [tableOpen, setTableOpen] = useState(false)
  const [snippetsOpen, setSnippetsOpen] = useState(false)
  const subOpen = tableOpen || snippetsOpen || link.open
  const open = hover.open || focusWithin || subOpen
  const openRef = useRef(open)
  const pointerInsideRef = useRef(false)
  // The first placement is instant: otherwise the tag slides down from top: 0 on mount.
  const placedRef = useRef(false)
  const [narrow, setNarrow] = useState(false)

  // Puts the tag level with the cursor line, left of the line's column (and of a task's ⋮⋮
  // handle or a checklist's progress rail), and the card next to it while open. `animate`:
  // the cursor moved (the tag glides); a scroll or a resize places it at once.
  const position = useCallback((animate: boolean) => {
    const scroller = scrollRef.current
    const area = scroller?.parentElement
    const tag = tagRef.current
    if (!area || !tag || editor.isDestroyed) return
    const hide = () => tag.classList.add('is-hidden')
    const { view, state } = editor
    const areaRect = area.getBoundingClientRect()
    const sel = state.selection
    const pos = sel instanceof NodeSelection ? sel.from : sel.head
    let lineTop: number
    let lineBottom: number
    if (sel instanceof NodeSelection) {
      const dom = view.nodeDOM(sel.from)
      if (!(dom instanceof HTMLElement)) return hide()
      const r = dom.getBoundingClientRect()
      lineTop = r.top
      lineBottom = Math.min(r.bottom, r.top + 28)
    } else {
      try {
        const c = view.coordsAtPos(pos)
        lineTop = c.top
        lineBottom = c.bottom
      } catch {
        return hide()
      }
    }
    const $pos = state.doc.resolve(pos)
    const block = view.nodeDOM($pos.depth > 0 ? $pos.before(1) : pos)
    if (!(block instanceof HTMLElement)) return hide()
    // A code block's node view wraps a narrower, centred box (Readable width).
    const column = block.classList.contains('code-block-node')
      ? block
      : block.querySelector<HTMLElement>('.code-block-node') ?? block
    let right = column.getBoundingClientRect().left - areaRect.left - 8
    const at = view.domAtPos(pos).node
    const start = at instanceof Element ? at : at.parentElement
    for (let li = start?.closest('li[data-node-view-wrapper]') ?? null; li && block.contains(li);
      li = li.parentElement?.closest('li[data-node-view-wrapper]') ?? null) {
      const handle = li.querySelector(':scope > .task-drag-handle')
      if (handle) right = Math.min(right, handle.getBoundingClientRect().left - areaRect.left - 4)
    }
    const rail = block.querySelector(':scope > .task-progress.is-fit')
    if (rail) right = Math.min(right, rail.getBoundingClientRect().left - areaRect.left - 6)

    const top = Math.round((lineTop + lineBottom) / 2 - areaRect.top - TAG_HEIGHT / 2)
    const left = Math.max(4, Math.round(right - tag.offsetWidth))
    tag.classList.toggle('is-instant', !animate)
    tag.classList.toggle('is-hidden', top < 0 || top + TAG_HEIGHT > area.clientHeight)
    tag.style.top = `${top}px`
    tag.style.left = `${left}px`

    setNarrow(area.clientWidth < CARD_WIDE_MIN)
    const card = cardRef.current
    if (card && openRef.current) {
      const place = placeLineCard({
        tagTop: top, tagLeft: left, tagWidth: tag.offsetWidth, tagHeight: TAG_HEIGHT,
        cardWidth: card.offsetWidth, cardHeight: card.offsetHeight,
        areaWidth: area.clientWidth, areaHeight: area.clientHeight,
      })
      card.style.top = `${place.top}px`
      card.style.left = `${place.left}px`
    }
  }, [editor, scrollRef])

  // After each render: the toolbar re-renders on every editor transaction (cursor moved,
  // line converted, text typed), and when the card opens or switches layout.
  useLayoutEffect(() => {
    openRef.current = open
    position(placedRef.current)
    placedRef.current = true
  })

  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    let frame = 0
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; position(false) })
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(scroller)
    observer.observe(editor.view.dom)
    scroller.addEventListener('scroll', schedule, { passive: true })
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [editor, scrollRef, position])

  // A picker, menu or the link field closed: the card goes too unless the pointer is on it.
  useEffect(() => {
    if (!subOpen && !pointerInsideRef.current) hover.setOpen(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subOpen])

  // Escape or a press outside closes it (not while a picker or menu of its own is open: that
  // one closes first). With the focus in the card, it goes back to the text.
  useDismiss(open && !subOpen, [tagRef, cardRef], () => {
    const active = document.activeElement
    hover.setOpen(false)
    if (active && (cardRef.current?.contains(active) || tagRef.current === active)) editor.commands.focus()
  })

  const enter = () => { pointerInsideRef.current = true; hover.hover(true) }
  const leave = () => { pointerInsideRef.current = false; hover.hover(false) }
  const current = blocks.find((b) => b.id === kind) ?? blocks[0]
  const tagLabel = tf(t.editor.toolbar.lineTag, { name: current.name })

  return (
    <div
      className="ftb contents"
      onFocus={() => setFocusWithin(true)}
      onBlur={(e) => {
        const next = e.relatedTarget as Node | null
        if (!tagRef.current?.contains(next) && !cardRef.current?.contains(next)) setFocusWithin(false)
      }}
    >
      <button
        ref={tagRef}
        type="button"
        {...pressProps(() => hover.setOpen(true))}
        onMouseEnter={enter}
        onMouseLeave={leave}
        title={tagLabel}
        aria-label={tagLabel}
        aria-haspopup="true"
        aria-expanded={open}
        data-tone={lineTone(kind)}
        className={`ftb-tag${open ? ' is-hot' : ''}`}
      >
        {LINE_TAG_GLYPH[kind]}
      </button>

      <div
        ref={cardRef}
        role="toolbar"
        aria-label={t.editor.toolbar.label}
        onMouseEnter={enter}
        onMouseLeave={leave}
        className={`ftb-pop ftb-card${open ? ' is-open' : ''}${narrow ? ' is-narrow' : ''}`}
      >
        <BlockList blocks={blocks} />
        <div className="ftb-card-side">
          <p className="ftb-card-label">{t.editor.toolbar.groupFormat}</p>
          <div className="ftb-group" role="group" aria-label={t.editor.toolbar.groupFormat}>
            {formatting.map((item) => <ToolCell key={item.id} item={item} />)}
          </div>
          <p className="ftb-card-label">{t.editor.toolbar.groupInsert}</p>
          <div className="ftb-group" role="group" aria-label={t.editor.toolbar.groupInsert}>
            <TableButton editor={editor} onOpenChange={setTableOpen} />
            {insert.map((item) => <ToolCell key={item.id} item={item} />)}
            <SnippetsButton editor={editor} onOpenChange={setSnippetsOpen} />
          </div>
          <div className="ftb-group is-quiet">
            {quiet(false).map((item) => <ToolCell key={item.id} item={item} />)}
          </div>
        </div>
        <LinkField link={link} className="ftb-link-card" />
      </div>
    </div>
  )
}
