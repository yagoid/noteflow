import { useEffect, useState, type RefObject } from 'react'
import { Check, Copy, Monitor, Play } from 'lucide-react'
import { useT } from '../../../i18n/useT'
import { plural, tf } from '../../../i18n/format'
import { OWN_KEYS_PROPS } from '../../../lib/keyScope'
import { agentEffortPreset, agentModelPreset } from '../../../lib/agentRun'
import type { AgentTaskSettings } from '../../../lib/agentTasks'
import type { AgentRemoteRunPlan } from '../../../lib/agentRemote'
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
import { agentRemoteAllRequested, useAgentRemoteHosts, useAgentRunVisible } from '../../Editor/useAgentTask'

// The ▾ of the column's Run (SPEC § 5 and § 8): first what to run — only the
// focused project, or every project with something queued; then, with paired
// computers (Settings → Agent tasks → Computers you can run on), "Run on
// <computer>" for the focused project's queue, one row each (also where Run
// itself is not offered: asking launches nothing here) — then how the
// agents work. The settings are the ones of Settings → Agent tasks and of
// the editor's Run ▾, the same rows (Editor/AgentRunSettingsRows.tsx) on the
// same surface as that ▾ (`.agent-queue-pop`): only where they are shown
// changes. "When finished", "Git" and "Reports" join them here.
// The "Run on <computer>" rows send only the queued tasks without a pending request (`remote`,
// useAgentRemoteRunPlan): a request leaves the line `queued` until that computer claims it, and
// asking again meanwhile would run it twice. Every one requested: the rows say so, disabled.
// The row of the focused project ends in a copy icon: the same tasks as a
// prompt to paste in an agent (Copy prompt), next to what Run would do with them.

/** How long the copy icon says "copied" (the editor's Copy prompt says it as long). */
const COPIED_MS = 1600

export function AgentRunMenu({ menuRef, noteId, projectName, projectQueued, allQueued, running, onRunProject, onRunAll, onCopyProject, requesting = null, onRequestProject, remote }: {
  menuRef: RefObject<HTMLDivElement | null>
  noteId: string
  projectName: string
  projectQueued: number
  allQueued: number
  running: boolean
  onRunProject: () => void
  onRunAll: () => void
  /** Copies the prompt of the project's queued tasks; true when it was copied. */
  onCopyProject: () => Promise<boolean>
  /** The computer being asked right now (its row says so), null when none. */
  requesting?: string | null
  /** Asks paired computer `hostId` to run the project's queued tasks. Without it, no "Run on …" rows. */
  onRequestProject?: (hostId: string) => void
  /**
   * What "Run on …" sends (the queued tasks without a pending request) and whether agent.md has
   * been read (`ready`: before that the rows wait). Without it, the whole queue (`projectQueued`).
   */
  remote?: AgentRemoteRunPlan & { ready: boolean }
}) {
  const t = useT()
  const s = t.brain.agents
  const a = t.settings.agents
  const r = t.editor.agentTask.remote
  const runVisible = useAgentRunVisible()
  // "Run on another computer": one row per paired computer (also where Run itself is not offered).
  const hosts = useAgentRemoteHosts()
  const remoteRows = onRequestProject ? hosts : []
  const remoteCount = remote ? remote.runnable.length : projectQueued
  const allRequested = remote ? agentRemoteAllRequested(t, remote) : null
  const modelAgent = useAgentTasksStore((st) => agentModelPreset(st.settings))
  const effortAgent = useAgentTasksStore((st) => agentEffortPreset(st.settings))
  const onFinish = useAgentTasksStore((st) => st.settings.onFinish)
  const commit = useAgentTasksStore((st) => st.settings.commit)
  const setSettings = useAgentTasksStore((st) => st.setSettings)
  const failed = (what: string) => (err: unknown) => console.error(`Failed to change ${what}:`, err)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(id)
  }, [copied])
  const copyHint = copied ? t.editor.agentTask.promptCopied : plural(s.copyOnly, projectQueued, { project: projectName })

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
          <div className="av-rr-pair">
            <button type="button" className="av-rr" disabled={running || requesting !== null || projectQueued === 0} onClick={onRunProject}>
              <Play size={11} aria-hidden />
              <span className="av-rr-name">{tf(s.runOnly, { project: projectName })}</span>
              <em>{projectQueued}</em>
            </button>
            <button
              type="button"
              className={`av-rr-copy${copied ? ' is-copied' : ''}`}
              disabled={projectQueued === 0}
              title={copyHint}
              aria-label={copyHint}
              onClick={() => { void onCopyProject().then((ok) => { if (ok) setCopied(true) }) }}
            >
              {copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
            </button>
          </div>
          <button type="button" className="av-rr" disabled={running || requesting !== null || allQueued === 0} onClick={onRunAll}>
            <Play size={11} aria-hidden />
            <span className="av-rr-name">{s.runAll}</span>
            <em>{allQueued}</em>
          </button>
        </div>
      )}
      {remoteRows.length > 0 && (
        <div className="av-runrows av-runrows--remote">
          {remoteRows.map((h) => (
            <button
              key={h.hostId}
              type="button"
              className="av-rr"
              disabled={running || requesting !== null || remoteCount === 0 || remote?.ready === false}
              title={allRequested ? allRequested.hint : remoteCount > 0 ? plural(s.runOnHint, remoteCount, { project: projectName, host: h.name }) : s.runNothing}
              onClick={() => onRequestProject?.(h.hostId)}
            >
              <Monitor size={12} aria-hidden />
              <span className="av-rr-name" aria-live="polite">
                {requesting === h.hostId ? r.requesting : allRequested ? allRequested.text : tf(r.runOn, { host: h.name })}
              </span>
              {!allRequested && <em>{remoteCount}</em>}
            </button>
          ))}
        </div>
      )}
      {runVisible && <AgentRunWithRow />}
      {runVisible && modelAgent && <AgentModelRow key={`model-${modelAgent}`} agent={modelAgent} />}
      {runVisible && effortAgent && <AgentEffortRow key={`effort-${effortAgent}`} agent={effortAgent} />}
      <AgentBatchRow />
      <AgentChoiceRow<AgentTaskSettings['onFinish']>
        label={a.onFinish}
        hint={a.onFinishHint}
        options={[
          { value: 'review', label: a.onFinishReview },
          { value: 'check', label: a.onFinishCheck },
        ]}
        value={onFinish}
        onChange={(value) => { void setSettings({ onFinish: value }).catch(failed('what happens when a task is finished')) }}
      />
      <AgentChoiceRow<'no' | 'yes'>
        label={a.commit}
        hint={a.commitHint}
        options={[
          { value: 'no', label: a.commitNo },
          { value: 'yes', label: a.commitYes },
        ]}
        value={commit ? 'yes' : 'no'}
        onChange={(value) => { void setSettings({ commit: value === 'yes' }).catch(failed('the git commit setting')) }}
      />
      <AgentDiscardRow />
      {runVisible && <AgentFolderRow noteId={noteId} />}
    </div>
  )
}
