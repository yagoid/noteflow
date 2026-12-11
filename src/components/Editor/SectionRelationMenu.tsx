import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Copy, Unlink, type LucideIcon } from 'lucide-react'
import { useT } from '../../i18n/useT'
import { menuKeyAction, placeMenu, stepFocus } from '../../lib/tableControls'

export type SectionRelationMenuAction = 'open' | 'inline' | 'card' | 'copy' | 'remove'

interface SectionRelationMenuProps {
  /** Where the right click happened (viewport coordinates). */
  x: number
  y: number
  /** The link is shown as a card (marks "Card" in "View as"). */
  card: boolean
  /** The target section exists: "Open section" is offered. */
  canOpen: boolean
  /** The editor is editable: "View as" and "Remove link" are offered. */
  editable: boolean
  onAction: (action: SectionRelationMenuAction) => void
  onClose: () => void
}

/**
 * Right-click menu of a section link (SectionRelationView): open the section, view it
 * inline or as a card, copy its markdown, remove it. Works like the table menu
 * (TableMenu.tsx): a portal placed at the pointer inside the window; the focus stays in
 * the editor (mousedown + preventDefault), so ↑/↓/Enter/Esc are read in the capture
 * phase on `window` and never reach ProseMirror; a click outside, a scroll or a resize
 * closes it.
 */
export function SectionRelationMenu({ x, y, card, canOpen, editable, onAction, onClose }: SectionRelationMenuProps) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [focus, setFocus] = useState(-1)

  // The entries the keyboard walks, in order (the two "View as" cells included).
  const items: SectionRelationMenuAction[] = [
    ...(canOpen ? ['open' as const] : []),
    ...(editable ? ['inline' as const, 'card' as const] : []),
    'copy',
    ...(editable ? ['remove' as const] : []),
  ]
  const focused = items[focus]

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const next = placeMenu({ left: x, top: y, right: x, bottom: y }, { width: el.offsetWidth, height: el.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }, 'point')
    setPos((p) => (p && p.left === next.left && p.top === next.top ? p : next))
  }, [x, y])

  // The listeners below read these through refs: registered once per menu.
  const live = useRef({ items, focus, onAction, onClose })
  useEffect(() => { live.current = { items, focus, onAction, onClose } })

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = menuKeyAction(e)
      if (action === 'pass') return
      if (action === 'dismiss') { live.current.onClose(); return }
      e.preventDefault()
      e.stopPropagation()
      if (action === 'close') live.current.onClose()
      else if (action === 'run') {
        const item = live.current.items[live.current.focus]
        if (item) live.current.onAction(item)
        else live.current.onClose()
      } else setFocus((f) => stepFocus(f, live.current.items.length, action === 'next' ? 1 : -1))
    }
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node)) return
      live.current.onClose()
    }
    const close = () => live.current.onClose()
    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('mousedown', onMouseDown, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('mousedown', onMouseDown, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [])

  const item = (action: SectionRelationMenuAction, Icon: LucideIcon, label: string, hint?: string) => (
    <button
      type="button"
      role="menuitem"
      className={`section-relation-menu-item${focused === action ? ' is-focused' : ''}`}
      onMouseEnter={() => setFocus(items.indexOf(action))}
      onClick={() => onAction(action)}
    >
      <Icon size={14} aria-hidden />
      {label}
      {hint && <span className="section-relation-menu-hint">{hint}</span>}
    </button>
  )

  const look = (action: 'inline' | 'card', label: string) => (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={card === (action === 'card')}
      className={focused === action ? 'is-focused' : undefined}
      onMouseEnter={() => setFocus(items.indexOf(action))}
      onClick={() => onAction(action)}
    >
      <span className={`section-relation-menu-pic is-${action}`} aria-hidden />
      {label}
    </button>
  )

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={t.editor.sectionLink.menuLabel}
      className="section-relation-menu"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      onMouseDown={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {canOpen && (
        <>
          {item('open', ArrowUpRight, t.editor.sectionLink.openSection, t.editor.sectionLink.openHint)}
          <hr />
        </>
      )}
      {editable && (
        <>
          <div className="section-relation-menu-label">{t.editor.sectionLink.viewAs}</div>
          <div className="section-relation-menu-look" role="group" aria-label={t.editor.sectionLink.viewAs}>
            {look('inline', t.editor.sectionLink.viewInline)}
            {look('card', t.editor.sectionLink.viewCard)}
          </div>
          <hr />
        </>
      )}
      {item('copy', Copy, t.editor.sectionLink.copyLink)}
      {editable && item('remove', Unlink, t.editor.sectionLink.removeLink)}
    </div>,
    document.body,
  )
}
