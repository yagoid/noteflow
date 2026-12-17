// @vitest-environment happy-dom
// The agent state of a task — its text chip, or its own box for running /
// done — and the report menu it opens (AgentTaskChip.tsx,
// AgentReportPopover.tsx): what shows for each state, what a click does, and
// the menu's actions — discard asks first while an agent may still be at work.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createElement, act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AgentTaskBox, AgentTaskTrigger } from '../../src/components/Editor/AgentTaskChip'
import { AgentReportPopover } from '../../src/components/Editor/AgentReportPopover'
import { resetAgentTasksStoreForTests, useAgentTasksStore } from '../../src/stores/agentTasksStore'
import { useLanguageStore } from '../../src/stores/languageStore'
import { getMessages } from '../../src/i18n'
import { getDateLocale } from '../../src/i18n/dateLocale'
import type { AgentBlock } from '../../src/types'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const NOW = Date.parse('2026-11-20T12:00:00.000Z')
const FRESH = new Date(NOW - 60_000).toISOString()
const STALE = new Date(NOW - 5 * 60 * 60_000).toISOString()

let root: Root | null = null
let host: HTMLElement | null = null

function setBlocks(blocks: AgentBlock[]) {
  useAgentTasksStore.setState({
    byDir: { note: blocks },
    byId: Object.fromEntries(blocks.map((b) => [b.id, b])),
    pendingLoads: 0,
    now: NOW,
  })
}

function render(element: ReturnType<typeof createElement>) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(element))
}

beforeEach(() => {
  resetAgentTasksStoreForTests()
  ;(window as unknown as { noteflow: unknown }).noteflow = { openUrl: vi.fn() }
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
  resetAgentTasksStoreForTests()
})

type TriggerProps = ComponentProps<typeof AgentTaskTrigger>

function mountTrigger(props: Partial<TriggerProps>) {
  const onAction = vi.fn()
  render(createElement(AgentTaskTrigger, {
    agentId: null, agentState: null, canQueue: true, editable: true, open: false, className: 'task-meta-trigger', onAction, ...props,
  }))
  return { button: host!.querySelector('button'), onAction }
}

describe('AgentTaskTrigger', () => {
  it('without a marker: nothing with the feature off, a hover-only icon with it on', () => {
    expect(mountTrigger({ canQueue: false }).button).toBeNull()
    act(() => root?.unmount())
    const { button, onAction } = mountTrigger({ canQueue: true })
    expect(button?.classList.contains('has-value')).toBe(false)
    expect(button?.querySelector('.agent-chip')).toBeNull()
    expect(button?.getAttribute('aria-haspopup')).toBeNull()
    act(() => button?.click())
    expect(onAction).toHaveBeenCalledWith('queue', button)
  })

  it('a marked task shows its chip even with the feature off', () => {
    const { button, onAction } = mountTrigger({ agentId: 'aaaa1', agentState: 'review', canQueue: false })
    expect(button?.classList.contains('has-value')).toBe(true)
    expect(button?.querySelector('.agent-chip.agent-tone--review')?.textContent).toBe('To review')
    expect(button?.getAttribute('aria-haspopup')).toBe('dialog')
    act(() => button?.click())
    expect(onAction).toHaveBeenCalledWith('report', button)
  })

  it('queued: a click takes the task back — unless the note is read-only', () => {
    const { button, onAction } = mountTrigger({ agentId: 'aaaa1', agentState: 'queued' })
    expect(button?.querySelector('.agent-chip.agent-tone--queued')?.textContent).toBe('Queued')
    act(() => button?.click())
    expect(onAction).toHaveBeenCalledWith('unqueue', button)
    act(() => root?.unmount())
    expect(mountTrigger({ agentId: 'aaaa1', agentState: 'queued', editable: false }).button?.disabled).toBe(true)
  })

  it('running (unticked) and done (ticked) are drawn in the box: no chip — any other mix keeps it', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: FRESH }, body: '' }])
    expect(mountTrigger({ agentId: 'aaaa1', agentState: 'running' }).button).toBeNull()
    act(() => root?.unmount())
    expect(mountTrigger({ agentId: 'aaaa1', agentState: 'done', checked: true }).button).toBeNull()
    act(() => root?.unmount())
    expect(mountTrigger({ agentId: 'aaaa1', agentState: 'done', checked: false }).button?.querySelector('.agent-chip.agent-tone--done')?.textContent).toBe('Done')
    act(() => root?.unmount())
    expect(mountTrigger({ agentId: 'aaaa1', agentState: 'running', checked: true }).button?.querySelector('.agent-chip.agent-tone--running')).not.toBeNull()
  })

  it('running turns into a "no signal" chip when its block has been silent for too long', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: FRESH }, body: '' }])
    mountTrigger({ agentId: 'aaaa1', agentState: 'running' })
    expect(host!.querySelector('button')).toBeNull() // in the box
    act(() => setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: STALE }, body: '' }]))
    expect(host!.querySelector('.agent-chip.agent-tone--no-signal')?.textContent).toBe('No signal')
  })

  it('a running task without a block is not "lost" until the reports have loaded', () => {
    mountTrigger({ agentId: 'aaaa1', agentState: 'running' })
    expect(host!.querySelector('button')).toBeNull() // nothing loaded yet: running, in the box
    act(() => setBlocks([]))
    expect(host!.querySelector('.agent-chip.agent-tone--no-signal')).not.toBeNull()
  })

  it('in an encrypted note (no reports kept), a running task without a block stays running: no "no signal" deduced', () => {
    setBlocks([])
    mountTrigger({ agentId: 'aaaa1', agentState: 'running', encrypted: true })
    expect(host!.querySelector('button')).toBeNull() // running, in the box
    act(() => root?.unmount())
    expect(mountTrigger({ agentId: 'aaaa1', agentState: 'waiting', encrypted: true }).button?.querySelector('.agent-chip.agent-tone--waiting')).not.toBeNull()
  })

  it('a state this version does not know shows as written', () => {
    const { button } = mountTrigger({ agentId: 'aaaa1', agentState: 'paused-by-app' })
    expect(button?.querySelector('.agent-chip.agent-tone--unknown')?.textContent).toBe('paused-by-app')
  })

  it('the press that closes the open report does not reopen it', () => {
    const { button, onAction } = mountTrigger({ agentId: 'aaaa1', agentState: 'done', open: true })
    act(() => {
      button?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      button?.click()
    })
    expect(onAction).not.toHaveBeenCalled()
  })
})

describe('AgentTaskBox', () => {
  function mountBox(props: Partial<ComponentProps<typeof AgentTaskBox>>) {
    const onOpenReport = vi.fn()
    const onToggle = vi.fn()
    render(createElement(AgentTaskBox, {
      agentId: 'aaaa1', agentState: 'running', checked: false, open: false, className: 'task-checkbox-label', onOpenReport, ...props,
    }, createElement('label', { className: 'task-checkbox-label' },
      createElement('input', { type: 'checkbox', className: 'plain-box', onChange: onToggle }))))
    return { onOpenReport, onToggle, box: host!.querySelector<HTMLButtonElement>('button.agent-box') }
  }

  it('running: the box is drawn running; a click opens the report and never ticks the task', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: FRESH }, body: '' }])
    const { box, onOpenReport, onToggle } = mountBox({})
    expect(box?.classList.contains('agent-box--running')).toBe(true)
    expect(box?.getAttribute('aria-label')).toBe('Agent task: Running. Open the report')
    expect(box?.getAttribute('data-agent-anchor')).toBe('start') // the report lines up with the box
    expect(host!.querySelector('.plain-box')).toBeNull()
    act(() => box?.click())
    expect(onOpenReport).toHaveBeenCalledWith(box)
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('done and ticked: the tick with a spark; done unticked: the plain box; to review: the box with its corner dot', () => {
    expect(mountBox({ agentState: 'done', checked: true }).box?.classList.contains('agent-box--done')).toBe(true)
    act(() => root?.unmount())
    expect(mountBox({ agentState: 'done', checked: false }).box).toBeNull()
    expect(host!.querySelector('.plain-box')).not.toBeNull()
    act(() => root?.unmount())
    expect(mountBox({ agentState: 'review' }).box?.classList.contains('agent-box--review')).toBe(true)
    act(() => root?.unmount())
    expect(mountBox({ agentState: 'review', checked: true }).box).toBeNull()
  })

  it.each(['running', 'waiting'])('%s gone silent ("No signal"): the box drawn dotted, opens the report and never ticks', (agentState) => {
    setBlocks([{ id: 'aaaa1', meta: { state: agentState, lastSignal: STALE }, body: '' }])
    const { box, onOpenReport, onToggle } = mountBox({ agentState })
    expect(box?.classList.contains('agent-box--no-signal')).toBe(true)
    expect(host!.querySelector('.plain-box')).toBeNull()
    expect(box?.getAttribute('aria-label')).toBe('Agent task: No signal. Open the report')
    act(() => box?.click())
    expect(onOpenReport).toHaveBeenCalledWith(box)
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('waiting ("Needs you"): the box drawn with its pulsing corner dot, opens the report and never ticks', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'waiting', lastSignal: FRESH }, body: '' }])
    const { box, onOpenReport, onToggle } = mountBox({ agentState: 'waiting' })
    expect(box?.classList.contains('agent-box--waiting')).toBe(true)
    expect(host!.querySelector('.plain-box')).toBeNull()
    expect(box?.getAttribute('aria-label')).toBe('Agent task: Needs you. Open the report')
    expect(box?.getAttribute('data-agent-anchor')).toBe('start')
    act(() => box?.click())
    expect(onOpenReport).toHaveBeenCalledWith(box)
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('queued: the plain box (a click on it takes it out of the queue), marked dashed with a spark', () => {
    mountBox({ agentState: 'queued' })
    expect(host!.querySelector('label.agent-box-queued .plain-box')).not.toBeNull()
    expect(host!.querySelector('.agent-box-queued-spark')).not.toBeNull()
    act(() => root?.unmount())
    mountBox({ agentState: 'queued', checked: true })
    expect(host!.querySelector('.agent-box-queued')).toBeNull()
  })

  it('waiting, or gone silent, with the box ticked keeps the plain box', () => {
    for (const lastSignal of [FRESH, STALE]) {
      setBlocks([{ id: 'aaaa1', meta: { state: 'waiting', lastSignal }, body: '' }])
      const { box } = mountBox({ agentState: 'waiting', checked: true })
      expect(box).toBeNull()
      expect(host!.querySelector('.plain-box')).not.toBeNull()
      act(() => root?.unmount())
    }
  })

  it('the press that closes the open report does not reopen it', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: FRESH }, body: '' }])
    const { box, onOpenReport } = mountBox({ open: true })
    act(() => {
      box?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      box?.click()
    })
    expect(onOpenReport).not.toHaveBeenCalled()
  })
})

type ReportProps = ComponentProps<typeof AgentReportPopover>

function mountReport(props: Partial<ReportProps>) {
  const handlers = { onMarkDone: vi.fn(), onRequeue: vi.fn(), onDismiss: vi.fn(), onClose: vi.fn() }
  const trigger = document.createElement('button')
  document.body.appendChild(trigger)
  render(createElement(AgentReportPopover, {
    trigger, agentId: 'aaaa1', agentState: 'review', title: 'Fix the login', checked: false, editable: true, ...handlers, ...props,
  }))
  const menu = document.querySelector<HTMLElement>('.agent-report')!
  const press = (label: string) => {
    const button = Array.from(menu.querySelectorAll('button')).find((b) => b.textContent === label)
    if (!button) throw new Error(`no "${label}" button in: ${Array.from(menu.querySelectorAll('button')).map((b) => b.textContent).join(' | ')}`)
    act(() => button.click())
  }
  const labels = () => Array.from(menu.querySelectorAll('.agent-report-foot button')).map((b) => b.textContent)
  return { menu, press, labels, trigger, ...handlers }
}

describe('AgentReportPopover', () => {
  afterEach(() => document.querySelectorAll('body > button').forEach((b) => b.remove()))

  it('shows the state, where / how long, with which agent, the task, the timeline and the report as rendered markdown', () => {
    setBlocks([{
      id: 'aaaa1',
      meta: { state: 'review', machine: 'laptop', agent: 'claude-code', startedAt: '2026-11-20T10:00:00.000Z', finishedAt: '2026-11-20T11:30:00.000Z', gitBranch: 'fix/login', gitCommits: '2', gitFilesChanged: '5' },
      body: '## Summary\n\nFixed **it**.\n\n- [x] tests pass',
    }])
    const { menu, labels } = mountReport({})
    expect(menu.getAttribute('role')).toBe('dialog')
    expect(menu.querySelector('.agent-report-title')?.textContent).toBe('Fix the login')
    expect(menu.classList.contains('agent-tone--review')).toBe(true)
    expect(menu.querySelector('.agent-report-head .agent-report-state')?.textContent).toBe('To review')
    expect(Array.from(menu.querySelectorAll('.agent-report-sub')).map((e) => e.textContent)).toEqual(['laptop · 1h 30m', 'claude-code'])
    const events = Array.from(menu.querySelectorAll('.agent-report-ev')).map((e) => [e.querySelector('time')?.getAttribute('dateTime'), e.querySelector('p')?.textContent, e.classList.contains('is-now')])
    expect(events).toEqual([
      ['2026-11-20T10:00:00.000Z', 'Started · fix/login', false],
      ['2026-11-20T11:30:00.000Z', 'Finished · 2 commits · 5 files', true],
    ])
    expect(menu.querySelector('.agent-report-strip')).toBeNull() // every fact is in an event
    expect(menu.querySelector('.agent-report-body h2')?.textContent).toBe('Summary')
    expect(menu.querySelector('.agent-report-body strong')?.textContent).toBe('it')
    expect(menu.querySelector('.agent-report-empty')).toBeNull()
    expect(labels()).toEqual(['Copy id', 'Discard', 'Back to the queue', 'Mark as done'])
    expect(menu.querySelector('.agent-report-btn--primary')?.textContent).toBe('Mark as done')
  })

  it('every event of the timeline has its date AND its time, of today or of another day, in the order of the UI language', () => {
    const at = (day: number, h: number, m: number) => new Date(2026, 10, day, h, m).toISOString() // local: what is shown
    setBlocks([{ id: 'aaaa1', meta: { state: 'review', startedAt: at(15, 9, 58), finishedAt: at(20, 10, 5) }, body: '' }])
    const times = () => Array.from(mountReport({}).menu.querySelectorAll('.agent-report-ev time')).map((e) => e.textContent)
    expect(times()).toEqual(['Nov 15, 09:58', 'Nov 20, 10:05'])
    act(() => root?.unmount())
    const before = useLanguageStore.getState()
    useLanguageStore.setState({ lang: 'es', dict: getMessages('es'), dateLocale: getDateLocale('es') })
    try {
      expect(times()).toEqual(['15 nov, 09:58', '20 nov, 10:05'])
    } finally {
      act(() => useLanguageStore.setState(before))
    }
  })

  it('shows what the task has spent; the agent and its model come after it, and only once it is over', () => {
    const spent = { machine: 'laptop', agent: 'claude', model: 'claude-opus-5-5', effort: 'high', startedAt: '2026-11-20T10:00:00.000Z', usage: 'claude-opus-5-5 in=100000 out=100000 cacheRead=1000000 cacheWrite=0 usd=3.4' }
    const line = (menu: HTMLElement) => {
      const el = menu.querySelector('.agent-report-usage')
      return el && [Array.from(el.childNodes).filter((n) => (n as HTMLElement).className !== 'sr-only').map((n) => n.textContent).join(''), el.getAttribute('title'), el.querySelector('.sr-only')?.textContent] as const
    }
    for (const [state, over] of [['running', false], ['waiting', false], ['review', true], ['failed', true], ['interrupted', true]] as const) {
      setBlocks([{ id: 'aaaa1', meta: { ...spent, state, lastSignal: FRESH }, body: '' }])
      const { menu } = mountReport({ agentState: state })
      const [text, title, hidden] = line(menu)!
      expect(text, state).toBe(`1.2M tokens · ≈ $3.40${over ? ' · claude (Opus 5.5 · high effort)' : ''}`)
      expect(title?.startsWith('claude (Opus 5.5'), state).toBe(over)
      expect(title).toContain('Opus 5.5: 100K input · 100K output · 1M cache read · 0 cache written · ≈ $3.40')
      expect(title?.includes('last update'), state).toBe(!over)
      expect(hidden, state).toBe(over ? title!.split('\n').slice(1).join('\n') : title) // the line itself already reads the agent
      expect(menu.querySelector('.agent-report-sub')?.textContent).not.toContain('claude')
      act(() => root?.unmount())
    }
    // No signal: the agent may still be on it.
    setBlocks([{ id: 'aaaa1', meta: { ...spent, state: 'running', lastSignal: STALE }, body: '' }])
    expect(line(mountReport({ agentState: 'running' }).menu)![0]).toBe('1.2M tokens · ≈ $3.40')
    act(() => root?.unmount())
    // Back in the queue: it is from an earlier attempt.
    setBlocks([{ id: 'aaaa1', meta: { ...spent, state: 'queued' }, body: '' }])
    expect(line(mountReport({ agentState: 'queued' }).menu)).toBeNull()
    act(() => root?.unmount())
    // No known price: only the tokens.
    setBlocks([{ id: 'aaaa1', meta: { state: 'review', usage: 'gpt-99 in=950 out=0' }, body: '' }])
    const [text, title] = line(mountReport({ agentState: 'review' }).menu)!
    expect(text).toBe('950 tokens')
    expect(title).toBe('gpt-99: 950 input · 0 output · 0 cache read · 0 cache written · no known price')
  })

  it('a waiting task shows the question and where to answer it', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'waiting', lastSignal: FRESH, question: 'Which branch?', progress: 'Reading the code' }, body: '' }])
    const { menu } = mountReport({ agentState: 'waiting' })
    expect(menu.querySelector('.agent-report-ev--question.is-now .agent-report-ask')?.textContent).toBe('Which branch?')
    expect(menu.querySelector('.agent-report-ev--question .agent-report-hint')?.textContent).toBe('Reply in its terminal.')
    expect(menu.querySelector('.agent-report-ev--progress p')?.textContent).toBe('Reading the code')
    expect(menu.querySelector('.agent-report-ev--progress time')).toBeNull() // no hour is made up
    expect(menu.querySelector('.agent-report-empty')?.textContent).toContain('No report yet')
  })

  it('while the agent works, its estimate shows as a bar in the head; it follows the reports and goes when the signal does', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: FRESH, percent: '40' }, body: '' }])
    const { menu } = mountReport({ agentState: 'running' })
    const bar = () => menu.querySelector<HTMLElement>('.agent-report-head [role="progressbar"]')
    expect(bar()?.getAttribute('aria-valuenow')).toBe('40')
    expect(bar()?.getAttribute('aria-valuemin')).toBe('0')
    expect(bar()?.getAttribute('aria-valuemax')).toBe('100')
    expect(bar()?.getAttribute('aria-label')).toBe('Progress: 40%')
    expect(bar()?.getAttribute('title')).toBe('Progress: 40%')
    expect(menu.querySelector<HTMLElement>('.agent-report-meter-fill')?.style.width).toBe('40%')
    expect(menu.querySelector('.agent-report-meter-value')?.textContent).toBe('40%')
    // On the state's row (the where / how long line below keeps the whole width).
    expect(Array.from(menu.querySelector('.agent-report-line')!.children).map((c) => (c.getAttribute('class') ?? '').split(' ')[0]))
      .toEqual(['agent-report-state', 'agent-report-meter'])
    act(() => setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: FRESH, percent: '75%' }, body: '' }]))
    expect(bar()?.getAttribute('aria-valuenow')).toBe('75')
    // No signal: no bar (nor with a value that is not 0-100).
    act(() => setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: STALE, percent: '75' }, body: '' }]))
    expect(bar()).toBeNull()
    act(() => setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: FRESH, percent: '140' }, body: '' }]))
    expect(bar()).toBeNull()
  })

  it('the bar shows for a waiting task too (the agent is still on it)', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'waiting', lastSignal: FRESH, percent: '60' }, body: '' }])
    const waiting = mountReport({ agentState: 'waiting' })
    expect(waiting.menu.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('60')
  })

  it('no bar for a finished task, even with the percent its agent left', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'done', finishedAt: FRESH, percent: '90' }, body: 'ok' }])
    const { menu } = mountReport({ agentState: 'done', checked: true })
    expect(menu.querySelector('[role="progressbar"]')).toBeNull()
  })

  it('a failed task shows why, and stresses going back to the queue', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'failed', failReason: 'Tests red' }, body: '' }])
    const { menu } = mountReport({ agentState: 'failed' })
    expect(menu.querySelector('.agent-report-ev--failed.is-now .agent-report-bad')?.textContent).toBe('Tests red')
    expect(menu.querySelector('.agent-report-btn--primary')?.textContent).toBe('Back to the queue')
    expect(menu.querySelector('.agent-report-empty')?.textContent).toContain('left no report')
  })

  it('says so when the report has not reached this device', () => {
    setBlocks([])
    const { menu } = mountReport({ agentState: 'done', title: '' })
    expect(menu.querySelector('.agent-report-empty')?.textContent).toContain('not on this device yet')
    expect(menu.querySelector('.agent-report-title')?.textContent).toBe('Untitled task')
    expect(menu.querySelector('.agent-report-thread')).toBeNull()
    expect(menu.querySelector('.agent-report-sub')).toBeNull()
  })

  it('in an encrypted note: says encrypted notes keep no reports, and shows the state on the line (no "no signal")', () => {
    setBlocks([])
    const { menu } = mountReport({ agentState: 'running', encrypted: true })
    expect(menu.querySelector('.agent-report-empty')?.textContent).toContain("encrypted notes don't keep agent reports")
    expect(menu.querySelector('.agent-report-head .agent-report-state')?.textContent).toBe('Running')
    expect(menu.querySelector('.agent-report-thread')).toBeNull()
  })

  it('back in the queue: nothing of the earlier attempt (started, agent, why it failed, its report) shows', () => {
    setBlocks([{
      id: 'aaaa1',
      meta: { state: 'failed', title: 'Old title', machine: 'laptop', agent: 'claude-code', startedAt: '2026-11-20T10:00:00.000Z', finishedAt: '2026-11-20T10:00:30.000Z', failReason: 'Tests red' },
      body: 'Old report',
    }])
    const { menu } = mountReport({ agentState: 'queued', title: '' })
    expect(menu.querySelector('.agent-report-head .agent-report-state')?.textContent).toBe('Queued')
    expect(menu.querySelector('.agent-report-sub')).toBeNull()
    expect(menu.querySelector('.agent-report-thread')).toBeNull()
    expect(menu.querySelector('.agent-report-body')).toBeNull()
    expect(menu.querySelector('.agent-report-empty')?.textContent).toBe('In the queue. No agent has started it yet.')
    expect(menu.querySelector('.agent-report-title')?.textContent).toBe('Old title')
  })

  it('actions run and close the menu', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'review' }, body: 'done' }])
    const a = mountReport({})
    a.press('Mark as done')
    expect(a.onMarkDone).toHaveBeenCalledTimes(1)
    expect(a.onClose).toHaveBeenCalledWith(true)
    act(() => root?.unmount())
    const b = mountReport({})
    b.press('Back to the queue')
    expect(b.onRequeue).toHaveBeenCalledTimes(1)
    act(() => root?.unmount())
    const c = mountReport({})
    c.press('Discard') // the agent is through: no question asked
    expect(c.onDismiss).toHaveBeenCalledTimes(1)
    expect(c.onClose).toHaveBeenCalledWith(true)
  })

  it('discarding a task an agent may still be working on asks first, in the menu itself', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: FRESH }, body: '' }])
    const { menu, press, labels, onDismiss, onClose } = mountReport({ agentState: 'running' })
    press('Discard')
    expect(onDismiss).not.toHaveBeenCalled()
    expect(menu.querySelector('[role="alert"]')?.textContent).toContain('may still be working')
    expect(labels()).toEqual(['Cancel', 'Discard'])
    expect(document.activeElement?.textContent).toBe('Cancel')
    press('Cancel')
    expect(labels()).toEqual(['Copy id', 'Discard', 'Mark as done'])
    press('Discard')
    press('Discard')
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledWith(true)
  })

  it('"Copy prompt" shows where the task can be sent, runs without closing the menu and says it copied', async () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'failed', failReason: 'Tests red' }, body: '' }])
    const onCopyPrompt = vi.fn(() => Promise.resolve(true))
    const { menu, press, labels, onClose, onRequeue } = mountReport({ agentState: 'failed', onCopyPrompt })
    // Copy id and Discard as icons on the left; "Back to the queue" (what failed waits for) solid, "Copy prompt" next to it,
    // "Mark as done" folded into its icon. Icons keep their names for screen readers.
    expect(labels()).toEqual(['Copy id', 'Discard', 'Mark as done', 'Copy prompt', 'Back to the queue'])
    expect(menu.querySelectorAll('.agent-report-btn--quiet')).toHaveLength(2)
    expect(menu.querySelectorAll('.agent-report-btn--icon')).toHaveLength(1)
    press('Copy prompt')
    await act(async () => { await Promise.resolve() })
    expect(onCopyPrompt).toHaveBeenCalledTimes(1)
    expect(onRequeue).not.toHaveBeenCalled() // the caller's onCopyPrompt requeues: the menu does not do it twice
    expect(onClose).not.toHaveBeenCalled()
    expect(labels()).toContain('Prompt copied')
  })

  it('"Copy prompt" on a task that is not queued says it also puts it back in the queue', () => {
    const onCopyPrompt = () => Promise.resolve(true)
    const hint = (menu: HTMLElement) =>
      Array.from(menu.querySelectorAll('button')).find((b) => b.textContent === 'Copy prompt')?.getAttribute('title')
    for (const agentState of ['failed', 'interrupted', 'done']) {
      setBlocks([{ id: 'aaaa1', meta: { state: agentState }, body: '' }])
      expect(hint(mountReport({ agentState, onCopyPrompt }).menu), agentState).toContain('Puts the task back in the queue and copies its prompt')
      act(() => root?.unmount())
    }
    // No signal: running on the line, lost for the app.
    setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: STALE }, body: '' }])
    expect(hint(mountReport({ agentState: 'running', onCopyPrompt }).menu)).toContain('Puts the task back in the queue and copies its prompt')
    act(() => root?.unmount())
    // Already queued (right after a copy): nothing changes, nothing to warn about.
    setBlocks([{ id: 'aaaa1', meta: { state: 'queued' }, body: '' }])
    expect(hint(mountReport({ agentState: 'queued', onCopyPrompt }).menu)).toBeNull()
  })

  it('"Copy prompt" says so when the clipboard refuses', async () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'failed' }, body: 'done' }])
    const { press, labels } = mountReport({ agentState: 'failed', onCopyPrompt: () => Promise.resolve(false) })
    press('Copy prompt')
    await act(async () => { await Promise.resolve() })
    expect(labels()).toContain('Could not copy')
  })

  it('no "Copy prompt" for a task in progress, one to review, a checked one, a read-only note or a caller that cannot send', () => {
    const onCopyPrompt = () => Promise.resolve(true)
    // To review: read it, then mark it done or put it back in the queue.
    setBlocks([{ id: 'aaaa1', meta: { state: 'review' }, body: 'done' }])
    expect(mountReport({ agentState: 'review', onCopyPrompt }).labels()).toEqual(['Copy id', 'Discard', 'Back to the queue', 'Mark as done'])
    act(() => root?.unmount())
    setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: FRESH }, body: '' }])
    expect(mountReport({ agentState: 'running', onCopyPrompt }).labels()).not.toContain('Copy prompt')
    act(() => root?.unmount())
    expect(mountReport({ agentState: 'review', checked: true, onCopyPrompt }).labels()).not.toContain('Copy prompt')
    act(() => root?.unmount())
    expect(mountReport({ agentState: 'review', editable: false, onCopyPrompt }).labels()).toEqual(['Copy id'])
    act(() => root?.unmount())
    expect(mountReport({ agentState: 'review' }).labels()).not.toContain('Copy prompt')
  })

  it('a running task that lost its agent can be sent again', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'running', lastSignal: STALE }, body: '' }])
    expect(mountReport({ agentState: 'running', onCopyPrompt: () => Promise.resolve(true) }).labels()).toContain('Copy prompt')
  })

  it('a done task with its box ticked (the box opens this report) is unticked here: "Reopen"', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'done' }, body: 'done' }])
    const onReopen = vi.fn()
    const { press, labels, onClose } = mountReport({ agentState: 'done', checked: true, onReopen })
    expect(labels()).toEqual(['Copy id', 'Discard', 'Reopen'])
    press('Reopen')
    expect(onReopen).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledWith(true)
    act(() => root?.unmount())
    // Without a caller that can untick it, not offered.
    expect(mountReport({ agentState: 'done', checked: true }).labels()).toEqual(['Copy id', 'Discard'])
  })

  it('a read-only note can only copy the id', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'review' }, body: 'done' }])
    expect(mountReport({ editable: false }).labels()).toEqual(['Copy id'])
  })

  it('a picture of the report opens larger on a click; Escape or a click closes it and the report stays', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    setBlocks([{ id: 'aaaa1', meta: { state: 'review' }, body: `The new bar:\n\n![The bar, wider](${png})` }])
    const { menu, onClose } = mountReport({})
    const img = menu.querySelector<HTMLImageElement>('.agent-report-body img')!
    expect(img.getAttribute('src')).toBe(png)
    expect(img.tabIndex).toBe(0)
    expect(img.title).toBe('View larger')
    act(() => { img.click() })
    const viewer = () => document.querySelector<HTMLElement>('.agent-figure-viewer')
    expect(viewer()?.getAttribute('aria-label')).toBe('The bar, wider')
    expect(viewer()?.querySelector('img')?.getAttribute('src')).toBe(png)
    expect(viewer()?.querySelector('figcaption')?.textContent).toBe('The bar, wider')
    // Its own press and Escape: the report stays open.
    act(() => { viewer()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(viewer()).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    // Enter on the picture opens it too; a click anywhere closes it.
    // Re-rendering the report (the viewer's state) keeps its body as it was: the picture is the same element.
    expect(img.isConnected).toBe(true)
    act(() => { img.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(viewer()).not.toBeNull()
    act(() => { viewer()!.click() })
    expect(viewer()).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    // Then Escape closes the report, as always.
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(onClose).toHaveBeenLastCalledWith(true)
  })

  it('closes on Escape and on a press outside, not on a press inside', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'review' }, body: 'done' }])
    const { menu, onClose } = mountReport({})
    act(() => { menu.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(onClose).not.toHaveBeenCalled()
    act(() => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(onClose).toHaveBeenLastCalledWith(false)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(onClose).toHaveBeenLastCalledWith(true)
  })

  describe('"Open in Claude" (an agent working in Claude Desktop)', () => {
    const SESSION = 'local_3c827525-171f-463a-92a7-3e8615c8987e'
    const desktopBlock = (state: string, extra: Record<string, string> = {}) =>
      setBlocks([{ id: 'aaaa1', meta: { state, lastSignal: FRESH, machine: 'DESK', desktopSession: SESSION, ...extra }, body: '' }])
    const realOpenSession = useAgentTasksStore.getState().openSession
    afterEach(() => useAgentTasksStore.setState({ openSession: realOpenSession }))

    it('waiting, on the machine it runs on: the main button, and the question says to answer in Claude Desktop', async () => {
      useAgentTasksStore.setState({ host: 'desk' })
      const openSession = vi.fn(() => Promise.resolve({ ok: true } as const))
      useAgentTasksStore.setState({ openSession })
      desktopBlock('waiting', { question: 'Which branch?' })
      const { menu, press, labels, onClose } = mountReport({ agentState: 'waiting' })
      expect(menu.querySelector('.agent-report-btn--primary')?.textContent).toBe('Open in Claude')
      expect(menu.querySelector('.agent-report-btn--primary')?.getAttribute('title')).toBe("Opens the agent's conversation in Claude Desktop")
      expect(labels()).toEqual(['Copy id', 'Discard', 'Mark as done', 'Open in Claude'])
      expect(menu.querySelector('.agent-report-ev--question .agent-report-hint')?.textContent).toBe('Reply in Claude Desktop.')
      press('Open in Claude')
      await act(async () => { await Promise.resolve() })
      expect(openSession).toHaveBeenCalledWith('aaaa1')
      expect(onClose).not.toHaveBeenCalled() // stays open, says it opened
      expect(labels()).toContain('Opened')
    })

    it('review: the secondary button, next to "Mark as done"', () => {
      useAgentTasksStore.setState({ host: 'DESK' })
      desktopBlock('review')
      const { menu, labels } = mountReport({ agentState: 'review' })
      expect(labels()).toEqual(['Copy id', 'Discard', 'Back to the queue', 'Open in Claude', 'Mark as done'])
      expect(menu.querySelector('.agent-report-btn--secondary')?.textContent).toBe('Open in Claude')
    })

    it('says why when it does not open', async () => {
      useAgentTasksStore.setState({ host: 'DESK', openSession: () => Promise.resolve({ ok: false, code: 'open_failed' } as const) })
      desktopBlock('running')
      const { menu, press } = mountReport({ agentState: 'running' })
      press('Open in Claude')
      await act(async () => { await Promise.resolve() })
      expect(menu.querySelector('.agent-report-run-note')?.textContent).toBe("Claude Desktop didn't open. Is it installed?")
    })

    it('not offered on another machine (its header says which), nor without a session, nor queued', () => {
      useAgentTasksStore.setState({ host: 'LAPTOP' })
      desktopBlock('waiting', { question: 'Which branch?' })
      const other = mountReport({ agentState: 'waiting' })
      expect(other.labels()).not.toContain('Open in Claude')
      expect(other.menu.querySelector('.agent-report-sub')?.textContent).toContain('DESK')
      // Still an agent in Claude Desktop: that is where to answer.
      expect(other.menu.querySelector('.agent-report-ev--question .agent-report-hint')?.textContent).toBe('Reply in Claude Desktop.')
      act(() => root?.unmount())
      useAgentTasksStore.setState({ host: 'DESK' })
      setBlocks([{ id: 'aaaa1', meta: { state: 'waiting', lastSignal: FRESH, machine: 'DESK' }, body: '' }])
      expect(mountReport({ agentState: 'waiting' }).labels()).not.toContain('Open in Claude')
      act(() => root?.unmount())
      desktopBlock('queued')
      expect(mountReport({ agentState: 'queued' }).labels()).not.toContain('Open in Claude')
    })

    it('a read-only note can open it too (it changes nothing)', () => {
      useAgentTasksStore.setState({ host: 'DESK' })
      desktopBlock('done')
      expect(mountReport({ agentState: 'done', editable: false }).labels()).toEqual(['Copy id', 'Open in Claude'])
    })
  })

  it('links of the report open in the browser', () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'done' }, body: 'See [the PR](https://example.com/pr/1).' }])
    const { menu } = mountReport({ agentState: 'done' })
    const link = menu.querySelector<HTMLAnchorElement>('.agent-report-body a')!
    act(() => link.click())
    expect((window.noteflow.openUrl as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('https://example.com/pr/1')
  })
})

describe('a queued task asked of another computer (Run on …)', () => {
  beforeEach(() => {
    ;(window as unknown as { noteflow: unknown }).noteflow = {
      openUrl: vi.fn(),
      agentRemoteGet: async () => ({ enabled: false, hostId: '', name: 'pc', permissions: 'edits', pairs: [], hosts: {} }),
      agentRemoteHosts: async () => [{ hostId: 'a1b2c3d4e5', name: 'Office', pairedAt: '' }],
      onAgentRemoteChanged: () => () => {},
    }
  })

  async function settle() {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  }

  it('pending: the chip says "Requested on <host>" and opens the report instead of taking it out of the queue', async () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'queued', runOn: 'a1b2c3d4e5', runAt: FRESH }, body: '' }])
    const { button, onAction } = mountTrigger({ agentId: 'aaaa1', agentState: 'queued' })
    await settle()
    expect(button?.querySelector('.agent-chip--remote.agent-tone--queued')?.textContent).toBe('Requested on Office')
    expect(button?.getAttribute('title')).toContain('Requested on Office · ')
    act(() => button?.click())
    expect(onAction).toHaveBeenCalledWith('report', button)
  })

  it('refused: the chip in the failed tone, and the box drawn like a failed one opens the report', async () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'queued', runRejected: 'no_folder', runRejectedBy: 'a1b2c3d4e5', runRejectedAt: FRESH }, body: '' }])
    const { button, onAction } = mountTrigger({ agentId: 'aaaa1', agentState: 'queued' })
    await settle()
    expect(button?.querySelector('.agent-chip--remote.agent-tone--failed')?.textContent).toBe("Didn't run on Office")
    expect(button?.getAttribute('title')).toContain('no project folder')
    act(() => button?.click())
    expect(onAction).toHaveBeenCalledWith('report', button)
    act(() => root?.unmount())
    const onOpenReport = vi.fn()
    render(createElement(AgentTaskBox, {
      agentId: 'aaaa1', agentState: 'queued', checked: false, open: false, className: 'task-checkbox-label', onOpenReport,
      children: createElement('label', { className: 'task-checkbox-label' }, createElement('input', { type: 'checkbox' })),
    }))
    await settle()
    const box = host!.querySelector('button.agent-box--failed') as HTMLButtonElement | null
    expect(box).not.toBeNull()
    act(() => box?.click())
    expect(onOpenReport).toHaveBeenCalledWith(box)
  })

  it('it follows agent.md live: a refusal that lands turns the chip', async () => {
    setBlocks([{ id: 'aaaa1', meta: { state: 'queued', runOn: 'a1b2c3d4e5' }, body: '' }])
    const { button } = mountTrigger({ agentId: 'aaaa1', agentState: 'queued' })
    await settle()
    expect(button?.textContent).toBe('Requested on Office')
    act(() => setBlocks([{ id: 'aaaa1', meta: { state: 'queued', runRejected: 'agent_not_found', runRejectedBy: 'a1b2c3d4e5' }, body: '' }]))
    expect(host!.querySelector('button')?.textContent).toBe("Didn't run on Office")
    act(() => setBlocks([{ id: 'aaaa1', meta: { state: 'queued' }, body: '' }]))
    expect(host!.querySelector('.agent-chip--remote')).toBeNull()
  })
})
