import { useT } from '../../../i18n/useT'
import { isMac } from '../../../lib/platform'
import { useAgentsViewStore } from '../../../stores/agentsViewStore'
import { agentRunFeedback } from '../../Editor/useAgentTask'
import { addAgentViewTask, runAgentViewTasks } from './agentsViewActions'
import { useAgentsScene } from './sceneContext'

// Adding a task from the agents view (SPEC § 7 "Alta de tarea"): written queued
// at the end of its section, above the ticked tasks its last list ends with
// (lib/agentsViewEdit.ts → agentAddTask), the brain answers with a ripple on
// the note, and — Ctrl/⌘+Enter — it is run right away. Used by the fields of AgentTaskField.

/** The modifier of "queue and run", as the keyboard of this machine names it. */
export const RUN_MOD = isMac ? '⌘' : 'Ctrl'

/**
 * Adds a task (agentsViewActions → addAgentViewTask) and, with `run`, runs it;
 * what happened goes to the view's notice. True when the task was written.
 */
export function useAddAgentTask(): (noteId: string, sectionId: string, text: string, run: boolean) => Promise<boolean> {
  const t = useT()
  const scene = useAgentsScene()
  const setNotice = useAgentsViewStore((s) => s.setNotice)
  return async (noteId, sectionId, text, run) => {
    const added = await addAgentViewTask(noteId, sectionId, text).catch((err) => {
      console.error('Agents view: failed to add a task:', err)
      return null
    })
    if (!added) {
      setNotice({ text: t.brain.agents.add.failed, tone: 'warn' })
      return false
    }
    scene.current?.fireWave(noteId)
    const key = added.ref?.key
    // The new card comes into view once the column has drawn it.
    if (key) setTimeout(() => document.querySelector(`.av-fan [data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' }), 60)
    if (run) {
      const outcome = await runAgentViewTasks(noteId, [added.id])
      if (outcome.kind === 'terminal' || outcome.kind === 'app') scene.current?.fireWave(noteId)
      setNotice(agentRunFeedback(t, outcome))
    }
    return true
  }
}

