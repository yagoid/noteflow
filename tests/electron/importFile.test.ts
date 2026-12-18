// NoteFlow export files: what is read from one (electron/importFile.ts), for the manual import
// and for a .noteflow opened from the OS.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, it, expect } from 'vitest'
import { isNoteflowExportPath, parseNoteflowExport } from '../../electron/importFile'
import { writeImportedFolder } from '../../electron/importWrite'
import { parseNoteFolder } from '../../src/lib/noteUtils'

const note = { dir: 'a-abc12345', files: { 'note.md': '---\nid: abc12345\ntitle: A\n---\n', 's1.md': 'hello' } }
const exportOf = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ version: 2, exported: '2026-12-01T00:00:00.000Z', app: 'noteflow', notes: [note], ...over })

describe('isNoteflowExportPath', () => {
  it('only takes the .noteflow extension, in any case', () => {
    expect(isNoteflowExportPath('/x/My note.noteflow')).toBe(true)
    expect(isNoteflowExportPath('/x/A.NOTEFLOW')).toBe(true)
    for (const p of ['/x/a.md', '/x/a.txt', '/x/a.json', '/x/a.noteflow.md', '/x/.noteflow-format', '/x/noteflow']) {
      expect(isNoteflowExportPath(p)).toBe(false)
    }
  })
})

describe('parseNoteflowExport', () => {
  it('reads a v2 export as is', () => {
    expect(parseNoteflowExport(exportOf())).toEqual({
      ok: true,
      file: { version: 2, exported: '2026-12-01T00:00:00.000Z', app: 'noteflow', notes: [note] },
    })
  })

  it('converts a v1 export to folder bundles', () => {
    const content = '---\nid: old12345\ntitle: Old\ncreated: 2025-01-01T00:00:00.000Z\nupdated: 2025-01-02T00:00:00.000Z\n---\n\nbody text\n'
    const res = parseNoteflowExport(exportOf({ version: 1, notes: [{ filename: 'old-old12345.md', content }, { filename: 3 }] }))
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.file.version).toBe(2)
    expect(res.file.notes).toHaveLength(1)
    expect(res.file.notes[0].dir).toBe('old-old12345')
    expect(res.file.notes[0].files['note.md']).toContain('old12345')
    expect(Object.values(res.file.notes[0].files).join('\n')).toContain('body text')
  })

  it('refuses corrupt files, other JSON and newer versions', () => {
    for (const raw of ['', '{"version":2,"app":"notef', 'null', '[]', '{}', exportOf({ app: 'other' }), exportOf({ notes: {} }), exportOf({ version: 3 })]) {
      expect(parseNoteflowExport(raw).ok).toBe(false)
    }
  })

  it('leaves out entries that are not a note, and refuses a file with nothing else', () => {
    const bad = [null, 'x', {}, { dir: 'a' }, { dir: 'a', files: null }, { dir: 'a', files: { 's1.md': 'no note.md' } }, { dir: 'a', files: { 'note.md': 'x', 's1.md': 3 } }]
    const mixed = parseNoteflowExport(exportOf({ notes: [...bad, note] }))
    expect(mixed.ok && mixed.file.notes).toEqual([note])
    expect(parseNoteflowExport(exportOf({ notes: bad })).ok).toBe(false)
  })
})

describe('parseNoteflowExport: what reaches the disk', () => {
  const notesOf = (...notes: unknown[]) => {
    const res = parseNoteflowExport(exportOf({ notes }))
    return res.ok ? res.file.notes : null
  }

  it('gives the folder name that is written, so the conflict check compares the same one', () => {
    for (const dir of ['x/note-b', 'x\\note-b', '../note-b', 'note-b/', ' note-b', 'note-b ', 'note-b.', 'note-b. .']) {
      expect(notesOf({ ...note, dir })?.[0].dir, dir).toBe('note-b')
    }
    expect(notesOf({ ...note, dir: 'notas.2023' })?.[0].dir).toBe('notas.2023')
    for (const dir of ['', '.', '..', '/', '.git', 'note-b:x', 'a*', 'a\u0000', 'x'.repeat(161)]) {
      expect(notesOf({ ...note, dir }), dir).toBeNull()
    }
  })

  it('refuses a note whose files are the same file on disk, or not files of its folder', () => {
    for (const name of ['NOTE.MD', 'note.md ', 'S1.md', '../s2.md', 'a\\b.md', 'note.md:x.md', 's2.txt', 'agent.md', 'Agent.MD']) {
      expect(notesOf({ ...note, files: { ...note.files, [name]: 'x' } }), name).toBeNull()
    }
  })

  const withMeta = (yaml: string) => {
    const [entry] = notesOf({ dir: 'a', files: { 'note.md': `---\n${yaml}\n---\n`, 's1.md': 'x' } }) ?? []
    return entry && parseNoteFolder(entry.files['note.md'], { 's1.md': 'x' }, 'a')
  }

  it('repairs metadata the app could not show, keeping the rest', () => {
    const fixed = withMeta('id: 12345678\ntitle: A\ntags: [1, ok, null, {a: 1}]\ncreated: foo\nupdated: bar\nexpiresAt: never\nfavorited: true\nsections: [null, {id: s1, name: One, file: s1.md, updated: zzz}]')
    expect(fixed).toMatchObject({ id: '12345678', title: 'A', tags: ['1', 'ok'], created: '2026-12-01T00:00:00.000Z', updated: '2026-12-01T00:00:00.000Z', favorited: true })
    expect(fixed?.expiresAt).toBeUndefined()
    expect(fixed?.sections).toEqual([{ id: 's1', name: 'One', content: 'x', isRawMode: false }])
  })

  it('gives a note without id a fixed one, and refuses a note.md without readable metadata', () => {
    expect(withMeta('title: A')?.id).toMatch(/^\w{8}$/)
    expect(withMeta('id: [')).toBeUndefined()
    expect(withMeta('- 1')).toBeUndefined()
    expect(notesOf({ dir: 'a', files: { 'note.md': 'no frontmatter' } })).toBeNull()
  })

  it('drops an export date that is not a date', () => {
    for (const exported of ['foo', {}, 3, undefined]) {
      const res = parseNoteflowExport(exportOf({ exported }))
      expect(res.ok && res.file.exported).toBe('')
    }
  })
})

describe('writeImportedFolder', () => {
  let dir: string
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-import-')) })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })
  const write = (name: string, overwrite: boolean) => {
    const touched: string[] = []
    const ok = writeImportedFolder(dir, name, [['note.md', 'new']], { overwrite, onWrite: (p) => touched.push(p) })
    return { ok, touched }
  }
  const noteMd = () => fs.readFileSync(path.join(dir, 'note-b', 'note.md'), 'utf-8')

  it('creates a new folder', () => {
    expect(write('note-b', false)).toEqual({ ok: true, touched: ['note-b', 'note-b/note.md'] })
    expect(noteMd()).toBe('new')
  })

  it('never writes into a folder that is there, unless the user chose to', () => {
    fs.mkdirSync(path.join(dir, 'note-b'))
    fs.writeFileSync(path.join(dir, 'note-b', 'note.md'), 'mine')
    const spellings = process.platform === 'win32' ? ['note-b', 'NOTE-B'] : ['note-b']
    for (const name of spellings) expect(write(name, false)).toEqual({ ok: false, touched: [] })
    expect(() => write('note-b.', false)).toThrow()
    expect(noteMd()).toBe('mine')
    expect(fs.readdirSync(dir)).toEqual(['note-b'])
    expect(write('note-b', true).ok).toBe(true)
    expect(noteMd()).toBe('new')
  })

  it('leaves nothing behind when a file fails, but never removes a folder that was there', () => {
    const failing = (overwrite: boolean) => () =>
      writeImportedFolder(dir, 'note-b', [['note.md', 'new'], ['missing/s1.md', 'x']], { overwrite, onWrite: () => {} })
    expect(failing(false)).toThrow()
    expect(fs.readdirSync(dir)).toEqual([])
    expect(write('note-b', false).ok).toBe(true)
    expect(failing(true)).toThrow()
    expect(noteMd()).toBe('new')
  })
})
