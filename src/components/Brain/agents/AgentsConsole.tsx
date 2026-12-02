import { useState, type RefObject } from 'react'
import { useT } from '../../../i18n/useT'
import { plural } from '../../../i18n/format'
import { OWN_KEYS_PROPS } from '../../../lib/keyScope'
import { agentPercent } from '../../../lib/agentTaskUi'
import type { AgentViewProject, AgentViewTask } from '../../../lib/agentsView'
import { useAgentTasksStore } from '../../../stores/agentTasksStore'
import { useAgentsViewStore } from '../../../stores/agentsViewStore'
import { AgentStateGlyph } from '../../Editor/AgentGlyphs'
import { AgentTaskField } from './AgentTaskField'
import { RUN_MOD, useAddAgentTask } from './useAddAgentTask'

// Bottom left of the agents view (SPEC § 7): the console of who works now — one
// lane per task an agent is running, of ANY project (its title, its percent, a
// thin bar; a press opens it). Only `running` as shown: a task with no recent
// signal ('no signal') is not working — the header's pill and its ganglion tell
// it apart — and under it the prompt: the field of a new task
// (AgentTaskField: Enter to the queue, Ctrl/⌘+Enter and run, Shift+Enter a new
// line) with where it goes, "in [Project ▾] / [Section ▾]". The section menu
// lists EVERY section of the note, also those the view leaves out for having no
// task (the new task shows it). Changing the project focuses it. `/` brings the
// focus here from anywhere in the view (AgentsView). Hidden while a task's
// detail is open (the view's CSS).

export function AgentsConsole({ projects, focused, promptRef }: {
  projects: readonly AgentViewProject[]
  focused: AgentViewProject | null
  promptRef: RefObject<HTMLTextAreaElement | null>
}) {
  const t = useT()
  const s = t.brain.agents
  const byId = useAgentTasksStore((st) => st.byId)
  const focusProject = useAgentsViewStore((st) => st.focusProject)
  const selectTask = useAgentsViewStore((st) => st.selectTask)
  const add = useAddAgentTask()
  // The section chosen per project (kept while the focus goes elsewhere and back).
  const [picked, setPicked] = useState<Record<string, string>>({})

  const lanes: Array<{ project: AgentViewProject; task: AgentViewTask }> = projects.flatMap((project) =>
    project.tasks.filter((task) => task.state === 'running').map((task) => ({ project, task })))
  // "<Agent> works on N tasks" when one agent has them all; else how many run.
  const agents = new Set(lanes.map(({ task }) => (task.id ? byId[task.id]?.meta.agent?.trim() : '') || ''))
  const agent = agents.size === 1 ? [...agents][0] : ''

  const sectionId = focused
    ? (focused.allSections.some((sec) => sec.id === picked[focused.noteId]) ? picked[focused.noteId] : focused.sections[0]?.id ?? focused.allSections[0]?.id)
    : undefined

  return (
    <div className="av-dock">
      <div className="av-lead av-glass" role="group" aria-label={s.console.label}>
        <div className={`av-lead-h${lanes.length > 0 ? ' is-on' : ''}`}>
          <span className={`agent-tone--${lanes.length > 0 ? 'running' : 'open'}`} aria-hidden>
            <AgentStateGlyph tone={lanes.length > 0 ? 'running' : 'queued'} size={13} />
          </span>
          <span className="av-lead-t">
            {lanes.length === 0 ? s.console.idle
              : agent ? plural(s.console.agentWorks, lanes.length, { agent }) : plural(s.console.working, lanes.length)}
          </span>
        </div>
        {lanes.map(({ project, task }) => {
          const percent = task.id ? agentPercent(byId[task.id]?.meta) : null
          return (
            <button
              key={`${task.noteId}:${task.key}`}
              type="button"
              className="av-lane"
              title={`${task.title}\n${project.title.trim() || t.common.untitled} · ${s.console.open}`}
              onClick={() => {
                focusProject(task.noteId)
                selectTask({ noteId: task.noteId, key: task.key })
              }}
            >
              <span>{task.title || t.editor.agentTask.untitled}</span>
              <em>{percent !== null ? `${percent}%` : ''}</em>
              <i aria-hidden><b style={{ width: `${percent ?? 0}%` }} /></i>
            </button>
          )
        })}
      </div>

      {focused && sectionId && (
        <form className="av-prompt av-glass" onSubmit={(e) => e.preventDefault()}>
          <span className="av-prompt-mark" aria-hidden>›</span>
          <AgentTaskField
            ref={promptRef}
            className="av-prompt-field"
            placeholder={s.prompt.placeholder}
            ariaLabel={s.prompt.label}
            onSubmit={(text, run) => add(focused.noteId, sectionId, text, run)}
            onDone={() => promptRef.current?.blur()}
          />
          <span className="av-scope">
            {s.prompt.in}
            <select
              aria-label={s.detail.project}
              value={focused.noteId}
              onChange={(e) => focusProject(e.target.value)}
              {...OWN_KEYS_PROPS}
            >
              {projects.map((p) => <option key={p.noteId} value={p.noteId}>{p.title.trim() || t.common.untitled}</option>)}
            </select>
            /
            <select
              aria-label={s.detail.section}
              value={sectionId}
              onChange={(e) => setPicked((prev) => ({ ...prev, [focused.noteId]: e.target.value }))}
              {...OWN_KEYS_PROPS}
            >
              {focused.allSections.map((sec) => <option key={sec.id} value={sec.id}>{sec.name}</option>)}
            </select>
            <span className="av-scope-sp" />
            <kbd className="av-kbd">⏎</kbd>{s.add.keyQueue}
            <kbd className="av-kbd">{RUN_MOD}⏎</kbd>{s.add.keyRun}
            <kbd className="av-kbd">⇧⏎</kbd>{s.add.keyLine}
          </span>
        </form>
      )}
    </div>
  )
}
