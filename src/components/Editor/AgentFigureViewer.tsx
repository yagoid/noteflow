import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useT } from '../../i18n/useT'
import { OWN_KEYS_PROPS } from '../../lib/keyScope'
import { AGENT_FIGURE_VIEWER_CLASS, countAgentFigureViewer, type AgentReportFigure } from './agentReportFigures'
import './agentTasks.css'

/**
 * A picture of an agent's report (agentReportFigures.ts), larger, over the
 * whole window: as big as it is, up to what fits. Any click, Escape or the ✕
 * closes it and the focus goes back to where it was (the picture).
 */
export function AgentFigureViewer({ figure, onClose }: { figure: AgentReportFigure; onClose: () => void }) {
  const t = useT()
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })

  useEffect(() => {
    countAgentFigureViewer(1)
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onCloseRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      countAgentFigureViewer(-1)
      window.removeEventListener('keydown', onKey, true)
      back?.focus({ preventScroll: true })
    }
  }, [])

  return createPortal(
    <div
      className={AGENT_FIGURE_VIEWER_CLASS}
      role="dialog"
      aria-modal="true"
      aria-label={figure.label}
      // Its events are its own: not the report's (React bubbles them up the tree that opened it).
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); onClose() }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Tab') { e.preventDefault(); closeRef.current?.focus() }
      }}
      {...OWN_KEYS_PROPS}
    >
      <button ref={closeRef} type="button" className="agent-figure-viewer-close" title={t.common.close} aria-label={t.common.close}>
        <X size={18} aria-hidden />
      </button>
      <figure className={`agent-figure-viewer-pic is-${figure.kind}`}>
        {figure.kind === 'image'
          ? <img src={figure.src} alt={figure.label} />
          : <div role="img" aria-label={figure.label} dangerouslySetInnerHTML={{ __html: figure.svg }} />}
        {figure.kind === 'image' && figure.caption && <figcaption>{figure.caption}</figcaption>}
      </figure>
    </div>,
    document.body,
  )
}
