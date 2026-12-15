import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react'
import { useNotesStore, saveUiState, linkedSectionsForCopy, getWindowRole } from '../../stores/notesStore'
import { useTemplatesStore } from '../../stores/templatesStore'
import { useGroupsStore } from '../../stores/groupsStore'
import { colorChannels } from '../../lib/tagColors'
import { useEditorSettingsStore, proseFontStack } from '../../stores/editorSettingsStore'
import { Editor } from './Editor'
import type { EditorHandle } from './Editor'
import { useAgentTasksEnabled } from './useAgentTask'
import { InNoteSearchBar } from './InNoteSearchBar'
import { RawNoteSearchBar } from './RawNoteSearchBar'
import type { Note, NoteSection } from '../../types'
import { nanoid } from 'nanoid'
import {
  Star, Trash2, Copy, Eye, Edit3, EyeOff,
  ExternalLink, Lock, RotateCcw, MoreHorizontal, Archive, LayoutGrid, LayoutTemplate, Timer,
  Share, Link2Off, History, X,
} from 'lucide-react'
import { formatDate, formatDateStyle } from '../../i18n/formatDate'
import { newSectionName } from '../../i18n/sectionNames'
import { useT } from '../../i18n/useT'
import { tf } from '../../i18n/format'
import { ConfirmModal } from '../ConfirmModal'
import { EncryptionModal } from '../EncryptionModal'
import { noteHasAgentMarkers } from '../../lib/agentTaskUi'
import { NoteContextMenu, type NoteContextMenuRequest, type NoteSectionMenuActions } from '../NoteContextMenu'
import { moveSectionInList, restoreSectionInList } from '../../lib/sectionUtils'
import { firstValidDate } from '../../lib/dateUtils'
import { ownsKeys } from '../../lib/keyScope'
import { hasOpenOverlay } from '../../lib/overlays'
import { navKeyDirection } from '../useNavHistory'
import { sidebarAnchorRef } from '../Sidebar/sidebarAnchor'
import { TempNoteExpiryMenu } from './TempNoteExpiryMenu'
import { SectionMap } from './SectionMap'
import { SectionGlide } from './SectionGlide'
import { useReadableTitleInset } from './useReadableTitleInset'
import { AiChatButton } from '../AiPanel/AiChatButton'
import { useAiChatStore } from '../../stores/aiChatStore'
import { createDebouncedSave } from '../../lib/pendingEdits'
import { isRawHistoryOf, recordRawEdit, recordRawStep, redoRaw, undoRaw } from '../../lib/undoHistoryCache'
import { rawUndoHistory } from './undoHistory'
import { pendingForcedRestore } from '../../lib/sectionRestore'
import {
  createContentSync, mapOffsetThroughChange, needsSave, recordSave, resolveExternalContent, type ContentSync, type SectionSave,
} from '../../lib/externalContentSync'
import { rawContentFromDisplay, rawSectionDisplayText, sectionTextForClipboard } from '../../lib/sectionClipboard'
import { isLinkedNote, isLinkedReadOnly, isPlainTextLinked, sectionShowsRaw } from '../../lib/linkedNotes'
import { autocompleteNoteContext } from '../../lib/aiAutocomplete'
import { LinkedNoteHeader } from '../LinkedNote/LinkedNoteHeader'
import { VersionHistoryPanel, type VersionRestoreResult } from '../VersionHistory/VersionHistoryPanel'
import { fileNameOf } from '../LinkedNote/linkedActions'

// ---------------------------------------------------------------------------
// Confirm modal state type
// ---------------------------------------------------------------------------
interface ModalState {
  title: string
  message: string
  confirmLabel: string
  danger: boolean
  onConfirm: () => void
}

// Undo of a section delete re-inserts THE section where it was into the current list
// (restoreSectionInList) instead of restoring a snapshot of the whole list, which would
// revert edits made meanwhile by another pane/window of the same note.
interface SectionUndoState {
  noteId: string
  section: NoteSection
  index: number
  previousActiveSectionId: string | null
}

interface NoteEditorProps {
  noteId?: string
  /**
   * Split-view pane this editor renders (see paneUtils). Several panes may show the same
   * note; the pane id is what tells them apart — which one is active, which one a
   * section request targets, and which section each one is on.
   */
  paneId?: string
  /** Rendered in a section window (no main-window shell): hides actions that need it. */
  standalone?: boolean
  /** Show the AI chat button on the title row (main window, rightmost pane only) — unless the
   *  assistant is turned off (Settings → AI → "Off"). */
  aiChatButton?: boolean
}

// ---------------------------------------------------------------------------
// NoteEditor
// ---------------------------------------------------------------------------
export function NoteEditor({ noteId, paneId, standalone = false, aiChatButton: aiChatButtonWanted = false }: NoteEditorProps) {
  const aiChatButton = useAiChatStore((s) => aiChatButtonWanted && !s.assistantOff)
  const globalActiveNoteId = useNotesStore((s) => s.activeNoteId)
  const activePaneId = useNotesStore((s) => s.activePaneId)
  const resolvedNoteId = noteId ?? globalActiveNoteId
  // By pane when we have one: two panes of the same note must not both be "active".
  const isPaneActive = paneId
    ? activePaneId === paneId
    : Boolean(resolvedNoteId && globalActiveNoteId === resolvedNoteId)
  const note = useNotesStore((s) => {
    const targetId = noteId ?? s.activeNoteId
    return s.notes.find((n) => n.id === targetId) ?? null
  })
  // A note just created (createNote / createTempNote / duplicateNote) opens with its title
  // focused and selected, to type the name over the default one. Known from the first
  // render that shows it, so the body mounts with its autofocus off instead of racing the
  // title for the focus. Only the active pane: the one the new note was opened in.
  const newlyCreatedNoteId = useNotesStore((s) => s.newlyCreatedNoteId)
  const titleClaimsFocus = !!note && note.id === newlyCreatedNoteId && isPaneActive
  // The note's group, named on the date line under the title.
  const noteGroup = useGroupsStore((s) => (note?.group ? s.groups.find((g) => g.id === note.group) : undefined))
  const setActiveNote = useNotesStore((s) => s.setActiveNote)
  const setNoteView = useNotesStore((s) => s.setNoteView)
  const updateNote = useNotesStore((s) => s.updateNote)
  const updateSection = useNotesStore((s) => s.updateSection)
  const mutateSections = useNotesStore((s) => s.mutateSections)
  const focusPane = useNotesStore((s) => s.focusPane)
  const duplicateSection = useNotesStore((s) => s.duplicateSection)
  const deleteNote = useNotesStore((s) => s.deleteNote)
  const archiveNote = useNotesStore((s) => s.archiveNote)
  const unlockNote = useNotesStore((s) => s.unlockNote)
  const encryptNote = useNotesStore((s) => s.encryptNote)
  const removeNoteEncryption = useNotesStore((s) => s.removeNoteEncryption)
  const sessionPasswords = useNotesStore((s) => s.sessionPasswords)
  const t = useT()

  // Active section by id (not index — stable across reorders)
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null)

  // Editor font size (from shared store)
  const { fontSize, changeFontSize, resetFontSize, fontFamily, readableWidth, showToc, showTaskProgress } = useEditorSettingsStore()

  // Raw (markdown source) mode buffer
  const [rawContent, setRawContent] = useState('')

  // Local title draft — decoupled from store to prevent cursor jump
  const [titleDraft, setTitleDraft] = useState(note?.title ?? '')
  const [titleSave] = useState(createDebouncedSave)
  // True while the draft holds keystrokes not yet written. Only a dirty draft may be
  // written on blur or shield itself from store updates: a title edited in ANOTHER pane
  // or window must replace this draft even if our input still has focus.
  const titleDirtyRef = useRef(false)

  // Raw mode debounced save (for sorting: save to store while typing)
  const [rawSave] = useState(createDebouncedSave)
  // Base + outbox of the raw buffer's saves, for the section it shows (`key` =
  // noteId/sectionId): tells their echoes from external updates (lib/externalContentSync).
  const rawSyncRef = useRef<{ key: string; sync: ContentSync } | null>(null)
  // Textarea selection to restore after an external update replaced the buffer.
  const rawSelectionRef = useRef<{ start: number; end: number } | null>(null)
  // IME composition running in the textarea (dead keys, accents): an external update
  // isn't applied meanwhile (replacing the value breaks it) but deferred to its end.
  const rawComposingRef = useRef(false)
  const rawDeferredRef = useRef(false)
  const rawRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (rawRetryTimerRef.current) clearTimeout(rawRetryTimerRef.current) }, [])
  // Token of the last restored version the text-mode buffer applied (lib/sectionRestore).
  const rawRestoreTokenRef = useRef<number | null>(null)

  // Debounced saves are registered in lib/pendingEdits (pruning a note or closing the
  // window flushes them first) and flushed when this editor goes away.
  useEffect(() => () => { rawSave.flush(); titleSave.flush() }, [rawSave, titleSave])

  // Tab rename state
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const renameRef = useRef<HTMLInputElement>(null)
  // Whether the inline rename is still open. Enter, the ✓, blur and Escape each end it once:
  // the input's onBlur can still fire with the stale draft as it unmounts (or as focus goes
  // back to the editor), and must neither save after an Escape nor save twice.
  const renameOpenRef = useRef(false)
  // Every way into or out of the inline rename goes through these, keeping the ref in step.
  const openRename = (sectionId: string, name: string) => {
    renameOpenRef.current = true
    setRenamingId(sectionId)
    setRenameValue(name)
  }
  const closeRename = () => {
    renameOpenRef.current = false
    setRenamingId(null)
  }
  // F2 / a rename request from the sidebar: open the inline rename of `sectionId` (the
  // active section by default). Not while a rename is already open, on a linked note (its
  // single section is named after its file) nor on a locked encrypted note. Whether it
  // opened, so a key handler only claims F2 when it did something.
  // `n`: the note as this render has it (noteRef catches up in a later effect).
  const renameSectionNow = (sectionId?: string | null, n: Note | null | undefined = noteRef.current): boolean => {
    if (!n || renameOpenRef.current || isLinkedNote(n)) return false
    if (n.encryption && (!useNotesStore.getState().sessionPasswords[n.id] || n.sections.length === 0)) return false
    const id = sectionId ?? activeSectionIdRef.current
    const section = n.sections.find((s) => s.id === id) ?? (sectionId ? undefined : n.sections[0])
    if (!section) return false
    openRename(section.id, section.name)
    return true
  }
  // Section a rename request asked for when it opened ANOTHER note here: renamed once
  // that note arrives (see the request-section handler).
  const pendingRenameRef = useRef<string | null>(null)

  // Confirm modal
  const [modal, setModal] = useState<ModalState | null>(null)

  // Unlock modal for encrypted notes
  const [showUnlockModal, setShowUnlockModal] = useState(false)

  // Right-click menu of a section tab (the shared note/section context menu)
  const [tabMenu, setTabMenu] = useState<NoteContextMenuRequest | null>(null)
  const [sectionUndo, setSectionUndo] = useState<SectionUndoState | null>(null)
  const [sectionMenuOpen, setSectionMenuOpen] = useState(false)
  const [encryptModalMode, setEncryptModalMode] = useState<'encrypt' | 'remove' | null>(null)
  // null = modal closed; a string = the draft name being edited before saving the template
  const [templateNameDraft, setTemplateNameDraft] = useState<string | null>(null)
  // Section whose NoteFlow Cloud version history is open (VersionHistoryPanel), and the
  // brief notice shown after a restore.
  const [historySectionId, setHistorySectionId] = useState<string | null>(null)
  const [restoreNotice, setRestoreNotice] = useState<{ noteId: string; text: string } | null>(null)
  const restoreNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (restoreNoticeTimerRef.current) clearTimeout(restoreNoticeTimerRef.current) }, [])

  const titleRef = useRef<HTMLInputElement>(null)
  const pendingSectionRef = useRef<string | null>(null)
  // The section map's wrapper (closeTabMenu: focus left on a tab is "stranded").
  const tabsRef = useRef<HTMLDivElement>(null)
  const rawTextareaRef = useRef<HTMLTextAreaElement>(null)
  // The raw textarea is also the floating sidebar's content anchor (stable ref
  // so it only signals on mount/unmount, not on every render).
  const setRawTextarea = useCallback((el: HTMLTextAreaElement | null) => {
    rawTextareaRef.current = el
    sidebarAnchorRef(el)
  }, [])
  const editorRef = useRef<EditorHandle | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const sectionUndoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Derived state ──────────────────────────────────────────────────────────
  const activeSection: NoteSection | undefined = note?.sections.find(
    (s) => s.id === activeSectionId,
  ) ?? note?.sections[0]

  // Linked note (an external file edited in place): one section, plain Markdown, and
  // read-only while its file can't be written (missing / read-only / unreadable). A linked
  // file that isn't Markdown (config.json, a script…) is plain text: always text mode, shown
  // byte for byte (no `[image]` placeholders), no images, and no way into the Markdown editor.
  const isLinked = isLinkedNote(note)
  const linkedReadOnly = isLinkedReadOnly(note)
  const plainTextLinked = isPlainTextLinked(note)
  const rawMode = sectionShowsRaw(note, activeSection)
  // Agent tasks: the queue bar of the open section, right of the title (AgentQueueBar.tsx, drawn
  // by the Editor in its header layer). Only with the feature on, in Markdown mode, in a regular
  // note that is not encrypted (the CLI an agent works with cannot read an encrypted note).
  const agentTasksOn = useAgentTasksEnabled()
  const agentBar = agentTasksOn && !rawMode && !isLinked && !note?.encryption
  // Height of the title block inside the editor's scroller (Editor's onHeaderHeight): the chat
  // tab's anchor spans it from outside, so the chat panel hangs below the title as it did.
  const [titleBandHeight, setTitleBandHeight] = useState(0)
  // The rich editor remounts with it; a linked note turning read-only (or back) remounts it too.
  const editorKey = `${note?.id}-${activeSection?.id ?? 'none'}${linkedReadOnly ? '-ro' : ''}`
  // Readable width: the title + date rows start at the reading column (--title-inset).
  const { titleBlockRef, editorPaneRef } = useReadableTitleInset(
    readableWidth,
    `${fontSize}|${rawMode ? 'raw' : editorKey}`,
  )
  // What the textarea shows for a section's text (see rawSectionDisplayText).
  const rawDisplay = (text: string) => (plainTextLinked ? text : rawSectionDisplayText(text))

  // ── Reset when the active note changes ─────────────────────────────────────
  useEffect(() => {
    if (!note) return
    const store = useNotesStore.getState()
    const has = (id: string | null | undefined): id is string => !!id && note.sections.some((s) => s.id === id)
    const pending = pendingSectionRef.current
    const initialSection = store.pendingInitialSectionId
    // The section this pane was on (or was opened on: "open section alongside", a
    // section window) — what keeps two panes of the same note on their own sections.
    const paneSection = paneId ? store.openPanes.find((p) => p.paneId === paneId)?.sectionId : undefined
    // Section the user was last on for this note — restores it when the editor
    // remounts (e.g. after closing the brain / overview views).
    const remembered = store.activeSectionByNote[note.id]
    const targetId =
      has(pending) ? pending
        : has(initialSection) ? initialSection
        : has(paneSection) ? paneSection
        : has(remembered) ? remembered
        : note.sections[0]?.id ?? null
    pendingSectionRef.current = null
    // One-shot: consumed by the editor that uses it (or by the active one). With several
    // panes mounting at once, a pane of another note must not swallow it.
    if (initialSection && (has(initialSection) || isPaneActive)) useNotesStore.setState({ pendingInitialSectionId: null })
    setActiveSectionId(targetId)
    setRawContent(note.sections.find((s) => s.id === targetId)?.content ?? '')
    setTitleDraft(note.title)
    titleDirtyRef.current = false
    closeRename()
    setTabMenu(null)
    if (targetId && isPaneActive) saveUiState({ activeSectionId: targetId })
  }, [note?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    return () => {
      if (sectionUndoTimerRef.current) {
        clearTimeout(sectionUndoTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const close = () => setSectionMenuOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [])

  // ── Handle section request from sidebar ────────────────────────────────────
  // `paneId` in the detail targets one pane. Without it, a single pane reacts: the active
  // pane of that note, else its first pane, else (note not open) the active pane, which is
  // the one setActiveNote is about to reuse for it. Otherwise two panes of the same note
  // would both jump to the requested section.
  useEffect(() => {
    const handler = (e: Event) => {
      const { noteId: targetNoteId, sectionId, paneId: targetPaneId, rename } =
        (e as CustomEvent<{ noteId: string; sectionId: string; paneId?: string; rename?: boolean }>).detail
      if (paneId) {
        if (targetPaneId) {
          if (targetPaneId !== paneId) return
        } else {
          const { openPanes, activePaneId: currentActive } = useNotesStore.getState()
          const owners = openPanes.filter((p) => p.noteId === targetNoteId)
          const handlerPane = owners.length > 0
            ? (owners.find((p) => p.paneId === currentActive) ?? owners[0]).paneId
            : currentActive
          if (handlerPane !== paneId) return
        }
      }
      if (noteRef.current?.id === targetNoteId) {
        // Same note: switch section directly
        const section = noteRef.current.sections.find((s) => s.id === sectionId)
        if (section) {
          setRawContent(section.content)
          setActiveSectionId(sectionId)
          // `rename` (F2 on a sidebar section cell): straight into its inline rename.
          if (rename) renameSectionNow(sectionId)
        }
      } else {
        // Different note: pre-set activeSectionId so the first render with the new note
        // already shows the correct section (avoids flash on sections[0])
        pendingSectionRef.current = sectionId
        setActiveSectionId(sectionId)
        pendingRenameRef.current = rename ? sectionId : null
      }
    }
    window.addEventListener('noteflow:request-section', handler)
    return () => window.removeEventListener('noteflow:request-section', handler)
  }, [noteId, paneId]) // eslint-disable-line react-hooks/exhaustive-deps

  // The rename a request asked for on another note, once that note is here. Declared after
  // the note-change reset above, which closes any open rename. One-shot either way.
  useEffect(() => {
    const pending = pendingRenameRef.current
    pendingRenameRef.current = null
    if (pending && note?.sections.some((s) => s.id === pending)) renameSectionNow(pending, note)
  }, [note?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auto-focus title field when new note is created ───────────────────────
  // Nothing else grabs the focus for it (the body's autofocus is off, see titleClaimsFocus),
  // so it's done straight from the effect, no timers. Waits for the draft to show the new
  // note's title: on a reused editor the first render still has the previous note's, and
  // its replacement would drop the selection. Then the one-shot flag is consumed.
  useEffect(() => {
    if (!note || !titleClaimsFocus || titleDraft !== note.title) return
    const title = titleRef.current
    if (!title) return
    title.focus()
    title.select()
    useNotesStore.getState().setNewlyCreatedNoteId(null)
  }, [note, titleClaimsFocus, titleDraft])

  // ── Sync raw buffer with store updates (external changes) ──────────────────
  // Same rule as the rich editor (Editor.tsx): also while the textarea is focused —
  // skipping then left the buffer stale and the next save (or just its blur) wrote
  // the old text over the update. Echoes of our own saves are ignored, genuine
  // external content is applied when no raw edit is in flight, or merged with it
  // (and the merge saved). The caret is kept across the replacement. The section's raw
  // undo/redo history is dropped (when it ends at this pane's buffer — another pane on the
  // same section may own it, see isRawHistoryOf) instead of recording the pre-update text:
  // Ctrl+Z must not silently revert the external change and save that (same rule as the
  // rich editor).
  const rawKey = note && activeSection ? `${note.id}/${activeSection.id}` : null
  const syncRawFromStore = () => {
    if (!rawKey || !note || !activeSection) return
    const incoming = activeSection.content
    const tracked = rawSyncRef.current
    if (tracked?.key !== rawKey) {
      // Another section in the buffer, just loaded (no edit of it yet): follow the store.
      // Its text-mode history (kept across section switches and remounts) only applies
      // while the buffer is the one it ends at (undoRaw/recordRawEdit check it): changed
      // meanwhile, it's inert here. Not deleted — another pane may be editing it live.
      rawSyncRef.current = { key: rawKey, sync: createContentSync(incoming) }
      rawDeferredRef.current = false
      if (rawContent !== incoming) setRawContent(incoming)
      return
    }
    if (rawComposingRef.current) {
      rawDeferredRef.current = true
      return
    }
    rawDeferredRef.current = false
    // A restored version (version history): replaces the buffer exactly — never merged
    // with a raw edit in flight (dropped) — and is one text-mode undo step, not saved back.
    const restore = pendingForcedRestore(note.id, activeSection.id, incoming, rawRestoreTokenRef.current)
    if (restore) {
      rawRestoreTokenRef.current = restore.token
      rawSave.cancel()
      rawSyncRef.current = { key: rawKey, sync: createContentSync(incoming) }
      if (rawContent === incoming) return
      // An undo step of its own: never grouped with a keystroke right before or after.
      rawUndoHistory.set(note.id, activeSection.id, recordRawStep(rawUndoHistory.get(note.id, activeSection.id), rawContent, incoming))
      const textarea = rawTextareaRef.current
      if (textarea && textarea === document.activeElement) {
        const before = rawDisplay(rawContent)
        const after = rawDisplay(incoming)
        rawSelectionRef.current = {
          start: mapOffsetThroughChange(before, after, textarea.selectionStart),
          end: mapOffsetThroughChange(before, after, textarea.selectionEnd),
        }
      }
      setRawContent(incoming)
      return
    }
    const result = resolveExternalContent(tracked.sync, { incoming, current: rawContent, pending: rawSave.isPending() })
    if (result.kind !== 'apply' && result.kind !== 'merge') return
    const next = result.kind === 'apply' ? incoming : result.merged
    // Only if the history is this buffer's: another pane on this section shares it, and
    // its edit reaching us here as an external update must keep its Ctrl+Z working.
    if (isRawHistoryOf(rawUndoHistory.get(note.id, activeSection.id), rawContent)) {
      rawUndoHistory.delete(note.id, activeSection.id)
    }
    const textarea = rawTextareaRef.current
    if (textarea && textarea === document.activeElement) {
      const before = rawDisplay(rawContent)
      const after = rawDisplay(next)
      rawSelectionRef.current = {
        start: mapOffsetThroughChange(before, after, textarea.selectionStart),
        end: mapOffsetThroughChange(before, after, textarea.selectionEnd),
      }
    }
    setRawContent(next)
    if (result.kind === 'merge') scheduleRawSave(next)
  }
  useEffect(() => syncRawFromStore(), [rawKey, activeSection?.content]) // eslint-disable-line react-hooks/exhaustive-deps
  // Latest closure, for the composition-end retry (handlers may hold an older render's).
  const syncRawFromStoreRef = useRef(syncRawFromStore)
  useEffect(() => { syncRawFromStoreRef.current = syncRawFromStore })

  // A controlled textarea whose value is replaced puts the caret at the end.
  useLayoutEffect(() => {
    const selection = rawSelectionRef.current
    rawSelectionRef.current = null
    if (selection) rawTextareaRef.current?.setSelectionRange(selection.start, selection.end)
  }, [rawContent])

  // ── Sync title draft with external store updates ──────────────────────────
  // The per-note init effect only runs on note.id change, so a title updated in the
  // store for the SAME note (e.g. AI profile generation) wouldn't refresh the draft,
  // and a later blur could write the stale draft back over it. Mirror the raw-buffer
  // guard: only re-sync when the title input isn't focused.
  // Only a DIRTY focused draft is protected: an idle focused input (e.g. left focused in
  // a window while the title is edited in another pane or window) must follow the store,
  // or its later blur would write the stale title back.
  useEffect(() => {
    if (titleRef.current === document.activeElement && titleDirtyRef.current) return
    if (note && note.title !== titleDraft) setTitleDraft(note.title)
  }, [note?.title]) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep a ref to note so handlers always see the latest value
  const noteRef = useRef(note)
  useEffect(() => { noteRef.current = note })

  // Focus rename input when it appears. We also depend on the section actually
  // being present in the rendered list: for a brand-new section, updateNote is
  // async (it awaits the disk write before the store updates), so the tab — and
  // thus the input — mounts a render later than when renamingId is set. Reacting
  // to its presence ensures we focus once the input is really in the DOM.
  const renamingSectionPresent = renamingId != null && note?.sections.some((s) => s.id === renamingId)
  useEffect(() => {
    if (renamingId && renamingSectionPresent) {
      setTimeout(() => {
        renameRef.current?.focus()
        renameRef.current?.select()
      }, 0)
    }
  }, [renamingId, renamingSectionPresent])

  // Stable ref for activeSectionId (for use inside event handlers)
  const activeSectionIdRef = useRef(activeSectionId)
  useEffect(() => { activeSectionIdRef.current = activeSectionId }, [activeSectionId])

  // Remember the active section per note so it survives editor remounts (brain /
  // overview views unmount the editor; this restores the section on the way back).
  // Also recorded on the pane, so each pane of a split keeps ITS section, and persisted
  // as the main window's active section when this is the active pane.
  // `activeSectionPresent` is a dep on purpose: a section created/restored from here (add,
  // duplicate, undo delete) becomes active BEFORE its queued write lands in the store, so
  // the first run skips it — it must run again once the section exists, or the pane would
  // keep pointing at the previous section.
  const activeSectionPresent = !!activeSectionId && (note?.sections.some((s) => s.id === activeSectionId) ?? false)
  useEffect(() => {
    // Also skips the transitional commit of a note switch (section of the previous note).
    if (!note || !activeSectionId || !activeSectionPresent) return
    const store = useNotesStore.getState()
    store.rememberActiveSection(note.id, activeSectionId)
    if (paneId) store.setPaneSection(paneId, activeSectionId)
    if (isPaneActive) saveUiState({ activeSectionId })
  }, [note?.id, activeSectionId, paneId, activeSectionPresent]) // eslint-disable-line react-hooks/exhaustive-deps

  // Becoming the active pane (click into it, focus from the store…) persists the section
  // it's on — the note is persisted by the store action that activated it.
  useEffect(() => {
    if (!isPaneActive) return
    const current = activeSectionIdRef.current
    if (current && noteRef.current?.sections.some((s) => s.id === current)) saveUiState({ activeSectionId: current })
  }, [isPaneActive])

  // Auto-show unlock modal when switching to a locked encrypted note
  useEffect(() => {
    if (isPaneActive && note?.encryption && !sessionPasswords[note.id]) {
      setShowUnlockModal(true)
    }
  }, [note?.id, isPaneActive]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auto-focus editor on new note ──────────────────────────────────────────
  // Not for a just-created note: its title has the focus (titleClaimsFocus).
  useEffect(() => {
    if (titleClaimsFocus) return
    if (note && note.sections.length === 1 && note.sections[0].content === '') {
      requestAnimationFrame(() => {
        rawTextareaRef.current?.focus()
      })
    }
  }, [note?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Undo/Redo logic ────────────────────────────────────────────────────────
  // Text mode keeps its own per-section history in a module-level cache (not a ref), so
  // it survives this editor unmounting (content / brain / overview views): undoHistory.ts.
  const recordRawUndo = (prev: string, next: string) => {
    const noteId = noteRef.current?.id
    const sectionId = activeSection?.id
    if (!noteId || !sectionId) return
    rawUndoHistory.set(noteId, sectionId, recordRawEdit(rawUndoHistory.get(noteId, sectionId), prev, next, Date.now()))
  }

  // Debounced save of the raw buffer to the section shown now — every local raw
  // edit goes through here, so "a raw edit is pending" == rawSave.isPending().
  // Target captured now: when the save fires the pane may show another note.
  const scheduleRawSave = (content: string) => {
    const target = noteRef.current
    const section = activeSection
    const sectionId = section?.id
    if (!target || !sectionId) return
    const key = `${target.id}/${sectionId}`
    // The sync of the section this edit belongs to: another one may be in the buffer
    // when the save fires, and its history still goes with it.
    const own = rawSyncRef.current?.key === key ? rawSyncRef.current.sync : null
    rawSave.schedule(target.id, 600, () => {
      // Compare with our last write still in flight, not the store: Backspace
      // back to the store's text while that write is queued must still be written.
      const sync = rawSyncRef.current?.key === key ? rawSyncRef.current.sync : own
      if (!sync) {
        void updateSection(target.id, sectionId, { content })
        return
      }
      // (A section deleted elsewhere: what this text was made on — no edit, no save.)
      const stored = useNotesStore.getState().notes.find((n) => n.id === target.id)
        ?.sections.find((s) => s.id === sectionId)?.content ?? sync.base
      if (!needsSave(sync, content, stored)) return
      void updateSection(target.id, sectionId, { content }, { ...recordSave(sync, content, stored), section })
    }, key)
  }

  const openDeleteNoteModal = useCallback(() => {
    if (!note) return
    if (note.linked) {
      // "Delete" of a linked note = unlink: the file itself is never deleted.
      setModal({
        title: t.linked.unlinkTitle,
        message: tf(t.linked.unlinkMessage, { title: note.title || t.common.untitled, file: fileNameOf(note.linked.path) }),
        confirmLabel: t.linked.unlinkConfirm,
        danger: false,
        onConfirm: () => { setModal(null); deleteNote(note.id) },
      })
      return
    }
    setModal({
      title: t.common.deleteNote,
      message: tf(t.common.deleteNoteMessage, { title: note.title || t.common.untitled }),
      confirmLabel: t.common.delete,
      danger: true,
      onConfirm: () => { setModal(null); deleteNote(note.id) },
    })
  }, [note, deleteNote, t])

  const handleRawImageInsert = useCallback(async (files: File[]) => {
    const imageFiles = files.filter(f => f.type.startsWith('image/'))
    if (imageFiles.length === 0 || !activeSection) return
    let insertText = ''
    // A plain-text linked file (not Markdown) takes no images.
    if (isPlainTextLinked(note)) return
    for (const file of imageFiles) {
      if (note?.linked) {
        // Linked note: copied to an assets/ folder next to the .md, linked relatively.
        if (linkedReadOnly) return
        const saved = await window.noteflow.linkedSaveAsset(note.id, file.name, file.type, new Uint8Array(await file.arrayBuffer()))
        if (saved.ok) insertText += `![${file.name.replace(/\.[^.]*$/, '')}](${saved.relPath})\n`
        else console.warn('[linked] image not saved:', saved.error)
        continue
      }
      const src = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      insertText += `![${file.name}](${src})\n`
    }
    const textarea = rawTextareaRef.current
    const pos = textarea?.selectionStart ?? rawContent.length
    const newValue = rawContent.substring(0, pos) + insertText + rawContent.substring(pos)
    recordRawUndo(rawContent, newValue)
    setRawContent(newValue)
    scheduleRawSave(newValue)
  }, [rawContent, activeSection, updateSection]) // eslint-disable-line react-hooks/exhaustive-deps

  // Membership signature (ids sorted): catches add/delete/undo but neither reorder nor
  // plain typing (which rebuilds the sections array).
  const sectionMembershipKey = note?.sections.map((s) => s.id).sort().join('|') ?? ''

  // ── The active section vanished (deleted from another pane/window, sync, CLI) ──
  // Fall back to the first section explicitly instead of only rendering sections[0]:
  // otherwise the raw buffer (rawContent) would still hold the deleted section's text
  // and the next keystroke would write it into the fallback section.
  // Only reacts to a membership change of the SAME note: on a note switch the reset
  // effect owns activeSectionId, and a pending cross-note request pre-sets an id that
  // legitimately isn't in this note yet.
  const membershipNoteRef = useRef<string | null>(null)
  useEffect(() => {
    const sameNote = membershipNoteRef.current === (note?.id ?? null)
    membershipNoteRef.current = note?.id ?? null
    if (!sameNote || !note || pendingSectionRef.current) return
    if (!activeSectionId) {
      // Sections arrived after mount (an encrypted note just unlocked): open the pane's
      // section, then the remembered one, then the first — as the reset effect does, so
      // the editor and the sidebar agree on the section.
      if (note.sections.length === 0) return
      const store = useNotesStore.getState()
      const paneSection = paneId ? store.openPanes.find((p) => p.paneId === paneId)?.sectionId : undefined
      const remembered = store.activeSectionByNote[note.id]
      const target = [paneSection, remembered].find((id) => id && note.sections.some((s) => s.id === id)) ?? note.sections[0].id
      setActiveSectionId(target)
      setRawContent(note.sections.find((s) => s.id === target)?.content ?? '')
      return
    }
    if (note.sections.some((s) => s.id === activeSectionId)) return
    const fallback = note.sections[0]
    // Written all the same: the store brings back a section deleted elsewhere (not one
    // deleted here) and keeps the edit of a note just locked.
    rawSave.flush()
    setActiveSectionId(fallback?.id ?? null)
    setRawContent(fallback?.content ?? '')
    closeRename()
  }, [note?.id, sectionMembershipKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Delete key on the note (only when editor is NOT focused) ──────────────
  useEffect(() => {
    if (!isPaneActive) return
    if (!note) return
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      const isEditing =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      // (ownsKeys: a surface that owns the keyboard — the drawing overlay — uses Delete itself.)
      if (e.key === 'Delete' && !isEditing && !ownsKeys(e.target)) {
        e.preventDefault()
        openDeleteNoteModal()
      }

    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [note, openDeleteNoteModal, isPaneActive])

  // ── F2 with nothing focused — rename the active section ───────────────────
  // Inside the pane, F2 is handled by its own onKeyDown (which stops propagation, so this
  // never sees those). Here only the focus-on-<body> case (after a click on something that
  // doesn't take focus): a focused item elsewhere (sidebar, places rail…) renames itself.
  useEffect(() => {
    if (!isPaneActive) return
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'F2' || e.defaultPrevented || e.target !== document.body || ownsKeys(e.target) || hasOpenOverlay()) return
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      if (renameSectionNow()) e.preventDefault()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [isPaneActive]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Ctrl+Tab / Ctrl+Shift+Tab — cycle sections (capture phase to beat TipTap) ──
  useEffect(() => {
    if (!isPaneActive) return
    const handler = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.key !== 'Tab') return
      if (ownsKeys(e.target)) return
      const n = noteRef.current
      if (!n || n.sections.length <= 1) return
      e.preventDefault()
      e.stopPropagation()
      const sections = n.sections
      const currentIdx = sections.findIndex((s) => s.id === activeSectionIdRef.current)
      const base = currentIdx === -1 ? 0 : currentIdx
      const nextIdx = e.shiftKey
        ? (base - 1 + sections.length) % sections.length
        : (base + 1) % sections.length
      const nextSection = sections[nextIdx]
      setRawContent(nextSection.content ?? '')
      setActiveSectionId(nextSection.id)
      saveUiState({ activeSectionId: nextSection.id })
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [isPaneActive])

  // ── Ctrl+T / Ctrl+W via custom events ────────────────────────────────────
  useEffect(() => {
    if (!isPaneActive) return
    const handleAddTab = () => {
      // A linked note is one file = one section.
      if (!noteRef.current || noteRef.current.linked) return
      const newSection: NoteSection = { id: nanoid(6), name: newSectionName(), content: '', created: new Date().toISOString() }
      void mutateSections(noteRef.current.id, (sections) => [...sections, newSection])
      setRawContent('')
      setActiveSectionId(newSection.id)
      openRename(newSection.id, newSection.name)
    }
    const handleCloseTab = () => {
      const n = noteRef.current
      if (!n || n.linked || n.sections.length <= 1) return
      const sectionId = activeSectionIdRef.current
      if (!sectionId) return
      const section = n.sections.find((s) => s.id === sectionId)
      if (!section) return
      setModal({
        title: t.common.deleteSection,
        message: tf(t.common.deleteSectionMessage, { name: section.name }),
        confirmLabel: t.common.delete,
        danger: true,
        onConfirm: () => { setModal(null); deleteSectionWithUndo(sectionId) },
      })
    }
    const handleToggleRaw = () => {
      const n = noteRef.current
      const sectionId = activeSectionIdRef.current
      if (!n || !sectionId) return
      const section = n.sections.find((s) => s.id === sectionId)
      // A plain-text linked file (not Markdown) has no Markdown mode.
      if (!section || isPlainTextLinked(n)) return
      if (!section.isRawMode) {
        // A clean linked note shows its file's exact text (the store swaps it in too).
        setRawContent(n.linked && section.content === n.linked.syncedContent ? n.linked.diskBody : section.content)
        void updateSection(n.id, sectionId, { isRawMode: true })
      } else {
        // A pending raw edit is written first (same write queue, in order). The buffer
        // isn't written as such: with nothing pending it just mirrors the store, and
        // writing it could revert an update that hasn't reached it yet.
        rawSave.flush()
        void updateSection(n.id, sectionId, { isRawMode: false })
      }
    }
    const handleOpenStickySection = () => {
      if (!isPaneActive) return
      const n = noteRef.current
      const sectionId = activeSectionIdRef.current ?? n?.sections[0]?.id
      if (n && sectionId) window.noteflow.openSticky(n.id, sectionId)
    }
    const handleOpenStickyAll = () => {
      if (!isPaneActive) return
      const n = noteRef.current
      if (!n) return
      n.sections.forEach((s) => window.noteflow.openSticky(n.id, s.id))
    }
    const handleInNoteSearch = () => {
      if (!isPaneActive) return
      const n = noteRef.current
      const sectionId = activeSectionIdRef.current
      const section = n?.sections.find((s) => s.id === sectionId)
      if (!n || !section) return
      setSearchOpen(true)
    }
    window.addEventListener('noteflow:add-tab', handleAddTab)
    window.addEventListener('noteflow:close-tab', handleCloseTab)
    window.addEventListener('noteflow:toggle-raw', handleToggleRaw)
    window.addEventListener('noteflow:open-sticky-section', handleOpenStickySection)
    window.addEventListener('noteflow:open-sticky-all', handleOpenStickyAll)
    window.addEventListener('noteflow:in-note-search', handleInNoteSearch)
    return () => {
      window.removeEventListener('noteflow:add-tab', handleAddTab)
      window.removeEventListener('noteflow:close-tab', handleCloseTab)
      window.removeEventListener('noteflow:toggle-raw', handleToggleRaw)
      window.removeEventListener('noteflow:open-sticky-section', handleOpenStickySection)
      window.removeEventListener('noteflow:open-sticky-all', handleOpenStickyAll)
      window.removeEventListener('noteflow:in-note-search', handleInNoteSearch)
    }
  }, [updateSection, mutateSections, isPaneActive, t, rawSave])

  // Close the in-note search bar when the active section or note changes.
  // The Editor is recreated (key-based) so matches and decorations are gone.
  useEffect(() => {
    setSearchOpen(false)
  }, [activeSectionId, note?.id, rawMode])

  // Clicking into an inactive pane makes it the active one.
  const activateThisPane = () => {
    if (paneId) focusPane(paneId)
    else if (resolvedNoteId) setActiveNote(resolvedNoteId)
  }

  // ── Early exit ─────────────────────────────────────────────────────────────
  if (!note) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-text-muted gap-3">
        <div className="text-4xl opacity-20 font-mono">_</div>
        <p className="text-sm font-mono">{t.editor.noNoteSelected}</p>
        <p className="text-xs opacity-50 font-mono">{t.editor.createHint}</p>
      </div>
    )
  }

  // ── Handlers ────────────────────────────────────────────────────────────────
  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setTitleDraft(val)
    titleDirtyRef.current = true
    const id = note.id
    titleSave.schedule(id, 300, () => {
      titleDirtyRef.current = false
      void updateNote(id, { title: val })
    })
  }

  const handleTitleBlur = () => {
    titleSave.cancel()
    // A clean draft has nothing of ours to save — writing it could revert a title
    // changed meanwhile in another pane/window.
    if (!titleDirtyRef.current) return
    titleDirtyRef.current = false
    updateNote(note.id, { title: titleDraft })
  }

  // Each Editor instance is keyed by section, so `activeSection` here is the section
  // this content belongs to. updateSection merges onto the LATEST sections: a write from
  // this pane never carries a stale copy of a section another pane/window is editing.
  // No "same as the store" short-circuit here: Editor only calls this for a real change
  // (it compares with its last save still in flight, which the store may not show yet).
  // `save`: what the edit was made on (updateSection merges it with anything else).
  const handleSectionContentChange = (content: string, save: SectionSave) => {
    if (!activeSection) return
    void updateSection(note.id, activeSection.id, { content }, { ...save, section: activeSection })
  }

  const handleCopyAllText = () => {
    const text = plainTextLinked ? rawContent : sectionTextForClipboard(rawMode, rawContent, editorRef.current?.editor)
    navigator.clipboard.writeText(text)
  }

  // Save the current note (title + sections) as a reusable template, then close the modal.
  const saveAsTemplate = async () => {
    const name = (templateNameDraft ?? '').trim()
    if (!name) return
    await useTemplatesStore.getState().createTemplate({
      name,
      title: note.title,
      // A linked note's relative images become inline data URIs (a template makes regular notes).
      sections: (await linkedSectionsForCopy(note)).map((s) => ({ ...s })), // createTemplate drops each section's `created`/`updated`
    })
    setTemplateNameDraft(null)
  }

  // Tab drag & drop (SectionMap): moves the dragged section to the target's position,
  // on the LATEST list.
  const handleReorderSections = (draggedId: string, targetId: string) => {
    void mutateSections(note.id, (sections) => moveSectionInList(sections, draggedId, targetId))
  }

  const handleRawToggle = () => {
    // A plain-text linked file (not Markdown) has no Markdown mode.
    if (!activeSection || plainTextLinked) return
    const newRawMode = !rawMode

    if (newRawMode) {
      // A clean linked note shows its file's exact text (the store swaps it in too).
      setRawContent(note.linked && activeSection.content === note.linked.syncedContent ? note.linked.diskBody : activeSection.content)
      void updateSection(note.id, activeSection.id, { isRawMode: true })
    } else {
      // Pending raw edit first; never the buffer as such (see handleToggleRaw).
      rawSave.flush()
      void updateSection(note.id, activeSection.id, { isRawMode: false })
    }
  }

  const handleToggleAiHidden = () => {
    if (!activeSection) return
    void updateSection(note.id, activeSection.id, { aiHidden: !activeSection.aiHidden })
  }

  const handleSwitchSection = (sectionId: string) => {
    if (sectionId === activeSectionId) return

    if (!isPaneActive) activateThisPane()

    // Writes a pending raw edit of the section we leave (only a real local edit: the
    // buffer may be a stale mirror of an update still on its way to it).
    if (rawMode) rawSave.flush()

    const newContent = note.sections.find((s) => s.id === sectionId)?.content ?? ''
    setRawContent(newContent)
    setActiveSectionId(sectionId)
    if (isPaneActive) saveUiState({ activeSectionId: sectionId })
  }

  const handleAddSection = () => {
    const newSection: NoteSection = { id: nanoid(6), name: newSectionName(), content: '', created: new Date().toISOString() }
    void mutateSections(note.id, (sections) => [...sections, newSection])
    setRawContent('')
    setActiveSectionId(newSection.id)
    openRename(newSection.id, newSection.name)
  }

  // Copies a section next to the original and lands on the copy. A pending raw-mode
  // edit of the active section is flushed first: its debounced save would otherwise
  // race the duplicate write (and the copy could miss the latest keystrokes).
  const handleDuplicateSection = async (sectionId: string) => {
    const currentNote = noteRef.current
    const source = currentNote?.sections.find((s) => s.id === sectionId)
    if (!currentNote || !source) return
    // Its write is queued before the duplicate's (same per-note write queue).
    if (rawMode) rawSave.flush()
    const copy = await duplicateSection(currentNote.id, sectionId, tf(t.common.sectionCopyName, { name: source.name }))
    if (!copy) return
    setRawContent(copy.content)
    setActiveSectionId(copy.id)
    if (isPaneActive) saveUiState({ activeSectionId: copy.id })
  }

  const deleteSectionWithUndo = (sectionId: string) => {
    const currentNote = noteRef.current
    if (!currentNote || currentNote.sections.length <= 1) return

    const removeIndex = currentNote.sections.findIndex((s) => s.id === sectionId)
    if (removeIndex === -1) return

    const nextSections = currentNote.sections.filter((s) => s.id !== sectionId)
    const removedSection = currentNote.sections[removeIndex]
    const previousActiveSectionId = activeSectionIdRef.current

    const fallbackSection = previousActiveSectionId === sectionId
      ? nextSections[Math.min(removeIndex, nextSections.length - 1)] ?? nextSections[0]
      : nextSections.find((s) => s.id === previousActiveSectionId) ?? nextSections[0]

    // Filter the LATEST list (never write back our snapshot) and keep at least one section.
    void mutateSections(currentNote.id, (sections) => {
      if (sections.length <= 1 || !sections.some((s) => s.id === sectionId)) return null
      return sections.filter((s) => s.id !== sectionId)
    })

    if (previousActiveSectionId === sectionId) {
      const nextActiveId = fallbackSection?.id ?? null
      setActiveSectionId(nextActiveId)
      setRawContent(fallbackSection?.content ?? '')
      if (nextActiveId && isPaneActive) saveUiState({ activeSectionId: nextActiveId })
    }

    if (sectionUndoTimerRef.current) {
      clearTimeout(sectionUndoTimerRef.current)
    }

    setSectionUndo({
      noteId: currentNote.id,
      section: { ...removedSection },
      index: removeIndex,
      previousActiveSectionId,
    })

    sectionUndoTimerRef.current = setTimeout(() => {
      sectionUndoTimerRef.current = null
      setSectionUndo(null)
    }, 6000)
  }

  const undoSectionDelete = () => {
    if (!sectionUndo) return
    const currentNote = noteRef.current
    if (!currentNote || currentNote.id !== sectionUndo.noteId) {
      setSectionUndo(null)
      return
    }

    if (sectionUndoTimerRef.current) {
      clearTimeout(sectionUndoTimerRef.current)
      sectionUndoTimerRef.current = null
    }

    const { section, index, previousActiveSectionId } = sectionUndo
    void mutateSections(currentNote.id, (sections) => restoreSectionInList(sections, section, index))

    // The restored section is the deleted one; any other previously active section is
    // still in the current list (or, if it vanished meanwhile, fall back to the restored one).
    const restoreActiveId =
      previousActiveSectionId === section.id || currentNote.sections.some((s) => s.id === previousActiveSectionId)
        ? previousActiveSectionId
        : section.id
    const restoreContent = restoreActiveId === section.id
      ? section.content
      : currentNote.sections.find((s) => s.id === restoreActiveId)?.content ?? ''

    setActiveSectionId(restoreActiveId)
    setRawContent(restoreContent)
    if (restoreActiveId && isPaneActive) saveUiState({ activeSectionId: restoreActiveId })
    setSectionUndo(null)
  }

  // ── Version history (NoteFlow Cloud) ───────────────────────────────────────
  // Main window only (not section / sticky windows), and only notes the Cloud keeps a
  // history of: not linked (an external file), password-protected nor local-only.
  const canShowHistory = !standalone && getWindowRole() === 'main' && !isLinked && !note.encryption && !note.localOnly
  const openVersionHistory = (sectionId: string) => {
    setSectionMenuOpen(false)
    setTabMenu(null)
    setHistorySectionId(sectionId)
  }

  const closeVersionHistory = () => {
    setHistorySectionId(null)
    // Focus left on nothing (the panel's opener unmounted): back to the body.
    requestAnimationFrame(() => {
      if (!document.activeElement || document.activeElement === document.body) focusEditorBody()
    })
  }

  // After a restore the pane lands on the restored section (or the new one), and a
  // brief notice says what happened.
  const handleVersionRestored = (result: VersionRestoreResult) => {
    const currentNote = noteRef.current
    setHistorySectionId(null)
    if (!currentNote) return
    if (result.sectionId !== activeSectionIdRef.current) {
      if (rawMode) rawSave.flush()
      const content = result.kind === 'copy'
        ? result.content
        : useNotesStore.getState().notes.find((n) => n.id === currentNote.id)?.sections.find((s) => s.id === result.sectionId)?.content ?? ''
      setRawContent(content)
      setActiveSectionId(result.sectionId)
      if (isPaneActive) saveUiState({ activeSectionId: result.sectionId })
    }
    const text = result.kind === 'copy'
      ? tf(t.versionHistory.restoredAsNewNotice, { name: result.name })
      : tf(t.versionHistory.restoredNotice, { date: formatDate(new Date(result.editedAt), t.versionHistory.noticeDateFormat) })
    if (restoreNoticeTimerRef.current) clearTimeout(restoreNoticeTimerRef.current)
    setRestoreNotice({ noteId: currentNote.id, text })
    restoreNoticeTimerRef.current = setTimeout(() => {
      restoreNoticeTimerRef.current = null
      setRestoreNotice(null)
    }, 5000)
    requestAnimationFrame(focusEditorBody)
  }

  const handleDeleteSection = (sectionId: string) => {
    const section = note?.sections.find((s) => s.id === sectionId)
    if (!section) return
    setModal({
      title: t.common.deleteSection,
      message: tf(t.common.deleteSectionMessage, { name: section.name }),
      confirmLabel: t.common.delete,
      danger: true,
      onConfirm: () => { setModal(null); deleteSectionWithUndo(sectionId) },
    })
  }

  // Moves focus into the note body: TipTap, or the textarea in raw mode.
  const focusEditorBody = () => {
    const editor = editorRef.current?.editor
    if (editor) editor.commands.focus()
    else rawTextareaRef.current?.focus()
  }

  // Same, with the caret at the very start of the body (and scrolled to it).
  const focusEditorBodyStart = () => {
    const editor = editorRef.current?.editor
    if (editor) {
      editor.commands.focus('start')
      return
    }
    const textarea = rawTextareaRef.current
    if (!textarea) return
    textarea.focus()
    textarea.setSelectionRange(0, 0)
    textarea.scrollTop = 0
  }

  // Enter in the title (as in Notion/Obsidian): commit it like a blur and go write the
  // active section from its start. preventDefault keeps the Enter from reaching the body
  // (no line break). Not during IME composition (Enter confirms the candidate) nor with
  // modifiers.
  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return
    e.preventDefault()
    handleTitleBlur()
    focusEditorBodyStart()
  }

  const handleStartRename = (section: NoteSection) => {
    openRename(section.id, section.name)
  }

  const handleCommitRename = () => {
    if (!renamingId || !renameOpenRef.current) return
    const trimmed = renameValue.trim()
    if (trimmed) void updateSection(note.id, renamingId, { name: trimmed })
    closeRename()
    // The editor isn't remounted on commit (its key is unchanged), so move focus
    // into it explicitly for a smooth "+ → name it → start writing" flow.
    requestAnimationFrame(focusEditorBody)
  }

  const handleCancelRename = () => {
    closeRename()
    requestAnimationFrame(focusEditorBody)
  }

  const handleRenameKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); handleCommitRename() }
    if (e.key === 'Escape') { e.preventDefault(); handleCancelRename() }
  }

  // ── Tab right-click menu ───────────────────────────────────────────────────
  // The shared note/section context menu, with the section actions that depend on this
  // editor's live state done here: rename inline on the tab, duplicate after flushing the
  // raw buffer (landing this pane on the copy), delete with the undo toast.
  const tabMenuSectionActions: NoteSectionMenuActions = {
    rename: (sectionId) => {
      const section = noteRef.current?.sections.find((s) => s.id === sectionId)
      if (section) handleStartRename(section)
    },
    duplicate: (sectionId) => { void handleDuplicateSection(sectionId) },
    delete: handleDeleteSection,
    history: canShowHistory ? openVersionHistory : undefined,
  }

  // Closing the menu hands focus back to the editor when nothing else took it: the
  // right-click leaves it on the tab (or on nothing once the clicked option unmounts).
  // What moves it elsewhere — a modal, another field — keeps it. Never while the inline
  // rename input (Rename section) is mounted: it focuses itself a tick later, so focus is
  // still on <body> here, and TipTap's focus — itself deferred a frame — would steal it
  // from the input, whose blur would end the rename.
  const closeTabMenu = () => {
    setTabMenu(null)
    requestAnimationFrame(() => {
      if (renameRef.current) return
      const focused = document.activeElement
      const stranded = !focused || focused === document.body || !!tabsRef.current?.contains(focused)
      if (stranded) focusEditorBody()
    })
  }

  const handleRawChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newDisplay = e.target.value
    if (plainTextLinked) {
      // Shown byte for byte: the textarea's text IS the content.
      recordRawUndo(rawContent, newDisplay)
      setRawContent(newDisplay)
      scheduleRawSave(newDisplay)
      return
    }

    // Restore base64 data URIs from original rawContent (matched in order)
    const newContent = rawContentFromDisplay(rawContent, newDisplay)

    recordRawUndo(rawContent, newContent)
    setRawContent(newContent)
    scheduleRawSave(newContent)
  }

  const displayContent = rawDisplay(rawContent)

  const handleRawKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const sectionId = activeSection?.id
    if (!sectionId) return

    const undoKey = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey
    const redoKey = (e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
    if (undoKey || redoKey) {
      e.preventDefault()
      const step = (undoKey ? undoRaw : redoRaw)(rawUndoHistory.get(note.id, sectionId), rawContent)
      if (step) {
        rawUndoHistory.set(note.id, sectionId, step.history)
        setRawContent(step.content)
        scheduleRawSave(step.content)
      }
      return
    }
  }


  // Writes only a real local edit (a pending save): the buffer differing from the
  // store isn't one — it may be a stale mirror of an update that hasn't reached it.
  const handleRawBlur = () => rawSave.flush()

  // ── Encrypted note — locked view ───────────────────────────────────────────
  // Also when a session password exists but the sections aren't decrypted in memory
  // (defence: never show an "unlocked but empty" encrypted note whose edits would wipe
  // it — the store refuses those writes anyway). Unlocking again decrypts it.
  if (note.encryption && (!sessionPasswords[note.id] || note.sections.length === 0)) {
    return (
      <>
        <div
          className="flex flex-col h-full"
          onMouseDownCapture={() => {
            if (!isPaneActive) activateThisPane()
          }}
        >
          {/* The chat tab sits on this header's right edge, level with the title (its anchor spans the
              full height, so the chat panel hangs below the header; aiChatTab.css counts on this
              row's pt-3 and 28 px line); pr-7 keeps the title clear of it, also when it grows on hover. */}
          <div className={`relative pl-4 ${aiChatButton ? 'pr-7' : 'pr-4'} pt-3 pb-2 border-b border-border flex-shrink-0 flex items-center gap-2`}>
            <span className="flex-1 min-w-0 truncate text-xl font-bold font-mono text-text">
              {note.title || t.common.untitled}
            </span>
            {aiChatButton && <AiChatButton className="absolute right-0 top-0 bottom-0" />}
          </div>
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-text-muted">
            <Lock size={28} className="opacity-20" />
            <p className="text-sm font-mono">{t.editor.noteEncrypted}</p>
            <button
              onClick={() => setShowUnlockModal(true)}
              className="text-xs font-mono text-text hover:underline opacity-70 hover:opacity-100 transition-opacity"
            >
              {t.editor.clickToUnlock}
            </button>
          </div>
        </div>
        {showUnlockModal && (
          <EncryptionModal
            mode="unlock"
            noteTitle={note.title}
            onConfirm={async (password) => {
              await unlockNote(note.id, password)
              setShowUnlockModal(false)
            }}
            onCancel={() => setShowUnlockModal(false)}
          />
        )}
      </>
    )
  }

  // Active section's creation date for the line under the title; a hand-edited,
  // unparseable `created` falls back to the note's, and if that is bad too the date is hidden.
  const createdDate = firstValidDate(activeSection?.created, note.created)
  const titleRowPx = readableWidth ? 'pl-[var(--title-inset,1rem)] pr-4' : 'px-4'

  // Title + date block. Markdown mode: the Editor draws it at the top of its scroller (`header`), so
  // it scrolls away with the text, and the agent queue bar and the pinned toolbar float on as pills
  // (useNoteHead.ts). Text mode keeps it fixed above the textarea, which is its own scroller. The
  // chat tab sits on the right edge, level with the title row (aiChatTab.css counts on that row's
  // pt-3 and its --title-line, index.css .note-title-block): inside the block in text mode, over the
  // editor's top corner in Markdown mode (it never scrolls away, nor does the chat panel hanging
  // below the title band). The rows keep clear of it with the block's pr-3 (pr-2 over the scroller,
  // which is already 4 px in). Readable width: both rows start where the text starts
  // (useReadableTitleInset).
  const titleBlock = (
    <div
      ref={titleBlockRef}
      className={`note-title-block relative flex-shrink-0${aiChatButton ? (rawMode ? ' pr-3' : ' pr-2') : ''}`}
      style={{ '--editor-font-size': `${fontSize}px` } as React.CSSProperties}
    >
      <div className={`${titleRowPx} pt-3 pb-1.5 flex-shrink-0 flex items-center gap-2`}>
        <input
          ref={titleRef}
          type="text"
          value={titleDraft}
          onChange={handleTitleChange}
          onBlur={handleTitleBlur}
          onKeyDown={handleTitleKeyDown}
          placeholder={t.common.untitled}
          className="note-title-input flex-1 min-w-0 bg-transparent font-bold font-mono text-text
                     placeholder-text-muted/30 border-none outline-none caret-text"
        />
        {/* Room for the agent queue bar, which the Editor lays over this row in a sticky layer
            (index.css § note header); none while the section has no task queued or running. */}
        {agentBar && <span className="agent-bar-room" aria-hidden />}
      </div>

      {(createdDate || note.expiresAt) && (
        <div className={`${titleRowPx} pb-2 flex-shrink-0 flex items-center gap-2`}>
          {createdDate && (
            <span
              className="text-xs font-mono text-text-muted/70 flex-shrink-0"
              title={tf(t.common.createdAt, { date: formatDateStyle(createdDate, 'dateTime') })}
            >
              {/* Creation date of THIS pane's active section (older sections without
                  their own `created` fall back to the note's) */}
              {formatDateStyle(createdDate, 'dateTime')}
            </span>
          )}
          {createdDate && noteGroup && (
            <span className="text-xs font-mono text-text-muted/70 flex items-center gap-2 min-w-0">
              <span className="text-text-muted/40">·</span>
              <span className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                  style={{ backgroundColor: `rgb(${colorChannels(noteGroup.color)})` }}
                  aria-hidden
                />
                <span className="truncate">{noteGroup.name}</span>
              </span>
            </span>
          )}
          {note.expiresAt && (
            <span className="text-xs font-mono text-accent/70 flex items-center gap-1">
              {createdDate && <span className="text-text-muted/40">·</span>}
              <Timer size={11} strokeWidth={2.5} />
              {tf(t.editor.deletesAt, { date: formatDateStyle(new Date(note.expiresAt), 'dateTime') })}
              <TempNoteExpiryMenu key={note.id} noteId={note.id} />
            </span>
          )}
        </div>
      )}
      {aiChatButton && rawMode && <AiChatButton className="absolute right-0 top-0 bottom-0" />}
    </div>
  )

  return (
    <>
      {modal && (
        <ConfirmModal
          title={modal.title}
          message={modal.message}
          confirmLabel={modal.confirmLabel}
          danger={modal.danger}
          onConfirm={modal.onConfirm}
          onCancel={() => setModal(null)}
        />
      )}

      {/* Outside the pane container below: its onKeyDown stops propagation, which would
          hide the menu's own keys (Escape) from its window listener. */}
      <NoteContextMenu
        request={tabMenu}
        onClose={closeTabMenu}
        sectionActions={tabMenuSectionActions}
        standalone={standalone}
      />

      {historySectionId && canShowHistory && (
        <VersionHistoryPanel
          key={`${note.id}/${historySectionId}`}
          note={note}
          sectionId={historySectionId}
          onClose={closeVersionHistory}
          onRestored={handleVersionRestored}
        />
      )}

      {encryptModalMode && (
        <EncryptionModal
          mode={encryptModalMode}
          noteTitle={note.title}
          agentTasksWarning={noteHasAgentMarkers(note.sections)}
          noteDir={note.linked ? undefined : note.filePath}
          onConfirm={async (password, options) => {
            if (encryptModalMode === 'encrypt') {
              await encryptNote(note.id, password, options)
            } else {
              await removeNoteEncryption(note.id, password)
            }
            setEncryptModalMode(null)
          }}
          onCancel={() => setEncryptModalMode(null)}
        />
      )}

      {templateNameDraft !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setTemplateNameDraft(null)}
        >
          <div
            className="w-80 bg-surface-1 border border-border rounded-lg shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-4 pt-4 pb-3 border-b border-border">
              <LayoutTemplate size={15} className="text-text flex-shrink-0" />
              <span className="text-sm font-mono font-semibold text-text">{t.editor.saveAsTemplate}</span>
            </div>
            <div className="px-4 py-3">
              <label className="text-[10px] font-mono text-text-muted uppercase tracking-widest">{t.editor.templateName}</label>
              <input
                autoFocus
                value={templateNameDraft}
                onChange={(e) => setTemplateNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') { e.preventDefault(); void saveAsTemplate() }
                  if (e.key === 'Escape') { e.preventDefault(); setTemplateNameDraft(null) }
                }}
                placeholder={t.editor.untitledTemplate}
                className="mt-1.5 w-full bg-surface-2 border border-border rounded px-2.5 py-1.5
                           text-xs font-mono text-text focus:outline-none focus:border-text/30"
              />
            </div>
            <div className="flex items-center justify-end gap-2 px-4 pb-4">
              <button
                onClick={() => setTemplateNameDraft(null)}
                className="px-3 py-1.5 rounded text-xs font-mono text-text-muted
                           border border-border hover:border-text/25 hover:text-text transition-colors"
              >
                {t.common.cancel}
              </button>
              <button
                onClick={() => void saveAsTemplate()}
                disabled={!templateNameDraft.trim()}
                className="px-3 py-1.5 rounded text-xs font-mono bg-surface-2 text-text border border-text/20
                           hover:bg-surface-3 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {t.common.save}
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        className="flex flex-col h-full"
        onMouseDownCapture={() => {
          if (!isPaneActive) activateThisPane()
        }}
        onKeyDown={(e) => {
          // The pane keeps its keys from the window's bubble-phase listeners (the app's
          // accelerators listen in the capture phase and come first). Two reach window:
          // back / forward (Alt+←/→, ⌘[ / ⌘]) for useNavHistory — which leaves a chord the
          // editor claimed (a table column move prevents the default) or one under an
          // overlay — and Escape while a dialog or menu is open on top (Settings, palette…):
          // with the focus left behind in the pane, its window listener has to close it.
          // An Escape the editor already used (dismissing an AI suggestion, closing the
          // find bar…) stays here: it must not also close the overlay on top.
          const toWindow =
            navKeyDirection(e) !== 0 ||
            (e.key === 'Escape' && !e.defaultPrevented && !tabMenu && hasOpenOverlay())
          if (!toWindow) e.stopPropagation()
          // The tab menu listens for Escape on window, which this stopPropagation hides it
          // from while focus is still in the pane (on the right-clicked tab, or the editor).
          if (e.key === 'Escape' && tabMenu) {
            e.preventDefault()
            closeTabMenu()
            return
          }
          const isAccel = e.ctrlKey || e.metaKey
          const key = e.key.toLowerCase()

          if (isAccel && e.shiftKey && key === 'e') {
            e.preventDefault()
            handleRawToggle()
            return
          }
          if (isAccel && (e.key === '=' || e.key === '+')) { e.preventDefault(); changeFontSize(1) }
          if (isAccel && e.key === '-') { e.preventDefault(); changeFontSize(-1) }
          if (isAccel && e.key === '0') { e.preventDefault(); resetFontSize() }
          // F2 — rename the active section (a focused section tab renamed itself first and
          // claimed the key). Also from the body, rich or text mode: F2 types nothing. Not
          // from another field of the pane (title, in-note search…) nor a key-owning surface.
          if (e.key === 'F2' && !e.defaultPrevented && !isAccel && !e.altKey && !e.shiftKey && !ownsKeys(e.target) && !hasOpenOverlay()) {
            const target = e.target as HTMLElement
            const isOtherField =
              (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') &&
              target !== rawTextareaRef.current
            if (!isOtherField && renameSectionNow()) e.preventDefault()
          }
        }}
      >
        {/* Section map + note actions. No band of its own: it sits on the editor background. */}
        <div className="flex items-start px-3 pt-2.5 pb-3 flex-shrink-0 gap-1.5">
          <div ref={tabsRef} className="flex-1 min-w-0">
            <SectionMap
              key={note.id}
              noteId={note.id}
              sections={note.sections}
              activeSectionId={activeSection?.id ?? null}
              renamingId={renamingId}
              renameValue={renameValue}
              renameRef={renameRef}
              onRenameChange={setRenameValue}
              onRenameKeyDown={handleRenameKeyDown}
              onRenameCommit={handleCommitRename}
              menuSectionId={tabMenu?.noteId === note.id ? tabMenu.sectionId : null}
              onSwitch={handleSwitchSection}
              // A linked note's single section is named after its file: no rename, add nor reorder.
              onStartRename={isLinked ? () => {} : handleStartRename}
              onOpenMenu={(sectionId, x, y) => {
                setSectionMenuOpen(false)
                setTabMenu({ x, y, noteId: note.id, sectionId })
              }}
              onCloseMenu={closeTabMenu}
              onAdd={isLinked ? undefined : handleAddSection}
              onReorder={isLinked ? undefined : handleReorderSections}
            />
          </div>

          {/* h-7: the actions line up with the map's first row */}
          <div className="self-start mt-1.5 w-px h-4 bg-border flex-shrink-0 mx-1.5" />

          <div className="flex items-center gap-1 flex-shrink-0 h-7">
            {!standalone && (
              <button
                onClick={() => setNoteView(note.id)}
                title={t.editor.noteOverview}
                className="p-1.5 rounded text-xs text-text-muted hover:text-text hover:bg-surface-3 transition-colors"
              >
                <LayoutGrid size={13} />
              </button>
            )}
            <button
              onClick={() => updateNote(note.id, { favorited: !note.favorited })}
              title={note.favorited ? t.common.removeFromFavorites : t.common.addToFavorites}
              className={`p-1.5 rounded text-xs transition-colors
                ${note.favorited ? 'text-accent-3 bg-accent-3/10' : 'text-text-muted hover:text-text hover:bg-surface-3'}`}
            >
              <Star size={13} />
            </button>
            <div className="relative">
              <button
                onClick={(e) => { e.stopPropagation(); setTabMenu(null); setSectionMenuOpen((prev) => !prev) }}
                title={t.editor.sectionOptions}
                className={`p-1.5 rounded text-xs transition-colors
                  ${sectionMenuOpen
                    ? 'text-text bg-surface-3 border border-text/20'
                    : 'text-text-muted hover:text-text hover:bg-surface-3 border border-transparent'
                  }`}
              >
                <MoreHorizontal size={13} />
              </button>
              {sectionMenuOpen && (
                <div
                  className="absolute right-0 top-full mt-1 bg-surface-1 border border-border rounded shadow-lg z-50 py-1 w-56 whitespace-nowrap"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* A plain-text linked file (not Markdown) is always in text mode. */}
                  {!plainTextLinked && (
                    <button
                      onClick={() => { handleRawToggle(); setSectionMenuOpen(false) }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-text-muted hover:text-text hover:bg-surface-3 transition-colors text-left"
                    >
                      {rawMode ? <Edit3 size={13} /> : <Eye size={13} />}
                      {rawMode ? t.editor.menu.editorMode : t.editor.menu.rawMode}
                    </button>
                  )}
                  <button
                    onClick={() => { handleCopyAllText(); setSectionMenuOpen(false) }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-text-muted hover:text-text hover:bg-surface-3 transition-colors text-left"
                  >
                    <Copy size={13} />
                    {t.editor.menu.copySectionText}
                  </button>
                  {canShowHistory && activeSection && (
                    <button
                      onClick={() => openVersionHistory(activeSection.id)}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-text-muted hover:text-text hover:bg-surface-3 transition-colors text-left"
                    >
                      <History size={13} />
                      {t.noteMenu.versionHistory}
                    </button>
                  )}
                  {!(note.encryption && !sessionPasswords[note.id]) && (
                    <button
                      onClick={() => {
                        setSectionMenuOpen(false)
                        setTemplateNameDraft(note.title || 'Untitled template')
                      }}
                      title={t.editor.saveAsTemplateHint}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-text-muted hover:text-text hover:bg-surface-3 transition-colors text-left"
                    >
                      <LayoutTemplate size={13} />
                      {t.editor.saveAsTemplate}
                    </button>
                  )}
                  {!standalone && !isLinked && !(note.encryption && !sessionPasswords[note.id]) && (
                    <button
                      onClick={() => {
                        setSectionMenuOpen(false)
                        window.dispatchEvent(new CustomEvent('noteflow:open-export', { detail: { noteId: note.id } }))
                      }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-text-muted hover:text-text hover:bg-surface-3 transition-colors text-left"
                    >
                      <Share size={13} />
                      {t.common.exportNote}
                    </button>
                  )}
                  <button
                    onClick={() => { handleToggleAiHidden(); setSectionMenuOpen(false) }}
                    title={activeSection?.aiHidden
                      ? t.editor.menu.showToAiHint
                      : t.editor.menu.hideFromAiHint}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-text-muted hover:text-text hover:bg-surface-3 transition-colors text-left"
                  >
                    {activeSection?.aiHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                    {activeSection?.aiHidden ? t.common.showToAI : t.common.hideFromAI}
                  </button>
                  <button
                    onClick={() => {
                      if (window.noteflow?.openSticky && activeSection?.id) {
                        window.noteflow.openSticky(note.id, activeSection.id)
                      }
                      setSectionMenuOpen(false)
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-text-muted hover:text-text hover:bg-surface-3 transition-colors text-left"
                  >
                    <ExternalLink size={13} />
                    {t.editor.menu.openAsSticky}
                  </button>
                  <button
                    onClick={() => { setSectionMenuOpen(false); void archiveNote(note.id) }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-text-muted hover:text-text hover:bg-surface-3 transition-colors text-left"
                  >
                    <Archive size={13} />
                    {note.archived ? t.editor.menu.unarchiveNote : t.editor.menu.archiveNote}
                  </button>
                  {!note.encryption && !isLinked && (
                    <button
                      onClick={() => { setSectionMenuOpen(false); setEncryptModalMode('encrypt') }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-text-muted hover:text-text hover:bg-surface-3 transition-colors text-left"
                    >
                      <Lock size={13} />
                      {t.editor.menu.encryptNote}
                    </button>
                  )}
                  {note.encryption && sessionPasswords[note.id] && (
                    <button
                      onClick={() => { setSectionMenuOpen(false); setEncryptModalMode('remove') }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono text-text-muted hover:text-text hover:bg-surface-3 transition-colors text-left"
                    >
                      <Lock size={13} />
                      {t.editor.menu.removeEncryption}
                    </button>
                  )}
                  <div className="my-1 border-t border-border" />
                  <button
                    onClick={() => { setSectionMenuOpen(false); openDeleteNoteModal() }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-mono font-normal text-red/75 hover:text-red hover:bg-red/10 transition-colors text-left"
                  >
                    {isLinked ? <Link2Off size={13} /> : <Trash2 size={13} />}
                    {isLinked ? t.linked.unlink : t.common.deleteNote}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>


        {sectionUndo && sectionUndo.noteId === note.id && (
          <div className="mx-3 mt-2 px-3 py-2 rounded border border-amber-300/35 bg-amber-300/10 flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-text-muted min-w-0 truncate">
              {tf(t.editor.sectionDeleted, { name: sectionUndo.section.name })}
            </span>
            <button
              onClick={undoSectionDelete}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-mono border border-amber-300/45 text-amber-200 hover:bg-amber-300/15 transition-colors"
            >
              <RotateCcw size={10} />
              {t.editor.undo}
            </button>
          </div>
        )}

        {restoreNotice && restoreNotice.noteId === note.id && (
          <div role="status" className="mx-3 mt-2 px-3 py-2 rounded border border-accent-2/30 bg-accent-2/10 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[11px] font-mono text-text-muted min-w-0">
              <History size={11} className="text-accent-2 flex-shrink-0" />
              <span className="truncate">{restoreNotice.text}</span>
            </span>
            <button
              onClick={() => setRestoreNotice(null)}
              aria-label={t.versionHistory.dismiss}
              title={t.versionHistory.dismiss}
              className="p-0.5 rounded text-text-muted hover:text-text hover:bg-surface-3 transition-colors"
            >
              <X size={11} />
            </button>
          </div>
        )}

        {/* Text mode: the title block stays above the textarea (titleBlock, above). */}
        {rawMode && titleBlock}
        {rawMode && isLinkedNote(note) && <LinkedNoteHeader note={note} />}

        <div className="flex-1 min-h-0 flex relative">
        <div
          ref={editorPaneRef}
          // task-progress-on: shows the checklist progress rails (Editor/TaskProgress.ts, Readable only).
          // agent-pane: the container the agent chips measure to drop their text (agentTasks.css).
          // note-ai-tab: the chat tab sits over the scroller's top corner (index.css § note header).
          className={`flex-1 min-w-0 overflow-hidden mr-1 relative agent-pane${readableWidth ? ' editor-readable' : ''}${readableWidth && showTaskProgress ? ' task-progress-on' : ''}${aiChatButton && !rawMode ? ' note-ai-tab' : ''}`}
          style={readableWidth ? { fontSize: `${fontSize}px` } : undefined}
        >
          {rawMode ? (
            <>
              <textarea
                ref={setRawTextarea}
                data-sidebar-anchor
                readOnly={linkedReadOnly}
                value={displayContent}
                onChange={handleRawChange}
                onBlur={handleRawBlur}
                onKeyDown={handleRawKeyDown}
                onCompositionStart={() => { rawComposingRef.current = true }}
                onCompositionEnd={() => {
                  rawComposingRef.current = false
                  // After the composed text's own change has rendered.
                  if (!rawDeferredRef.current) return
                  if (rawRetryTimerRef.current) clearTimeout(rawRetryTimerRef.current)
                  rawRetryTimerRef.current = setTimeout(() => {
                    rawRetryTimerRef.current = null
                    syncRawFromStoreRef.current()
                  }, 0)
                }}
                onPaste={(e) => {
                  if (linkedReadOnly || plainTextLinked) return
                  const imageItems = Array.from(e.clipboardData.items).filter(i => i.type.startsWith('image/'))
                  if (imageItems.length === 0) return
                  e.preventDefault()
                  handleRawImageInsert(imageItems.map(i => i.getAsFile()).filter(Boolean) as File[])
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const files = Array.from(e.dataTransfer.files)
                  if (!files.some(f => f.type.startsWith('image/'))) return
                  e.preventDefault()
                  // A plain-text linked file takes no images (nor their file paths as text).
                  if (plainTextLinked) return
                  handleRawImageInsert(files)
                }}
                placeholder={tf(t.editor.sectionStartWriting, { name: activeSection?.name ?? t.editor.sectionFallback })}
                style={{
                  fontSize: `${fontSize}px`,
                  // A plain-text linked file (config, code, logs) reads as code: monospace, like
                  // the editor's code blocks; its indentation lines up.
                  fontFamily: plainTextLinked ? "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace" : proseFontStack(fontFamily),
                }}
                className={`raw-editor h-full p-4 bg-transparent text-text placeholder-text-muted/30 border-none outline-none resize-none caret-text leading-relaxed w-full ${readableWidth ? 'raw-readable' : ''}`}
                spellCheck={false}
              />
              {searchOpen && (
                <RawNoteSearchBar
                  textareaRef={rawTextareaRef}
                  content={displayContent}
                  onClose={() => setSearchOpen(false)}
                />
              )}
            </>
          ) : (
            <>
              <Editor
                ref={editorRef}
                key={editorKey}
                content={activeSection?.content ?? ''}
                linked={isLinked}
                readOnly={linkedReadOnly}
                onChange={handleSectionContentChange}
                noteId={note.id}
                placeholder={tf(t.editor.sectionStartWriting, { name: activeSection?.name ?? t.editor.sectionFallback })}
                fontSize={fontSize}
                autoFocus={renamingId === null && !titleClaimsFocus}
                currentSectionId={activeSection?.id ?? null}
                showToc={showToc}
                persistHistory
                aiAutocomplete={!isLinked && !note.encryption && !activeSection?.aiHidden}
                // Names only, and never the one of a section hidden from the AI.
                aiNoteContext={autocompleteNoteContext(note.title, note.sections, activeSection?.id)}
                taskProgress
                agentSend={agentBar}
                header={(
                  <>
                    {titleBlock}
                    {isLinkedNote(note) && <LinkedNoteHeader note={note} />}
                  </>
                )}
                onHeaderHeight={setTitleBandHeight}
              />
              {searchOpen && (
                <InNoteSearchBar
                  editorRef={editorRef}
                  onClose={() => setSearchOpen(false)}
                />
              )}
            </>
          )}
          <SectionGlide noteId={note.id} sectionId={activeSection?.id ?? null} />
        </div>
        {/* Over the scroller's top corner, as tall as the title band: it stays put while the
            title scrolls away, and the chat panel hangs below it as before. */}
        {aiChatButton && !rawMode && (
          <AiChatButton
            className="note-head-tab absolute right-0 top-0"
            style={{ height: titleBandHeight || undefined, '--editor-font-size': `${fontSize}px` } as React.CSSProperties}
          />
        )}
        </div>

      </div>
    </>
  )
}
