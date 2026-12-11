import { create } from 'zustand'
import type { UiSettings } from '../types'

// Editor settings are SYNCED across devices via the `editor` slice of
// ui-settings.json in the notes dir (see src/types UiSettings and
// electron/uiSettings.ts). The localStorage keys below are the LEGACY
// per-device store: still dual-written (downgrade-safe) and used as fallback +
// one-time seed when the synced file doesn't have the `editor` key yet.
const STORAGE_KEY = 'noteflow-font-size'
const DEFAULT_SIZE = 13

const FONT_FAMILY_KEY = 'noteflow-font-family'
const DEFAULT_FONT = 'inter' as const
export type FontFamily = 'mono' | 'inter'

/**
 * CSS font stack for the editor's font setting. The single source for every surface
 * that shows note content in the editor font: the TipTap editor and the raw textarea
 * (NoteEditor), plus the read-only previews (note overview grid, the section preview
 * card of the hover and Brain previews, the content view's preview pane), which set it
 * as `--prose-font-family` since they render outside the editor.
 */
export function proseFontStack(fontFamily: FontFamily): string {
  return fontFamily === 'inter' ? "'Inter', sans-serif" : "'JetBrains Mono', 'Fira Code', monospace"
}

const READABLE_WIDTH_KEY = 'noteflow-readable-width'

// Floating table of contents (EditorToc). Added after the synced file existed,
// so it has no legacy localStorage key: absent from the file = default (on).
const DEFAULT_SHOW_TOC = true

// "Move checked items to the bottom" of task lists (taskToggle.ts). Same as the
// TOC: no legacy key; absent from the file = default (off).
const DEFAULT_MOVE_CHECKED_TO_BOTTOM = false

// Progress rail in the left margin of each checklist (TaskProgress.ts), Readable
// width only. Purely additive: no legacy key; absent from the file = default (on).
const DEFAULT_SHOW_TASK_PROGRESS = true
/** What a sidebar click opens on a note with more than one section (Sidebar.tsx). */
export type NoteClickOpens = 'editor' | 'overview'
// No legacy key either; absent from the file = the editor (the original behaviour).
const DEFAULT_NOTE_CLICK_OPENS: NoteClickOpens = 'editor'

/** The formatting toolbar of Markdown mode: a row under the note title, or folded into a tag
 *  beside the cursor line (EditorToolbar.tsx / ToolbarLineTag.tsx). */
export type ToolbarMode = 'pinned' | 'folded'
// Per device, NOT synced (not in ui-settings.json): how much chrome a screen wants is a
// property of that screen. Only 'folded' is stored; absent = 'pinned' (the original toolbar).
// Other windows of this device follow it through the `storage` event below.
const TOOLBAR_MODE_KEY = 'noteflow-formatting-toolbar'

function readToolbarMode(): ToolbarMode {
  try {
    return localStorage.getItem(TOOLBAR_MODE_KEY) === 'folded' ? 'folded' : 'pinned'
  } catch {
    return 'pinned'
  }
}

function clampSize(size: number): number {
  return Math.min(24, Math.max(10, Math.round(size)))
}

/** Synced ui-settings.json contents, or {} when the bridge is missing (tests). */
function readUiSettings(): UiSettings {
  try {
    return window.noteflow?.getUiSettings?.() ?? {}
  } catch {
    return {}
  }
}

interface EditorSettingsState {
  fontSize: number
  setFontSize: (size: number) => void
  changeFontSize: (delta: number) => void
  resetFontSize: () => void
  fontFamily: FontFamily
  setFontFamily: (f: FontFamily) => void
  readableWidth: boolean
  setReadableWidth: (v: boolean) => void
  showToc: boolean
  setShowToc: (v: boolean) => void
  moveCheckedToBottom: boolean
  setMoveCheckedToBottom: (v: boolean) => void
  showTaskProgress: boolean
  setShowTaskProgress: (v: boolean) => void
  noteClickOpens: NoteClickOpens
  setNoteClickOpens: (v: NoteClickOpens) => void
  toolbarMode: ToolbarMode
  setToolbarMode: (v: ToolbarMode) => void
  /**
   * Re-reads the `editor` slice of ui-settings.json and re-applies it
   * (idempotent, NEVER writes back). Called after a sync pull or when another
   * window changes the settings.
   */
  reloadUiSettings: () => void
}

// Initial values: the synced file wins field by field; fields it doesn't have
// fall back to the legacy localStorage keys. If legacy had anything the file
// lacks, seed it once so it starts syncing (mirrors themeStore.initTheme).
function readInitial(): {
  fontSize: number
  fontFamily: FontFamily
  readableWidth: boolean
  showToc: boolean
  moveCheckedToBottom: boolean
  showTaskProgress: boolean
  noteClickOpens: NoteClickOpens
} {
  const ed = readUiSettings().editor ?? {}
  const legacySize = localStorage.getItem(STORAGE_KEY)
  const legacyFamily = localStorage.getItem(FONT_FAMILY_KEY) as FontFamily | null
  const legacyWidth = localStorage.getItem(READABLE_WIDTH_KEY)

  const fontSize =
    typeof ed.fontSize === 'number' ? clampSize(ed.fontSize) : parseInt(legacySize ?? String(DEFAULT_SIZE))
  const fontFamily = ed.fontFamily ?? legacyFamily ?? DEFAULT_FONT
  const readableWidth = typeof ed.readableWidth === 'boolean' ? ed.readableWidth : legacyWidth !== '0'
  const showToc = typeof ed.showToc === 'boolean' ? ed.showToc : DEFAULT_SHOW_TOC
  const moveCheckedToBottom =
    typeof ed.moveCheckedToBottom === 'boolean' ? ed.moveCheckedToBottom : DEFAULT_MOVE_CHECKED_TO_BOTTOM
  const showTaskProgress =
    typeof ed.showTaskProgress === 'boolean' ? ed.showTaskProgress : DEFAULT_SHOW_TASK_PROGRESS
  const noteClickOpens = ed.noteClickOpens ?? DEFAULT_NOTE_CLICK_OPENS

  // Seed only values that will SURVIVE main's sanitizer (finite size, known
  // family) — an invalid legacy value would be dropped on write, the field
  // would never land in the file and the seed would re-fire on every launch.
  const seed: NonNullable<UiSettings['editor']> = {}
  if (ed.fontSize === undefined && legacySize !== null && Number.isFinite(fontSize)) seed.fontSize = fontSize
  if (ed.fontFamily === undefined && (legacyFamily === 'inter' || legacyFamily === 'mono')) seed.fontFamily = legacyFamily
  if (ed.readableWidth === undefined && legacyWidth !== null) seed.readableWidth = readableWidth
  if (Object.keys(seed).length > 0) void window.noteflow?.setUiSettings?.({ editor: seed })

  return { fontSize, fontFamily, readableWidth, showToc, moveCheckedToBottom, showTaskProgress, noteClickOpens }
}

const initial = readInitial()

export const useEditorSettingsStore = create<EditorSettingsState>((set, get) => ({
  fontSize: initial.fontSize,

  setFontSize: (size) => {
    const clamped = clampSize(size)
    localStorage.setItem(STORAGE_KEY, String(clamped)) // legacy dual-write
    void window.noteflow?.setUiSettings?.({ editor: { fontSize: clamped } })
    set({ fontSize: clamped })
  },

  changeFontSize: (delta) => get().setFontSize(get().fontSize + delta),

  resetFontSize: () => get().setFontSize(DEFAULT_SIZE),

  fontFamily: initial.fontFamily,

  setFontFamily: (f) => {
    localStorage.setItem(FONT_FAMILY_KEY, f) // legacy dual-write
    void window.noteflow?.setUiSettings?.({ editor: { fontFamily: f } })
    set({ fontFamily: f })
  },

  readableWidth: initial.readableWidth,

  setReadableWidth: (v) => {
    localStorage.setItem(READABLE_WIDTH_KEY, v ? '1' : '0') // legacy dual-write
    void window.noteflow?.setUiSettings?.({ editor: { readableWidth: v } })
    set({ readableWidth: v })
  },

  showToc: initial.showToc,

  setShowToc: (v) => {
    void window.noteflow?.setUiSettings?.({ editor: { showToc: v } })
    set({ showToc: v })
  },

  moveCheckedToBottom: initial.moveCheckedToBottom,

  setMoveCheckedToBottom: (v) => {
    void window.noteflow?.setUiSettings?.({ editor: { moveCheckedToBottom: v } })
    set({ moveCheckedToBottom: v })
  },

  showTaskProgress: initial.showTaskProgress,

  setShowTaskProgress: (v) => {
    void window.noteflow?.setUiSettings?.({ editor: { showTaskProgress: v } })
    set({ showTaskProgress: v })
  },

  noteClickOpens: initial.noteClickOpens,

  setNoteClickOpens: (v) => {
    void window.noteflow?.setUiSettings?.({ editor: { noteClickOpens: v } })
    set({ noteClickOpens: v })
  },

  toolbarMode: readToolbarMode(),

  setToolbarMode: (v) => {
    if (v === 'folded') localStorage.setItem(TOOLBAR_MODE_KEY, 'folded')
    else localStorage.removeItem(TOOLBAR_MODE_KEY)
    set({ toolbarMode: v })
  },

  reloadUiSettings: () => {
    // Read-only path: fields absent from the file keep the current in-memory
    // value (no legacy fallback, no seed) so a pull can never trigger a write.
    const ed = readUiSettings().editor
    if (!ed) return
    const patch: Partial<Pick<
      EditorSettingsState,
      'fontSize' | 'fontFamily' | 'readableWidth' | 'showToc' | 'moveCheckedToBottom' | 'showTaskProgress'
      | 'noteClickOpens'
    >> = {}
    if (typeof ed.fontSize === 'number') patch.fontSize = clampSize(ed.fontSize)
    if (ed.fontFamily) patch.fontFamily = ed.fontFamily
    if (typeof ed.readableWidth === 'boolean') patch.readableWidth = ed.readableWidth
    if (typeof ed.showToc === 'boolean') patch.showToc = ed.showToc
    if (typeof ed.moveCheckedToBottom === 'boolean') patch.moveCheckedToBottom = ed.moveCheckedToBottom
    if (typeof ed.showTaskProgress === 'boolean') patch.showTaskProgress = ed.showTaskProgress
    if (ed.noteClickOpens) patch.noteClickOpens = ed.noteClickOpens
    set(patch)
  },
}))

// Another window of this device changed the toolbar mode (the event never fires in the
// window that wrote it).
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === TOOLBAR_MODE_KEY) useEditorSettingsStore.setState({ toolbarMode: readToolbarMode() })
  })
}
