// @vitest-environment happy-dom
// A queued task an agent has ACCEPTED (it took it with others and has not
// started it: lib/agentTasks.ts → agentAcceptance), in every piece that shows
// it: its chip and box, its report, the queue bar and the detail of the agents
// view. Its line says queued; only the block knows.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createElement, act, type ComponentProps, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { AgentTaskBox, AgentTaskTrigger } from '../../src/components/Editor/AgentTaskChip'
import { AgentReportPopover } from '../../src/components/Editor/AgentReportPopover'
import { AgentQueueBar } from '../../src/components/Editor/AgentQueueBar'
import { AgentTaskCard } from '../../src/components/Brain/agents/AgentTaskCard'
import { AgentTaskDetail } from '../../src/components/Brain/agents/AgentTaskDetail'
import { schemaExtensions } from '../../src/components/Editor/editorExtensions'
import { agentDisplayStateNow, setAgentNoteId } from '../../src/components/Editor/useAgentTask'
import { agentProjects } from '../../src/lib/agentsView'
import { htmlFromMarkdown } from '../../src/lib/markdownHtml'
import { resetAgentTasksStoreForTests, useAgentTasksStore } from '../../src/stores/agentTasksStore'
import { useAgentsViewStore } from '../../src/stores/agentsViewStore'
import { useNotesStore } from '../../src/stores/notesStore'
import type { AgentBlock, Note } from '../../src/types'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const ROBOT = '\u{1F916}'
const NOW = Date.parse('2026-11-20T12:00:00.000Z')
const at = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()
const SESSION = 'session=local_abc-1'
const CONTENT = [
  `- [ ] First ${ROBOT}aaaa1:running`, `- [ ] Second ${ROBOT}bbbb2:queued`, `- [ ] Free ${ROBOT}cccc3:queued`, '- [ ] Open',
].join('\n')
const NOTE = {
  id: 'n1', title: 'Website relaunch', tags: [], created: '', updated: '', archived: false, favorited: false,
  sections: [{ id: 's1', name: 'Main', content: CONTENT }], raw: '', filePath: 'C:\\notes\\website-n1',
} as Note

let root: Root | null = null
let host: HTMLElement | null = null
let editor: Editor | null = null
const reconcile = vi.fn(async () => ({ ok: true, changed: true }))

function setBlocks(blocks: AgentBlock[], now = NOW) {
  useAgentTasksStore.setState({ byDir: { 'website-n1': blocks }, byId: Object.fromEntries(blocks.map((b) => [b.id, b])), pendingLoads: 0, now, host: 'DESKTOP' })
}
/** aaaa1 runs, bbbb2 was taken with it 5 minutes ago — and has an earlier attempt behind. */
function taken(extra = '', first: Record<string, string> = {}): AgentBlock[] {
  return [
    { id: 'aaaa1', meta: { state: 'running', title: 'First', startedAt: at(5), lastSignal: at(1), machine: 'DESKTOP', ...first }, body: '' },
    {
      id: 'bbbb2',
      meta: { state: 'queued', title: 'Second', machine: 'OLD-PC', agent: 'codex', startedAt: at(900), finishedAt: at(800), failReason: 'no access', usage: 'claude-opus-5-5 in=100 out=20', accepted: `${at(5)} ids=aaaa1,bbbb2 machine=DESKTOP ${extra}`.trim() },
      body: 'An old report',
    },
  ]
}
function render(element: ReactElement) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(element))
}
const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve() })

beforeEach(() => {
  resetAgentTasksStoreForTests()
  reconcile.mockClear()
  ;(window as unknown as { noteflow: unknown }).noteflow = {
    openUrl: vi.fn(),
    agentTasksReconcile: reconcile,
    agentRunGetFolder: async () => ({ folder: 'C:\\web', exists: true }),
    agentRemoteGet: async () => ({ enabled: false, hostId: '', name: 'pc', permissions: 'edits', pairs: [], hosts: {} }),
    agentRemoteHosts: async () => [],
    onAgentRemoteChanged: () => () => {},
  }
  useNotesStore.setState({ notes: [NOTE] })
  useAgentTasksStore.setState({ settings: { ...useAgentTasksStore.getState().settings, enabled: true }, runTerminal: true, runNode: true })
  setBlocks(taken())
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  editor?.destroy()
  editor = null
  root = null
  host = null
  document.querySelectorAll('body > *').forEach((el) => el.remove())
  useNotesStore.setState({ notes: [] })
  useAgentsViewStore.setState({ selected: null, notice: null })
  resetAgentTasksStoreForTests()
})

describe('the chip and the box', () => {
  const trigger = (props: Partial<ComponentProps<typeof AgentTaskTrigger>> = {}) => {
    const onAction = vi.fn()
    render(createElement(AgentTaskTrigger, { agentId: 'bbbb2', agentState: 'queued', canQueue: true, editable: true, open: false, className: 'task-meta-trigger', onAction, ...props }))
    return { button: host!.querySelector('button')!, onAction }
  }

  it('the chip says so and opens the report: a click never takes the task from its agent', () => {
    const { button, onAction } = trigger()
    expect(button.querySelector('.agent-chip.agent-tone--accepted')?.textContent).toBe('Accepted')
    act(() => button.click())
    expect(onAction).toHaveBeenCalledWith('report', button)
  })

  it('it turns back into "Queued" when nothing is heard of the group any more', () => {
    const { button, onAction } = trigger()
    act(() => setBlocks(taken('', { lastSignal: at(5) }), NOW + 91 * 60_000))
    expect(button.querySelector('.agent-chip.agent-tone--queued')?.textContent).toBe('Queued')
    act(() => button.click())
    expect(onAction).toHaveBeenCalledWith('unqueue', button)
  })

  it('never in an encrypted note, nor with the box ticked', () => {
    expect(trigger({ encrypted: true }).button.querySelector('.agent-tone--queued')).not.toBeNull()
    act(() => root?.unmount())
    expect(trigger({ checked: true }).button.querySelector('.agent-tone--queued')).not.toBeNull()
  })

  it('the box is drawn with a solid border and its spark, and opens the report', () => {
    const onOpenReport = vi.fn()
    render(createElement(AgentTaskBox, { agentId: 'bbbb2', agentState: 'queued', checked: false, open: false, className: 'task-checkbox-label', onOpenReport, children: createElement('input') }))
    const box = host!.querySelector<HTMLButtonElement>('button.agent-box--accepted')!
    expect(box.getAttribute('aria-label')).toBe('Agent task: Accepted. Open the report')
    expect(box.querySelector('rect')?.getAttribute('stroke-dasharray')).toBeNull()
    expect(box.querySelector('.agent-box-g-spark')).not.toBeNull()
    act(() => box.click())
    expect(onOpenReport).toHaveBeenCalledWith(box)
  })
})

describe('its report', () => {
  const report = () => {
    const handlers = { onMarkDone: vi.fn(), onRequeue: vi.fn(), onDismiss: vi.fn(), onClose: vi.fn(), onCopyPrompt: vi.fn(), onRun: vi.fn() }
    render(createElement(AgentReportPopover, { trigger: document.body.appendChild(document.createElement('button')), agentId: 'bbbb2', agentState: 'queued', title: 'Second', checked: false, editable: true, ...handlers }))
    const menu = document.querySelector<HTMLElement>('.agent-report')!
    return { menu, foot: () => Array.from(menu.querySelectorAll('.agent-report-foot button')).map((b) => b.textContent), main: () => menu.querySelector<HTMLButtonElement>('.agent-report-btn--primary')!, ...handlers }
  }

  it('says who has it and what that agent is on, and nothing of the earlier attempt', () => {
    const { menu, foot, main, onRequeue } = report()
    expect(menu.querySelector('.agent-report-state')?.textContent).toBe('Accepted')
    expect(menu.querySelector('.agent-report-sub')?.textContent).toBe('DESKTOP · 5m ago')
    expect(menu.textContent).toContain('An agent has it and has not started it yet. Now on “First”.')
    for (const old of ['OLD-PC', 'codex', 'no access', 'An old report', 'tokens']) expect(menu.textContent).not.toContain(old)
    expect(foot()).not.toContain('Copy prompt')
    expect(foot()).not.toContain('Run')
    expect(foot()).not.toContain('Mark as done')
    expect(main().textContent).toBe('Back to the queue')
    act(() => main().click())
    expect(onRequeue).toHaveBeenCalled()
  })

  it('the conversation is the main action when it is on this computer — the one of the mark', () => {
    setBlocks(taken(SESSION))
    const here = report()
    expect(here.main().textContent).toBe('Open in Claude')
    expect(here.foot()).toContain('Back to the queue')
    act(() => setBlocks(taken(SESSION).map((b) => ({ ...b, meta: { ...b.meta, accepted: b.meta.accepted?.replace('DESKTOP', 'LAPTOP') } }))))
    expect(here.main().textContent).toBe('Back to the queue')
  })

  it('a group whose tasks are not known here: only that an agent has it', () => {
    setBlocks(taken().slice(1))
    expect(report().menu.querySelector('.agent-report-empty')?.textContent).toBe('An agent has it and has not started it yet.')
  })
})

describe('the queue bar', () => {
  const bar = (md: string) => {
    editor = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions: schemaExtensions(), content: htmlFromMarkdown(md) })
    setAgentNoteId(editor, 'n1', 's1')
    render(createElement(AgentQueueBar, { editor }))
    return host!.querySelector<HTMLElement>('.agent-queue-full')!
  }

  it('a count of its own between "needs you" and "queued"', () => {
    const full = bar(CONTENT)
    expect(Array.from(full.querySelectorAll('.agent-queue-count')).map((c) => c.getAttribute('title'))).toEqual(['1 running', '1 accepted', '1 queued'])
    expect(full.querySelector('.agent-queue-btn--run')).not.toBeNull()
  })

  it('with only accepted tasks there is nothing to run, and the bar follows the clock', () => {
    const full = bar(`- [ ] Second ${ROBOT}bbbb2:queued`)
    expect(full.querySelector('.agent-queue-btn--run')).toBeNull()
    expect(full.querySelector('.agent-queue-actions')).toBeNull()
    act(() => setBlocks(taken().slice(1), NOW + 91 * 60_000))
    expect(host!.querySelector('.agent-queue-count')?.getAttribute('title')).toBe('1 queued')
    expect(host!.querySelector('.agent-queue-btn--run')).not.toBeNull()
  })

  it('in the list: its own group, with who has it', () => {
    const full = bar(CONTENT)
    act(() => full.querySelector<HTMLButtonElement>('.agent-queue-counts')!.click())
    expect(Array.from(document.querySelectorAll('.agent-tasklist-head')).map((h) => h.textContent)).toEqual(['Running1', 'Accepted1', 'Queued1'])
    const row = document.querySelector('.agent-tasklist-row.agent-tone--accepted')!
    expect(row.querySelector('.agent-tasklist-sub')?.textContent).toBe('DESKTOP · 5m ago')
    expect(row.querySelector('.agent-tasklist-side')).toBeNull()
  })
})

describe('the agents view', () => {
  const project = () => agentProjects([NOTE], agentDisplayStateNow, { folderNoteIds: new Set(), showDone: true })[0]
  const other = () => ({ ...project(), noteId: 'n2', title: 'Other' })
  const detail = () => {
    useAgentsViewStore.setState({ selected: { noteId: 'n1', key: 'bbbb2' } })
    render(createElement(AgentTaskDetail, { projects: [project(), other()], onOpenNote: () => undefined }))
    return host!
  }

  it('the card: its box selects the task, and what it offers is the way back — not Run', () => {
    const task = project().tasks.find((x) => x.id === 'bbbb2')!
    render(createElement(AgentTaskCard, { task, dim: false, dragging: false, onRunOutcome: () => undefined, onGrip: () => undefined, onNudge: () => undefined }))
    expect(host!.querySelector('.av-card')?.getAttribute('data-state')).toBe('accepted')
    expect(host!.querySelector('.av-stl')?.textContent).toBe('Accepted')
    expect(Array.from(host!.querySelectorAll('.av-qa')).map((b) => b.getAttribute('aria-label'))).toEqual(['Back to the queue'])
    act(() => host!.querySelector<HTMLButtonElement>('.av-port')!.click())
    expect(useAgentsViewStore.getState().selected).toEqual({ noteId: 'n1', key: 'bbbb2' })
  })

  it('the detail says the same as the report, and the task stays in its project', () => {
    const el = detail()
    expect(el.querySelector('.av-d-st')?.textContent).toBe('Accepted')
    expect(el.textContent).toContain('DESKTOP · 5m ago')
    expect(el.textContent).toContain('Now on “First”.')
    for (const old of ['OLD-PC', 'codex', 'no access', 'An old report']) expect(el.textContent).not.toContain(old)
    const [projects, sections] = Array.from(el.querySelectorAll('select'))
    expect(projects.disabled).toBe(true)
    expect(projects.title).toContain('An agent has this task')
    expect(sections.disabled).toBe(false)
  })

  it('"Back to the queue" drops the mark: main is asked for it, the line is not rewritten', async () => {
    const el = detail()
    act(() => Array.from(el.querySelectorAll<HTMLButtonElement>('.av-d-prim')).find((b) => b.textContent === 'Back to the queue')!.click())
    await flush()
    await vi.waitFor(() => expect(reconcile).toHaveBeenCalledWith(NOTE.filePath, 'bbbb2', true))
    expect(useNotesStore.getState().notes[0].sections[0].content).toBe(CONTENT)
  })
})
