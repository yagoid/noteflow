import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Minus, X } from 'lucide-react'
import { closeWindowAfterSaving } from '../../stores/notesStore'
import { useThemeStore } from '../../stores/themeStore'
import { colorChannels } from '../../lib/tagColors'
import { PILL_HEIGHT, PILL_SLOT, pillStart, type PillSide } from '../../lib/stickyPill'
import { useT } from '../../i18n/useT'
import type { GroupColor } from '../../types'
import { useHover, useStickyBackground, useStickyDrag, useStickyOpacity } from './stickyHooks'
import { measurePill } from './measurePill'
import './sticky.css'

const REST_OPACITY = 0.85

/**
 * The folded sticky: the note's title and, pointed at (or with keyboard focus), its minimize
 * and close buttons. A click anywhere else unfolds it and a drag moves it. Everything is laid
 * out for the expanded width, in fixed positions; expanding only reveals more of it (on
 * Windows main animates the window's region, elsewhere it is the surface's CSS).
 */
export function StickyPill({ title, color, ready, entering, unfolding, onUnfold }: {
  title: string
  color: GroupColor
  /** `title` is the note's, not a placeholder while it loads. */
  ready: boolean
  /** Folded by the user just now (it fades in with the fold), not opened as a pill. */
  entering: boolean
  unfolding: boolean
  onUnfold: () => void
}) {
  const t = useT()
  const platform = window.noteflow.platform
  const themeId = useThemeStore((s) => s.activeThemeId)
  const fontOverride = useThemeStore((s) => s.fontOverride)
  const [layout, setLayout] = useState<{ side: PillSide; settled: boolean }>({ side: 'right', settled: false })
  const [measured, setMeasured] = useState(() => measurePill(title))
  const [hovered, setHovered] = useHover()
  const [keyboardFocus, setKeyboardFocus] = useState(false)
  const drag = useStickyDrag()
  const { isDragging } = drag
  const rootRef = useRef<HTMLDivElement>(null)
  // Last pointer seen over the pill, and whether main has told since that it left.
  const pointerRef = useRef<{ type: string; x: number; y: number; left: boolean } | null>(null)

  useEffect(() => window.noteflow.onStickyPillLayout(setLayout), [])

  // Mouse only: touch and pen don't move the cursor main looks at.
  useEffect(() => window.noteflow.onStickyPillLeft(() => {
    const pointer = pointerRef.current
    if (!pointer || pointer.left || pointer.type !== 'mouse' || isDragging()) return
    pointer.left = true
    setHovered(false)
  }), [isDragging, setHovered])

  // Measured again when the title or its font changes, web fonts arriving late included.
  useLayoutEffect(() => {
    const measure = () => {
      const next = measurePill(title)
      setMeasured((prev) => (prev.size.width === next.size.width && prev.truncated === next.truncated ? prev : next))
      window.noteflow.stickyPillSize(next.size, ready)
    }
    measure()
    document.fonts.addEventListener('loadingdone', measure)
    return () => document.fonts.removeEventListener('loadingdone', measure)
  }, [title, ready, themeId, fontOverride])

  const expanded = layout.settled && !unfolding && (hovered || keyboardFocus)
  useEffect(() => { window.noteflow.stickyPillExpand(expanded) }, [expanded])
  const opacityStyle = useStickyOpacity(expanded || unfolding ? 1 : REST_OPACITY)
  useStickyBackground(unfolding ? '--bg-editor' : '--bg-0')
  const start = pillStart(layout.side, platform, window.noteflow.getUiZoom())

  const enter = (e: ReactPointerEvent) => {
    const { pointerType: type, screenX: x, screenY: y } = e
    const last = pointerRef.current
    // Not a pointer coming back: the page re-evaluates hover at the last position it knows.
    if (last?.left && last.type === type && Math.hypot(x - last.x, y - last.y) < 1) return
    pointerRef.current = { type, x, y, left: false }
    // Not while folding: the window shrinks away under the pointer.
    if (layout.settled) setHovered(true)
  }

  return (
    <div
      ref={rootRef}
      className="sticky-pill"
      data-side={layout.side}
      data-expanded={expanded || undefined}
      data-entering={entering || undefined}
      data-unfolding={unfolding || undefined}
      data-region={platform === 'win32' || undefined}
      style={{
        ...opacityStyle,
        '--pill-h': `${PILL_HEIGHT}px`,
        '--pill-w': `${measured.size.width}px`,
        '--pill-start': `${start.x}px`,
        '--pill-top': `${start.y}px`,
        '--pill-slot': `${PILL_SLOT}px`,
        '--pill-color': `rgb(${colorChannels(color)})`,
      } as React.CSSProperties}
      onPointerEnter={enter}
      onPointerMove={enter}
      onPointerLeave={() => { if (!isDragging()) setHovered(false) }}
      onFocus={(e) => setKeyboardFocus(e.target.matches(':focus-visible'))}
      onBlur={(e) => { if (!rootRef.current?.contains(e.relatedTarget)) setKeyboardFocus(false) }}
    >
      <div className="sticky-pill-surface" />
      <button
        type="button"
        className="sticky-pill-main"
        title={measured.truncated ? `${title}\n${t.sticky.unfold}` : t.sticky.unfold}
        aria-label={`${title}: ${t.sticky.unfold}`}
        {...drag.handlers}
        onClick={() => { if (!drag.wasDrag()) onUnfold() }}
      />
      <span className="sticky-pill-title" aria-hidden>{title}</span>
      <span className="sticky-pill-corner" aria-hidden />
      <span className="sticky-pill-corner is-far" aria-hidden />
      <div className="sticky-pill-buttons">
        <button
          type="button"
          className="text-text-muted hover:text-text hover:bg-surface-2"
          onClick={() => {
            setHovered(false, true)
            window.noteflow.minimize()
          }}
          title={t.sticky.minimize}
          aria-label={t.sticky.minimize}
        >
          <Minus size={13} />
        </button>
        <button
          type="button"
          className="text-text-muted hover:text-red hover:bg-red/10"
          onClick={() => void closeWindowAfterSaving()}
          title={t.sticky.close}
          aria-label={t.sticky.close}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  )
}
