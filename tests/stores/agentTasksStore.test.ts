// @vitest-environment happy-dom
// Agent tasks, live (src/stores/agentTasksStore.ts): the blocks of the watched
// notes, the clock behind 'no signal' and the maintenance — orphans + discard
// by age, in the order that cannot race the editor (marker off the line, then
// the block). `window.noteflow` is a recording fake.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setWindowRole, useNotesStore } from '../../src/stores/notesStore'
import {
  AGENT_MAINTENANCE_INTERVAL_MS,
  AGENT_WATCH_RELEASE_GRACE_MS,
  agentDirKey,
  resetAgentTasksStoreForTests,
  useAgentTasksStore,
} from '../../src/stores/agentTasksStore'
import { createDebouncedSave } from '../../src/lib/pendingEdits'
import type { AgentBlock, AgentTaskSettings, Note, NoteWritePayload } from '../../src/types'

const ROBOT = '\u{1F916}'
const NOTES_DIR = 'C:\\Users\\me\\notes'
const DIR = `${NOTES_DIR}\\plan-n1`
const T0 = '2026-11-01T10:00:00.000Z'

const ENABLED: AgentTaskSettings = {
  enabled: true, onFinish: 'check', staleMinutes: 90, discardAfterDays: 30, launch: 'terminal', agent: 'claude', agentCommand: '', agentUrl: '',
}

function block(id: string, state: string, extra: Record<string, string> = {}): AgentBlock {
  return { id, meta: { title: id, state, ...extra }, body: '' }
}

function makeNote(content: string): Note {
  return {
    id: 'n1', title: 'Plan', tags: [], created: T0, updated: T0, archived: false, favorited: false,
    sections: [{ id: 'a', name: 'Tasks', content }],
    raw: '', filePath: DIR,
  }
}

interface Disk {
  blocks: AgentBlock[]
  discardable: string[]
  settings: AgentTaskSettings
  /** This machine's name, as main answers it with each read (absent: an older main). */
  host?: string
}

let disk: Disk
let calls: string[]
let writes: NoteWritePayload[]
let changed: ((dirPath: string) => void) | null
let settingsChanged: ((settings: AgentTaskSettings) => void) | null
/** 'agent-run:info' as main would answer it; null = the bridge has no such call (it throws). */
let runInfo: (() => Promise<{ terminal: boolean; node: boolean }>) | null

function installBridge() {
  const known: Record<string, (...args: never[]) => unknown> = {
    writeNote: async (payload: NoteWritePayload) => { writes.push(payload); calls.push('writeNote'); return { ok: true } },
    recordActivityEdit: () => undefined,
    scheduleAlarms: () => undefined,
    agentTasksGetSettings: async () => disk.settings,
    agentRunInfo: () => {
      if (!runInfo) throw new Error('unexpected window.noteflow.agentRunInfo()')
      calls.push('runInfo')
      return runInfo()
    },
    agentTasksSetSettings: async (patch: Partial<AgentTaskSettings>) => {
      disk.settings = { ...disk.settings, ...patch }
      calls.push('setSettings')
      return disk.settings
    },
    agentTasksRead: async (dir: string) => {
      calls.push(`read ${agentDirKey(dir)}`)
      return { blocks: disk.blocks.map((b) => ({ ...b, meta: { ...b.meta } })), discardable: [...disk.discardable], ...(disk.host ? { host: disk.host } : {}) }
    },
    agentTasksOpenSession: async (dir: string, id: string) => {
      calls.push(`openSession ${dir} ${id}`)
      return { ok: true }
    },
    agentTasksMaintain: async (dir: string, liveIds?: string[]) => {
      calls.push(`maintain ${agentDirKey(dir)} [${[...(liveIds ?? [])].sort().join(',')}]`)
      return { ok: true, changed: false, blocks: disk.blocks }
    },
    agentTasksReconcile: async (dir: string, id: string, release?: boolean) => {
      calls.push(`reconcile ${agentDirKey(dir)} ${id}${release ? ' release' : ''}`)
      return { ok: true, changed: true }
    },
    agentTasksDismiss: async (dir: string, id: string) => {
      calls.push(`dismiss ${agentDirKey(dir)} ${id}`)
      disk.blocks = disk.blocks.filter((b) => b.id !== id)
      return { ok: true, removed: true }
    },
    onAgentTasksChanged: (cb: (dirPath: string) => void) => { changed = cb; return () => { changed = null } },
    onAgentTasksSettingsChanged: (cb: (settings: AgentTaskSettings) => void) => { settingsChanged = cb; return () => { settingsChanged = null } },
  }
  ;(window as unknown as { noteflow: unknown }).noteflow = new Proxy({}, {
    get: (_target, name: string) => (...args: never[]) => {
      if (known[name]) return known[name](...args)
      throw new Error(`unexpected window.noteflow.${name}()`)
    },
  })
}

const store = () => useAgentTasksStore.getState()
const sectionContent = () => useNotesStore.getState().notes[0].sections[0].content
/** Lets every queued promise of the store settle. */
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

beforeEach(() => {
  disk = { blocks: [], discardable: [], settings: ENABLED }
  calls = []
  writes = []
  changed = null
  settingsChanged = null
  runInfo = null
  installBridge()
  setWindowRole('main')
  resetAgentTasksStoreForTests()
  useNotesStore.setState({ notes: [makeNote(`- [ ] Task ${ROBOT}aaaa1:running\n`)], openPanes: [], activePaneId: null, activeNoteId: null, sessionPasswords: {} })
})

afterEach(() => {
  vi.useRealTimers()
  resetAgentTasksStoreForTests()
  useNotesStore.setState({ notes: [], openPanes: [], activePaneId: null, activeNoteId: null, sessionPasswords: {} })
})

describe('agentTasksStore — settings', () => {
  // A "Run" that main refused as 'disabled' re-reads the settings: the switch the
  // window holds can be stale (settings.json rewritten from outside).
  it('reloadSettings picks up what main has now', async () => {
    await store().ensureLoaded()
    expect(store().settings.enabled).toBe(true)
    disk.settings = { ...ENABLED, enabled: false }
    await store().reloadSettings()
    expect(store().settings.enabled).toBe(false)
  })

  it('starts off, loads once, and follows a change made in another window', async () => {
    disk.settings = { ...ENABLED, enabled: false }
    expect(store().settings.enabled).toBe(false)
    expect(store().settingsLoaded).toBe(false)
    await Promise.all([store().ensureLoaded(), store().ensureLoaded()])
    expect(store().settingsLoaded).toBe(true)
    expect(store().settings.enabled).toBe(false)

    settingsChanged?.({ ...ENABLED, onFinish: 'review' })
    expect(store().settings).toEqual({ ...ENABLED, onFinish: 'review' })
  })

  // Main only looks for Node.js (Windows) with the feature on and the terminal mode chosen: its
  // answer depends on those two settings, so the store asks again when either changes.
  it('"Run" info: asked once on load, and again only when the feature or the launch mode changes — the Run button follows without a restart', async () => {
    disk.settings = { ...ENABLED, enabled: false }
    let node = true // feature off: main looked for nothing
    runInfo = async () => ({ terminal: true, node })
    await store().ensureLoaded()
    await settle()
    expect(calls).toEqual(['runInfo'])
    expect(store()).toMatchObject({ runTerminal: true, runNode: true })

    // Turned on (here, by another window): main now looks, and finds no Node.
    node = false
    disk.settings = { ...ENABLED }
    settingsChanged?.({ ...ENABLED })
    await settle()
    expect(calls).toEqual(['runInfo', 'runInfo'])
    expect(store().runNode).toBe(false)

    // A setting main's answer does not depend on: not asked again.
    settingsChanged?.({ ...ENABLED, onFinish: 'review' })
    await store().setSettings({ agent: 'codex' })
    await settle()
    expect(calls.filter((c) => c === 'runInfo')).toHaveLength(2)

    // A desktop app, from Settings: asked again (main looks for nothing: true), and back to a terminal.
    node = true
    await store().setSettings({ launch: 'claude-desktop' })
    await settle()
    expect(calls.filter((c) => c === 'runInfo')).toHaveLength(3)
    expect(store().runNode).toBe(true)
    node = false
    await store().setSettings({ launch: 'terminal' })
    await settle()
    expect(calls.filter((c) => c === 'runInfo')).toHaveLength(4)
    expect(store().runNode).toBe(false)
  })

  it('"Run" info: an older answer that lands late does not overwrite the newer one', async () => {
    const answers: Array<(v: { terminal: boolean; node: boolean }) => void> = []
    runInfo = () => new Promise((resolve) => { answers.push(resolve) })
    await store().ensureLoaded()
    settingsChanged?.({ ...ENABLED, launch: 'codex-app' })
    await settle()
    expect(answers).toHaveLength(2)
    answers[1]({ terminal: true, node: true })
    await settle()
    answers[0]({ terminal: true, node: false })
    await settle()
    expect(store().runNode).toBe(true)
  })

  it('setSettings stores what main answers', async () => {
    await store().setSettings({ discardAfterDays: 0 })
    expect(store().settings.discardAfterDays).toBe(0)
    expect(calls).toEqual(['setSettings'])
  })
})

describe('agentTasksStore — watching a note', () => {
  it('reads the blocks when the note is opened and indexes them by task id; they go a grace after it closes', async () => {
    vi.useFakeTimers()
    disk.blocks = [block('aaaa1', 'running', { lastSignal: T0 })]
    await store().ensureLoaded()
    const stop = store().watch(DIR, 'n1')
    await settle()
    expect(store().byId.aaaa1?.meta.lastSignal).toBe(T0)
    expect(Object.keys(store().byDir)).toEqual(['plan-n1'])
    expect(store().pendingLoads).toBe(0)

    stop()
    vi.advanceTimersByTime(AGENT_WATCH_RELEASE_GRACE_MS - 1)
    expect(store().byId.aaaa1).toBeDefined()
    vi.advanceTimersByTime(1)
    expect(store().byId.aaaa1).toBeUndefined()
    expect(store().byDir).toEqual({})
  })

  it('is ref-counted: two editors of one note read once and keep the blocks until both are gone', async () => {
    vi.useFakeTimers()
    disk.blocks = [block('aaaa1', 'done')]
    await store().ensureLoaded()
    const stopA = store().watch(DIR, 'n1')
    const stopB = store().watch(`${NOTES_DIR}/plan-n1/`, 'n1') // the same folder, spelled differently
    await settle()
    expect(calls.filter((c) => c.startsWith('read'))).toEqual(['read plan-n1'])
    stopA()
    stopA() // idempotent
    vi.advanceTimersByTime(AGENT_WATCH_RELEASE_GRACE_MS)
    expect(store().byId.aaaa1).toBeDefined()
    stopB()
    vi.advanceTimersByTime(AGENT_WATCH_RELEASE_GRACE_MS)
    expect(store().byId.aaaa1).toBeUndefined()
  })

  it('the release grace: watched again within it, nothing is read again — and it stays live meanwhile', async () => {
    vi.useFakeTimers()
    disk.blocks = [block('aaaa1', 'done')]
    await store().ensureLoaded()
    const stop = store().watch(DIR, 'n1', { passive: true })
    await settle()
    stop()

    // Nobody holds it, but it still follows its folder.
    disk.blocks = [block('aaaa1', 'review')]
    changed?.(DIR)
    await settle()
    expect(store().byId.aaaa1?.meta.state).toBe('review')

    vi.advanceTimersByTime(AGENT_WATCH_RELEASE_GRACE_MS - 1000)
    calls = []
    const again = store().watch(DIR, 'n1', { passive: true })
    await settle()
    expect(calls).toEqual([])
    expect(store().byId.aaaa1?.meta.state).toBe('review')

    // The timer of the first release is gone: it is held now.
    vi.advanceTimersByTime(AGENT_WATCH_RELEASE_GRACE_MS * 2)
    expect(store().byId.aaaa1).toBeDefined()
    again()
    vi.advanceTimersByTime(AGENT_WATCH_RELEASE_GRACE_MS)
    expect(store().byDir).toEqual({})

    // Past the grace it is a new watch: read again.
    store().watch(DIR, 'n1', { passive: true })
    await settle()
    expect(calls.filter((c) => c.startsWith('read'))).toEqual(['read plan-n1'])
  })

  it('watchMany: the first reads of several notes land in the store in one update', async () => {
    const DIR2 = `${NOTES_DIR}\\other-n2`
    useNotesStore.setState({ notes: [makeNote(`- [ ] Task ${ROBOT}aaaa1:running\n`), { ...makeNote(''), id: 'n2', filePath: DIR2 }] })
    disk.blocks = [block('aaaa1', 'running')]
    await store().ensureLoaded()
    const seen: Array<string[]> = []
    const unsubscribe = useAgentTasksStore.subscribe((s, prev) => { if (s.byDir !== prev.byDir) seen.push(Object.keys(s.byDir).sort()) })
    try {
      const stops = store().watchMany([{ dirPath: DIR, noteId: 'n1' }, { dirPath: DIR2, noteId: 'n2' }], { passive: true })
      expect(stops).toHaveLength(2)
      expect(store().pendingLoads).toBe(2)
      await settle()
      expect(seen).toEqual([['other-n2', 'plan-n1']])
      expect(store().pendingLoads).toBe(0)
    } finally {
      unsubscribe()
    }
  })

  it('refreshes on agent-tasks:changed of a watched folder, and ignores the others', async () => {
    await store().ensureLoaded()
    store().watch(DIR, 'n1')
    await settle()
    disk.blocks = [block('aaaa1', 'waiting', { question: 'Which branch?' })]
    changed?.(`${NOTES_DIR}\\other-note`)
    await settle()
    expect(store().byId.aaaa1).toBeUndefined()
    changed?.(DIR)
    await settle()
    expect(store().byId.aaaa1?.meta.question).toBe('Which branch?')
  })

  it('the minute clock only runs while a watched block is running / waiting', async () => {
    vi.useFakeTimers()
    const t0 = Date.parse('2026-11-20T12:00:00.000Z')
    vi.setSystemTime(t0)
    disk.blocks = [block('aaaa1', 'done')]
    await store().ensureLoaded()
    const stop = store().watch(DIR, 'n1')
    await settle()
    expect(vi.getTimerCount()).toBe(0)

    disk.blocks = [block('aaaa1', 'running', { lastSignal: new Date(t0).toISOString() })]
    changed?.(DIR)
    await settle()
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(3 * 60_000)
    expect(store().now).toBe(t0 + 3 * 60_000)

    // Only an accepted one left: it expires, so the clock goes on.
    disk.blocks = [block('aaaa1', 'queued', { accepted: `${new Date(t0).toISOString()} ids=aaaa1` })]
    changed?.(DIR)
    await settle()
    expect(vi.getTimerCount()).toBe(1)

    // The blocks (and with them the clock) stay for the release grace, then both go.
    stop()
    vi.advanceTimersByTime(AGENT_WATCH_RELEASE_GRACE_MS)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('agentTasksStore — maintenance', () => {
  const OLD = '2026-09-01T10:00:00.000Z'

  it('passes the ids the note still holds, and does nothing with the feature off', async () => {
    disk.blocks = [block('aaaa1', 'running')]
    disk.settings = { ...ENABLED, enabled: false }
    await store().ensureLoaded()
    const stop = store().watch(DIR, 'n1')
    await settle()
    expect(calls).toEqual(['read plan-n1'])
    stop()

    // Opened again within the release grace: an editor reads it again, and its round runs on that read.
    calls = []
    await store().setSettings({ enabled: true })
    store().watch(DIR, 'n1')
    await settle()
    expect(calls).toEqual(['setSettings', 'read plan-n1', 'maintain plan-n1 [aaaa1]'])
  })

  // What main calls discardable depends on `discardAfterDays` as it was at the read; changing the
  // setting neither re-reads nor emits agent-tasks:changed. An editor opening a note it already
  // holds (kept in its grace, or watched by the agents view / the title bar list) must not discard
  // by the old answer.
  it.each(['kept in its grace', 'held by a passive surface'])('an editor opening a note %s with a changed discardAfterDays discards by the setting in force (a fresh read)', async (how) => {
    useNotesStore.setState({ notes: [makeNote(`- [x] Old ${ROBOT}done1:done\n`)] })
    disk.blocks = [block('done1', 'done', { finishedAt: OLD })]
    disk.discardable = ['done1'] // as main answers with Reports = 7 days
    disk.settings = { ...ENABLED, enabled: false, discardAfterDays: 7 }
    await store().ensureLoaded()
    const stop = store().watch(DIR, 'n1', { passive: how !== 'kept in its grace' }) // feature off: no round
    await settle()
    if (how === 'kept in its grace') stop()

    // Reports kept 30 days, and the feature on: main finds nothing to discard now.
    await store().setSettings({ discardAfterDays: 30, enabled: true })
    disk.discardable = []
    calls = []
    store().watch(DIR, 'n1')
    await settle()
    await settle()
    expect(calls).toEqual(['read plan-n1', 'maintain plan-n1 [done1]'])
    expect(writes).toEqual([])
    expect(sectionContent()).toContain(`${ROBOT}done1:done`)
  })

  it('a passive watch (the agents view, the title bar list) does not force the round; an editor opening the note does', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-11-20T12:00:00.000Z'))
    disk.blocks = [block('aaaa1', 'done')]
    await store().ensureLoaded()
    const stopEditor = store().watch(DIR, 'n1')
    await settle()
    expect(calls).toEqual(['read plan-n1', 'maintain plan-n1 [aaaa1]'])
    stopEditor()
    vi.advanceTimersByTime(AGENT_WATCH_RELEASE_GRACE_MS) // dropped: the next watch reads again
    vi.setSystemTime(Date.now() - AGENT_WATCH_RELEASE_GRACE_MS + 1000) // …and the interval has not passed

    // Within the interval of the last round: the list opening reads, and leaves the maintenance be.
    calls = []
    const stopList = store().watch(DIR, 'n1', { passive: true })
    await settle()
    expect(calls).toEqual(['read plan-n1'])

    // An editor opening it now, while the list holds it: it reads, and forces one round.
    calls = []
    const stopA = store().watch(DIR, 'n1')
    await settle()
    expect(calls).toEqual(['read plan-n1', 'maintain plan-n1 [aaaa1]'])
    // A second editor of the same note (a split pane): nothing.
    const stopB = store().watch(DIR, 'n1')
    await settle()
    expect(calls).toEqual(['read plan-n1', 'maintain plan-n1 [aaaa1]'])
    stopA(); stopB(); stopList()

    // Past the interval, a passive watch runs it as due.
    vi.advanceTimersByTime(AGENT_WATCH_RELEASE_GRACE_MS)
    vi.setSystemTime(Date.now() + AGENT_MAINTENANCE_INTERVAL_MS)
    calls = []
    store().watch(DIR, 'n1', { passive: true })
    await settle()
    expect(calls).toEqual(['read plan-n1', 'maintain plan-n1 [aaaa1]'])
  })

  it('an editor opening a note whose passive read is still on the way: its own read runs the forced round, the older answer is dropped', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-11-20T12:00:00.000Z'))
    disk.blocks = [block('aaaa1', 'done')]
    await store().ensureLoaded()
    store().watch(DIR, 'n1')() // opened and closed: a round ran, the interval starts
    await settle()
    vi.advanceTimersByTime(AGENT_WATCH_RELEASE_GRACE_MS) // dropped
    vi.setSystemTime(Date.now() - AGENT_WATCH_RELEASE_GRACE_MS + 1000) // …and the interval has not passed
    expect(calls).toEqual(['read plan-n1', 'maintain plan-n1 [aaaa1]'])

    // Main answers each read only when told.
    const answers: Array<() => void> = []
    const bridge = window.noteflow as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
    const readNow = bridge.agentTasksRead
    ;(window as unknown as { noteflow: unknown }).noteflow = new Proxy(bridge, {
      get: (target, prop: string) => (prop !== 'agentTasksRead' ? target[prop] : async (...args: unknown[]) => {
        await new Promise<void>((resolve) => { answers.push(resolve) })
        return readNow(...args)
      }),
    })
    calls = []
    store().watch(DIR, 'n1', { passive: true })
    store().watch(DIR, 'n1') // the editor, before the list's read is back: a read of its own
    await settle()
    expect(answers).toHaveLength(2)
    answers[0]() // the list's: older, dropped — no round on it
    await settle()
    expect(calls).toEqual(['read plan-n1'])
    answers[1]()
    await settle()
    expect(calls).toEqual(['read plan-n1', 'read plan-n1', 'maintain plan-n1 [aaaa1]'])
  })

  it('does nothing for a note without reports', async () => {
    await store().ensureLoaded()
    store().watch(DIR, 'n1')
    await settle()
    expect(calls).toEqual(['read plan-n1'])
  })

  it('discard by age: the marker leaves the line (saved) BEFORE the block is removed', async () => {
    useNotesStore.setState({ notes: [makeNote(`- [x] Old 📅2026-09-01 ${ROBOT}done1:done\n- [ ] Live ${ROBOT}aaaa1:running\n`)] })
    disk.blocks = [block('done1', 'done', { finishedAt: OLD }), block('aaaa1', 'running')]
    disk.discardable = ['done1']
    await store().ensureLoaded()
    store().watch(DIR, 'n1')
    await vi.waitFor(() => expect(calls).toContain('dismiss plan-n1 done1'))

    expect(sectionContent()).toBe(`- [x] Old 📅2026-09-01\n- [ ] Live ${ROBOT}aaaa1:running\n`)
    expect(calls.indexOf('writeNote')).toBeGreaterThan(-1)
    expect(calls.indexOf('writeNote')).toBeLessThan(calls.indexOf('dismiss plan-n1 done1'))
    expect(writes).toHaveLength(1)
  })

  it('a task reopened on its line keeps its report, whatever the block says', async () => {
    useNotesStore.setState({ notes: [makeNote(`- [ ] Again ${ROBOT}done1:queued\n`)] })
    disk.blocks = [block('done1', 'done', { finishedAt: OLD })]
    disk.discardable = ['done1']
    await store().ensureLoaded()
    store().watch(DIR, 'n1')
    await settle()
    await settle()
    expect(calls).toEqual(['read plan-n1', 'maintain plan-n1 [done1]'])
    expect(writes).toEqual([])
    expect(sectionContent()).toContain(`${ROBOT}done1:queued`)
  })

  it('never runs while the note has an edit waiting on its debounce', async () => {
    disk.blocks = [block('aaaa1', 'running')]
    const pending = createDebouncedSave()
    pending.schedule('n1', 60_000, () => undefined)
    try {
      await store().ensureLoaded()
      store().watch(DIR, 'n1')
      await settle()
      expect(calls).toEqual(['read plan-n1'])
    } finally {
      pending.cancel()
    }
  })

  it('cannot loop: the refresh its own write causes does not start another round', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-11-20T12:00:00.000Z'))
    disk.blocks = [block('aaaa1', 'done')]
    await store().ensureLoaded()
    store().watch(DIR, 'n1')
    await settle()
    expect(calls.filter((c) => c.startsWith('maintain'))).toHaveLength(1)

    // main says agent.md changed (our own maintenance wrote it), several times.
    for (let i = 0; i < 3; i++) {
      changed?.(DIR)
      await settle()
    }
    expect(calls.filter((c) => c.startsWith('read'))).toHaveLength(4)
    expect(calls.filter((c) => c.startsWith('maintain'))).toHaveLength(1)

    // Once the interval has passed, a change runs it again.
    vi.setSystemTime(Date.now() + AGENT_MAINTENANCE_INTERVAL_MS)
    changed?.(DIR)
    await settle()
    expect(calls.filter((c) => c.startsWith('maintain'))).toHaveLength(2)
  })
})

describe('agentTasksStore — "Open in Claude"', () => {
  it('keeps the machine name main reports with each read', async () => {
    disk.host = 'DESK'
    await store().ensureLoaded()
    expect(store().host).toBeNull()
    store().watch(DIR, 'n1')
    await settle()
    expect(store().host).toBe('DESK')
    // An older main says nothing: what was known stays.
    delete disk.host
    changed?.(DIR)
    await settle()
    expect(store().host).toBe('DESK')
  })

  it('asks main to open the session of a task, naming only the watched note that holds it and the task', async () => {
    disk.blocks = [block('aaaa1', 'waiting', { desktopSession: 'local_abc', machine: 'DESK' })]
    await store().ensureLoaded()
    store().watch(DIR, 'n1')
    await settle()
    expect(await store().openSession('aaaa1')).toEqual({ ok: true })
    expect(calls).toContain(`openSession ${DIR} aaaa1`)
    // A task no watched note holds: nothing is asked.
    calls = []
    expect(await store().openSession('zzzz9')).toEqual({ ok: false, code: 'no_session' })
    expect(calls).toEqual([])
  })
})

describe('agentTasksStore — dismissTask', () => {
  it('removes the report once the marker is gone from the note', async () => {
    useNotesStore.setState({ notes: [makeNote('- [ ] Task\n')] })
    await store().dismissTask('n1', 'aaaa1')
    expect(calls).toEqual(['dismiss plan-n1 aaaa1'])
  })

  it('keeps the report while a line of the note still carries the id', async () => {
    await store().dismissTask('n1', 'aaaa1') // the note of beforeEach still has the marker
    expect(calls).toEqual([])
  })

  it('does nothing for a note this window does not hold', async () => {
    await store().dismissTask('nope', 'aaaa1')
    expect(calls).toEqual([])
  })
})

describe('agentTasksStore — reconcileTask', () => {
  it('asks main to mirror the line once the note is written, for a task the note still holds', async () => {
    await store().reconcileTask('n1', 'aaaa1')
    expect(calls).toEqual(['reconcile plan-n1 aaaa1'])
  })

  it('does nothing for an id the note does not carry, nor for a note this window does not hold', async () => {
    await store().reconcileTask('n1', 'zzzz9')
    await store().reconcileTask('nope', 'aaaa1')
    expect(calls).toEqual([])
  })
})

describe('agentTasksStore — releaseTask (an accepted task back in the queue)', () => {
  it('asks main to drop the mark, though the line does not change', async () => {
    await store().releaseTask('n1', 'aaaa1')
    expect(calls).toEqual(['reconcile plan-n1 aaaa1 release'])
    await store().releaseTask('n1', 'zzzz9')
    expect(calls).toHaveLength(1)
  })
})

describe('agentTasksStore — followLines (the block follows the line, Ctrl+Z included)', () => {
  const none = { changed: [] as string[], appeared: [] as string[] }

  it('reconciles a task whose state changed and that has a report here; a task just queued costs no IPC', async () => {
    disk.blocks = [block('aaaa1', 'failed')]
    useNotesStore.setState({ notes: [makeNote(`- [ ] Task ${ROBOT}aaaa1:failed\n- [ ] New ${ROBOT}bbbb2:queued\n`)] })
    store().watch(DIR, 'n1')
    await settle()
    calls = []
    store().followLines('n1', { ...none, changed: ['aaaa1'], appeared: ['bbbb2'] })
    await vi.waitFor(() => expect(calls).toEqual(['reconcile plan-n1 aaaa1']))
    await settle()
    expect(calls).toEqual(['reconcile plan-n1 aaaa1'])
  })

  it('Discard + Ctrl+Z: the report is asked back with the marker, once — then the task is like any other', async () => {
    useNotesStore.setState({ notes: [makeNote('- [ ] Task\n')] })
    await store().dismissTask('n1', 'aaaa1')
    expect(calls).toEqual(['dismiss plan-n1 aaaa1'])
    // Ctrl+Z: the marker is back. No block here any more, but this window discarded it.
    useNotesStore.setState({ notes: [makeNote(`- [ ] Task ${ROBOT}aaaa1:running\n`)] })
    store().followLines('n1', { ...none, appeared: ['aaaa1'] })
    await vi.waitFor(() => expect(calls).toEqual(['dismiss plan-n1 aaaa1', 'reconcile plan-n1 aaaa1']))
    // Back: forgotten. The marker going (a redo, a cut) and coming again later costs nothing here.
    store().followLines('n1', { ...none, appeared: ['aaaa1'] })
    await settle()
    expect(calls).toEqual(['dismiss plan-n1 aaaa1', 'reconcile plan-n1 aaaa1'])
  })

  it('nothing to reconcile: the pending save of the note is not flushed for it', async () => {
    let flushed = 0
    const pending = createDebouncedSave()
    pending.schedule('n1', 60_000, () => { flushed++ })
    try {
      store().followLines('n1', { ...none, appeared: ['zzzz9'] })
      await settle()
      expect(flushed).toBe(0)
      expect(calls).toEqual([])
    } finally {
      pending.cancel()
    }
  })

  it("one note's operations reach main in the order they were asked", async () => {
    useNotesStore.setState({ notes: [makeNote('- [ ] Task\n')] })
    let release: () => void = () => undefined
    const bridge = window.noteflow as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
    const dismiss = bridge.agentTasksDismiss
    ;(window as unknown as { noteflow: unknown }).noteflow = new Proxy(bridge, {
      get: (target, prop: string) => (prop !== 'agentTasksDismiss' ? target[prop] : async (...args: unknown[]) => {
        await new Promise<void>((resolve) => { release = resolve })
        return dismiss(...args)
      }),
    })
    const discarding = store().dismissTask('n1', 'aaaa1')
    await settle()
    // The undo lands while main is still removing the block.
    useNotesStore.setState({ notes: [makeNote(`- [ ] Task ${ROBOT}aaaa1:running\n`)] })
    const reconciling = store().reconcileTask('n1', 'aaaa1')
    await settle()
    expect(calls).toEqual([])
    release()
    await discarding
    await reconciling
    expect(calls).toEqual(['dismiss plan-n1 aaaa1', 'reconcile plan-n1 aaaa1'])
  })
})

describe('agentTasksStore — a write that finds the note locked by the CLI of an agent', () => {
  function busyOnce(name: 'agentTasksReconcile' | 'agentTasksDismiss') {
    let first = true
    const bridge = window.noteflow as unknown as Record<string, (...args: unknown[]) => unknown>
    const real = bridge[name]
    ;(window as unknown as { noteflow: unknown }).noteflow = new Proxy(bridge, {
      get: (target, prop: string) => (prop !== name ? target[prop] : (...args: unknown[]) => {
        if (!first) return real(...args)
        first = false
        calls.push(`${name} busy`)
        return Promise.resolve({ ok: false, busy: true, changed: false, removed: false })
      }),
    })
  }

  it('reconcile: tried once more a moment later — the block ends up mirroring its line', async () => {
    vi.useFakeTimers()
    busyOnce('agentTasksReconcile')
    const done = store().reconcileTask('n1', 'aaaa1')
    await vi.advanceTimersByTimeAsync(2000)
    await done
    expect(calls).toEqual(['agentTasksReconcile busy', 'reconcile plan-n1 aaaa1'])
  })

  it('dismiss: the same', async () => {
    vi.useFakeTimers()
    useNotesStore.setState({ notes: [makeNote('- [ ] Task\n')] })
    busyOnce('agentTasksDismiss')
    const done = store().dismissTask('n1', 'aaaa1')
    await vi.advanceTimersByTimeAsync(2000)
    await done
    expect(calls).toEqual(['agentTasksDismiss busy', 'dismiss plan-n1 aaaa1'])
  })
})
