import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { Bot, Check, ChevronDown, ChevronRight, Copy, ListPlus, Monitor, Play } from 'lucide-react'
import { useT } from '../../i18n/useT'
import { plural, tf } from '../../i18n/format'
import { OWN_KEYS_PROPS } from '../../lib/keyScope'
import { agentEffortPreset, agentModelPreset } from '../../lib/agentRun'
import {
  agentTasksOfDoc,
  openAgentTaskCount,
  openAgentTasksOfDoc,
  queueOpenAgentTasks,
  queuedAgentIds,
  type AgentDocTask,
} from '../../lib/agentSend'
import { AGENT_LIVE_STATES } from '../../lib/agentTasks'
import { agentStateCounts, type AgentListGroupKey, type AgentListTask } from '../../lib/agentTaskList'
import { useAgentTasksStore } from '../../stores/agentTasksStore'
import { openInAgentsView, useCanOpenInAgentsView } from '../Brain/agents/openInAgentsView'
import { followTaskMenu, taskMenuPosition, type TaskMenuSide } from './taskBadge'
import { AgentBatchRow, AgentEffortRow, AgentFolderRow, AgentModelRow, AgentRunWithRow } from './AgentRunSettingsRows'
import { AgentStateGlyph } from './AgentGlyphs'
import { AgentTaskList } from './AgentTaskList'
import { revealAgentTask } from './agentTaskReveal'
import {
  agentDisplayStateNow,
  agentNoteId,
  agentRemoteAllRequested,
  agentRunFeedback,
  agentRunHint,
  copyAgentPrompt,
  newAgentTaskIdFor,
  agentRemoteFeedback,
  prepareAgentRun,
  requestAgentTasks,
  runAgentTasks,
  useAgentRemoteHosts,
  useAgentRemoteRunPlan,
  useAgentRunVisible,
} from './useAgentTask'
import './agentTasks.css'

// The queue bar: right of the note title, the agent tasks of the section this
// editor shows — one glyph and a number per state, every state its list shows
// (running, needs you, queued, no signal, then what an agent left behind: to
// review, failed, interrupted, done; lib/agentTaskList.ts → agentStateCounts;
// the names are the tooltips) — then, for the queued ones, "Copy prompt" as an
// icon and the split "▶ Run | ▾". Nothing at all while the section has none. Once something is
// queued, "queue all" (an icon before "Copy prompt") puts the other open tasks
// of the section in the queue at once (lib/agentSend.ts → openAgentTasksOfDoc).
//
// Mounted by Editor.tsx (it owns the document) through a portal into the slot
// NoteEditor leaves in the title row; only with the feature on. Narrow rows
// (a container query on the row, agentTasks.css) fold it into a pill — a
// glyph, the total and a dot when one needs you — that opens the same counts
// and actions in a popover.
//
// Next to the counts, an icon (Bot, the agents view's own) opens this note in
// the agents view of the brain, on its project (Brain/agents/openInAgentsView.ts;
// in the pill's popover, with its words under the counts). Only in the main
// window, for a note the view lists.
//
// The counts are one button: it opens the LIST of the section's agent tasks
// (AgentTaskList.tsx) in the same popover — grouped by state, needs you first,
// with each running task's percent and each queued one's place — whose rows go
// to the task and open its report. In the pill's popover the counts (with
// their words) are that button too, and the list replaces its content.
//
// "Run on <computer>" (one button per paired computer, in the ▾ and the pill's popover) sends only
// the queued tasks of the section without a pending request (useAgentRemoteRunPlan): a request
// leaves the line `queued` until that computer claims it, and a second press meanwhile would run
// them twice. With every one requested the buttons say "Requested on <computer>", disabled; to ask
// again for one task, its report keeps its own "Run on <computer>".
//
// The menu of the ▾ half of the Run button (and the pill's popover) holds what
// Run uses, each row the same setting as in Settings → Agent tasks, changed from here
// too. First WHAT Run opens — an agent in a terminal or a desktop app ("Run
// with"; only the choices that keep Run offered on this computer). With 2+
// queued tasks, how the agent does them — one after another or in parallel
// with subagents. Run in a terminal with Claude Code, Codex or Gemini CLI adds
// the model the agent starts with, and Claude Code its effort. Then the note's
// PROJECT FOLDER (local to this computer), where Run works — changed or
// removed there — and, in the ▾, "Copy prompt".

/** How long the recount waits after a change of the document: typing never walks it per keystroke. */
const RECOUNT_MS = 120
const FEEDBACK_MS = 1600
/** A run's feedback stays longer: an error has to be read. */
const RUN_FEEDBACK_MS = 5000

/** A count of the bar: a group of the list, whose key is also its tone (glyph and colour). */
type CountKey = AgentListGroupKey
/** The ones with an agent (or waiting for one) first, as before; then what an agent left behind. */
const COUNT_ORDER: readonly CountKey[] = ['running', 'waiting', 'queued', 'no-signal', 'review', 'failed', 'interrupted', 'done']
/** The words of each count (i18n `queueBar`). */
const COUNT_LABEL = {
  running: 'running', waiting: 'waiting', queued: 'queued', 'no-signal': 'noSignal',
  review: 'review', failed: 'failed', interrupted: 'interrupted', done: 'done',
} as const satisfies Record<CountKey, string>

function sameTasks(a: readonly AgentDocTask[], b: readonly AgentDocTask[]): boolean {
  return a.length === b.length && a.every((t, i) => t.id === b[i].id && t.state === b[i].state && t.checked === b[i].checked)
}

interface AgentDocScan {
  /** The marked tasks. */
  tasks: AgentDocTask[]
  /** How many open tasks "queue all" would add — only counted while something is queued (the button needs it). */
  open: number
}

function scanDoc(editor: Editor): AgentDocScan {
  const doc = editor.state.doc
  const tasks = agentTasksOfDoc(doc)
  const queued = tasks.some((t) => t.state === 'queued' && !t.checked)
  return { tasks, open: queued ? openAgentTaskCount(openAgentTasksOfDoc(doc)) : 0 }
}

/**
 * The marked tasks of the editor's document — and how many open ones "queue
 * all" would add — recounted a moment after it changes (and only when
 * something of them did).
 */
function useAgentDocTasks(editor: Editor): AgentDocScan {
  const [scan, setScan] = useState<AgentDocScan>(() => scanDoc(editor))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const recount = () => {
      timer = null
      if (editor.isDestroyed) return
      const next = scanDoc(editor)
      setScan((prev) => (prev.open === next.open && sameTasks(prev.tasks, next.tasks) ? prev : next))
    }
    // 'transaction', not 'update': content that arrives from outside (a sync, the
    // CLI changing a state) replaces the document without emitting an update.
    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged && !timer) timer = setTimeout(recount, RECOUNT_MS)
    }
    editor.on('transaction', onTransaction)
    recount()
    return () => {
      editor.off('transaction', onTransaction)
      if (timer) clearTimeout(timer)
    }
  }, [editor])
  return scan
}

export function AgentQueueBar({ editor }: { editor: Editor }) {
  const t = useT()
  const s = t.editor.agentTask
  const { tasks, open: openCount } = useAgentDocTasks(editor)
  // 'No signal' depends on the reports and on the store's clock — only while
  // some task is running / waiting: otherwise the bar never follows the store.
  const live = tasks.some((task) => AGENT_LIVE_STATES.includes(task.state))
  useAgentTasksStore((st) => (live ? st.byId : null))
  useAgentTasksStore((st) => (live ? st.now : 0))
  useAgentTasksStore((st) => (live ? st.pendingLoads : 0))
  useAgentTasksStore((st) => (live ? st.settings.staleMinutes : 0))
  const counts = agentStateCounts(tasks, agentDisplayStateNow)
  const total = COUNT_ORDER.reduce((sum, key) => sum + counts[key], 0)

  const runVisible = useAgentRunVisible()
  const noteId = agentNoteId(editor)
  const loadFolder = useAgentTasksStore((st) => st.loadFolder)
  const folderState = useAgentTasksStore((st) => (noteId ? st.folders[noteId] : undefined))
  // The saved folder is gone: the ▾ that holds it says so.
  const folderMissing = !!folderState?.folder && folderState.exists === false
  const showFolder = runVisible && !!noteId
  // "Run on another computer": one action per paired computer, in the popover of Run (▾) and of the pill.
  const remoteHosts = useAgentRemoteHosts()
  const canRequest = remoteHosts.length > 0 && !!noteId && editor.isEditable
  // The ▾ exists for Run's options or for the computers to ask (also where Run itself is not offered).
  const canMore = showFolder || canRequest
  const [requesting, setRequesting] = useState<string | null>(null)
  // What "Run on …" sends: the queued tasks of the section not requested yet (once agent.md was read).
  const queuedIds = queuedAgentIds(tasks)
  const remotePlan = useAgentRemoteRunPlan(noteId, queuedIds, canRequest && queuedIds.length > 0)
  const remoteAllRequested = agentRemoteAllRequested(t, remotePlan)
  const [remoteFeedback, setRemoteFeedback] = useState<{ hostId: string; text: string; tone: 'ok' | 'warn' } | null>(null)
  const canOpenView = useCanOpenInAgentsView(noteId)
  // Run in a terminal with an agent that takes a model: the ▾ (and the pill) say which one and change it.
  const modelAgent = useAgentTasksStore((st) => agentModelPreset(st.settings))
  // …and, with Claude Code, its effort.
  const effortAgent = useAgentTasksStore((st) => agentEffortPreset(st.settings))

  const [feedback, setFeedback] = useState<'copied' | 'failed' | null>(null)
  const [running, setRunning] = useState(false)
  const [runFeedback, setRunFeedback] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null)
  // What the popover hangs from and holds: the pill (counts, actions and Run's settings), the ▾ of Run (Run's
  // settings and Copy prompt), or the list of the tasks — from the bar's counts ('list') or the pill's ('pill-list').
  const [open, setOpen] = useState<'pill' | 'more' | 'list' | 'pill-list' | null>(null)
  const pillRef = useRef<HTMLButtonElement>(null)
  const countsRef = useRef<HTMLButtonElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!feedback) return
    const id = setTimeout(() => setFeedback(null), FEEDBACK_MS)
    return () => clearTimeout(id)
  }, [feedback])

  useEffect(() => {
    if (!remoteFeedback) return
    const id = setTimeout(() => setRemoteFeedback(null), RUN_FEEDBACK_MS)
    return () => clearTimeout(id)
  }, [remoteFeedback])

  useEffect(() => {
    if (!runFeedback) return
    const id = setTimeout(() => setRunFeedback(null), RUN_FEEDBACK_MS)
    return () => clearTimeout(id)
  }, [runFeedback])

  // The note's folder, read when the bar appears and again whenever its popover opens
  // (another window may have changed it).
  const barShown = total > 0
  useEffect(() => {
    if (!showFolder || !noteId || !(barShown || open)) return
    void loadFolder(noteId).catch((err) => console.error('Failed to read the project folder:', err))
  }, [showFolder, noteId, barShown, open, loadFolder])

  // The popover: placed under what opened it, closed by Escape, a press outside
  // or the window changing size (the row may have room for the whole bar again).
  useLayoutEffect(() => {
    const el = popRef.current
    const anchor = open === 'pill' || open === 'pill-list' ? pillRef.current
      : open === 'more' ? moreRef.current
        : open === 'list' ? countsRef.current
          : null
    if (!open || !el || !anchor) return
    const close = () => setOpen(null)
    // The side it opened on: kept while it changes size (rows come and go as "Run with" changes).
    let side: TaskMenuSide | null = null
    const place = () => {
      // Folded away (the row changed between the bar and the pill): nothing to hang from.
      const hidden = (node: Element | null) => !!node && getComputedStyle(node).display === 'none'
      if (hidden(anchor) || hidden(anchor.closest('.agent-queue-full'))) {
        close()
        return
      }
      const rect = anchor.getBoundingClientRect()
      const size = { width: el.offsetWidth, height: el.offsetHeight }
      const viewport = { width: window.innerWidth, height: window.innerHeight }
      const placed = taskMenuPosition(rect, size, viewport)
      // Re-placed after a change of size: still right-aligned to its anchor, on the same side.
      const { top, left } = side ? followTaskMenu({ left: placed.left, side }, rect, size, viewport) : placed
      side ??= placed.side
      el.style.top = `${top}px`
      el.style.left = `${left}px`
    }
    place()
    const resized = new ResizeObserver(place)
    resized.observe(el)
    // The list: straight to its first row (the arrows go on from there).
    const first = open === 'list' || open === 'pill-list' ? el.querySelector<HTMLElement>('.agent-tasklist-row') : null
    ;(first ?? el).focus({ preventScroll: true })
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (el.contains(target) || anchor.contains(target)) return
      close()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close()
      anchor.focus()
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', close)
    return () => {
      resized.disconnect()
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  // The ▾ of Run only exists while something is queued: its menu goes with it (adjusted while rendering,
  // so it never floats without its anchor nor comes back by itself).
  if (open === 'more' && !(counts.queued > 0 && canMore)) setOpen(null)

  // Nothing left to count (the last one finished): the bar goes, and its popover with it — never left
  // open behind a bar that is not there (its listeners would outlive it).
  if (open && total === 0) setOpen(null)
  if (total === 0) return null

  async function copyPrompt() {
    // Read from the document NOW: the recount may be a moment behind.
    const ids = queuedAgentIds(agentTasksOfDoc(editor.state.doc))
    setFeedback((await copyAgentPrompt(editor, ids)) ? 'copied' : 'failed')
  }

  /**
   * "Queue all": every open task of the section (openAgentTasksOfDoc — no
   * marker, unchecked, with text; the outermost; kanban cards too) into the
   * queue, in ONE transaction (one undo takes them all back). The counts of the
   * bar follow by themselves (the recount after a change of the document).
   */
  function queueAll(button: HTMLButtonElement) {
    if (!editor.isEditable) return
    // Read from the document NOW: the recount may be a moment behind.
    const found = openAgentTasksOfDoc(editor.state.doc)
    if (found.length === 0) return
    const tr = editor.state.tr
    queueOpenAgentTasks(tr, found, (taken) => newAgentTaskIdFor(editor, taken))
    if (!tr.docChanged) return
    // The button goes once nothing is left to queue: the focus moves on to "Copy prompt", next to it.
    const hadFocus = document.activeElement === button
    const copy = (button.closest('.agent-queue-pop') ?? button.parentElement)?.querySelector<HTMLButtonElement>('.agent-queue-copy')
    editor.view.dispatch(tr)
    if (hadFocus) copy?.focus()
  }

  /** "Run": the queued tasks of the section, in the note's folder (asked for the first time). The note is not touched. */
  async function run() {
    if (running) return
    setRunning(true)
    setRunFeedback(null)
    try {
      const blocked = await prepareAgentRun(editor)
      if (blocked) {
        setRunFeedback(agentRunFeedback(t, blocked))
        return
      }
      const ids = queuedAgentIds(agentTasksOfDoc(editor.state.doc))
      setRunFeedback(agentRunFeedback(t, ids.length > 0 ? await runAgentTasks(editor, ids) : { kind: 'error', code: 'no_queued_tasks' }))
    } finally {
      setRunning(false)
    }
  }

  /** "Run on <computer>": the queued tasks of the section, asked of that computer (it runs them when it syncs). */
  async function requestRemote(hostId: string) {
    if (requesting || !remotePlan.ready) return
    // Read from the document NOW (the recount may be a moment behind), less what is already requested.
    const pending = new Set(queuedIds.filter((id) => !remotePlan.runnable.includes(id)))
    const ids = queuedAgentIds(agentTasksOfDoc(editor.state.doc)).filter((id) => !pending.has(id))
    if (ids.length === 0) return
    setRequesting(hostId)
    setRemoteFeedback(null)
    try {
      const outcome = await requestAgentTasks(editor, ids, hostId)
      // Before `requesting` clears: no render may offer the same tasks again.
      if (outcome.ok) remotePlan.markSent(ids, outcome.host)
      setRemoteFeedback({ hostId, ...agentRemoteFeedback(t, outcome) })
    } finally {
      setRequesting(null)
    }
  }

  const shown = COUNT_ORDER.filter((key) => counts[key] > 0)
  const listOpen = open === 'list' || open === 'pill-list'
  /**
   * The counts, one button that opens the list of the tasks. `named`: the state's words next to the
   * glyph (the pill's popover, where the list then replaces its content); the bar has them as tooltips.
   */
  const countList = (named: boolean) => (
    <button
      ref={named ? undefined : countsRef}
      type="button"
      className={`agent-queue-counts${named ? ' is-named' : ''}${!named && open === 'list' ? ' is-open' : ''}`}
      aria-haspopup="dialog"
      aria-expanded={named ? false : open === 'list'}
      onClick={() => setOpen((v) => (named ? 'pill-list' : v === 'list' ? null : 'list'))}
    >
      {shown.map((key) => (
        <span key={key} className={`agent-queue-count agent-tone--${key}`} title={plural(s.queueBar[COUNT_LABEL[key]], counts[key])}>
          <AgentStateGlyph tone={key} size={14} />
          {named ? (
            <span>{plural(s.queueBar[COUNT_LABEL[key]], counts[key])}</span>
          ) : (
            <>
              <span aria-hidden>{counts[key]}</span>
              <span className="agent-sr">{plural(s.queueBar[COUNT_LABEL[key]], counts[key])}</span>
            </>
          )}
        </span>
      ))}
      <span className="agent-sr">{s.queueBar.showList}</span>
      {named && <ChevronRight size={13} className="agent-queue-counts-go" aria-hidden />}
    </button>
  )
  /** A row of the list: the list closes, the editor goes to the task and opens its report. */
  const pickTask = (task: AgentListTask) => {
    const anchor = open === 'pill-list' ? pillRef.current : countsRef.current
    setOpen(null)
    // Nowhere for the focus to go (a read-only editor, a task gone): back to what opened the list.
    if (!revealAgentTask(editor, task)) anchor?.focus()
  }
  /**
   * "Open in the agents view": this note's project there. `named`: with its words (the pill's
   * popover); in the bar, an icon with the words as its tooltip.
   */
  const viewButton = (named: boolean) => noteId && (
    <button
      type="button"
      className="agent-queue-view"
      title={s.queueBar.openInView}
      aria-label={named ? undefined : s.queueBar.openInView}
      onClick={() => {
        setOpen(null)
        openInAgentsView({ noteId })
      }}
    >
      <Bot size={14} aria-hidden />
      {named && <span>{s.queueBar.openInViewShort}</span>}
    </button>
  )
  const ranOk = runFeedback?.tone === 'ok'
  const copyLabel = feedback === 'copied' ? s.promptCopied : feedback === 'failed' ? s.copyFailed : s.copyPrompt
  /** "Copy prompt": its icon (the name is the tooltip) while "Run" is the main action; with its words when it is alone, or saying how it went. */
  const copyButton = (named: boolean) => (
    <button
      type="button"
      className={`agent-queue-btn agent-queue-copy${named || feedback ? '' : ' is-icon'}${feedback === 'copied' ? ' is-done' : ''}${feedback === 'failed' ? ' is-warn' : ''}`}
      title={s.queueBar.copyPromptHint}
      onClick={() => { void copyPrompt() }}
    >
      {feedback === 'copied' ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      <span aria-live="polite">{copyLabel}</span>
    </button>
  )
  // "Queue all": only once something is queued (the bar's actions exist) and while some open task is left.
  const canQueueAll = openCount > 0 && editor.isEditable
  /** `named`: with its words (the pill's popover); in the bar, an icon with the words as its tooltip. */
  const queueAllButton = (named: boolean) => (
    <button
      type="button"
      className={`agent-queue-btn agent-queue-all${named ? '' : ' is-icon'}`}
      title={plural(s.queueBar.queueAll, openCount)}
      aria-label={named ? undefined : plural(s.queueBar.queueAll, openCount)}
      onClick={(e) => queueAll(e.currentTarget)}
    >
      <ListPlus size={14} aria-hidden />
      {named && <span>{plural(s.queueBar.queueAllShort, openCount)}</span>}
    </button>
  )
  const runButton = (
    <button
      type="button"
      className={`agent-queue-btn agent-queue-btn--run${ranOk ? ' is-done' : ''}`}
      title={agentRunHint(t)}
      disabled={running}
      onClick={() => { void run() }}
    >
      {ranOk ? <Check size={13} aria-hidden /> : <Play size={12} className="agent-queue-play" aria-hidden />}
      <span aria-live="polite">{ranOk ? runFeedback.text : running ? s.run.starting : s.run.label}</span>
    </button>
  )
  // What went wrong with a run (or a prompt that had to be copied, or a request): said next to the actions.
  const warning = runFeedback?.tone === 'warn' ? runFeedback.text : remoteFeedback?.tone === 'warn' ? remoteFeedback.text : null
  const runNote = warning && (
    <span className="agent-run-note" role="status" title={warning}>{warning}</span>
  )
  const remoteButtons = canRequest && (
    <div className="agent-queue-actions agent-queue-remote">
      {remoteHosts.map((h) => {
        const said = remoteFeedback?.hostId === h.hostId && remoteFeedback.tone === 'ok' ? remoteFeedback : null
        return (
          <button
            key={h.hostId}
            type="button"
            className={`agent-queue-btn${said ? ' is-done' : ''}`}
            title={remoteAllRequested && !said ? remoteAllRequested.hint : tf(s.remote.runOnHint, { host: h.name })}
            disabled={requesting !== null || !remotePlan.ready || remotePlan.runnable.length === 0}
            onClick={() => { void requestRemote(h.hostId) }}
          >
            {said ? <Check size={14} aria-hidden /> : <Monitor size={13} aria-hidden />}
            <span aria-live="polite">
              {said ? said.text : requesting === h.hostId ? s.remote.requesting : remoteAllRequested ? remoteAllRequested.text : tf(s.remote.runOn, { host: h.name })}
            </span>
          </button>
        )
      })}
    </div>
  )
  const moreButton = (
    <button
      ref={moreRef}
      type="button"
      className={`agent-queue-more${open === 'more' ? ' is-open' : ''}${folderMissing ? ' is-missing' : ''}`}
      aria-haspopup="dialog"
      aria-expanded={open === 'more'}
      aria-label={folderMissing ? `${s.run.more}. ${s.run.folderMissing}` : s.run.more}
      title={folderMissing ? `${s.run.more}. ${s.run.folderMissing}` : s.run.more}
      onClick={() => setOpen((v) => (v === 'more' ? null : 'more'))}
    >
      <ChevronDown size={13} aria-hidden />
    </button>
  )
  const queued = counts.queued > 0
  // How several tasks are done only matters when there are several to send.
  const several = counts.queued > 1
  // The pill: the glyph of the liveliest state, the total, and a dot when one needs you.
  const pillTone: CountKey = shown.find((key) => key !== 'waiting') ?? 'waiting'

  function onPopKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    // Its keys are its own (Escape is taken first, on window capture).
    e.stopPropagation()
  }

  return (
    <div className="agent-queue" role="group" aria-label={s.queueBar.label}>
      <div className="agent-queue-full">
        {countList(false)}
        {canOpenView && viewButton(false)}
        {runNote}
        {queued && (
          <>
            <span className="agent-queue-sep" aria-hidden />
            <div className="agent-queue-actions">
              {canQueueAll && queueAllButton(false)}
              {copyButton(!runVisible)}
              {runVisible ? (
                <span className="agent-run-split">
                  {runButton}
                  {canMore && moreButton}
                </span>
              ) : canMore && <span className="agent-queue-more-alone">{moreButton}</span>}
            </div>
          </>
        )}
      </div>
      <button
        ref={pillRef}
        type="button"
        className={`agent-queue-pill${open === 'pill' || open === 'pill-list' ? ' is-open' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open === 'pill' || open === 'pill-list'}
        aria-label={plural(s.queueBar.pill, total)}
        title={shown.map((key) => plural(s.queueBar[COUNT_LABEL[key]], counts[key])).join(' · ')}
        onClick={() => setOpen((v) => (v === 'pill' || v === 'pill-list' ? null : 'pill'))}
      >
        <AgentStateGlyph tone={pillTone} size={14} />
        <span className="agent-queue-pill-count">{total}</span>
        {counts.waiting > 0 && <span className="agent-queue-pill-ask" aria-hidden />}
      </button>
      {listOpen && createPortal(
        <div
          ref={popRef}
          className="agent-tasklist"
          role="dialog"
          aria-label={s.queueBar.label}
          tabIndex={-1}
          onKeyDown={onPopKeyDown}
          {...OWN_KEYS_PROPS}
        >
          <AgentTaskList editor={editor} onPick={pickTask} />
        </div>,
        document.body,
      )}
      {open && !listOpen && createPortal(
        <div
          ref={popRef}
          className="agent-queue-pop"
          role="dialog"
          aria-label={open === 'pill' ? s.queueBar.label : s.run.more}
          tabIndex={-1}
          onKeyDown={onPopKeyDown}
          {...OWN_KEYS_PROPS}
        >
          {open === 'pill' && countList(true)}
          {open === 'pill' && canOpenView && viewButton(true)}
          {open === 'pill' && queued && canQueueAll && (
            <div className="agent-queue-actions agent-queue-all-row">{queueAllButton(true)}</div>
          )}
          {open === 'pill' && queued && (
            <div className="agent-queue-actions">
              {copyButton(true)}
              {runVisible && runButton}
            </div>
          )}
          {open === 'pill' && queued && remoteButtons}
          {open === 'pill' && runNote}
          {queued && runVisible && <AgentRunWithRow />}
          {several && <AgentBatchRow />}
          {queued && runVisible && modelAgent && <AgentModelRow key={`model-${modelAgent}`} agent={modelAgent} />}
          {queued && runVisible && effortAgent && <AgentEffortRow key={`effort-${effortAgent}`} agent={effortAgent} />}
          {showFolder && noteId && <AgentFolderRow noteId={noteId} />}
          {open === 'more' && queued && remoteButtons}
          {open === 'more' && queued && <div className="agent-queue-actions">{copyButton(true)}</div>}
        </div>,
        document.body,
      )}
    </div>
  )
}
