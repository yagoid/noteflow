// @vitest-environment happy-dom
// "Run on another computer" in the brain's agents view: the "Run on <computer>"
// rows of the column's Run ▾ (the project's queue), the task detail's own (one
// task, queued first when it is not), and what a task's card and detail say of a
// request — pending, or refused there and why. Main is mocked (window.noteflow):
// what it is asked, and what the user is told.
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { createElement, act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AgentRunMenu } from '../../src/components/Brain/agents/AgentRunMenu'
import { AgentTaskCard } from '../../src/components/Brain/agents/AgentTaskCard'
import { AgentTaskDetail } from '../../src/components/Brain/agents/AgentTaskDetail'
import { requestAgentProject } from '../../src/components/Brain/agents/agentsViewActions'
import { useAgentRemoteRunPlan, type AgentRemoteRunPlanState } from '../../src/components/Editor/useAgentTask'
import { agentProjects, type AgentViewProject } from '../../src/lib/agentsView'
import { resetAgentTasksStoreForTests, useAgentTasksStore } from '../../src/stores/agentTasksStore'
import { useAgentRemoteStore } from '../../src/stores/agentRemoteStore'
import { useAgentsViewStore } from '../../src/stores/agentsViewStore'
import { useNotesStore } from '../../src/stores/notesStore'
import type { AgentRemoteHostView, Note } from '../../src/types'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const ROBOT = '\u{1F916}'
const OFFICE: AgentRemoteHostView = { hostId: 'a1b2c3d4e5', name: 'Office', pairedAt: '2026-12-01T10:00:00.000Z' }
const LAPTOP: AgentRemoteHostView = { hostId: 'f6e5d4c3b2', name: 'Laptop', pairedAt: '2026-12-01T10:00:00.000Z' }

const NOTE: Note = {
  id: 'n1', title: 'Website relaunch', tags: [], created: '', updated: '', archived: false, favorited: false,
  sections: [{
    id: 's1',
    name: 'Tasks',
    content: [
      `- [ ] Second in the note ${ROBOT}bbbb2:queued`,
      `- [ ] Failed one ${ROBOT}cccc3:failed`,
      `- [ ] First queued ${ROBOT}aaaa1:queued`,
      '- [ ] Not handed over',
    ].join('\n'),
  }],
  raw: '', filePath: 'C:\\notes\\website-n1',
}

let root: Root | null = null
let host: HTMLElement | null = null
let requests: Array<{ noteId: string; ids: string[]; hostId: string }>
let answer: { ok: true; host: string } | { ok: false; code: 'not_paired' }

const asWritten = (_id: string, state: string) => state
const project = (): AgentViewProject => agentProjects(useNotesStore.getState().notes, asWritten, { folderNoteIds: new Set(), showDone: true })[0]
const taskOf = (key: string) => project().tasks.find((x) => x.key === key)!
const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve() })

function render(element: ReturnType<typeof createElement>) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(element))
}

function hosts(list: AgentRemoteHostView[]) {
  useAgentRemoteStore.setState({ loaded: true, hosts: list, info: null })
}

function block(id: string, meta: Record<string, string>) {
  useAgentTasksStore.setState({ byId: { ...useAgentTasksStore.getState().byId, [id]: { id, meta, body: '' } } })
}

beforeEach(() => {
  resetAgentTasksStoreForTests()
  requests = []
  answer = { ok: true, host: 'Office' }
  ;(window as unknown as { noteflow: unknown }).noteflow = {
    agentRemoteGet: async () => ({ enabled: false, hostId: '', name: 'pc', permissions: 'edits', pairs: [], hosts: {} }),
    agentRemoteHosts: async () => useAgentRemoteStore.getState().hosts,
    agentRemoteRequest: async (request: { noteId: string; ids: string[]; hostId: string }) => { requests.push(request); return answer },
    onAgentRemoteChanged: () => () => {},
  }
  useNotesStore.setState({ notes: [NOTE] })
  useAgentTasksStore.setState({ settings: { ...useAgentTasksStore.getState().settings, enabled: true }, runTerminal: true })
  useAgentsViewStore.setState({ selected: null, notice: null })
  hosts([OFFICE])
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

describe('the Run ▾ of a project: "Run on <computer>"', () => {
  const menu = (props: {
    projectQueued?: number; running?: boolean; requesting?: string | null; onRequestProject?: (hostId: string) => void
    remote?: { runnable: string[]; requested: number; requestedHost: string | null; ready: boolean }
  }) => createElement(AgentRunMenu, {
    menuRef: { current: null }, noteId: 'n1', projectName: 'Website relaunch', projectQueued: 2, allQueued: 5, running: false,
    onRunProject: () => undefined, onRunAll: () => undefined, onCopyProject: async () => true, ...props,
  })
  const rows = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('.av-runrows--remote .av-rr'))

  it('one row per paired computer, with the project\'s queued count; a press asks that computer', () => {
    hosts([OFFICE, LAPTOP])
    const asked: string[] = []
    render(menu({ onRequestProject: (id) => asked.push(id) }))
    expect(rows().map((r) => r.textContent)).toEqual(['Run on Office2', 'Run on Laptop2'])
    expect(rows()[0].title).toBe('Asks Office to run the 2 queued tasks of Website relaunch, in a terminal there. It starts when Office syncs')
    act(() => rows()[1].click())
    expect(asked).toEqual([LAPTOP.hostId])
  })

  it('nothing queued, a run starting or another request in flight: the rows wait; the one being asked says so', () => {
    render(menu({ projectQueued: 0, onRequestProject: () => undefined }))
    expect(rows()[0].disabled).toBe(true)
    expect(rows()[0].title).toBe('Nothing queued in this project')
    act(() => root!.render(menu({ running: true, onRequestProject: () => undefined })))
    expect(rows()[0].disabled).toBe(true)
    act(() => root!.render(menu({ requesting: OFFICE.hostId, onRequestProject: () => undefined })))
    expect(rows()[0].disabled).toBe(true)
    expect(rows()[0].textContent).toBe('Asking…2')
  })

  it('no rows without a paired computer, nor without a caller able to ask; with them even where Run is not offered', () => {
    hosts([])
    render(menu({ onRequestProject: () => undefined }))
    expect(rows()).toHaveLength(0)
    hosts([OFFICE])
    act(() => root!.render(menu({})))
    expect(rows()).toHaveLength(0)
    useAgentTasksStore.setState({ runTerminal: false })
    act(() => root!.render(menu({ onRequestProject: () => undefined })))
    expect(host!.querySelector('.av-runrows:not(.av-runrows--remote)')).toBeNull()
    expect(rows()).toHaveLength(1)
  })

  it('with the plan: only the tasks not requested yet; all requested says so, disabled; agent.md not read, the rows wait', () => {
    const plan = (runnable: string[], requested: number, requestedHost: string | null, ready = true) => ({ runnable, requested, requestedHost, ready })
    render(menu({ onRequestProject: () => undefined, remote: plan(['aaaa1'], 1, 'Office') }))
    expect(rows()[0].textContent).toBe('Run on Office1')
    expect(rows()[0].disabled).toBe(false)
    act(() => root!.render(menu({ onRequestProject: () => undefined, remote: plan([], 2, 'Office') })))
    expect(rows()[0].textContent).toBe('Requested on Office')
    expect(rows()[0].disabled).toBe(true)
    expect(rows()[0].title).toBe('The 2 queued tasks are already requested: they start when that computer syncs. To ask again for one, open it')
    act(() => root!.render(menu({ onRequestProject: () => undefined, remote: plan([], 2, null) })))
    expect(rows()[0].textContent).toBe('Requested')
    act(() => root!.render(menu({ onRequestProject: () => undefined, remote: plan(['aaaa1', 'bbbb2'], 0, null, false) })))
    expect(rows()[0].disabled).toBe(true)
  })

  it('requestAgentProject: only the ids it is given', async () => {
    expect(await requestAgentProject(project(), OFFICE.hostId, ['aaaa1'])).toEqual({ ok: true, host: 'Office' })
    expect(requests).toEqual([{ noteId: 'n1', ids: ['aaaa1'], hostId: OFFICE.hostId }])
    expect(await requestAgentProject(project(), OFFICE.hostId, [])).toEqual({ ok: false, code: 'not_queued' })
    expect(requests).toHaveLength(1)
  })

  it('requestAgentProject: the queued tasks in the order of the note; nothing queued asks main nothing', async () => {
    expect(await requestAgentProject(project(), OFFICE.hostId)).toEqual({ ok: true, host: 'Office' })
    expect(requests).toEqual([{ noteId: 'n1', ids: ['bbbb2', 'aaaa1'], hostId: OFFICE.hostId }])
    useNotesStore.setState({ notes: [{ ...NOTE, sections: [{ ...NOTE.sections[0], content: `- [ ] Failed one ${ROBOT}cccc3:failed` }] }] })
    expect(await requestAgentProject(project(), OFFICE.hostId)).toEqual({ ok: false, code: 'not_queued' })
    expect(requests).toHaveLength(1)
  })
})

describe('a card: what became of a request', () => {
  const card = (key: string) => createElement(AgentTaskCard, {
    task: taskOf(key), dim: false, dragging: false, onRunOutcome: () => undefined, onGrip: () => undefined, onNudge: () => undefined,
  })
  const line = () => host!.querySelector<HTMLElement>('.av-cs--remote')
  const box = () => host!.querySelector<HTMLButtonElement>('.av-port')!

  it('pending: "Requested on <computer>" under the title; its box still takes it out of the queue', () => {
    block('aaaa1', { runOn: OFFICE.hostId })
    render(card('aaaa1'))
    expect(line()?.textContent).toBe('Requested on Office')
    expect(line()?.classList.contains('av-tone-red')).toBe(false)
    expect(box().title).toBe('Take it out of the queue')
  })

  it('refused: why, in red; its box is drawn like a failed one and opens the task', () => {
    block('aaaa1', { runRejected: 'no_folder', runRejectedBy: OFFICE.hostId })
    render(card('aaaa1'))
    expect(line()?.textContent).toBe("Office couldn't run it: the note has no project folder there. Choose one there with Run")
    expect(line()?.classList.contains('av-tone-red')).toBe(true)
    expect(box().classList.contains('agent-tone--failed')).toBe(true)
    act(() => box().click())
    expect(useAgentsViewStore.getState().selected).toEqual({ noteId: 'n1', key: 'aaaa1' })
    expect(useNotesStore.getState().notes[0].sections[0].content).toContain(`${ROBOT}aaaa1:queued`)
  })

  it('nothing once the task is no longer queued, nor without a request', () => {
    block('cccc3', { runOn: OFFICE.hostId })
    render(card('cccc3'))
    expect(line()).toBeNull()
    act(() => root!.render(card('bbbb2')))
    expect(line()).toBeNull()
  })
})

describe('the task detail: "Run on <computer>" and the request\'s state', () => {
  const open = (key: string) => {
    useAgentsViewStore.setState({ selected: { noteId: 'n1', key } })
    render(createElement(AgentTaskDetail, { projects: [project()], onOpenNote: () => undefined }))
  }
  const remoteIcon = () => host!.querySelector<HTMLButtonElement>('.av-d-foot .av-ib[aria-label^="Run on"]')

  it('one computer paired: an icon in the foot asks it for this one task; the column\'s note says so', async () => {
    open('aaaa1')
    expect(remoteIcon()?.getAttribute('aria-label')).toBe('Run on Office')
    act(() => remoteIcon()!.click())
    await flush()
    expect(requests).toEqual([{ noteId: 'n1', ids: ['aaaa1'], hostId: OFFICE.hostId }])
    expect(useAgentsViewStore.getState().notice).toEqual({ text: 'Requested on Office', tone: 'ok' })
  })

  it('a refusal of main is said as the editor says it', async () => {
    answer = { ok: false, code: 'not_paired' }
    open('aaaa1')
    act(() => remoteIcon()!.click())
    await flush()
    expect(useAgentsViewStore.getState().notice).toEqual({ text: 'That computer is no longer paired. Add it again in Settings → Agent tasks', tone: 'warn' })
  })

  it('two or more: the foot asks which one, and Cancel puts it back', async () => {
    hosts([OFFICE, LAPTOP])
    open('aaaa1')
    act(() => remoteIcon()!.click())
    const picks = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('.av-d-host'))
    expect(host!.querySelector('.av-d-confirm')?.textContent).toBe('Run it on another computer:')
    expect(picks().map((b) => b.textContent)).toEqual(['Office', 'Laptop'])
    act(() => Array.from(host!.querySelectorAll<HTMLButtonElement>('.av-d-sec')).find((b) => b.textContent === 'Cancel')!.click())
    expect(picks()).toHaveLength(0)
    act(() => remoteIcon()!.click())
    act(() => picks()[1].click())
    await flush()
    expect(requests).toEqual([{ noteId: 'n1', ids: ['aaaa1'], hostId: LAPTOP.hostId }])
    expect(picks()).toHaveLength(0)
  })

  it('not while an agent works on it, nor without a paired computer', () => {
    useNotesStore.setState({ notes: [{ ...NOTE, sections: [{ ...NOTE.sections[0], content: `- [ ] Busy ${ROBOT}dddd4:running` }] }] })
    open('dddd4')
    expect(remoteIcon()).toBeNull()
    act(() => root?.unmount())
    useNotesStore.setState({ notes: [NOTE] })
    hosts([])
    open('aaaa1')
    expect(remoteIcon()).toBeNull()
  })

  it('a failed task says it goes back to the queue first', () => {
    open('cccc3')
    expect(remoteIcon()?.title).toBe('Run on Office. Asks Office to run it, in a terminal there. It starts when Office syncs. Puts it back in the queue first')
  })

  it('pending: "Requested on <computer>" instead of the queue\'s line; refused: why, as a failure is said', () => {
    block('aaaa1', { runOn: OFFICE.hostId })
    open('aaaa1')
    expect(host!.querySelector('.av-d-remote')?.textContent).toBe('Requested on Office')
    act(() => root?.unmount())
    block('aaaa1', { runRejected: 'agent_not_found', runRejectedBy: OFFICE.hostId })
    open('aaaa1')
    const say = host!.querySelector('.av-d-say.agent-tone--failed')
    expect(say?.querySelector('b')?.textContent).toBe("Didn't run on Office")
    expect(say?.querySelector('p')?.textContent).toBe('The agent is not installed there')
  })
})

describe('the computer a project was last run on', () => {
  const KEY = 'noteflow:agents-last-run-host'
  afterEach(() => {
    useAgentRemoteStore.setState({ lastHost: {} })
    localStorage.removeItem(KEY)
  })

  it('is remembered per project on this machine, and forgotten when it runs here', () => {
    const { setLastHost } = useAgentRemoteStore.getState()
    setLastHost('n1', OFFICE.hostId)
    setLastHost('n2', LAPTOP.hostId)
    expect(useAgentRemoteStore.getState().lastHost).toEqual({ n1: OFFICE.hostId, n2: LAPTOP.hostId })
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({ n1: OFFICE.hostId, n2: LAPTOP.hostId })

    setLastHost('n1', null)
    expect(useAgentRemoteStore.getState().lastHost).toEqual({ n2: LAPTOP.hostId })
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({ n2: LAPTOP.hostId })
  })
})

describe('useAgentRemoteRunPlan: what "Run on <computer>" of the queue of a note sends', () => {
  const seen: { current: AgentRemoteRunPlanState | null } = { current: null }
  function Probe({ queued, active = true }: { queued: string[]; active?: boolean }) {
    const plan = useAgentRemoteRunPlan('n1', queued, active)
    useEffect(() => { seen.current = plan })
    return null
  }
  const probe = (queued: string[]) => createElement(Probe, { queued })
  const read = (blocks: Record<string, Record<string, string>>) => {
    const list = Object.entries(blocks).map(([id, meta]) => ({ id, meta, body: '' }))
    useAgentTasksStore.setState({ byDir: { 'website-n1': list }, byId: Object.fromEntries(list.map((b) => [b.id, b])) })
  }

  it('not ready until the agent.md of the note is read; then leaves out the pending requests', () => {
    render(probe(['bbbb2', 'aaaa1']))
    expect(seen.current).toMatchObject({ ready: false, runnable: ['bbbb2', 'aaaa1'] })
    act(() => read({ bbbb2: { runOn: OFFICE.hostId } }))
    expect(seen.current).toMatchObject({ ready: true, runnable: ['aaaa1'], requested: 1, requestedHost: 'Office' })
  })

  it('a request just sent counts until agent.md shows it; a refusal read afterwards makes it runnable again', () => {
    act(() => read({}))
    render(probe(['bbbb2', 'aaaa1']))
    act(() => seen.current!.markSent(['bbbb2', 'aaaa1'], 'Office'))
    expect(seen.current).toMatchObject({ runnable: [], requested: 2, requestedHost: 'Office' })
    // The reread of agent.md shows the requests: they now speak for themselves.
    act(() => read({ bbbb2: { runOn: OFFICE.hostId }, aaaa1: { runOn: OFFICE.hostId } }))
    expect(seen.current).toMatchObject({ runnable: [], requested: 2 })
    // The host refused one: it can be asked again.
    act(() => read({ bbbb2: { runOn: OFFICE.hostId }, aaaa1: { runRejected: 'no_folder', runRejectedBy: OFFICE.hostId } }))
    expect(seen.current).toMatchObject({ runnable: ['aaaa1'], requested: 1 })
  })

  it('a task that left the queue is forgotten from what was just sent', () => {
    act(() => read({}))
    render(probe(['bbbb2', 'aaaa1']))
    act(() => seen.current!.markSent(['aaaa1'], 'Office'))
    act(() => root!.render(probe(['bbbb2'])))
    act(() => root!.render(probe(['bbbb2', 'aaaa1'])))
    expect(seen.current).toMatchObject({ runnable: ['bbbb2', 'aaaa1'], requested: 0 })
  })
})
