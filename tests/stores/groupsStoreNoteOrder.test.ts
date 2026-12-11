// @vitest-environment happy-dom
// Deleting a group, a folder or a note leaves nothing of it in the manual orders
// (`noteOrder`, note-order.json): `pruneNoteOrder` and the store actions that write it.
// `window.noteflow` is a recording fake.
import { describe, it, expect, beforeEach } from 'vitest'
import { pruneNoteOrder } from '../../src/lib/sidebarGroups'
import { useGroupsStore } from '../../src/stores/groupsStore'
import { setWindowRole, useNotesStore } from '../../src/stores/notesStore'
import type { Note, NoteFolder, NoteGroup } from '../../src/types'

const T0 = '2026-11-01T10:00:00.000Z'

function makeNote(id: string, extra: Partial<Note> = {}): Note {
  return {
    id, title: `Title ${id}`, tags: [], created: T0, updated: T0, archived: false, favorited: false,
    sections: [{ id: `${id}s1`, name: 'Main', content: `body ${id}` }],
    raw: '', filePath: `/notes/${id}`,
    ...extra,
  }
}

const G1: NoteGroup = { id: 'g1', name: 'Work', color: 'blue', order: 0 }
const G2: NoteGroup = { id: 'g2', name: 'Home', color: 'green', order: 1 }
const F1: NoteFolder = { id: 'f1', name: 'Specs', groupId: 'g1', order: 0 }
const F2: NoteFolder = { id: 'f2', name: 'Plans', groupId: 'g2', order: 0 }

const ORDER: Record<string, string[]> = {
  'group:g1': ['a', 'b'],
  'folder:f1': ['c'],
  'group:g2': ['d'],
  'folder:f2': ['e', 'a'],
  ungrouped: ['x'],
  favorites: ['a', 'x'],
}

describe('pruneNoteOrder', () => {
  it('drops the contexts of deleted groups and folders', () => {
    expect(pruneNoteOrder(ORDER, { groupIds: ['g1'], folderIds: new Set(['f1']) })).toEqual({
      'group:g2': ['d'],
      'folder:f2': ['e', 'a'],
      ungrouped: ['x'],
      favorites: ['a', 'x'],
    })
  })

  it('drops deleted note ids everywhere and the lists they leave empty', () => {
    expect(pruneNoteOrder(ORDER, { noteIds: ['a', 'c'] })).toEqual({
      'group:g1': ['b'],
      'group:g2': ['d'],
      'folder:f2': ['e'],
      ungrouped: ['x'],
      favorites: ['x'],
    })
  })

  it('returns null when nothing is listed, so the caller skips the write', () => {
    expect(pruneNoteOrder(ORDER, { groupIds: ['g9'], folderIds: ['f9'], noteIds: ['z'] })).toBeNull()
    expect(pruneNoteOrder({}, { noteIds: ['a'] })).toBeNull()
  })

  it('keeps an empty list it did not empty', () => {
    expect(pruneNoteOrder({ ungrouped: [], 'group:g1': ['a'] }, { noteIds: ['a'] })).toEqual({ ungrouped: [] })
  })
})

describe('groupsStore deletions prune noteOrder', () => {
  let writes: Record<string, string[]>[]

  beforeEach(() => {
    writes = []
    ;(window as unknown as { noteflow: unknown }).noteflow = new Proxy({}, {
      get: (_t, prop) => async (arg: unknown) => {
        if (prop === 'setNoteOrder') writes.push(arg as Record<string, string[]>)
        // The notes the deletion moves out of the group/folder are rewritten.
        if (prop === 'writeNote') return { ok: true }
      },
    })
    setWindowRole('main')
    useNotesStore.setState({
      notes: [makeNote('a', { group: 'g1' }), makeNote('c', { group: 'g1', folder: 'f1' }), makeNote('x')],
      openPanes: [{ paneId: 'p1', noteId: 'x', sectionId: 'xs1' }],
      activePaneId: 'p1',
      activeNoteId: 'x',
      sessionPasswords: {},
    })
    useGroupsStore.setState({
      groups: [G1, G2],
      folders: [F1, F2],
      collapsedGroupIds: new Set(),
      collapsedFolderIds: new Set(),
      noteOrder: { ...ORDER },
    })
  })

  it('deleteGroup drops group:<id> and its folders’ contexts', async () => {
    await useGroupsStore.getState().deleteGroup('g1')
    const expected = { 'group:g2': ['d'], 'folder:f2': ['e', 'a'], ungrouped: ['x'], favorites: ['a', 'x'] }
    expect(useGroupsStore.getState().noteOrder).toEqual(expected)
    expect(writes).toEqual([expected])
  })

  it('deleteFolder drops folder:<id> only', async () => {
    await useGroupsStore.getState().deleteFolder('f2')
    const { ['folder:f2']: _, ...expected } = ORDER
    expect(useGroupsStore.getState().noteOrder).toEqual(expected)
    expect(writes).toEqual([expected])
  })

  it('deleteFolder with no saved order writes no note-order.json', async () => {
    useGroupsStore.setState({ noteOrder: { ungrouped: ['x'] } })
    await useGroupsStore.getState().deleteFolder('f1')
    expect(writes).toEqual([])
  })

  it('deleting a note drops its id from every context', async () => {
    await useNotesStore.getState().deleteNote('a')
    await Promise.resolve()
    const expected = {
      'group:g1': ['b'], 'folder:f1': ['c'], 'group:g2': ['d'], 'folder:f2': ['e'],
      ungrouped: ['x'], favorites: ['x'],
    }
    expect(useGroupsStore.getState().noteOrder).toEqual(expected)
    expect(writes).toEqual([expected])
  })
})
