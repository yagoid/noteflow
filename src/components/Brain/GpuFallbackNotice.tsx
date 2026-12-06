import { useState, type CSSProperties } from 'react'
import { Loader2, RotateCw, X } from 'lucide-react'
import { useT } from '../../i18n/useT'

// Dismissed for the rest of the app session (the brain view remounts on every open), per variant:
// dismissing "unavailable" doesn't hide a later "lost".
const dismissed = new Set<'lost' | 'unavailable'>()

/**
 * The brain shows 2D although 3D is chosen, because graphics acceleration is gone
 * (useGpuAcceleration). Top left, just under the header line: in Brain mode under the title, in
 * Agents mode under the view's own header and within the brain's column (the projects start at
 * the column's edge — the same width the agents view computes as --av-wl), in narrow within the
 * band of brain. Text over the 2D graph on a wash of the brain's own background, marked by an
 * amber rule: it asks for nothing urgent, it explains. One action (restart), dismiss as an icon.
 * Under the agents view's layer (z 5, click-through where it has no pieces): the header's task
 * list drops over it.
 */
export function GpuFallbackNotice({ lost, agents, narrow }: { lost: boolean; agents: boolean; narrow: boolean }) {
  const t = useT()
  const variant = lost ? 'lost' : 'unavailable'
  const [, setDismissals] = useState(0)
  const [restarting, setRestarting] = useState(false)
  if (dismissed.has(variant)) return null

  const place: CSSProperties = agents && !narrow
    ? { top: 52, left: 18, width: 'min(300px, calc(clamp(22%, 100% - 882px, 35%) - 36px))' }
    : { top: 44, left: 16, width: 'min(300px, calc(100% - 32px))' }

  const restart = () => {
    setRestarting(true)
    const relaunch = window.noteflow?.relaunchApp?.()
    if (relaunch) relaunch.catch(() => setRestarting(false))
    else setRestarting(false)
  }

  return (
    <div
      role="status"
      className="absolute z-[4] flex gap-2 pl-3 pr-1.5 py-2 rounded-r-md border-l-2 border-accent-3 backdrop-blur-[6px] motion-safe:animate-group-peek-in"
      style={{ ...place, background: 'rgb(var(--bg-editor) / 0.82)' }}
    >
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-mono text-text">{t.brain.gpu.title}</p>
        <p className="mt-0.5 text-[11px] leading-snug text-text-muted">{lost ? t.brain.gpu.lost : t.brain.gpu.unavailable}</p>
        <button
          onClick={restart}
          disabled={restarting}
          className="mt-1.5 -ml-1.5 flex items-center gap-1.5 px-1.5 py-0.5 rounded text-[11px] font-mono text-text hover:bg-text/10 transition-colors disabled:opacity-60"
        >
          {restarting ? <Loader2 size={11} className="animate-spin" /> : <RotateCw size={11} />}
          {restarting ? t.brain.gpu.restarting : t.brain.gpu.restart}
        </button>
      </div>
      <button
        onClick={() => { dismissed.add(variant); setDismissals((n) => n + 1) }}
        title={t.brain.gpu.dismiss}
        aria-label={t.brain.gpu.dismiss}
        className="self-start flex items-center justify-center w-5 h-5 rounded text-text-muted/70 hover:text-text hover:bg-text/10 transition-colors"
      >
        <X size={12} />
      </button>
    </div>
  )
}
