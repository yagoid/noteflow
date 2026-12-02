import type { ReactNode } from 'react'
import { TONE_TEXT } from './statusTone'

// The rows of Settings → AI → "Your notes and AI" (AiPanel.tsx) and of the agent-task options
// hanging from its switch (AgentRemoteRows.tsx too).

/** Grid of an option hanging from a switch (inside AgentSubRows): a narrower label column,
 *  compact vertical padding, and the guide's own left padding. */
export const NESTED_ROW = 'grid-cols-[100px_minmax(0,1fr)_auto] gap-x-3 pl-3 py-[7px]'

/** One "label | description | control" row of the section (the assistant form's 112px label
 *  column); the control sits at the end of the same line. `nested`: an option hanging from a
 *  switch row (AgentSubRows) — compact, narrower label, one weight lighter. `warning`: said in
 *  place of the description (what is wrong with the control's value). */
export function NotesRow(
  { label, description, warning, nested = false, children }: { label: string; description: string; warning?: string; nested?: boolean; children?: ReactNode },
) {
  return (
    <div className={`grid items-center ${nested ? NESTED_ROW : 'grid-cols-[112px_minmax(0,1fr)_auto] gap-3 px-3.5 py-3'}`}>
      <span className={`text-xs font-mono text-text ${nested ? 'font-medium' : 'font-semibold'}`}>{label}</span>
      {warning ? (
        <p className={`min-w-0 text-[11px] font-mono leading-relaxed ${TONE_TEXT.warn}`} role="status">{warning}</p>
      ) : (
        <p className="min-w-0 text-[11px] font-mono text-text-muted leading-relaxed">{description}</p>
      )}
      {children ? <div className="flex items-center justify-end">{children}</div> : <span />}
    </div>
  )
}
