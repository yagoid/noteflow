// SyncProvider — the common surface main.ts uses to route note/metadata writes,
// deletes and pulls to the active sync backend, extracted from what main.ts
// historically consumed from githubSync.ts.
//
// GitHub Sync and NoteFlow Cloud are MUTUALLY EXCLUSIVE *as routing targets*:
// when cloudSync is enabled it takes priority and no write ROUTED THROUGH HERE
// reaches GitHub (its connection settings are untouched). That is not the same
// as "GitHub never writes": a manual GitHub pull (`sync:pull`, Settings → Sync →
// GitHub) still runs inside githubSync and its catch-up (flushPendingLocalChanges)
// pushes note files to the repo without passing through this router — by design,
// it is what keeps the paused GitHub mirror from going stale (see
// `.agents/context/sync/provider.md` § "Interfaz `SyncProvider` y backend activo").
// The Settings UI enforcement of "pick one" arrives in phase 4.2 stage 4 — until
// then getActiveSyncProvider() is the single source of truth for which backend
// receives routed writes.
//
// Both adapters are THIN: they delegate 1:1 to the module singletons without
// changing behavior. Backend-specific surface (Device Flow, remote format
// migration, cloud keys/unlock) intentionally stays OUT of the interface —
// main.ts keeps calling those modules directly through their own IPC handlers.

import { BrowserWindow } from 'electron'
import * as githubSync from './githubSync'
import * as cloudSync from './cloudSync'
import { githubAutoSyncDelayMs } from './githubAutoPull'
import type { SyncHistoryEntry } from './syncHistory'
import type { LiveCatchUpPlan } from './liveCatchUpLogic'
import type { ConflictCopiesNotice } from './conflictCopy'
import { cloudOriginChoiceKey, githubOriginChoiceKey } from './originChoiceKey'

/** Result shape shared by both backends' pullNotes (paths in updatedFiles are note DIRS). */
export interface SyncPullResult {
  pulled: number
  deleted: number
  errors: string[]
  updatedFiles: string[]
  hadDeletions: boolean
  hadMetadataChanges: boolean
  /**
   * True when the pull finished without errors but silently skipped something it
   * should have reconciled (GitHub: truncated tree listing, or a note.md present in
   * the tree whose GET failed). Not shown to the user; it keeps the temporary-note
   * expiry from running on a possibly stale copy (see tempNoteExpiry.ts).
   */
  incomplete?: boolean
}

export interface SyncProvider {
  readonly id: 'github' | 'cloud'
  /** True when this backend is set up enough to receive pushes/deletes. */
  isConnected(): boolean
  /** Debounced per-file push; relPath is notes-dir-relative and the debounce key. */
  schedulePush(
    relPath: string,
    content: string,
    onStart?: () => void,
    onComplete?: (error?: string) => void
  ): void
  /** Awaited batch push reading from disk; does NOT bump lastSync (bulk imports / agentic writes). */
  pushPathsNow(notesDir: string, relPaths: string[]): Promise<{ pushed: number; errors: string[] }>
  /**
   * Removes a single remote file (dropped section). `contents` (here and
   * below): what the disk held when it was deleted, relPath → text — a remote
   * version equal to it may be deleted too, whatever its base.
   */
  scheduleDelete(relPath: string, contents?: Readonly<Record<string, string>>): Promise<void>
  /** Removes a whole remote note directory (note deletion / expiry). */
  scheduleDeleteDir(dir: string, contents?: Readonly<Record<string, string>>): Promise<void>
  /** Full/incremental pull into the notes dir. */
  pullNotes(notesDir: string): Promise<SyncPullResult>
  /** Drains the journal of failed/pending remote mutations. */
  retrySyncJournal(notesDir: string): Promise<void>
  /** True while remote writes are in flight (auto-sync pulls stand down). */
  hasPendingRemoteMutations(): boolean
  /** Files of one note folder changed outside the app to upload now (live catch-up, liveCatchUpLogic.ts). */
  planLiveCatchUp(notesDir: string, dir: string, changed: ReadonlySet<string>): LiveCatchUpPlan
}

export const githubProvider: SyncProvider = {
  id: 'github',
  isConnected: () => githubSync.getSyncStatus().connected,
  schedulePush: (relPath, content, onStart, onComplete) =>
    githubSync.schedulePush(relPath, content, onStart, onComplete),
  pushPathsNow: (notesDir, relPaths) => githubSync.pushPathsNow(notesDir, relPaths),
  scheduleDelete: (relPath, contents) => githubSync.scheduleDelete(relPath, contents),
  scheduleDeleteDir: (dir, contents) => githubSync.scheduleDeleteDir(dir, contents),
  pullNotes: (notesDir) => githubSync.pullNotes(notesDir),
  retrySyncJournal: (notesDir) => githubSync.retrySyncJournal(notesDir),
  hasPendingRemoteMutations: () => githubSync.hasPendingRemoteMutations(),
  planLiveCatchUp: (notesDir, dir, changed) => githubSync.planLiveCatchUp(notesDir, dir, changed),
}

export const cloudProvider: SyncProvider = {
  id: 'cloud',
  // "Connected" = enabled + a signed-in account. The key session may still be
  // locked — pushes gate themselves internally and stay journaled until unlock.
  isConnected: () => {
    const s = cloudSync.getCloudSyncStatus()
    return s.enabled && s.configured && s.signedIn
  },
  schedulePush: (relPath, content, onStart, onComplete) =>
    cloudSync.schedulePush(relPath, content, onStart, onComplete),
  pushPathsNow: (notesDir, relPaths) => cloudSync.pushPathsNow(notesDir, relPaths),
  scheduleDelete: (relPath, contents) => cloudSync.scheduleDelete(relPath, contents),
  scheduleDeleteDir: (dir, contents) => cloudSync.scheduleDeleteDir(dir, contents),
  pullNotes: (notesDir) => cloudSync.pullNotes(notesDir),
  retrySyncJournal: (notesDir) => cloudSync.retrySyncJournal(notesDir),
  hasPendingRemoteMutations: () => cloudSync.hasPendingRemoteMutations(),
  planLiveCatchUp: (notesDir, dir, changed) => cloudSync.planLiveCatchUp(notesDir, dir, changed),
}

/** The live backend: Cloud when enabled (priority), GitHub otherwise. */
export function getActiveSyncProvider(): SyncProvider {
  return cloudSync.isCloudSyncEnabled() ? cloudProvider : githubProvider
}

/**
 * Renderer-safe, backend-tagged snapshot for the titlebar sync button and its
 * hover status card: which backend is live and its status, normalized so the UI
 * routes to ONE indicator. Mirrors getActiveSyncProvider() — Cloud (when
 * enabled) wins over GitHub, and 'none' means no backend is set up (button
 * hidden). Never carries key material.
 */
export interface ActiveSyncStatus {
  backend: 'github' | 'cloud' | 'none'
  /** True when a backend is live enough to show/allow a manual sync. */
  active: boolean
  lastSync?: string
  error?: string
  initialPullStatus: 'pending' | 'ok' | 'failed'
  /**
   * Remote writes in flight right now: uploads (main.ts `pendingPushFiles`)
   * plus deletions (`pendingRemoteDeletes`) — the same sets behind
   * `sync:push-state`. Edits still inside the 5 s push debounce are not
   * counted yet.
   */
  pendingUploads: number
  /**
   * Local changes the live backend does not have yet: entries of its journal
   * (failed/offline pushes, pending deletions, uploads in flight; files still
   * inside the push debounce don't count — see syncState.countPendingChanges).
   * Unlike `pendingUploads` it survives a failed push, so the UI never reads
   * "synced" while the journal still holds work. 0 when 'none'.
   */
  pendingChanges: number
  /**
   * Cadence of the backend's periodic auto-sync loop (absent when 'none'). For
   * GitHub the CURRENT one: 15 s with a NoteFlow window focused (the case while
   * the status card is read), 5 min otherwise — githubAutoPull.ts.
   */
  autoSyncIntervalMs?: number
  /**
   * This session's activity of the live backend (oldest first, at most
   * SYNC_HISTORY_MAX, in-memory only — see syncHistory.ts). Absent when 'none'.
   */
  history?: SyncHistoryEntry[]
  /**
   * Files the live backend moved today (local day) this session — a running
   * total kept in main, NOT a sum of `history` (the ring only covers ~2 h).
   */
  filesToday?: number
  /**
   * Session notice of the conflict copies the live backend's pulls made (until
   * dismissed): local edits that lost against a remote version this device
   * never saw, kept as new notes. Same shape for both backends.
   */
  conflictCopies?: ConflictCopiesNotice
  /** Edits of another device to a note encrypted here, kept as notes that are NOT encrypted. */
  unencryptedCopies?: ConflictCopiesNotice
  /**
   * Notes the live backend's pulls merged WITH conflict blocks this session
   * (both versions kept in the note, between ⚠️ markers) — either backend;
   * dismissed with `conflictCopies`.
   */
  conflictMerges?: ConflictCopiesNotice
  /**
   * The notes dir belongs to another remote of the live backend and holds
   * notes: nothing syncs until the user chooses (merge / use only the remote's
   * notes / cancel). Human-readable labels — GitHub: 'owner/repo'; Cloud: the
   * account email. `previous` is '' when unknown (the renderer shows a generic
   * text). `stale`: the notes came from the OTHER backend (its "use only the
   * notes from …") — `previous` then names that one (Cloud account email /
   * 'owner/repo'). `disconnectsGithub` (Cloud only): "use only the account's
   * notes" disconnects the connected GitHub Sync. `key`: opaque id of this
   * choice — the renderer sends it back with the answer, and a choice that
   * changed meanwhile answers 'not-pending' (originChoiceKey.ts). Absent
   * otherwise. Backend-agnostic (`backend` says which one asks).
   */
  originChoice?: { previous: string; next: string; key: string; stale?: true; disconnectsGithub?: true }
  /** Present only when backend === 'github'. */
  github?: { owner?: string; repo?: string }
  /** Present only when backend === 'cloud'. */
  cloud?: {
    keysState: cloudSync.CloudSyncStatus['keysState']
    keysMode: cloudSync.CloudSyncStatus['keysMode']
    realtimeConnected: boolean
  }
}

/** `pendingUploads` is owned by main.ts (its in-flight sets), so the caller passes it in. */
export function getActiveSyncStatus(pendingUploads: number): ActiveSyncStatus {
  if (cloudSync.isCloudSyncEnabled()) {
    const c = cloudSync.getCloudSyncStatus()
    return {
      backend: 'cloud',
      active: true,
      lastSync: c.lastSync,
      error: c.error,
      initialPullStatus: c.initialPullStatus,
      pendingUploads,
      pendingChanges: c.pendingChanges,
      autoSyncIntervalMs: cloudSync.CLOUD_AUTO_SYNC_INTERVAL_MS,
      history: cloudSync.getSyncHistory(),
      filesToday: cloudSync.getSyncFilesToday(),
      conflictCopies: c.conflictCopies,
      unencryptedCopies: c.unencryptedCopies,
      conflictMerges: c.conflictMerges,
      ...(c.originChoice ? { originChoice: cloudOriginLabels(c.originChoice) } : {}),
      cloud: {
        keysState: c.keysState,
        keysMode: c.keysMode,
        realtimeConnected: c.realtimeConnected,
      },
    }
  }
  const g = githubSync.getSyncStatus()
  if (g.connected) {
    return {
      backend: 'github',
      active: true,
      lastSync: g.lastSync,
      error: g.error,
      initialPullStatus: g.initialPullStatus,
      pendingUploads,
      pendingChanges: githubSync.getPendingChangeCount(),
      autoSyncIntervalMs: githubAutoSyncDelayMs(BrowserWindow.getFocusedWindow() !== null),
      history: githubSync.getSyncHistory(),
      filesToday: githubSync.getSyncFilesToday(),
      conflictCopies: g.conflictCopies,
      unencryptedCopies: g.unencryptedCopies,
      conflictMerges: g.conflictMerges,
      ...(g.originChoice ? { originChoice: githubOriginLabels(g.originChoice) } : {}),
      github: { owner: g.owner, repo: g.repo },
    }
  }
  return { backend: 'none', active: false, initialPullStatus: 'pending', pendingUploads, pendingChanges: 0 }
}

type OriginChoiceLabels = NonNullable<ActiveSyncStatus['originChoice']>

/** GitHub: 'owner/repo' on both sides; a stale origin names the Cloud account the notes came from. */
function githubOriginLabels(choice: githubSync.OriginChoice): OriginChoiceLabels {
  return {
    previous: choice.stale ? choice.staleFrom?.email ?? '' : `${choice.previous.owner}/${choice.previous.repo}`,
    next: `${choice.next.owner}/${choice.next.repo}`,
    key: githubOriginChoiceKey(choice),
    ...(choice.stale ? { stale: true as const } : {}),
  }
}

/** Cloud: account emails ('' = unknown); a stale origin names the GitHub repo the notes came from. */
function cloudOriginLabels(choice: cloudSync.CloudOriginChoice): OriginChoiceLabels {
  const previous = choice.stale
    ? choice.staleFrom ? `${choice.staleFrom.owner}/${choice.staleFrom.repo}` : ''
    : choice.previous.email ?? ''
  return {
    previous,
    next: choice.next.email ?? '',
    key: cloudOriginChoiceKey(choice),
    ...(choice.stale ? { stale: true as const } : {}),
    ...(choice.githubConnected ? { disconnectsGithub: true as const } : {}),
  }
}
