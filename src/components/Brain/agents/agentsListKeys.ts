import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { agentListStep } from '../../../lib/agentTaskList'

/**
 * The keys of a surface holding the list of handed-over tasks (AgentsTaskGroups):
 * its own (nothing goes past it), the arrows move between the rows.
 */
export function stepAgentsListRows(e: ReactKeyboardEvent<HTMLElement>): void {
  e.stopPropagation()
  const rows = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.agent-tasklist-row'))
  const next = agentListStep(rows.indexOf(document.activeElement as HTMLButtonElement), rows.length, e.key)
  if (next === null) return
  e.preventDefault()
  rows[next].focus()
  rows[next].scrollIntoView?.({ block: 'nearest' })
}
