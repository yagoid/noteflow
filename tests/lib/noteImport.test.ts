// What importing an export does with its notes (src/lib/noteImport.ts).
import { describe, it, expect } from 'vitest'
import { entriesToWrite, loadedImport, noteIdOfDir, planSystemImport, previewImport } from '../../src/lib/noteImport'
import { parseNoteFolder, serializeNoteFolder } from '../../src/lib/noteUtils'
import type { Note, NoteflowExportEntry, NoteflowExportFile } from '../../src/types'

const at = '2026-12-01T00:00:00.000Z'
const withFixedUpdated = (files: Record<string, string>) =>
  ({ ...files, 'note.md': files['note.md'].replace(/^updated: .*$/m, `updated: "${at}"`) })
const bundle = (id: string, content = `content of ${id}`): NoteflowExportEntry => ({
  dir: `note-${id}`,
  // `updated` is stamped on serialize: fixed, so two bundles of a note are the same.
  files: withFixedUpdated(serializeNoteFolder({
    id, title: `Note ${id}`, tags: [], created: at, updated: at,
    sections: [{ id: `s${id}`, name: 'Note', content, isRawMode: false }],
  }).files),
})
const fileOf = (...notes: NoteflowExportEntry[]): NoteflowExportFile => ({ version: 2, exported: at, app: 'noteflow', notes })
/** The note as loaded from disk after importing the bundle. */
const loaded = ({ dir, files }: NoteflowExportEntry): Note => {
  const { 'note.md': noteMd, ...sections } = files
  return parseNoteFolder(noteMd, sections, `C:\\notes\\${dir}`)
}
const ENCRYPTED: NoteflowExportEntry = {
  dir: 'secret-enc1',
  files: { 'note.md': `---\nid: enc1\ntitle: Secret\ncreated: '${at}'\nupdated: '${at}'\nencryption:\n  alg: aes-256-gcm+pbkdf2\n  salt: c2FsdA==\n  iv: aXY=\n  ciphertext: ZGF0YQ==\n---\n` },
}

describe('previewImport / entriesToWrite', () => {
  it('a new note is written verbatim; one that is here starts as skip', () => {
    const entries = previewImport(fileOf(bundle('a'), bundle('b')), [loaded(bundle('b'))])
    expect(entries.map((e) => [e.conflict, e.strategy])).toEqual([['none', 'overwrite'], ['id', 'skip']])
    expect(entriesToWrite(entries)).toEqual([bundle('a')])
  })

  it('the same folder under another id is a conflict, whatever its case', () => {
    const entry = { ...bundle('a'), dir: 'NOTE-B' }
    expect(previewImport(fileOf(entry), [loaded(bundle('b'))])[0].conflict).toBe('dir')
  })

  it('only a conflict the user chose to overwrite may replace a folder', () => {
    const entries = previewImport(fileOf(bundle('a'), bundle('b')), [loaded(bundle('b'))]).map((e) => ({ ...e, strategy: 'overwrite' as const }))
    expect(entriesToWrite(entries).map((e) => [e.dir, e.overwrite])).toEqual([['note-a', undefined], ['note-b', true]])
  })

  it('the same note twice in a file: the second one is a conflict', () => {
    expect(previewImport(fileOf(bundle('a'), bundle('a', 'other')), []).map((e) => e.conflict)).toEqual(['none', 'id'])
    expect(previewImport(fileOf(bundle('a'), { ...bundle('b'), dir: 'NOTE-a' }), []).map((e) => e.conflict)).toEqual(['none', 'dir'])
  })

  it('keep both writes a copy with its own id and folder', () => {
    const [entry] = previewImport(fileOf(bundle('a')), [loaded(bundle('a'))])
    const [copy] = entriesToWrite([{ ...entry, strategy: 'keep-both' }])
    expect(copy.dir).not.toBe('note-a')
    const note = loaded(copy)
    expect(note.id).not.toBe('a')
    expect(note.sections[0].content).toBe('content of a')
  })
})

describe('planSystemImport', () => {
  it('one new note is imported without asking', () => {
    expect(planSystemImport(fileOf(bundle('a')), [loaded(bundle('b'))])).toEqual({ kind: 'import', entry: bundle('a') })
  })

  it('opened again: the note that is already here is opened', () => {
    expect(planSystemImport(fileOf(bundle('a')), [loaded(bundle('a'))])).toEqual({ kind: 'open', noteId: 'a' })
    expect(planSystemImport(fileOf(bundle('a'), bundle('b')), [loaded(bundle('b')), loaded(bundle('a'))])).toEqual({ kind: 'open', noteId: 'a' })
  })

  it('opened again after editing the note: asks, over the note that is here', () => {
    expect(planSystemImport(fileOf(bundle('a')), [loaded(bundle('a', 'edited'))])).toEqual({ kind: 'ask', noteId: 'a' })
  })

  it('a folder conflict, several notes or an empty export ask', () => {
    expect(planSystemImport(fileOf({ ...bundle('a'), dir: 'note-b' }), [loaded(bundle('b'))])).toEqual({ kind: 'ask', noteId: undefined })
    expect(planSystemImport(fileOf(bundle('a'), bundle('b')), [])).toEqual({ kind: 'ask' })
    expect(planSystemImport(fileOf(), [])).toEqual({ kind: 'ask' })
  })

  it('an encrypted note comes in still encrypted, and unlocked here it is still the same note', () => {
    expect(planSystemImport(fileOf(ENCRYPTED), [])).toEqual({ kind: 'import', entry: ENCRYPTED })
    const unlocked: Note = { ...loaded(ENCRYPTED), sections: [{ id: 'x', name: 'Note', content: 'plain', isRawMode: false }] }
    expect(unlocked.encryption).toBeTruthy()
    expect(planSystemImport(fileOf(ENCRYPTED), [unlocked])).toEqual({ kind: 'open', noteId: 'enc1' })
  })
})

describe('loadedImport', () => {
  it('is the note as exported, not another one in that folder', () => {
    expect(loadedImport([loaded(bundle('a'))], bundle('a'))).toBe('a')
    expect(loadedImport([loaded(bundle('a', 'mine'))], bundle('a'))).toBeUndefined()
    expect(loadedImport([loaded({ ...bundle('b'), dir: 'note-a' })], bundle('a'))).toBeUndefined()
  })
})

describe('noteIdOfDir', () => {
  it('finds the note by its folder', () => {
    expect(noteIdOfDir([loaded(bundle('a')), loaded(bundle('b'))], 'note-b')).toBe('b')
    expect(noteIdOfDir([loaded(bundle('a'))], 'note-b')).toBeUndefined()
  })
})
