// @vitest-environment happy-dom
// A save of a plain note built from a store copy that predates a write of ANOTHER process
// to the same files (QA: "el CLI escribe en la sección que estoy tecleando y su cambio se
// pierde"): `noteflow add … --section X`, or an agent's `task finish`, landing between the
// keystroke and the debounced save — before the watcher has told the window. The save used
// to rewrite the section file (and note.md) blind. Now it is conditional on every file it
// writes or deletes still holding the text the store copy has; when main refuses it, the
// edit is rebased on the disk version (lib/encryptedSession rebaseNotePatch) and written
// again. `window.noteflow` is a fake with one note folder on "disk"; main's check is the
// real one (electron/notesWatchFilter changedExpectedFiles).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { BUSY_SAVE_RETRY_MS, NOTE_WRITE_TRIES, noteWriteBackoffMs, setWindowRole, settleNoteWrites, useNotesStore } from '../../src/stores/notesStore'
import { createContentSync, needsSave, recordSave, resolveExternalContent } from '../../src/lib/externalContentSync'
import { NOTE_MD, noteDirname, parseNoteFolder, serializeNoteFolder } from '../../src/lib/noteUtils'
import { decryptSections, encryptSections } from '../../src/lib/cryptoUtils'
import { hasPendingEdits } from '../../src/lib/pendingEdits'
import { setSectionNormalizer } from '../../src/lib/contentMerge'
import { changedExpectedFiles } from '../../electron/notesWatchFilter'
import type { Note, NoteSection, NoteWritePayload } from '../../src/types'

const NOTES_DIR = '/home/me/noteflow-notes'
const T0 = '2026-11-01T10:00:00.000Z'
const DIR = noteDirname('n1', 'Inbox')
const FILE_PATH = `${NOTES_DIR}/${DIR}`

/** The note folder on "disk": file name → content. */
let disk: Record<string, string>
let writes: NoteWritePayload[]
/** Runs right before main's check of each conditional write (the CLI landing right then). */
let beforeConditionalWrite: (() => void) | null
/** How many of the next readNoteDir calls fail (a read caught mid atomic rename). */
let failingReads: number

function installBridge() {
  const known: Record<string, (...args: unknown[]) => unknown> = {
    writeNote: async (raw) => {
      const payload = raw as NoteWritePayload
      writes.push(payload)
      if (payload.expectFiles !== undefined) {
        beforeConditionalWrite?.()
        // Main's check (applyNoteWrite).
        if (changedExpectedFiles(payload.expectFiles, (f) => disk[f] ?? null).length > 0) {
          return { ok: false, error: 'note-changed', changed: true, ...(disk[NOTE_MD] === undefined ? { gone: true } : {}) }
        }
      }
      disk = { ...disk, ...payload.files }
      for (const f of payload.deleteFiles) delete disk[f]
      return { ok: true }
    },
    readNoteDir: async (dir) => (failingReads-- > 0 || disk[NOTE_MD] === undefined ? null : dir === DIR
      ? { dir: DIR, path: FILE_PATH, noteMd: disk[NOTE_MD], sections: Object.entries(disk).filter(([f]) => f !== NOTE_MD).map(([file, content]) => ({ file, content })) }
      : null),
    recordActivityEdit: () => undefined,
    scheduleAlarms: () => undefined,
  }
  ;(window as unknown as { noteflow: unknown }).noteflow = new Proxy({}, {
    get: (_target, name: string) => (...args: unknown[]) => {
      if (known[name]) return known[name](...args)
      throw new Error(`unexpected window.noteflow.${name}()`)
    },
  })
}

const BASE_SECTIONS: NoteSection[] = [
  { id: 'a', name: 'Today', content: 'one\ntwo\nthree' },
  { id: 'b', name: 'Later', content: 'rice' },
]

function noteWith(sections: NoteSection[], meta: Partial<Note> = {}): Omit<Note, 'raw' | 'filePath'> & { filePath: string } {
  return { id: 'n1', title: 'Inbox', tags: [], created: T0, updated: T0, archived: false, favorited: false, sections, filePath: FILE_PATH, ...meta }
}

/** Disk files of `sections` (what the CLI's writeNoteFolder leaves: note.md + every section file). */
function folderFiles(sections: NoteSection[], meta: Partial<Note> = {}): Record<string, string> {
  return serializeNoteFolder(noteWith(sections, meta)).files
}

function onDisk(): Note {
  return parseNoteFolder(disk[NOTE_MD], disk, FILE_PATH)
}

/** What `noteflow add` does: re-reads the folder, changes a section, writes it all back (with a stamp of its own). */
function cliEdit(fn: (sections: NoteSection[]) => NoteSection[], meta: Partial<Note> = {}) {
  const n = onDisk()
  disk = folderFiles(fn(n.sections).map((s) => ({ ...s, updated: '2026-11-22T18:00:00.000Z' })), { title: n.title, ...meta })
}

const state = () => useNotesStore.getState()
const contents = (n: Note) => Object.fromEntries(n.sections.map((s) => [s.id, s.content]))

/** Note open in the store as loaded from disk; `cli` then changes the disk (the store isn't told yet). */
function setup(cli?: () => void, sections = BASE_SECTIONS) {
  disk = folderFiles(sections)
  useNotesStore.setState({ notes: [onDisk()] })
  cli?.()
}

beforeEach(() => {
  writes = []
  beforeConditionalWrite = null
  failingReads = 0
  installBridge()
  setWindowRole('main')
  useNotesStore.setState({ notes: [], openPanes: [], activePaneId: null, activeNoteId: null, sessionPasswords: {} })
})

afterEach(() => {
  useNotesStore.setState({ notes: [], openPanes: [], activePaneId: null, activeNoteId: null, sessionPasswords: {} })
})

describe('notesStore — plain-note save over a CLI write the store has not loaded', () => {
  it('nothing changed on disk: one conditional write, expecting what the store copy read', async () => {
    setup()
    const before = disk
    await state().updateSection('n1', 'a', { content: 'one\ntwo\nthree\nfour' })
    expect(writes).toHaveLength(1)
    expect(writes[0].expectFiles).toEqual({ [NOTE_MD]: before[NOTE_MD], 'a.md': 'one\ntwo\nthree' })
    expect(writes[0].expectNoteMd).toBeUndefined()
    expect(contents(onDisk())).toEqual({ a: 'one\ntwo\nthree\nfour', b: 'rice' })
  })

  it('the CLI added a line to the section being typed in: both kept, once', async () => {
    setup(() => cliEdit((ss) => ss.map((s) => (s.id === 'a' ? { ...s, content: `${s.content}\n- cli X` } : s))))
    await state().updateSection('n1', 'a', { content: 'one\ntwo!\nthree' })

    expect(writes).toHaveLength(2) // refused, then the rebase
    expect(contents(onDisk()).a).toBe('one\ntwo!\nthree\n- cli X')
    expect(contents(state().notes[0]).a).toBe('one\ntwo!\nthree\n- cli X')
  })

  it('the CLI wrote another section: its change stays on disk and reaches the store', async () => {
    setup(() => cliEdit((ss) => ss.map((s) => (s.id === 'b' ? { ...s, content: 'rice\n- [x] done 🤖t1:done' } : s))))
    await state().updateSection('n1', 'a', { content: 'mine' })
    expect(contents(onDisk())).toEqual({ a: 'mine', b: 'rice\n- [x] done 🤖t1:done' })
    expect(contents(state().notes[0])).toEqual({ a: 'mine', b: 'rice\n- [x] done 🤖t1:done' })
  })

  it('a section the CLI created stays listed in note.md (our note.md is not written over it)', async () => {
    setup(() => cliEdit((ss) => [...ss, { id: 'c', name: 'Agent', content: 'report' }]))
    await state().updateSection('n1', 'a', { content: 'mine' })
    const written = onDisk()
    expect(written.sections.map((s) => s.id)).toEqual(['a', 'b', 'c'])
    expect(contents(written)).toEqual({ a: 'mine', b: 'rice', c: 'report' })
  })

  it('the store already loaded the CLI write (the editor merged it): written at once, the line not repeated', async () => {
    setup(() => cliEdit((ss) => ss.map((s) => (s.id === 'a' ? { ...s, content: `${s.content}\n- cli X` } : s))))
    await state().syncNote(FILE_PATH)
    await state().updateSection('n1', 'a', { content: 'one\ntwo\nthree\n- cli X\ntyped' })
    expect(writes).toHaveLength(1)
    expect(contents(onDisk()).a).toBe('one\ntwo\nthree\n- cli X\ntyped')
  })

  it('the refused save already carried the CLI line: not repeated', async () => {
    setup(() => cliEdit((ss) => ss.map((s) => (s.id === 'a' ? { ...s, content: `${s.content}\n- cli X` } : s))))
    await state().updateSection('n1', 'a', { content: 'one\ntwo\nthree\n- cli X\ntyped' })
    expect(contents(onDisk()).a).toBe('one\ntwo\nthree\n- cli X\ntyped')
  })

  it('end to end with the editor, CLI write before the debounced save (both appended at the end): no line repeated', async () => {
    const S0 = 'l1\nl2'
    const S1 = 'l1\nl2\n\ntyped'
    setup(() => cliEdit((ss) => ss.map((s) => ({ ...s, content: `${s.content}\n- cli X` }))), [{ id: 'a', name: 'Today', content: S0 }])
    const editor = createContentSync(S0)
    recordSave(editor, S1, S0)
    await state().updateSection('n1', 'a', { content: S1 })

    const stored = contents(state().notes[0]).a
    expect(stored).toBe('l1\nl2\n- cli X\n\ntyped') // the engine's order of two insertions, the same on every device
    expect(resolveExternalContent(editor, { incoming: stored, current: S1, pending: false }))
      .toEqual({ kind: 'merge', merged: stored, conflict: false })
  })

  it('the CLI line typed identically here too: merged as one line', async () => {
    setup(() => cliEdit((ss) => ss.map((s) => (s.id === 'a' ? { ...s, content: `${s.content}\n- cli X` } : s))))
    await state().updateSection('n1', 'a', { content: 'one\ntwo\nthree\n- cli X' })
    expect(contents(onDisk()).a).toBe('one\ntwo\nthree\n- cli X')
  })

  it('a metadata-only edit (favorite) keeps the CLI content', async () => {
    setup(() => cliEdit((ss) => ss.map((s) => (s.id === 'b' ? { ...s, content: 'beans' } : s))))
    await state().updateNote('n1', { favorited: true })
    const written = onDisk()
    expect(written.favorited).toBe(true)
    expect(contents(written).b).toBe('beans')
  })

  it('refused over and over: never written unconditionally; it lands as soon as it is let in', async () => {
    setup()
    let runs = 0
    beforeConditionalWrite = () => {
      if (++runs > 8) return
      cliEdit((ss) => ss.map((s) => (s.id === 'b' ? { ...s, content: `cli ${runs}` } : s)), { title: `Remote ${runs}` })
    }
    await state().updateSection('n1', 'a', { content: 'mine' })
    expect(NOTE_WRITE_TRIES).toBeGreaterThan(9)
    expect(noteWriteBackoffMs(2)).toBeGreaterThan(noteWriteBackoffMs(1))
    expect(writes).toHaveLength(9)
    expect(writes.every((w) => w.expectFiles !== undefined)).toBe(true)
    expect(contents(onDisk())).toEqual({ a: 'mine', b: 'cli 8' })
    expect(onDisk().title).toBe('Remote 8')
  })

  it('every try refused: nothing written, and an editor\'s save goes again later on its own', async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      setup()
      let runs = 0
      beforeConditionalWrite = () => { runs++; cliEdit((ss) => ss.map((s) => (s.id === 'b' ? { ...s, content: `cli ${runs}` } : s))) }
      const editor = createContentSync('one\ntwo\nthree')
      const content = 'one\ntwo!\nthree'
      const done = state().updateSection('n1', 'a', { content }, recordSave(editor, content, 'one\ntwo\nthree'))
      await vi.advanceTimersByTimeAsync(23_000)
      await done
      expect(writes).toHaveLength(NOTE_WRITE_TRIES)
      expect(writes.every((w) => w.expectFiles !== undefined)).toBe(true)
      expect(contents(onDisk())).toEqual({ a: 'one\ntwo\nthree', b: `cli ${NOTE_WRITE_TRIES}` })
      expect(needsSave(editor, content, 'one\ntwo\nthree')).toBe(true) // unsaved again
      expect(hasPendingEdits('n1')).toBe(true) // a window closing now would flush it

      beforeConditionalWrite = null
      await vi.advanceTimersByTimeAsync(BUSY_SAVE_RETRY_MS + 1000)
      expect(contents(onDisk())).toEqual({ a: content, b: `cli ${NOTE_WRITE_TRIES}` })
      expect(hasPendingEdits('n1')).toBe(false)
    } finally {
      warn.mockRestore()
      vi.useRealTimers()
    }
  })

  it('…unless the editor has saved a newer text since', async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      setup()
      let runs = 0
      beforeConditionalWrite = () => { runs++; cliEdit((ss) => ss.map((s) => (s.id === 'b' ? { ...s, content: `cli ${runs}` } : s))) }
      const editor = createContentSync('one\ntwo\nthree')
      void state().updateSection('n1', 'a', { content: 'one\ntwo a\nthree' }, recordSave(editor, 'one\ntwo a\nthree', 'one\ntwo\nthree'))
      await vi.advanceTimersByTimeAsync(23_000)
      beforeConditionalWrite = null
      void state().updateSection('n1', 'a', { content: 'one\ntwo b\nthree' }, recordSave(editor, 'one\ntwo b\nthree', 'one\ntwo\nthree'))
      await vi.advanceTimersByTimeAsync(BUSY_SAVE_RETRY_MS * 2)
      expect(contents(onDisk()).a).toBe('one\ntwo b\nthree')
    } finally {
      warn.mockRestore()
      vi.useRealTimers()
    }
  })

  it('updateNote on a busy note: no rejection, the change lands later — without undoing a newer one', async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      setup()
      let runs = 0
      beforeConditionalWrite = () => { runs++; cliEdit((ss) => ss.map((s) => (s.id === 'b' ? { ...s, content: `cli ${runs}` } : s))) }
      const first = state().updateNote('n1', { title: 'Old title', favorited: true })
      const second = state().mutateSections('n1', (ss) => [...ss, { id: 'c', name: 'New', content: 'here' }])
      await vi.advanceTimersByTimeAsync(22_000)
      expect(onDisk()).toMatchObject({ title: 'Inbox', favorited: false })
      const third = state().updateNote('n1', { title: 'New title' })
      beforeConditionalWrite = null
      await vi.advanceTimersByTimeAsync(40_000)
      await Promise.all([first, second, third])
      expect(onDisk()).toMatchObject({ title: 'New title', favorited: true })
      expect(contents(onDisk())).toMatchObject({ a: 'one\ntwo\nthree', c: 'here' })
      expect(writes.every((w) => w.expectFiles !== undefined)).toBe(true)
      expect(hasPendingEdits('n1')).toBe(false)
    } finally {
      warn.mockRestore()
      vi.useRealTimers()
    }
  })

  it('a change waiting its turn again is written when the window closes (settleNoteWrites)', async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      setup()
      let runs = 0
      beforeConditionalWrite = () => { runs++; cliEdit((ss) => ss.map((s) => (s.id === 'b' ? { ...s, content: `cli ${runs}` } : s))) }
      const done = state().updateNote('n1', { favorited: true })
      await vi.advanceTimersByTimeAsync(22_000)
      expect(hasPendingEdits('n1')).toBe(true)
      beforeConditionalWrite = null
      let settled = false
      void settleNoteWrites('n1').then(() => { settled = true })
      await vi.advanceTimersByTimeAsync(200) // well before the 5 s of the next round
      await done
      expect(settled).toBe(true)
      expect(onDisk().favorited).toBe(true)
    } finally {
      warn.mockRestore()
      vi.useRealTimers()
    }
  })

  it('a section deleted elsewhere stays deleted when the late save changed nothing (its own Markdown aside)', async () => {
    setSectionNormalizer((md) => md.replace(/^\* /gm, '- '))
    setup(() => cliEdit((ss) => ss.filter((s) => s.id !== 'b')))
    await state().syncNote(FILE_PATH)
    const save = { ...recordSave(createContentSync('* rice'), '- rice', '* rice'), section: { ...BASE_SECTIONS[1], content: '* rice' } }
    await state().updateSection('n1', 'b', { content: '- rice' }, save)
    setSectionNormalizer((md) => md)
    expect(Object.keys(contents(onDisk()))).toEqual(['a'])
  })

  it('the re-read fails for an instant (atomic rename of the CLI): counted as a try, re-read later, never written blind', async () => {
    setup(() => cliEdit((ss) => ss.map((s) => (s.id === 'a' ? { ...s, content: `${s.content}\n- cli X` } : s))))
    failingReads = 2
    await state().updateSection('n1', 'a', { content: 'one\ntwo!\nthree' })

    expect(writes.every((w) => w.expectFiles !== undefined)).toBe(true)
    expect(writes).toHaveLength(4) // refused, refused (read failed), refused (read failed) → rebased, written
    expect(contents(onDisk()).a).toBe('one\ntwo!\nthree\n- cli X')
  })

  it('the note folder deleted meanwhile (main says gone): the edit recreates it whole, if it is still absent', async () => {
    setup(() => { disk = {} })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await state().updateSection('n1', 'a', { content: 'mine' })
    warn.mockRestore()

    expect(writes).toHaveLength(2)
    expect(writes[1].expectFiles).toEqual({ [NOTE_MD]: '' })
    expect(contents(onDisk())).toEqual({ a: 'mine', b: 'rice' })
  })

  it('encrypted on disk meanwhile: no plaintext written over it, the store re-syncs', async () => {
    setup()
    const encryption = await encryptSections(BASE_SECTIONS, 'pw', { iterations: 100_000 })
    disk = { [NOTE_MD]: serializeNoteFolder({ ...noteWith([]), encryption }).files[NOTE_MD] }
    const encryptedMd = disk[NOTE_MD]
    await state().updateSection('n1', 'a', { content: 'mine' })

    expect(writes).toHaveLength(1)
    expect(disk).toEqual({ [NOTE_MD]: encryptedMd })
    await vi.waitFor(() => expect(state().notes[0].encryption).toBeDefined())
  })

  it('CRLF / BOM on disk (an external editor) is not a change: written at once', async () => {
    setup()
    disk = { ...disk, 'a.md': '﻿one\r\ntwo\r\nthree' }
    await state().updateSection('n1', 'a', { content: 'one\ntwo\nthree\nfour' })
    expect(writes).toHaveLength(1)
  })

  it('a section deleted here that the CLI already removed: the delete goes through', async () => {
    setup(() => cliEdit((ss) => ss.filter((s) => s.id !== 'b')))
    await state().mutateSections('n1', (ss) => ss.filter((s) => s.id !== 'b'))
    expect(onDisk().sections.map((s) => s.id)).toEqual(['a'])
    expect(disk['b.md']).toBeUndefined()
  })

  it('end to end with the editor (the 700 ms CLI race): the rebased save comes back with the CLI line and the keys typed since, none repeated', async () => {
    const S0 = 'l1\nab\nl3'
    const S1 = 'l1\nabc\nl3'
    const S2 = 'l1\nabcd\nl3'
    setup(() => cliEdit((ss) => ss.map((s) => ({ ...s, content: `${s.content}\n- cli X` }))), [{ id: 'a', name: 'Today', content: S0 }])
    // The editor hands S1 to the store (refused, then rebased); the user keeps typing: S2 pending.
    const editor = createContentSync(S0)
    recordSave(editor, S1, S0)
    await state().updateSection('n1', 'a', { content: S1 })

    const stored = contents(state().notes[0]).a
    expect(stored).toBe('l1\nabc\nl3\n- cli X')
    expect(resolveExternalContent(editor, { incoming: stored, current: S2, pending: true }))
      .toEqual({ kind: 'merge', merged: 'l1\nabcd\nl3\n- cli X', conflict: false })
    expect(editor.outbox).toEqual([])
  })

  it('a save queued while the store takes a CLI write in: merged with it, never written over it', async () => {
    setup()
    const editor = createContentSync('one\ntwo\nthree')
    const content = 'one\ntwo!\nthree'
    // The note's queue is busy; the CLI's write reaches the store before this save runs.
    const save = recordSave(editor, content, 'one\ntwo\nthree')
    const busy = state().mutateSections('n1', () => null)
    cliEdit((ss) => ss.map((s) => (s.id === 'a' ? { ...s, content: `${s.content}\n- [ ] cli 🤖k3f9a:queued` } : s)))
    const pending = state().syncNote(FILE_PATH)
    await pending
    await busy
    await state().updateSection('n1', 'a', { content }, save)
    expect(contents(onDisk()).a).toBe('one\ntwo!\nthree\n- [ ] cli 🤖k3f9a:queued')
    expect(writes).toHaveLength(1)
    expect(editor).toEqual({ base: content, outbox: [], expected: [] }) // landed
  })

  it('a save without history (a restored version) is written as it is', async () => {
    setup(() => cliEdit((ss) => ss.map((s) => (s.id === 'a' ? { ...s, content: 'cli' } : s))))
    await state().syncNote(FILE_PATH)
    await state().updateSection('n1', 'a', { content: 'restored' })
    expect(contents(onDisk()).a).toBe('restored')
  })

  it('the store changed while the write was in flight: it never goes back to the older copy', async () => {
    setup()
    const seen: string[] = []
    const off = useNotesStore.subscribe((s) => { if (s.notes[0]) seen.push(contents(s.notes[0]).b) })
    beforeConditionalWrite = () => {
      beforeConditionalWrite = null
      // Another window's write of section b lands in the store while ours is on its way.
      useNotesStore.setState({ notes: [{ ...state().notes[0], sections: [BASE_SECTIONS[0], { ...BASE_SECTIONS[1], content: 'beans' }] }] })
      disk = { ...disk, 'b.md': 'beans' }
    }
    await state().updateSection('n1', 'a', { content: 'mine' })
    off()
    expect(seen.slice(seen.indexOf('beans'))).not.toContain('rice')
    expect(contents(state().notes[0])).toEqual({ a: 'mine', b: 'beans' })
    expect(contents(onDisk())).toEqual({ a: 'mine', b: 'beans' })
  })

  it('encrypting over a CLI write the store has not loaded: it goes into the ciphertext', async () => {
    setup(() => cliEdit((ss) => [...ss.map((s) => (s.id === 'a' ? { ...s, content: `${s.content}\n- cli X` } : s)), { id: 'c', name: 'Agent', content: 'report' }]))
    await state().encryptNote('n1', 'pw', { iterations: 100_000 })
    const note = onDisk()
    expect(note.encryption).toBeDefined()
    expect(Object.keys(disk)).toEqual([NOTE_MD])
    const inside = await decryptSections(note.encryption!, 'pw')
    expect(Object.fromEntries(inside.map((s) => [s.id, s.content]))).toEqual({ a: 'one\ntwo\nthree\n- cli X', b: 'rice', c: 'report' })
  })

  it('a note no editor holds: whatever lands on its files, the app writes nothing', async () => {
    setup()
    for (const state_ of ['queued', 'running', 'review']) {
      cliEdit((ss) => ss.map((s) => (s.id === 'a' ? { ...s, content: `- [ ] one 🤖k3f9a:${state_}` } : s)))
      await state().syncNote(FILE_PATH)
    }
    expect(contents(state().notes[0]).a).toContain('review')
    // A change of its metadata carries note.md alone, never a section's text.
    await state().updateNote('n1', { favorited: true })
    expect(writes.map((w) => Object.keys(w.files))).toEqual([[NOTE_MD]])
  })

  it('a section in text mode: a queued save is merged as typed, never put in the Markdown editor\'s form', async () => {
    setSectionNormalizer((md) => md.replace(/^\* /gm, '- '))
    for (const isRawMode of [true, false]) {
      const sections = [{ id: 'a', name: 'Today', content: '* one\n* two', ...(isRawMode ? { isRawMode } : {}) }]
      setup(undefined, sections)
      const editor = createContentSync('* one\n* two')
      // (In the editor's form: what a Markdown-mode editor saves.)
      const content = '- one\n- two\n\ntyped'
      const save = recordSave(editor, content, '* one\n* two')
      cliEdit((ss) => ss.map((s) => ({ ...s, content: '* zero\n* one\n* two' })))
      await state().syncNote(FILE_PATH)
      await state().updateSection('n1', 'a', { content }, save)
      expect(contents(onDisk()).a).toBe(`${isRawMode ? '*' : '-'} zero\n- one\n- two\n\ntyped`)
    }
    setSectionNormalizer((md) => md)
  })

  it.each(['the store knows', 'the store does not yet'])('a section deleted elsewhere with an edit on its way comes back (%s)', async (how) => {
    setup(() => cliEdit((ss) => ss.filter((s) => s.id !== 'b')))
    if (how === 'the store knows') await state().syncNote(FILE_PATH)
    const editor = createContentSync('rice')
    const save = { ...recordSave(editor, 'rice, brown', 'rice'), section: { ...BASE_SECTIONS[1], aiHidden: true } }
    await state().updateSection('n1', 'b', { content: 'rice, brown' }, save)
    expect(contents(onDisk())).toEqual({ a: 'one\ntwo\nthree', b: 'rice, brown' })
    expect(onDisk().sections.find((s) => s.id === 'b')).toMatchObject({ name: 'Later' })
  })

  it('a section deleted HERE stays deleted; undeleted and deleted elsewhere, it comes back again', async () => {
    setup()
    const late = async (content: string) =>
      state().updateSection('n1', 'b', { content }, { ...recordSave(createContentSync('rice'), content, 'rice'), section: BASE_SECTIONS[1] })
    await state().mutateSections('n1', (ss) => ss.filter((s) => s.id !== 'b'))
    await late('too late')
    expect(Object.keys(contents(onDisk()))).toEqual(['a'])
    await state().mutateSections('n1', (ss) => [...ss, BASE_SECTIONS[1]]) // undo
    cliEdit((ss) => ss.filter((s) => s.id !== 'b'))
    await state().syncNote(FILE_PATH)
    await late('in time')
    expect(contents(onDisk()).b).toBe('in time')
  })

  it.each([
    ['archiveNote', () => state().archiveNote('n1'), { archived: true }],
    ['setNoteExpiry', () => state().setNoteExpiry('n1', 5), {}],
    ['makeNotePermanent', () => state().makeNotePermanent('n1'), {}],
  ] as const)('%s over a section the CLI just created: it stays listed', async (name, run, expected) => {
    disk = folderFiles(BASE_SECTIONS, { expiresAt: '2026-12-01T00:00:00.000Z' })
    useNotesStore.setState({ notes: [onDisk()] })
    const n = onDisk()
    disk = folderFiles([...n.sections, { id: 'c', name: 'Agent', content: 'report' }], { title: 'Renamed', expiresAt: n.expiresAt })
    await run()
    const written = onDisk()
    expect(written.sections.map((s) => s.id)).toEqual(['a', 'b', 'c'])
    expect(written).toMatchObject({ title: 'Renamed', ...expected })
    if (name === 'makeNotePermanent') expect(written.expiresAt).toBeUndefined()
    if (name === 'setNoteExpiry') expect(written.expiresAt).not.toBe(n.expiresAt)
    expect(state().notes[0].sections.map((s) => s.id)).toEqual(['a', 'b', 'c'])
    expect(writes.every((w) => w.expectFiles !== undefined)).toBe(true)
  })
})

describe('two windows writing one note, 250 ms a write', () => {
  it('both sections\' and both lines\' text survive, with no unconditional write', async () => {
    vi.useFakeTimers()
    try {
      setup()
      const inDisk = disk
      // Two stores: each window has its own, over the same disk and main.
      vi.resetModules()
      const one = await import('../../src/stores/notesStore')
      vi.resetModules()
      const two = await import('../../src/stores/notesStore')
      const write = window.noteflow.writeNote
      const bridge = window as unknown as { noteflow: unknown }
      const base = bridge.noteflow as Record<string, unknown>
      bridge.noteflow = new Proxy({}, { get: (_t, name: string) => (name === 'writeNote'
        ? async (payload: NoteWritePayload) => {
            await new Promise((r) => setTimeout(r, 250))
            const res = await write(payload)
            if (res.ok) setTimeout(() => { for (const w of [one, two]) void w.useNotesStore.getState().syncNote(FILE_PATH) }, 5)
            return res
          }
        : base[name]) })
      disk = inDisk
      const start = 'first paragraph\n\nsecond paragraph'
      disk = folderFiles([{ id: 'a', name: 'Today', content: start }])
      for (const w of [one, two]) w.useNotesStore.setState({ notes: [onDisk()] })
      const texts = ['', '']
      const sync = [one, two].map(() => createContentSync(start))
      for (let i = 0; i < 12; i++) {
        for (const k of [0, 1] as const) {
          const w = [one, two][k]
          texts[k] += String.fromCharCode(97 + i)
          const stored = w.useNotesStore.getState().notes[0].sections[0].content
          const shown = resolveExternalContent(sync[k], { incoming: stored, current: stored, pending: false })
          void shown
          const word = k === 0 ? 'first' : 'second'
          const content = stored.replace(new RegExp(`${word} paragraph\\w*`), `${word} paragraph${texts[k]}`)
          void w.useNotesStore.getState().updateSection('n1', 'a', { content }, recordSave(sync[k], content, stored))
        }
        await vi.advanceTimersByTimeAsync(i % 3 === 0 ? 60 : 400)
      }
      await vi.advanceTimersByTimeAsync(60_000)
      expect(contents(onDisk()).a).toBe(`first paragraph${texts[0]}\n\nsecond paragraph${texts[1]}`)
      expect(writes.every((w) => w.expectFiles !== undefined)).toBe(true)
    } finally {
      vi.useRealTimers()
      vi.resetModules()
    }
  }, 30_000)
})
