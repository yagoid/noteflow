import { useEffect, useRef, type RefObject } from 'react'
import { ChevronDown, Eye } from 'lucide-react'
import { useT } from '../../../i18n/useT'
import { plural } from '../../../i18n/format'
import { OWN_KEYS_PROPS } from '../../../lib/keyScope'
import { AGENT_VIEW_PILL_ORDER, agentViewCounts, agentViewListGroups, type AgentViewProject } from '../../../lib/agentsView'
import { useAgentsViewStore } from '../../../stores/agentsViewStore'
import { AgentStateGlyph, AgentTaskBoxGlyph } from '../../Editor/AgentGlyphs'
import { AgentsTaskGroups } from './AgentsTaskGroups'
import { stepAgentsListRows } from './agentsListKeys'
import { useDismiss } from './useDismiss'

// The header of the agents view (SPEC § 3), top left over the brain: the title,
// the pill with a ring and a number per state that has tasks (what needs the
// user first; not the done ones) — it opens the list of every handed-over task
// of every project, grouped by state (AgentsTaskGroups.tsx: the rows of the
// editor's list with the project under each one; the title bar's agents
// button shows the same list on hover) —, "N done" (shows or hides
// the done tasks of the whole view; only when there are some) and "View only
// the brain", the way back to the brain as always.

type PillState = (typeof AGENT_VIEW_PILL_ORDER)[number]

export function AgentsHeader({ projects, onBrainOnly }: { projects: readonly AgentViewProject[]; onBrainOnly: () => void }) {
  const t = useT()
  const s = t.brain.agents
  const listOpen = useAgentsViewStore((st) => st.listOpen)
  const setListOpen = useAgentsViewStore((st) => st.setListOpen)
  const showDone = useAgentsViewStore((st) => st.showDone)
  const setShowDone = useAgentsViewStore((st) => st.setShowDone)
  const pillRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const counts = agentViewCounts(projects.flatMap((p) => p.tasks))
  const shown = AGENT_VIEW_PILL_ORDER.filter((key) => counts[key] > 0)

  useDismiss(listOpen, [listRef, pillRef], () => setListOpen(false), pillRef)
  // The list opens on its first row: the arrows go on from there.
  useEffect(() => {
    if (listOpen) listRef.current?.querySelector<HTMLButtonElement>('.agent-tasklist-row')?.focus({ preventScroll: true })
  }, [listOpen])

  return (
    <div className="av-hud">
      <h2 className="av-title">{s.title}</h2>
      <button
        ref={pillRef}
        type="button"
        className={`av-pill av-glass${listOpen ? ' is-open' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={listOpen}
        title={s.pillHint}
        onClick={() => setListOpen(!listOpen)}
      >
        {shown.length > 0 ? shown.map((key) => (
          <span key={key} className={`av-pill-count agent-tone--${key}`} title={plural(t.editor.agentTask.queueBar[COUNT_WORDS[key]], counts[key])}>
            <AgentStateGlyph tone={key} size={14} />
            <span aria-hidden>{counts[key]}</span>
            <span className="agent-sr">{plural(t.editor.agentTask.queueBar[COUNT_WORDS[key]], counts[key])}</span>
          </span>
        )) : <span className="av-pill-none">{s.noTasks}</span>}
        <ChevronDown size={12} aria-hidden className="av-pill-chev" />
      </button>
      {counts.done > 0 && (
        <button
          type="button"
          className="av-chipt agent-tone--done"
          aria-pressed={showDone}
          title={showDone ? s.hideDone : s.showDone}
          onClick={() => setShowDone(!showDone)}
        >
          <AgentTaskBoxGlyph kind="done" size={13} />
          {plural(s.done, counts.done)}
        </button>
      )}
      <button type="button" className="av-chipt" title={s.brainOnlyHint} onClick={onBrainOnly}>
        <Eye size={14} aria-hidden />
        {s.brainOnly}
      </button>
      {listOpen && <AgentsTaskList listRef={listRef} projects={projects} />}
    </div>
  )
}

/** The queue bar's words for each count (i18n `editor.agentTask.queueBar`): the pill's tooltips. */
const COUNT_WORDS = {
  waiting: 'waiting', running: 'running', 'no-signal': 'noSignal', accepted: 'accepted', queued: 'queued',
  review: 'review', failed: 'failed', interrupted: 'interrupted',
} as const satisfies Record<PillState, string>

/**
 * Every handed-over task of every project, grouped by state in the pill's
 * order (AgentsTaskGroups). A row focuses its project and selects the task (its
 * detail opens there); the arrows move between the rows, Escape closes.
 */
function AgentsTaskList({ projects, listRef }: { projects: readonly AgentViewProject[]; listRef: RefObject<HTMLDivElement | null> }) {
  const s = useT().brain.agents
  const focusProject = useAgentsViewStore((st) => st.focusProject)
  const selectTask = useAgentsViewStore((st) => st.selectTask)
  const setListOpen = useAgentsViewStore((st) => st.setListOpen)
  const groups = agentViewListGroups(projects)

  return (
    <div
      ref={listRef}
      className="av-tlist av-glass"
      role="dialog"
      aria-label={s.listLabel}
      onKeyDown={stepAgentsListRows}
      {...OWN_KEYS_PROPS}
    >
      {groups.length === 0 && <p className="av-tlist-empty">{s.listEmpty}</p>}
      <AgentsTaskGroups
        groups={groups}
        onPick={({ task }) => {
          focusProject(task.noteId)
          selectTask({ noteId: task.noteId, key: task.key })
          setListOpen(false)
        }}
      />
    </div>
  )
}
