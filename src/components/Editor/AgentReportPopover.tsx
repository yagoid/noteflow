import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Bot, Check, CircleCheck, ClipboardCopy, Hash, MessageSquareShare, Monitor, Play, RotateCcw, Trash2, Undo2, X } from 'lucide-react'
import { isSameDay } from 'date-fns'
import { useT } from '../../i18n/useT'
import { plural, tf } from '../../i18n/format'
import { formatDate, formatDateStyle } from '../../i18n/formatDate'
import { OWN_KEYS_PROPS } from '../../lib/keyScope'
import { htmlFromMarkdown } from '../../lib/markdownHtml'
import { AGENT_ACCEPTED, AGENT_DESKTOP_SESSION_RE, AGENT_NO_SIGNAL, agentDesktopSessionHere } from '../../lib/agentTasks'
import { agentModelShown, agentRanWith, type AgentRunOutcome } from '../../lib/agentRun'
import { agentRemoteStatus } from '../../lib/agentRemote'
import {
  agentCanSend,
  agentDismissNeedsConfirm,
  agentFacts,
  agentFootLayout,
  agentIsLive,
  agentPercent,
  agentReportActions,
  agentStateTone,
  agentThread,
  agentUsage,
  foldAgentThread,
  formatAgentDuration,
  formatAgentTokens,
  formatAgentUsd,
  type AgentReportAction,
  type AgentThreadEvent,
} from '../../lib/agentTaskUi'
import { useAgentTasksStore } from '../../stores/agentTasksStore'
import { useLanguageStore } from '../../stores/languageStore'
import { proseFontStack, useEditorSettingsStore } from '../../stores/editorSettingsStore'
import { followTaskMenu, taskMenuPosition, type TaskMenuPlacement } from './taskBadge'
import { AgentStateGlyph } from './AgentGlyphs'
import { AgentChangedFiles } from './AgentChangedFiles'
import { AGENT_FIGURE_VIEWER_CLASS, agentFigureViewerOpen, useAgentReportFigures } from './agentReportFigures'
import { AgentFigureViewer } from './AgentFigureViewer'
import { openInAgentsView, useCanOpenInAgentsView } from '../Brain/agents/openInAgentsView'
import { agentAcceptedText, agentRemoteFeedback, agentRunFeedback, agentRunHint, agentStateLabel, useAgentAccepted, useAgentDisplayState, useAgentRemoteHosts, useAgentRemoteNames, useAgentRunVisible, type AgentRemoteOutcome } from './useAgentTask'
import './agentTasks.css'

// The report of an agent task, a small card ("Ficha"): the state (its glyph,
// its name, where / how long, what it spent and — once over — with which agent
// and model), the task, a timeline of what the block
// records (started, what the agent is doing, its question, why it failed,
// finished…), the report the agent wrote — folded, "Read the full report"
// unfolds it —, the files it changed (AgentChangedFiles, from what `task finish`
// recorded in its git repo; after the report, as they can be dozens), a one-line strip with the facts no event carries, and the
// actions the state allows (lib/agentTaskUi.ts: agentReportActions laid out by
// agentFootLayout) — among them "Open in Claude", for an agent that works (or
// worked) in Claude Desktop on this computer: main opens its conversation.
// Opened from the task's chip (AgentTaskTrigger) or from its box
// (AgentTaskBox) when the box opens it: drawn (running / done, agentBoxGlyph)
// or unticked in a state that asks for a look (agentBoxOpensReport).
//
// Same mechanics as the task menu (TaskPickers.tsx → TaskMenuPopover):
// portalled to <body>, `position: fixed`, placed from its measured size with
// taskMenuPosition and kept there with followTaskMenu; closes on Escape, a
// click outside or a press on its own chip; Tab stays inside; its keys never
// reach the editor. Opened from a task's BOX (left of the text) its LEFT edge
// lines up with the box (`data-agent-anchor="start"` on the trigger) instead
// of its right edge with the chip.
// Next to its ✕, an icon (Bot, the agents view's own) takes the task to its
// detail in the agents view of the brain (Brain/agents/openInAgentsView.ts:
// its note's project, the task chosen — its view key is the marker's id); the
// report closes then. Only given the task's note, in the main window, with
// agent tasks on and for a note the view lists.

interface AgentReportPopoverProps {
  trigger: HTMLElement
  agentId: string
  /** The state on the task's LINE (it rules over the block's). */
  agentState: string
  /** The task's text as the note shows it. */
  title: string
  checked: boolean
  /** The note can be edited here: without it the menu only reads. */
  editable: boolean
  /**
   * The note is encrypted: it keeps no agent reports (main deletes its
   * agent.md), so the state is the line's as written — never a "no signal"
   * deduced from the missing block — and the empty report says why.
   */
  encrypted?: boolean
  onMarkDone: () => void
  onRequeue: () => void
  /** Unticks a done task (whose box opens this report instead of toggling). Without it the menu does not offer "Reopen". */
  onReopen?: () => void
  /** Removes the marker from the task and its report. */
  onDismiss: () => void
  /**
   * Copies the prompt that hands this ONE task to an agent — putting it back in
   * the queue first when it is not queued (the same as sending it from a text
   * selection). Resolves to whether the clipboard took it. Without it the menu
   * does not offer the action.
   */
  onCopyPrompt?: () => Promise<boolean>
  /**
   * Launches the agent of the settings on this ONE task — asking for the note's
   * project folder first when it has none, and putting the task back in the
   * queue when it is not queued. Without it the menu does not offer "Run".
   */
  onRun?: () => Promise<AgentRunOutcome>
  /**
   * Asks a paired computer (`hostId`) to run this ONE task — putting it back in the queue first
   * when it is not queued. Without it the menu offers no "Run on …".
   */
  onRequestRemote?: (hostId: string) => Promise<AgentRemoteOutcome>
  /** The task's note (the editor's: agentNoteId). Without it the menu does not offer the task's detail in the agents view. */
  noteId?: string | null
  /** `fromKeyboard`: closed with Escape or after an action — the focus goes back to the text. */
  onClose: (fromKeyboard: boolean) => void
}

/** What a report's control belongs to: a task list item or a kanban card. */
const TASK_OWNER = 'li[data-type="taskItem"], [data-kanban-card]'
const REPORT_EDGES = ['left', 'right'] as const
// Matches taskMenuPosition and the report's CSS max-width.
const REPORT_MARGIN = 8
const REPORT_MIN_WIDTH = 280
const REPORT_RESIZE_STEP = 24

type ReportEdge = (typeof REPORT_EDGES)[number]
type ReportSize = { left: number; width: number }

function reportWidthLimits(edge: ReportEdge, size: ReportSize) {
  const available = edge === 'left' ? size.left + size.width : window.innerWidth - size.left
  const max = Math.max(0, Math.floor(available - REPORT_MARGIN))
  return { min: Math.min(REPORT_MIN_WIDTH, max), max }
}

const ACTION_ICONS: Record<AgentReportAction, ReactNode> = {
  markDone: <CircleCheck size={14} aria-hidden />,
  requeue: <RotateCcw size={14} aria-hidden />,
  copyPrompt: <ClipboardCopy size={14} aria-hidden />,
  run: <Play size={13} aria-hidden />,
  openSession: <MessageSquareShare size={14} aria-hidden />,
  reopen: <Undo2 size={14} aria-hidden />,
  dismiss: <Trash2 size={14} aria-hidden />,
  copyId: <Hash size={14} aria-hidden />,
}

export function AgentReportPopover({
  trigger, agentId, agentState, title, checked, editable, encrypted = false, onMarkDone, onRequeue, onReopen, onDismiss, onCopyPrompt, onRun, onRequestRemote, noteId = null, onClose,
}: AgentReportPopoverProps) {
  const t = useT()
  const lang = useLanguageStore((st) => st.lang)
  const s = t.editor.agentTask
  const popoverRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const block = useAgentTasksStore((st) => st.byId[agentId])
  const loading = useAgentTasksStore((st) => st.pendingLoads > 0)
  const now = useAgentTasksStore((st) => st.now)
  const host = useAgentTasksStore((st) => st.host)
  const fontFamily = useEditorSettingsStore((st) => st.fontFamily)
  const display = useAgentDisplayState(agentId, agentState, encrypted, checked) ?? agentState
  const accepted = useAgentAccepted(t, agentId, display)
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState(false)
  // The agent's earlier updates, folded in a long timeline (foldAgentThread).
  const [threadOpen, setThreadOpen] = useState(false)
  const [promptFeedback, setPromptFeedback] = useState<'copied' | 'failed' | null>(null)
  const runVisible = useAgentRunVisible()
  // "Run on another computer": the computers this one can ask, and what the block says of a request.
  const remoteHosts = useAgentRemoteHosts()
  const [requesting, setRequesting] = useState<string | null>(null)
  const [remoteFeedback, setRemoteFeedback] = useState<{ hostId: string; text: string; tone: 'ok' | 'warn' } | null>(null)
  const canViewInAgents = useCanOpenInAgentsView(noteId)
  const [running, setRunning] = useState(false)
  const [runFeedback, setRunFeedback] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null)
  // "Open in Claude": in flight, just opened (the button says so), or why it did not open (the note line).
  const [opening, setOpening] = useState(false)
  const [sessionOpened, setSessionOpened] = useState(false)
  const [sessionNote, setSessionNote] = useState<string | null>(null)
  // The agent's report: folded under the timeline until "Read the full report".
  const [unfolded, setUnfolded] = useState(false)
  const [clipped, setClipped] = useState(false)
  const footRef = useRef<HTMLElement>(null)
  const [reportSize, setReportSize] = useState<ReportSize | null>(null)
  const [renderedWidth, setRenderedWidth] = useState(0)
  const resizeDrag = useRef<{ pointerId: number; startX: number; size: ReportSize } | null>(null)
  // The foot's actions that did not fit on one line: the secondary folds into its icon too.
  // Allow the label back when more space is available or the actions change.
  const [foldedFor, setFoldedFor] = useState<{ key: string; width: number } | null>(null)

  // Back in the queue, what the block still holds (started, the agent, why it
  // failed, its report…) is from an earlier attempt: an agent's `task start`
  // clears it. The report shows none of it — only the title, if the line has none.
  // (The block keeps it on disk: an undo that brings the old state back finds it.)
  // Accepted is the same — nobody has started it —, plus who has it (`accepted`).
  const queued = display === 'queued'
  const notStarted = queued || display === AGENT_ACCEPTED
  const meta = notStarted ? undefined : block?.meta
  // The agent works in Claude Desktop (any machine) — and, when it is this one, its conversation can be opened.
  const desktop = AGENT_DESKTOP_SESSION_RE.test(meta?.desktopSession?.trim() ?? '')
  const sessionHere = accepted ? accepted.sessionHere : agentDesktopSessionHere(meta, host) !== null
  const tone = agentStateTone(display)
  const live = agentIsLive(display)
  const facts = useMemo(() => agentFacts(meta ?? {}, display, now), [meta, display, now])
  const thread = useMemo(() => agentThread(meta ?? {}, display, facts), [meta, display, facts])
  const body = notStarted ? '' : block?.body ?? ''
  const remoteNames = useAgentRemoteNames(!!(block?.meta.runOn || block?.meta.runRejected))
  // Only while the task waits in the queue: a request (or its refusal) is old news once it runs.
  const remoteStatus = agentRemoteStatus(block?.meta, queued, remoteNames)
  const canRequest = !!onRequestRemote && editable && !encrypted && remoteHosts.length > 0 && agentCanSend(display, checked)
  const html = useMemo(() => (body ? htmlFromMarkdown(body, { columnWidths: false }) : ''), [body])
  // Its pictures (screenshots, drawings): drawn, and opened larger on a click. One loading or
  // drawn changes the height of the report: the fold is measured again.
  const [figuresLaidOut, setFiguresLaidOut] = useState(0)
  const figures = useAgentReportFigures(bodyRef, html, () => setFiguresLaidOut((n) => n + 1))
  // The same object while the report is the same: React sets innerHTML again whenever this
  // prop changes identity, and that would wipe the drawings drawn into it.
  const bodyHtml = useMemo(() => ({ __html: html }), [html])

  const actions = agentReportActions(display, { checked, editable, session: sessionHere })
    .filter((a) => (a !== 'copyPrompt' || !!onCopyPrompt) && (a !== 'run' || (!!onRun && runVisible)) && (a !== 'reopen' || !!onReopen))
  const layout = agentFootLayout(display, actions)
  const footKey = `${display}|${actions.join(',')}`
  const folded = foldedFor?.key === footKey && renderedWidth <= foldedFor.width
  const foot = folded && layout.secondary ? { ...layout, secondary: null, icons: [layout.secondary, ...layout.icons] } : layout

  // ── Dismiss: Escape (window capture: the editor stops keydown), a press outside
  //    or on the chip itself (whose click then must not reopen it).
  const onCloseRef = useRef(onClose)
  useLayoutEffect(() => { onCloseRef.current = onClose })
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (popoverRef.current?.contains(e.target as Node)) return
      // A picture of the report opened larger: its own press, the report stays.
      if (e.target instanceof Element && e.target.closest(`.${AGENT_FIGURE_VIEWER_CLASS}`)) return
      onCloseRef.current(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || agentFigureViewerOpen()) return
      e.preventDefault()
      e.stopPropagation()
      onCloseRef.current(true)
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])

  // ── Placement: decided when it opens (and on resize); afterwards — the report
  //    landing changes its height — it only follows its chip vertically.
  //    A state that changes live swaps the control it hangs from (the drawn box
  //    of `running` → the plain box and the chip of `review`…): React replaces
  //    that element, and a detached one measures 0 × 0 at the window's corner.
  //    So it follows the task's CURRENT control (liveAnchor), and stays put
  //    while there is none.
  const placed = useRef<TaskMenuPlacement | null>(null)
  const anchorRef = useRef<{ opener: HTMLElement; current: HTMLElement; owner: Element | null } | null>(null)
  useLayoutEffect(() => {
    const el = popoverRef.current
    if (!el) return
    if (anchorRef.current?.opener !== trigger) {
      anchorRef.current = { opener: trigger, current: trigger, owner: trigger.closest(TASK_OWNER) }
    }
    const anchor = anchorRef.current
    const place = (reopen: boolean) => {
      const size = { width: el.offsetWidth, height: el.offsetHeight }
      const viewport = { width: window.innerWidth, height: window.innerHeight }
      const target = liveAnchor(anchor, agentId)
      if (target) {
        const box = target.getBoundingClientRect()
        // Hung from a task's box (left of the text): left edges aligned, not right ones.
        const rect = target.dataset.agentAnchor === 'start' ? { top: box.top, bottom: box.bottom, right: box.left + size.width } : box
        if (reopen || !placed.current) placed.current = taskMenuPosition(rect, size, viewport)
        const { top, left } = followTaskMenu({ ...placed.current, left: reportSize?.left ?? placed.current.left }, rect, size, viewport)
        el.style.top = `${top}px`
        el.style.left = `${left}px`
      } else if (reportSize) {
        el.style.left = `${Math.max(REPORT_MARGIN, Math.min(reportSize.left, viewport.width - REPORT_MARGIN - size.width))}px`
      }
      const bounds = el.getBoundingClientRect()
      for (const handle of el.querySelectorAll<HTMLElement>('[data-report-resize-edge]')) {
        const { min, max } = reportWidthLimits(handle.dataset.reportResizeEdge as ReportEdge, bounds)
        handle.setAttribute('aria-valuemin', String(min))
        handle.setAttribute('aria-valuemax', String(max))
        handle.setAttribute('aria-valuenow', String(Math.round(bounds.width)))
      }
    }
    const onResize = () => {
      resizeDrag.current = null
      place(true)
    }
    const onScroll = (e: Event) => {
      // Its own scrolling middle is not the page moving.
      if (e.target instanceof Node && el.contains(e.target)) return
      place(false)
    }
    place(false)
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    }
  })

  useLayoutEffect(() => {
    const el = popoverRef.current
    if (!el) return
    const observer = new ResizeObserver(() => setRenderedWidth(el.offsetWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // A foot that wraps (long names, another language): the secondary action folds into its icon.
  useLayoutEffect(() => {
    const el = footRef.current
    const popover = popoverRef.current
    if (!el || !popover || confirming || folded || !layout.secondary) return
    const buttons = Array.from(el.querySelectorAll('button'))
    if (buttons.some((b) => b.offsetTop !== buttons[0].offsetTop)) setFoldedFor({ key: footKey, width: popover.offsetWidth })
  }, [confirming, folded, layout.secondary, footKey, renderedWidth])

  // Is the folded report taller than its preview? Only then it offers to unfold.
  useLayoutEffect(() => {
    const el = bodyRef.current
    setClipped(!!el && !unfolded && el.scrollHeight > el.clientHeight + 1)
  }, [html, unfolded, renderedWidth, figuresLaidOut])

  // The focus moves into the menu when it opens (the dialog itself: its name is
  // read, and Tab goes to the first action), and to "Cancel" when it asks.
  useEffect(() => { popoverRef.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => { if (confirming) cancelRef.current?.focus() }, [confirming])

  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(id)
  }, [copied])

  useEffect(() => {
    if (!promptFeedback) return
    const id = setTimeout(() => setPromptFeedback(null), 1600)
    return () => clearTimeout(id)
  }, [promptFeedback])

  useEffect(() => {
    if (!runFeedback) return
    const id = setTimeout(() => setRunFeedback(null), 5000)
    return () => clearTimeout(id)
  }, [runFeedback])

  useEffect(() => {
    if (!remoteFeedback) return
    const id = setTimeout(() => setRemoteFeedback(null), 5000)
    return () => clearTimeout(id)
  }, [remoteFeedback])

  function requestRemote(hostId: string) {
    if (requesting || !onRequestRemote) return
    setRequesting(hostId)
    setRemoteFeedback(null)
    void onRequestRemote(hostId)
      .then((outcome) => setRemoteFeedback({ hostId, ...agentRemoteFeedback(t, outcome) }), () => setRemoteFeedback({ hostId, ...agentRemoteFeedback(t, { ok: false, code: 'failed' }) }))
      .finally(() => setRequesting(null))
  }

  useEffect(() => {
    if (!sessionOpened) return
    const id = setTimeout(() => setSessionOpened(false), 1600)
    return () => clearTimeout(id)
  }, [sessionOpened])

  useEffect(() => {
    if (!sessionNote) return
    const id = setTimeout(() => setSessionNote(null), 5000)
    return () => clearTimeout(id)
  }, [sessionNote])

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    // The menu owns its keys: none reaches the editor's handlers or the app's
    // bubbling shortcuts. Escape is handled first, on window capture.
    e.stopPropagation()
    if (e.key !== 'Tab') return
    const root = popoverRef.current
    if (!root) return
    const focusables = Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], [data-report-resize-edge], .agent-report-body img, .agent-report-drawing'))
      .filter((el) => el.tabIndex >= 0)
    if (focusables.length === 0) {
      e.preventDefault()
      return
    }
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === root)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  function resizeReport(edge: ReportEdge, size: ReportSize, requestedWidth: number) {
    const { min, max } = reportWidthLimits(edge, size)
    const width = Math.max(min, Math.min(max, Math.round(requestedWidth)))
    const left = edge === 'left' ? size.left + size.width - width : size.left
    setReportSize((previous) => previous?.width === width && previous.left === left ? previous : { left, width })
  }

  function startResize(e: ReactPointerEvent<HTMLDivElement>) {
    const size = popoverRef.current?.getBoundingClientRect()
    if (!size || !e.isPrimary || e.button !== 0) return
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    resizeDrag.current = { pointerId: e.pointerId, startX: e.clientX, size }
  }

  function moveResize(e: ReactPointerEvent<HTMLDivElement>, edge: ReportEdge) {
    const drag = resizeDrag.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const delta = e.clientX - drag.startX
    resizeReport(edge, drag.size, drag.size.width + (edge === 'left' ? -delta : delta))
  }

  function resizeWithKeys(e: ReactKeyboardEvent<HTMLDivElement>, edge: ReportEdge) {
    const size = popoverRef.current?.getBoundingClientRect()
    if (!size) return
    const step = edge === 'left' ? -REPORT_RESIZE_STEP : REPORT_RESIZE_STEP
    switch (e.key) {
      case 'ArrowLeft': resizeReport(edge, size, size.width - step); break
      case 'ArrowRight': resizeReport(edge, size, size.width + step); break
      case 'Home': resizeReport(edge, size, 0); break
      case 'End': resizeReport(edge, size, Infinity); break
      default: return
    }
    e.preventDefault()
  }

  // Links of the report open in the browser, never inside the app's window.
  function onBodyClick(e: ReactMouseEvent<HTMLDivElement>) {
    const link = (e.target as HTMLElement).closest('a')
    if (!link) return
    e.preventDefault()
    const href = link.getAttribute('href')
    if (href) void window.noteflow.openUrl(href)
  }

  function run(action: AgentReportAction) {
    if (action === 'copyId') {
      void navigator.clipboard.writeText(agentId).then(() => setCopied(true), () => undefined)
      return
    }
    if (action === 'copyPrompt') {
      // The menu stays open: it says "copied" (and the task now shows as queued).
      void onCopyPrompt?.().then((ok) => setPromptFeedback(ok ? 'copied' : 'failed'), () => setPromptFeedback('failed'))
      return
    }
    if (action === 'openSession') {
      // The menu stays open: the button says "opened", or the note line why not.
      if (opening) return
      setOpening(true)
      setSessionNote(null)
      setRunFeedback(null)
      void useAgentTasksStore.getState().openSession(agentId)
        .then(
          (res) => (res.ok ? setSessionOpened(true) : setSessionNote(res.code === 'open_failed' ? s.session.openFailed : s.session.noSession)),
          () => setSessionNote(s.session.openFailed),
        )
        .finally(() => setOpening(false))
      return
    }
    if (action === 'run') {
      // The menu stays open: it says what happened (and the task now shows as queued).
      if (running || !onRun) return
      setRunning(true)
      setRunFeedback(null)
      setSessionNote(null)
      void onRun()
        .then((outcome) => setRunFeedback(agentRunFeedback(t, outcome)), () => setRunFeedback(agentRunFeedback(t, { kind: 'error', code: 'failed' })))
        .finally(() => setRunning(false))
      return
    }
    if (action === 'dismiss') {
      if (agentDismissNeedsConfirm(display) && !confirming) {
        setConfirming(true)
        return
      }
      onDismiss()
    } else if (action === 'markDone') {
      onMarkDone()
    } else if (action === 'reopen') {
      onReopen?.()
    } else {
      onRequeue()
    }
    onClose(true)
  }

  const labels: Record<AgentReportAction, string> = {
    markDone: s.markDone,
    requeue: s.requeue,
    copyPrompt: promptFeedback === 'copied' ? s.promptCopied : promptFeedback === 'failed' ? s.copyFailed : s.copyPrompt,
    run: runFeedback?.tone === 'ok' ? runFeedback.text : running ? s.run.starting : s.run.label,
    openSession: sessionOpened ? s.session.opened : s.session.label,
    reopen: s.reopen,
    dismiss: s.dismiss,
    copyId: copied ? s.copied : s.copyId,
  }
  /** What the button says besides its name, as its tooltip. */
  const hint = (action: AgentReportAction): string | null =>
    action === 'dismiss' ? s.dismissHint
      // Copying a task that is not queued also puts it back in the queue: say so.
      : action === 'copyPrompt' && display !== 'queued' ? s.copyPromptRequeueHint
        : action === 'run' ? (display !== 'queued' ? `${s.run.requeueHint}. ${agentRunHint(t)}` : agentRunHint(t))
          : action === 'openSession' ? s.session.hint
            : action === 'reopen' ? s.reopenHint
              : null
  const done = (action: AgentReportAction) =>
    (action === 'copyId' && copied) || (action === 'copyPrompt' && promptFeedback === 'copied') || (action === 'run' && runFeedback?.tone === 'ok')
    || (action === 'openSession' && sessionOpened)
  /** `icon`: folded into its icon — the name stays for screen readers and in the tooltip. */
  const button = (action: AgentReportAction, variant: 'icon' | 'secondary' | 'primary' | 'confirm' | 'quiet') => {
    const icon = variant === 'icon' || variant === 'quiet'
    const extra = hint(action)
    return (
      <button
        key={action}
        type="button"
        className={`agent-report-btn agent-report-btn--${variant}${action === 'dismiss' ? ' agent-report-btn--danger' : ''}${done(action) ? ' is-done' : ''}`}
        title={icon ? (extra ? `${labels[action]}. ${extra}` : labels[action]) : extra ?? undefined}
        disabled={(action === 'run' && running) || (action === 'openSession' && opening)}
        onClick={() => run(action)}
      >
        {done(action) ? <Check size={14} aria-hidden /> : ACTION_ICONS[action]}
        <span aria-live={action === 'copyId' || action === 'copyPrompt' || action === 'run' || action === 'openSession' ? 'polite' : undefined}>{labels[action]}</span>
      </button>
    )
  }

  // ── Head: where, how long, what it spent (and, once over, with which agent).
  const stateName = tone === 'unknown' ? display : agentStateLabel(t, tone)
  const duration = facts.durationMs !== null ? formatAgentDuration(facts.durationMs) : null
  // The agent with its model and effort, "claude (Opus 5.5 · high effort)": only once it is over, after what it spent.
  const ranWith = live || display === AGENT_NO_SIGNAL ? null : agentRanWith(
    facts.agent,
    facts.model,
    facts.effort && tf(s.effortShown, { level: s.run.effortLevels[facts.effort].toLocaleLowerCase() }),
  )
  const who = accepted ? accepted.who : [
    facts.machine,
    duration && (facts.finishedAt === null && live ? tf(s.elapsed, { time: duration }) : duration),
  ].filter(Boolean).join(' · ')
  // The agent's own estimate of how much is done: only while it works (running or waiting) — afterwards it is old news.
  const percent = live ? agentPercent(meta) : null
  const percentLabel = percent !== null ? tf(s.progressLabel, { percent }) : ''

  // What it has spent, whatever the state (`meta` is none while queued or accepted): the detail, per model, in the tooltip.
  const usage = agentUsage(meta)
  const usageAmount = usage && formatAgentUsd(usage.usd, lang, usage.partial)
  const usageDetail = usage && [
    ...usage.models.map((m) => [
      tf(s.usage.model, {
        model: agentModelShown(m.model.startsWith('claude-') ? 'claude' : null, m.model),
        input: formatAgentTokens(m.input, lang),
        output: formatAgentTokens(m.output, lang),
        cacheRead: formatAgentTokens(m.cacheRead, lang),
        cacheWrite: formatAgentTokens(m.cacheWrite, lang),
      }),
      formatAgentUsd(m.usd, lang) ?? s.usage.noPrice,
    ].join(' · ')),
    usage.usd !== null && s.usage.estimate,
    usageAmount && usage.partial && s.usage.partial,
    (live || display === AGENT_NO_SIGNAL) && s.usage.live,
  ].filter(Boolean).join('\n')

  // When another device was asked to run it.
  const when = (at: number) => formatDate(at, isSameDay(at, now) ? s.timeFormat : s.dayFormat)

  // ── Timeline.
  const lastSignal = Date.parse(meta?.lastSignal || '')
  const eventText = (e: AgentThreadEvent): ReactNode => {
    switch (e.kind) {
      case 'started':
        return (
          <>
            {s.thread.started}
            {facts.branch && <> · <span className="agent-report-mono">{facts.branch}</span></>}
          </>
        )
      case 'progress':
        return <span className="agent-report-progress">{e.text}</span>
      case 'question':
        return (
          <>
            <span className="agent-report-ask">{e.text ?? s.thread.question}</span>
            {/* Only the one it waits on: an earlier question was answered. */}
            {e.now && <span className="agent-report-hint">{desktop ? s.thread.replyHintDesktop : s.thread.replyHint}</span>}
          </>
        )
      case 'failed':
        return <span className="agent-report-bad">{e.text ?? s.states.failed}</span>
      case 'finished':
        return [
          s.thread.finished,
          facts.commits !== null ? plural(s.commits, facts.commits) : null,
          facts.filesChanged !== null ? plural(s.files, facts.filesChanged) : null,
        ].filter(Boolean).join(' · ')
      case 'interrupted':
        return s.states.interrupted
      case 'noSignal':
        return Number.isFinite(lastSignal) && now >= lastSignal
          ? tf(desktop ? s.noSignalHintDesktop : s.noSignalHint, { when: formatAgentDuration(now - lastSignal) })
          : desktop ? s.noSignalUnknownDesktop : s.noSignalUnknown
    }
  }

  const fold = foldAgentThread(thread.events, threadOpen)
  const threadEvent = (e: AgentThreadEvent, i: number) => (
    <li key={i} className={`agent-report-ev agent-report-ev--${e.kind}${e.now ? ' is-now' : ''}`}>
      {e.at !== null
        ? <time dateTime={new Date(e.at).toISOString()} title={formatDateStyle(e.at, 'dateTime')}>{formatDate(e.at, s.dateFormat)}</time>
        : <span className="agent-report-ev-time" />}
      <p>{eventText(e)}</p>
    </li>
  )

  const strip = [
    thread.leftover.branch,
    thread.leftover.commits !== null ? plural(s.commits, thread.leftover.commits) : null,
    thread.leftover.filesChanged !== null ? plural(s.files, thread.leftover.filesChanged) : null,
  ].filter((v): v is string => !!v)

  const emptyText = encrypted ? s.emptyEncrypted : queued ? s.emptyQueued : notStarted ? agentAcceptedText(t, accepted?.nowOn ?? null) : !block ? (loading ? '' : s.emptyMissing) : live || display === AGENT_NO_SIGNAL ? s.emptyWorking : s.emptyFinished

  return createPortal(
    <div
      ref={popoverRef}
      className={`agent-report agent-tone--${tone}`}
      style={reportSize ? { width: reportSize.width } : undefined}
      role="dialog"
      aria-label={s.report}
      aria-describedby={titleId}
      tabIndex={-1}
      contentEditable={false}
      onKeyDown={onKeyDown}
      {...OWN_KEYS_PROPS}
    >
      <header className="agent-report-head">
        <AgentStateGlyph tone={tone} size={20} />
        <div className="agent-report-who">
          {/* The bar shares the state's row, so the line below keeps the whole width. */}
          <div className="agent-report-line">
            <span className="agent-report-state">{stateName}</span>
            {percent !== null && (
              <div
                className="agent-report-meter"
                role="progressbar"
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={percentLabel}
                title={percentLabel}
              >
                <span className="agent-report-meter-track">
                  <span className="agent-report-meter-fill" style={{ width: `${percent}%` }} />
                </span>
                <span className="agent-report-meter-value" aria-hidden>{tf(s.progressValue, { percent })}</span>
              </div>
            )}
          </div>
          {who && <span className="agent-report-sub" title={who}>{who}</span>}
          {usage && usageDetail ? (
            <span className="agent-report-sub agent-report-usage" title={ranWith ? `${ranWith}\n${usageDetail}` : usageDetail}>
              {tf(s.usage.tokens, { tokens: formatAgentTokens(usage.tokens, lang) })}
              {usageAmount && <> · <span className="agent-report-cost">{usageAmount}</span></>}
              {ranWith && <> · {ranWith}</>}
              <span className="sr-only">{usageDetail}</span>
            </span>
          ) : ranWith && <span className="agent-report-sub" title={ranWith}>{ranWith}</span>}
        </div>
        {canViewInAgents && noteId && (
          <button
            type="button"
            className="agent-report-view"
            title={s.viewInAgents}
            aria-label={s.viewInAgents}
            onClick={() => {
              onClose(false)
              openInAgentsView({ noteId, taskKey: agentId })
            }}
          >
            <Bot size={15} aria-hidden />
          </button>
        )}
        <button type="button" className="agent-report-close" title={t.common.close} aria-label={t.common.close} onClick={() => onClose(true)}>
          <X size={14} />
        </button>
      </header>
      <h2 className="agent-report-title" id={titleId}>{title.trim() || block?.meta.title || s.untitled}</h2>

      <div className="agent-report-scroll">
        {thread.events.length > 0 && (
          <ol className="agent-report-thread">
            {fold.before.map((e, i) => threadEvent(e, i))}
            {fold.foldable && (
              <li className="agent-report-ev agent-report-ev--fold">
                <span className="agent-report-ev-time" />
                <button type="button" className="agent-thread-more" aria-expanded={threadOpen} onClick={() => setThreadOpen((v) => !v)}>
                  {threadOpen ? s.thread.showFewer : plural(s.thread.showEarlier, fold.hidden)}
                </button>
              </li>
            )}
            {fold.after.map((e, i) => threadEvent(e, fold.afterFrom + i))}
          </ol>
        )}

        {html ? (
          <div className={`agent-report-fold${unfolded ? ' is-open' : ''}${clipped ? ' is-clipped' : ''}`}>
            <div
              ref={bodyRef}
              className="agent-report-body chat-md prose-editor"
              style={{ '--prose-font-family': proseFontStack(fontFamily) } as CSSProperties}
              onClick={(e) => { if (!figures.onClick(e)) onBodyClick(e) }}
              onKeyDown={(e) => { figures.onKeyDown(e) }}
            >
              <div className="ProseMirror" dangerouslySetInnerHTML={bodyHtml} />
            </div>
            {figures.figure && <AgentFigureViewer figure={figures.figure} onClose={figures.closeFigure} />}
            {(clipped || unfolded) && (
              <button type="button" className="agent-report-more" aria-expanded={unfolded} onClick={() => setUnfolded((v) => !v)}>
                {unfolded ? s.readLess : s.readFull}
              </button>
            )}
          </div>
        ) : emptyText ? (
          <p className="agent-report-empty">{emptyText}</p>
        ) : null}

        <AgentChangedFiles meta={meta} />

        {strip.length > 0 && (
          <p className="agent-report-strip">
            {strip.map((item) => <span key={item}>{item}</span>)}
          </p>
        )}
      </div>

      {(remoteStatus || canRequest) && (
        <div className="agent-report-remote">
          {remoteStatus && (
            <p className={`agent-report-remote-status${remoteStatus.kind === 'rejected' ? ' is-rejected' : ''}`} role="status">
              <Monitor size={13} aria-hidden />
              <span>
                {remoteStatus.kind === 'requested'
                  ? remoteStatus.at !== null
                    ? tf(s.remote.requestedAt, { host: remoteStatus.host, when: when(remoteStatus.at) })
                    : tf(s.remote.requested, { host: remoteStatus.host })
                  : tf(s.remote.rejected, { host: remoteStatus.host, reason: s.remote.reasons[remoteStatus.code] })}
              </span>
            </p>
          )}
          {canRequest && (
            <div className="agent-report-remote-actions">
              {remoteHosts.map((h) => {
                const said = remoteFeedback?.hostId === h.hostId ? remoteFeedback : null
                return (
                  <button
                    key={h.hostId}
                    type="button"
                    className={`agent-report-btn agent-report-btn--secondary${said?.tone === 'ok' ? ' is-done' : ''}`}
                    title={tf(s.remote.runOnHint, { host: h.name })}
                    disabled={requesting !== null}
                    onClick={() => requestRemote(h.hostId)}
                  >
                    {said?.tone === 'ok' ? <Check size={14} aria-hidden /> : <Monitor size={14} aria-hidden />}
                    <span aria-live="polite">{said?.tone === 'ok' ? said.text : requesting === h.hostId ? s.remote.requesting : tf(s.remote.runOn, { host: h.name })}</span>
                  </button>
                )
              })}
            </div>
          )}
          {remoteFeedback?.tone === 'warn' && <p className="agent-report-run-note" role="status">{remoteFeedback.text}</p>}
        </div>
      )}

      <footer ref={footRef} className="agent-report-foot">
        {confirming ? (
          <>
            <p className="agent-report-confirm" role="alert">{s.confirmDismiss}</p>
            {/* The two answers never part: next to the question, or together on the line below (on the right). */}
            <div className="agent-report-confirm-actions">
              <button ref={cancelRef} type="button" className="agent-report-btn agent-report-btn--secondary" onClick={() => setConfirming(false)}>
                <span>{t.common.cancel}</span>
              </button>
              {button('dismiss', 'confirm')}
            </div>
          </>
        ) : (
          <>
            {foot.quiet.map((a) => button(a, 'quiet'))}
            <span className="agent-report-spacer" />
            {/* A run that did not start (or a prompt that had to be copied), a conversation that did not open: its own line, above the actions. */}
            {sessionNote ? <p className="agent-report-run-note" role="status">{sessionNote}</p>
              : runFeedback?.tone === 'warn' && <p className="agent-report-run-note" role="status">{runFeedback.text}</p>}
            {foot.icons.map((a) => button(a, 'icon'))}
            {foot.secondary && button(foot.secondary, 'secondary')}
            {foot.main && button(foot.main, 'primary')}
          </>
        )}
      </footer>
      {REPORT_EDGES.map((edge) => (
        <div
          key={edge}
          className={`agent-report-resize is-${edge}`}
          data-report-resize-edge={edge}
          role="separator"
          aria-orientation="vertical"
          aria-label={edge === 'left' ? s.resizeReportLeft : s.resizeReportRight}
          title={edge === 'left' ? s.resizeReportLeft : s.resizeReportRight}
          tabIndex={0}
          onPointerDown={startResize}
          onPointerMove={(e) => moveResize(e, edge)}
          onLostPointerCapture={() => { resizeDrag.current = null }}
          onKeyDown={(e) => resizeWithKeys(e, edge)}
        />
      ))}
    </div>,
    document.body,
  )
}

/**
 * The control the report hangs from now: the one it opened from while it is in
 * the page; once React has replaced it (the state changed live), the task's
 * control for this agent id (`data-agent-report-for` — the box or the chip,
 * the same side first), looked for in the task it opened from (its list item
 * or kanban card), else in the page. Null while the task shows none.
 */
function liveAnchor(anchor: { current: HTMLElement; owner: Element | null }, agentId: string): HTMLElement | null {
  if (anchor.current.isConnected) return anchor.current
  const scope = anchor.owner?.isConnected ? anchor.owner : document
  const start = anchor.current.dataset.agentAnchor === 'start'
  const found = Array.from(scope.querySelectorAll<HTMLElement>(`[data-agent-report-for="${CSS.escape(agentId)}"]`))
  // A nested task's controls sit inside its owner too: only the owner's own.
  const own = anchor.owner?.isConnected ? found.filter((c) => c.closest(TASK_OWNER) === anchor.owner) : found
  const next = own.find((c) => (c.dataset.agentAnchor === 'start') === start) ?? own[0]
  if (!next) return null
  anchor.current = next
  return next
}
