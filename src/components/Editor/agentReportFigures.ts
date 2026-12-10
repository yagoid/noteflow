import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import { useT } from '../../i18n/useT'
import { THEMES } from '../../lib/themes'
import { drawingFromHtmlData, drawingHtmlDataFromElement, drawingText } from '../../lib/drawing/drawingBlock'
import { drawingPreview } from '../../lib/drawing/drawingPreview'
import { getWindowRole } from '../../stores/notesStore'
import { useThemeStore } from '../../stores/themeStore'
import './agentTasks.css'

// The pictures of an agent's report: what `noteflow task finish` embedded —
// screenshots as data: images, Excalidraw / Mermaid diagrams as drawing blocks
// (`.agents/context/editor/drawing.md`). htmlFromMarkdown gives a drawing as its
// text (a static report has no node view): useAgentReportFigures draws it with
// the editor's own static preview (lib/drawing/drawingPreview.ts; never in a
// sticky, which does not load Excalidraw) and opens any picture larger on a
// click or Enter (AgentFigureViewer.tsx). Used by the report menu
// (AgentReportPopover) and the task's detail in the agents view
// (AgentTaskDetail). Docs: `.agents/context/agent-tasks/ui.md` § "Ficheros cambiados, informe del agente
// e imágenes".

/** The class of the larger view: a press inside it is not "outside" the report that opened it. */
export const AGENT_FIGURE_VIEWER_CLASS = 'agent-figure-viewer'

let openViewers = 0
/** Is a picture of a report open larger? Its Escape is its own: the report around it stays open. */
export function agentFigureViewerOpen(): boolean {
  return openViewers > 0
}
/** AgentFigureViewer: one more open (+1) or one fewer (-1). */
export function countAgentFigureViewer(delta: 1 | -1): void {
  openViewers = Math.max(0, openViewers + delta)
}

export type AgentReportFigure = { kind: 'image'; src: string; label: string; caption: string } | { kind: 'drawing'; svg: string; label: string }

const FIGURE_SELECTOR = 'img, .agent-report-drawing'

/**
 * The pictures of the report rendered in `ref` from `html`: its drawings drawn,
 * every picture focusable and opened larger by `onClick` / `onKeyDown` (each
 * says whether it took the event) as `figure`. `onLayout` runs whenever a picture changes
 * the height of the report (an image loaded, a drawing drawn).
 */
export function useAgentReportFigures(ref: RefObject<HTMLElement | null>, html: string, onLayout?: () => void): {
  onClick: (e: ReactMouseEvent<HTMLElement>) => boolean
  onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => boolean
  /** The picture open larger (render AgentFigureViewer with it), and how it closes. */
  figure: AgentReportFigure | null
  closeFigure: () => void
} {
  const t = useT()
  const s = t.editor.agentTask.figures
  const themeId = useThemeStore((st) => st.activeThemeId)
  const dark = (THEMES.find((th) => th.id === themeId)?.colorScheme ?? 'dark') === 'dark'
  const [figure, setFigure] = useState<AgentReportFigure | null>(null)
  const onLayoutRef = useRef(onLayout)
  useEffect(() => { onLayoutRef.current = onLayout })

  useEffect(() => {
    const root = ref.current
    if (!root || !html) return
    let alive = true
    for (const img of root.querySelectorAll<HTMLImageElement>('img')) {
      img.tabIndex = 0
      img.title = s.viewLarger
    }
    const onLoad = (e: Event) => { if (e.target instanceof HTMLImageElement) onLayoutRef.current?.() }
    root.addEventListener('load', onLoad, true)
    if (getWindowRole() !== 'sticky') {
      for (const el of root.querySelectorAll<HTMLElement>('div[data-type="drawing"]')) {
        el.querySelector(':scope > .agent-report-drawing')?.remove()
        el.classList.remove('is-drawn')
        const data = drawingHtmlDataFromElement(el)
        const block = drawingFromHtmlData(data)
        if (!block) continue
        drawingPreview(data, dark).then((preview) => {
          if (!alive || preview.empty || !el.isConnected) return
          const pic = document.createElement('div')
          pic.className = 'agent-report-drawing'
          pic.tabIndex = 0
          pic.title = s.viewLarger
          pic.setAttribute('role', 'img')
          pic.setAttribute('aria-label', drawingText(block).slice(0, 300) || s.drawing)
          pic.innerHTML = preview.svg
          el.appendChild(pic)
          el.classList.add('is-drawn')
          onLayoutRef.current?.()
        }, () => { /* it stays as its text */ })
      }
    }
    return () => {
      alive = false
      root.removeEventListener('load', onLoad, true)
    }
  }, [ref, html, dark, s.viewLarger, s.drawing])

  const figureAt = useCallback((target: EventTarget | null): AgentReportFigure | null => {
    const root = ref.current
    const el = target instanceof Element ? target.closest(FIGURE_SELECTOR) : null
    if (!root || !el || !root.contains(el)) return null
    if (el instanceof HTMLImageElement) return { kind: 'image', src: el.src, label: el.alt.trim() || s.image, caption: el.alt.trim() }
    return { kind: 'drawing', svg: el.innerHTML, label: el.getAttribute('aria-label') || s.drawing }
  }, [ref, s.image, s.drawing])

  const onClick = useCallback((e: ReactMouseEvent<HTMLElement>): boolean => {
    const found = figureAt(e.target)
    if (!found) return false
    e.preventDefault()
    setFigure(found)
    return true
  }, [figureAt])

  const onKeyDown = useCallback((e: ReactKeyboardEvent<HTMLElement>): boolean => {
    if (e.key !== 'Enter' && e.key !== ' ') return false
    const found = e.target === e.currentTarget ? null : figureAt(e.target)
    if (!found) return false
    e.preventDefault()
    e.stopPropagation()
    setFigure(found)
    return true
  }, [figureAt])

  const closeFigure = useCallback(() => setFigure(null), [])
  return { onClick, onKeyDown, figure, closeFigure }
}
