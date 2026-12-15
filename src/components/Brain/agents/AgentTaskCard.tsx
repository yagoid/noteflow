import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Check, Minus, Monitor, Play, Plus, RotateCcw, SquareTerminal } from 'lucide-react'
import { useT } from '../../../i18n/useT'
import { tf } from '../../../i18n/format'
import { agentDesktopSessionHere } from '../../../lib/agentTasks'
import { agentPercent } from '../../../lib/agentTaskUi'
import { plainInlineMarkdown } from '../../../lib/agentTaskList'
import type { AgentViewState, AgentViewTask } from '../../../lib/agentsView'
import { useAgentTasksStore } from '../../../stores/agentTasksStore'
import { useAgentsViewStore, type AgentViewTaskRef } from '../../../stores/agentsViewStore'
import { AgentTaskBoxGlyph } from '../../Editor/AgentGlyphs'
import { dueUrgency } from '../../Editor/taskBadge'
import { agentRemoteLine, useAgentRemoteMark, useAgentRunVisible } from '../../Editor/useAgentTask'
import { agentRemoteBoxOpensReport } from '../../../lib/agentRemote'
import {
  markAgentViewTaskDone,
  queueAgentViewTask,
  requeueAgentViewTask,
  runAgentViewTasks,
  unqueueAgentViewTask,
} from './agentsViewActions'
import { useAgentsScene } from './sceneContext'
import { VIEW_BOX, VIEW_STATE_WORDS } from './viewStates'

// A task of the focused project (SPEC § 5 "Tarjeta de tarea"): the editor's
// drawn box on the card's left edge (12 px; a press queues / unqueues it, or
// selects it in any other state), the title with — right of it — the percent
// while it runs or the deadline when it is today or overdue; under it, only
// when there is something to READ: the agent's question, why it failed, what
// it is doing — or, queued, what became of a request to run it on another
// computer (requested on / couldn't run it there and why, in red; then its box
// is drawn like a failed one's and opens the task instead of unqueueing it, as
// the editor's opens its report). The actions of its state as icons on the right, a thin bar
// while it runs, and its state in words right of the card (outside it).
// A press on the card opens its detail (column 3), a press again closes it; a
// double click opens it on its title. Left of the box, while pointed at, the
// handle ⋮⋮ that drags it to another place (the column's useTaskDrag); Alt+↑/↓
// on the card moves it too. A kanban card has neither: it moves in its board
// (lib/agentsView.ts → AgentViewTask.inKanban).
// It never moves when its state changes (SPEC § 10): its box jumps (1.7 → 1,
// 0.46 s) and the card flashes the new state's colour (0.7 s). The arc that
// shifts it sideways is the synapses' loop's (AgentSynapses: `translate`, `--dx`).

type CardAction = 'queue' | 'unqueue' | 'run' | 'reply' | 'done' | 'retry'

/** The actions of a card by state, and whether they show at rest (the rest only while pointed at). */
const ACTIONS: Partial<Record<AgentViewState, { actions: CardAction[]; always: boolean }>> = {
  open: { actions: ['queue'], always: false },
  queued: { actions: ['unqueue', 'run'], always: true },
  waiting: { actions: ['reply'], always: true },
  review: { actions: ['done'], always: true },
  failed: { actions: ['retry'], always: false },
  interrupted: { actions: ['retry'], always: false },
  // Accepted: an agent has it, so neither Run nor out of the queue at a press — back to the queue, as the report offers.
  accepted: { actions: ['retry'], always: false },
  // No signal: not running as far as anyone can tell — back to the queue, as the editor's report offers.
  'no-signal': { actions: ['retry'], always: false },
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

const ICONS: Record<CardAction, ReactNode> = {
  queue: <Plus size={13} aria-hidden />,
  unqueue: <Minus size={13} aria-hidden />,
  run: <Play size={11} aria-hidden className="av-qa-play" />,
  reply: <SquareTerminal size={13} aria-hidden />,
  done: <Check size={13} aria-hidden />,
  retry: <RotateCcw size={12} aria-hidden />,
}

export function AgentTaskCard({ task, dim, dragging, enterIndex, onRunOutcome, onGrip, onNudge }: {
  task: AgentViewTask
  /** Another section of the ganglion is pointed at: this one steps back. */
  dim: boolean
  /** This card is being dragged: the original stays behind, faint. */
  dragging: boolean
  /** Its place among the cards that come in together (a project just focused): they rise 38 ms apart. */
  enterIndex?: number
  /** What a run started from this card said (the column shows it). */
  onRunOutcome: (outcome: Awaited<ReturnType<typeof runAgentViewTasks>>) => void
  /** A press on the handle ⋮⋮: the drag may start. */
  onGrip: (e: ReactPointerEvent<HTMLElement>, task: AgentViewTask) => void
  /** Alt+↑ / Alt+↓ on the card. */
  onNudge: (task: AgentViewTask, dir: -1 | 1) => void
}) {
  const t = useT()
  const s = t.brain.agents
  const meta = useAgentTasksStore((st) => (task.id ? st.byId[task.id]?.meta : undefined))
  const host = useAgentTasksStore((st) => st.host)
  const openSession = useAgentTasksStore((st) => st.openSession)
  const selected = useAgentsViewStore((st) => st.selected !== null && st.selected.noteId === task.noteId && st.selected.key === task.key)
  const draft = useAgentsViewStore((st) => (st.titleDraft && st.titleDraft.noteId === task.noteId && st.titleDraft.key === task.key ? st.titleDraft.text : null))
  const toggleTask = useAgentsViewStore((st) => st.toggleTask)
  const selectTask = useAgentsViewStore((st) => st.selectTask)
  const runVisible = useAgentRunVisible()
  const scene = useAgentsScene()
  const [busy, setBusy] = useState(false)
  // The delay of its entrance is the one it was born with (a later render does not restart it).
  const [enterStyle] = useState<CSSProperties | undefined>(() => (enterIndex ? ({ '--av-i': enterIndex } as CSSProperties) : undefined))
  const portRef = useRef<HTMLButtonElement>(null)
  const flashRef = useRef<HTMLElement>(null)

  const { state } = task
  // A request to run it on another computer, while it waits in the queue: pending, or refused there.
  const remote = useAgentRemoteMark(task.id, state)
  const nowMs = useAgentTasksStore((st) => (remote ? st.now : 0))
  // Refused there: its box is drawn like a failed task's and opens the task (as the editor's opens its report).
  const refused = agentRemoteBoxOpensReport(remote, task.checked)

  // A new state: the box jumps and the card flashes its colour, where it is.
  const shownState = useRef(state)
  useEffect(() => {
    if (shownState.current === state) return
    shownState.current = state
    if (reducedMotion()) return
    portRef.current?.animate?.([{ transform: 'scale(1.7)' }, { transform: 'scale(1)' }], { duration: 460, easing: 'cubic-bezier(0.2, 1.5, 0.4, 1)' })
    flashRef.current?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: 'ease-out' })
  }, [state])

  const words = s.states[VIEW_STATE_WORDS[state]]
  const percent = state === 'running' ? agentPercent(meta) : null
  const urgency = task.due && state !== 'done' ? dueUrgency(task.due) : null
  const line = (v: string | undefined) => v?.replace(/\s+/g, ' ').trim() || null
  // The title being typed in the detail shows here at once.
  const title = draft !== null ? plainInlineMarkdown(draft) : task.title

  // Right of the title: the percent while it runs, else the deadline when it asks for something.
  let side: ReactNode = null
  if (state === 'running' && percent !== null) side = <span className="av-cm av-tone-cyan">{tf(t.editor.agentTask.progressValue, { percent })}</span>
  else if (urgency === 'today') side = <span className="av-cm av-tone-amber">{s.today}</span>
  else if (urgency === 'overdue') side = <span className="av-cm av-tone-red">{s.overdue}</span>

  // Under it, only what there is to read.
  let sub: ReactNode = null
  if (state === 'waiting') {
    sub = <span className="av-cs av-tone-amber">{line(meta?.question) ?? t.editor.agentTask.thread.question}</span>
  } else if (state === 'failed' && line(meta?.failReason)) {
    sub = <span className="av-cs av-tone-red">{line(meta?.failReason)}</span>
  } else if (state === 'running' && line(meta?.progress)) {
    sub = <span className="av-cs">{line(meta?.progress)}</span>
  } else if (remote) {
    const said = agentRemoteLine(t, remote, nowMs)
    sub = (
      <span className={`av-cs av-cs--remote${refused ? ' av-tone-red' : ''}`} title={said}>
        <Monitor size={11} aria-hidden />{said}
      </span>
    )
  }

  const session = state === 'waiting' && task.id ? agentDesktopSessionHere(meta, host) : null
  const spec = ACTIONS[state]
  const actions = (spec?.actions ?? []).filter((a) => a !== 'run' || runVisible)

  /**
   * A change of marker gives an unmarked task a key of its own (and back): the
   * selection follows it — when it is still this task once the write is over
   * (the user may have chosen another one meanwhile).
   */
  const follow = (ref: AgentViewTaskRef | null) => {
    const sel = useAgentsViewStore.getState().selected
    if (ref && sel && sel.noteId === task.noteId && sel.key === task.key) selectTask(ref)
  }

  const act = async (action: CardAction) => {
    if (busy) return
    setBusy(true)
    try {
      // The brain answers (SPEC § 9): a ripple on the note when a task goes into the queue or is run.
      if (action === 'queue') {
        const id = await queueAgentViewTask(task)
        if (id) {
          scene.current?.fireWave(task.noteId)
          follow({ noteId: task.noteId, key: id })
        }
      } else if (action === 'retry') {
        if (await requeueAgentViewTask(task)) scene.current?.fireWave(task.noteId)
      } else if (action === 'unqueue') follow(await unqueueAgentViewTask(task))
      else if (action === 'done') await markAgentViewTaskDone(task)
      else if (action === 'run' && task.id) {
        const outcome = await runAgentViewTasks(task.noteId, [task.id])
        if (outcome.kind === 'terminal' || outcome.kind === 'app') scene.current?.fireWave(task.noteId)
        onRunOutcome(outcome)
      }
      else if (action === 'reply' && task.id && session) await openSession(task.id)
    } catch (err) {
      console.error('Agents view: the action failed:', err)
    } finally {
      setBusy(false)
    }
  }

  const label = (action: CardAction): string => {
    switch (action) {
      case 'queue': return s.queue
      case 'unqueue': return s.unqueue
      case 'run': return s.runThis
      case 'reply': return session ? t.editor.agentTask.session.label : s.reply
      case 'done': return s.markDone
      case 'retry': return s.retry
    }
  }

  // The box: queues / unqueues; in any other state — or refused on another computer — it selects the task.
  const boxTitle = state === 'open' ? s.queue : state === 'queued' && !refused ? s.unqueue : s.select
  const onBox = () => {
    if (state === 'open') void act('queue')
    else if (state === 'queued' && !refused) void act('unqueue')
    else selectTask({ noteId: task.noteId, key: task.key })
  }
  const boxTone = refused ? 'failed' : state

  const classes = [
    'av-card', `av-s-${state}`,
    state === 'open' ? '' : 'av-glass',
    selected ? 'is-sel' : '',
    dim ? 'is-dim' : '',
    dragging ? 'is-dragging' : '',
    spec?.always ? 'has-actions' : '',
    actions.length === 2 ? 'has-two' : '',
  ].filter(Boolean).join(' ')

  return (
    <article
      className={classes}
      style={enterStyle}
      data-key={task.key}
      data-flip={`c:${task.key}`}
      data-section={task.sectionId}
      data-state={state}
      data-kanban={task.inKanban || undefined}
      aria-busy={busy || undefined}
    >
      <i ref={flashRef} className={`av-flash agent-tone--${state}`} aria-hidden />
      {!task.inKanban && (
        <span
          className="av-grip"
          title={s.grip}
          aria-hidden
          onPointerDown={(e) => onGrip(e, task)}
        >
          <svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor" aria-hidden>
            <circle cx="2" cy="2" r="1.1" /><circle cx="6" cy="2" r="1.1" />
            <circle cx="2" cy="6" r="1.1" /><circle cx="6" cy="6" r="1.1" />
            <circle cx="2" cy="10" r="1.1" /><circle cx="6" cy="10" r="1.1" />
          </svg>
        </span>
      )}
      <button ref={portRef} type="button" className={`av-port agent-tone--${boxTone}`} title={boxTitle} aria-label={`${words}. ${boxTitle}`} onClick={onBox}>
        <AgentTaskBoxGlyph kind={VIEW_BOX[boxTone]} size={12} />
      </button>
      <button
        type="button"
        className="av-card-b"
        aria-pressed={selected}
        title={task.inKanban ? title : `${title}\n${s.grip}`}
        onClick={() => toggleTask({ noteId: task.noteId, key: task.key })}
        onDoubleClick={() => selectTask({ noteId: task.noteId, key: task.key }, { editTitle: true })}
        onKeyDown={(e) => {
          if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
          e.preventDefault()
          e.stopPropagation()
          if (!task.inKanban) onNudge(task, e.key === 'ArrowUp' ? -1 : 1)
        }}
      >
        <span className="av-cl">
          <span className="av-t">
            {task.importance === 'high' && <i className="av-imp" title={s.importanceHigh} />}
            {title || t.editor.agentTask.untitled}
          </span>
          {side}
        </span>
        {sub}
      </button>
      {actions.length > 0 && (
        <span className="av-qas">
          {actions.map((action) => (
            <button
              key={action}
              type="button"
              className={`av-qa av-qa--${action}`}
              title={label(action)}
              aria-label={label(action)}
              disabled={busy}
              // Without a Claude Desktop session here, the reply goes in its terminal: nothing to open from the app.
              aria-disabled={action === 'reply' && !session ? true : undefined}
              onClick={() => { void act(action) }}
            >
              {ICONS[action]}
            </button>
          ))}
        </span>
      )}
      {state === 'running' && (
        <i className="av-bar" aria-hidden><b style={{ width: `${percent ?? 0}%` }} /></i>
      )}
      {/* Keyed by its state: a new one fades in. */}
      <span key={state} className={`av-stl agent-tone--${state}`} aria-hidden>{words}</span>
    </article>
  )
}
