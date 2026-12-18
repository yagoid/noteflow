import { useEditor, EditorContent } from '@tiptap/react'
import type { Editor as TiptapEditor } from '@tiptap/react'
import History from '@tiptap/extension-history'
import { redoDepth, undoDepth } from '@tiptap/pm/history'
import Placeholder from '@tiptap/extension-placeholder'
import type { Selection } from '@tiptap/pm/state'
import { getSchema } from '@tiptap/core'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { schemaExtensions } from './editorExtensions'
import { setLinkedNormalizer } from '../../lib/linkedMarkdown'
import { linkedImageSrc } from '../../lib/linkedNotes'
import { EditorToolbar } from './EditorToolbar'
import { ToolbarLineTag } from './ToolbarLineTag'
import { TableContextMenu } from './TableContextMenu'
import { TableControls } from './TableControls'
import { SearchHighlight } from './SearchHighlightExtension'
import { SpellcheckScope } from './SpellcheckScope'
import { SlashCommands, getSlashCommands } from './SlashCommands'
import { AutoCloseBrackets } from './AutoCloseBrackets'
import { AiGhostText } from './AiGhostText'
import type { AutocompleteNoteContext } from '../../lib/aiAutocomplete'
import { ListItemMove } from './ListItemMove'
import { BlockEdges } from './BlockEdges'
import { ActiveTableCell } from './ActiveTableCell'
import { TableColumnResize } from './TableColumnResize'
import { TableKeymap } from './TableKeymap'
import { TableClipboard, handleEditorPaste } from './tableClipboard'
import { ImageCopy } from './ImageCopy'
import { ClipboardText } from '../../lib/sectionClipboard'
import { TaskProgress } from './TaskProgress'
import { TaskRowHover } from './TaskRowHover'
import { SectionLinkPicker } from './SectionLinkPicker'
import { MathEditing, emptyFormulaOpen } from './MathEditing'
import { MathPopover } from './MathPopover'
import { EditorToc } from './EditorToc'
import { useTocItems } from './useEditorToc'
import { useNoteHead } from './useNoteHead'
import { leaveScrollToGlide } from './SectionGlide'
import { sidebarAnchorRef } from '../Sidebar/sidebarAnchor'
import { TOC_MIN_EDITOR_WIDTH, TOC_RESERVE } from '../../lib/tocUtils'
import { useEditorSettingsStore, proseFontStack } from '../../stores/editorSettingsStore'
import { htmlFromMarkdown, htmlToMarkdown } from '../../lib/markdownHtml'
import { imagePasteOf } from '../../lib/imagePaste'
import { isEditorWidgetTarget, widgetFieldHasFocus } from '../../lib/editorFocus'
import { createDebouncedSave, type SaveRun } from '../../lib/pendingEdits'
import { agentNoteEncryptedNow, setAgentNoteId, useAgentNoteEncrypted, useAgentTasksEnabled, useAgentTasksWatch } from './useAgentTask'
import { AgentQueueBar } from './AgentQueueBar'
import { AgentSelectionButton } from './AgentSelectionButton'
import { createContentSync, needsSave, recordSave, resetContentSync, type SectionSave } from '../../lib/externalContentSync'
import { setSectionNormalizer } from '../../lib/contentMerge'
import { applyStoreContent, docFromMarkdown, markdownThroughEditor, replaceDocKeepingSelection } from './externalDoc'
import { pendingForcedRestore } from '../../lib/sectionRestore'
import { restoreEditorHistory, snapshotEditorHistory } from '../../lib/editorHistory'
import { canKeepUndoHistory, richUndoHistory } from './undoHistory'
import { useT } from '../../i18n/useT'
import { DRAWING_NODE_NAME } from './drawingCommands'
import { leaveSelectedAtom } from './selectedAtom'

// Linked notes: how this editor renders and serializes plain Markdown, for the store to keep
// the file's unchanged blocks verbatim when it writes an edit (lib/linkedMarkdown.ts).
const plainSchema = getSchema(schemaExtensions({ plain: true }))
setLinkedNormalizer((md) => markdownThroughEditor(md, plainSchema, true))
// The same for a regular section, for the store to merge a save with a version of it
// written in somebody else's Markdown (lib/contentMerge.ts).
const noteSchema = getSchema(schemaExtensions())
setSectionNormalizer((md) => markdownThroughEditor(md, noteSchema, false))

/** Is the caret in a code block? It takes text only: no HTML images. */
const inCode = (sel: Selection) => !!sel.$from.parent.type.spec.code

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

/** Vertical breathing room (px) kept around the caret when typing/arrowing near
 *  the edge of the scroll area. */
export interface CaretScrollGap {
  top: number
  bottom: number
}

/** Main note editor: ~4 lines below the caret at the default 13px font, a bit
 *  less above (the toolbar sits outside the scroll area). */
const DEFAULT_CARET_SCROLL_GAP: CaretScrollGap = { top: 40, bottom: 96 }
/** What the note header's floating pills cover at the top of the scroller (index.css § note header,
 *  its scroll-padding-top): added to the caret's top gap, so the caret line never sits under them. */
const NOTE_HEAD_PILL_BAND = 40

interface EditorProps {
  content: string
  /** A save. `save`: what the store merges it with anything else it holds by then from
   *  (notesStore.updateSection). */
  onChange: (markdown: string, save: SectionSave) => void
  /** Note this content belongs to: its pending (debounced) save is registered under it,
   *  so pruning that note or closing the window can flush it first (lib/pendingEdits). */
  noteId?: string
  placeholder?: string
  readOnly?: boolean
  hideToolbar?: boolean
  fontSize?: number
  /** Whether to grab focus on mount. Disabled while a section rename is in progress
   *  so the editor doesn't steal focus from the tab-name input, and for a just-created
   *  note (its title takes the focus). Read once, at mount: later changes are ignored. */
  autoFocus?: boolean
  /** Id of the section being edited — excluded from the "Link section" picker. */
  currentSectionId?: string | null
  /** Gap kept between the caret and the top/bottom edge of the scroll area.
   *  Read once at mount. Compact windows (sticky) pass a smaller one so the two
   *  bands can't overlap in a short viewport. */
  caretScrollGap?: CaretScrollGap
  /** Show the floating table of contents (H1–H3) at the right of the editor.
   *  Off by default: only the main note editor opts in (not sticky windows). */
  showToc?: boolean
  /** Keep the undo/redo history of this section (`noteId` + `currentSectionId`) across
   *  remounts: snapshotted on unmount, restored on mount if the content is still the
   *  same (components/Editor/undoHistory.ts). Only the main note editor opts in. */
  persistHistory?: boolean
  /** Progress rail in the left margin of each checklist (TaskProgress.ts). Only the main
   *  note editor opts in (not sticky windows); the CSS shows it only in Readable width
   *  with the setting on. Read once, at mount. */
  taskProgress?: boolean
  /** A linked note (external .md, `noteId` is its id): plain Markdown schema (no NoteFlow-only
   *  syntax), relative images shown from the file's folder and pasted images copied to its
   *  assets/ folder. Read once, at mount. */
  linked?: boolean
  /** Whether this content may be sent to an AI provider for inline autocomplete (AiGhostText.ts)
   *  — false for encrypted notes, sections hidden from the AI and linked notes. Read live;
   *  the feature's own switch (Settings → AI) is checked by the extension. */
  aiAutocomplete?: boolean
  /** What the note is about, sent with each autocomplete request (title, active section and
   *  the names of the other sections — lib/aiAutocomplete.ts → autocompleteNoteContext).
   *  Read live. */
  aiNoteContext?: AutocompleteNoteContext | null
  /** Sending tasks to an agent from this editor (the pill over a text selection,
   *  AgentSelectionButton.tsx, and the queue bar): only the main note editor opts in, for a
   *  note an agent's CLI can read (not encrypted) — and it still takes the feature's switch
   *  (Settings → Agent tasks). Never in a linked note's plain Markdown. */
  agentSend?: boolean
  /** The note's header (NoteEditor: title + date block): drawn at the top of the scroller, so it
   *  scrolls away with the text; the pinned toolbar row and the agent queue bar (AgentQueueBar.tsx,
   *  only with `agentSend`) then float at the top as pills (useNoteHead.ts, index.css § note header). */
  header?: ReactNode
  /** The header's title block height, for what spans that band from outside (the chat tab). */
  onHeaderHeight?: (px: number) => void
}

export interface EditorHandle {
  editor: TiptapEditor | null
  /** The element that scrolls the note vertically (wraps the ProseMirror DOM). */
  getScrollContainer: () => HTMLElement | null
}

export const Editor = forwardRef<EditorHandle, EditorProps>(function Editor({
  content,
  onChange,
  noteId = '',
  placeholder = 'Start typing...',
  readOnly = false,
  hideToolbar = false,
  fontSize,
  autoFocus = true,
  currentSectionId,
  caretScrollGap = DEFAULT_CARET_SCROLL_GAP,
  showToc = false,
  persistHistory = false,
  taskProgress = false,
  linked = false,
  aiAutocomplete = false,
  aiNoteContext = null,
  agentSend = false,
  header,
  onHeaderHeight,
}, ref) {
  const aiAutocompleteRef = useRef(aiAutocomplete)
  useEffect(() => { aiAutocompleteRef.current = aiAutocomplete }, [aiAutocomplete])
  const aiNoteContextRef = useRef(aiNoteContext)
  useEffect(() => { aiNoteContextRef.current = aiNoteContext }, [aiNoteContext])
  // Read live by the Placeholder extension: it names the section, which can be renamed
  // under a mounted editor (the effect further down redraws it then).
  const placeholderRef = useRef(placeholder)
  // Frozen at mount: the schema can't change under a live editor (it's keyed by section).
  const [plain] = useState(linked)
  // Frozen at mount too: the extension list is built once.
  const [withTaskProgress] = useState(taskProgress)
  // Debounced save of the content (400 ms after the last change). Registered in
  // lib/pendingEdits while pending, and flushed on unmount (section/note switch,
  // pane closed) instead of firing later from a dead editor.
  const [contentSave] = useState(createDebouncedSave)
  useEffect(() => () => contentSave.flush(), [contentSave])
  // Base + outbox of our own saves: tells their echoes from genuine external
  // updates (lib/externalContentSync). `contentRef` = the latest store content.
  const [contentSync] = useState(() => createContentSync(content))
  const contentRef = useRef(content)
  // An external update left for later because a widget field (an open kanban
  // card) had focus or an IME composition was running — see syncExternalContent.
  const deferredSyncRef = useRef(false)
  // Token of the last restored version this editor applied (lib/sectionRestore).
  const appliedRestoreRef = useRef<number | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  // Whether the editor viewport is wide enough to host the TOC next to the text
  // (narrow windows / split panes hide it rather than squeeze the text).
  const [wideEnoughForToc, setWideEnoughForToc] = useState(false)
  const { fontFamily } = useEditorSettingsStore()
  // The formatting toolbar: a row above the text, or folded into a tag beside the cursor line.
  const toolbarFolded = useEditorSettingsStore((s) => s.toolbarMode === 'folded')
  const showToolbar = !readOnly && !hideToolbar
  // When the "/ → Link section" command runs, open the section picker.
  const [linkPickerOpen, setLinkPickerOpen] = useState(false)

  // Keep a live ref to the message tree so the slash-command labels reflect a
  // language switch the next time the "/" menu opens (the editor isn't recreated
  // on language change, so a captured dict would go stale — read it fresh).
  const t = useT()
  const tRef = useRef(t)
  useEffect(() => { tRef.current = t }, [t])

  // TipTap applies `autofocus` from a timeout after creating the editor (the focus itself
  // lands a frame later) and reads the option live, as re-synced on every render. Frozen
  // at mount so a prop flipped in between (NoteEditor releasing a new note's title focus,
  // a rename closing) can't turn it back on and steal the focus.
  const [autoFocusOnMount] = useState(autoFocus)
  // A note header (NoteEditor) floats pills over the top of the scroller. Frozen at mount, like the
  // options it goes into.
  const [caretTopGap] = useState(() => caretScrollGap.top + (header ? NOTE_HEAD_PILL_BAND : 0))

  const editor = useEditor({
    // Plain-text copy comes from ClipboardText (lib/sectionClipboard.ts), not TipTap's own.
    enableCoreExtensions: { clipboardTextSerializer: false },
    editorProps: {
      attributes: {
        // Chromium's checker, switched in Settings → Editor (main); SpellcheckScope leaves out
        // code, links and text in a language without a dictionary.
        spellcheck: 'true',
      },
      // Keep a gap below (and above) the caret while typing, pressing Enter or
      // arrowing near the edge. ProseMirror's defaults (threshold 0, margin 5px)
      // scroll just enough to show the caret line, so it hugs the bottom edge and
      // the editor's bottom padding (index.css) only shows when scrolling by hand.
      // threshold === margin → once the caret enters the band, it scrolls line by
      // line keeping that gap (no jumps). Only transactions flagged with
      // scrollIntoView() use this: mouse clicks never scroll. Horizontal values
      // stay at ProseMirror's defaults.
      scrollThreshold: { top: caretTopGap, bottom: caretScrollGap.bottom, left: 0, right: 0 },
      scrollMargin: { top: caretTopGap, bottom: caretScrollGap.bottom, left: 5, right: 5 },
      handleScrollToSelection: leaveScrollToGlide,
      // Pasting (tableClipboard.ts, in this order): code keeps the text verbatim;
      // a NoteFlow copy is pasted as-is (cells into cells); a spreadsheet range
      // (tab-separated text) becomes a table or fills the cells; raw markdown
      // source (VS Code, a terminal, another markdown editor) renders as real
      // formatting instead of literal `| … |` / dashes, unless the clipboard
      // carries genuinely rich HTML (Word, Google Docs, a web page), which is
      // pasted natively with its tables normalized for markdown.
      // A copied image also comes as HTML: when its file is the one pasted (onPaste, below), not both.
      handlePaste: (view, event, slice) => imagePasteOf(event.clipboardData, { embed: !plain && !inCode(view.state.selection) }) === 'file'
        || handleEditorPaste(view, event, slice, { plain }),
      // Una nota arrastrada desde la sidebar lleva nuestro payload propio
      // (`application/x-noteflow-note-id`). Soltarla sobre el editor debe abrirla
      // en un panel dividido — eso lo hace el shell (`<main>` en App.tsx) —, NO
      // pegar el id como texto. Cortamos aquí el insert por defecto de ProseMirror
      // devolviendo true (hace preventDefault); el evento sigue burbujeando y el
      // onDrop del shell abre el split como corresponde.
      handleDrop: (_view, event) => {
        const dt = (event as DragEvent).dataTransfer
        if (dt?.types.includes('application/x-noteflow-note-id')) return true
        return false
      },
    },
    extensions: [
      // Nodes, marks and attributes: the document schema, shared with the
      // md<->editor round-trip tests (editorExtensions.ts).
      ...schemaExtensions(plain ? { plain, imageSrc: (src) => linkedImageSrc(noteId, src) } : {}),
      History,
      ClipboardText,
      Placeholder.configure({ placeholder: () => placeholderRef.current }),
      SearchHighlight,
      SpellcheckScope,
      // `(` → `()` with the caret inside, IDE-style (rules in lib/autoCloseBrackets.ts).
      AutoCloseBrackets,
      // Alt+↑/↓ moves the list item around the caret (lib/listItemMove.ts).
      ListItemMove,
      // ↑/↓/←/→ or a click past the block that starts / ends the section (a table,
      // board, list, text…) make the empty line missing there (lib/blockEdges.ts).
      BlockEdges,
      // `$x$` typed becomes a formula; which one is being edited (MathPopover, below).
      MathEditing,
      // Outlines the table cell holding the caret (lib/tableActiveCell.ts).
      ActiveTableCell,
      // Live width of a column while its resize strip is dragged (TableControls.tsx).
      TableColumnResize,
      // Table chords: move / insert / duplicate / delete rows and columns (lib/tableShortcuts.ts).
      TableKeymap,
      // Copied cells as TSV text; pasted tables normalized for markdown (tableClipboard.ts).
      TableClipboard,
      // A copied / cut image also goes to the clipboard as a picture, for other apps (ImageCopy.ts).
      ImageCopy,
      // AI autocomplete as ghost text (Tab accepts): inert unless switched on in Settings → AI.
      AiGhostText.configure({
        isAllowed: () => aiAutocompleteRef.current,
        getNoteContext: () => aiNoteContextRef.current,
      }),
      SlashCommands.configure({
        onLinkSection: () => setLinkPickerOpen(true),
        getLabels: () => getSlashCommands(tRef.current),
        plain,
      }),
      // Checklist progress rails in the left margin (lib/taskProgress.ts).
      ...(withTaskProgress ? [TaskProgress] : []),
      // The task row under the pointer, for its date / robot buttons (none in plain Markdown).
      ...(plain ? [] : [TaskRowHover]),
    ],
    content: htmlFromMarkdown(content, { plain }),
    editable: !readOnly,
    autofocus: autoFocusOnMount,
    // Before the view (and its task node views) exists: they read the note they belong to
    // when they first render (useAgentTask.ts → useAgentSendAllowed).
    onBeforeCreate({ editor }) {
      setAgentNoteId(editor, plain ? null : noteId ?? null, currentSectionId ?? null, agentNoteEncryptedNow(noteId))
    },
    onUpdate({ editor }) {
      contentSave.schedule(noteId, 400, (run) => saveContent(editor, run))
    },
  })

  // The section's undo history across remounts (`persistHistory`). Restored once, on
  // mount, onto the untouched editor — only if the content is still what it was
  // snapshotted at (lib/editorHistory.ts). Snapshotted when the editor goes away,
  // after its pending save is flushed (the effect above flushes too: the second
  // flush is a no-op), unless the section may no longer keep it (deleted, or its
  // note locked/encrypted: the store prune already ran — components/Editor/undoHistory.ts).
  useEffect(() => {
    const sectionId = currentSectionId
    if (!editor || !persistHistory || readOnly || !noteId || !sectionId) return
    const cached = richUndoHistory.take(noteId, sectionId)
    if (cached && undoDepth(editor.state) === 0 && redoDepth(editor.state) === 0) {
      const restored = restoreEditorHistory(cached, editor.state, contentRef.current)
      if (restored) {
        editor.view.updateState(restored)
        // Lets TipTap's listeners (toolbar, TOC) see the new state. Not an edit: no save.
        editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false).setMeta('preventUpdate', true))
      }
    }
    return () => {
      contentSave.flush()
      const { state } = editor
      if (undoDepth(state) === 0 && redoDepth(state) === 0) return
      if (!canKeepUndoHistory(noteId, sectionId)) return
      // Best effort: a failed snapshot just loses the history, never the unmount.
      try {
        const snapshot = snapshotEditorHistory(state, htmlToMarkdown(editor.getHTML(), { plain }))
        if (snapshot) richUndoHistory.set(noteId, sectionId, snapshot)
      } catch {
        richUndoHistory.delete(noteId, sectionId)
      }
    }
    // Once per editor instance (it's keyed by section, so these props don't change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  // Hands the editor's markdown to the store, remembering it so its echo isn't
  // taken for an external update. This is THE "nothing changed" check (the
  // parents don't compare with the store): it compares with what we last handed
  // off, since returning to the store's text while an older save is in flight
  // (an undo, Backspace) still has to be written. An update deferred while a
  // card field had focus is folded in first: this local edit (e.g. a card
  // committed with Enter, the field still open) must not be saved over it —
  // mid-composition the doc shouldn't be touched, so a timer save waits for it;
  // a flush (unmount, window closing) can't wait: it folds it in and saves now.
  // Nor with a formula just inserted, its field still empty (emptyFormulaOpen).
  const saveContent = (ed: TiptapEditor, run: SaveRun) => {
    if (deferredSyncRef.current && !ed.isDestroyed) {
      if ((ed.view.composing || emptyFormulaOpen(ed.state)) && run === 'timer') {
        contentSave.schedule(noteId, 400, (next) => saveContent(ed, next))
        return
      }
      syncExternalContent(ed, true)
    }
    const md = htmlToMarkdown(ed.getHTML(), { plain })
    if (!needsSave(contentSync, md, contentRef.current)) return
    onChange(md, recordSave(contentSync, md, contentRef.current))
  }

  // Brings the editor in line with the store's content (contentRef): echoes of
  // our own saves are ignored, genuine external content is applied even while
  // focused, or three-way merged with a local edit still in flight (the merge
  // is new local content, so it's saved). `localEdit`: called from a save,
  // whose edit is no longer on the debounce. Never applied while a widget field
  // (open kanban card) has focus: replacing the board under it could lose its
  // draft — deferred until focus leaves it (or a save, above). Nor during an IME
  // composition (dead keys, accents): replacing the DOM under it breaks it —
  // deferred until it ends. Nor while the field of a formula is open and empty: the
  // markdown doesn't have that formula — deferred until it has some TeX or is removed
  // (either one is an edit, whose save folds it in).
  const syncExternalContent = (ed: TiptapEditor, localEdit = false) => {
    if (ed.isDestroyed) return
    // A restored version (version history): replaces the text exactly — never merged
    // with a local edit in flight, which is dropped with the outbox — as one undoable
    // step, not saved back (it IS the store's content). Only an IME composition
    // defers it (the retry below runs it once the composition ends).
    const restore = pendingForcedRestore(noteId, currentSectionId, contentRef.current, appliedRestoreRef.current)
    if (restore) {
      if (ed.view.composing && !localEdit) {
        deferredSyncRef.current = true
        return
      }
      appliedRestoreRef.current = restore.token
      deferredSyncRef.current = false
      contentSave.cancel()
      resetContentSync(contentSync, contentRef.current)
      const doc = docFromMarkdown(contentRef.current, ed.schema, plain)
      if (!doc.eq(ed.state.doc)) replaceDocKeepingSelection(ed, doc, true)
      return
    }
    const blocked = ed.view.composing
      || emptyFormulaOpen(ed.state)
      || widgetFieldHasFocus(document.hasFocus(), ed.view.dom, document.activeElement)
    if (!localEdit && blocked) {
      deferredSyncRef.current = true
      return
    }
    deferredSyncRef.current = false
    const pending = localEdit || contentSave.isPending()
    const kind = applyStoreContent(ed, contentSync, { incoming: contentRef.current, pending, plain })
    if (kind === 'merge' && !localEdit) contentSave.schedule(noteId, 400, (run) => saveContent(ed, run))
  }
  const syncExternalContentRef = useRef(syncExternalContent)
  useEffect(() => { syncExternalContentRef.current = syncExternalContent })

  useImperativeHandle(ref, () => ({ editor, getScrollContainer: () => scrollRef.current }), [editor])

  // A new placeholder (the section renamed): the extension only redraws its decoration on
  // a transaction — an empty one, neither an edit to save nor an undo step.
  useEffect(() => {
    if (placeholderRef.current === placeholder) return
    placeholderRef.current = placeholder
    if (editor && !editor.isDestroyed) {
      editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false).setMeta('preventUpdate', true))
    }
  }, [editor, placeholder])

  const tocItems = useTocItems(editor, showToc)
  const tocVisible = showToc && wideEnoughForToc && tocItems.length > 0

  useEffect(() => {
    const el = scrollRef.current
    if (!showToc || !el) return
    const observer = new ResizeObserver(([entry]) => {
      setWideEnoughForToc(entry.contentRect.width >= TOC_MIN_EDITOR_WIDTH)
    })
    observer.observe(el)
    return () => observer.disconnect()
    // `editor` is a dep because the scroller only mounts once the editor exists.
  }, [showToc, editor])

  // Tell the drawing node which section this editor shows (DrawingBlock.ts storage): a
  // drawing session saves there by identity if this editor is gone when it ends.
  useEffect(() => {
    const storage = (editor?.storage as Record<string, { target?: unknown } | undefined> | undefined)?.[DRAWING_NODE_NAME]
    if (storage) storage.target = noteId ? { noteId, sectionId: currentSectionId ?? null } : null
  }, [editor, noteId, currentSectionId])

  // Agent tasks: tell the task items and boards which note (and section) they
  // belong to, and keep that note's reports loaded while it has any (useAgentTask.ts).
  // Whether the note is encrypted is looked up here, once per editor — not by each task.
  const agentNoteEncrypted = useAgentNoteEncrypted(noteId, plain)
  useEffect(() => {
    if (editor) setAgentNoteId(editor, plain ? null : noteId ?? null, currentSectionId ?? null, agentNoteEncrypted)
  }, [editor, noteId, plain, currentSectionId, agentNoteEncrypted])
  useAgentTasksWatch(noteId, plain)
  // Sending tasks to an agent (the queue bar and the button over a selection):
  // where the parent allows it, with the feature on, never in plain Markdown.
  const agentEnabled = useAgentTasksEnabled()
  const agentSendOn = agentSend && agentEnabled && !plain
  const toolbarRow = showToolbar && !toolbarFolded
  const agentFloat = !!header && agentSendOn

  // The scroller's wrapper: the floating sidebar's content anchor, and where useNoteHead writes
  // the header's measures.
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null)
  const anchorRef = useCallback((el: HTMLDivElement | null) => {
    setAnchorEl(el)
    sidebarAnchorRef(el)
  }, [])
  useNoteHead(anchorEl, !!header && !!editor, `${toolbarRow}|${agentFloat}`, onHeaderHeight)

  // Open links in external browser on click
  useEffect(() => {
    if (!editor) return
    const handler = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest('a')
      if (!target) return
      e.preventDefault()
      const href = target.getAttribute('href')
      if (href) window.noteflow.openUrl(href)
    }
    editor.view.dom.addEventListener('click', handler)
    return () => editor.view.dom.removeEventListener('click', handler)
  }, [editor])

  // Sync external content changes (another pane/window, a sync pull, the CLI…)
  // — also while focused: skipping then left the editor stale and the next
  // keystroke saved the old text over the update. The store lags behind the
  // editor (debounced, queued saves), so its echoes of our own saves are told
  // apart from genuine updates (syncExternalContent). `content` is a string: the
  // effect only runs for a new value, and nothing relies on re-running for the
  // same one (a deferred update re-runs from the listeners below).
  useEffect(() => {
    contentRef.current = content
    if (editor) syncExternalContent(editor)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content])

  // A deferred update is retried once focus leaves the widget field — after the
  // field's own blur commit (hence the timeout) —, the window goes to the
  // background, or a composition ends (ProseMirror reads the composed text a bit
  // after compositionend, hence the longer wait; still composing → deferred again).
  useEffect(() => {
    if (!editor) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const retryAfter = (ms: number) => () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        if (deferredSyncRef.current) syncExternalContentRef.current(editor)
      }, ms)
    }
    const retry = retryAfter(0)
    const retryAfterComposition = retryAfter(50)
    const dom = editor.view.dom
    dom.addEventListener('focusout', retry)
    dom.addEventListener('compositionend', retryAfterComposition)
    window.addEventListener('blur', retry)
    return () => {
      if (timer) clearTimeout(timer)
      dom.removeEventListener('focusout', retry)
      dom.removeEventListener('compositionend', retryAfterComposition)
      window.removeEventListener('blur', retry)
    }
  }, [editor])

  const insertImageFiles = useCallback(async (files: File[]) => {
    if (!editor) return
    for (const file of files.filter(f => f.type.startsWith('image/'))) {
      if (plain) {
        // Linked note: the image goes to an assets/ folder next to the .md, linked relatively.
        const saved = await window.noteflow.linkedSaveAsset(noteId, file.name, file.type, new Uint8Array(await file.arrayBuffer()))
        if (!saved.ok) { console.warn('[linked] image not saved:', saved.error); continue }
        if (editor.isDestroyed) return
        leaveSelectedAtom(editor)
        editor.chain().focus().setImage({ src: saved.relPath, alt: file.name.replace(/\.[^.]*$/, '') }).run()
        continue
      }
      const src = await fileToBase64(file)
      if (editor.isDestroyed) return
      // The file was read asynchronously: whatever is selected NOW must not be replaced if
      // it is a drawing or a divider (pasted or dropped with the block selected) — the image goes below.
      leaveSelectedAtom(editor)
      editor.chain().focus().setImage({ src, alt: file.name }).run()
    }
  }, [editor, plain, noteId])

  if (!editor) return null

  return (
    <div
      className="flex flex-col h-full"
      onPaste={(e: React.ClipboardEvent) => {
        // The note header's fields (the title) paste their own text.
        if (inNoteHead(e.target)) return
        // Pastes into a NodeView widget (a kanban card field) are the field's:
        // inserting the image at the ProseMirror selection could replace a
        // node-selected board.
        if (isEditorWidgetTarget(e.target)) return
        const imageItems = Array.from(e.clipboardData.items).filter(i => i.type.startsWith('image/'))
        if (imageItems.length === 0) return
        // ProseMirror pastes the HTML, which has it already (or it's a picture of copied cells).
        if (imagePasteOf(e.clipboardData, { embed: !plain && !inCode(editor.state.selection) }) === 'html') return
        e.preventDefault()
        insertImageFiles(imageItems.map(i => i.getAsFile()).filter(Boolean) as File[])
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e: React.DragEvent) => {
        if (inNoteHead(e.target)) return
        const files = Array.from(e.dataTransfer.files)
        // Files dropped on a NodeView widget (kanban board) aren't inserted at
        // the ProseMirror selection; just keep the browser from opening them.
        if (isEditorWidgetTarget(e.target)) {
          if (files.length > 0) e.preventDefault()
          return
        }
        if (!files.some(f => f.type.startsWith('image/'))) return
        e.preventDefault()
        e.stopPropagation()
        insertImageFiles(files)
      }}
    >
      {!header && toolbarRow && <EditorToolbar editor={editor} />}
      {/* Positioning context for the TOC: it floats over the scroller's right
          edge without scrolling with the content. Also the floating sidebar's
          content anchor: its panel/mini-view start where the text starts
          (--note-head-h below its top with a header). */}
      <div className="relative flex-1 min-h-0" data-sidebar-anchor ref={anchorRef}>
        <div
          ref={scrollRef}
          // overflow-x-hidden: nothing at note level needs horizontal scroll
          // (tables and code blocks scroll internally, images are capped at
          // 100%, ProseMirror wraps long words). Without it, `overflow-y: auto`
          // makes overflow-x resolve to `auto`, so anything poking past the
          // right edge (e.g. the absolutely-positioned task actions in readable
          // mode) would add a horizontal scrollbar to the whole note.
          // editor-has-toc reserves the TOC's room on the right (index.css); line-tag-on, the
          // folded toolbar's tag room on the left (editorToolbar.css).
          // has-note-head: the header, the floating toolbar and agent pills (index.css § note header).
          className={`editor-scroll h-full overflow-y-auto overflow-x-hidden${header ? ' has-note-head' : ''}${tocVisible ? ' editor-has-toc' : ''}${showToolbar && toolbarFolded ? ' line-tag-on' : ''}`}
          style={{
            '--prose-font-size': fontSize ? `${fontSize}px` : undefined,
            '--prose-font-family': proseFontStack(fontFamily),
            '--toc-reserve': `${TOC_RESERVE}px`,
          } as React.CSSProperties}
        >
          {header && (
            <>
              <div className="note-head">{header}</div>
              {/* Sticky layer for the agent queue bar: after the title in the DOM (tab order
                  title → bar → toolbar → text), pulled back over the title row by a negative
                  margin; the row keeps its room (--agent-bar-room). */}
              {agentFloat && (
                <div className="note-head-float">
                  <div className="note-head-float-row">
                    <div className="agent-float"><AgentQueueBar editor={editor} /></div>
                  </div>
                </div>
              )}
              {toolbarRow && <EditorToolbar editor={editor} morphOnScroll />}
            </>
          )}
          <EditorContent
            editor={editor}
            className="h-full prose-editor"
          />
        </div>
        {tocVisible && <EditorToc editor={editor} items={tocItems} scrollRef={scrollRef} />}
        {showToolbar && toolbarFolded && <ToolbarLineTag editor={editor} scrollRef={scrollRef} />}
        {/* Handles, "+" bars, drag-to-reorder and column resizing over the tables (positioned in this
            container). No column widths in a linked note's plain Markdown. */}
        {!readOnly && <TableControls editor={editor} scrollRef={scrollRef} columnWidths={!plain} />}
      </div>
      {!readOnly && <TableContextMenu editor={editor} />}
      {!readOnly && <MathPopover editor={editor} />}
      {agentSendOn && !readOnly && <AgentSelectionButton editor={editor} />}
      {linkPickerOpen && (
        <SectionLinkPicker
          editor={editor}
          currentSectionId={currentSectionId}
          onClose={() => setLinkPickerOpen(false)}
        />
      )}
    </div>
  )
})

/** An event from the note header's own fields (the title input), not the editor's. */
function inNoteHead(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.note-head') != null
}
