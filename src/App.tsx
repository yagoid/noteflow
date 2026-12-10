import { useEffect, useRef, useState, useCallback, useMemo, startTransition } from 'react'
import { useNotesStore, bindArchivedNotes, setWindowRole, settleNoteWrites, notesFirstLoaded, type OpenPane } from './stores/notesStore'
import { useGroupsStore } from './stores/groupsStore'
import { useTemplatesStore } from './stores/templatesStore'
import { useSectionTagColorsStore } from './stores/sectionTagColorsStore'
import { useThemeStore } from './stores/themeStore'
import { useEditorSettingsStore } from './stores/editorSettingsStore'
import { useAiStore } from './stores/aiStore'
import { useAiChatStore } from './stores/aiChatStore'
import { useAgentTasksStore } from './stores/agentTasksStore'
import { useBrainSettingsStore } from './stores/brainSettingsStore'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar/Sidebar'
import { SidebarShell } from './components/Sidebar/SidebarShell'
import { NoteEditor } from './components/Editor/NoteEditor'
import { NoteOverview } from './components/NoteOverview/NoteOverview'
import { BrainView } from './components/Brain/BrainView'
import { ContentView } from './components/ContentView/ContentView'
import { CommandPalette } from './components/CommandPalette/CommandPalette'
import { WhatsNewHost } from './components/WhatsNew/WhatsNewHost'
import { DrawingOverlayHost } from './components/Drawing/DrawingOverlayHost'
import { LinkedNotesHost } from './components/LinkedNote/LinkedNotesHost'
import { GripVertical, PanelLeftOpen, X } from 'lucide-react'
import { StickyApp } from './components/StickyApp'
import { SectionWindowApp } from './components/SectionWindowApp'
import { AiChatWindowApp } from './components/AiPanel/AiChatWindowApp'
import { AiChatSidebar } from './components/AiPanel/AiChatSidebar'
import { useSyncChatEditorTarget } from './components/AiPanel/useChatEditorTarget'
import { reconcileHandoff } from './lib/chatHandoff'
import { ErrorBoundary } from './components/ErrorBoundary'
import { HoverPreviewProvider } from './components/SectionPreview/HoverPreviewProvider'
import { MINI_SIDEBAR_RESERVE } from './lib/miniSidebar'
import { ownsKeys } from './lib/keyScope'
import { flushPendingEdits } from './lib/pendingEdits'
import { useT } from './i18n/useT'
import { useNavHistory, useSwallowMouseHistoryButtons } from './components/useNavHistory'

const SIDEBAR_MIN = 180
const SIDEBAR_MAX = 480
const SIDEBAR_DEFAULT = 300
const PANE_MIN_WIDTH = 360
const PANE_MAX_WIDTH = 1200
const PANE_DEFAULT_WIDTH = 520

type WindowRoute = 'main' | 'sticky' | 'section' | 'chat'

// The same bundle backs every window; the hash picks which app it renders. The store
// learns its role here, before any child effect runs (loadNotes etc. depend on it).
// The detached AI chat window is a secondary window like the section window.
function detectWindowRoute(): WindowRoute {
  const hash = window.location.hash
  const route: WindowRoute = hash.startsWith('#section-window') ? 'section'
    : hash.startsWith('#sticky') ? 'sticky'
    : hash.startsWith('#ai-chat') ? 'chat'
    : 'main'
  setWindowRole(route === 'chat' ? 'section' : route)
  return route
}

export function App() {
  const [route] = useState(detectWindowRoute)
  // Closing or reloading any window (OS close, app quit, a section/sticky window's own
  // close goes through closeWindowAfterSaving first): run the editors' pending debounced
  // saves now. Their writes reach main as IPC sent right after this handler returns,
  // unless queued behind a write of the same note still in flight, or the note is
  // encrypted (the write awaits encryptSections first and may never leave): best effort.
  useEffect(() => {
    const flush = () => flushPendingEdits()
    window.addEventListener('beforeunload', flush)
    return () => window.removeEventListener('beforeunload', flush)
  }, [])
  // No window lets the mouse's back / forward buttons run Chromium's history navigation;
  // the main window turns them into its own back / forward (useNavHistory in MainApp).
  useSwallowMouseHistoryButtons()
  if (route === 'section') {
    return (
      <ErrorBoundary>
        <HoverPreviewProvider>
          <SectionWindowApp />
        </HoverPreviewProvider>
      </ErrorBoundary>
    )
  }
  if (route === 'chat') {
    return (
      <ErrorBoundary>
        <HoverPreviewProvider>
          <AiChatWindowApp />
        </HoverPreviewProvider>
      </ErrorBoundary>
    )
  }
  return <MainApp isSticky={route === 'sticky'} />
}

function MainApp({ isSticky }: { isSticky: boolean }) {
  const t = useT()

  const { loadNotes, isLoading, createNote, createTempNote, setCommandPaletteOpen } = useNotesStore()
  const notes = useNotesStore((s) => s.notes)
  const activeNoteId = useNotesStore((s) => s.activeNoteId)
  const openPanes = useNotesStore((s) => s.openPanes)
  const activePaneId = useNotesStore((s) => s.activePaneId)
  const contentPlace = useNotesStore((s) => s.contentPlace)
  const noteViewId = useNotesStore((s) => s.noteViewId)
  const brainViewOpen = useNotesStore((s) => s.brainViewOpen)
  const setBrainView = useNotesStore((s) => s.setBrainView)
  const closeFullView = useNotesStore((s) => s.closeFullView)
  const closePane = useNotesStore((s) => s.closePane)
  const openNoteInSplit = useNotesStore((s) => s.openNoteInSplit)
  const reorderPane = useNotesStore((s) => s.reorderPane)
  const loadGroups = useGroupsStore((s) => s.loadGroups)
  const loadTemplates = useTemplatesStore((s) => s.loadTemplates)
  const loadSectionTagColors = useSectionTagColorsStore((s) => s.loadSectionTagColors)

  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT)
  // Docked ("pinned", in the layout) or floating (overlay panel opened from the
  // mini-view at the content's left edge). Persisted in settings.json → uiState
  // (local, not synced). Docked until the saved mode loads; the width animation
  // stays off until then so a floating start doesn't play the collapse.
  const [preferredSidebarPinned, setPreferredSidebarPinned] = useState<boolean | null>(null)
  // Entering the content view (All or a group, e.g. from its name in the sidebar) starts
  // floating for the rest of this visit to the view.
  const [contentSidebarPinned, setContentSidebarPinned] = useState<boolean | null>(null)
  if (contentPlace !== null && contentSidebarPinned === null) setContentSidebarPinned(false)
  if (contentPlace === null && contentSidebarPinned !== null) setContentSidebarPinned(null)
  const sidebarPinned = contentSidebarPinned ?? preferredSidebarPinned ?? true
  const [sidebarAnimate, setSidebarAnimate] = useState(false)
  // Notes sidebar inside the brain view — collapsed by default, toggled independently
  // from the editor sidebar so it doesn't change the editor's layout. It always starts
  // hidden when entering the brain view (reset by the effect below).
  const [brainSidebarVisible, setBrainSidebarVisible] = useState(false)
  // The agents view (the brain view in its agents mode, BrainView's `agentsActive`) treats the
  // notes sidebar as the editor does instead: floating by default (it opens by hovering the left
  // edge), docked with the pin switch / Ctrl+'. Its mode is its own (brainSettingsStore), not the editor's.
  // The setting is loaded by the title bar's brain button (useAgentTasksOn).
  const agentTasksOn = useAgentTasksStore((s) => s.settings.enabled)
  const brainViewMode = useBrainSettingsStore((s) => s.viewMode)
  const agentsSidebarPinned = useBrainSettingsStore((s) => s.agentsSidebarPinned)
  const agentsViewOpen = brainViewOpen && agentTasksOn && brainViewMode === 'agents'
  // The brain alone keeps its own show/hide sidebar (never floating).
  const brainOwnSidebar = brainViewOpen && !agentsViewOpen
  const [isSidebarDragging, setIsSidebarDragging] = useState(false)
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null)
  const [editorDropActive, setEditorDropActive] = useState(false)
  const [stickyDropActive, setStickyDropActive] = useState(false)
  const [draggingPaneId, setDraggingPaneId] = useState<string | null>(null)
  const [paneDropIndex, setPaneDropIndex] = useState<number | null>(null)
  const [paneWidths, setPaneWidths] = useState<Record<string, number>>({})
  // The full-screen "Loading notes…" is for the window's first load only: a later reload
  // (sync, watcher, deleting the last note) keeps the editor and its empty state.
  const [notesLoadedOnce, setNotesLoadedOnce] = useState(false)
  const [hasPaneOverflow, setHasPaneOverflow] = useState(false)
  const isDragging = useRef(false)
  const paneResizeRef = useRef<{ paneId: string; startX: number; startWidth: number } | null>(null)
  const paneScrollRef = useRef<HTMLDivElement | null>(null)
  const paneContainerRef = useRef<HTMLDivElement | null>(null)
  const contentRowRef = useRef<HTMLDivElement | null>(null)
  const dragStartX = useRef(0)
  const dragStartW = useRef(SIDEBAR_DEFAULT)

  // ── Sidebar mode (docked / floating), local UI state ──────────────────────
  useEffect(() => {
    if (isSticky) return
    let cancelled = false
    const enableAnimation = () => requestAnimationFrame(() => { if (!cancelled) setSidebarAnimate(true) })
    window.noteflow.getUiState()
      .then((state) => {
        if (cancelled) return
        setPreferredSidebarPinned((current) => current ?? (state.sidebarMode !== 'floating'))
        enableAnimation()
      })
      .catch(() => { if (!cancelled) enableAnimation() })
    return () => { cancelled = true }
  }, [isSticky])

  const toggleSidebarPinned = useCallback(() => {
    const next = !sidebarPinned
    if (contentSidebarPinned !== null) setContentSidebarPinned(next)
    setPreferredSidebarPinned(next)
    void window.noteflow.setUiState({ sidebarMode: next ? 'pinned' : 'floating' })
  }, [sidebarPinned, contentSidebarPinned])

  const toggleAgentsSidebarPinned = useCallback(() => {
    const brain = useBrainSettingsStore.getState()
    brain.setAgentsSidebarPinned(!brain.agentsSidebarPinned)
  }, [])

  // Entering the brain view always starts with the notes sidebar hidden.
  useEffect(() => {
    if (brainViewOpen) setBrainSidebarVisible(false)
  }, [brainViewOpen])

  // ── Initial load ──────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    void notesFirstLoaded().then(() => { if (!cancelled) setNotesLoadedOnce(true) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    loadNotes()
    loadGroups()
    loadTemplates()
    loadSectionTagColors()
  }, [loadNotes, loadGroups, loadTemplates, loadSectionTagColors])

  // ── AI / semantic index: load settings + subscribe to index progress/state ──
  useEffect(() => {
    if (isSticky) return
    useAiStore.getState().loadAiSettings()
    const cleanup = useAiStore.getState().initListeners()
    return cleanup
  }, [isSticky])

  // ── AI chat (editor sidebar + brain chat share this store): config, history and the stream
  // listeners live for the whole window, so a reply keeps streaming whichever view is shown.
  useEffect(() => {
    if (isSticky) return
    const chat = useAiChatStore.getState()
    void chat.loadConfig()
    void chat.loadSessions()
    const offListeners = chat.initListeners()
    // After a reload of this window the chat may still be in its own window.
    window.noteflow.aiChatWindowIsOpen().then((open) => { if (open) useAiChatStore.setState({ detached: true, sidebarOpen: false }) }).catch(() => undefined)
    // A chat turn (or an undo) is about to read notes from disk: write the editors' pending saves first.
    const offFlush = window.noteflow.onAiFlushEdits((token) => {
      void Promise.race([
        settleNoteWrites().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]).then(() => window.noteflow.aiFlushEditsDone(token))
    })
    // The detached chat window closed: the conversation comes back here, in the sidebar. Without
    // a handoff (the window didn't answer) our copy is the one frozen at detach time: the turns
    // made in the window are on disk, so the saved session wins (lib/chatHandoff).
    const offReturned = window.noteflow.onAiChatWindowReturned((handoff) => {
      // Closed because the assistant was turned off: the conversation comes back, folded.
      useAiChatStore.setState({ detached: false, sidebarOpen: !useAiChatStore.getState().assistantOff })
      void (async () => {
        const store = useAiChatStore.getState()
        await store.loadSessions()
        const sessions = useAiChatStore.getState().sessions
        store.importHandoff(reconcileHandoff(handoff ?? { ...store.exportHandoff(), takenAt: undefined }, sessions))
      })()
    })
    // Requests from the detached chat window that need this window.
    const offCommand = window.noteflow.onAiChatWindowCommand((cmd) => {
      if (cmd.type === 'open-ai-settings') {
        window.dispatchEvent(new CustomEvent('noteflow:open-ai-settings'))
      } else if (cmd.sectionId) {
        useNotesStore.getState().navigateToSection(cmd.noteId, cmd.sectionId)
      } else {
        useNotesStore.getState().setActiveNote(cmd.noteId)
      }
    })
    return () => { offListeners(); offFlush(); offReturned(); offCommand() }
  }, [isSticky])

  useSyncChatEditorTarget(!isSticky)

  // Back / forward between notes and views (mouse side buttons, Alt+←/→, ⌘[ / ⌘]). Main window only.
  useNavHistory(!isSticky)

  // ── NoteFlow AI model catalog: main downloads it in the background; when it changes,
  // re-pull presets + LLM config (only if already loaded — a later first load gets it fresh).
  // Same on an account change: main switches the active provider itself (sign-out falls back
  // to the BYO one, subscribing activates NoteFlow AI) and `configured` is account-derived.
  useEffect(() => {
    if (isSticky) return
    const reload = () => {
      if (useAiChatStore.getState().configLoaded) void useAiChatStore.getState().loadConfig()
    }
    const offPresets = window.noteflow.onAiLlmPresetsChanged(reload)
    const offAccount = window.noteflow.onAccountStatusChanged(reload)
    return () => { offPresets(); offAccount() }
  }, [isSticky])

  // ── Global keyboard shortcuts (capture phase — works even inside editors) ─
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isAccel = e.ctrlKey || e.metaKey
      if (!isAccel || e.altKey) return
      if (ownsKeys(e.target)) return
      const key = e.key.toLowerCase()

      // Ctrl+N — new note (always, even when editing)
      if (!e.shiftKey && (key === 'n' || e.code === 'KeyN')) {
        e.preventDefault(); createNote(); return
      }
      // Ctrl+Shift+N — new temporary note (auto-deletes in 24h)
      if (e.shiftKey && (key === 'n' || e.code === 'KeyN')) {
        e.preventDefault(); createTempNote(); return
      }
      // Ctrl+P — toggle command palette
      if (!e.shiftKey && (key === 'p' || e.code === 'KeyP')) {
        e.preventDefault(); setCommandPaletteOpen(!useNotesStore.getState().commandPaletteOpen); return
      }
      // Ctrl+' — pin / unpin the sidebar (docked ⇄ floating; the agents view keeps its
      // own mode); in the brain alone it shows/hides its own notes sidebar. Spanish
      // keyboards have ' on the key next to 0 (code 'Minus'), which US/UK keyboards
      // use for '-' (Ctrl+- is "decrease font size"): decided by e.key, with the
      // physical key only as a fallback when it reports no character (dead key /
      // unidentified).
      const minusKeyWithoutChar = e.code === 'Minus' && e.key.length !== 1
      if (!e.shiftKey && (e.key === "'" || e.key === '´' || e.code === 'Quote' || minusKeyWithoutChar)) {
        e.preventDefault()
        if (!useNotesStore.getState().brainViewOpen) toggleSidebarPinned()
        else if (useAgentTasksStore.getState().settings.enabled && useBrainSettingsStore.getState().viewMode === 'agents') toggleAgentsSidebarPinned()
        else setBrainSidebarVisible((v) => !v)
        return
      }
      // Ctrl+T — new tab in active note
      if (!e.shiftKey && (key === 't' || e.code === 'KeyT')) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('noteflow:add-tab'))
        return
      }
      // Ctrl+W — close active tab
      if (!e.shiftKey && (key === 'w' || e.code === 'KeyW')) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('noteflow:close-tab'))
        return
      }
      // Ctrl+M — toggle text / markdown mode
      if (!e.shiftKey && (key === 'm' || e.code === 'KeyM')) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('noteflow:toggle-raw'))
        return
      }
      // Ctrl+Shift+F — global search (all notes)
      if (e.shiftKey && (key === 'f' || e.code === 'KeyF')) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('noteflow:focus-search'))
        return
      }
      // Ctrl+F — search within the active note
      if (!e.shiftKey && (key === 'f' || e.code === 'KeyF')) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('noteflow:in-note-search'))
        return
      }
      // Ctrl+S — open current section as sticky note
      if (!e.shiftKey && (key === 's' || e.code === 'KeyS')) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('noteflow:open-sticky-section'))
        return
      }
      // Ctrl+G — open all sections of current note as sticky notes
      if (!e.shiftKey && (key === 'g' || e.code === 'KeyG')) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('noteflow:open-sticky-all'))
        return
      }
    }
    // Use capture phase so shortcuts work even inside editors that stopPropagation
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [createNote, createTempNote, setCommandPaletteOpen, toggleSidebarPinned, toggleAgentsSidebarPinned])

  // ── Global shortcuts (via IPC) ─────────────────────────────────────────────
  useEffect(() => {
    if (!window.noteflow?.onNewNote) return
    const unbindNew = window.noteflow.onNewNote(() => createNote())

    // Sync with other windows
    const currentWindowId = typeof window.noteflow?.windowId === 'function' ? window.noteflow.windowId() : null
    const unbindUpdate = window.noteflow.onNotesUpdated((filePath, senderId) => {
      // Ignore updates sent by this same window to avoid race conditions and focus loss
      if (currentWindowId !== null && senderId === currentWindowId) return

      // Reload granularly if we have a path, otherwise reload everything
      if (filePath) {
        useNotesStore.getState().syncNote(filePath)
      } else {
        loadNotes()
        loadGroups()
        loadTemplates()
        loadSectionTagColors()
        // Synced appearance/editor settings (ui-settings.json) — re-apply after
        // a pull or when another window changes them. Read-only, so no loop.
        useThemeStore.getState().reloadUiSettings()
        useEditorSettingsStore.getState().reloadUiSettings()
      }
    })
    // Notes main moved to the local archive leave the store right away (the reload
    // that follows would keep them when the notes dir ended up empty). MainApp also
    // backs the sticky windows, so this covers them too.
    const unbindArchived = bindArchivedNotes()

    return () => {
      unbindNew()
      unbindUpdate()
      unbindArchived()
    }
  }, [createNote, loadNotes, loadGroups, loadTemplates, loadSectionTagColors])

  // groups.json / folders.json / note-order.json changed outside the app (CLI):
  // reload only the groups store, or the next group action would rewrite the
  // whole list from memory and undo the external change.
  useEffect(() => {
    if (!window.noteflow?.onGroupsUpdated) return
    return window.noteflow.onGroupsUpdated(() => { void loadGroups() })
  }, [loadGroups])

  // ── Resize drag handlers ──────────────────────────────────────────────────
  const handleDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    isDragging.current = true
    dragStartX.current = e.clientX
    dragStartW.current = sidebarWidth
    setIsSidebarDragging(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [sidebarWidth])

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isDragging.current) return
      const delta = e.clientX - dragStartX.current
      const next = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, dragStartW.current + delta))
      setSidebarWidth(next)
    }
    const onUp = () => {
      if (!isDragging.current) return
      isDragging.current = false
      setIsSidebarDragging(false)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean; noteId?: string }>).detail
      startTransition(() => {
        if (detail?.active) {
          setDraggingNoteId(detail.noteId ?? null)
        } else {
          setDraggingNoteId(null)
          setEditorDropActive(false)
          setStickyDropActive(false)
        }
      })
    }

    window.addEventListener('noteflow:note-drag', handler)
    return () => window.removeEventListener('noteflow:note-drag', handler)
  }, [])

  // Panes are keyed by paneId (not note id): the same note may be open in several
  // panes, each on its own section — see lib/paneUtils.ts.
  const visiblePanes = useMemo<OpenPane[]>(() => {
    const existingIds = new Set(notes.map((note) => note.id))
    const validOpen = openPanes.filter((p) => existingIds.has(p.noteId))
    if (validOpen.length > 0) return validOpen
    if (activeNoteId && existingIds.has(activeNoteId)) return [{ paneId: activePaneId ?? 'main', noteId: activeNoteId }]
    return []
  }, [notes, openPanes, activeNoteId, activePaneId])
  const visiblePaneIds = useMemo(() => visiblePanes.map((p) => p.paneId), [visiblePanes])

  // Panes default to auto-fill (flex) and only get a stored width once the user
  // resizes one by hand. So we never seed defaults here — we only prune entries
  // for panes that are no longer visible.
  useEffect(() => {
    setPaneWidths((prev) => {
      let changed = false
      const next: Record<string, number> = { ...prev }

      for (const id of Object.keys(next)) {
        if (!visiblePaneIds.includes(id)) {
          delete next[id]
          changed = true
        }
      }

      return changed ? next : prev
    })
  }, [visiblePaneIds])

  const refreshPaneOverflowState = useCallback(() => {
    const mainScroller = paneScrollRef.current
    if (!mainScroller) return

    const scrollWidth = mainScroller.scrollWidth
    const clientWidth = mainScroller.clientWidth
    setHasPaneOverflow(scrollWidth > clientWidth + 1)
  }, [])

  useEffect(() => {
    const raf = window.requestAnimationFrame(refreshPaneOverflowState)
    return () => window.cancelAnimationFrame(raf)
  }, [refreshPaneOverflowState, visiblePaneIds, paneWidths, sidebarPinned, brainSidebarVisible, sidebarWidth, isLoading])

  useEffect(() => {
    const onResize = () => refreshPaneOverflowState()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [refreshPaneOverflowState])

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const resizing = paneResizeRef.current
      if (!resizing) return
      const delta = e.clientX - resizing.startX
      const nextWidth = Math.min(PANE_MAX_WIDTH, Math.max(PANE_MIN_WIDTH, resizing.startWidth + delta))
      setPaneWidths((prev) => {
        if (prev[resizing.paneId] === nextWidth) return prev
        return { ...prev, [resizing.paneId]: nextWidth }
      })
    }

    const onUp = () => {
      if (!paneResizeRef.current) return
      paneResizeRef.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.requestAnimationFrame(refreshPaneOverflowState)
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [refreshPaneOverflowState])

  const beginPaneResize = useCallback((e: React.MouseEvent<HTMLElement>, paneId: string) => {
    e.preventDefault()
    e.stopPropagation()
    // Auto panes have no stored width, so we seed the drag from the real rendered
    // width of the <section> — otherwise the pane would jump to PANE_DEFAULT_WIDTH
    // the moment the drag pins it. Fall back to the stored/default width if the
    // element can't be measured for some reason.
    const paneEl = document.querySelector(`[data-pane-id="${CSS.escape(paneId)}"]`)
    const measured = paneEl?.getBoundingClientRect().width
    const startWidth = typeof measured === 'number' && measured > 0
      ? Math.min(PANE_MAX_WIDTH, Math.max(PANE_MIN_WIDTH, measured))
      : paneWidths[paneId] ?? PANE_DEFAULT_WIDTH
    paneResizeRef.current = { paneId, startX: e.clientX, startWidth }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [paneWidths])

  const extractDraggedNoteId = useCallback((e: React.DragEvent) => {
    const noteId = e.dataTransfer.getData('application/x-noteflow-note-id') || e.dataTransfer.getData('text/plain') || draggingNoteId
    if (!noteId) return null
    return notes.some((n) => n.id === noteId) ? noteId : null
  }, [notes, draggingNoteId])

  const clearDropUi = useCallback(() => {
    setDraggingNoteId(null)
    setEditorDropActive(false)
    setStickyDropActive(false)
  }, [])

  const extractDraggedPaneId = useCallback((e: React.DragEvent) => {
    const paneId = e.dataTransfer.getData('application/x-noteflow-pane-id') || draggingPaneId
    if (!paneId) return null
    return visiblePaneIds.includes(paneId) ? paneId : null
  }, [visiblePaneIds, draggingPaneId])

  const getPaneDropIndexFromPointer = useCallback((clientX: number) => {
    const container = paneContainerRef.current
    if (!container) return visiblePaneIds.length

    const paneElements = Array.from(container.querySelectorAll<HTMLElement>('[data-pane-id]'))
    for (let i = 0; i < paneElements.length; i += 1) {
      const rect = paneElements[i].getBoundingClientRect()
      const midpoint = rect.left + rect.width / 2
      if (clientX < midpoint) return i
    }

    return paneElements.length
  }, [visiblePaneIds.length])

  const handlePaneDragStart = useCallback((e: React.DragEvent<HTMLElement>, paneId: string) => {
    e.dataTransfer.setData('application/x-noteflow-pane-id', paneId)
    e.dataTransfer.effectAllowed = 'move'
    setDraggingPaneId(paneId)
    setPaneDropIndex(null)
  }, [])

  const handlePaneDragEnd = useCallback(() => {
    setDraggingPaneId(null)
    setPaneDropIndex(null)
  }, [])

  const handlePaneContainerDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    const draggedId = extractDraggedPaneId(e)
    if (!draggedId) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    const nextIndex = getPaneDropIndexFromPointer(e.clientX)
    if (paneDropIndex !== nextIndex) setPaneDropIndex(nextIndex)
  }, [extractDraggedPaneId, getPaneDropIndexFromPointer, paneDropIndex])

  const handlePaneContainerDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    const draggedId = extractDraggedPaneId(e)
    if (!draggedId) return
    e.preventDefault()
    e.stopPropagation()
    const targetIndex = paneDropIndex ?? getPaneDropIndexFromPointer(e.clientX)
    reorderPane(draggedId, targetIndex)
    setDraggingPaneId(null)
    setPaneDropIndex(null)
  }, [extractDraggedPaneId, paneDropIndex, getPaneDropIndexFromPointer, reorderPane])

  const handlePaneContainerDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null
    if (next && e.currentTarget.contains(next)) return
    setPaneDropIndex(null)
  }, [])

  const handleEditorDragOver = useCallback((e: React.DragEvent<HTMLElement>) => {
    const noteId = extractDraggedNoteId(e)
    if (!noteId) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!editorDropActive) setEditorDropActive(true)
  }, [extractDraggedNoteId, editorDropActive])

  const handleEditorDragLeave = useCallback((e: React.DragEvent<HTMLElement>) => {
    const next = e.relatedTarget as Node | null
    if (next && e.currentTarget.contains(next)) return
    setEditorDropActive(false)
  }, [])

  const handleEditorDrop = useCallback((e: React.DragEvent<HTMLElement>) => {
    const noteId = extractDraggedNoteId(e)
    if (!noteId) return
    e.preventDefault()
    openNoteInSplit(noteId)
    clearDropUi()
  }, [extractDraggedNoteId, openNoteInSplit, clearDropUi])

  const handleStickyDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    const noteId = extractDraggedNoteId(e)
    if (!noteId) return
    e.preventDefault()
    e.stopPropagation()
    const note = notes.find((n) => n.id === noteId)
    const firstSectionId = note?.sections[0]?.id
    if (firstSectionId) {
      window.noteflow.openSticky(noteId, firstSectionId)
    }
    clearDropUi()
  }, [extractDraggedNoteId, notes, clearDropUi])

  const sidebarFloating = agentsViewOpen ? !agentsSidebarPinned : !brainViewOpen && !sidebarPinned
  const sidebarDocked = brainOwnSidebar ? brainSidebarVisible : !sidebarFloating
  // The AI chat sidebar only floats over the plain editor (not the brain / overviews).
  const editorViewShown = !contentPlace && !brainViewOpen && !noteViewId
  // …and never with the assistant turned off (Settings → AI → "Off").
  const assistantOff = useAiChatStore((s) => s.assistantOff)

  if (isSticky) {
    return (
      <ErrorBoundary>
        <HoverPreviewProvider>
          <StickyApp />
        </HoverPreviewProvider>
      </ErrorBoundary>
    )
  }

  return (
    <ErrorBoundary>
    <HoverPreviewProvider>
    <div className="flex flex-col h-screen bg-surface-0 text-text overflow-hidden">
      <TitleBar />

      <div ref={contentRowRef} className="flex flex-1 overflow-hidden relative">
        {/* ── Sidebar ───────────────────────────────────────────────────
            Docked (pinned) or floating over the content (SidebarShell). The
            brain alone keeps its own show/hide sidebar and never floats; the
            agents view floats / docks like the editor, with its own mode. */}
        <SidebarShell
          containerRef={contentRowRef}
          floating={sidebarFloating}
          visible={brainOwnSidebar ? brainSidebarVisible : true}
          width={sidebarWidth}
          animate={sidebarAnimate && !isSidebarDragging}
        >
          {(onMiniRows) => (
            <Sidebar
              pinned={!sidebarFloating}
              onTogglePinned={
                brainOwnSidebar ? () => setBrainSidebarVisible(false)
                  : agentsViewOpen ? toggleAgentsSidebarPinned
                    : toggleSidebarPinned
              }
              hideOnly={brainOwnSidebar}
              onMiniRows={sidebarFloating ? onMiniRows : undefined}
            />
          )}
        </SidebarShell>

        {/* Drag handle */}
        {sidebarDocked && (
          <div
            onMouseDown={handleDragStart}
            className="w-1 flex-shrink-0 cursor-col-resize bg-[rgb(var(--bg-editor))] hover:bg-text/30 active:bg-text/50
                       transition-colors group relative z-10"
            title={t.shell.dragToResize}
          />
        )}

        {/* ── Brain view: show its hidden notes sidebar ──────────────── */}
        {brainOwnSidebar && !brainSidebarVisible && (
          <button
            onClick={() => setBrainSidebarVisible(true)}
            title={t.shell.showNotes}
            className="flex-shrink-0 flex items-center justify-center h-full w-6
                       text-text-muted/40 hover:text-text-muted hover:bg-surface-2
                       border-r border-border transition-colors"
          >
            <PanelLeftOpen size={14} />
          </button>
        )}

        {/* ── Main editor ──────────────────────────────────────────── */}
        <main
          className={`flex-1 overflow-hidden relative pr-1 ${editorDropActive ? 'ring-1 ring-inset ring-text/30' : ''}${
            sidebarFloating ? ' sidebar-floating' : ''
          }`}
          style={{
            background: 'rgb(var(--bg-editor))',
            // Room the text keeps on the left for the floating sidebar's mini-view (index.css).
            '--mini-sidebar-reserve': `${MINI_SIDEBAR_RESERVE}px`,
          } as React.CSSProperties}
          onDragOver={handleEditorDragOver}
          onDragLeave={handleEditorDragLeave}
          onDrop={handleEditorDrop}
        >
          {contentPlace ? (
            // Not keyed by place: changing place keeps the selected note when it's still listed.
            <ContentView place={contentPlace} onClose={() => closeFullView()} />
          ) : brainViewOpen ? (
            <BrainView onClose={() => setBrainView(false)} />
          ) : noteViewId ? (
            <NoteOverview key={noteViewId} noteId={noteViewId} onClose={() => closeFullView()} />
          ) : isLoading && !notesLoadedOnce && notes.length === 0 ? (
            // Only show the full-screen spinner on the very first load (nothing to
            // show yet). A background reload triggered by sync keeps the previous
            // notes in memory until it finishes, so we must NOT unmount the editor
            // here — doing so remounts a fresh TipTap instance and resets scroll +
            // focus to the top, which is the "the note resets when it syncs" bug.
            // Nor on a reload with an empty store (after deleting the last note).
            <div className="flex flex-col items-center justify-center h-full gap-3">
              <div className="w-5 h-5 border-2 border-text/20 border-t-text rounded-full animate-spin" />
              <div className="text-xs font-mono text-text-muted">{t.shell.loadingNotes}</div>
            </div>
          ) : (
            visiblePanes.length <= 1 ? (
              <NoteEditor noteId={visiblePanes[0]?.noteId} paneId={visiblePanes[0]?.paneId} aiChatButton />
            ) : (
              <div className="h-full min-h-0 flex flex-col">
                <div
                  ref={paneScrollRef}
                  className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden"
                >
                  <div
                    ref={paneContainerRef}
                    onDragOver={handlePaneContainerDragOver}
                    onDrop={handlePaneContainerDrop}
                    onDragLeave={handlePaneContainerDragLeave}
                    className="h-full min-w-full flex relative"
                  >
                    {visiblePanes.map((pane, index) => {
                      const { paneId, noteId } = pane
                      const paneNote = notes.find((n) => n.id === noteId)
                      const noteTitle = paneNote?.title?.trim() || t.common.untitled
                      // Same note in several panes → "Note · Section" tells them apart.
                      const sharesNote = visiblePanes.some((p) => p.paneId !== paneId && p.noteId === noteId)
                      const paneSectionName = sharesNote
                        ? paneNote?.sections.find((s) => s.id === pane.sectionId)?.name
                        : undefined
                      const paneTitle = paneSectionName ? `${noteTitle} · ${paneSectionName}` : noteTitle
                      // A pane is "pinned" once the user has resized it by hand
                      // (it then has a stored width). Otherwise it stays "auto" and
                      // shares the available width via flexbox, recomputed natively
                      // on every render / window resize.
                      const pinnedWidth = paneWidths[paneId]
                      const paneStyle: React.CSSProperties = typeof pinnedWidth === 'number'
                        ? { width: `${pinnedWidth}px`, minWidth: `${PANE_MIN_WIDTH}px`, flexGrow: 0, flexShrink: 0 }
                        : { flex: '1 1 0', minWidth: `${PANE_MIN_WIDTH}px` }
                      return (
                        <section
                          key={paneId}
                          data-pane-id={paneId}
                          style={paneStyle}
                          className={`relative h-full flex flex-col border-r border-border/70 last:border-r-0 ${
                            paneId === activePaneId ? 'ring-1 ring-inset ring-text/20' : ''
                          } ${
                            draggingPaneId === paneId ? 'opacity-70' : ''
                          }`}
                        >
                          {draggingPaneId && paneDropIndex === index && (
                            <div className="absolute inset-y-1 -left-[3px] w-[6px] rounded bg-text/15 border border-text/40 pointer-events-none" />
                          )}
                          <div className="h-9 px-2 border-b border-border/70 bg-surface-1/70 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono text-text-muted truncate" title={paneTitle}>
                              {paneTitle}
                            </span>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <button
                                draggable
                                onDragStart={(e) => handlePaneDragStart(e, paneId)}
                                onDragEnd={handlePaneDragEnd}
                                onClick={(e) => e.preventDefault()}
                                className="px-2 py-1 rounded border border-text/20 bg-surface-2 text-text hover:bg-surface-3 hover:border-text/30 cursor-grab active:cursor-grabbing transition-colors inline-flex items-center gap-1"
                                title={t.shell.reorderColumns}
                              >
                                <GripVertical size={13} />
                                <span className="text-[10px] font-mono hidden xl:inline">{t.shell.drag}</span>
                              </button>
                              <button
                                onClick={() => closePane(paneId)}
                                className="px-2 py-1 rounded border border-red/40 bg-red/15 text-red hover:bg-red/25 hover:border-red/70 transition-colors"
                                title={t.shell.closePane}
                              >
                                <X size={13} />
                              </button>
                            </div>
                          </div>
                          <div className="flex-1 min-h-0">
                            <NoteEditor noteId={noteId} paneId={paneId} aiChatButton={index === visiblePanes.length - 1} />
                          </div>

                          <div
                            onMouseDown={(e) => beginPaneResize(e, paneId)}
                            className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-text/20 active:bg-text/35 transition-colors z-20"
                            title={t.shell.resizeColumn}
                          />
                        </section>
                      )
                    })}

                    {draggingPaneId && paneDropIndex === visiblePanes.length && (
                      <div className="absolute inset-y-1 right-0 w-[6px] rounded bg-text/15 border border-text/40 pointer-events-none" />
                    )}
                  </div>
                </div>

                {hasPaneOverflow && (
                  <div className="h-6 border-t border-border/70 bg-surface-1/70 flex items-center justify-center px-3">
                    <span className="text-[10px] font-mono text-text-muted/60">
                      {t.shell.paneOverflowHint}
                    </span>
                  </div>
                )}
              </div>
            )
          )}

          {draggingNoteId && !contentPlace && !noteViewId && !brainViewOpen && (
            <>
              <div
                className={`absolute inset-5 z-20 pointer-events-none rounded-lg border-2 border-dashed transition-colors ${
                  editorDropActive
                    ? 'border-text/40 bg-text/[0.08]'
                    : 'border-border/80 bg-surface-1/20'
                }`}
              />

              <div className="absolute top-3 left-3 z-30 pointer-events-none px-2 py-1 rounded border border-text/20 bg-surface-1/90 text-[10px] font-mono text-text-muted">
                {t.shell.dropInEditor}
              </div>

              <div
                className={`absolute bottom-4 right-4 z-40 pointer-events-auto px-3 py-2 rounded border text-xs font-mono transition-colors ${
                  stickyDropActive
                    ? 'border-text/30 bg-surface-2 text-text'
                    : 'border-border bg-surface-1/95 text-text-muted'
                }`}
                onDragOver={(e) => {
                  const noteId = extractDraggedNoteId(e)
                  if (!noteId) return
                  e.preventDefault()
                  e.stopPropagation()
                  e.dataTransfer.dropEffect = 'copy'
                  if (!stickyDropActive) setStickyDropActive(true)
                }}
                onDragLeave={(e) => {
                  const next = e.relatedTarget as Node | null
                  if (next && e.currentTarget.contains(next)) return
                  setStickyDropActive(false)
                }}
                onDrop={handleStickyDrop}
              >
                {t.shell.dragToSeparateWindow}
              </div>
            </>
          )}
        </main>

        {/* AI chat floating over the right of the editor — sibling of <main>, like the floating
            notes sidebar, so its drops never reach the "drop a note in the editor" handler. */}
        <AiChatSidebar containerRef={contentRowRef} active={editorViewShown && !assistantOff} />
      </div>

      <CommandPalette />
      {/* Linked notes: "Link file…" picker, text-file drops from the OS, file re-checks on focus. */}
      <LinkedNotesHost />
      {/* "What's new" tour: startup popup + the tour opened from Settings / the palette (main window only). */}
      <WhatsNewHost />
      {/* Drawing blocks: the Excalidraw overlay, lazy-loaded on first use. Not in stickies: they show
          a drawing as text and can't edit it. */}
      {!isSticky && <DrawingOverlayHost />}
    </div>
    </HoverPreviewProvider>
    </ErrorBoundary>
  )
}

export default App
