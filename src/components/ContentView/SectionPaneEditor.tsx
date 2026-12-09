import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties } from 'react'
import { Editor, type CaretScrollGap } from '../Editor/Editor'
import { useNotesStore } from '../../stores/notesStore'
import { useEditorSettingsStore, proseFontStack } from '../../stores/editorSettingsStore'
import { createDebouncedSave } from '../../lib/pendingEdits'
import {
  createContentSync, mapOffsetThroughChange, needsSave, recordSave, resetContentSync, resolveExternalContent,
  type SectionSave,
} from '../../lib/externalContentSync'
import { pendingForcedRestore } from '../../lib/sectionRestore'
import { rawContentFromDisplay, rawSectionDisplayText } from '../../lib/sectionClipboard'
import { isLinkedNote, isPlainTextLinked, sectionShowsRaw } from '../../lib/linkedNotes'
import { autocompleteNoteContext } from '../../lib/aiAutocomplete'
import { useT } from '../../i18n/useT'
import { tf } from '../../i18n/format'
import type { Note, NoteSection } from '../../types'

// The pane scrolls as a whole (.cv-pv-in), with the actions below the text: a small gap
// around the caret is enough (the main editor's leaves ~4 lines under it).
const PANE_CARET_SCROLL_GAP: CaretScrollGap = { top: 24, bottom: 48 }
// A note dragged from the list or the sidebar (the payload Editor.tsx's handleDrop also refuses).
const NOTE_DRAG_TYPE = 'application/x-noteflow-note-id'

interface SectionPaneEditorProps {
  note: Note
  section: NoteSection
  /** A local edit is being handed to the store (the view keeps this note listed meanwhile). */
  onEdit: (noteId: string) => void
}

/**
 * The content view's preview, editable (column 3, SectionPreviewPane): the section's text
 * with the editor's own pieces and saves. Markdown mode is the real `Editor` (TipTap, same
 * schema, round-trip and debounced save + external-update sync as the main editor), without
 * its toolbar; text mode is a textarea that saves like NoteEditor's (600 ms debounce, images
 * shown as `[image]`). Mount it keyed by note + section + mode: switching flushes the pending
 * save to the section it belongs to (unmount), like the editors do.
 */
export function SectionPaneEditor({ note, section, onEdit }: SectionPaneEditorProps) {
  const t = useT()
  const placeholder = tf(t.editor.sectionStartWriting, { name: section.name || t.editor.sectionFallback })
  return sectionShowsRaw(note, section)
    ? <PaneTextArea note={note} section={section} placeholder={placeholder} onEdit={onEdit} />
    : <PaneRichEditor note={note} section={section} placeholder={placeholder} onEdit={onEdit} />
}

interface PaneEditorProps extends SectionPaneEditorProps {
  placeholder: string
}

function PaneRichEditor({ note, section, placeholder, onEdit }: PaneEditorProps) {
  const updateSection = useNotesStore((s) => s.updateSection)
  const linked = isLinkedNote(note)
  // Same as NoteEditor: the section as this render has it goes with the save (it brings the
  // section back if it was deleted elsewhere meanwhile). Note and section ids never change
  // under this editor (keyed by them).
  const handleChange = (content: string, save: SectionSave) => {
    onEdit(note.id)
    void updateSection(note.id, section.id, { content }, { ...save, section })
  }
  return (
    <div className="cv-pv-edit agent-pane">
      <Editor
        content={section.content}
        onChange={handleChange}
        noteId={note.id}
        currentSectionId={section.id}
        linked={linked}
        placeholder={placeholder}
        hideToolbar
        // The list keeps the keys: picking a note or a section with the arrows mustn't
        // move the focus here.
        autoFocus={false}
        caretScrollGap={PANE_CARET_SCROLL_GAP}
        // The section's Ctrl+Z history goes on in the editor (and comes back here).
        persistHistory
        aiAutocomplete={!linked && !note.encryption && !section.aiHidden}
        aiNoteContext={autocompleteNoteContext(note.title, note.sections, section.id)}
      />
    </div>
  )
}

/**
 * Text mode: NoteEditor's raw textarea, reduced to what the pane needs. Its buffer follows the
 * store like the editors (lib/externalContentSync: echoes of our saves ignored, external
 * content applied or merged with an edit in flight, caret kept; a restored version replaces
 * it), deferred during an IME composition. Ctrl+Z is the textarea's own (per section: the
 * component is keyed by it), as in a sticky.
 */
function PaneTextArea({ note, section, placeholder, onEdit }: PaneEditorProps) {
  const updateSection = useNotesStore((s) => s.updateSection)
  const fontFamily = useEditorSettingsStore((s) => s.fontFamily)
  const noteId = note.id
  const sectionId = section.id
  // A plain-text linked file is shown byte for byte (no `[image]` placeholders).
  const plainText = isPlainTextLinked(note)
  const incoming = section.content
  const [text, setText] = useState(incoming)
  const [sync] = useState(() => createContentSync(incoming))
  const [save] = useState(createDebouncedSave)
  useEffect(() => () => save.flush(), [save])
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const selectionRef = useRef<{ start: number; end: number } | null>(null)
  const composingRef = useRef(false)
  const deferredRef = useRef(false)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (retryTimerRef.current) clearTimeout(retryTimerRef.current) }, [])
  // Token of the last restored version applied (lib/sectionRestore).
  const restoreTokenRef = useRef<number | null>(null)

  // Latest values for the handlers and the deferred retry (they may hold an older render's).
  const latest = useRef({ text, incoming, section, onEdit })
  useLayoutEffect(() => { latest.current = { text, incoming, section, onEdit } })

  const display = (content: string) => (plainText ? content : rawSectionDisplayText(content))

  // Debounced write, target and content captured now. "Nothing to write" = equal to our last
  // write still in flight, not to the store (Backspace back to the store's text while that
  // write is queued must still be written).
  const scheduleSave = (content: string) => {
    save.schedule(noteId, 600, () => {
      // (A section deleted elsewhere: what this text was made on — no edit, no save.)
      const stored = useNotesStore.getState().notes.find((n) => n.id === noteId)
        ?.sections.find((s) => s.id === sectionId)?.content ?? sync.base
      if (!needsSave(sync, content, stored)) return
      latest.current.onEdit(noteId)
      void updateSection(noteId, sectionId, { content }, { ...recordSave(sync, content, stored), section: latest.current.section })
    }, `${noteId}/${sectionId}`)
  }

  // Shows `next` in place of `current`, keeping the caret where the text around it went.
  const replaceText = (current: string, next: string) => {
    if (current === next) return
    const textarea = textareaRef.current
    if (textarea && textarea === document.activeElement) {
      const before = display(current)
      const after = display(next)
      selectionRef.current = {
        start: mapOffsetThroughChange(before, after, textarea.selectionStart),
        end: mapOffsetThroughChange(before, after, textarea.selectionEnd),
      }
    }
    setText(next)
  }

  const syncFromStore = () => {
    const { text: current, incoming: stored } = latest.current
    if (composingRef.current) {
      deferredRef.current = true
      return
    }
    deferredRef.current = false
    // A restored version (version history): replaces the text exactly, dropping an edit in flight.
    const restore = pendingForcedRestore(noteId, sectionId, stored, restoreTokenRef.current)
    if (restore) {
      restoreTokenRef.current = restore.token
      save.cancel()
      resetContentSync(sync, stored)
      replaceText(current, stored)
      return
    }
    const result = resolveExternalContent(sync, { incoming: stored, current, pending: save.isPending() })
    if (result.kind !== 'apply' && result.kind !== 'merge') return
    const next = result.kind === 'apply' ? stored : result.merged
    replaceText(current, next)
    if (result.kind === 'merge') scheduleSave(next)
  }
  const syncFromStoreRef = useRef(syncFromStore)
  useLayoutEffect(() => { syncFromStoreRef.current = syncFromStore })
  // After the layout effect above has the new `incoming` in `latest`.
  useEffect(() => { syncFromStoreRef.current() }, [incoming])

  // A controlled textarea whose value is replaced puts the caret at the end.
  useLayoutEffect(() => {
    const selection = selectionRef.current
    selectionRef.current = null
    if (selection) textareaRef.current?.setSelectionRange(selection.start, selection.end)
  }, [text])

  const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value
    const next = plainText ? value : rawContentFromDisplay(text, value)
    setText(next)
    scheduleSave(next)
  }

  return (
    <textarea
      ref={textareaRef}
      className="cv-pv-text"
      value={display(text)}
      onChange={handleChange}
      // Writes only a real local edit (a pending save), never the buffer as such.
      onBlur={() => save.flush()}
      onCompositionStart={() => { composingRef.current = true }}
      onCompositionEnd={() => {
        composingRef.current = false
        // After the composed text's own change has rendered.
        if (!deferredRef.current) return
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null
          syncFromStoreRef.current()
        }, 0)
      }}
      // Not taken here: files (open the section in the editor for images) and a note dragged
      // from the list or the sidebar — the browser would insert their path / the note's id.
      onDrop={(e) => {
        if (e.dataTransfer.files.length > 0 || e.dataTransfer.types.includes(NOTE_DRAG_TYPE)) e.preventDefault()
      }}
      placeholder={placeholder}
      spellCheck={false}
      style={{
        // A plain-text linked file (config, code, logs) reads as code, as in the editor.
        '--prose-font-family': plainText ? "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace" : proseFontStack(fontFamily),
      } as CSSProperties}
    />
  )
}
