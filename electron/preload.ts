import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'
// Type-only import (erased at compile time — the preload runs sandboxed, with
// no Node/module loading beyond electron itself).
import type { AccountErrorCode } from './account'
import type { LinkedNoteWire, LinkedWriteResult, LinkError, LinkedMetaPatch } from './linkedNotes'
import type { FeedbackSendResult } from './feedbackLogic'
import type { CliConnectResult, CliConnectStatus } from './cliConnectLogic'
import type { CloudVersionTarget, CloudVersionsListResult, CloudVersionGetResult, CloudVersionsSnapshotResult } from './cloudVersionsLogic'
import type { AgentTaskSettings } from './agentTasks'
import type { AgentAppResult, AgentPreflightResult, AgentTerminalResult } from './agentRunIo'
import type { AgentRemoteAgent, AgentRemoteHostView, AgentRemoteView } from './agentRemote'
import type { AgentRemoteRequestCode } from './agentRemoteHost'
import type { GpuStatus } from './gpuStatus'
import type { SpellcheckStatus } from './spellcheck'

/** 'agent-remote:get': the host's settings (no secret) + names of the known hosts. */
type AgentRemoteInfo = AgentRemoteView & { hosts: Record<string, string> }

export type NoteDirRecord = {
  dir: string
  path: string
  noteMd: string
  sections: { file: string; content: string }[]
}

export type NoteWritePayload = {
  dir: string
  files: Record<string, string>
  deleteFiles: string[]
  expectNoteMd?: string
  expectFiles?: Record<string, string>
}

export type FsResult = { ok: boolean; error?: string }

// Synced appearance + editor settings (ui-settings.json at the root of the notes
// dir). Mirror of UiSettings in electron/uiSettings.ts and src/types/index.ts.
export type UiSettingsPayload = {
  theme?: string
  lastDarkThemeId?: string
  lastLightThemeId?: string
  appFont?: string | null
  accent?: string | null
  editorColors?: Partial<Record<'h1' | 'h2' | 'h3' | 'italic' | 'inlineCode' | 'codeAccent', string | null>>
  editor?: {
    fontSize?: number
    fontFamily?: 'inter' | 'mono'
    readableWidth?: boolean
    showToc?: boolean
    moveCheckedToBottom?: boolean
    showTaskProgress?: boolean
    noteClickOpens?: 'editor' | 'overview'
  }
  agentTasks?: {
    enabled?: boolean
  }
}

type StickyPillSize = { width: number; height: number; slot: number }

function pillSizeToDip({ width, height, slot }: StickyPillSize): StickyPillSize {
  const zoom = webFrame.getZoomFactor()
  return { width: Math.ceil(width * zoom), height: Math.round(height * zoom), slot: Math.round(slot * zoom) }
}

const api = {
  // Identification
  windowId: (): number => ipcRenderer.sendSync('window:get-id'),

  // Platform — lets the renderer adapt shortcut labels (⌘ vs Ctrl), etc.
  platform: process.platform as NodeJS.Platform,

  // Real hardware info from the Node side (os module). Read synchronously from the
  // main process at preload load so the renderer can access it without async IPC: the
  // Brain store needs it at import time to decide 2D vs 3D. It must come from main
  // because the preload runs sandboxed (Electron 35 default) and node:os is not
  // available there. The browser's navigator.hardwareConcurrency (logical threads)
  // and navigator.deviceMemory (coarse, power-of-two, capped ~8) are too blunt to spot
  // low-power laptop chips; os.cpus() exposes the CPU model (with base clock) and
  // os.totalmem() the real RAM.
  hardware: ipcRenderer.sendSync('app:get-hardware'),

  // Name of the user's home folder (basename of ~), static: read once here so the sidebar
  // footer's identity line needs no IPC round-trip.
  systemUserName: ipcRenderer.sendSync('app:get-user-name') as string,

  // GPU acceleration as main sees it (electron/gpuStatus.ts): the brain shows its 2D view while
  // WebGL runs in software. The event fires only when it changes (a GPU crash, the fallback).
  getGpuStatus: (): Promise<GpuStatus> => ipcRenderer.invoke('gpu:get-status'),
  onGpuStatusChanged: (callback: (status: GpuStatus) => void) => {
    const wrapper = (_event: unknown, status: GpuStatus) => callback(status)
    ipcRenderer.on('gpu:status-changed', wrapper)
    return () => ipcRenderer.removeListener('gpu:status-changed', wrapper)
  },
  // Quit for real and start NoteFlow again (e.g. to get the GPU back).
  relaunchApp: (): Promise<void> => ipcRenderer.invoke('app:relaunch'),

  // File system (folder-per-note: one dir per note, one .md per section)
  readAllNotes: (): Promise<NoteDirRecord[]> => ipcRenderer.invoke('fs:read-all-notes'),
  readNoteDir: (dir: string): Promise<NoteDirRecord | null> => ipcRenderer.invoke('fs:read-note-dir', dir),
  writeNote: (payload: NoteWritePayload): Promise<FsResult & { changed?: boolean; gone?: boolean }> =>
    ipcRenderer.invoke('fs:write-note', payload),
  deleteNote: (dir: string): Promise<FsResult> => ipcRenderer.invoke('fs:delete-note', dir),
  getNotesDir: (): Promise<string> => ipcRenderer.invoke('fs:notes-dir'),
  openNotesFolder: (): Promise<void> => ipcRenderer.invoke('app:open-notes-folder'),
  chooseNotesDir: (): Promise<string | null> => ipcRenderer.invoke('app:choose-notes-dir'),

  // Linked notes (external text files edited in place — electron/linkedNotes.ts). Main only
  // writes to files in its registry (by id); paths are validated there.
  linkedList: (): Promise<LinkedNoteWire[]> => ipcRenderer.invoke('linked:list'),
  linkedGet: (idOrPath: string): Promise<LinkedNoteWire | null> => ipcRenderer.invoke('linked:get', idOrPath),
  linkedPickFiles: (opts: { multi: boolean; markdown?: boolean }): Promise<string[]> => ipcRenderer.invoke('linked:pick-files', opts),
  linkedLink: (paths: string[]): Promise<{ linked: LinkedNoteWire[]; existing: LinkedNoteWire[]; errors: Array<{ path: string; error: LinkError }> }> =>
    ipcRenderer.invoke('linked:link', paths),
  linkedRelocate: (id: string, newPath: string): Promise<{ ok: true; note: LinkedNoteWire } | { ok: false; error: LinkError | 'notLinked' }> =>
    ipcRenderer.invoke('linked:relocate', id, newPath),
  linkedUnlink: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('linked:unlink', id),
  linkedUpdateMeta: (id: string, patch: LinkedMetaPatch): Promise<LinkedNoteWire | null> => ipcRenderer.invoke('linked:update-meta', id, patch),
  linkedWrite: (id: string, body: string, baseHash: string | null): Promise<LinkedWriteResult> =>
    ipcRenderer.invoke('linked:write', id, body, baseHash),
  linkedSaveAsset: (id: string, name: string, mime: string, data: Uint8Array): Promise<{ ok: true; relPath: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('linked:save-asset', id, name, mime, data),
  linkedShowInFolder: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('linked:show-in-folder', id),
  linkedRecheck: (): Promise<void> => ipcRenderer.invoke('linked:recheck'),
  // A relative image of a linked note as a data URI (copying it into a regular note), or null.
  linkedAssetDataUri: (id: string, src: string): Promise<string | null> => ipcRenderer.invoke('linked:asset-data-uri', id, src),
  // Unwritten edits kept in userData across restarts (null = in sync again).
  linkedSetDraft: (id: string, draft: { body: string; baseHash: string | null } | null): Promise<void> =>
    ipcRenderer.invoke('linked:set-draft', id, draft),
  // "Open with NoteFlow": files main linked from the OS (as transient notes) for the main window
  // to open, and .noteflow exports it read for the window to import — taken once —, keeping a transient note, and discarding one the window closed (main
  // refuses if it has unwritten edits or a sticky / section window shows it).
  linkedTakeOpenRequests: (): Promise<{ ids: string[]; imports: Array<{ path: string; file: { version: 2; exported: string; app: 'noteflow'; notes: Array<{ dir: string; files: Record<string, string> }> } }>; errors: Array<{ path: string; error: LinkError | 'unreadable' | 'invalidExport' }> }> =>
    ipcRenderer.invoke('linked:take-open-requests'),
  linkedKeep: (id: string): Promise<LinkedNoteWire | null> => ipcRenderer.invoke('linked:keep', id),
  linkedDiscardTransient: (id: string): Promise<{ discarded: boolean }> => ipcRenderer.invoke('linked:discard-transient', id),
  onLinkedOpenRequested: (cb: () => void) => {
    const wrapper = () => cb()
    ipcRenderer.on('linked:open-requested', wrapper)
    return () => ipcRenderer.removeListener('linked:open-requested', wrapper)
  },
  onLinkedTransientReleased: (cb: (noteId: string) => void) => {
    const wrapper = (_event: unknown, noteId: unknown) => { if (typeof noteId === 'string') cb(noteId) }
    ipcRenderer.on('linked:transient-released', wrapper)
    return () => ipcRenderer.removeListener('linked:transient-released', wrapper)
  },
  // Absolute path of a File dropped from the OS (File.path is gone since Electron 32).
  getPathForFile: (file: File): string => {
    try { return webUtils.getPathForFile(file) } catch { return '' }
  },

  // Settings
  getTheme: (): string | null => ipcRenderer.sendSync('settings:get-theme'),
  setTheme: (id: string)      => ipcRenderer.send('settings:set-theme', id),

  // "UI text size": native Chromium zoom for this window (see
  // `.agents/context/desktop/themes.md` § "UI text size (zoom global nativo)"). It is per window and not
  // persisted, so the renderer re-applies it on every load (themeStore.initTheme), which
  // also overrides any stale host-level zoom Chromium may have persisted.
  setUiZoom: (factor: number) => {
    if (Number.isFinite(factor) && factor > 0) webFrame.setZoomFactor(factor)
  },
  getUiZoom: (): number => webFrame.getZoomFactor(),
  // Synced UI settings (ui-settings.json). Sync read on purpose: initTheme()
  // needs it before the first paint to avoid a theme flash.
  getUiSettings: (): UiSettingsPayload => ipcRenderer.sendSync('ui-settings:get'),
  // Partial patch — main merges it over what is on disk (see ui-settings:set).
  setUiSettings: (patch: UiSettingsPayload): Promise<void> => ipcRenderer.invoke('ui-settings:set', patch),
  getLanguage: (): 'en' | 'es' | 'system' => ipcRenderer.sendSync('settings:get-language'),
  setLanguage: (setting: 'en' | 'es' | 'system') => ipcRenderer.send('settings:set-language', setting),
  onLanguageChanged: (callback: (setting: 'en' | 'es' | 'system') => void) => {
    const wrapper = (_event: any, setting: 'en' | 'es' | 'system') => callback(setting)
    ipcRenderer.on('language-changed', wrapper)
    return () => ipcRenderer.removeListener('language-changed', wrapper)
  },
  getLoginItem: (): Promise<{ openAtLogin: boolean }> => ipcRenderer.invoke('app:get-login-item'),
  setLoginItem: (enabled: boolean): Promise<void> => ipcRenderer.invoke('app:set-login-item', enabled),
  getSkillSync: (): Promise<{ enabled: boolean }> => ipcRenderer.invoke('app:get-skill-sync'),
  setSkillSync: (enabled: boolean): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('app:set-skill-sync', enabled),
  getStartupStickies: (): Promise<Array<{ noteId: string; sectionId: string }>> => ipcRenderer.invoke('settings:get-startup-stickies'),
  setStartupStickies: (stickies: Array<{ noteId: string; sectionId: string }>): Promise<void> => ipcRenderer.invoke('settings:set-startup-stickies', stickies),
  // "What's new" tour: slide ids already shown on this device (settings.json →
  // whatsNewSeen) + whether the startup popup is disabled (NOTEFLOW_DISABLE_WHATS_NEW=1).
  getWhatsNewSeen: (): Promise<{ seen: string[]; disabled: boolean }> => ipcRenderer.invoke('whats-new:get-seen'),
  // Union with the stored list; resolves to the updated list.
  markWhatsNewSeen: (ids: string[]): Promise<string[]> => ipcRenderer.invoke('whats-new:mark-seen', ids),
  getUiState: (): Promise<{ activeNoteId?: string; activeSectionId?: string; collapsedGroupIds?: string[]; collapsedFolderIds?: string[]; sidebarMode?: 'pinned' | 'floating' }> =>
    ipcRenderer.invoke('settings:get-ui-state'),
  setUiState: (patch: { activeNoteId?: string; activeSectionId?: string; collapsedGroupIds?: string[]; collapsedFolderIds?: string[]; sidebarMode?: 'pinned' | 'floating' }): Promise<void> =>
    ipcRenderer.invoke('settings:set-ui-state', patch),
  getGroups: (): Promise<unknown[]> => ipcRenderer.invoke('groups:get'),
  setGroups: (groups: unknown[]): Promise<void> => ipcRenderer.invoke('groups:set', groups),
  getFolders: (): Promise<unknown[]> => ipcRenderer.invoke('folders:get'),
  setFolders: (folders: unknown[]): Promise<void> => ipcRenderer.invoke('folders:set', folders),
  getSectionTagColors: (): Promise<Record<string, string>> => ipcRenderer.invoke('section-colors:get'),
  setSectionTagColors: (colors: Record<string, string>): Promise<void> => ipcRenderer.invoke('section-colors:set', colors),
  getNoteOrder: (): Promise<Record<string, string[]>> => ipcRenderer.invoke('note-order:get'),
  setNoteOrder: (order: Record<string, string[]>): Promise<void> => ipcRenderer.invoke('note-order:set', order),
  onGroupsUpdated: (callback: () => void) => {
    const wrapper = () => callback()
    ipcRenderer.on('groups-updated', wrapper)
    return () => ipcRenderer.removeListener('groups-updated', wrapper)
  },
  getTemplates: (): Promise<unknown[]> => ipcRenderer.invoke('templates:get'),
  setTemplates: (templates: unknown[]): Promise<void> => ipcRenderer.invoke('templates:set', templates),
  getSnippets: (): Promise<unknown[]> => ipcRenderer.invoke('snippets:get'),
  setSnippets: (snippets: unknown[]): Promise<void> => ipcRenderer.invoke('snippets:set', snippets),
  onSnippetsUpdated: (callback: () => void) => {
    const wrapper = () => callback()
    ipcRenderer.on('snippets-updated', wrapper)
    return () => ipcRenderer.removeListener('snippets-updated', wrapper)
  },

  // Window controls
  openSticky: (noteId: string, sectionId: string) => ipcRenderer.send('window:open-sticky', noteId, sectionId),
  // Editor-only window for one section (focuses an existing window already on it).
  // `nearCursor`: opened where the pointer is (a note dropped outside the window).
  openSectionWindow: (noteId: string, sectionId: string, opts?: { nearCursor?: boolean }) =>
    ipcRenderer.send('window:open-section-window', noteId, sectionId, opts?.nearCursor === true),
  // A section window reports the section it's on, so re-opening it focuses this window.
  setSectionWindowTarget: (noteId: string, sectionId: string) =>
    ipcRenderer.send('window:section-window-target', noteId, sectionId),
  // Cut / copy / paste where the focus is, as the keyboard shortcut does.
  editCommand: (command: 'cut' | 'copy' | 'paste') => ipcRenderer.send('edit:command', command),
  // Client (CSS) coordinates of the image; main's are unzoomed.
  copyImageAt: (x: number, y: number) =>
    ipcRenderer.send('edit:copy-image-at', x * webFrame.getZoomFactor(), y * webFrame.getZoomFactor()),
  // Spell check (Chromium's checker; switch and dictionaries in settings.json, per device).
  spellcheckGet: (): Promise<SpellcheckStatus> => ipcRenderer.invoke('spellcheck:get'),
  spellcheckSet: (patch: { enabled?: boolean; languages?: string[] | null }): Promise<SpellcheckStatus> =>
    ipcRenderer.invoke('spellcheck:set', patch),
  onSpellcheckChanged: (cb: (status: SpellcheckStatus) => void) => {
    const wrapper = (_event: Electron.IpcRendererEvent, status: SpellcheckStatus) => cb(status)
    ipcRenderer.on('spellcheck:changed', wrapper)
    return () => ipcRenderer.removeListener('spellcheck:changed', wrapper)
  },
  // Main's answer to each right click the page didn't cancel: the misspelled word there, if any.
  // x / y: where the click was, in the page's CSS pixels (main's are zoomed), to pair it with its click.
  onSpellcheckContext: (cb: (spelling: { word: string; suggestions: string[]; x: number; y: number }) => void) => {
    const wrapper = (_event: Electron.IpcRendererEvent, s: { word: string; suggestions: string[]; x: number; y: number }) => {
      const zoom = webFrame.getZoomFactor()
      cb({ word: s.word, suggestions: s.suggestions, x: s.x / zoom, y: s.y / zoom })
    }
    ipcRenderer.on('spellcheck:context', wrapper)
    return () => ipcRenderer.removeListener('spellcheck:context', wrapper)
  },
  spellcheckAddWord: (word: string) => ipcRenderer.send('spellcheck:add-word', word),
  // Replaces the misspelled word at the focused field's selection.
  spellcheckReplace: (text: string) => ipcRenderer.send('spellcheck:replace', text),
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  setSize: (w: number, h: number, minW: number, minH: number) =>
    ipcRenderer.send('window:set-size', w, h, minW, minH),
  setAlwaysOnTop: (flag: boolean) =>
    ipcRenderer.send('window:set-always-on-top', flag),
  // Sticky windows. Pill sizes are CSS px here, DIPs in main (the UI text size is a zoom).
  foldToCorner: (size: StickyPillSize) => ipcRenderer.send('window:fold-to-corner', pillSizeToDip(size)),
  unfold: () => ipcRenderer.send('window:unfold'),
  stickyPillSize: (size: StickyPillSize, ready: boolean) =>
    ipcRenderer.send('window:sticky-pill-size', pillSizeToDip(size), ready),
  stickyPillExpand: (expanded: boolean) => ipcRenderer.send('window:sticky-pill-expand', expanded),
  onStickyPillLayout: (callback: (layout: { side: 'left' | 'right'; settled: boolean }) => void) => {
    const wrapper = (_event: unknown, layout: { side: 'left' | 'right'; settled: boolean }) => callback(layout)
    ipcRenderer.on('sticky-pill-layout', wrapper)
    return () => ipcRenderer.removeListener('sticky-pill-layout', wrapper)
  },
  onStickyPillLeft: (callback: () => void) => {
    const wrapper = () => callback()
    ipcRenderer.on('sticky-pill-left', wrapper)
    return () => ipcRenderer.removeListener('sticky-pill-left', wrapper)
  },
  stickyDrag: (dragging: boolean, point?: { x: number; y: number }) =>
    ipcRenderer.send('window:sticky-drag', dragging, point),
  stickyBackground: (color: string) => ipcRenderer.send('window:sticky-background', color),
  stickyOpacity: (opacity: number) => ipcRenderer.send('window:sticky-opacity', opacity),

  // Updates
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('app:get-version'),
  // 'store' = Microsoft Store package (updates and login item belong to Windows).
  getDistribution: (): Promise<'store' | 'direct'> => ipcRenderer.invoke('app:get-distribution'),
  // error: the check itself failed (offline/timeout/bad answer) — not "up to date".
  checkUpdate: (): Promise<{ hasUpdate: boolean; latestVersion?: string; downloadUrl?: string; error?: true }> =>
    ipcRenderer.invoke('app:check-update'),
  openUrl: (url: string): Promise<void> =>
    ipcRenderer.invoke('app:open-url', url),
  downloadAndInstall: (url: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('app:download-and-install', url),
  // In-app feedback (Settings → About). Main validates the payload and adds the
  // diagnostics itself (only when includeDiagnostics is true); no account needed.
  sendFeedback: (payload: {
    kind: 'bug' | 'suggestion' | 'other'
    message: string
    contact?: string
    includeDiagnostics: boolean
  }): Promise<FeedbackSendResult> => ipcRenderer.invoke('feedback:send', payload),
  onUpdateProgress: (callback: (percent: number) => void) => {
    const wrapper = (_event: any, percent: number) => callback(percent)
    ipcRenderer.on('update:download-progress', wrapper)
    return () => ipcRenderer.removeListener('update:download-progress', wrapper)
  },
  onUpdateInstalling: (callback: () => void) => {
    const wrapper = () => callback()
    ipcRenderer.on('update:installing', wrapper)
    return () => ipcRenderer.removeListener('update:installing', wrapper)
  },

  // Export / Import — .noteflow entries are v2 folder bundles { dir, files };
  // .md/.txt exports remain plain { filename, content } files.
  exportNotes: (entries: Array<{ filename: string; content: string }> | Array<{ dir: string; files: Record<string, string> }>, format: string, hint?: string): Promise<{ ok: boolean; filePath?: string; error?: string; canceled?: boolean }> =>
    ipcRenderer.invoke('notes:export', entries, format, hint),
  parseImportFile: (): Promise<{ ok: boolean; file?: { version: number; exported: string; app: string; notes: Array<{ dir: string; files: Record<string, string> }> }; error?: string; canceled?: boolean }> =>
    ipcRenderer.invoke('notes:parse-import-file'),
  parseExternalImport: (source: 'md-folder' | 'notion' | 'keep' | 'onenote', opts?: { folder?: boolean }): Promise<{
    ok: boolean
    source?: string
    notes?: Array<{ title: string; format: 'html' | 'md'; body: string; tags?: string[]; created?: string; archived?: boolean; favorited?: boolean; relPath: string[] }>
    error?: string
    canceled?: boolean
  }> =>
    ipcRenderer.invoke('notes:parse-external-import', source, opts),
  writeImportedNotes: (entries: Array<{ dir: string; files: Record<string, string>; overwrite?: boolean }>): Promise<{ written: string[]; existing: string[]; errors: string[] }> =>
    ipcRenderer.invoke('notes:write-imported', entries),

  // GitHub Sync
  getSyncStatus: (): Promise<{
    enabled: boolean
    connected: boolean
    owner?: string
    repo?: string
    lastSync?: string
    error?: string
    initialPullStatus: 'pending' | 'ok' | 'failed'
    conflictCopies?: { count: number; titles: string[]; at: string }
    conflictMerges?: { count: number; titles: string[]; at: string }
    originChoice?: {
      previous: { owner: string; repo: string }
      next: { owner: string; repo: string }
      // The notes came from NoteFlow Cloud (its 'replace'): staleFrom.email names that account.
      stale?: true
      staleFrom?: { email?: string }
    }
  }> => ipcRenderer.invoke('sync:get-status'),
  // Clears the session notice of conflict copies made by the pull of either
  // backend, and of their merges with conflict markers (titlebar sync status card).
  dismissConflictCopies: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('sync:dismiss-conflict-copies'),
  // Backend-tagged status of the LIVE sync provider (Cloud when enabled, else
  // GitHub, else 'none') — drives the titlebar sync button and its status card.
  getActiveSyncStatus: (): Promise<{
    backend: 'github' | 'cloud' | 'none'
    active: boolean
    lastSync?: string
    error?: string
    initialPullStatus: 'pending' | 'ok' | 'failed'
    pendingUploads: number
    pendingChanges: number
    autoSyncIntervalMs?: number
    history?: Array<{ at: string; files: number; ok: boolean }>
    filesToday?: number
    conflictCopies?: { count: number; titles: string[]; at: string }
    conflictMerges?: { count: number; titles: string[]; at: string }
    originChoice?: { previous: string; next: string; key: string; stale?: true; disconnectsGithub?: true }
    github?: { owner?: string; repo?: string }
    cloud?: {
      keysState: 'unlocked' | 'locked' | 'no-keys'
      keysMode: 'managed' | 'e2ee' | null
      realtimeConnected: boolean
    }
  }> => ipcRenderer.invoke('sync:get-active-status'),
  initiateGitHubAuth: (
    repo: string
  ): Promise<{ ok: boolean; userCode?: string; verificationUri?: string; error?: string }> =>
    ipcRenderer.invoke('sync:initiate', repo),
  cancelGitHubAuth: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('sync:cancel-auth'),
  disconnectGitHub: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('sync:disconnect'),
  // The notes dir came from another remote than the connected repo: the user's
  // choice (merge / use only the repo's notes — local ones moved to a local
  // archive, never deleted / cancel = disconnect).
  // `key` = ActiveSyncStatus.originChoice.key of the choice on screen: main answers
  // 'not-pending' if the pending choice is no longer that one.
  resolveGithubOrigin: (choice: 'merge' | 'replace' | 'cancel', key?: string): Promise<{ ok: boolean; error?: string; detail?: string }> =>
    ipcRenderer.invoke('sync:resolve-origin', choice, 'github', key),
  // Same for NoteFlow Cloud (the notes came from another account): merge / use
  // only the account's notes (local ones archived; GitHub Sync disconnected if
  // connected) / cancel = Cloud sync off (still signed in, notes untouched).
  resolveCloudOrigin: (choice: 'merge' | 'replace' | 'cancel', key?: string): Promise<{ ok: boolean; error?: string; detail?: string }> =>
    ipcRenderer.invoke('sync:resolve-origin', choice, 'cloud', key),
  // Local archives of notes set aside by "use only the remote's notes" (userData/notes-archive).
  getNotesArchiveStatus: (): Promise<{ hasArchives: boolean }> => ipcRenderer.invoke('sync:archives-status'),
  openNotesArchive: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('sync:open-archives'),
  // Manual GitHub pull. Refused with error: 'cloud-enabled' while NoteFlow
  // Cloud owns the sync loop (nothing is pulled then).
  pullNotes: (): Promise<{
    pulled: number
    deleted: number
    errors: string[]
    updatedFiles: string[]
    hadDeletions: boolean
    hadMetadataChanges: boolean
    error?: 'cloud-enabled' | 'origin-choice-pending'
  }> => ipcRenderer.invoke('sync:pull'),
  // Mirror local → repo (only available while NoteFlow Cloud is enabled; main
  // rejects it otherwise with error: 'cloud-required', and with
  // 'cloud-initial-pull-pending' until this device's Cloud initial pull is done).
  mirrorToGitHub: (): Promise<{
    ok: boolean
    pushed: number
    deleted: number
    skipped: number
    /** Raw GitHub API failures, shown verbatim. */
    errors: string[]
    /** Codes for OUR user-facing notices — the renderer localizes them. */
    warnings: Array<'deletions-skipped-unreadable'>
    error?: 'cloud-required' | 'cloud-initial-pull-pending' | 'not-connected' | 'in-progress' | 'token' | 'origin-choice-pending'
  }> => ipcRenderer.invoke('sync:mirror-to-github'),
  // Manual sync routed to the LIVE backend (Cloud when enabled, else GitHub):
  // drains the backend's journal of pending uploads/deletions too, not just a pull.
  pullActiveNotes: (): Promise<{
    pulled: number
    deleted: number
    errors: string[]
    updatedFiles: string[]
    hadDeletions: boolean
    hadMetadataChanges: boolean
    error?: 'origin-choice-pending'
  }> => ipcRenderer.invoke('sync:pull-active'),
  // Settings → Sync → "Connect the CLI too" (electron/cliConnect.ts). Cloud:
  // the CLI's own login with an emailed code (to the app account's email);
  // GitHub: a copy of the app's token. Main picks the email/token.
  cliConnectGetStatus: (): Promise<CliConnectStatus> => ipcRenderer.invoke('cli-connect:get-status'),
  cliConnectCloudSendCode: (): Promise<CliConnectResult> => ipcRenderer.invoke('cli-connect:cloud-send-code'),
  cliConnectCloudVerify: (code: string): Promise<CliConnectResult> =>
    ipcRenderer.invoke('cli-connect:cloud-verify', code),
  cliConnectCloudDisconnect: (): Promise<CliConnectResult> => ipcRenderer.invoke('cli-connect:cloud-disconnect'),
  cliConnectGithubConnect: (): Promise<CliConnectResult> => ipcRenderer.invoke('cli-connect:github-connect'),
  cliConnectGithubDisconnect: (): Promise<CliConnectResult> => ipcRenderer.invoke('cli-connect:github-disconnect'),
  onSyncAuthComplete: (
    cb: (result: { ok: boolean; owner?: string; repo?: string; error?: string; pendingOriginChoice?: boolean }) => void
  ) => {
    const wrapper = (_event: any, result: { ok: boolean; owner?: string; repo?: string; error?: string; pendingOriginChoice?: boolean }) => cb(result)
    ipcRenderer.on('sync-auth-complete', wrapper)
    return () => ipcRenderer.removeListener('sync-auth-complete', wrapper)
  },
  onSyncPushState: (cb: (state: 'pushing' | 'idle') => void) => {
    const wrapper = (_event: any, state: 'pushing' | 'idle') => cb(state)
    ipcRenderer.on('sync:push-state', wrapper)
    return () => ipcRenderer.removeListener('sync:push-state', wrapper)
  },
  onSyncStatusChanged: (cb: () => void) => {
    const wrapper = () => cb()
    ipcRenderer.on('sync:status-changed', wrapper)
    return () => ipcRenderer.removeListener('sync:status-changed', wrapper)
  },

  // NoteFlow account (Supabase Auth + entitlements) — public status only,
  // tokens never cross this bridge.
  getAccountStatus: (): Promise<{
    configured: boolean
    signedIn: boolean
    email?: string
    entitlements: { ai: boolean; cloud: boolean }
    entitlementsKnown: boolean  // false = never fetched: UNKNOWN, not "not entitled"
    entitlementsFetchedAt?: string
    sessionLocked: boolean  // session on disk but undecryptable right now (keychain locked)
    aiCheckoutConfigured: boolean
    cloudCheckoutConfigured: boolean
    bundleCheckoutConfigured: boolean
    hasBillingSubscription: boolean  // has (or had) a Lemon Squeezy subscription — gates "Manage subscription"
    bundleUpgradeAvailable: boolean  // one of AI / Cloud on one LS subscription — Bundle offered as a plan change
  }> => ipcRenderer.invoke('account:get-status'),
  // Failures carry a machine-readable `errorCode` (see AccountErrorCode in
  // electron/account.ts) so the renderer can localize them; `error` is the
  // English fallback.
  accountRequestOtp: (email: string): Promise<{ ok: boolean; error?: string; errorCode?: AccountErrorCode }> =>
    ipcRenderer.invoke('account:request-otp', email),
  accountVerifyOtp: (email: string, code: string): Promise<{ ok: boolean; error?: string; errorCode?: AccountErrorCode }> =>
    ipcRenderer.invoke('account:verify-otp', email, code),
  accountSignOut: (): Promise<{ ok: boolean; error?: string; errorCode?: AccountErrorCode }> =>
    ipcRenderer.invoke('account:sign-out'),
  // Permanently deletes the account server-side (Edge Function delete-account);
  // on success main signs out locally and switches NoteFlow Cloud off. Local
  // notes are never touched.
  accountDelete: (): Promise<{
    ok: boolean
    error?: string
    errorCode?: AccountErrorCode
    accountGone?: boolean
    staleSession?: boolean
  }> => ipcRenderer.invoke('account:delete'),
  accountRefreshEntitlements: (): Promise<{ ok: boolean; error?: string; errorCode?: AccountErrorCode; entitlements: { ai: boolean; cloud: boolean } }> =>
    ipcRenderer.invoke('account:refresh-entitlements'),
  // Opens the subscription checkout in the browser; the URL (with the user id)
  // is built in main so the id never crosses the bridge.
  accountOpenCheckout: (product: 'ai' | 'cloud' | 'bundle'): Promise<{ ok: boolean; error?: string; errorCode?: AccountErrorCode }> =>
    ipcRenderer.invoke('account:open-checkout', product),
  // Opens the Lemon Squeezy customer portal: the user's pre-signed link, or the
  // store's generic portal as fallback (`via` says which).
  accountOpenBillingPortal: (): Promise<{
    ok: boolean
    error?: string
    errorCode?: AccountErrorCode
    via?: 'customerPortal' | 'storePortal'
  }> => ipcRenderer.invoke('account:open-billing-portal'),
  // Upgrades the current AI / Cloud subscription to the Bundle (plan change of
  // the same Lemon Squeezy subscription, prorated — never a second one).
  accountUpgradeToBundle: (): Promise<{ ok: boolean; error?: string; errorCode?: AccountErrorCode }> =>
    ipcRenderer.invoke('account:upgrade-to-bundle'),
  onAccountStatusChanged: (
    cb: (status: {
      configured: boolean
      signedIn: boolean
      email?: string
      entitlements: { ai: boolean; cloud: boolean }
      entitlementsKnown: boolean
      entitlementsFetchedAt?: string
      sessionLocked: boolean
      aiCheckoutConfigured: boolean
      cloudCheckoutConfigured: boolean
      bundleCheckoutConfigured: boolean
      hasBillingSubscription: boolean
      bundleUpgradeAvailable: boolean
    }) => void
  ) => {
    const wrapper = (_event: unknown, status: Parameters<typeof cb>[0]) => cb(status)
    ipcRenderer.on('account:status-changed', wrapper)
    return () => ipcRenderer.removeListener('account:status-changed', wrapper)
  },

  // NoteFlow Cloud (encrypted sync) — public status only; key material NEVER
  // crosses this bridge. The recovery code returned by cloudSetup /
  // cloudUpgradeE2ee is shown once and never persisted anywhere.
  getCloudStatus: (): Promise<{
    configured: boolean
    enabled: boolean
    signedIn: boolean
    keysState: 'unlocked' | 'locked' | 'no-keys'
    keysMode: 'managed' | 'e2ee' | null
    lastSync?: string
    error?: string
    initialPullStatus: 'pending' | 'ok' | 'failed'
    pendingChanges: number
    realtimeConnected: boolean
    conflictCopies?: { count: number; titles: string[]; at: string }
    conflictMerges?: { count: number; titles: string[]; at: string }
    originChoice?: {
      previous: { userId: string; email?: string }
      next: { userId: string; email?: string }
      stale?: true
      staleFrom?: { owner: string; repo: string }
      githubConnected?: true
    }
  }> => ipcRenderer.invoke('cloud:get-status'),
  cloudSetup: (passphrase: string): Promise<{ ok: boolean; recoveryCode?: string; error?: string }> =>
    ipcRenderer.invoke('cloud:setup', passphrase),
  // Managed (standard) mode setup — no passphrase, no recovery code.
  cloudSetupManaged: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('cloud:setup-managed'),
  // Managed → e2ee upgrade; returns the new recovery code ONCE.
  cloudUpgradeE2ee: (
    passphrase: string
  ): Promise<{ ok: boolean; recoveryCode?: string; error?: string; errorCode?: 'already-e2ee' }> =>
    ipcRenderer.invoke('cloud:upgrade-e2ee', passphrase),
  // e2ee → managed downgrade (explicit, UI-confirmed; passphrase + recovery
  // code stop working). Requires the keys to be unlocked.
  cloudDowngradeManaged: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('cloud:downgrade-managed'),
  cloudUnlock: (secret: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('cloud:unlock', secret),
  // Silent managed unlock retry (the panel polls it while "Unlocking…" shows).
  cloudAutoUnlock: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('cloud:auto-unlock'),
  // Best-effort re-read of the account's encryption mode (another device may
  // have switched it); main broadcasts cloud:status-changed when it changed.
  cloudRefreshKeysMode: (): Promise<{ changed: boolean }> => ipcRenderer.invoke('cloud:refresh-keys-mode'),
  cloudLock: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('cloud:lock'),
  cloudEnable: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('cloud:enable'),
  cloudDisable: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('cloud:disable'),
  // Manual Cloud sync ("Sync now"): a full cycle — pull, then journal drain.
  cloudPull: (): Promise<{
    pulled: number
    deleted: number
    errors: string[]
    updatedFiles: string[]
    hadDeletions: boolean
    hadMetadataChanges: boolean
    error?: 'origin-choice-pending'
  }> => ipcRenderer.invoke('cloud:pull'),
  // Per-section version history (metadata + decrypted text — never keys nor
  // path_keys). Restoring = a normal edit from the renderer, after a snapshot.
  cloudListVersions: (target: CloudVersionTarget): Promise<CloudVersionsListResult> =>
    ipcRenderer.invoke('cloud:versions-list', target),
  cloudGetVersion: (target: CloudVersionTarget, id: number): Promise<CloudVersionGetResult> =>
    ipcRenderer.invoke('cloud:versions-get', target, id),
  // Before a restore: keeps the section's current content as one more version.
  cloudSnapshotVersion: (target: CloudVersionTarget): Promise<CloudVersionsSnapshotResult> =>
    ipcRenderer.invoke('cloud:versions-snapshot', target),
  onCloudStatusChanged: (
    cb: (status: {
      configured: boolean
      enabled: boolean
      signedIn: boolean
      keysState: 'unlocked' | 'locked' | 'no-keys'
      keysMode: 'managed' | 'e2ee' | null
      lastSync?: string
      error?: string
      initialPullStatus: 'pending' | 'ok' | 'failed'
      pendingChanges: number
    }) => void
  ) => {
    const wrapper = (_event: unknown, status: Parameters<typeof cb>[0]) => cb(status)
    ipcRenderer.on('cloud:status-changed', wrapper)
    return () => ipcRenderer.removeListener('cloud:status-changed', wrapper)
  },

  // Alarms
  scheduleAlarms: (alarms: Array<{ noteTitle: string; taskText: string; alarmAt: string }>) =>
    ipcRenderer.send('alarms:schedule', alarms),

  // AI / Semantic index
  getAiSettings: () => ipcRenderer.invoke('ai:get-settings'),
  setAiSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('ai:set-settings', patch),
  aiRelated: (noteId: string, sectionId: string, k?: number) => ipcRenderer.invoke('ai:related', noteId, sectionId, k),
  aiSearch: (query: string, k?: number) => ipcRenderer.invoke('ai:search', query, k),
  aiGraph: () => ipcRenderer.invoke('ai:graph'),
  aiReindexAll: () => ipcRenderer.invoke('ai:reindex-all'),
  onAiReindexProgress: (cb: (progress: { done: number; total: number; phase: string }) => void) => {
    const wrapper = (_event: any, progress: { done: number; total: number; phase: string }) => cb(progress)
    ipcRenderer.on('ai:reindex-progress', wrapper)
    return () => ipcRenderer.removeListener('ai:reindex-progress', wrapper)
  },
  onAiIndexState: (cb: (state: 'idle' | 'indexing' | 'downloading-model') => void) => {
    const wrapper = (_event: any, state: 'idle' | 'indexing' | 'downloading-model') => cb(state)
    ipcRenderer.on('ai:index-state', wrapper)
    return () => ipcRenderer.removeListener('ai:index-state', wrapper)
  },
  aiGetStale: () => ipcRenderer.invoke('ai:get-stale'),
  onAiIndexStale: (cb: (info: { stale: boolean; count: number }) => void) => {
    const wrapper = (_event: unknown, info: { stale: boolean; count: number }) => cb(info)
    ipcRenderer.on('ai:index-stale', wrapper)
    return () => ipcRenderer.removeListener('ai:index-stale', wrapper)
  },

  // AI / LLM provider (chat + second brain)
  // `preset` (optional, on these four): work on that preset's own config instead of the active
  // one — Settings → AI edits a source before activating it. Never switches the provider.
  aiLlmGetConfig: (preset?: string) => ipcRenderer.invoke('ai:llm-get-config', preset),
  aiLlmPresets: () => ipcRenderer.invoke('ai:llm-presets'),
  aiChatGptAccounts: () => ipcRenderer.invoke('ai:chatgpt-accounts'),
  aiLlmLinkSubscription: (id: string, connect: boolean, registration?: string | null) =>
    ipcRenderer.invoke('ai:llm-link-subscription', id, connect, registration),
  aiLlmCancelSubscriptionLink: (id: string) => ipcRenderer.invoke('ai:llm-cancel-subscription-link', id),
  // NoteFlow AI's model catalog changed (downloaded from the proxy) → re-pull the presets.
  onAiLlmPresetsChanged: (cb: () => void) => {
    const wrapper = () => cb()
    ipcRenderer.on('ai:llm-presets-changed', wrapper)
    return () => ipcRenderer.removeListener('ai:llm-presets-changed', wrapper)
  },
  aiLlmSetConfig: (patch: { active?: string; model?: string; baseUrl?: string; apiKey?: string; clearKey?: boolean; preset?: string; disabled?: boolean }) =>
    ipcRenderer.invoke('ai:llm-set-config', patch),
  aiLlmListModels: (preset?: string) => ipcRenderer.invoke('ai:llm-list-models', preset),
  aiLlmTest: (preset?: string) => ipcRenderer.invoke('ai:llm-test', preset),
  // NoteFlow AI managed plan: monthly consumption (abstract units: only used/limit matters).
  // Null on any failure — the UI just hides the usage bar. `autocomplete` = the share inline
  // autocomplete may spend (absent with a proxy that doesn't report it yet).
  aiLlmUsage: (): Promise<{ used: number; limit: number; autocomplete?: { used: number; limit: number } } | null> =>
    ipcRenderer.invoke('ai:llm-usage'),
  aiChatsLoad: () => ipcRenderer.invoke('ai:chats-load'),
  aiChatsSave: (sessions: unknown) => ipcRenderer.invoke('ai:chats-save', sessions),

  // Per-device activity log (userData/activity-log.json): ids of the notes the user
  // edited each local day, for the activity chart in Settings → General
  recordActivityEdit: (noteId: string) => ipcRenderer.send('activity:record-edit', noteId),
  getActivityLog: (): Promise<{ days: Record<string, string[]> }> => ipcRenderer.invoke('activity:get-log'),
  // `context` only from the editor sidebar / chat window (omitted = brain chat, RAG over every note)
  aiChat: (requestId: string, messages: Array<{ role: string; content: string; attachmentIds?: string[] }>, context?: unknown) =>
    ipcRenderer.invoke('ai:chat', context === undefined ? { requestId, messages } : { requestId, messages, context }),
  aiChatUndo: (toolCallId: string, force?: boolean) => ipcRenderer.invoke('ai:chat-undo', toolCallId, force === true),
  // Main asks the main window to write its pending editor saves before a chat turn reads notes
  onAiFlushEdits: (cb: (token: string) => void) => {
    const wrapper = (_event: Electron.IpcRendererEvent, token: string) => cb(token)
    ipcRenderer.on('ai:flush-edits', wrapper)
    return () => ipcRenderer.removeListener('ai:flush-edits', wrapper)
  },
  aiFlushEditsDone: (token: string) => ipcRenderer.send('ai:flush-edits-done', token),
  // Detached chat window (the conversation moves between the main window and it)
  aiChatWindowOpen: (handoff: unknown): Promise<{ ok: boolean }> => ipcRenderer.invoke('ai:chat-window-open', handoff),
  aiChatWindowIsOpen: (): Promise<boolean> => ipcRenderer.invoke('ai:chat-window-is-open'),
  aiChatWindowFocus: () => ipcRenderer.send('ai:chat-window-focus'),
  aiChatWindowRecall: () => ipcRenderer.send('ai:chat-window-recall'),
  aiChatWindowSetEditorTarget: (target: unknown) => ipcRenderer.send('ai:chat-window-editor-target', target),
  onAiChatWindowReturned: (cb: (handoff: unknown) => void) => {
    const wrapper = (_event: Electron.IpcRendererEvent, handoff: unknown) => cb(handoff)
    ipcRenderer.on('ai:chat-window-returned', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-window-returned', wrapper)
  },
  onAiChatWindowCommand: (cb: (cmd: unknown) => void) => {
    const wrapper = (_event: Electron.IpcRendererEvent, cmd: unknown) => cb(cmd)
    ipcRenderer.on('ai:chat-window-command', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-window-command', wrapper)
  },
  aiChatWindowGetState: () => ipcRenderer.invoke('ai:chat-window-get-state'),
  onAiChatWindowEditorTarget: (cb: (target: unknown) => void) => {
    const wrapper = (_event: Electron.IpcRendererEvent, target: unknown) => cb(target)
    ipcRenderer.on('ai:chat-window-editor-target', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-window-editor-target', wrapper)
  },
  onAiChatWindowRequestClose: (cb: () => void) => {
    const wrapper = () => cb()
    ipcRenderer.on('ai:chat-window-request-close', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-window-request-close', wrapper)
  },
  aiChatWindowCommand: (cmd: unknown) => ipcRenderer.send('ai:chat-window-command', cmd),
  aiChatWindowReturn: (handoff: unknown) => ipcRenderer.send('ai:chat-window-return', handoff),
  aiChatWindowAsk: (prompt: string) => ipcRenderer.send('ai:chat-window-ask', prompt),
  onAiChatWindowAsk: (cb: (prompt: string) => void) => {
    const wrapper = (_event: Electron.IpcRendererEvent, prompt: string) => cb(prompt)
    ipcRenderer.on('ai:chat-window-ask', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-window-ask', wrapper)
  },
  aiChatPickFiles: () => ipcRenderer.invoke('ai:chat-pick-files'),
  aiChatRemoveFile: (id: string) => ipcRenderer.invoke('ai:chat-remove-file', id),
  aiChatCancel: (requestId: string) => ipcRenderer.send('ai:chat-cancel', requestId),
  // Inline AI autocomplete (ghost text, src/components/Editor/AiGhostText.ts). The switch is a
  // local setting; `available` = the account has a usable NoteFlow AI plan.
  aiAutocompleteGet: (): Promise<{ enabled: boolean; available: boolean }> => ipcRenderer.invoke('ai:autocomplete-get'),
  aiAutocompleteSet: (enabled: boolean): Promise<{ enabled: boolean; available: boolean }> =>
    ipcRenderer.invoke('ai:autocomplete-set', enabled),
  onAiAutocompleteChanged: (cb: (status: { enabled: boolean; available: boolean }) => void) => {
    const wrapper = (_event: Electron.IpcRendererEvent, status: { enabled: boolean; available: boolean }) => cb(status)
    ipcRenderer.on('ai:autocomplete-changed', wrapper)
    return () => ipcRenderer.removeListener('ai:autocomplete-changed', wrapper)
  },
  // One suggestion: the text so far arrives by onAiCompletePartial, the final one as the result.
  aiComplete: (req: {
    requestId: string; before: string; after: string
    title?: string; section?: string; sections?: string[]
  }) => ipcRenderer.invoke('ai:complete', req),
  onAiCompletePartial: (cb: (p: { requestId: string; text: string }) => void) => {
    const wrapper = (_event: Electron.IpcRendererEvent, p: { requestId: string; text: string }) => cb(p)
    ipcRenderer.on('ai:complete-partial', wrapper)
    return () => ipcRenderer.removeListener('ai:complete-partial', wrapper)
  },
  aiCompleteCancel: (requestId: string) => ipcRenderer.send('ai:complete-cancel', requestId),
  aiChatConfirm: (toolCallId: string, approved: boolean) =>
    ipcRenderer.send('ai:chat-confirm', { toolCallId, approved }),
  onAiChatToolCall: (cb: (p: { requestId: string; toolCallId: string; name: string; input: unknown; label: string }) => void) => {
    const wrapper = (_event: any, p: { requestId: string; toolCallId: string; name: string; input: unknown; label: string }) => cb(p)
    ipcRenderer.on('ai:chat-tool-call', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-tool-call', wrapper)
  },
  onAiChatToolResult: (cb: (p: { requestId: string; toolCallId: string; status: string; summary: string; undoable?: boolean }) => void) => {
    const wrapper = (_event: any, p: { requestId: string; toolCallId: string; status: string; summary: string; undoable?: boolean }) => cb(p)
    ipcRenderer.on('ai:chat-tool-result', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-tool-result', wrapper)
  },
  onAiChatConfirmRequest: (cb: (p: { requestId: string; toolCallId: string; name: string; input: unknown; target?: string }) => void) => {
    const wrapper = (_event: any, p: { requestId: string; toolCallId: string; name: string; input: unknown; target?: string }) => cb(p)
    ipcRenderer.on('ai:chat-confirm-request', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-confirm-request', wrapper)
  },
  onAiChatDelta: (cb: (p: { requestId: string; delta: string }) => void) => {
    const wrapper = (_event: any, p: { requestId: string; delta: string }) => cb(p)
    ipcRenderer.on('ai:chat-delta', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-delta', wrapper)
  },
  onAiChatSources: (cb: (p: { requestId: string; sources: Array<{ noteId: string; sectionId: string; title: string }> }) => void) => {
    const wrapper = (_event: any, p: { requestId: string; sources: Array<{ noteId: string; sectionId: string; title: string }> }) => cb(p)
    ipcRenderer.on('ai:chat-sources', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-sources', wrapper)
  },
  onAiChatDone: (cb: (p: { requestId: string; aborted?: boolean }) => void) => {
    const wrapper = (_event: any, p: { requestId: string; aborted?: boolean }) => cb(p)
    ipcRenderer.on('ai:chat-done', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-done', wrapper)
  },
  onAiChatError: (cb: (p: { requestId: string; error: string }) => void) => {
    const wrapper = (_event: any, p: { requestId: string; error: string }) => cb(p)
    ipcRenderer.on('ai:chat-error', wrapper)
    return () => ipcRenderer.removeListener('ai:chat-error', wrapper)
  },
  aiProfilePickFiles: () => ipcRenderer.invoke('ai:profile-pick-files'),
  aiProfileRemoveFile: (id: string) => ipcRenderer.invoke('ai:profile-remove-file', id),
  aiProfileGenerate: (req: { fields: Array<{ label: string; value: string; section?: string }>; fileIds: string[]; urls: string[]; locale?: string }) =>
    ipcRenderer.invoke('ai:profile-generate', req),
  aiProfileGetStatus: () => ipcRenderer.invoke('ai:profile-get-status'),
  aiProfileSetCompleted: (noteId?: string) => ipcRenderer.invoke('ai:profile-set-completed', noteId),

  // Events from main → renderer
  onNewNote: (cb: () => void) => {
    ipcRenderer.on('new-note', cb)
    return () => ipcRenderer.removeListener('new-note', cb)
  },
  // Agent tasks (a note folder's reserved agent.md — electron/agentTasks.ts).
  agentTasksRead: (dirOrPath: string): Promise<{ blocks: Array<{ id: string; meta: Record<string, string>; body: string }>; discardable: string[]; host: string }> =>
    ipcRenderer.invoke('agent-tasks:read', dirOrPath),
  // Opens the Claude Desktop session of task `id` (main reads it from agent.md and builds the link).
  agentTasksOpenSession: (dirOrPath: string, id: string): Promise<{ ok: true } | { ok: false; code: 'no_session' | 'open_failed' }> =>
    ipcRenderer.invoke('agent-tasks:open-session', dirOrPath, id),
  agentTasksDismiss: (dirOrPath: string, id: string): Promise<{ ok: boolean; removed: boolean; busy?: boolean; error?: string }> =>
    ipcRenderer.invoke('agent-tasks:dismiss', dirOrPath, id),
  agentTasksMaintain: (dirOrPath: string, liveIds?: string[]): Promise<{ ok: boolean; changed: boolean; blocks: Array<{ id: string; meta: Record<string, string>; body: string }>; busy?: boolean; error?: string }> =>
    ipcRenderer.invoke('agent-tasks:maintain', dirOrPath, liveIds),
  agentTasksReconcile: (dirOrPath: string, id: string, release?: boolean): Promise<{ ok: boolean; changed: boolean; busy?: boolean; error?: string }> =>
    ipcRenderer.invoke('agent-tasks:reconcile', dirOrPath, id, release),
  agentTasksNewId: (alsoTaken?: string[]): Promise<string> => ipcRenderer.invoke('agent-tasks:new-id', alsoTaken),
  agentTasksGetSettings: (): Promise<AgentTaskSettings> => ipcRenderer.invoke('agent-tasks:get-settings'),
  agentTasksSetSettings: (patch: Partial<AgentTaskSettings>): Promise<AgentTaskSettings> =>
    ipcRenderer.invoke('agent-tasks:set-settings', patch),
  // Agent tasks → "Run" (electron/agentRunIo.ts). The page passes a note id, task ids and
  // text — never a command, a path or a link. A custom command / link of the settings only
  // runs after main's own native approval dialog; a folder is only set by main's folder dialog.
  agentRunInfo: (): Promise<{ terminal: boolean; node: boolean }> => ipcRenderer.invoke('agent-run:info'),
  agentRunGetFolder: (noteId: string): Promise<{ folder: string | null; exists: boolean }> =>
    ipcRenderer.invoke('agent-run:get-folder', noteId),
  agentRunListFolders: (): Promise<Record<string, { folder: string; exists: boolean }>> => ipcRenderer.invoke('agent-run:list-folders'),
  agentRunPreflight: (noteId: string): Promise<AgentPreflightResult> => ipcRenderer.invoke('agent-run:preflight', noteId),
  agentRunPickFolder: (noteId: string): Promise<{ folder: string } | { canceled: true }> => ipcRenderer.invoke('agent-run:pick-folder', noteId),
  agentRunClearFolder: (noteId: string): Promise<void> => ipcRenderer.invoke('agent-run:clear-folder', noteId),
  agentRunCheckUrl: (template: string): Promise<boolean> => ipcRenderer.invoke('agent-run:check-url', template),
  agentRunTerminal: (request: { noteId: string; ids: string[]; context?: string | null; prompt?: string | null }): Promise<AgentTerminalResult> =>
    ipcRenderer.invoke('agent-run:terminal', request),
  agentRunOpenApp: (request: { noteId: string; prompt: string }): Promise<AgentAppResult> =>
    ipcRenderer.invoke('agent-run:open-app', request),
  // Agent tasks → "Run on another computer" (electron/agentRemote.ts). No secret ever reaches the
  // page: the host's pairing code is answered once by 'agent-remote:pair'; a request is signed in main.
  agentRemoteGet: (): Promise<AgentRemoteInfo> => ipcRenderer.invoke('agent-remote:get'),
  agentRemoteSet: (patch: { enabled?: boolean; name?: string; permissions?: 'edits' | 'all'; agent?: AgentRemoteAgent }): Promise<AgentRemoteInfo> =>
    ipcRenderer.invoke('agent-remote:set', patch),
  agentRemotePair: (label: string): Promise<{ code: string } | { canceled: true }> => ipcRenderer.invoke('agent-remote:pair', label),
  agentRemoteUnpair: (pairId: string): Promise<void> => ipcRenderer.invoke('agent-remote:unpair', pairId),
  agentRemoteHosts: (): Promise<AgentRemoteHostView[]> => ipcRenderer.invoke('agent-remote:hosts'),
  agentRemoteAddHost: (code: string): Promise<{ ok: true; host: AgentRemoteHostView } | { ok: false; code: 'invalid_code' | 'own_computer' }> =>
    ipcRenderer.invoke('agent-remote:add-host', code),
  agentRemoteRemoveHost: (hostId: string): Promise<void> => ipcRenderer.invoke('agent-remote:remove-host', hostId),
  agentRemoteRequest: (request: { noteId: string; ids: string[]; hostId: string }): Promise<{ ok: true; host: string } | { ok: false; code: AgentRemoteRequestCode }> =>
    ipcRenderer.invoke('agent-remote:request', request),
  onAgentRemoteChanged: (cb: () => void) => {
    const listener = () => cb()
    ipcRenderer.on('agent-remote:changed', listener)
    return () => ipcRenderer.removeListener('agent-remote:changed', listener)
  },
  // agent.md of the note folder `dirPath` changed on disk (the CLI, a pull, this app).
  onAgentTasksChanged: (cb: (dirPath: string) => void) => {
    const listener = (_: unknown, dirPath: string) => cb(dirPath)
    ipcRenderer.on('agent-tasks:changed', listener)
    return () => ipcRenderer.removeListener('agent-tasks:changed', listener)
  },
  // The `agentTasks` settings changed (Settings → Agent tasks, from any window).
  onAgentTasksSettingsChanged: (cb: (settings: AgentTaskSettings) => void) => {
    const listener = (_: unknown, settings: AgentTaskSettings) => cb(settings)
    ipcRenderer.on('agent-tasks:settings-changed', listener)
    return () => ipcRenderer.removeListener('agent-tasks:settings-changed', listener)
  },
  onNotesUpdated: (cb: (filePath?: string, senderId?: number) => void) => {
    const wrapper = (_event: any, path?: string, senderId?: number) => cb(path, senderId)
    ipcRenderer.on('notes-updated', wrapper)
    return () => ipcRenderer.removeListener('notes-updated', wrapper)
  },
  // Main moved these notes to the local archive ("use only the notes from …"): the window
  // drops them from memory. Sent right before the path-less `notes-updated` of the archive.
  onNotesArchived: (cb: (event: { noteIds: string[]; dirs: string[] }) => void) => {
    const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
    const wrapper = (_event: unknown, payload?: { noteIds?: unknown; dirs?: unknown }) =>
      cb({ noteIds: strings(payload?.noteIds), dirs: strings(payload?.dirs) })
    ipcRenderer.on('notes-archived', wrapper)
    return () => ipcRenderer.removeListener('notes-archived', wrapper)
  },
  // Whether the main window can be seen (shown and not minimised). The page cannot tell by itself:
  // that window runs with backgroundThrottling off, so `document.hidden` never changes. Only the
  // main window emits it.
  onWindowVisibility: (callback: (visible: boolean) => void) => {
    const wrapper = (_event: unknown, visible: boolean) => callback(visible === true)
    ipcRenderer.on('window:visibility', wrapper)
    return () => ipcRenderer.removeListener('window:visibility', wrapper)
  },
}

contextBridge.exposeInMainWorld('noteflow', api)

// Linked notes: the files of a REAL drop from the OS may be linked (main grants them for a few
// minutes, single use — linkedNotes.grantLinkPaths). Seen here, in the isolated world, before
// any page listener (capture, registered first): only an isTrusted event — a user's drag, never
// a synthetic one — and only paths webUtils resolves (a File built by the page has none). The
// page never gets a way to grant a path itself.
// (electron/ is compiled without the DOM lib: the minimal shape of what's used here.)
interface TrustedDropEvent { isTrusted: boolean; dataTransfer: { files: ArrayLike<File> } | null }
const dropTarget = globalThis as unknown as {
  addEventListener(type: 'drop', listener: (e: TrustedDropEvent) => void, capture: boolean): void
}
dropTarget.addEventListener('drop', (e) => {
  if (!e.isTrusted || !e.dataTransfer) return
  const paths: string[] = []
  for (const file of Array.from(e.dataTransfer.files)) {
    try {
      const p = webUtils.getPathForFile(file)
      if (p) paths.push(p)
    } catch { /* not a file from disk */ }
  }
  if (paths.length > 0) ipcRenderer.send('linked:grant-drop', paths)
}, true)
