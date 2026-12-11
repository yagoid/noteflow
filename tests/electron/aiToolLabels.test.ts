// The chat agent's tools label their activity rows and confirmation card in the app language
// (`ctx.lang`, electron/i18n.ts → chatTools), while what goes back to the model stays in English.
import { describe, it, expect, afterEach } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { describeAction, describeTarget, executeTool, type ToolContext } from '../../electron/ai/llm/tools'
import { serializeNoteFolder, type DiskNote } from '../../electron/noteFormat'
import type { Lang } from '../../electron/i18n'

const T0 = '2026-11-01T00:00:00.000Z'
const tmpDirs: string[] = []
afterEach(() => { for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }) })

function context(lang?: Lang): ToolContext {
  const notesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-tool-labels-'))
  tmpDirs.push(notesDir)
  const note: DiskNote = { id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0, sections: [{ id: 'sa', name: 'Alpha', content: 'one' }] }
  fs.mkdirSync(path.join(notesDir, 'plan-abc12345'))
  for (const [name, content] of Object.entries(serializeNoteFolder(note).files)) {
    fs.writeFileSync(path.join(notesDir, 'plan-abc12345', name), content)
  }
  return {
    notesDir,
    writeNote: () => {},
    deleteNoteDir: () => {},
    readGroups: () => [],
    writeGroups: () => {},
    readFolders: () => [],
    writeFolders: () => {},
    ...(lang ? { lang } : {}),
  }
}

describe('agent tool labels', () => {
  it('summarises in Spanish, with the plural, and keeps the model text in English', async () => {
    const res = await executeTool('list_notes', {}, context('es'))
    expect(res.summary).toBe('1 nota listada')
    expect(res.content).toContain('- Plan [id=abc12345]')
    expect((await executeTool('get_note', { note_id: 'abc12345' }, context('es'))).summary).toBe('Leída «Plan»')
  })

  it('stays in English by default', async () => {
    expect((await executeTool('list_notes', {}, context())).summary).toBe('Listed 1 note')
    expect((await executeTool('list_groups', {}, context())).summary).toBe('Listed 0 groups')
  })

  it('a failure shows a short localized label; the model gets the self-correcting English error', async () => {
    const res = await executeTool('get_note', { note_id: 'nope' }, context('es'))
    expect(res.isError).toBe(true)
    expect(res.summary).toBe('Nota no encontrada')
    expect(res.content).toContain('No note with id "nope"')
  })

  it('the running label and the confirmation target follow the language too', () => {
    const ctx = context('es')
    expect(describeAction('get_note', { note_id: 'abc12345' }, ctx)).toBe('Leyendo «Plan»…')
    expect(describeAction('search_notes', {}, ctx)).toBe('Buscando notas…')
    expect(describeTarget('delete_section', { note_id: 'abc12345', section_id: 'sa' }, ctx)).toBe('la sección «Alpha» de la nota «Plan»')
  })
})
