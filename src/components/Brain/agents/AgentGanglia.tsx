import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Plus } from 'lucide-react'
import { useT } from '../../../i18n/useT'
import { plural, tf } from '../../../i18n/format'
import { agentProjectSignals, type AgentViewProject } from '../../../lib/agentsView'
import { useAgentsViewStore } from '../../../stores/agentsViewStore'
import { AgentStateGlyph } from '../../Editor/AgentGlyphs'
import { agentStateLabel } from '../../Editor/useAgentTask'
import { NewProject } from './AgentNewProject'
import { projectColorStyle, useProjectColor } from './projectColor'
import { useDismiss } from './useDismiss'
import { useFlip } from './useFlip'

// Column 1 of the agents view (SPEC § 4): one ganglion per project, in a column
// centred in height. Folded: a row of glass with the project's tab (its group's
// colour, as in the brain), its name and ONE signal — the most urgent of its
// states with its number, up to two. The focused one (only one) opens on its
// sections hanging from a guide of the group's colour, each with its number of
// tasks not done — a "+" over it while pointed at: a press opens the new task
// field of that section; pointing at a section steps the tasks of the others
// back. Last in its sections, "+ task in another section" (only when the note
// has sections the view leaves out: no task for agents in them) opens in place
// the list of those; one chosen shows in the task column with its new task
// field open (agentsViewStore.reveal) — with its plain checklists, if it has
// any, as tasks not handed over yet. Last of the column, "+ Project"
// (AgentNewProject: a new note or an existing one). The ganglia under one that
// opens or closes slide to their new place (useFlip). The lines from the brain
// to them are AgentSynapses'.

export function AgentGanglia({ projects, focused }: { projects: readonly AgentViewProject[]; focused: AgentViewProject | null }) {
  const t = useT()
  const gangRef = useRef<HTMLElement>(null)
  useFlip(gangRef)
  return (
    <nav ref={gangRef} className="av-gang" aria-label={t.brain.agents.projects}>
      {projects.map((p) => <Ganglion key={p.noteId} project={p} focused={p === focused} />)}
      <NewProject projects={projects} />
    </nav>
  )
}

function Ganglion({ project, focused }: { project: AgentViewProject; focused: boolean }) {
  const t = useT()
  const s = t.brain.agents
  const color = useProjectColor(project.group)
  const focusProject = useAgentsViewStore((st) => st.focusProject)
  const hoverSectionId = useAgentsViewStore((st) => st.hoverSectionId)
  const setHoverSection = useAgentsViewStore((st) => st.setHoverSection)
  const setAdding = useAgentsViewStore((st) => st.setAdding)
  const addingId = useAgentsViewStore((st) => (st.adding?.noteId === project.noteId ? st.adding.sectionId : null))
  const signals = agentProjectSignals(project.counts)
  const name = project.title.trim() || t.common.untitled
  const shownIds = new Set(project.sections.map((sec) => sec.id))
  // The sections left out — not the one a task is being added to (the column shows it already).
  const others = project.allSections.filter((sec) => !sec.hasAgentTasks && !shownIds.has(sec.id) && sec.id !== addingId)
  return (
    <div className={`av-chip${focused ? ' is-focused' : ''}`} style={projectColorStyle(color)} data-project={project.noteId} data-flip={`p:${project.noteId}`}>
      <button type="button" className="av-chip-h" aria-expanded={focused} title={name} onClick={() => focusProject(project.noteId)}>
        <span className="av-tab" aria-hidden />
        <b className="av-chip-name">{name}</b>
        {signals.map(({ state, count }) => (
          <span key={state} className={`av-sig agent-tone--${state}`} title={`${agentStateLabel(t, state)} · ${count}`}>
            <AgentStateGlyph tone={state} size={12} />
            {count}
          </span>
        ))}
      </button>
      {focused && (project.sections.length > 0 || others.length > 0) && (
        <div className="av-secs" onMouseLeave={() => setHoverSection(null)}>
          {project.sections.map((section) => (
            <button
              type="button"
              key={section.id}
              className={`av-sec${hoverSectionId === section.id ? ' is-hover' : ''}`}
              data-section={section.id}
              title={tf(s.add.sectionHint, { section: section.name })}
              onMouseEnter={() => setHoverSection(section.id)}
              onFocus={() => setHoverSection(section.id)}
              onBlur={() => setHoverSection(null)}
              onClick={() => setAdding({ noteId: project.noteId, sectionId: section.id })}
            >
              <span className="av-sec-name">{section.name}</span>
              {section.openCount > 0 && (
                <em className="av-sec-count" aria-label={plural(s.sectionOpen, section.openCount)}>{section.openCount}</em>
              )}
              <Plus size={12} className="av-sec-add" aria-hidden />
            </button>
          ))}
          {others.length > 0 && <OtherSections project={project} others={others} />}
        </div>
      )}
    </div>
  )
}

/**
 * "+ task in another section": opens, in place under it, the sections of the
 * note the view leaves out; one chosen is revealed (agentsViewStore.reveal):
 * shown in the task column with its new task field open. Arrows between them,
 * Escape or a press outside closes.
 */
function OtherSections({ project, others }: { project: AgentViewProject; others: ReadonlyArray<{ id: string; name: string }> }) {
  const t = useT()
  const s = t.brain.agents.add
  const reveal = useAgentsViewStore((st) => st.reveal)
  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  useDismiss(open, [listRef, toggleRef], () => setOpen(false), toggleRef)
  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
  }, [open])

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'))
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
  }

  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        className={`av-sec av-sec-other${open ? ' is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={s.otherHint}
        onClick={() => setOpen(!open)}
      >
        <span className="av-sec-name">{project.sections.length > 0 ? s.other : s.first}</span>
      </button>
      {open && (
        <div ref={listRef} className="av-sec-menu" role="menu" aria-label={s.otherHint} data-av-popover="" onKeyDown={onKeyDown}>
          {others.map((sec) => (
            <button
              key={sec.id}
              type="button"
              role="menuitem"
              className="av-sec av-sec-pick"
              title={tf(s.sectionHint, { section: sec.name })}
              onClick={() => {
                setOpen(false)
                reveal({ noteId: project.noteId, sectionId: sec.id })
              }}
            >
              <Plus size={11} aria-hidden />
              <span className="av-sec-name">{sec.name}</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
