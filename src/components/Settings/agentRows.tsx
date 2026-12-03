import type { ReactNode } from 'react'
import { TONE_TEXT } from './statusTone'

// Small pieces of Settings → Agent tasks (AgentsPanel.tsx, AgentRemoteRows.tsx), whose rows are
// SettingsRow (ui.tsx) without an icon: the notes under a row and the look of its fields.

/** A quieter line under a row (a note, a requirement). `warn`: something that stops Run, or a value that won't work. */
export function AgentNote({ children, warn = false }: { children: ReactNode; warn?: boolean }) {
  return (
    <p className={`text-[11px] font-mono leading-relaxed ${warn ? TONE_TEXT.warn : 'text-text-muted/80'}`} role={warn ? 'status' : undefined}>
      {children}
    </p>
  )
}

/** Text field of these rows (a model, a name, a command). */
export const AGENT_FIELD =
  'bg-surface-2 border border-border rounded-lg px-2 py-1 text-[11px] font-mono text-text outline-none focus:border-text/30 transition-colors'
