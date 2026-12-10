import { useEffect, useMemo, useRef, type CSSProperties, type RefObject } from 'react'
import { useT } from '../../../i18n/useT'
import { findAgentViewTask, type AgentViewProject, type AgentViewState } from '../../../lib/agentsView'
import { useAgentsViewStore } from '../../../stores/agentsViewStore'
import { AgentGanglia } from './AgentGanglia'
import { NewProject } from './AgentNewProject'
import { AgentProjectColumn } from './AgentProjectColumn'
import { AgentSynapses, type SynapseInfo, type SynapseProject } from './AgentSynapses'
import { AgentTaskDetail } from './AgentTaskDetail'
import { AgentsConsole } from './AgentsConsole'
import { AgentsHeader } from './AgentsHeader'
import { AGENTS_BAND_PX } from './layout'
import { useAgentProjectsWatch } from './useAgentsViewData'
import { AgentsSceneContext } from './sceneContext'
import type { BrainSceneHandle } from '../brainSceneHandle'
import './agentsView.css'

// The agents view (prototype v7 "Actual revisada", SPEC in the agents-view
// prototype): over the brain, which stays whole behind it (dimmed to 78 %, its
// centre moved left by BrainView through the scene's handle), the header top
// left (AgentsHeader), the work area — the projects as ganglia (column 1,
// AgentGanglia, with "+ Project") and the tasks of the focused one (column 2,
// AgentProjectColumn: reorder, "+ task") — and bottom left the console of who
// works now with the prompt (AgentsConsole). Choosing a task opens its detail
// (column 3, AgentTaskDetail): then the three columns share the width with four
// equal gaps, a veil steps the brain back (blurred, desaturated, darker), the
// cards and ganglia turn opaque and the console and prompt hide.
// Between the veil and the columns, the synapses (AgentSynapses: one canvas,
// one animation loop, which also moves the cards along their arc).
// Narrow (`narrow`, < 820 px: BrainView decides it and keeps the brain in a
// 250 px band on top): one column under the band — the header, the ganglia in a
// strip that scrolls sideways, the detail, the tasks as rows in one panel; no
// veil, no console, no state labels, only the brain's lines.
// It keeps nothing of its own: the tasks are the checklist lines of the notes
// (lib/agentsView.ts, lib/agentsViewEdit.ts), their live state the agent
// reports (agentTasksStore), read while it is open. Only with agent tasks on
// (Settings → Agent tasks). BrainView mounts it in its Agents mode and hands it the
// projects (it also lights their notes in the brain). The brain answers: a
// ripple on a project's note when one of its tasks is queued, run or finished.
// It keeps turning round as always (no sway, no turn to the focused project:
// going round, every project passes in front).

/** Is the user typing somewhere? Then `/` is a character, not the way to the prompt. */
function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !(el instanceof HTMLElement)) return false
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
}

/**
 * The pieces of the view a press on is not a press on the background: what can
 * be pressed or read (cards, ganglia, header, console and prompt, the detail,
 * the fields and menus) — and any control at all, also of the brain view
 * around it.
 */
const NOT_BACKGROUND = [
  'button', 'a', 'input', 'textarea', 'select', 'label', '[role="dialog"]', '[role="menu"]', '[data-av-popover]',
  '.av-card', '.av-chip', '.av-newp', '.av-hud', '.av-dock', '.av-detail', '.av-colhead', '.av-gh', '.av-addf',
  '.av-empty', '.av-none', '.section-preview-button',
].join(', ')

/** A press that moves less than this (px) is a click: more, it was a drag (turning the brain). */
const CLICK_SLOP_PX = 4

/** States a task finishes in: getting there fires a ripple on its note. */
const FINISHED: readonly AgentViewState[] = ['review', 'done']

export function AgentsView({ projects, scene, narrow, onBrainOnly, onOpenNote }: {
  projects: readonly AgentViewProject[]
  /** The brain's handle (3D or 2D; null while none is mounted): a ripple on a project's note when a task is queued or run. */
  scene: RefObject<BrainSceneHandle | null>
  /** The narrow layout (one column under a band of brain). */
  narrow: boolean
  onBrainOnly: () => void
  /** "View it in the note" of a task's detail: leaves the brain for the note, on that section. */
  onOpenNote: (noteId: string, sectionId: string) => void
}) {
  const t = useT()
  const focusedNoteId = useAgentsViewStore((s) => s.focusedNoteId)
  const selected = useAgentsViewStore((s) => s.selected)
  const clearPinned = useAgentsViewStore((s) => s.clearPinned)
  const reveal = useAgentsViewStore((s) => s.reveal)
  const selectTask = useAgentsViewStore((s) => s.selectTask)
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const viewRef = useRef<HTMLDivElement>(null)
  useAgentProjectsWatch(projects)
  const focused = projects.find((p) => p.noteId === focusedNoteId) ?? projects[0] ?? null
  const detailOpen = findAgentViewTask(projects, selected) !== null

  // A note made with "+ Project" counts as a project while the view is open; leaving it, a note
  // that got no task (nor a folder) is a plain note again — it is not deleted. A section revealed
  // without an agent task hides again too.
  useEffect(() => () => {
    clearPinned()
    reveal(null)
  }, [clearPinned, reveal])

  // With a detail open, a click on the background closes it: the brain (and the veil over it) or
  // the empty room between the columns — not a piece of the view (NOT_BACKGROUND). A drag that
  // turns the brain is not a click; with a menu open the press only closes the menu (useDismiss).
  // Escape does not close it.
  useEffect(() => {
    const stage = viewRef.current?.parentElement
    if (!detailOpen || !stage) return
    let down: { x: number; y: number } | null = null
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null
      const menuOpen = viewRef.current?.querySelector('[role="dialog"], [data-av-popover]') !== null
      down = e.button === 0 && target && !target.closest(NOT_BACKGROUND) && !menuOpen ? { x: e.clientX, y: e.clientY } : null
    }
    const onUp = (e: PointerEvent) => {
      const from = down
      down = null
      if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) >= CLICK_SLOP_PX) return
      const target = e.target as Element | null
      if (target && !target.closest(NOT_BACKGROUND)) selectTask(null)
    }
    const onCancel = () => { down = null }
    stage.addEventListener('pointerdown', onDown, true)
    stage.addEventListener('pointerup', onUp, true)
    stage.addEventListener('pointercancel', onCancel, true)
    return () => {
      stage.removeEventListener('pointerdown', onDown, true)
      stage.removeEventListener('pointerup', onUp, true)
      stage.removeEventListener('pointercancel', onCancel, true)
    }
  }, [detailOpen, selectTask])

  // `/` writes in the prompt, from anywhere in the view — but not while typing in a field.
  // (Not with a detail open, nor in narrow: the prompt is hidden then.)
  useEffect(() => {
    if (detailOpen || narrow) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      if (typingIn(e.target) || typingIn(document.activeElement) || !promptRef.current) return
      e.preventDefault()
      promptRef.current.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [detailOpen, narrow])

  // A task that finishes (to review, or done) ripples its note in the brain — in any project.
  const states = useRef<Map<string, AgentViewState> | null>(null)
  useEffect(() => {
    const prev = states.current
    const next = new Map<string, AgentViewState>()
    const waves = new Set<string>()
    for (const p of projects) {
      for (const task of p.tasks) {
        const id = `${task.noteId}\n${task.key}`
        next.set(id, task.state)
        const was = prev?.get(id)
        if (was !== undefined && was !== task.state && FINISHED.includes(task.state) && !FINISHED.includes(was)) waves.add(task.noteId)
      }
    }
    states.current = next
    for (const noteId of waves) scene.current?.fireWave(noteId)
  }, [projects, scene])

  // What the synapses' loop reads (by note): who has an agent working, who needs the user.
  const synapseInfo = useMemo<SynapseInfo>(() => {
    const byNote = new Map<string, SynapseProject>()
    for (const p of projects) byNote.set(p.noteId, { running: p.counts.running > 0, waiting: p.counts.waiting > 0 })
    return { projects: byNote, focusedNoteId: focused?.noteId ?? null, narrow }
  }, [projects, focused, narrow])

  const empty = projects.length === 0
  return (
    <AgentsSceneContext.Provider value={scene}>
    <div
      ref={viewRef}
      className={`agents-view${detailOpen ? ' has-detail' : ''}${narrow ? ' is-narrow' : ''}`}
      style={{ '--av-band': `${AGENTS_BAND_PX}px` } as CSSProperties}
    >
      {/* With a task's detail open the brain steps back behind this veil. */}
      <div className="av-veil" aria-hidden />
      <AgentSynapses viewRef={viewRef} info={synapseInfo} />
      <div className="av-layout">
        <AgentsHeader projects={projects} onBrainOnly={onBrainOnly} />
        <div className="av-work">
          {empty ? (
            <section className="av-empty av-glass" aria-labelledby="av-empty-title">
              <h3 id="av-empty-title" className="av-empty-title">{t.brain.agents.emptyTitle}</h3>
              <p>{t.brain.agents.empty}</p>
              <NewProject projects={projects} />
            </section>
          ) : (
            <>
              <AgentGanglia projects={projects} focused={focused} />
              {focused && <AgentProjectColumn key={focused.noteId} project={focused} projects={projects} />}
            </>
          )}
        </div>
        {!narrow && <AgentsConsole projects={projects} focused={focused} promptRef={promptRef} />}
        {!empty && <AgentTaskDetail projects={projects} onOpenNote={onOpenNote} />}
      </div>
    </div>
    </AgentsSceneContext.Provider>
  )
}
