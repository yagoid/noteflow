import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { isSameDay } from 'date-fns'
import { CalendarDays, Check, ClipboardCopy, CornerDownRight, ExternalLink, ListTree, MessageSquareShare, Monitor, Pencil, Play, Plus, RotateCcw, Trash2, Undo2, X } from 'lucide-react'
import { useT } from '../../../i18n/useT'
import { plural, tf } from '../../../i18n/format'
import { formatDate, formatDateStyle } from '../../../i18n/formatDate'
import { OWN_KEYS_PROPS } from '../../../lib/keyScope'
import { htmlFromMarkdown } from '../../../lib/markdownHtml'
import { inlineToHtml } from '../../../lib/markdownInline'
import { AGENT_DESKTOP_SESSION_RE, agentDesktopSessionHere } from '../../../lib/agentTasks'
import {
  agentCanSend,
  agentDismissNeedsConfirm,
  agentFacts,
  agentPercent,
  agentThread,
  foldAgentThread,
  formatAgentDuration,
  type AgentThreadEvent,
} from '../../../lib/agentTaskUi'
import {
  agentViewTaskPin,
  agentViewTaskPinHolds,
  agentViewTaskTravels,
  findAgentViewTask,
  locateAgentViewTask,
  type AgentViewProject,
  type AgentViewTask,
} from '../../../lib/agentsView'
import { agentTaskDescription, agentTaskTitleText } from '../../../lib/agentsViewEdit'
import { useAgentTasksStore } from '../../../stores/agentTasksStore'
import { useAgentsViewStore, type AgentViewTaskRef } from '../../../stores/agentsViewStore'
import { proseFontStack, useEditorSettingsStore } from '../../../stores/editorSettingsStore'
import { useNotesStore } from '../../../stores/notesStore'
import { AgentTaskBoxGlyph } from '../../Editor/AgentGlyphs'
import { AgentChangedFiles } from '../../Editor/AgentChangedFiles'
import { useAgentReportFigures } from '../../Editor/agentReportFigures'
import { AgentFigureViewer } from '../../Editor/AgentFigureViewer'
import { dueDate, dueUrgency } from '../../Editor/taskBadge'
import {
  agentAcceptedText,
  agentDisplayStateNow,
  agentRemoteFeedback,
  agentRemoteLine,
  agentRunAgentName,
  agentRunFeedback,
  copyAgentPromptFor,
  requestAgentTasksFor,
  useAgentAccepted,
  useAgentRemoteHosts,
  useAgentRemoteMark,
  useAgentRunVisible,
  type AgentRemoteOutcome,
} from '../../Editor/useAgentTask'
import {
  describeAgentViewTask,
  dismissAgentViewTask,
  markAgentViewTaskDone,
  moveAgentViewTask,
  queueAgentViewTask,
  reopenAgentViewTask,
  requeueAgentViewTask,
  retitleAgentViewTask,
  runAgentViewTasks,
} from './agentsViewActions'
import { projectColorStyle, useProjectColor } from './projectColor'
import { useAgentsScene } from './sceneContext'
import { VIEW_BOX, VIEW_STATE_WORDS, editorDisplayState } from './viewStates'
import '../../Editor/agentTasks.css'

// Column 3 of the agents view (SPEC § 6): the detail of the chosen task, in any
// state. It slides in from the right (the columns 1–2 make room: AgentsView's
// `has-detail`) and keeps its last task while it slides out. Its ✕, a press on
// the chosen card again or a click on the background (the brain, the room
// between the columns: AgentsView) close it — not Escape, not another project,
// not a discard, not a move.
//
// Everything at sight, scrolling inside, the foot fixed:
//   1. its state's box and name, since when (from the agent's block);
//   2. its title, editable in place — the card follows each keystroke, the line
//      is written when the field is left (Enter);
//   3. its project and section, two quiet menus that MOVE the task (its line,
//      brief and subtasks): to another section, or to another project's first
//      one — only a task no agent has worked on, nor on any of its subtasks,
//      leaves its note (a report stays with the note: agentViewTaskTravels); a
//      kanban card moves in its board, not from here (both menus disabled);
//   4. one line of facts: importance, deadline, subtasks, agent · machine;
//   5. by state: what the agent is doing, its question, why it failed, or a
//      line that says what a queued / accepted / not handed over task waits for;
//   6. its brief (the continuation lines of the task), rendered; a press turns
//      it into a field, written when left (a kanban card has none: one line);
//   7. the timeline of what the agent's block records (lib/agentTaskUi.ts →
//      agentThread: no event or hour is made up) — each report of the agent
//      at its time (`progressLog`), the earlier ones folded in a long one
//      (foldAgentThread);
//   8. to review / done: the agent's report;
//   9. the files it changed, when `task finish` recorded them (AgentChangedFiles;
//      after the report, as they can be dozens).
// The foot: "view it in the note", "copy prompt", "run on another computer" (with
// computers paired: one asks it at once, two or more turn the foot into the choice
// of one) and "discard" as icons, and the ONE action the state waits for (none
// while an agent works). Queued with a request to another computer, line 5 says
// what became of it — requested on, or refused there and why.
// Before an action writes, the task shown is checked to be the one chosen (its
// pin: agentViewTaskPinHolds): a task without a marker is keyed by its text, so
// a twin added above it elsewhere would take its key. Then nothing is written,
// a notice says so and the next press acts on the task shown.
//
// Without a time in the timeline: a progress line written by a CLI before 2.32.0
// (it kept the text, not when it came: no `progressLog`).

export function AgentTaskDetail({ projects, onOpenNote }: {
  projects: readonly AgentViewProject[]
  onOpenNote: (noteId: string, sectionId: string) => void
}) {
  const t = useT()
  const selected = useAgentsViewStore((s) => s.selected)
  const found = findAgentViewTask(projects, selected)
  // While it slides out it keeps showing its last task.
  const [last, setLast] = useState(found)
  if (found && (found.task !== last?.task || found.project !== last.project)) setLast(found)
  const shown = found ?? last
  return (
    <aside
      className={`av-detail av-glass${found ? ' is-open' : ''}`}
      aria-label={t.brain.agents.detail.label}
      aria-hidden={!found}
      inert={!found}
    >
      {shown && (
        <DetailBody
          key={`${shown.task.noteId}:${shown.task.key}`}
          project={shown.project}
          task={shown.task}
          projects={projects}
          onOpenNote={onOpenNote}
        />
      )}
    </aside>
  )
}

const reportFailure = (what: string) => (err: unknown) => console.error(`Agents view: failed to ${what}:`, err)

function DetailBody({ project, task, projects, onOpenNote }: {
  project: AgentViewProject
  task: AgentViewTask
  projects: readonly AgentViewProject[]
  onOpenNote: (noteId: string, sectionId: string) => void
}) {
  const t = useT()
  const s = t.brain.agents
  const a = t.editor.agentTask
  const block = useAgentTasksStore((st) => (task.id ? st.byId[task.id] : undefined))
  const loading = useAgentTasksStore((st) => st.pendingLoads > 0)
  const now = useAgentTasksStore((st) => st.now)
  const host = useAgentTasksStore((st) => st.host)
  const openSession = useAgentTasksStore((st) => st.openSession)
  const selectTask = useAgentsViewStore((st) => st.selectTask)
  const focusProject = useAgentsViewStore((st) => st.focusProject)
  const setNotice = useAgentsViewStore((st) => st.setNotice)
  const fontFamily = useEditorSettingsStore((st) => st.fontFamily)
  const content = useNotesStore((st) => st.notes.find((n) => n.id === task.noteId)?.sections.find((x) => x.id === task.sectionId)?.content ?? '')
  const runVisible = useAgentRunVisible()
  const scene = useAgentsScene()
  const color = useProjectColor(project.group)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // The agent's earlier updates, folded in a long timeline.
  const [threadOpen, setThreadOpen] = useState(false)
  // "Run on another computer": the paired computers, the foot turned into the choice of one (2 or more), the one being asked.
  const remoteHosts = useAgentRemoteHosts()
  const [picking, setPicking] = useState(false)
  const [requesting, setRequesting] = useState<string | null>(null)
  const remote = useAgentRemoteMark(task.id, task.state)
  // The task as it was chosen (remounted per key); taken again after each own write.
  const [pin, setPin] = useState(() => agentViewTaskPin(project.tasks, task))
  const [repin, setRepin] = useState(false)
  if (repin) {
    setRepin(false)
    setPin(agentViewTaskPin(project.tasks, task))
  }

  const { state } = task
  const display = editorDisplayState(task)
  const words = s.states[VIEW_STATE_WORDS[state]]
  // Back in the queue, what the block holds is from an earlier attempt (the report shows none of it either).
  // Accepted too: nobody has started it — what there is to say is who has it.
  const meta = state === 'queued' || state === 'accepted' || state === 'open' ? undefined : block?.meta
  const accepted = useAgentAccepted(t, task.id, display)
  const facts = useMemo(() => agentFacts(meta ?? {}, display ?? '', now), [meta, display, now])
  const thread = useMemo(() => (meta && display ? agentThread(meta, display, facts) : null), [meta, display, facts])
  const session = accepted ? accepted.sessionHere : task.id !== null && agentDesktopSessionHere(meta, host) !== null
  const desktop = AGENT_DESKTOP_SESSION_RE.test(meta?.desktopSession?.trim() ?? '')

  /** The selection follows a task whose key changed (a marker set or removed, a new title, a move). */
  const follow = (ref: AgentViewTaskRef | null) => {
    if (!ref) return
    const sel = useAgentsViewStore.getState().selected
    if (sel && sel.noteId === task.noteId && sel.key === task.key) selectTask(ref)
  }

  /** Is the task shown still the one chosen? If not, nothing is written: the notice says so, and it is the one chosen from now on. */
  const stillChosen = () => {
    if (agentViewTaskPinHolds(pin, project.tasks, task)) return true
    setPin(agentViewTaskPin(project.tasks, task))
    setNotice({ text: s.detail.changed, tone: 'warn' })
    return false
  }

  const act = async (what: () => Promise<unknown>) => {
    if (busy || !stillChosen()) return
    setBusy(true)
    try {
      await what()
    } catch (err) {
      reportFailure('act on a task')(err)
    } finally {
      setBusy(false)
      setRepin(true)
    }
  }

  // ── Since when: the agent's own times.
  const at = (v: string | undefined) => {
    const ms = Date.parse(v || '')
    return Number.isFinite(ms) ? ms : null
  }
  let since: string | null = null
  // (Not with no signal: "so far" would say it still runs — its hint says since when nothing was heard.)
  if (state === 'running' && facts.startedAt !== null) since = tf(a.elapsed, { time: formatAgentDuration(now - facts.startedAt) })
  else if (state === 'waiting' && at(meta?.lastSignal) !== null) since = tf(s.detail.ago, { time: formatAgentDuration(now - (at(meta?.lastSignal) as number)) })
  else if (['review', 'failed', 'interrupted', 'done'].includes(state) && facts.finishedAt !== null) since = tf(s.detail.ago, { time: formatAgentDuration(now - facts.finishedAt) })

  // ── The facts.
  const urgency = task.due && state !== 'done' ? dueUrgency(task.due) : null
  const importanceWord = task.importance === 'high' ? t.editor.task.importanceHigh : task.importance === 'medium' ? t.editor.task.importanceMedium : t.editor.task.importanceLow
  const who = accepted ? accepted.who : [facts.agent, facts.machine].filter(Boolean).join(' · ')

  // ── What the state says.
  const line = (v: string | undefined) => v?.replace(/\s+/g, ' ').trim() || null
  const percent = state === 'running' || state === 'waiting' || state === 'no-signal' ? agentPercent(meta) : null
  let say: ReactNode = null
  if (state === 'no-signal') {
    // Not working as far as anyone can tell: what the editor's report says of it (check it, or back to the queue).
    const last = at(meta?.lastSignal)
    say = (
      <p className="av-d-hint">
        {last !== null && now >= last
          ? tf(desktop ? a.noSignalHintDesktop : a.noSignalHint, { when: formatAgentDuration(now - last) })
          : desktop ? a.noSignalUnknownDesktop : a.noSignalUnknown}
      </p>
    )
  } else if (state === 'running') {
    if (line(meta?.progress) || percent !== null) {
      say = (
        <div className="av-d-prog">
          <div>
            <span>{line(meta?.progress)}</span>
            {percent !== null && <span className="av-tone-cyan">{tf(a.progressValue, { percent })}</span>}
          </div>
          {percent !== null && <i aria-hidden><b style={{ width: `${percent}%` }} /></i>}
        </div>
      )
    }
  } else if (state === 'waiting') {
    say = (
      <div className="av-d-say agent-tone--waiting">
        <b>{s.detail.question}</b>
        <p>{line(meta?.question) ?? a.thread.question}</p>
        <small>{desktop ? a.thread.replyHintDesktop : a.thread.replyHint}</small>
      </div>
    )
  } else if (state === 'failed') {
    say = (
      <div className="av-d-say agent-tone--failed">
        <b>{s.detail.failed}</b>
        <p>{line(meta?.failReason) ?? s.detail.noReason}</p>
      </div>
    )
  } else if (state === 'queued' && remote?.kind === 'rejected') {
    // Refused on the computer it was asked of: why (it is still queued, here and there).
    const reason = a.remote.reasons[remote.code]
    say = (
      <div className="av-d-say agent-tone--failed">
        <b>{tf(a.remote.chipRejected, { host: remote.host })}</b>
        <p>{reason.charAt(0).toLocaleUpperCase() + reason.slice(1)}</p>
      </div>
    )
  } else if (state === 'queued' && remote) {
    say = <p className="av-d-hint av-d-remote"><Monitor size={12} aria-hidden />{agentRemoteLine(t, remote, now)}</p>
  } else if (state === 'accepted') {
    say = <p className="av-d-hint">{agentAcceptedText(t, accepted?.nowOn ?? null)}</p>
  } else if (state === 'queued') {
    say = <p className="av-d-hint">{runVisible ? tf(s.detail.queuedRun, { agent: agentRunAgentName(t) }) : s.detail.queuedCopy}</p>
  } else if (state === 'open' && !task.id) {
    say = <p className="av-d-hint">{s.detail.open}</p>
  }

  // ── The timeline (what the block records) and the report.
  const when = (ms: number) => formatDate(ms, isSameDay(ms, now) ? a.timeFormat : a.dayFormat)
  const eventText = (e: AgentThreadEvent): ReactNode => {
    switch (e.kind) {
      case 'started': return <>{a.thread.started}{facts.branch && <> · <code>{facts.branch}</code></>}</>
      case 'progress': return e.text
      case 'question': return e.text ?? a.thread.question
      case 'failed': return e.text ?? a.states.failed
      case 'finished':
        return [
          a.thread.finished,
          facts.commits !== null ? plural(a.commits, facts.commits) : null,
          facts.filesChanged !== null ? plural(a.files, facts.filesChanged) : null,
        ].filter(Boolean).join(' · ')
      case 'interrupted': return a.states.interrupted
      case 'noSignal': return a.states.noSignal
    }
  }
  const fold = thread ? foldAgentThread(thread.events, threadOpen) : null
  const threadEvent = (e: AgentThreadEvent, i: number) => (
    <li key={i} className={e.now ? 'is-now' : undefined}>
      {e.at !== null
        ? <time dateTime={new Date(e.at).toISOString()} title={formatDate(e.at, a.dateFormat)}>{when(e.at)}</time>
        : <span className="av-d-tl-time"><CornerDownRight size={11} aria-hidden /></span>}
      <span>{eventText(e)}</span>
    </li>
  )
  const showReport = state === 'review' || state === 'done'
  const reportBody = showReport && meta ? block?.body ?? '' : ''
  const reportHtml = useMemo(() => (reportBody ? htmlFromMarkdown(reportBody, { columnWidths: false }) : ''), [reportBody])
  // Its pictures (screenshots, drawings): drawn, and opened larger on a click.
  const reportRef = useRef<HTMLDivElement>(null)
  const figures = useAgentReportFigures(reportRef, reportHtml)
  // The same object while the report is the same: React sets innerHTML again whenever this
  // prop changes identity, and that would wipe the drawings drawn into it.
  const reportBodyHtml = useMemo(() => ({ __html: reportHtml }), [reportHtml])
  const reportEmpty = !task.id ? null : !block ? (loading ? null : a.emptyMissing) : a.emptyFinished

  // ── The foot: the action the state waits for.
  const sendable = agentCanSend(display, task.checked)
  /** The task's id once it is queued: put in the queue first when it is not (a new id for one that never had one). Null when that was not written. */
  const ensureQueued = async (): Promise<string | null> => {
    if (task.id && display === 'queued') return task.id
    const id = !task.id ? await queueAgentViewTask(task) : (await requeueAgentViewTask(task)) ? task.id : null
    if (id && !task.id) follow({ noteId: task.noteId, key: id })
    return id
  }
  const copyPrompt = () => act(async () => {
    const id = await ensureQueued()
    const ok = id ? await copyAgentPromptFor(task.noteId, task.sectionId, [id]) : false
    setNotice({ text: ok ? a.promptCopied : a.copyFailed, tone: ok ? 'ok' : 'warn' })
  })
  // "Run on <computer>": queued first (as Run and Copy prompt), then the request — main signs it over the saved line.
  const canRequest = remoteHosts.length > 0 && sendable
  // The host picker never comes back by itself: once the task stops being sendable, it is closed.
  useEffect(() => { if (!canRequest) setPicking(false) }, [canRequest])
  const requestOn = (hostId: string) => act(async () => {
    setRequesting(hostId)
    try {
      const id = await ensureQueued()
      const outcome: AgentRemoteOutcome = id ? await requestAgentTasksFor(task.noteId, [id], hostId) : { ok: false, code: 'invalid_request' }
      if (outcome.ok) scene.current?.fireWave(task.noteId)
      setNotice(agentRemoteFeedback(t, outcome))
    } finally {
      setRequesting(null)
      setPicking(false)
    }
  })
  const remoteTitle = (name: string | null) => {
    const what = name ? `${tf(a.remote.runOn, { host: name })}. ${tf(a.remote.runOnHint, { host: name })}` : s.detail.runElsewhere
    return display === 'queued' ? what : `${what}. ${s.detail.requeueFirst}`
  }
  const queue = () => act(async () => {
    const id = await queueAgentViewTask(task)
    if (!id) return
    scene.current?.fireWave(task.noteId)
    follow({ noteId: task.noteId, key: id })
  })
  const runNow = () => act(async () => {
    if (!task.id) return
    const outcome = await runAgentViewTasks(task.noteId, [task.id])
    if (outcome.kind === 'terminal' || outcome.kind === 'app') scene.current?.fireWave(task.noteId)
    setNotice(agentRunFeedback(t, outcome))
  })
  const discard = () => act(async () => {
    setConfirming(false)
    follow(await dismissAgentViewTask(task))
  })

  /** Back to the queue: what failed / interrupted / no signal wait for, and the way back for a task to review or accepted (which are not sent from here). */
  const requeue = () => act(async () => { if (await requeueAgentViewTask(task)) scene.current?.fireWave(task.noteId) })
  let primary: ReactNode = null
  const prim = (label: string, icon: ReactNode, onClick: () => void, title?: string) => (
    <button type="button" className="av-d-prim" disabled={busy} title={title} onClick={onClick}>{icon}{label}</button>
  )
  if (state === 'open') primary = prim(s.queue, <Plus size={13} aria-hidden />, () => { void queue() })
  else if (state === 'queued') primary = runVisible
    ? prim(s.detail.runNow, <Play size={12} aria-hidden />, () => { void runNow() })
    : prim(a.copyPrompt, <ClipboardCopy size={13} aria-hidden />, () => { void copyPrompt() })
  else if (state === 'accepted') primary = session
    ? prim(a.session.label, <MessageSquareShare size={13} aria-hidden />, () => { void act(() => openSession(task.id as string)) }, a.session.hint)
    : prim(s.retry, <RotateCcw size={13} aria-hidden />, () => { void requeue() })
  else if (state === 'waiting') primary = session
    ? prim(a.session.label, <MessageSquareShare size={13} aria-hidden />, () => { void act(() => openSession(task.id as string)) }, a.session.hint)
    : <span className="av-d-hint">{desktop ? a.thread.replyHintDesktop : a.thread.replyHint}</span>
  else if (state === 'review') primary = prim(s.markDone, <Check size={13} aria-hidden />, () => { void act(() => markAgentViewTaskDone(task)) })
  else if (state === 'failed' || state === 'interrupted' || state === 'no-signal') primary = prim(s.retry, <RotateCcw size={13} aria-hidden />, () => { void requeue() })
  else if (state === 'done') primary = prim(a.reopen, <Undo2 size={13} aria-hidden />, () => { void act(() => reopenAgentViewTask(task)) }, a.reopenHint)
  else if (state === 'running') primary = <span className="av-d-hint">{facts.agent ? tf(s.detail.working, { agent: facts.agent }) : s.detail.workingAnyone}</span>
  const copyIcon = sendable && !(state === 'queued' && !runVisible)

  // ── Moving: the project and the section (a kanban card moves in its board: neither).
  // (`task` is a new object on every change of the reports and the clock: what agentDisplayStateNow reads.)
  const travels = useMemo(() => agentViewTaskTravels(content, task, agentDisplayStateNow), [content, task])
  // It stays only because an agent has it (or a subtask), not for a report it would leave behind.
  const taken = useMemo(() => !travels && agentViewTaskTravels(content, task, (_id, st) => st), [travels, content, task])
  const moveTo = (noteId: string, sectionId: string) => act(async () => {
    const moved = await moveAgentViewTask(task, { noteId, sectionId, anchor: null })
    if (!moved) return
    follow(moved)
    if (noteId !== task.noteId) focusProject(noteId)
  })
  const firstSectionOf = (p: AgentViewProject) => p.sections[0]?.id ?? p.allSections[0]?.id

  return (
    <div className="av-d">
      <div className="av-d-scroll">
        <header className="av-d-head">
          <span className={`agent-tone--${state}`} aria-hidden><AgentTaskBoxGlyph kind={VIEW_BOX[state]} size={15} /></span>
          <span className={`av-d-st agent-tone--${state}`}>{words}</span>
          {since && <span className="av-d-when">· {since}</span>}
          <button type="button" className="av-ib av-d-close" title={s.detail.close} aria-label={s.detail.close} onClick={() => selectTask(null)}>
            <X size={15} aria-hidden />
          </button>
        </header>

        <div>
          <DetailTitle task={task} stillChosen={stillChosen} onRetitled={(ref) => { setRepin(true); follow(ref) }} />
          <div className="av-d-path" style={projectColorStyle(color)}>
            <span className="av-tab" aria-hidden />
            <select
              aria-label={s.detail.project}
              title={task.inKanban ? s.detail.kanbanStays : travels ? s.detail.moveHint : taken ? s.detail.staysAccepted : s.detail.stays}
              value={task.noteId}
              disabled={busy || !travels}
              onChange={(e) => {
                const target = projects.find((p) => p.noteId === e.target.value)
                const sectionId = target && firstSectionOf(target)
                if (target && sectionId) void moveTo(target.noteId, sectionId)
              }}
              {...OWN_KEYS_PROPS}
            >
              {projects.map((p) => <option key={p.noteId} value={p.noteId}>{p.title.trim() || t.common.untitled}</option>)}
            </select>
            <span aria-hidden>/</span>
            <select
              aria-label={s.detail.section}
              title={task.inKanban ? s.detail.kanbanStays : s.detail.moveHint}
              value={task.sectionId}
              disabled={busy || task.inKanban}
              onChange={(e) => { void moveTo(task.noteId, e.target.value) }}
              {...OWN_KEYS_PROPS}
            >
              {project.allSections.map((sec) => <option key={sec.id} value={sec.id}>{sec.name}</option>)}
            </select>
          </div>
        </div>

        {(task.importance || task.due || task.subtasks > 0 || who) && (
          <div className="av-d-meta">
            {task.importance && (
              <span><i className={`av-d-imp is-${task.importance}`} aria-hidden />{tf(t.editor.task.importanceTooltip, { level: importanceWord })}</span>
            )}
            {task.due && (
              <span className={urgency === 'today' ? 'av-tone-amber' : urgency === 'overdue' ? 'av-tone-red' : undefined}>
                <CalendarDays size={12} aria-hidden />
                {urgency === 'today' ? s.today : formatDateStyle(dueDate(task.due), 'dayMonth')}
                {urgency === 'overdue' && ` · ${s.overdue}`}
              </span>
            )}
            {task.subtasks > 0 && <span><ListTree size={12} aria-hidden />{plural(s.detail.subtasks, task.subtasks)}</span>}
            {who && <span>{who}</span>}
          </div>
        )}

        {say}

        <DetailBrief task={task} content={content} stillChosen={stillChosen} onWritten={() => setRepin(true)} />

        {fold && thread && thread.events.length > 0 && (
          <div>
            <div className="av-d-lbl">{s.detail.timeline}</div>
            <ol className="av-d-tl">
              {fold.before.map((e, i) => threadEvent(e, i))}
              {fold.foldable && (
                <li>
                  <span aria-hidden />
                  <button type="button" className="agent-thread-more" aria-expanded={threadOpen} onClick={() => setThreadOpen((v) => !v)}>
                    {threadOpen ? a.thread.showFewer : plural(a.thread.showEarlier, fold.hidden)}
                  </button>
                </li>
              )}
              {fold.after.map((e, i) => threadEvent(e, fold.afterFrom + i))}
            </ol>
          </div>
        )}

        {showReport && task.id && (reportHtml || reportEmpty) && (
          <div>
            <div className="av-d-lbl">{s.detail.report}</div>
            {reportHtml ? (
              <div
                ref={reportRef}
                className="av-d-report agent-report-body chat-md prose-editor"
                style={{ '--prose-font-family': proseFontStack(fontFamily) } as CSSProperties}
                onClick={(e) => { if (!figures.onClick(e)) openLinksOutside(e) }}
                onKeyDown={(e) => { figures.onKeyDown(e) }}
              >
                <div className="ProseMirror" dangerouslySetInnerHTML={reportBodyHtml} />
              </div>
            ) : <p className="av-d-hint">{reportEmpty}</p>}
            {figures.figure && <AgentFigureViewer figure={figures.figure} onClose={figures.closeFigure} />}
          </div>
        )}

        {task.id && <AgentChangedFiles meta={meta} labelClassName="av-d-lbl" />}
      </div>

      <footer className="av-d-foot">
        {confirming ? (
          <>
            <p className="av-d-confirm" role="alert">{a.confirmDismiss}</p>
            <button type="button" className="av-d-sec" onClick={() => setConfirming(false)}>{t.common.cancel}</button>
            <button type="button" className="av-d-prim is-danger" disabled={busy} onClick={() => { void discard() }}>{a.dismiss}</button>
          </>
        ) : picking && canRequest ? (
          // Two or more computers paired: the foot asks which one (as it asks before a discard).
          <>
            <p className="av-d-confirm">{s.detail.runOnPick}</p>
            <button type="button" className="av-d-sec" onClick={() => setPicking(false)}>{t.common.cancel}</button>
            <span className="av-d-spacer" />
            {remoteHosts.map((h) => (
              <button
                key={h.hostId}
                type="button"
                className="av-d-sec av-d-host"
                title={remoteTitle(h.name)}
                disabled={busy}
                onClick={() => { void requestOn(h.hostId) }}
              >
                <Monitor size={13} aria-hidden />
                <span aria-live="polite">{requesting === h.hostId ? a.remote.requesting : h.name}</span>
              </button>
            ))}
          </>
        ) : (
          <>
            <button type="button" className="av-ib" title={s.detail.viewInNote} aria-label={s.detail.viewInNote} onClick={() => onOpenNote(task.noteId, task.sectionId)}>
              <ExternalLink size={14} aria-hidden />
            </button>
            {copyIcon && (
              <button
                type="button"
                className="av-ib"
                title={display === 'queued' ? a.copyPrompt : `${a.copyPrompt}. ${a.copyPromptRequeueHint}`}
                aria-label={a.copyPrompt}
                disabled={busy}
                onClick={() => { void copyPrompt() }}
              >
                <ClipboardCopy size={14} aria-hidden />
              </button>
            )}
            {(state === 'review' || (state === 'accepted' && session)) && (
              <button
                type="button"
                className="av-ib"
                title={s.retry}
                aria-label={s.retry}
                disabled={busy}
                onClick={() => { void requeue() }}
              >
                <RotateCcw size={14} aria-hidden />
              </button>
            )}
            {canRequest && (
              <button
                type="button"
                className="av-ib"
                title={remoteTitle(remoteHosts.length === 1 ? remoteHosts[0].name : null)}
                aria-label={remoteHosts.length === 1 ? tf(a.remote.runOn, { host: remoteHosts[0].name }) : s.detail.runElsewhere}
                disabled={busy}
                onClick={() => {
                  if (remoteHosts.length === 1) void requestOn(remoteHosts[0].hostId)
                  else setPicking(true)
                }}
              >
                <Monitor size={14} aria-hidden />
              </button>
            )}
            {task.id && (
              <button
                type="button"
                className="av-ib av-ib--danger"
                title={`${a.dismiss}. ${a.dismissHint}`}
                aria-label={a.dismiss}
                disabled={busy}
                onClick={() => {
                  if (display && agentDismissNeedsConfirm(display)) setConfirming(true)
                  else void discard()
                }}
              >
                <Trash2 size={14} aria-hidden />
              </button>
            )}
            <span className="av-d-spacer" />
            {primary}
          </>
        )}
      </footer>
    </div>
  )
}

/** Links of rendered text open in the browser, never inside the app's window. */
function openLinksOutside(e: ReactMouseEvent<HTMLElement>) {
  const link = (e.target as HTMLElement).closest('a')
  if (!link) return
  e.preventDefault()
  const href = link.getAttribute('href')
  if (href) void window.noteflow.openUrl(href)
}

/**
 * The title, editable in place: it reads as text, marks itself under the
 * pointer, shows the amber ring when focused. What is typed goes to the card at
 * once (the store's titleDraft); the line is written when the field is left —
 * Enter leaves it, Escape puts the title back. A double click on a card opens
 * the detail with this field focused.
 */
function DetailTitle({ task, stillChosen, onRetitled }: {
  task: AgentViewTask
  /** The detail's check before a write (it says why when not). */
  stillChosen: () => boolean
  onRetitled: (ref: AgentViewTaskRef | null) => void
}) {
  const t = useT()
  const draft = useAgentsViewStore((st) => (st.titleDraft && st.titleDraft.noteId === task.noteId && st.titleDraft.key === task.key ? st.titleDraft.text : null))
  const setTitleDraft = useAgentsViewStore((st) => st.setTitleDraft)
  const editTitleKey = useAgentsViewStore((st) => st.editTitleKey)
  const clearEditTitle = useAgentsViewStore((st) => st.clearEditTitle)
  const ref = useRef<HTMLTextAreaElement>(null)
  const revert = useRef(false)
  const written = agentTaskTitleText(task.line)

  useEffect(() => {
    if (editTitleKey !== task.key) return
    clearEditTitle()
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editTitleKey, task.key, clearEditTitle])

  const commit = async () => {
    const text = draft
    if (revert.current || text === null || !text.trim() || text.trim() === written || !stillChosen()) {
      revert.current = false
      setTitleDraft(null)
      return
    }
    const moved = await retitleAgentViewTask(task, text).catch((err) => {
      reportFailure('write the title')(err)
      return null
    })
    setTitleDraft(null)
    onRetitled(moved)
  }

  return (
    <textarea
      ref={ref}
      className="av-d-title"
      rows={1}
      aria-label={t.brain.agents.detail.titleLabel}
      value={draft ?? written}
      spellCheck
      onFocus={() => setTitleDraft({ noteId: task.noteId, key: task.key, text: written })}
      onChange={(e) => setTitleDraft({ noteId: task.noteId, key: task.key, text: e.target.value.replace(/\r?\n/g, ' ') })}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          revert.current = true
          e.currentTarget.blur()
        }
      }}
      onBlur={() => { void commit() }}
      {...OWN_KEYS_PROPS}
    />
  )
}

/**
 * The brief: the task's continuation lines, rendered (inline marks, links,
 * code), one line each. A press — or its pencil — turns it into a field; left,
 * it is written (Escape leaves it unchanged). A kanban card is one line: no
 * brief to edit.
 */
function DetailBrief({ task, content, stillChosen, onWritten }: {
  task: AgentViewTask
  content: string
  /** The detail's check before a write (it says why when not). */
  stillChosen: () => boolean
  onWritten: () => void
}) {
  const t = useT()
  const s = t.brain.agents.detail
  const [editing, setEditing] = useState<string | null>(null)
  const revert = useRef(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const at = locateAgentViewTask(content, task)
  const brief = at < 0 ? '' : agentTaskDescription(content, at)
  const html = useMemo(() => brief.split('\n').filter(Boolean).map((l) => inlineToHtml(l)).join('<br>'), [brief])
  const editable = !task.inKanban && at >= 0

  useEffect(() => {
    if (editing === null) return
    const el = ref.current
    if (el && document.activeElement !== el) {
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }, [editing])

  const open = () => { if (editable) setEditing(brief) }
  const close = async () => {
    const text = editing
    setEditing(null)
    if (revert.current || text === null || text === brief || !stillChosen()) {
      revert.current = false
      return
    }
    await describeAgentViewTask(task, text).catch(reportFailure('write the brief'))
    onWritten()
  }

  return (
    <div>
      <div className="av-d-lbl">
        {s.brief}
        {editable && editing === null && (
          <button type="button" className="av-ib av-ib--small" title={s.editBrief} aria-label={s.editBrief} onClick={open}>
            <Pencil size={12} aria-hidden />
          </button>
        )}
      </div>
      {editing !== null ? (
        <textarea
          ref={ref}
          className="av-d-edit"
          aria-label={s.brief}
          value={editing}
          spellCheck
          onChange={(e) => setEditing(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Escape') {
              e.preventDefault()
              revert.current = true
              e.currentTarget.blur()
            }
          }}
          onBlur={() => { void close() }}
          {...OWN_KEYS_PROPS}
        />
      ) : html ? (
        <div
          className={`av-d-body${editable ? ' is-editable' : ''}`}
          role={editable ? 'button' : undefined}
          tabIndex={editable ? 0 : undefined}
          title={editable ? s.editBrief : undefined}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('a')) openLinksOutside(e)
            else open()
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            open()
          }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <p
          className={`av-d-body is-empty${editable ? ' is-editable' : ''}`}
          role={editable ? 'button' : undefined}
          tabIndex={editable ? 0 : undefined}
          onClick={open}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            open()
          }}
        >
          {editable ? s.briefEmpty : task.inKanban ? s.briefKanban : ''}
        </p>
      )}
    </div>
  )
}
