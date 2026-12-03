import type { ReactNode } from 'react'
import { TONE_TEXT } from './statusTone'

// The rows of Settings → AI → "Your notes and AI" (AiPanel.tsx).

/** One "label | description | control" row of the section (the assistant form's 112px label
 *  column); the control sits at the end of the same line. `warning`: said in place of the
 *  description (what is wrong with the control's value). */
export function NotesRow(
  { label, description, warning, children }: { label: string; description: string; warning?: string; children?: ReactNode },
) {
  return (
    <div className="grid items-center grid-cols-[112px_minmax(0,1fr)_auto] gap-3 px-3.5 py-3">
      <span className="text-xs font-mono font-semibold text-text">{label}</span>
      {warning ? (
        <p className={`min-w-0 text-[11px] font-mono leading-relaxed ${TONE_TEXT.warn}`} role="status">{warning}</p>
      ) : (
        <p className="min-w-0 text-[11px] font-mono text-text-muted leading-relaxed">{description}</p>
      )}
      {children ? <div className="flex items-center justify-end">{children}</div> : <span />}
    </div>
  )
}
