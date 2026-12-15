// What importing a NoteFlow export does with each of its notes: shared by the import dialog
// (ExportImportModal) and by a .noteflow opened from the OS (LinkedNotesHost).
import { nanoid } from 'nanoid'
import type { ImportPreviewEntry, ImportWriteEntry, Note, NoteflowExportEntry, NoteflowExportFile } from '../types'
import { NOTE_MD, noteDirname, normalizeNewlines, parseNoteFolder, pathBasename, sectionFilename, serializeNoteFolder } from './noteUtils'

/** Parses a v2 folder bundle into an in-memory Note (for preview / keep-both). */
function parseBundle(files: Record<string, string>): Note {
  const sections = Object.fromEntries(Object.entries(files).filter(([f]) => f !== NOTE_MD))
  return parseNoteFolder(files[NOTE_MD] ?? '', sections, '')
}

/** The notes of an export against the ones already here: the conflicting ones start as "skip". */
export function previewImport(file: NoteflowExportFile, notes: readonly Note[]): ImportPreviewEntry[] {
  const existingIds = new Set(notes.map((n) => n.id))
  // Case-insensitive, like the disks of Windows and macOS: the same folder in another case is
  // the same folder there.
  const existingDirs = new Set(notes.map((n) => pathBasename(n.filePath).toLowerCase()))
  return file.notes.map((entry) => {
    const parsed = parseBundle(entry.files)
    const conflict: ImportPreviewEntry['conflict'] =
      existingIds.has(parsed.id) ? 'id' : existingDirs.has(entry.dir.toLowerCase()) ? 'dir' : 'none'
    // Two entries of the file for the same note: the second one is a conflict too.
    existingIds.add(parsed.id)
    existingDirs.add(entry.dir.toLowerCase())
    return {
      dir: entry.dir,
      files: entry.files,
      parsedTitle: parsed.title,
      parsedId: parsed.id,
      conflict,
      strategy: conflict === 'none' ? 'overwrite' : 'skip',
    }
  })
}

/** The folders to write for the previewed notes, each with its chosen strategy applied. */
export function entriesToWrite(entries: readonly ImportPreviewEntry[]): ImportWriteEntry[] {
  return entries
    .filter((e) => e.strategy !== 'skip')
    .map((e) => {
      if (e.strategy === 'keep-both') {
        const newId = nanoid(8)
        const parsed = parseBundle(e.files)
        const { files } = serializeNoteFolder({ ...parsed, id: newId })
        return { dir: noteDirname(newId, parsed.title), files }
      }
      // Only over a conflict that was shown; a folder nobody knew of is refused by main.
      return { dir: e.dir, files: e.files, ...(e.conflict !== 'none' ? { overwrite: true } : {}) }
    })
}

/** Whether the note here is the exported one, unchanged (nothing to import). */
function isSameNote(entry: NoteflowExportEntry, note: Note): boolean {
  if (note.linked || normalizeNewlines(note.raw) !== normalizeNewlines(entry.files[NOTE_MD] ?? '')) return false
  // Encrypted: its content is inside note.md (and its sections here may be decrypted ones).
  if (note.encryption) return true
  const sectionFiles = Object.keys(entry.files).filter((f) => f !== NOTE_MD)
  return sectionFiles.length === note.sections.length
    && note.sections.every((s) => normalizeNewlines(entry.files[sectionFilename(s.id)] ?? '') === normalizeNewlines(s.content))
}

export type SystemImportPlan =
  /** Everything is already here as exported: open this note. */
  | { kind: 'open'; noteId: string }
  /** One new note: nothing to decide, import it. */
  | { kind: 'import'; entry: NoteflowExportEntry }
  /** The import dialog decides. `noteId`: the file's only note, here but changed. */
  | { kind: 'ask'; noteId?: string }

/** What to do with an export the user opened from the OS (double click, "Open with"). */
export function planSystemImport(file: NoteflowExportFile, notes: readonly Note[]): SystemImportPlan {
  const entries = previewImport(file, notes)
  if (entries.length === 0) return { kind: 'ask' }
  const here = entries.map((e) => notes.find((n) => n.id === e.parsedId))
  if (entries.every((e, i) => here[i] && isSameNote(e, here[i]))) return { kind: 'open', noteId: entries[0].parsedId }
  if (entries.length > 1) return { kind: 'ask' }
  if (entries[0].conflict === 'none') return { kind: 'import', entry: entriesToWrite(entries)[0] }
  return { kind: 'ask', noteId: here[0]?.id }
}

/** The imported note once it is loaded: in its folder and with what was exported (not another note there). */
export function loadedImport(notes: readonly Note[], entry: NoteflowExportEntry): string | undefined {
  return notes.find((n) => pathBasename(n.filePath) === entry.dir && isSameNote(entry, n))?.id
}

/** The note loaded from that folder, if any. */
export function noteIdOfDir(notes: readonly Note[], dir: string): string | undefined {
  return notes.find((n) => !n.linked && pathBasename(n.filePath) === dir)?.id
}
