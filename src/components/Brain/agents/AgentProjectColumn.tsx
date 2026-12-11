import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Copy, FolderOpen, Monitor, Play } from 'lucide-react'
import { useT } from '../../../i18n/useT'
import { plural, tf } from '../../../i18n/format'
import type { AgentRunOutcome } from '../../../lib/agentRun'
import { agentQueuedIds, type AgentViewProject, type AgentViewSection, type AgentViewTask } from '../../../lib/agentsView'
import { useAgentTasksStore } from '../../../stores/agentTasksStore'
import { useAgentRemoteStore } from '../../../stores/agentRemoteStore'
import { useAgentsViewStore, type AgentViewSectionRef } from '../../../stores/agentsViewStore'
import { AgentTaskBoxGlyph } from '../../Editor/AgentGlyphs'
import { agentRemoteAllRequested, agentRemoteFeedback, agentRunFeedback, copyAgentPromptFor, useAgentRemoteHosts, useAgentRemoteRunPlan, useAgentRunVisible } from '../../Editor/useAgentTask'
import { projectColorStyle, useProjectColor } from './projectColor'
import { AgentRunMenu } from './AgentRunMenu'
import { AgentTaskCard } from './AgentTaskCard'
import { AgentTaskField } from './AgentTaskField'
import { useAddAgentTask } from './useAddAgentTask'
import { moveAgentViewTask, requestAgentProject, runAgentProject, runAgentProjects, type AgentViewMoveTarget } from './agentsViewActions'
import { useDismiss } from './useDismiss'
import { useAgentsScene } from './sceneContext'
import { useTaskDrag, type TaskDropTarget } from './useTaskDrag'
import { useFlip } from './useFlip'
import { useFitPath } from './useFitPath'

// Column 2 of the agents view (SPEC § 5): the tasks of the focused project.
// On top, its name with its tab and, under it, its project folder (the folder
// Run works in, local to this machine: chosen with Run's own folder dialog),
// and the split "▶ Run N ▾" — only this project's queue; the ▾ runs every
// project's, asks a paired computer to run this one's ("Run on <computer>")
// and holds the settings (AgentRunMenu). A project last run on a paired
// computer keeps it (agentRemoteStore.lastHost, on this machine): its Run asks
// that computer again, and the line under the name says which one instead of
// the folder — a click there, or "Only <project>" of the ▾, runs it here
// again. Both ways of asking a computer send only the queued tasks without a
// pending request (useAgentRemoteRunPlan): the line stays `queued` until that
// computer claims it, and a second press meanwhile would run them twice; with
// every one requested, they say "Requested on <computer>", disabled. Then one group per section
// that has tasks, in the order of the note (they never move when their state
// changes), each with its "N done" while the done ones are hidden and its
// "+ task in <section>" — the in-place field of a new task, which stays open to
// add several. A section shows when it has a task for agents (lib/agentsView.ts
// agentProjects), or when the user revealed it, or while a task is being added
// there. A project with none (only a folder, or just made) says so and lists
// its sections: one chosen is revealed with its new task field open. A task is reordered by dragging its handle (useTaskDrag) or with
// Alt+↑/↓ on its card: inside its section or into another one of the project;
// Run follows that order (the order of the note). A kanban card is not moved
// from here, and nothing is put among a board's cards: it moves in its board.
// Its tasks move smoothly (SPEC § 10): a card that changes place slides there
// (useFlip), the cards of a project just focused rise in 38 ms apart; the arc
// that shifts them sideways and the lines to them are AgentSynapses'.

const NOTICE_MS = 5000
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** After a move, the card that moved takes the focus back (Alt+↑/↓ again goes on from it). */
function focusCard(key: string) {
  setTimeout(() => {
    const card = Array.from(document.querySelectorAll<HTMLElement>('.av-fan [data-key]')).find((el) => el.dataset.key === key)
    card?.querySelector<HTMLButtonElement>('.av-card-b')?.focus({ preventScroll: true })
    card?.scrollIntoView({ block: 'nearest' })
  }, 60)
}

export function AgentProjectColumn({ project, projects }: { project: AgentViewProject; projects: readonly AgentViewProject[] }) {
  const t = useT()
  const s = t.brain.agents
  const color = useProjectColor(project.group)
  const name = project.title.trim() || t.common.untitled
  const folderState = useAgentTasksStore((st) => st.folders[project.noteId])
  const pickFolder = useAgentTasksStore((st) => st.pickFolder)
  const runVisible = useAgentRunVisible()
  const hosts = useAgentRemoteHosts()
  const lastHostId = useAgentRemoteStore((st) => st.lastHost[project.noteId])
  const setLastHost = useAgentRemoteStore((st) => st.setLastHost)
  // The paired computer Run asks by default (the one of the last run), null: Run runs here.
  const remoteHost = (lastHostId && hosts.find((h) => h.hostId === lastHostId)) || null
  const showDone = useAgentsViewStore((st) => st.showDone)
  const setShowDone = useAgentsViewStore((st) => st.setShowDone)
  const hoverSectionId = useAgentsViewStore((st) => st.hoverSectionId)
  const selected = useAgentsViewStore((st) => st.selected)
  const selectTask = useAgentsViewStore((st) => st.selectTask)
  const runMenuOpen = useAgentsViewStore((st) => st.runMenuOpen)
  const setRunMenuOpen = useAgentsViewStore((st) => st.setRunMenuOpen)
  const adding = useAgentsViewStore((st) => st.adding)
  const setAdding = useAgentsViewStore((st) => st.setAdding)
  const reveal = useAgentsViewStore((st) => st.reveal)
  const notice = useAgentsViewStore((st) => st.notice)
  const setNotice = useAgentsViewStore((st) => st.setNotice)

  const scene = useAgentsScene()
  const [running, setRunning] = useState(false)
  // The computer being asked to run the project's queue ("Run on …" of the ▾), null when none.
  const [requesting, setRequesting] = useState<string | null>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const fanRef = useRef<HTMLDivElement>(null)
  // The column is mounted per project: the cards it shows then come in together (a card takes its
  // delay when it mounts: the ones shown later come in at once).
  const [enteringKeys] = useState(() => new Set(project.sections.flatMap((sec) => sec.tasks.map((x) => x.key))))
  useFlip(fanRef)

  useDismiss(runMenuOpen, [menuRef, moreRef], () => setRunMenuOpen(false), moreRef)

  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(id)
  }, [notice, setNotice])

  // The chosen task comes into view (also when it was chosen from the header's list or the console).
  const selectedKey = selected && selected.noteId === project.noteId ? selected.key : null
  useEffect(() => {
    if (!selectedKey) return
    const card = Array.from(fanRef.current?.querySelectorAll<HTMLElement>('[data-key]') ?? []).find((el) => el.dataset.key === selectedKey)
    card?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [selectedKey])

  // ── Moving a task: a drop of the drag, or Alt+↑/↓. The selection follows a task whose key changes.
  const move = async (task: AgentViewTask, to: AgentViewMoveTarget, refocus: boolean) => {
    const moved = await moveAgentViewTask(task, to).catch((err) => {
      console.error('Agents view: failed to move a task:', err)
      return null
    })
    if (!moved) return
    const sel = useAgentsViewStore.getState().selected
    if (sel && sel.noteId === task.noteId && sel.key === task.key) selectTask(moved)
    if (refocus) focusCard(moved.key)
  }

  const findTask = (key: string) => project.tasks.find((x) => x.key === key)
  const { draggingKey, onGrip } = useTaskDrag(fanRef, (key: string, target: TaskDropTarget) => {
    const task = findTask(key)
    const before = target.beforeKey ? findTask(target.beforeKey) : undefined
    if (!task || task.inKanban || (target.beforeKey && (!before || before.inKanban))) return
    void move(task, { noteId: project.noteId, sectionId: target.sectionId, anchor: before ? { task: before, side: 'before' } : null }, false)
  })

  /**
   * Alt+↑ / Alt+↓: past the neighbour in its section, or — at an edge — to the
   * end of the section above / the start of the one below. Kanban cards are not
   * neighbours (nothing goes among them), nor moved.
   */
  const nudge = (task: AgentViewTask, dir: -1 | 1) => {
    const si = project.sections.findIndex((sec) => sec.id === task.sectionId)
    if (si < 0 || task.inKanban) return
    const shown = project.sections[si].tasks.filter((x) => !x.inKanban)
    const neighbour = shown[shown.findIndex((x) => x.key === task.key) + dir]
    if (neighbour) {
      void move(task, { noteId: project.noteId, sectionId: task.sectionId, anchor: { task: neighbour, side: dir < 0 ? 'before' : 'after' } }, true)
      return
    }
    const next = project.sections[si + dir]
    if (!next) return
    const first = dir > 0 ? next.tasks.find((x) => !x.inKanban) : undefined
    void move(task, { noteId: project.noteId, sectionId: next.id, anchor: first ? { task: first, side: 'before' } : null }, true)
  }

  const queued = agentQueuedIds(project.tasks)
  // What "Run on <computer>" sends: the queued tasks not requested yet (and only once agent.md was read).
  const remotePlan = useAgentRemoteRunPlan(project.noteId, queued, hosts.length > 0 && queued.length > 0)
  const remoteCount = remotePlan.runnable.length
  const allRequested = agentRemoteAllRequested(t, remotePlan)
  const allQueued = projects.reduce((n, p) => n + agentQueuedIds(p.tasks).length, 0)
  const folder = folderState?.folder ?? null
  const folderGone = !!folder && folderState?.exists === false
  const folderBoxRef = useRef<HTMLDivElement>(null)
  const folderTextRef = useRef<HTMLSpanElement>(null)
  // Cut in the middle to the width the line has, as the editor's Run ▾ cuts it (only while it is shown).
  const folderShort = useFitPath(remoteHost ? null : folder, folderBoxRef, folderTextRef)

  const showOutcome = (outcome: AgentRunOutcome) => setNotice(agentRunFeedback(t, outcome))
  const run = async (what: () => Promise<AgentRunOutcome | null>) => {
    if (running || requesting) return
    setRunning(true)
    setNotice(null)
    setRunMenuOpen(false)
    try {
      const outcome = await what()
      if (outcome) showOutcome(outcome)
    } finally {
      setRunning(false)
    }
  }
  const started = (outcome: AgentRunOutcome, noteId: string) => {
    if (outcome.kind === 'terminal' || outcome.kind === 'app') scene.current?.fireWave(noteId)
    return outcome
  }
  /** "Run on <computer>" of the ▾: the project's queue asked of that computer; the column's note says how it went. */
  const requestOn = async (hostId: string) => {
    const ids = remotePlan.runnable
    if (running || requesting || !remotePlan.ready || ids.length === 0) return
    setRequesting(hostId)
    setNotice(null)
    try {
      const outcome = await requestAgentProject(project, hostId, ids)
      if (outcome.ok) {
        // Before `requesting` clears: no render may offer the same tasks again.
        remotePlan.markSent(ids, outcome.host)
        scene.current?.fireWave(project.noteId)
        setLastHost(project.noteId, hostId)
      }
      setNotice(agentRemoteFeedback(t, outcome))
      setRunMenuOpen(false)
    } finally {
      setRequesting(null)
    }
  }
  const runProject = () => run(async () => {
    const outcome = started(await runAgentProject(project), project.noteId)
    // Run here: the next Run of the column runs here too.
    if (outcome.kind === 'terminal' || outcome.kind === 'app') setLastHost(project.noteId, null)
    return outcome
  })
  const runAll = () => run(async () => {
    const last = await runAgentProjects(projects)
    return last ? started(last.outcome, last.noteId) : { kind: 'error', code: 'no_queued_tasks' }
  })
  const copyPrompt = async () => {
    const ok = await copyAgentPromptFor(project.noteId, null, queued)
    setNotice({ text: ok ? t.editor.agentTask.promptCopied : t.editor.agentTask.copyFailed, tone: ok ? 'ok' : 'warn' })
    return ok
  }

  const folderTitle = folderGone ? `${s.folderGone}\n${folder}` : folder ? `${s.folderHint}\n${folder}` : s.folderMissing

  // The groups: the sections with tasks — and the one where a task is being added, even without
  // any yet (a new project, the + of a section), in the order of the note.
  const addingHere = adding && adding.noteId === project.noteId ? adding : null
  const shownIds = new Map(project.sections.map((sec) => [sec.id, sec]))
  const groups: AgentViewSection[] = project.allSections
    .filter((sec) => shownIds.has(sec.id) || sec.id === addingHere?.sectionId)
    .map((sec) => shownIds.get(sec.id) ?? { id: sec.id, name: sec.name, tasks: [], openCount: 0, doneCount: 0 })
  let entering = 0

  return (
    <section className="av-col2" style={projectColorStyle(color)} aria-label={name}>
      <header className="av-colhead">
        <div className="av-fh">
          <div className="av-fh-t" ref={folderBoxRef}>
            <h3 className="av-fh-name"><span className="av-tab" aria-hidden />{name}</h3>
            {remoteHost ? (
              <button
                type="button"
                className="av-folder is-remote"
                title={tf(s.runsOnHint, { host: remoteHost.name })}
                aria-label={tf(s.runsOnHint, { host: remoteHost.name })}
                onClick={() => setLastHost(project.noteId, null)}
              >
                <Monitor size={12} aria-hidden />
                <span>{tf(s.runsOn, { host: remoteHost.name })}</span>
              </button>
            ) : (
              <button
                type="button"
                className={`av-folder${folder ? '' : ' is-missing'}${folderGone ? ' is-gone' : ''}`}
                title={folderTitle}
                onClick={() => { void pickFolder(project.noteId).catch((err) => console.error('Failed to choose the project folder:', err)) }}
              >
                <FolderOpen size={12} aria-hidden />
                <span ref={folderTextRef}>{folderShort ?? s.chooseFolder}</span>
              </button>
            )}
          </div>
          <div className="av-split">
            {remoteHost ? (
              <button
                type="button"
                className="av-prim"
                disabled={running || requesting !== null || remoteCount === 0 || !remotePlan.ready}
                title={allRequested ? allRequested.hint : remoteCount > 0 ? plural(s.runOnHint, remoteCount, { project: name, host: remoteHost.name }) : s.runNothing}
                onClick={() => { void requestOn(remoteHost.hostId) }}
              >
                <Monitor size={12} aria-hidden />
                {requesting ? t.editor.agentTask.remote.requesting : allRequested ? allRequested.text : `${t.editor.agentTask.run.label} ${remoteCount}`}
              </button>
            ) : runVisible ? (
              <button
                type="button"
                className="av-prim"
                disabled={running || requesting !== null || queued.length === 0}
                title={queued.length > 0 ? plural(s.runProjectHint, queued.length, { project: name }) : s.runNothing}
                onClick={() => { void runProject() }}
              >
                <Play size={11} aria-hidden />
                {running ? t.editor.agentTask.run.starting : `${t.editor.agentTask.run.label} ${queued.length}`}
              </button>
            ) : (
              <button
                type="button"
                className="av-prim"
                disabled={queued.length === 0}
                title={queued.length > 0 ? t.editor.agentTask.queueBar.copyPromptHint : s.runNothing}
                onClick={() => { void copyPrompt() }}
              >
                <Copy size={12} aria-hidden />
                {t.editor.agentTask.copyPrompt}
              </button>
            )}
            <button
              ref={moreRef}
              type="button"
              className="av-prim av-prim-more"
              aria-haspopup="dialog"
              aria-expanded={runMenuOpen}
              aria-label={t.editor.agentTask.run.more}
              title={t.editor.agentTask.run.more}
              onClick={() => setRunMenuOpen(!runMenuOpen)}
            >
              <ChevronDown size={12} aria-hidden />
            </button>
          </div>
        </div>
        {notice && (
          <p className={`av-runnote${notice.tone === 'warn' ? ' is-warn' : ''}`} role="status">{notice.text}</p>
        )}
        {runMenuOpen && (
          <AgentRunMenu
            menuRef={menuRef}
            noteId={project.noteId}
            projectName={name}
            projectQueued={queued.length}
            allQueued={allQueued}
            running={running}
            onRunProject={() => { void runProject() }}
            onRunAll={() => { void runAll() }}
            onCopyProject={copyPrompt}
            requesting={requesting}
            onRequestProject={(hostId) => { void requestOn(hostId) }}
            remote={remotePlan}
          />
        )}
      </header>
      <div ref={fanRef} className={`av-fan${selectedKey ? ' has-sel' : ''}`}>
        {groups.length === 0 && (
          // Nothing to show: every task of a revealed section done while they are hidden (a section
          // with tasks for agents shows even then) — or no task for agents yet, and
          // the sections of the note to start in.
          <div className="av-grp av-start">
            {project.counts.done > 0 && project.tasks.length === project.counts.done ? (
              <>
                <p className="av-none">{s.onlyDone}</p>
                <button type="button" className="av-more" title={s.showDone} onClick={() => setShowDone(true)}>
                  {plural(s.done, project.counts.done)}
                </button>
              </>
            ) : (
              <>
                <p className="av-none">{s.noSections}</p>
                {project.allSections.map((sec) => (
                  <button key={sec.id} type="button" className="av-addt" onClick={() => reveal({ noteId: project.noteId, sectionId: sec.id })}>
                    {tf(s.add.button, { section: sec.name })}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
        {groups.map((section) => {
          const dimmed = hoverSectionId !== null && hoverSectionId !== section.id
          return (
            <div key={section.id} className="av-grp" data-section={section.id}>
              <div className="av-gh" data-flip={`h:${section.id}`}>
                <span>{section.name}</span>
                {section.openCount > 0 && <em title={plural(s.sectionOpen, section.openCount)}>{section.openCount}</em>}
              </div>
              {section.tasks.map((task) => (
                <AgentTaskCard
                  key={task.key}
                  task={task}
                  dim={dimmed}
                  dragging={draggingKey === task.key}
                  enterIndex={enteringKeys.has(task.key) ? entering++ : undefined}
                  onRunOutcome={showOutcome}
                  onGrip={(e, x) => onGrip(e, x.key)}
                  onNudge={nudge}
                />
              ))}
              {!showDone && section.doneCount > 0 && (
                <button type="button" className={`av-more${dimmed ? ' is-dim' : ''}`} data-flip={`m:${section.id}`} title={s.showDone} onClick={() => setShowDone(true)}>
                  {plural(s.done, section.doneCount)}
                </button>
              )}
              {addingHere?.sectionId === section.id ? (
                <AddInPlace where={addingHere} sectionName={section.name} />
              ) : (
                <button
                  type="button"
                  className={`av-addt${dimmed ? ' is-dim' : ''}`}
                  data-flip={`a:${section.id}`}
                  onClick={() => setAdding({ noteId: project.noteId, sectionId: section.id })}
                >
                  {tf(s.add.button, { section: section.name })}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

/**
 * The in-place field of a new task, at the foot of its section: it takes the
 * focus each time it is asked for (also again, from the + of the ganglion),
 * stays open after a task to add the next one, and closes with Escape or when
 * it is left empty.
 */
function AddInPlace({ where, sectionName }: { where: AgentViewSectionRef; sectionName: string }) {
  const t = useT()
  const s = t.brain.agents.add
  const setAdding = useAgentsViewStore((st) => st.setAdding)
  const add = useAddAgentTask()
  const fieldRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    fieldRef.current?.focus({ preventScroll: true })
    fieldRef.current?.scrollIntoView({ block: 'nearest' })
  }, [where])

  return (
    <div className="av-addf" data-section={where.sectionId} data-flip={`f:${where.sectionId}`}>
      {/* The box a new task is born with: queued. */}
      <span className="av-port av-addf-port agent-tone--queued" aria-hidden><AgentTaskBoxGlyph kind="queued" size={12} /></span>
      <AgentTaskField
        ref={fieldRef}
        className="av-addf-field"
        placeholder={tf(s.placeholder, { section: sectionName })}
        ariaLabel={tf(s.placeholder, { section: sectionName })}
        onSubmit={(text, run) => add(where.noteId, where.sectionId, text, run)}
        onDone={() => setAdding(null)}
      />
      <kbd className="av-kbd" aria-hidden>⏎</kbd>
    </div>
  )
}
