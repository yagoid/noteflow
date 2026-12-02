import type { RefObject } from 'react'
import { Play } from 'lucide-react'
import { useT } from '../../../i18n/useT'
import { tf } from '../../../i18n/format'
import { OWN_KEYS_PROPS } from '../../../lib/keyScope'
import { agentEffortPreset, agentModelPreset } from '../../../lib/agentRun'
import type { AgentTaskSettings } from '../../../lib/agentTasks'
import { useAgentTasksStore } from '../../../stores/agentTasksStore'
import {
  AgentBatchRow,
  AgentChoiceRow,
  AgentDiscardRow,
  AgentEffortRow,
  AgentFolderRow,
  AgentModelRow,
  AgentRunWithRow,
} from '../../Editor/AgentRunSettingsRows'
import { useAgentRunVisible } from '../../Editor/useAgentTask'

// The ▾ of the column's Run (SPEC § 5 and § 8): first what to run — only the
// focused project, or every project with something queued — then how the
// agents work. The settings are the ones of Settings → AI → Agent tasks and of
// the editor's Run ▾, the same rows (Editor/AgentRunSettingsRows.tsx) on the
// same surface as that ▾ (`.agent-queue-pop`): only where they are shown
// changes. "When finished", "Git" and "Reports" join them here.

export function AgentRunMenu({ menuRef, noteId, projectName, projectQueued, allQueued, running, onRunProject, onRunAll }: {
  menuRef: RefObject<HTMLDivElement | null>
  noteId: string
  projectName: string
  projectQueued: number
  allQueued: number
  running: boolean
  onRunProject: () => void
  onRunAll: () => void
}) {
  const t = useT()
  const s = t.brain.agents
  const a = t.settings.ai
  const runVisible = useAgentRunVisible()
  const modelAgent = useAgentTasksStore((st) => agentModelPreset(st.settings))
  const effortAgent = useAgentTasksStore((st) => agentEffortPreset(st.settings))
  const onFinish = useAgentTasksStore((st) => st.settings.onFinish)
  const commit = useAgentTasksStore((st) => st.settings.commit)
  const setSettings = useAgentTasksStore((st) => st.setSettings)
  const failed = (what: string) => (err: unknown) => console.error(`Failed to change ${what}:`, err)

  return (
    <div
      ref={menuRef}
      className="agent-queue-pop av-runmenu"
      role="dialog"
      aria-label={t.editor.agentTask.run.more}
      onKeyDown={(e) => e.stopPropagation()}
      {...OWN_KEYS_PROPS}
    >
      {runVisible && (
        <div className="av-runrows">
          <button type="button" className="av-rr" disabled={running || projectQueued === 0} onClick={onRunProject}>
            <Play size={11} aria-hidden />
            <span className="av-rr-name">{tf(s.runOnly, { project: projectName })}</span>
            <em>{projectQueued}</em>
          </button>
          <button type="button" className="av-rr" disabled={running || allQueued === 0} onClick={onRunAll}>
            <Play size={11} aria-hidden />
            <span className="av-rr-name">{s.runAll}</span>
            <em>{allQueued}</em>
          </button>
        </div>
      )}
      {runVisible && <AgentRunWithRow />}
      {runVisible && modelAgent && <AgentModelRow key={`model-${modelAgent}`} agent={modelAgent} />}
      {runVisible && effortAgent && <AgentEffortRow key={`effort-${effortAgent}`} agent={effortAgent} />}
      <AgentBatchRow />
      <AgentChoiceRow<AgentTaskSettings['onFinish']>
        label={a.agentOnFinish}
        hint={a.agentOnFinishHint}
        options={[
          { value: 'review', label: a.agentOnFinishReview },
          { value: 'check', label: a.agentOnFinishCheck },
        ]}
        value={onFinish}
        onChange={(value) => { void setSettings({ onFinish: value }).catch(failed('what happens when a task is finished')) }}
      />
      <AgentChoiceRow<'no' | 'yes'>
        label={a.agentCommit}
        hint={a.agentCommitHint}
        options={[
          { value: 'no', label: a.agentCommitNo },
          { value: 'yes', label: a.agentCommitYes },
        ]}
        value={commit ? 'yes' : 'no'}
        onChange={(value) => { void setSettings({ commit: value === 'yes' }).catch(failed('the git commit setting')) }}
      />
      <AgentDiscardRow />
      {runVisible && <AgentFolderRow noteId={noteId} />}
    </div>
  )
}
