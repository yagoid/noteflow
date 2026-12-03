import type { ReactNode } from 'react'
import { SectionTitle } from './ui'
import { TONE_TEXT } from './statusTone'

// The building blocks of Settings → Agent tasks (AgentsPanel.tsx, AgentRemoteRows.tsx). No boxes:
// the groups are separated by the panel's own dividers (`.settings-rows`) and their rows by space.

/** One group of options under a sober title, with an optional one-line hint under it. */
export function AgentSettingsGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section>
      <SectionTitle>{title}</SectionTitle>
      {hint && <p className="-mt-2 mb-4 text-[11px] font-mono text-text-muted leading-relaxed">{hint}</p>}
      <div className="flex flex-col gap-5">{children}</div>
    </section>
  )
}

/**
 * One option: its label with the hint under it on the left, its control on the right (top-aligned,
 * so a long hint wraps beside it; in a narrow window the control drops under the text). `children`
 * go under the hint, as wide as the text (a text field, a list, notes); `warning` says what is
 * wrong with the value, in the warning colour.
 */
export function AgentSettingRow(
  { label, hint, warning, control, children }: { label: string; hint?: string; warning?: string; control?: ReactNode; children?: ReactNode },
) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-[220px] flex-1">
        <p className="text-xs font-mono font-medium text-text">{label}</p>
        {hint && <p className="mt-1 text-[11px] font-mono text-text-muted leading-relaxed">{hint}</p>}
        {children && <div className="mt-2 flex flex-col gap-1.5">{children}</div>}
        {warning && <p className={`mt-1.5 text-[11px] font-mono leading-relaxed ${TONE_TEXT.warn}`} role="status">{warning}</p>}
      </div>
      {control && <div className="flex-shrink-0 flex items-center">{control}</div>}
    </div>
  )
}

/** A quieter line under a row's hint (a note, a requirement). `warn`: something that stops Run. */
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
