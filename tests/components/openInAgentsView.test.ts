// @vitest-environment happy-dom
// The way from a note to the agents view (src/components/Brain/agents/openInAgentsView.ts):
// the queue bar's "open this note in the agents view" and the report's "view this task
// in the agents view". Where it can go (main window, feature on, a note the view lists)
// and what it leaves set for the brain view to open on.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { canOpenInAgentsView, openInAgentsView } from '../../src/components/Brain/agents/openInAgentsView'
import { useAgentTasksStore } from '../../src/stores/agentTasksStore'
import { useAgentsViewStore } from '../../src/stores/agentsViewStore'
import { useBrainSettingsStore } from '../../src/stores/brainSettingsStore'
import { setWindowRole, useNotesStore } from '../../src/stores/notesStore'
import type { Note } from '../../src/types'

const T0 = '2026-11-01T10:00:00.000Z'

function note(id: string, extra: Partial<Note> = {}): Note {
  return {
    id, title: id, tags: [], created: T0, updated: T0, archived: false, favorited: false,
    sections: [{ id: 's1', name: 'Tasks', content: `- [ ] Task \u{1F916}aaaa1:done\n` }],
    raw: '', filePath: `C:\\notes\\${id}`, ...extra,
  }
}

const settings = () => useAgentTasksStore.getState().settings

beforeEach(() => {
  setWindowRole('main')
  useAgentTasksStore.setState({ settings: { ...settings(), enabled: true } })
  useNotesStore.setState({
    notes: [note('n1'), note('n2'), note('arch', { archived: true }), note('linked', { linked: {} as NonNullable<Note['linked']> })],
    brainViewOpen: false,
  })
  useBrainSettingsStore.setState({ viewMode: 'brain' })
  useAgentsViewStore.setState({ focusedNoteId: null, selected: null, listOpen: false, runMenuOpen: false })
})

afterEach(() => {
  setWindowRole('main')
  useNotesStore.setState({ notes: [], brainViewOpen: false })
})

describe('canOpenInAgentsView', () => {
  it('offers a listed note in the main window with agent tasks on', () => {
    expect(canOpenInAgentsView('n1')).toBe(true)
  })

  it('not without a note, nor for one the view does not list', () => {
    expect(canOpenInAgentsView(null)).toBe(false)
    expect(canOpenInAgentsView('missing')).toBe(false)
    expect(canOpenInAgentsView('arch')).toBe(false)
    expect(canOpenInAgentsView('linked')).toBe(false)
  })

  it('not with agent tasks off', () => {
    useAgentTasksStore.setState({ settings: { ...settings(), enabled: false } })
    expect(canOpenInAgentsView('n1')).toBe(false)
  })

  it('not from a sticky or section window (no brain view there)', () => {
    setWindowRole('sticky')
    expect(canOpenInAgentsView('n1')).toBe(false)
    setWindowRole('section')
    expect(canOpenInAgentsView('n1')).toBe(false)
  })
})

describe('openInAgentsView', () => {
  it('opens the brain view in its Agents mode, on the note, with the task chosen', () => {
    useAgentsViewStore.setState({ showDone: false, listOpen: true })
    openInAgentsView({ noteId: 'n1', taskKey: 'aaaa1' })
    expect(useNotesStore.getState().brainViewOpen).toBe(true)
    expect(useBrainSettingsStore.getState().viewMode).toBe('agents')
    const view = useAgentsViewStore.getState()
    expect(view.focusedNoteId).toBe('n1')
    expect(view.selected).toEqual({ noteId: 'n1', key: 'aaaa1' })
    expect(view.listOpen).toBe(false)
    // A done task shows with the done ones hidden as the selected one (keepKey): the filter stays.
    expect(view.showDone).toBe(false)
  })

  it('without a task, the project alone: a detail left open on another one goes', () => {
    useAgentsViewStore.setState({ focusedNoteId: 'n2', selected: { noteId: 'n2', key: 'x' }, runMenuOpen: true })
    openInAgentsView({ noteId: 'n1' })
    const view = useAgentsViewStore.getState()
    expect(view.focusedNoteId).toBe('n1')
    expect(view.selected).toBeNull()
    expect(view.runMenuOpen).toBe(false)
    expect(useNotesStore.getState().brainViewOpen).toBe(true)
  })
})
