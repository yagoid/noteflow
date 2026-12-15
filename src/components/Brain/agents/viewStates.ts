import type { AgentViewState } from '../../../lib/agentsView'
import { AGENT_ACCEPTED, AGENT_NO_SIGNAL } from '../../../lib/agentTasks'
import type { AgentBoxKind } from '../../Editor/AgentGlyphs'

// The states of the agents view as its pieces draw and name them: the card, the
// detail and the console.

/** The box drawn for each state of the view (the editor's AgentTaskBoxGlyph). */
export const VIEW_BOX: Record<AgentViewState, AgentBoxKind> = {
  open: 'open', queued: 'queued', accepted: 'accepted', running: 'running', waiting: 'waiting', review: 'review',
  failed: 'failed', interrupted: 'interrupted', 'no-signal': 'no-signal', done: 'done', unknown: 'open',
}

/** The i18n key of a state's words (brain.agents.states). */
export const VIEW_STATE_WORDS = {
  open: 'open', queued: 'queued', accepted: 'accepted', running: 'running', waiting: 'waiting', review: 'review', failed: 'failed',
  interrupted: 'interrupted', 'no-signal': 'noSignal', done: 'done', unknown: 'unknown',
} as const satisfies Record<AgentViewState, string>

/**
 * The state of a task as the editor's helpers read it (agentReportActions,
 * agentThread, agentCanSend…): null without a marker; a done task unticked by
 * hand (the view's `open` with a marker) is `done`; `no-signal` and `accepted` as the editor
 * spells them; an unknown one as written.
 */
export function editorDisplayState(task: { id: string | null; state: AgentViewState; lineState: string | null }): string | null {
  if (!task.id) return null
  if (task.state === 'open') return 'done'
  if (task.state === 'no-signal') return AGENT_NO_SIGNAL
  if (task.state === 'accepted') return AGENT_ACCEPTED
  if (task.state === 'unknown') return task.lineState
  return task.state
}
