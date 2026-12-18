// @vitest-environment happy-dom
// The task detail of the brain's agents view for a task TO REVIEW: it is not
// sent from there (no "Copy prompt", no "Run on <computer>": agentCanSend), so
// its foot has "Back to the queue" as an icon next to "Mark as done" — the way
// back that those used to give it (they queued it first). Main is mocked.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { AgentViewTask } from '../../src/lib/agentsView'

const requeued: string[] = []
vi.mock('../../src/components/Brain/agents/agentsViewActions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/components/Brain/agents/agentsViewActions')>()),
  requeueAgentViewTask: async (task: AgentViewTask) => { requeued.push(task.id ?? ''); return true },
}))

const { AgentTaskDetail } = await import('../../src/components/Brain/agents/AgentTaskDetail')
const { agentProjects } = await import('../../src/lib/agentsView')
const { resetAgentTasksStoreForTests, useAgentTasksStore } = await import('../../src/stores/agentTasksStore')
const { useAgentRemoteStore } = await import('../../src/stores/agentRemoteStore')
const { useAgentsViewStore } = await import('../../src/stores/agentsViewStore')
const { useNotesStore } = await import('../../src/stores/notesStore')

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const ROBOT = '\u{1F916}'
const NOTE = {
  id: 'n1', title: 'Website relaunch', tags: [], created: '', updated: '', archived: false, favorited: false,
  sections: [{ id: 's1', name: 'Tasks', content: [`- [ ] To check ${ROBOT}rrrr1:review`, `- [ ] Broke ${ROBOT}ffff2:failed`].join('\n') }],
  raw: '', filePath: 'C:\\notes\\website-n1',
}

let root: Root | null = null
let host: HTMLElement | null = null
const project = () => agentProjects(useNotesStore.getState().notes, (_id: string, state: string) => state, { folderNoteIds: new Set(), showDone: true })[0]
const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve() })

function open(key: string) {
  useAgentsViewStore.setState({ selected: { noteId: 'n1', key } })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(createElement(AgentTaskDetail, { projects: [project()], onOpenNote: () => undefined })))
}
const footIcons = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('.av-d-foot .av-ib')).map((b) => b.getAttribute('aria-label'))

beforeEach(() => {
  requeued.length = 0
  resetAgentTasksStoreForTests()
  ;(window as unknown as { noteflow: unknown }).noteflow = {
    agentRemoteGet: async () => ({ enabled: false, hostId: '', name: 'pc', permissions: 'edits', pairs: [], hosts: {} }),
    agentRemoteHosts: async () => useAgentRemoteStore.getState().hosts,
    onAgentRemoteChanged: () => () => {},
  }
  useNotesStore.setState({ notes: [NOTE] as never })
  useAgentTasksStore.setState({ settings: { ...useAgentTasksStore.getState().settings, enabled: true }, runTerminal: true })
  useAgentRemoteStore.setState({ loaded: true, hosts: [{ hostId: 'a1b2c3d4e5', name: 'Office', pairedAt: '2026-12-01T10:00:00.000Z' }], info: null })
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
  useNotesStore.setState({ notes: [] })
  useAgentRemoteStore.setState({ loaded: false, hosts: [], info: null })
  useAgentsViewStore.setState({ selected: null, notice: null })
  resetAgentTasksStoreForTests()
})

describe('the detail of a task to review', () => {
  it('"Mark as done" stressed; "Back to the queue" as an icon; neither "Copy prompt" nor "Run on <computer>"', async () => {
    open('rrrr1')
    expect(host!.querySelector('.av-d-prim')?.textContent).toBe('Mark as done')
    expect(footIcons()).toContain('Back to the queue')
    expect(footIcons()).not.toContain('Copy prompt')
    expect(footIcons().some((l) => l?.startsWith('Run on'))).toBe(false)
    act(() => host!.querySelector<HTMLButtonElement>('.av-d-foot .av-ib[aria-label="Back to the queue"]')!.click())
    await flush()
    expect(requeued).toEqual(['rrrr1'])
  })

  it('every event of its timeline has its date and its time', () => {
    const block = { id: 'rrrr1', meta: { state: 'review', startedAt: new Date(2026, 10, 15, 9, 58).toISOString(), finishedAt: new Date(2026, 10, 15, 11, 5).toISOString() }, body: '' }
    useAgentTasksStore.setState({ byId: { rrrr1: block } })
    open('rrrr1')
    expect(Array.from(host!.querySelectorAll('.av-d-tl time')).map((e) => e.textContent)).toEqual(['Nov 15, 09:58', 'Nov 15, 11:05'])
  })

  it('a failed task keeps "Back to the queue" as its main button, not as an icon too', () => {
    open('ffff2')
    expect(host!.querySelector('.av-d-prim')?.textContent).toBe('Back to the queue')
    expect(footIcons()).not.toContain('Back to the queue')
    expect(footIcons()).toContain('Copy prompt')
  })
})
