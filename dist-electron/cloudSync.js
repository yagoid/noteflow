"use strict";
// NoteFlow Cloud E2EE sync engine (phase 4.2, stage 2) — the paid counterpart
// of githubSync.ts, speaking to the public.files table (migration 0004) via
// PostgREST. Same file-per-relative-path model, so main.ts can route through
// either backend behind the SyncProvider interface (syncProvider.ts). Conflicts
// are decided per FILE in three ways (base / local / remote) once a folder's
// anchor has a known base (SyncState.bases, migration 0014 — see
// planThreeWayDir); without one, the historical rule (the note folder is the
// unit, note.md's `updated:` decides).
//
// Deliberate differences vs GitHub Sync (documented in
// `.agents/context/cloud/engine.md` § "Lo que es distinto de GitHub a propósito"):
//   - NO mutation queue: the Contents API serialization invariant is a GitHub
//     workaround — Postgres handles concurrent upserts natively. Note rows and
//     root metadata JSONs go through a CONDITIONAL upsert (RPC
//     cloud_upsert_file_v2, migration 0014: rejected when the row moved past
//     this device's base seq; fallback cloud_upsert_file, 0011: rejected when
//     the server holds a newer version of the folder); forced uploads are plain
//     upserts (merge-duplicates). One retry on network errors / 5xx either way.
//   - Deletions propagate via TOMBSTONES (deleted=true, content_ct blanked),
//     not via absence: the incremental pull can't see "missing" rows, and a
//     tombstone is exactly the "this was deleted" signal absence used to imply.
//     Local deletion still applies the safety rule (local updated <= lastSync).
//   - NO sha cache: the incremental pull (seq > pullSeq, the server-assigned
//     change number of migration 0008) already skips unchanged rows without
//     any per-file GET. What GitHub's cache also provides — the BASE of the
//     three-way check — is SyncState.bases here (server seq + content hash).
//   - The journal of pending remote mutations IS kept (offline durability) —
//     it reuses the pure transitions of syncState.ts, persisted in its own
//     userData/cloud-sync-state.json (never shared with the GitHub journal:
//     the two backends must not replay each other's ops).
//   - Autosync is PUSH-driven (stage 3): a Supabase Realtime subscription
//     (cloudRealtime.ts) signals remote changes and main.ts runs the sync
//     cycle; the CLOUD_AUTO_SYNC_INTERVAL_MS loop stays as a safety net.
//
// E2EE invariants: every row is encrypted with cloudCrypto.ts before leaving
// the process; the DEK comes from cloudKeys.ts (main-process memory only) and
// every push/pull gates on the key session being unlocked.
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CLOUD_AUTO_SYNC_INTERVAL_MS = void 0;
exports.getSyncHistory = getSyncHistory;
exports.getSyncFilesToday = getSyncFilesToday;
exports.loadCloudSyncSettings = loadCloudSyncSettings;
exports.initCloudSync = initCloudSync;
exports.isCloudSyncEnabled = isCloudSyncEnabled;
exports.getCloudSyncStatus = getCloudSyncStatus;
exports.setConflictCopyLabel = setConflictCopyLabel;
exports.setUnencryptedCopyLabel = setUnencryptedCopyLabel;
exports.setConflictMarkerLabels = setConflictMarkerLabels;
exports.dismissConflictCopies = dismissConflictCopies;
exports.onStatusChanged = onStatusChanged;
exports.onRemoteConflict = onRemoteConflict;
exports.hasPendingRemoteMutations = hasPendingRemoteMutations;
exports.hasPendingPullRetries = hasPendingPullRetries;
exports.bindCloudSyncToAccount = bindCloudSyncToAccount;
exports.refreshCloudOriginGate = refreshCloudOriginGate;
exports.isCloudOriginGateBlocked = isCloudOriginGateBlocked;
exports.getCloudOriginChoice = getCloudOriginChoice;
exports.resolveCloudOriginChoice = resolveCloudOriginChoice;
exports.getStoredCloudOriginIdentity = getStoredCloudOriginIdentity;
exports.enableCloudSync = enableCloudSync;
exports.disableCloudSync = disableCloudSync;
exports.schedulePush = schedulePush;
exports.pushPathsNow = pushPathsNow;
exports.flushPathForSnapshot = flushPathForSnapshot;
exports.scheduleDelete = scheduleDelete;
exports.scheduleDeleteDir = scheduleDeleteDir;
exports.pullNotes = pullNotes;
exports.planLiveCatchUp = planLiveCatchUp;
exports.retrySyncJournal = retrySyncJournal;
const electron_1 = require("electron");
const crypto_1 = require("crypto");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const account = __importStar(require("./account"));
const cloudKeys = __importStar(require("./cloudKeys"));
const cloudRealtime = __importStar(require("./cloudRealtime"));
const githubSync = __importStar(require("./githubSync"));
const cloudKeys_1 = require("./cloudKeys");
const cloudAccessErrors_1 = require("./cloudAccessErrors");
const cloudConfig_1 = require("./cloudConfig");
const settingsFile_1 = require("./settingsFile");
const syncStateFile_1 = require("./syncStateFile");
const diskBases_1 = require("./diskBases");
const baseStore_1 = require("./baseStore");
const sectionMerge_1 = require("./sectionMerge");
const githubMetadata_1 = require("./githubMetadata");
const noteFormat_1 = require("./noteFormat");
const agentTasks_1 = require("./agentTasks");
const localOnlyNotes_1 = require("./localOnlyNotes");
const liveCatchUpLogic_1 = require("./liveCatchUpLogic");
const cloudCrypto_1 = require("./cloudCrypto");
const cloudSyncLogic_1 = require("./cloudSyncLogic");
const conflictCopy_1 = require("./conflictCopy");
const syncState_1 = require("./syncState");
const syncHistory_1 = require("./syncHistory");
const syncOrigin_1 = require("./syncOrigin");
// ── Constants ─────────────────────────────────────────────────────────────────
/**
 * Safety-net cadence of the periodic sync loop. Remote changes normally arrive
 * via the Realtime subscription (cloudRealtime.ts) within seconds — this timer
 * only covers a down/undelivered WebSocket and drains the journal of pending
 * local mutations while offline.
 */
exports.CLOUD_AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000;
// Same debounce as the GitHub push: avoids spamming the API while typing.
const PUSH_DEBOUNCE_MS = 5000;
const LOCKED_ERROR = 'Cloud keys are locked. Unlock NoteFlow Cloud to sync.';
const SUBSCRIPTION_ERROR = 'An active NoteFlow Cloud subscription is required to upload changes.';
const NOT_SIGNED_IN_ERROR = 'Sign in to your NoteFlow account to use NoteFlow Cloud.';
// Shown while the pull retry set is non-empty and no fresher error is set — a
// later successful push must not hide that remote changes are still missing here.
const PULL_RETRY_PENDING_ERROR = 'Some remote changes could not be applied on this device; they will be retried.';
// Thrown by the last-moment check of an upload / tombstone while the origin
// gate is closed (defence in depth: the entry points already refuse).
const ORIGIN_PENDING_ERROR = 'NoteFlow Cloud is paused until you choose what to do with the notes on this device.';
// ── Settings helpers ──────────────────────────────────────────────────────────
function getSettingsPath() {
    return path_1.default.join(electron_1.app.getPath('userData'), 'settings.json');
}
function readSettings() {
    return (0, settingsFile_1.readSettingsFile)(getSettingsPath()); // unreadable → a `{}` writeSettings refuses to save
}
function writeSettings(data) {
    (0, settingsFile_1.writeSettingsFile)(getSettingsPath(), data); // owner-only (0600) on POSIX
}
// Merge-writes only the fields this module owns — cloudKeys.ts stores
// encryptedDek in the same settings.cloudSync section.
function patchSettings(patch) {
    const settings = readSettings();
    const section = { ...(settings.cloudSync ?? {}), ...patch };
    for (const key of Object.keys(section)) {
        if (section[key] === undefined)
            delete section[key];
    }
    const saved = settings.cloudSync;
    if (!(0, settingsFile_1.onlyLastSyncMoved)(saved, section)) {
        settings.cloudSync = section;
        writeSettings(settings);
    }
    cloudSettings = section;
}
// ── Module state ──────────────────────────────────────────────────────────────
let notesDirPath = null;
let cloudSettings = null;
let syncError;
let initialPullStatus = 'pending';
let statusListener = null;
// Conflict copies made this session (see ConflictCopiesNotice) and the
// localized label of their titles — injected by main.ts (the engine can't
// import main), English until then.
let conflictCopies;
let conflictCopyLabel = () => 'conflict copy';
// The same, for an edit of another device to a note encrypted here: kept as a
// note of its own that is NOT encrypted (recoverSectionOfEncryptedNote).
let unencryptedCopies;
let unencryptedCopyLabel = () => 'unencrypted copy';
// Notes merged with conflict blocks this session, and the localized marker
// lines of those blocks (injected by main.ts like the copy label).
let conflictMerges;
let conflictMarkerLabels = () => cloudSyncLogic_1.DEFAULT_SECTION_CONFLICT_LABELS;
// Pending debounced pushes, keyed by relPath (same semantics as githubSync).
const pushTimers = new Map();
// Session-only activity history for the titlebar sync card (see syncHistory.ts).
// Uploads/tombstones are counted by trackActivity, downloads at the end of pullNotes.
const syncHistory = (0, syncHistory_1.createSyncHistory)();
/** This session's sync activity (oldest first) — exposed via getActiveSyncStatus. */
function getSyncHistory() {
    return syncHistory.list();
}
/** Files moved today (local day) this session — the sync card's "X files today". */
function getSyncFilesToday() {
    return syncHistory.filesToday();
}
// Per-note-key cache: '<dir>' (note folders) or '<name>.json' (root metadata)
// → unwrapped note key. Seeded by pulls, populated on demand by pushes.
const noteKeyCache = new Map();
// Fingerprint (sha-256) of the DEK the cache above was built under — never the
// DEK itself. A different DEK in use clears the cache: note keys of one DEK
// must never be wrapped under another (see adoptDek).
let noteKeyCacheDekId = null;
// Logged once per session when the server lacks the conditional upsert RPC.
let conditionalFallbackLogged = false;
// The server answered that it lacks cloud_upsert_file_v2 (migration 0014):
// uploads go straight to cloud_upsert_file for the rest of the session
// (logged once, when set).
let baseUpsertMissing = false;
// relPath → hashForBase of every note upload not answered yet, oldest first:
// the one on the wire and the ones queued behind it (see uploadFileRow).
const inFlightUploads = new Map();
// relPath → tail of that file's upload queue (resolves when its last upload settles).
const uploadQueues = new Map();
// relPath → the uploads ON THE WIRE (request sent, not answered): their row may
// already be on the server — see ownEchoHashes.
const sentUploads = new Map();
// ── Versions this disk sent (BaseState.sent) ──────────────────────────────────
// An upload whose answer was lost (network error, timeout, 5xx), or whose process
// died, may be on the server all the same: its row is this disk's own version.
function rememberSent(relPath, version) {
    saveBases((st) => (0, baseStore_1.addSent)(st, relPath, { hash: version.hash, at: Date.now(), stamp: version.updatedAtMs }));
}
function forgetSent(relPath, version) {
    saveBases((st) => (0, baseStore_1.dropSent)(st, relPath, version.hash, version.updatedAtMs));
}
/** The versions sent and not confirmed, as ownEchoHashes takes them. */
function unconfirmedVersions() {
    const out = new Map();
    const sent = baseView()?.store.read().sent ?? {};
    for (const [rel, list] of Object.entries(sent)) {
        out.set(rel, list.flatMap((v) => (v.stamp === undefined ? [] : [{ hash: v.hash, updatedAtMs: v.stamp }])));
    }
    return out;
}
function removeFromList(map, relPath, item) {
    const left = [...(map.get(relPath) ?? [])];
    const i = left.indexOf(item);
    if (i !== -1)
        left.splice(i, 1);
    if (left.length > 0)
        map.set(relPath, left);
    else
        map.delete(relPath);
}
/** The sync state was reset (another account / origin): no upload of the old one is "ours" any more. */
function forgetOwnUploads() {
    inFlightUploads.clear();
    sentUploads.clear();
}
// In-flight remote mutations (upserts/tombstones) — the auto-sync pull defers
// while > 0, same stand-down as GitHub's queue counter.
let pendingMutations = 0;
// Set on an RLS 403: pauses journal upsert drains while the LOCAL entitlement
// also says "no cloud" so an expired subscription doesn't retry-loop every
// poll tick. Cleared by any successful write.
let entitlementBlocked = false;
/**
 * An RLS 403 on a write: the server says the subscription is gone. Pauses the
 * drain (entitlementBlocked) and re-checks the plan right away — fire-and-forget,
 * like the AI proxy's 403 — unless the local view already KNOWS (fresh) that
 * there is no cloud entitlement: the fresh "no cloud" answer is what switches
 * Cloud off (main.ts → planEntitlementSurfaces) instead of waiting for the
 * next scheduled refresh. Concurrent calls share one in-flight fetch.
 */
function markEntitlementBlocked() {
    entitlementBlocked = true;
    const status = account.getAccountStatus();
    const knownNoCloud = status.entitlementsKnown && !status.entitlements.cloud && !account.areEntitlementsFromCache();
    if (!knownNoCloud)
        void account.refreshEntitlements();
}
let retryInFlight = false;
// ── Durable journal (reuses syncState.ts, own file — never GitHub's) ──────────
let syncState = null;
function getSyncStatePath() {
    return path_1.default.join(electron_1.app.getPath('userData'), 'cloud-sync-state.json');
}
function getState() {
    if (!syncState) {
        // Missing or unusable (main file and its copy) → empty: see basesLost.
        const { raw, fromCopy } = (0, syncStateFile_1.readStateFile)(getSyncStatePath());
        syncState = (0, syncState_1.parseSyncState)(raw);
        const view = baseView();
        if (view)
            syncState.bases = view.pull(syncState.bases);
        if (fromCopy) {
            // (Their bases go with them, in the store too: those files are not on this disk.)
            if ((0, syncState_1.journalDropDeletes)(syncState, (rel) => notesDirPath !== null && !(0, agentTasks_1.isAgentFilePath)(rel) && isEncryptedOnDisk(rel)))
                saveBases();
            // The copy may lack bases: rebuilt by content (the bases bootstrap) before
            // anything is uploaded. Recorded now — the next write of the state makes
            // it look whole again.
            try {
                if ((cloudSettings ?? loadCloudSyncSettings()).basesBootstrapped)
                    patchSettings({ basesBootstrapped: undefined });
            }
            catch (err) {
                console.error('[CloudSync] could not record that the bases must be rebuilt:', redactError(err));
            }
        }
    }
    const bases = baseView();
    if (bases)
        syncState.bases = bases.pull(syncState.bases, RECENT_READ_MS);
    return syncState;
}
/** A reading of the store this recent is good enough outside a note's lock (another process' move only waits a moment). */
const RECENT_READ_MS = 50;
const PULL_YIELD_EVERY = 25;
function yieldToEvents() {
    return new Promise((resolve) => setImmediate(resolve));
}
/**
 * The store could be read by the last lockedState()? When it can't (EBUSY, another
 * process replacing it) the bases are an earlier reading: a deletion or an overwrite
 * of the disk decided on them waits for the next pull.
 */
function basesFresh() {
    return !baseView()?.stale;
}
/** getState with the bases as they are now: at the start of every section under a note's lock (I3). See basesFresh. */
function lockedState() {
    const state = getState();
    const bases = baseView();
    if (bases)
        state.bases = bases.pull(state.bases);
    return state;
}
// The bases (SyncState.bases) are the shared store's of this notes dir and account
// (baseStore.ts): read again whenever another process moved one. The state file
// keeps the journal, and a copy of them for an earlier version.
let view = null;
let ownStateSig = '';
function storeFor(notesDir, userId) {
    return (0, diskBases_1.openAppBaseStore)({
        backend: 'cloud', notesDir, defaultDir: notesDirContext().default, remote: userId, userData: electron_1.app.getPath('userData'),
        // (The file says no account: it is the owner's, settings.cloudSync.userId.)
        ownBases: (data) => ((cloudSettings ?? loadCloudSyncSettings()).userId === userId ? (0, diskBases_1.cloudBases)(data.bases) : null),
        ownSig: () => ownStateSig,
    });
}
function baseView() {
    const userId = cloudSettings?.userId;
    if (!userId || !notesDirPath)
        return null;
    const name = JSON.stringify([userId, notesDirPath]);
    if (view?.name !== name) {
        view = { name, bases: new diskBases_1.BaseView(storeFor(notesDirPath, userId), (b) => b, (b) => b) };
    }
    return view.bases;
}
/** Saves the bases this process moved (each one only while no other process moved it) and `also` (the sent versions). */
function saveBases(also) {
    const bases = baseView();
    if (!bases)
        return true;
    const state = getState();
    try {
        state.bases = bases.push(state.bases, also);
        return true;
    }
    catch (err) {
        // The lock busy: nothing written, tried again in a moment (see githubSync's saveBases).
        if (err instanceof baseStore_1.BaseStoreBusyError) {
            basesRetry ?? (basesRetry = setTimeout(() => {
                basesRetry = null;
                saveBases();
            }, BASES_RETRY_MS));
        }
        else
            console.error('[CloudSync] failed to save the shared bases:', String(err));
        return false;
    }
}
const BASES_RETRY_MS = 300;
let basesRetry = null;
/** Another account, or the notes replaced: no base of this dir means anything any more. Throws. */
function resetBases(userId) {
    view = null;
    ownStateSig = '';
    if (!notesDirPath)
        return;
    if (!userId) {
        (0, diskBases_1.forgetAppStores)('cloud', notesDirPath);
        return;
    }
    const fresh = storeFor(notesDirPath, userId);
    fresh.reset();
    (0, diskBases_1.forgetAppStores)('cloud', notesDirPath, fresh.key);
}
// A bootstrap ran in this session with no base at all: whatever it left is
// what there is (nothing on the server), not a state to rebuild on every pull.
let lostBasesRebuilt = false;
/** The bases are gone (state file lost) although this device had reconciled notes: see needsBasesBootstrap. */
function basesLost(s, notesDir) {
    if (lostBasesRebuilt || s.basesBootstrapped !== true)
        return false;
    // (Read from its copy: it may lack some.)
    if (Object.keys(getState().bases).length > 0 && !baseView()?.store.read().restored)
        return false;
    try {
        return (0, noteFormat_1.listNoteDirs)(notesDir).some((dir) => !(0, localOnlyNotes_1.isLocalOnlyDir)(notesDir, dir));
    }
    catch {
        return false;
    }
}
/** `fresh`: reset on purpose (another account) — see writeStateFile. */
function persistState(opts = {}) {
    const shared = !opts.fresh && saveBases() && baseView() !== null;
    try {
        (0, syncStateFile_1.writeStateFile)(getSyncStatePath(), (0, syncState_1.serializeSyncState)(getState(), shared), opts);
        ownStateSig = shared ? diskBases_1.baseStoreIo.signature(getSyncStatePath()) : '';
    }
    catch (err) {
        console.error('[CloudSync] failed to persist cloud-sync-state.json:', String(err));
    }
}
// ── Base contents ─────────────────────────────────────────────────────────────
// The text behind the base hash of each note file and root metadata JSON (in the
// store), for the merge of one both sides changed (mergeSectionText,
// mergeAnchors, mergeMetadata). note.md is kept without its `updated` stamps,
// which its hash leaves out (baseStoreText).
/** The backup of the remote version of a root metadata JSON ('groups.json' → 'groups.remote.json'), next to the local one's. */
function remoteBackupName(relPath) {
    return relPath.replace(/\.json$/, '.remote.json');
}
/** A root metadata JSON (groups.json…): it has a base like a note file, and merges against it. */
function isRootMetadata(relPath) {
    return cloudSyncLogic_1.CLOUD_METADATA_FILENAMES.includes(relPath);
}
/** The base of a synced file was just recorded with this content: keep the text behind its hash. */
function storeBaseContent(relPath, content) {
    if ((0, cloudSyncLogic_1.noteDirOf)(relPath) !== null || isRootMetadata(relPath))
        baseView()?.store.putContent((0, cloudSyncLogic_1.baseStoreText)(relPath, content));
}
/** The text behind a base hash, or null (unknown). */
function readBaseContent(hash) {
    return baseView()?.store.getContent(hash) ?? null;
}
/** End of a correct pull: drop the base contents no base references any more. */
function pruneBaseContents() {
    const contents = baseView()?.store;
    if (!contents)
        return;
    const keep = new Set();
    for (const [rel, base] of Object.entries(getState().bases)) {
        if ((0, cloudSyncLogic_1.noteDirOf)(rel) === null && !isRootMetadata(rel))
            continue;
        keep.add(base.hash);
        // A base recorded by a build that did not keep note.md's text: kept from
        // now on, while the file on disk still is that base.
        if (!(0, cloudSyncLogic_1.isAnchorPath)(rel) || !notesDirPath || contents.hasContent(base.hash))
            continue;
        try {
            const onDisk = fs_1.default.readFileSync(path_1.default.join(notesDirPath, rel), 'utf-8');
            if ((0, cloudSyncLogic_1.hashForBase)(rel, onDisk) === base.hash)
                storeBaseContent(rel, onDisk);
        }
        catch { /* not here */ }
    }
    contents.pruneContent(keep);
}
// ── Public lifecycle / status ─────────────────────────────────────────────────
function loadCloudSyncSettings() {
    const settings = readSettings();
    cloudSettings = settings.cloudSync ?? { enabled: false };
    return cloudSettings;
}
/** Boot hook: remembers the notes dir (needed to read anchors/journal drains) and derives the origin gate. */
function initCloudSync(notesDir) {
    notesDirPath = notesDir;
    loadCloudSyncSettings();
    // The account, the notes or settings.json may have changed since the last
    // run (another account signed in by the CLI, notes replaced by GitHub's
    // "use only the notes from …"): a pending choice survives restarts this way.
    refreshCloudOriginGate();
}
function isCloudSyncEnabled() {
    return (cloudSettings ?? loadCloudSyncSettings()).enabled;
}
function getCloudSyncStatus() {
    const s = cloudSettings ?? loadCloudSyncSettings();
    const originChoice = getCloudOriginChoice();
    return {
        configured: (0, cloudConfig_1.isCloudConfigured)(),
        enabled: s.enabled,
        signedIn: account.getAccountStatus().signedIn,
        keysState: cloudKeys.getKeysState(),
        keysMode: cloudKeys.getKeysMode(),
        lastSync: s.lastSync,
        error: syncError ?? (hasPendingPullRetries() ? PULL_RETRY_PENDING_ERROR : undefined),
        initialPullStatus,
        pendingChanges: (0, syncState_1.countPendingChanges)(getState(), (key) => pushTimers.has(key)),
        realtimeConnected: cloudRealtime.isCloudRealtimeConnected(),
        conflictCopies,
        unencryptedCopies,
        conflictMerges,
        ...(originChoice ? { originChoice } : {}),
    };
}
/** main.ts injects the localized "conflict copy" label (electron/i18n.ts), resolved at copy time. */
function setConflictCopyLabel(label) {
    conflictCopyLabel = label;
}
/** main.ts injects the localized label of the title of an unencrypted copy (electron/i18n.ts). */
function setUnencryptedCopyLabel(label) {
    unencryptedCopyLabel = label;
}
/** main.ts injects the localized marker lines of the conflict blocks a merge writes (electron/i18n.ts). */
function setConflictMarkerLabels(labels) {
    conflictMarkerLabels = labels;
}
/** The user dismissed the conflict notice of the sync status card (copies and merges with markers). */
function dismissConflictCopies() {
    conflictCopies = undefined;
    unencryptedCopies = undefined;
    conflictMerges = undefined;
}
function onStatusChanged(cb) {
    statusListener = cb;
}
// A conditional upload came back stale (the server holds a version of the
// file this device has not reconciled): main.ts schedules a pull soon
// (debounced, with a floor between two — staleResolvePullDelay) instead of
// waiting for the next Realtime signal or the 5-min tick. Same role as
// githubSync.onRemoteConflict.
let remoteConflictListener = null;
function onRemoteConflict(cb) {
    remoteConflictListener = cb;
}
function notifyStaleUpload(gen) {
    if (gen === stateGeneration)
        remoteConflictListener?.();
}
function setInitialPullStatus(status) {
    if (initialPullStatus === status)
        return;
    initialPullStatus = status;
    statusListener?.();
}
/** True while remote writes/deletes are in flight (auto-sync pull defers). */
function hasPendingRemoteMutations() {
    return pendingMutations > 0;
}
/**
 * True while remote rows that failed to apply on this device are waiting in
 * the pull retry set — this device is NOT a complete copy of the server yet.
 */
function hasPendingPullRetries() {
    const s = cloudSettings ?? loadCloudSyncSettings();
    return Object.keys((0, cloudSyncLogic_1.parsePullRetry)(s.pullRetry)).length > 0;
}
// ── Account owner of the sync state ───────────────────────────────────────────
/**
 * Binds the persisted sync state to the signed-in account. main.ts calls it on
 * every account status change; every engine entry point that touches the
 * server or the journal calls it too (ensureStateOwner), so a stale owner can
 * never act. When the recorded owner is ANOTHER account
 * (shouldResetCloudState) everything that belongs to it is dropped: watermark,
 * lastSync, pull retry set, the journal (account A's pending ops must never be
 * replayed into account B), the note-key cache and armed push timers; the push
 * gate closes until the new account's first pull. An unknown owner (state of
 * an earlier build) is adopted without a reset; signed out → no-op. Returns
 * true when the state was reset.
 *
 * Before a reset overwrites cloudSync.userId, the previous owner is recorded
 * as the notes dir's Cloud origin when none was (an install from before the
 * origin gate: see resolveStoredCloudOrigin) — otherwise the next account
 * would adopt these notes without asking. If that can't be written, nothing
 * is reset: the previous owner stays recorded and the origin gate blocks
 * everything (ownerMismatch) until it can.
 *
 * Also re-derives the origin gate (main.ts calls this on every account change).
 */
function bindCloudSyncToAccount(userId) {
    const reset = bindStateOwner(userId);
    refreshCloudOriginGate();
    return reset;
}
function bindStateOwner(userId) {
    if (!userId)
        return false;
    const s = cloudSettings ?? loadCloudSyncSettings();
    if (s.userId === userId)
        return false;
    if ((0, cloudSyncLogic_1.shouldResetCloudState)(s.userId, userId)) {
        if (!seedCloudOriginFromOwner()) {
            console.error('[CloudSync] could not record the previous account as the notes dir origin — the account switch waits');
            return false;
        }
        resetCloudSyncState(userId);
        return true;
    }
    // Unknown owner: adopt — but only when there is state to own (never write a
    // cloudSync section for a machine that never used Cloud).
    const hasState = s.enabled ||
        s.lastSync !== undefined ||
        s.pullSeq !== undefined ||
        s.pullCursor !== undefined ||
        Object.keys(getState().ops).length > 0;
    if (hasState) {
        // Best effort: an unwritable settings.json leaves the owner unknown (the
        // next entry point retries) — it must not make every entry point throw;
        // the origin gate is what keeps a failed write from opening anything.
        try {
            patchSettings({ userId });
        }
        catch (err) {
            console.error('[CloudSync] could not record the sync state owner:', String(err));
        }
    }
    return false;
}
function ensureStateOwner() {
    return bindStateOwner(account.getUserId());
}
/**
 * The persisted sync state still belongs to ANOTHER account than the signed-in
 * one — only possible when bindStateOwner could not record the previous owner
 * as the origin (and so did not reset). Nothing may act on that state.
 */
function ownerMismatch() {
    const userId = account.getUserId();
    const owner = (cloudSettings ?? loadCloudSyncSettings()).userId;
    return !!userId && !!owner && owner !== userId;
}
// Bumped by every reset: work that started under one account (a pull, a drain,
// an upload) captures it at entry and re-checks it after each await, so it
// never persists anything — watermark, retry set, journal, initialPullStatus,
// catch-up — nor sends a request once the account changed underneath it.
let stateGeneration = 0;
/** Raised when the account switched while an operation was in flight: it stops without side effects. */
class AccountSwitchedError extends Error {
    constructor() {
        super('NoteFlow Cloud account changed — operation discarded');
    }
}
function assertGeneration(gen) {
    if (gen !== stateGeneration)
        throw new AccountSwitchedError();
}
function resetCloudSyncState(userId) {
    stateGeneration++;
    forgetOwnUploads();
    pushTimers.forEach((t) => clearTimeout(t));
    pushTimers.clear();
    view = null;
    syncState = (0, syncState_1.emptySyncState)();
    persistState({ fresh: true });
    noteKeyCache.clear();
    noteKeyCacheDekId = null;
    entitlementBlocked = false;
    syncError = undefined;
    conflictCopies = undefined; // the previous account's notice
    unencryptedCopies = undefined;
    conflictMerges = undefined;
    try {
        resetBases(userId);
    }
    catch (err) {
        console.error('[CloudSync] could not reset the shared bases:', String(err));
    }
    patchSettings({
        userId,
        pullSeq: undefined,
        pullCursor: undefined,
        lastSync: undefined,
        pullRetry: undefined,
        basesBootstrapped: undefined,
        basesBootstrapPending: undefined,
    });
    console.log('[CloudSync] sync state belonged to another account — reset; the next pull reconciles from scratch');
    setInitialPullStatus('pending');
    statusListener?.();
}
// null = not evaluated yet. `userId` = the account it was computed for (an
// account switched under a cached gate re-derives it on the next check).
let originGate = null;
function sameCloudGate(a, b) {
    if (!a || !b)
        return a === b;
    if (a.state !== b.state || a.userId !== b.userId)
        return false;
    const ca = a.choice;
    const cb = b.choice;
    if (!ca || !cb)
        return ca === cb;
    return (ca.previous.userId === cb.previous.userId && ca.previous.email === cb.previous.email &&
        ca.next.userId === cb.next.userId && ca.next.email === cb.next.email &&
        ca.stale === cb.stale && ca.staleFrom?.owner === cb.staleFrom?.owner && ca.staleFrom?.repo === cb.staleFrom?.repo);
}
/**
 * Records the sync state's owner (cloudSync.userId) as the Cloud origin when
 * no origin was recorded yet — see resolveStoredCloudOrigin — right before a
 * reset overwrites that owner. Always for the DEFAULT notes dir (the one whose
 * state settings.json holds), whatever dir this process syncs: in an override
 * (NOTEFLOW_NOTES_DIR) that record is foreign and ignored, but back in the
 * default dir it still protects the notes that came from the owner that left
 * (worst case one question too many, never an upload). Strict: false when
 * settings.json can't be read or written (callers must not go on with anything
 * that loses the previous owner). Nothing to seed → true.
 */
function seedCloudOriginFromOwner() {
    const parsed = (0, syncOrigin_1.readSettingsStrict)(getSettingsPath());
    if (parsed === null)
        return false;
    const def = (0, syncOrigin_1.defaultNotesDir)();
    const stored = (0, syncOrigin_1.resolveStoredCloudOrigin)(parsed, { current: def, default: def });
    if (!stored?.seeded)
        return true;
    return (0, syncOrigin_1.writeSyncOriginFile)(getSettingsPath(), stored.identity);
}
/**
 * The notes dir this process syncs and the default one: a stored origin only
 * counts for its own dir (syncOrigin.ts, `notesDir`) — and the seed from
 * cloudSync.userId only happens for the default dir. main.ts sets the notes dir
 * at boot (initCloudSync); until then the default is assumed.
 */
function notesDirContext() {
    const def = (0, syncOrigin_1.defaultNotesDir)();
    return { current: notesDirPath ?? def, default: def };
}
/** The signed-in account as an origin identity (its email is only the dialog's label), for the current notes dir. */
function signedInCloudIdentity(userId) {
    const email = account.getAccountStatus().email;
    return { kind: 'cloud', userId, ...(email ? { email } : {}), notesDir: (0, syncOrigin_1.normalizeNotesDir)(notesDirContext().current) };
}
// Per-account fields of settings.cloudSync dropped when the dir's origin moves
// to another account (or a stale one is adopted again). Same set as
// resetCloudSyncState; encryptedDek / keysMode (cloudKeys.ts) are not touched.
const PER_ACCOUNT_SYNC_KEYS = ['pullSeq', 'pullCursor', 'lastSync', 'pullRetry', 'basesBootstrapped', 'basesBootstrapPending'];
/**
 * Records `id` as this dir's Cloud origin. With `reset` (another account, a
 * stale origin, or a resolved choice) everything describing the remote state
 * as this device knew it goes too — the journal (cloud-sync-state.json:
 * pending ops and three-way bases), the base contents, the note-key cache,
 * armed push timers, conflict notices — and the in-flight work of the old
 * state is discarded (stateGeneration), so the next pull is a first sync.
 *
 * Strict, in this order (the disk can never hold "origin = B" next to state
 * that describes A):
 * 1. cloud-sync-state.json is rewritten empty and that write must succeed
 *    (unlike persistState, which swallows errors);
 * 2. ONE read-modify-write of settings.json drops the per-account fields of
 *    the cloudSync READ FROM THE FILE, sets cloudSync.userId (only with
 *    `reset` — otherwise bindStateOwner owns it) and syncOrigin.cloud; with
 *    `markGithubStale` ("use only the notes from <account>" just replaced the
 *    notes) the same write marks syncOrigin.github stale;
 * 3. only then the in-memory settings.
 * Any failure → false; the callers keep the gate closed ('unreadable').
 */
function adoptCloudOrigin(id, opts) {
    const settingsPath = getSettingsPath();
    if ((0, syncOrigin_1.readSettingsStrict)(settingsPath) === null) {
        console.error('[CloudSync] could not record the notes dir origin (settings.json unreadable)');
        return false;
    }
    if (opts.reset) {
        const empty = (0, syncState_1.emptySyncState)();
        try {
            (0, syncStateFile_1.writeStateFile)(getSyncStatePath(), (0, syncState_1.serializeSyncState)(empty), { fresh: true });
            resetBases(id.userId);
        }
        catch (err) {
            console.error('[CloudSync] could not reset cloud-sync-state.json — the notes dir origin is not changed:', String(err));
            return false;
        }
        stateGeneration++;
        forgetOwnUploads();
        syncState = empty;
        pushTimers.forEach((t) => clearTimeout(t));
        pushTimers.clear();
        noteKeyCache.clear();
        noteKeyCacheDekId = null;
        entitlementBlocked = false;
        syncError = undefined;
        conflictCopies = undefined;
        unencryptedCopies = undefined;
        conflictMerges = undefined;
    }
    let written;
    try {
        const settings = (0, syncOrigin_1.readSettingsStrict)(settingsPath);
        if (settings === null)
            throw new Error('settings.json became unreadable');
        let next = settings;
        if (opts.reset) {
            const raw = settings.cloudSync;
            const fileSync = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
            for (const key of PER_ACCOUNT_SYNC_KEYS)
                delete fileSync[key];
            fileSync.userId = id.userId;
            next = { ...settings, cloudSync: fileSync };
        }
        next = (0, syncOrigin_1.withSyncOrigin)(next, id);
        if (opts.markGithubStale) {
            const dirs = notesDirContext();
            next = (0, syncOrigin_1.withOriginMarkedStale)((0, syncOrigin_1.withSeededOrigin)(next, 'github', dirs), 'github', dirs);
        }
        writeSettings(next);
        written = next;
    }
    catch (err) {
        console.error('[CloudSync] could not record the notes dir origin (settings.json unwritable):', String(err));
        return false;
    }
    if (opts.reset) {
        cloudSettings = written.cloudSync;
        setInitialPullStatus('pending');
    }
    return true;
}
/**
 * Recomputes the origin gate (see above) and returns its state. Cloud off, not
 * configured or signed out → 'clear' (nothing would sync anyway). `proceed`
 * decisions that adopt write right away, before anything is pulled: no origin
 * at all (first connection — the "unknown owner" rule) without a reset;
 * "another account / stale origin, but no synced notes on disk" with one.
 * Becoming blocked cancels armed pushes and puts initialPullStatus back to
 * 'pending'; every change is emitted through the status listener.
 */
function refreshCloudOriginGate() {
    // An adoption below emits status (initialPullStatus → statusListener →
    // main reads getCloudSyncStatus) before the new gate is cached: that nested
    // read gets the cached state instead of deriving (and adopting) again.
    if (gateRefreshing)
        return originGate?.state ?? 'unreadable';
    gateRefreshing = true;
    try {
        return deriveCloudOriginGate();
    }
    finally {
        gateRefreshing = false;
    }
}
let gateRefreshing = false;
function deriveCloudOriginGate() {
    const s = cloudSettings ?? loadCloudSyncSettings();
    const userId = account.getUserId();
    let next;
    if (!s.enabled || !(0, cloudConfig_1.isCloudConfigured)() || !userId) {
        next = { state: 'clear', userId };
    }
    else {
        const parsed = (0, syncOrigin_1.readSettingsStrict)(getSettingsPath());
        const stored = parsed === null ? undefined : (0, syncOrigin_1.resolveStoredCloudOrigin)(parsed, notesDirContext());
        if (parsed === null || (stored?.seeded && !(0, syncOrigin_1.writeSyncOriginFile)(getSettingsPath(), stored.identity))) {
            // Unreadable, or the implicit origin (an earlier build's sync state
            // owner) could not be recorded before deciding anything.
            next = { state: 'unreadable', userId };
        }
        else {
            const identity = signedInCloudIdentity(userId);
            const decision = (0, syncOrigin_1.decideOrigin)({
                stored: stored?.identity,
                next: identity,
                hasLocalNotes: () => (0, syncOrigin_1.hasSyncedLocalNotes)(notesDirPath),
                dirs: notesDirContext(),
            });
            if (decision.action === 'ask') {
                const prev = decision.previous.kind === 'cloud' ? decision.previous : null;
                // Stale: the notes on disk came from GitHub — name that repo if it is
                // the current GitHub origin.
                const gh = decision.stale ? (0, syncOrigin_1.getStoredIdentity)(parsed, 'github') : undefined;
                const staleFrom = gh?.kind === 'github' && !gh.stale ? { owner: gh.owner, repo: gh.repo } : undefined;
                next = {
                    state: 'ask',
                    userId,
                    choice: {
                        previous: { userId: prev?.userId ?? '', ...(prev?.email ? { email: prev.email } : {}) },
                        next: { userId, ...(identity.email ? { email: identity.email } : {}) },
                        ...(decision.stale ? { stale: true } : {}),
                        ...(staleFrom ? { staleFrom } : {}),
                    },
                };
            }
            else if (decision.adopt &&
                !adoptCloudOrigin(identity, { reset: decision.reason === 'changed-empty' || decision.reason === 'stale-empty' })) {
                // Fail-closed, as in GitHub: an origin that could not be recorded
                // must not open the gate.
                next = { state: 'unreadable', userId };
            }
            else {
                next = { state: 'clear', userId };
            }
        }
    }
    const prev = originGate;
    originGate = next;
    if (next.state !== 'clear' && (!prev || prev.state === 'clear')) {
        // Becoming blocked: nothing armed may fire, and the push gate closes
        // until a pull succeeds after the resolution.
        pushTimers.forEach((t) => clearTimeout(t));
        pushTimers.clear();
        setInitialPullStatus('pending');
    }
    if (!sameCloudGate(prev, next))
        statusListener?.();
    return next.state;
}
/**
 * Cached check for the hot paths: closed while the choice is pending or
 * settings.json is unreadable — re-derived if never computed or computed for
 * another account — and while the persisted state still belongs to another
 * account (ownerMismatch).
 */
function cloudOriginBlocked() {
    const state = !originGate || originGate.userId !== account.getUserId() ? refreshCloudOriginGate() : originGate.state;
    return state !== 'clear' || ownerMismatch();
}
/** True while nothing may sync with NoteFlow Cloud (origin choice pending, settings.json unreadable). */
function isCloudOriginGateBlocked() {
    return cloudOriginBlocked();
}
/** Throws (instead of sending) when the gate closed under an operation already running. */
function assertOriginOpen() {
    if (cloudOriginBlocked())
        throw new Error(ORIGIN_PENDING_ERROR);
}
/** The pending origin choice (the account the notes came from → the signed-in one), or null. */
function getCloudOriginChoice() {
    if (!originGate || originGate.userId !== account.getUserId())
        refreshCloudOriginGate();
    if (originGate?.state !== 'ask' || !originGate.choice)
        return null;
    // Live, not cached with the gate: GitHub can be connected / disconnected meanwhile.
    return githubSync.getSyncStatus().connected ? { ...originGate.choice, githubConnected: true } : originGate.choice;
}
/**
 * The user chose for a pending origin: 'merge' (B gets the local notes on the
 * first sync's catch-up and the device gets B's) or 'replace' (main.ts already
 * moved the local notes to the archive: the first sync only downloads).
 * Adopts the signed-in account as the origin with a reset — 'replace' also
 * marks the GitHub origin stale in the same write — and opens the gate. The
 * caller (main.ts) runs the sync cycle. Checks the CACHED state, like GitHub:
 * after 'replace' archived the notes, re-deriving would adopt on its own
 * ('changed-empty') — that outcome is accepted as already adopted.
 */
function resolveCloudOriginChoice(choice) {
    const s = cloudSettings ?? loadCloudSyncSettings();
    if (!s.enabled || !(0, cloudConfig_1.isCloudConfigured)())
        return { ok: false, error: 'not-enabled' };
    const userId = account.getUserId();
    if (!userId)
        return { ok: false, error: 'not-signed-in' };
    if (!originGate || originGate.userId !== userId)
        refreshCloudOriginGate();
    if (originGate?.state === 'unreadable')
        return { ok: false, error: 'settings-unreadable' };
    const parsed = (0, syncOrigin_1.readSettingsStrict)(getSettingsPath());
    if (parsed === null)
        return { ok: false, error: 'settings-unreadable' };
    const stored = (0, syncOrigin_1.resolveStoredCloudOrigin)(parsed, notesDirContext());
    // Another notes dir's record never resolves anything here (foreign-dir: no choice for this dir).
    const ownRecord = !!stored && (0, syncOrigin_1.originScope)(stored.identity, notesDirContext()) === 'own';
    const alreadyAdopted = ownRecord && !stored.seeded && !stored.identity.stale && stored.identity.userId === userId;
    if (originGate?.state !== 'ask' && !alreadyAdopted)
        return { ok: false, error: 'not-pending' };
    if (!alreadyAdopted) {
        if (!adoptCloudOrigin(signedInCloudIdentity(userId), { reset: true, markGithubStale: choice === 'replace' })) {
            return { ok: false, error: 'settings-unwritable' };
        }
    }
    else if (choice === 'replace' && !(0, syncOrigin_1.markSyncOriginStaleFile)(getSettingsPath(), 'github', notesDirContext())) {
        return { ok: false, error: 'settings-unwritable' };
    }
    refreshCloudOriginGate(); // same identity now → clear (emits the status change)
    return { ok: true };
}
/** The stored Cloud origin (archive label + manifest of 'replace'), seeded like the gate; null if none. */
function getStoredCloudOriginIdentity() {
    const parsed = (0, syncOrigin_1.readSettingsStrict)(getSettingsPath());
    return parsed ? (0, syncOrigin_1.resolveStoredCloudOrigin)(parsed, notesDirContext())?.identity ?? null : null;
}
/**
 * Turns Cloud sync on. Requires a signed-in account; the key session may still
 * be locked (pushes gate themselves and drain from the journal after unlock).
 * Mutual exclusion with GitHub Sync is routed in main.ts via syncProvider.ts.
 */
function enableCloudSync() {
    if (!(0, cloudConfig_1.isCloudConfigured)())
        return { ok: false, error: 'NoteFlow Cloud is not available in this build.' };
    if (!account.getAccountStatus().signedIn)
        return { ok: false, error: NOT_SIGNED_IN_ERROR };
    ensureStateOwner();
    const userId = account.getUserId();
    // Never claim another account's state for this one: if bindStateOwner could
    // not reset it (the previous owner could not be recorded as the origin), the
    // owner stays and the origin gate blocks until it can.
    patchSettings(userId && !ownerMismatch() ? { enabled: true, userId } : { enabled: true });
    // The notes dir may come from another account (or GitHub replaced them):
    // with a pending choice nothing below — pull, catch-up, drain — moves.
    // Derived BEFORE anything emits: a status broadcast with the gate still
    // cached as 'clear' would start Realtime for an instant (syncCloudRealtimeState).
    refreshCloudOriginGate();
    // GitHub Sync is now paused (syncProvider gives Cloud priority) and its
    // `lastSync` freezes while notes keep arriving here, so its pull's
    // local-deletion rule ("absent from remote + older than lastSync ⇒ deleted
    // remotely") stops being sound. Flag it so the next GitHub pull reconciles
    // instead of deleting. No-op if GitHub isn't connected.
    githubSync.markNeedsFullReconcile();
    // GitHub's origin gate depends on whether Cloud owns the notes dir (with Cloud
    // on GitHub never asks): re-derive it now that the flag changed.
    githubSync.refreshOriginGate();
    syncError = undefined;
    setInitialPullStatus('pending');
    statusListener?.();
    return { ok: true };
}
/**
 * Turns Cloud sync off. Deliberately KEEPS lastSync/pullSeq (re-enabling
 * resumes incrementally) and the journal (pending deletes must still land —
 * dropping them would resurrect notes on other devices) — for the SAME
 * account: they stay bound to settings.cloudSync.userId, and another account
 * signing in resets them (bindCloudSyncToAccount). Key material is untouched;
 * locking is a separate action (cloudKeys.lockCloudKeys).
 */
function disableCloudSync() {
    pushTimers.forEach((t) => clearTimeout(t));
    pushTimers.clear();
    conflictCopies = undefined; // the notice belongs to the Cloud session being turned off
    conflictMerges = undefined;
    patchSettings({ enabled: false });
    // GitHub Sync is about to resume with a `lastSync` it can't trust: while Cloud
    // was on it received no pushes, and notes that arrived here from another device
    // keep their ORIGINAL `updated` (older than lastSync), so GitHub's catch-up
    // never uploaded them. Without this, its next pull sees them as "absent from
    // remote + older than lastSync" and deletes live notes. Marking on the way OUT
    // also covers users whose Cloud was enabled by an earlier build (no flag was
    // ever set for them) — there is no startup backfill.
    githubSync.markNeedsFullReconcile();
    // GitHub's origin gate depends on whether Cloud owns the notes dir (with Cloud
    // on GitHub never asks): re-derive it now that the flag changed.
    githubSync.refreshOriginGate();
    syncError = undefined;
    setInitialPullStatus('pending');
    refreshCloudOriginGate(); // off → clear (a pending choice is dropped, the origin is kept)
    statusListener?.();
    return { ok: true };
}
// ── REST helpers ──────────────────────────────────────────────────────────────
// RLS write rejection (42501 → 403): no active cloud entitlement. 401 is a
// session problem, NOT a subscription one — it surfaces as a generic error.
function isWriteForbidden(status) {
    return status === 403;
}
/** One retry on network errors / 5xx — Postgres upserts are idempotent. */
async function restWithRetry(fn) {
    try {
        const res = await fn();
        if (res.status >= 500) {
            await new Promise((r) => setTimeout(r, 1000));
            return await fn();
        }
        return res;
    }
    catch {
        await new Promise((r) => setTimeout(r, 1000));
        return fn();
    }
}
/**
 * Console-safe text of an error. Logs never carry relPaths (they contain note
 * titles): Node fs errors embed the file path, so only their code is logged.
 * UI-facing syncError strings may keep the path — they are never logged.
 */
function redactError(err) {
    const e = err;
    if (e && typeof e === 'object' && typeof e.code === 'string' && e.path !== undefined)
        return e.code;
    return err instanceof Error ? err.message : String(err);
}
function requireDek() {
    const dek = cloudKeys.getDek();
    if (!dek)
        throw new Error(LOCKED_ERROR);
    return adoptDek(dek);
}
/**
 * Registers the DEK about to be used: when it is not the one the note-key
 * cache was built under (keys set up again, another account's DEK), the cache
 * is cleared first — a cached note key would otherwise be wrapped under the
 * new DEK and a folder's rows would mix note keys across DEKs.
 */
function adoptDek(dek) {
    const id = (0, crypto_1.createHash)('sha256').update(dek).digest('hex');
    if (id !== noteKeyCacheDekId) {
        noteKeyCache.clear();
        noteKeyCacheDekId = id;
    }
    return dek;
}
function requireNotesDir() {
    if (!notesDirPath)
        throw new Error('CloudSync not initialized (notes dir unknown)');
    return notesDirPath;
}
/**
 * Note key for a folder ('<dir>') or root metadata file ('<name>.json'):
 * cache → remote anchor row (unwrap its key_ct — keeps every row of a folder
 * on the SAME key) → freshly generated for brand-new notes.
 */
async function getNoteKeyFor(scope, dek) {
    const cached = noteKeyCache.get(scope);
    if (cached)
        return cached;
    const anchorRel = scope.endsWith('.json') ? scope : `${scope}/${noteFormat_1.NOTE_MD}`;
    const pathKey = await (0, cloudCrypto_1.derivePathKeyHmac)(dek, anchorRel);
    const res = await (0, cloudKeys_1.supabaseRest)(`/rest/v1/files?select=key_ct&path_key=eq.${encodeURIComponent(pathKey)}`);
    let noteKey = null;
    if (res.status < 400 && Array.isArray(res.json) && res.json.length > 0) {
        try {
            noteKey = await (0, cloudCrypto_1.unwrapKey)(res.json[0].key_ct, dek);
        }
        catch {
            // Undecryptable remote key (should not happen with the right DEK) —
            // fall through to a fresh key; rows are self-contained so old rows
            // still decrypt with their own key_ct.
            noteKey = null;
        }
    }
    if (!noteKey)
        noteKey = (0, cloudCrypto_1.generateNoteKey)();
    noteKeyCache.set(scope, noteKey);
    return noteKey;
}
/**
 * Runs a remote mutation and logs it in the activity history: the file count
 * it resolves with on success, a failed (ok=false) entry if it throws.
 */
async function trackActivity(op) {
    let files;
    try {
        files = await op();
    }
    catch (err) {
        syncHistory.record(0, false);
        throw err;
    }
    syncHistory.record(files, true);
}
/**
 * Uploads one file as an encrypted row. Throws with an actionable message;
 * resolves 'stale' when the conditional upsert was rejected (counted as 0
 * files in the activity history — nothing moved, nothing failed).
 */
async function pushSingleFile(relPath, content, force = false) {
    let outcome = 'uploaded';
    await trackActivity(async () => {
        outcome = await uploadFileRow(relPath, content, force);
        return outcome === 'uploaded' ? 1 : 0;
    });
    return outcome;
}
/** Is there a forced upload pending for this path (see SyncJournalOp.force)? */
function isForcedUpload(relPath) {
    const entry = getState().ops[relPath];
    return entry?.op === 'upsert' && entry.force === true;
}
/**
 * Writes one encrypted row. Note rows ('<dir>/note.md' and its sections) go
 * through the CONDITIONAL upsert of migration 0011 (RPC cloud_upsert_file):
 * the server rejects the write when it already holds a newer version of the
 * folder — newest updated_at among this row and the folder's anchor,
 * tombstones included — and this resolves 'stale' instead of overwriting it
 * (a late journal drain or a second device's first-sync catch-up used to
 * clobber newer edits/deletions blindly). FORCED uploads (intentional
 * resurrection, see requeueDirForUpload) keep the plain merge-duplicates
 * upsert. A server without the RPC (0011 not deployed yet) falls back to the
 * plain upsert.
 *
 * Note rows and root metadata JSONs (groups.json…: their updated_at is "now",
 * only the base tells) try cloud_upsert_file_v2 (migration 0014) first: with a known
 * BASE (SyncState.bases) the server writes only while this file's row is still
 * at the base seq — a remote version this device never reconciled rejects the
 * upload ('stale') whatever the timestamps say. It answers the new seq, which
 * becomes the file's base. A server without 0014 → cloud_upsert_file (0011)
 * for the rest of the session; uploads that return no seq forget the base.
 */
async function uploadFileRow(relPath, content, force = false) {
    // Captured at entry: an upload that waits its turn must not go out under
    // another account (uploadFileRowNow re-checks it before every request).
    const gen = stateGeneration;
    if ((0, cloudSyncLogic_1.noteDirOf)(relPath) === null && !isRootMetadata(relPath))
        return uploadFileRowNow(relPath, content, force, gen);
    const hash = (0, cloudSyncLogic_1.hashForBase)(relPath, content);
    inFlightUploads.set(relPath, [...(inFlightUploads.get(relPath) ?? []), hash]);
    // Uploads of ONE file go out one at a time, in order (other files are not
    // held back): two at once both carried the same base seq, so the second was
    // rejected as stale by the first one's own row — and a pull in that window
    // took the first save for another device's and wrote a conflict block
    // between two saves of the same line made here.
    const previous = uploadQueues.get(relPath);
    let release = () => { };
    const settled = new Promise((resolve) => { release = resolve; });
    uploadQueues.set(relPath, settled);
    let confirmed = false;
    // On the wire: a pull that already sees this row recognises it as this
    // device's own version (planThreeWayDir's echo rule, fed by ownEchoHashes)
    // instead of a conflict with a newer local save.
    const wire = { version: null };
    // Some attempt may have been committed without its answer arriving.
    let doubtful = false;
    try {
        if (previous) {
            await previous;
            assertGeneration(gen);
        }
        // The base this content was written on — the one of what the disk holds, read
        // now and not after the awaits of building the row: whatever moves in between
        // (a pull, another process) makes this upload stale, it does not go up over it.
        // A disk that went on since the content was taken (a newer save, a merge, the
        // CLI) has another version to send.
        const writtenOn = (0, syncState_1.getCloudBase)(lockedState(), relPath);
        if (!force && !diskHolds(relPath, content))
            return 'superseded';
        if (!force && (0, cloudSyncLogic_1.isAnchorPath)(relPath) && anchorAwaitsSectionDeletes(relPath, content))
            return 'held';
        if (!force && !(0, cloudSyncLogic_1.isAnchorPath)(relPath) && awaitsDecryptedAnchor(relPath))
            return 'held';
        if (!force && (0, cloudSyncLogic_1.isAnchorPath)(relPath) && (await dropsSectionBackThere(relPath, content, writtenOn))) {
            notifyStaleUpload(gen);
            return 'stale';
        }
        // A root metadata JSON without a base goes up only where there is none (0):
        // a row this disk never reconciled is read and merged first (the pull's
        // `unbased` rows), never overwritten — two devices connecting at once both keep theirs.
        // An agent.md without a base only goes up where there is none (0) too: one there is merged
        // block by block by the pull, never replaced for having a later date (another machine's claim).
        const baseSeq = writtenOn?.seq ?? (isRootMetadata(relPath) || (0, agentTasks_1.isAgentFilePath)(relPath) ? 0 : null);
        let outcome = await uploadFileRowNow(relPath, content, force, gen, baseSeq, {
            sent: (updatedAt) => {
                const updatedAtMs = Date.parse(updatedAt);
                if (wire.version || !Number.isFinite(updatedAtMs) || gen !== stateGeneration)
                    return;
                wire.version = { hash, updatedAtMs };
                sentUploads.set(relPath, [...(sentUploads.get(relPath) ?? []), wire.version]);
                if (!force)
                    rememberSent(relPath, wire.version);
            },
            doubtful: () => { doubtful = true; },
        });
        if (outcome === 'stale' && !force && (0, cloudSyncLogic_1.isAnchorPath)(relPath) && !baseUpsertMissing)
            outcome = await settleStaleAnchor(relPath, content, gen, writtenOn);
        if (outcome === 'stale' && !force && baseSeq === 0 && (0, agentTasks_1.isAgentFilePath)(relPath) && !baseUpsertMissing)
            outcome = await settleAgentOverTombstone(relPath, content, gen);
        if (outcome === 'stale')
            notifyStaleUpload(gen);
        confirmed = outcome === 'uploaded';
        if (confirmed && (0, cloudSyncLogic_1.isAnchorPath)(relPath)) {
            // An own note.md landed: the revived marks it settles go (revivedSettledBy).
            const dir = (0, cloudSyncLogic_1.noteDirOf)(relPath);
            const landed = (0, syncState_1.getCloudBase)(getState(), relPath);
            const done = landed ? (0, cloudSyncLogic_1.revivedSettledBy)(dir, content, String(landed.seq), revivedMarksUnder(dir)) : [];
            if (done.length > 0)
                saveBases((s) => done.map((rel) => (0, baseStore_1.clearRevived)(s, rel)).some(Boolean));
        }
        return outcome;
    }
    finally {
        if (gen === stateGeneration) {
            removeFromList(inFlightUploads, relPath, hash);
            if (wire.version) {
                removeFromList(sentUploads, relPath, wire.version);
                // Not confirmed, and no answer was lost on the way (a clean rejection): it
                // is certainly not on the server. Else the pull must still know it as ours.
                if (!confirmed && !doubtful)
                    forgetSent(relPath, wire.version);
            }
        }
        if (uploadQueues.get(relPath) === settled)
            uploadQueues.delete(relPath);
        release();
    }
}
/** Does the disk hold exactly this content now? */
function diskHolds(relPath, content) {
    try {
        return fs_1.default.readFileSync(path_1.default.join(requireNotesDir(), relPath), 'utf-8') === content;
    }
    catch {
        return false;
    }
}
/**
 * Does this note.md wait for the deletion of sections it no longer lists
 * (sectionDeletesAwaited: their row still has a base here and the file is gone
 * from the disk)? Those with no delete journaled get one, conditioned to their
 * base (a deletion nothing journaled: another process of this computer, a
 * journal lost): the drain runs them, and this note.md goes up once none is
 * left. A deletion refused (the section was edited there, remoteEditBeatsDelete)
 * keeps it waiting until the pull that brings the section back lists it again.
 */
function anchorAwaitsSectionDeletes(anchorRel, content) {
    const dir = (0, cloudSyncLogic_1.noteDirOf)(anchorRel);
    if (dir === null)
        return false;
    const notesDir = requireNotesDir();
    const state = lockedState();
    const awaited = (0, cloudSyncLogic_1.sectionDeletesAwaited)(dir, content, Object.keys(state.bases), (rel) => fs_1.default.existsSync(path_1.default.join(notesDir, rel)));
    if (awaited.length === 0)
        return false;
    let changed = false;
    const nowIso = new Date().toISOString();
    for (const rel of awaited)
        if (!state.ops[rel])
            changed = (0, syncState_1.journalRecord)(state, rel, 'delete', nowIso) || changed;
    if (changed)
        persistState();
    return true;
}
/**
 * Does this note.md drop (from the version this disk comes from, `writtenOn`)
 * a section whose row is alive again — its deletion, confirmed here before,
 * was beaten by an edit written over it since? Then it does not go up
 * ('stale'): the pull, asked for those rows, brings the file and lists it
 * again. (A section this disk deletes is a tombstone by now:
 * anchorAwaitsSectionDeletes made sure.) Throws when it can't be told.
 */
async function dropsSectionBackThere(anchorRel, content, writtenOn) {
    const dir = (0, cloudSyncLogic_1.noteDirOf)(anchorRel);
    const baseText = writtenOn ? readBaseContent(writtenOn.hash) : null;
    if (dir === null || baseText === null || /^encryption:/m.test(content) || /^encryption:/m.test(baseText))
        return false;
    const listed = (0, cloudSyncLogic_1.listAnchorSectionFiles)(content);
    if (listed.length === 0)
        return false;
    const state = getState();
    const dropped = (0, cloudSyncLogic_1.listAnchorSectionFiles)(baseText)
        .map((f) => `${dir}/${f}`)
        .filter((rel) => !listed.includes(rel.slice(dir.length + 1)) && !(0, agentTasks_1.isAgentFilePath)(rel) && (0, syncState_1.getCloudBase)(state, rel) === undefined);
    if (dropped.length === 0)
        return false;
    const dek = requireDek();
    const back = [];
    for (const rel of dropped)
        if ((await readLiveRow(dek, await (0, cloudCrypto_1.derivePathKeyHmac)(dek, rel))) !== null)
            back.push(rel);
    if (back.length === 0)
        return false;
    await requestRows([...back, anchorRel]);
    return true;
}
/**
 * An agent.md without a base went up over "no row" (seq 0) and was refused: there is a
 * row. A tombstone (the note's last task dismissed there) holds nobody's blocks: it goes up
 * on top of it (its seq), and that seq is its base. A live row stays 'stale': the pull
 * merges the two block by block. (Without this, a pull that has nothing new of the note
 * never gives it a base, and it would be refused for ever.)
 */
async function settleAgentOverTombstone(relPath, content, gen) {
    let row;
    try {
        row = (await fetchRemoteRows(requireDek(), [relPath])).entries[0];
    }
    catch {
        return 'stale'; // it can't be told now: the pull will
    }
    assertGeneration(gen);
    if (!row || !row.deleted || row.seq === null || (0, syncState_1.getCloudBase)(getState(), relPath) !== undefined)
        return 'stale';
    return uploadFileRowNow(relPath, content, false, gen, row.seq);
}
const ANCHOR_SETTLE_ATTEMPTS = 3;
/**
 * The server refused a note.md: its row is not the version this device's base
 * names. When only `updated` stamps are at stake (planRefusedAnchorUpload) there
 * is nothing to reconcile: the later one goes up on top of the row just read, or
 * nothing does. 'stale' = a real conflict, for the pull. Judged only against
 * `writtenOn`, the base this content was written on: once a pull has reconciled
 * another device's version meanwhile, this content is older than what the disk
 * holds and would go up over it as if the other one were just a stamp.
 */
async function settleStaleAnchor(relPath, content, gen, writtenOn) {
    const base = writtenOn;
    // It drops a section this disk deleted, and the note.md there moved meanwhile: merged (the pull), never "only stamps".
    const baseText = base ? readBaseContent(base.hash) : null;
    const dir = (0, cloudSyncLogic_1.noteDirOf)(relPath);
    if (dir !== null && baseText !== null && (0, cloudSyncLogic_1.ownSectionDeletions)(dir, baseText, content, (rel) => (0, syncState_1.getCloudBase)(getState(), rel) !== undefined).length > 0)
        return 'stale';
    const moved = () => (0, syncState_1.getCloudBase)(getState(), relPath)?.seq !== base?.seq;
    for (let i = 0; i < ANCHOR_SETTLE_ATTEMPTS; i++) {
        if (moved())
            return 'stale';
        let row;
        try {
            row = (await fetchRemoteRows(requireDek(), [relPath])).entries[0];
        }
        catch {
            return 'stale'; // it can't be told now: the pull will
        }
        assertGeneration(gen);
        if (!row || row.deleted || row.seq === null || moved())
            return 'stale';
        const settled = (0, cloudSyncLogic_1.planRefusedAnchorUpload)({
            local: content,
            remote: row.content,
            baseHash: base?.hash ?? null,
            baseContent: base ? readBaseContent(base.hash) : null,
            nowIso: new Date().toISOString(),
        });
        if (settled.kind === 'conflict')
            return 'stale';
        let seq = row.seq;
        if (settled.kind === 'upload') {
            // An encryption going up over a plain note.md there: what that one lists and this disk never held.
            const strays = /^encryption:/m.test(settled.content) && !/^encryption:/m.test(row.content) ? await readStraysOfEncryption(relPath, row.content, gen) : [];
            let landed = null;
            const outcome = await uploadFileRowNow(relPath, settled.content, false, gen, row.seq, undefined, (s) => { landed = s; });
            assertGeneration(gen);
            if (outcome === 'stale')
                continue; // it moved again
            seq = landed;
            keepStraysApart(relPath, strays);
        }
        if (settled.holds)
            holdSettledAnchor(relPath, content, settled, seq);
        return 'uploaded';
    }
    return 'stale';
}
/** The base and the disk take the settled note.md, unless a pull or a newer save went further meanwhile. Synchronous. */
function holdSettledAnchor(relPath, uploaded, settled, seq) {
    const base = (0, syncState_1.getCloudBase)(getState(), relPath);
    if (seq !== null && (!base || base.seq < seq)) {
        storeBaseContent(relPath, settled.content);
        if ((0, syncState_1.setCloudBase)(getState(), relPath, { seq, hash: (0, cloudSyncLogic_1.hashForBase)(relPath, settled.content) }))
            persistState();
    }
    if (settled.content === uploaded)
        return;
    try {
        const file = path_1.default.join(requireNotesDir(), relPath);
        if (fs_1.default.readFileSync(file, 'utf-8') === uploaded)
            fs_1.default.writeFileSync(file, settled.content, 'utf-8');
    }
    catch { /* gone or unreadable: the next pull reconciles it */ }
}
/**
 * `baseSeq`: the base seq a note row sends (cloud_upsert_file_v2), decided by
 * uploadFileRow when the upload was queued; null = no base known. Unused for
 * forced uploads. `landed`: takes the new seq instead
 * of it being recorded as the file's base (the caller decides).
 */
async function uploadFileRowNow(relPath, content, force, gen, baseSeq = null, track, landed) {
    // `gen` was captured with the content: if the account switches while the
    // row is being built, nothing is sent (it would be encrypted for the old account).
    assertGeneration(gen);
    const dek = requireDek();
    const userId = account.getUserId();
    if (!userId)
        throw new Error(NOT_SIGNED_IN_ERROR);
    const dir = (0, cloudSyncLogic_1.noteDirOf)(relPath);
    const scope = dir ?? relPath;
    const noteKey = await getNoteKeyFor(scope, dek);
    // Sections inherit the anchor's `updated:` (read fresh from disk).
    let anchorContent = null;
    if (dir && !(0, cloudSyncLogic_1.isAnchorPath)(relPath)) {
        try {
            anchorContent = fs_1.default.readFileSync(path_1.default.join(requireNotesDir(), dir, noteFormat_1.NOTE_MD), 'utf-8');
        }
        catch {
            anchorContent = null;
        }
    }
    const updatedAt = (0, cloudSyncLogic_1.resolveRowUpdatedAt)(relPath, content, anchorContent, new Date().toISOString());
    const row = await (0, cloudSyncLogic_1.buildFileUpsertRow)(dek, noteKey, relPath, content, updatedAt);
    assertGeneration(gen);
    track?.sent(row.updated_at);
    const send = async (endpoint, opts) => {
        try {
            const res = await (0, cloudKeys_1.supabaseRest)(endpoint, opts);
            if (res.status >= 500)
                track?.doubtful();
            return res;
        }
        catch (err) {
            track?.doubtful();
            throw err;
        }
    };
    if ((dir || isRootMetadata(relPath)) && !force) {
        // A section is checked against its anchor too: a newer version of the
        // folder may have rewritten (or tombstoned) only note.md so far. A root
        // metadata JSON, against its own row only.
        const anchorKey = !dir || (0, cloudSyncLogic_1.isAnchorPath)(relPath) ? null : await (0, cloudCrypto_1.derivePathKeyHmac)(dek, `${dir}/${noteFormat_1.NOTE_MD}`);
        // Base-seq check first (migration 0014): written only while the server row
        // of this file is still the version this device last reconciled. No base
        // known → the RPC applies the updated_at rule of 0011 itself.
        if (!baseUpsertMissing) {
            const v2 = await restWithRetry(() => {
                assertGeneration(gen);
                assertOriginOpen();
                return send(`/rest/v1/rpc/${cloudSyncLogic_1.CLOUD_BASE_UPSERT_RPC}`, {
                    method: 'POST',
                    body: {
                        p_path_key: row.path_key,
                        p_path_ct: row.path_ct,
                        p_content_ct: row.content_ct,
                        p_key_ct: row.key_ct,
                        p_updated_at: row.updated_at,
                        p_base_seq: baseSeq,
                        p_anchor_key: anchorKey,
                    },
                });
            });
            const res = (0, cloudSyncLogic_1.classifyBaseUpsert)(v2.status, v2.json);
            if (res.outcome === 'forbidden') {
                markEntitlementBlocked();
                throw new Error(SUBSCRIPTION_ERROR);
            }
            if (res.outcome === 'error')
                throw new Error(`Cloud upload failed (HTTP ${v2.status})`);
            if (res.outcome === 'stale')
                return 'stale';
            if (res.outcome === 'uploaded') {
                entitlementBlocked = false;
                if (landed) {
                    landed(res.seq);
                    return 'uploaded';
                }
                // The new base: the seq the server just gave this content (unknown → forgotten).
                recordUploadedBase(gen, relPath, res.seq === null ? null : { seq: res.seq, hash: (0, cloudSyncLogic_1.hashForBase)(relPath, content) }, content);
                return 'uploaded';
            }
            // 'missing': 0014 not deployed yet — 0011 below, for the rest of the session.
            baseUpsertMissing = true;
            console.warn('[CloudSync] base-seq upload RPC missing on the server (migration 0014) — using cloud_upsert_file');
        }
        const rpc = await restWithRetry(() => {
            assertGeneration(gen);
            assertOriginOpen();
            return send(`/rest/v1/rpc/${cloudSyncLogic_1.CLOUD_CONDITIONAL_UPSERT_RPC}`, {
                method: 'POST',
                body: {
                    p_path_key: row.path_key,
                    p_path_ct: row.path_ct,
                    p_content_ct: row.content_ct,
                    p_key_ct: row.key_ct,
                    p_updated_at: row.updated_at,
                    p_anchor_key: anchorKey,
                },
            });
        });
        const outcome = (0, cloudSyncLogic_1.classifyConditionalUpsert)(rpc.status, rpc.json);
        if (outcome === 'forbidden') {
            markEntitlementBlocked();
            throw new Error(SUBSCRIPTION_ERROR);
        }
        if (outcome === 'error')
            throw new Error(`Cloud upload failed (HTTP ${rpc.status})`);
        if (outcome === 'uploaded') {
            entitlementBlocked = false;
            recordUploadedBase(gen, relPath, null); // 0011 answers no seq: the base is unknown now
            return 'uploaded';
        }
        // Rejected before any write: says nothing about the entitlement.
        if (outcome === 'stale')
            return 'stale';
        // 'missing': deploy-order safety — no regression vs the unconditional upsert.
        if (!conditionalFallbackLogged) {
            conditionalFallbackLogged = true;
            console.warn('[CloudSync] conditional upload RPC missing on the server (migration 0011) — using plain upserts');
        }
    }
    const res = await restWithRetry(() => {
        assertGeneration(gen);
        assertOriginOpen();
        return send('/rest/v1/files?on_conflict=user_id,path_key', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: { user_id: userId, ...row },
        });
    });
    if (isWriteForbidden(res.status)) {
        // RLS rejected the write — no active cloud entitlement. Actionable error,
        // and entitlementBlocked pauses journal drains (no retry loop).
        markEntitlementBlocked();
        throw new Error(SUBSCRIPTION_ERROR);
    }
    if (res.status >= 400)
        throw new Error(`Cloud upload failed (HTTP ${res.status})`);
    entitlementBlocked = false;
    // Plain upsert (forced / fallback): no seq comes back — forget the base; the
    // next pull sees this row again and re-establishes it.
    if (dir || isRootMetadata(relPath))
        recordUploadedBase(gen, relPath, null);
    return 'uploaded';
}
/**
 * Records the base of a file after its upload landed (see SyncState.bases):
 * the seq the server assigned + the hash of what was uploaded, or — when the
 * seq is unknown (0011 / plain upsert) — forgets it. Skipped when the account
 * switched while the upload was in flight (the state is another account's).
 */
function recordUploadedBase(gen, relPath, base, content) {
    if (gen !== stateGeneration)
        return;
    if (base && content !== undefined)
        storeBaseContent(relPath, content);
    if ((0, syncState_1.setCloudBase)(getState(), relPath, base))
        persistState();
}
/**
 * Remote delete of ONE row, only while it is still at `seq` (a compare-and-swap,
 * conditionalDeleteQuery): a tombstone (deleted=true, content_ct blanked), so
 * other devices pick it up on their incremental pull. RLS gates UPDATE on the
 * entitlement, so without a subscription this falls back to a physical DELETE
 * (allowed by ownership alone) with the same condition — the row disappears
 * but, by design, other devices are not notified (they can't push either).
 * Entitlements never fetched (offline boot, keychain locked…) or only restored
 * from the on-disk cache are UNVERIFIED: the tombstone is tried, but NEVER a
 * physical DELETE on that guess — the note would resurrect on other devices.
 * 'defer' throws then, keeping the op journaled (planRemoteDelete).
 */
async function deleteRowAt(pathKey, seq) {
    const query = (0, cloudSyncLogic_1.conditionalDeleteQuery)(pathKey, { seq });
    if (query === null)
        return 'changed';
    assertOriginOpen(); // defence in depth: the entry points already refuse while the choice is pending
    const headers = { Prefer: 'return=representation' };
    const status = account.getAccountStatus();
    const decision = {
        entitled: status.entitlements.cloud,
        verified: status.entitlementsKnown && !account.areEntitlementsFromCache(),
    };
    if ((0, cloudSyncLogic_1.planRemoteDelete)(decision) === 'tombstone') {
        const res = await restWithRetry(() => (0, cloudKeys_1.supabaseRest)(query, {
            method: 'PATCH',
            headers,
            body: { deleted: true, content_ct: '', updated_at: new Date().toISOString() },
        }));
        const next = (0, cloudSyncLogic_1.planRemoteDelete)({ ...decision, patchStatus: res.status });
        if (next === 'fail')
            throw new Error(`Cloud delete failed (HTTP ${res.status})`);
        if (next === 'defer')
            throw new Error('Cloud delete deferred: subscription status not verified yet');
        if (next === 'done')
            return (0, cloudSyncLogic_1.conditionalDeleteOutcome)(res.json);
        // 'delete': 403 despite a VERIFIED local entitlement — the physical delete, same condition.
    }
    const res = await restWithRetry(() => (0, cloudKeys_1.supabaseRest)(query, { method: 'DELETE', headers }));
    if (res.status >= 400)
        throw new Error(`Cloud delete failed (HTTP ${res.status})`);
    return (0, cloudSyncLogic_1.conditionalDeleteOutcome)(res.json);
}
/** hashForBase of the versions of a file this device sent or was about to send in this session. */
function ownVersionHashes(relPath) {
    return [
        ...(inFlightUploads.get(relPath) ?? []),
        ...[sentUploads, unconfirmedVersions()].flatMap((m) => (m.get(relPath) ?? []).map((v) => v.hash)),
    ];
}
/** The live row of a path right now: null = absent or a tombstone; `hash` '' = unreadable. */
async function readLiveRow(dek, pathKey) {
    const row = (await fetchRowsByPathKeys([pathKey]))[0];
    if (!row || row.deleted)
        return null;
    try {
        const entry = await (0, cloudSyncLogic_1.decryptFileRow)(dek, row);
        return { seq: (0, cloudSyncLogic_1.parseRowSeq)(row.seq), hash: (0, cloudSyncLogic_1.hashForBase)(entry.relPath, entry.content), content: entry.content };
    }
    catch {
        return { seq: (0, cloudSyncLogic_1.parseRowSeq)(row.seq), hash: '', content: null };
    }
}
/**
 * A row of a note whose deletion has begun holds an edit that crossed it: it
 * gets a new seq, above the note.md tombstone's — that is how every device that
 * has the note knows to bring it back whole (liveRowsAfter). Throws when it
 * could not be done: the deletion stays pending. (Written again meanwhile: that
 * write has such a seq already.)
 */
async function touchRow(pathKey) {
    const row = (await fetchRowsByPathKeys([pathKey]))[0];
    const query = row && !row.deleted ? (0, cloudSyncLogic_1.conditionalDeleteQuery)(pathKey, { seq: (0, cloudSyncLogic_1.parseRowSeq)(row.seq) ?? NaN }) : null;
    if (query === null)
        return;
    const res = await restWithRetry(() => (0, cloudKeys_1.supabaseRest)(query, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: { updated_at: new Date().toISOString() } }));
    if (res.status >= 400)
        throw new Error(`Cloud delete failed (HTTP ${res.status})`);
}
const DELETE_ATTEMPTS = 3;
/**
 * Deletes a row only if what it holds is a version this disk held (deletableRow);
 * 'changed' = it holds something else: nothing was deleted. `seq`: the version
 * already checked by the caller, if any.
 */
async function deleteRowIfHeldHere(dek, relPath, pathKey, seq, diskHash) {
    const base = (0, syncState_1.getCloudBase)(getState(), relPath);
    // On this disk again (another process of this computer took the server's version): not deleted any more.
    if (notesDirPath && fs_1.default.existsSync(path_1.default.join(notesDirPath, relPath)))
        return 'changed';
    if (seq !== null && (await deleteRowAt(pathKey, seq)) === 'deleted')
        return 'deleted';
    for (let i = 0; i < DELETE_ATTEMPTS; i++) {
        const row = await readLiveRow(dek, pathKey);
        if (row === null)
            return 'deleted';
        if (row.seq === null || !(0, cloudSyncLogic_1.deletableRow)(row, base, diskHash, ownVersionHashes(relPath)))
            return 'changed';
        if ((await deleteRowAt(pathKey, row.seq)) === 'deleted')
            return 'deleted';
    }
    return 'changed';
}
/**
 * The remote delete of one note file (a dropped section, agent.md). `disk`:
 * SyncJournalOp.disk. 'changed' → nothing was deleted: the server holds a
 * version this disk never had, which must come back (remoteEditBeatsDelete).
 */
async function removeRemoteNoteFile(relPath, gen, disk) {
    let outcome = 'changed';
    await trackActivity(async () => {
        const dek = requireDek();
        const pathKey = await (0, cloudCrypto_1.derivePathKeyHmac)(dek, relPath);
        const base = (0, syncState_1.getCloudBase)(getState(), relPath);
        outcome = await deleteRowIfHeldHere(dek, relPath, pathKey, base?.seq ?? null, disk?.[relPath]);
        return outcome === 'deleted' ? 1 : 0;
    });
    // The name can come back (agent.md): a new file must not go up against the base of the deleted one.
    if (outcome === 'deleted' && gen === stateGeneration && (0, syncState_1.setCloudBase)(getState(), relPath, null))
        persistState();
    return outcome;
}
/** Rows the next pull must fetch again although they may sit below the watermark. */
async function requestRows(relPaths) {
    const dek = requireDek();
    const add = {};
    for (const relPath of relPaths)
        add[await (0, cloudCrypto_1.derivePathKeyHmac)(dek, relPath)] = { relPath, attempts: 0 };
    const s = cloudSettings ?? loadCloudSyncSettings();
    patchSettings({ pullRetry: { ...add, ...(0, cloudSyncLogic_1.parsePullRetry)(s.pullRetry) } });
}
/**
 * A `delete` found a version of the file this disk never held: the remote edit
 * beats the local deletion. The op stays flagged stale (as GitHub's): the drain
 * does not retry it, and it keeps the note.md that no longer lists the section
 * from going up (anchorAwaitsSectionDeletes) until the pull — requested right
 * away — brings the file back and lists it again (that pull completes it).
 */
async function remoteEditBeatsDelete(relPath, gen) {
    const dir = (0, cloudSyncLogic_1.noteDirOf)(relPath);
    const anchorRel = `${dir}/${noteFormat_1.NOTE_MD}`;
    if (!(0, agentTasks_1.isAgentFilePath)(relPath) && (await recoverSectionOfEncryptedNote(relPath, gen)))
        return;
    await requestRows((0, agentTasks_1.isAgentFilePath)(relPath) ? [relPath] : [relPath, anchorRel]);
    if (gen !== stateGeneration)
        return;
    const state = getState();
    (0, syncState_1.journalMarkStale)(state, relPath, 'delete');
    if (!(0, agentTasks_1.isAgentFilePath)(relPath)) {
        const timer = pushTimers.get(anchorRel);
        if (timer)
            clearTimeout(timer);
        pushTimers.delete(anchorRel);
        (0, syncState_1.journalMarkStale)(state, anchorRel);
    }
    persistState();
    console.warn('[CloudSync] deletion of a section not applied: it changed on the server since the last sync — it comes back with the next pull');
    notifyStaleUpload(gen);
}
/** The note.md of this folder on disk is encrypted (it holds everything: the note has no section files any more). */
function isEncryptedOnDisk(relPath) {
    try {
        return /^encryption:/m.test(fs_1.default.readFileSync(path_1.default.join(requireNotesDir(), `${(0, cloudSyncLogic_1.noteDirOf)(relPath)}/${noteFormat_1.NOTE_MD}`), 'utf-8'));
    }
    catch {
        return false;
    }
}
/**
 * A section of a note encrypted here was edited on another device: that edit
 * can't go back next to the ciphertext, nor be lost. It is kept as a note of
 * its own — NOT encrypted, and said so (notice, title) — and its row is deleted then.
 * False = not this case (or the row can't be read: nothing was done).
 */
async function recoverSectionOfEncryptedNote(relPath, gen) {
    if (!isEncryptedOnDisk(relPath))
        return false;
    const dek = requireDek();
    const pathKey = await (0, cloudCrypto_1.derivePathKeyHmac)(dek, relPath);
    const row = await readLiveRow(dek, pathKey);
    if (!row || row.content === null || row.seq === null || gen !== stateGeneration)
        return false;
    // Only next to an encrypted note.md there (as on GitHub): a plain one (the password removed
    // on another device) or none — the pull resolves the note. Read AFTER the row: a section of a
    // decryption only goes up after its plain note.md (awaitsDecryptedAnchor), so a note.md still
    // encrypted now says this row is not one.
    const anchor = await readLiveRow(dek, await (0, cloudCrypto_1.derivePathKeyHmac)(dek, `${(0, cloudSyncLogic_1.noteDirOf)(relPath)}/${noteFormat_1.NOTE_MD}`));
    if (!anchor || anchor.content === null || !/^encryption:/m.test(anchor.content) || gen !== stateGeneration)
        return false;
    const op = getState().ops[relPath];
    if (op?.recovered !== row.hash) {
        writeUnencryptedCopy(`${(0, cloudSyncLogic_1.noteDirOf)(relPath)}/${noteFormat_1.NOTE_MD}`, row.content, undefined, () => {
            if (op?.op === 'delete')
                op.recovered = row.hash; // before anything else can fail: one copy of each version
        });
    }
    await deleteRowAt(pathKey, row.seq); // written again meanwhile: the next drain keeps that version too
    if (gen !== stateGeneration)
        return true;
    if ((await readLiveRow(dek, pathKey)) === null) {
        (0, syncState_1.setCloudBase)(getState(), relPath, null);
        (0, syncState_1.journalComplete)(getState(), relPath, 'delete');
    }
    persistState();
    return true;
}
/**
 * Writes `content`, a section of the note encrypted here (`anchorRel`) that its
 * ciphertext does not hold, as a note of its own — NOT encrypted, and said so
 * (notice, title) — and queues its upload. `sectionName`: that section's name,
 * when known. `written` runs once the copy is on disk, before anything else.
 */
function writeUnencryptedCopy(anchorRel, content, sectionName, written) {
    const notesDir = requireNotesDir();
    const now = new Date();
    const title = (0, cloudSyncLogic_1.conflictCopyTitle)((0, cloudSyncLogic_1.anchorTitle)(fs_1.default.readFileSync(path_1.default.join(notesDir, anchorRel), 'utf-8')), unencryptedCopyLabel(), now);
    const copy = (0, conflictCopy_1.writeRecoveredNote)(notesDir, title, content, now, sectionName);
    written();
    persistState();
    for (const [name, text] of Object.entries(copy.files))
        schedulePushUnguarded(`${copy.dir}/${name}`, text);
    unencryptedCopies = (0, conflictCopy_1.appendConflictCopyNotice)(unencryptedCopies, copy.title, now.toISOString());
    statusListener?.();
}
/** A section file this disk never held: not here, no base, nothing journaled. */
function neverHeldHere(rel) {
    const state = getState();
    return !(0, agentTasks_1.isAgentFilePath)(rel) && !state.ops[rel] && (0, syncState_1.getCloudBase)(state, rel) === undefined && !fs_1.default.existsSync(path_1.default.join(requireNotesDir(), rel));
}
/**
 * The sections a plain note.md there (`remoteAnchor`) lists that this disk
 * never held — created on another device — with their rows' content (`rows`,
 * read on the server). Mirror of GitHub's readStraysOfEncryption.
 */
function straysListedBy(anchorRel, remoteAnchor, rows) {
    const dir = (0, cloudSyncLogic_1.noteDirOf)(anchorRel);
    const out = [];
    for (const { file, name } of (0, cloudSyncLogic_1.listAnchorSections)(remoteAnchor)) {
        const rel = `${dir}/${file}`;
        if (!neverHeldHere(rel))
            continue;
        const content = rows.find((r) => r.relPath === rel)?.content;
        if (typeof content === 'string')
            out.push({ relPath: rel, name, content, hash: (0, cloudSyncLogic_1.hashForBase)(rel, content) });
    }
    return out;
}
/**
 * The note.md encrypted here is about to go up over the plain one there
 * (`remoteAnchor`), which lists sections this disk never held: not in the
 * ciphertext (the structure gives way to the encryption). They are read NOW,
 * while that plain note.md still lists them: once the encrypted one is up, any
 * device may take them for leftovers of the encryption and delete them. Kept
 * apart after the upload (keepStraysApart). A row not there (yet), or not
 * readable now, is left to the pull (its `strays`).
 */
async function readStraysOfEncryption(anchorRel, remoteAnchor, gen) {
    const dir = (0, cloudSyncLogic_1.noteDirOf)(anchorRel);
    const rels = (0, cloudSyncLogic_1.listAnchorSections)(remoteAnchor).map(({ file }) => `${dir}/${file}`).filter(neverHeldHere);
    if (rels.length === 0)
        return [];
    let rows;
    try {
        rows = (await fetchRemoteRows(requireDek(), rels)).entries;
    }
    catch {
        return [];
    }
    assertGeneration(gen);
    return straysListedBy(anchorRel, remoteAnchor, rows.map((r) => ({ relPath: r.relPath, content: r.deleted ? null : r.content })));
}
/**
 * The encryption is up (or goes up over that plain note.md: the pull's
 * `strays`): the sections it does not hold are kept as notes of their own (with
 * their names) and their deletion journaled, that version recovered already —
 * the drain deletes them after the encrypted note.md (deletePlainSections),
 * through recoverSectionOfEncryptedNote: a version written over them meanwhile
 * gets its own copy.
 */
function keepStraysApart(anchorRel, strays) {
    for (const stray of strays) {
        if (getState().ops[stray.relPath])
            continue;
        writeUnencryptedCopy(anchorRel, stray.content, stray.name, () => {
            (0, syncState_1.journalRecord)(getState(), stray.relPath, 'delete', new Date().toISOString());
            const op = getState().ops[stray.relPath];
            if (op?.op === 'delete')
                op.recovered = stray.hash;
        });
    }
}
/** hashForBase of the note files a deletion removed from disk (SyncJournalOp.disk). */
function deletedHashes(contents) {
    return contents && Object.fromEntries(Object.entries(contents).map(([rel, text]) => [rel, (0, cloudSyncLogic_1.hashForBase)(rel, text)]));
}
/**
 * All non-deleted remote rows decrypted to (relPath, path_key) — used by
 * scheduleDeleteDir, which must tombstone every row under '<dir>/' without a
 * plaintext prefix filter (path_key is opaque by design). content_ct is not
 * selected, so the payload stays small even for large corpora.
 * Paged by keyset over `seq` (collectSeqPages): PostgREST caps a response at
 * max-rows (1000 by default), and a single capped GET used to miss the rows of
 * a note beyond the first 1000 — nothing was tombstoned, the deleteDir was
 * completed anyway and the note resurrected on every other device. A failed
 * page throws, so the deleteDir stays journaled (retried), never half-done.
 */
async function listRemotePaths(dek) {
    const rows = await (0, cloudSyncLogic_1.collectSeqPages)(async (after) => {
        const res = await (0, cloudKeys_1.supabaseRest)(`/rest/v1/files?select=path_key,path_ct,key_ct,seq&deleted=eq.false&order=seq.asc&seq=gt.${after}&limit=${cloudSyncLogic_1.CLOUD_PAGE_SIZE}`);
        if (res.status >= 400)
            throw new Error(`Cloud listing failed (HTTP ${res.status})`);
        return Array.isArray(res.json) ? res.json : [];
    }, 0);
    const out = [];
    for (const raw of rows) {
        try {
            const noteKey = await (0, cloudCrypto_1.unwrapKey)(raw.key_ct, dek);
            const relPath = await (0, cloudCrypto_1.decryptContent)(noteKey, raw.path_ct);
            out.push({ relPath, pathKey: raw.path_key, seq: (0, cloudSyncLogic_1.parseRowSeq)(raw.seq) });
        }
        catch {
            // Undecryptable row — skip (can't belong to this DEK).
        }
    }
    return out;
}
// ── Push (debounced, journaled — mirror of the GitHub semantics) ──────────────
/**
 * Debounced single-file push. `relPath` is the notes-dir-relative path and the
 * debounce key. Gated (like GitHub) until the initial pull succeeds so a stale
 * local file can't overwrite a newer remote row: while gated the edit is only
 * JOURNALED (planLocalPush → 'journal'; no timer — the pull sees it as pending)
 * and is uploaded by flushPendingLocalChanges / the journal drain once the
 * pull lands.
 */
function schedulePush(relPath, content, onStart, onComplete) {
    const s = cloudSettings ?? loadCloudSyncSettings();
    const action = () => (0, cloudSyncLogic_1.planLocalPush)({ enabled: s.enabled, configured: (0, cloudConfig_1.isCloudConfigured)(), initialPullStatus });
    // A local-only note (the first-run welcome note) never goes up — not even
    // journaled (localOnlyNotes.ts).
    if (action() === 'ignore' || (0, localOnlyNotes_1.isLocalOnlySyncPath)(notesDirPath, relPath)) {
        onComplete?.();
        return;
    }
    // Another account's state is reset first (the gate below then defers: the
    // new account's first-sync catch-up uploads the folder) — so the op below
    // lands in the journal of the account now signed in.
    ensureStateOwner();
    // Origin choice pending: the signed-in account is not this dir's remote yet —
    // nothing is uploaded nor journaled (the resolution resets the journal, and
    // a merge's first sync uploads every note anyway).
    if (cloudOriginBlocked()) {
        onComplete?.('sync-gated:origin-choice');
        return;
    }
    if (action() === 'journal') {
        // Gate closed: journal the edit (no timer, no upload — the drain waits for
        // the gate too) so the first pull treats it as a pending local edit
        // (deletion guards, conflict copy) instead of overwriting it silently.
        if ((0, syncState_1.journalRecord)(getState(), relPath, 'upsert', new Date().toISOString()))
            persistState();
        console.warn(`[CloudSync] Push deferred (journaled): initialPullStatus=${initialPullStatus}`);
        onComplete?.(`sync-gated:${initialPullStatus}`);
        return;
    }
    schedulePushUnguarded(relPath, content, onStart, onComplete);
    resurrectWholeNote(relPath);
}
/**
 * Arms the debounced push. `force` (requeueDirForUpload) is stored on the
 * journal op, and the timer reads it back from there when it fires: a forced
 * push stays forced across re-arms (a new edit while it waits) and across
 * failures (the journal drain retries it forced).
 */
function schedulePushUnguarded(relPath, content, onStart, onComplete, opts) {
    // Unguarded = past the initial-pull gate, never past the origin gate (it
    // only runs from a pull, which checked it — defence in depth).
    if (cloudOriginBlocked()) {
        onComplete?.();
        return;
    }
    const existing = pushTimers.get(relPath);
    if (existing)
        clearTimeout(existing);
    // Journal at timer-arming time so the op survives the app closing during the
    // debounce window (retrySyncJournal re-reads the on-disk content later).
    if ((0, syncState_1.journalRecord)(getState(), relPath, 'upsert', new Date().toISOString(), { force: opts?.force }))
        persistState();
    const timer = setTimeout(async () => {
        pushTimers.delete(relPath);
        // The account changed while armed: its op went away with the previous
        // account's journal and the push gate is closed again — drop silently.
        if (ensureStateOwner())
            return;
        // Origin choice pending (becoming blocked cancels the timers — defence in
        // depth): the op stays journaled; the resolution resets the journal.
        if (cloudOriginBlocked()) {
            onComplete?.();
            return;
        }
        const gen = stateGeneration;
        onStart?.();
        pendingMutations++;
        try {
            const outcome = await pushSingleFile(relPath, content, isForcedUpload(relPath));
            // Account switched in flight: the journal is the new account's now.
            if (gen !== stateGeneration) {
                onComplete?.();
                return;
            }
            if (outcome === 'stale') {
                // The server holds a newer version of the folder: keep the op (still
                // a local edit the server lacks — the deletion guards must see it) but
                // flagged, so the drain doesn't re-send it; the pull resolves it.
                // Not an error, and lastSync does not move (nothing was uploaded). A
                // timer re-armed meanwhile owns the entry — leave it alone.
                if (!pushTimers.has(relPath) && (0, syncState_1.journalMarkStale)(getState(), relPath))
                    persistState();
                onComplete?.();
                return;
            }
            if (outcome === 'superseded' || outcome === 'held') {
                // The op stays for whoever has the newer text: its own timer, or the next drain
                // (held: once the deletions it waits for are done).
                onComplete?.();
                return;
            }
            if ((0, syncState_1.journalComplete)(getState(), relPath, 'upsert'))
                persistState();
            await deletePlainSections(relPath);
            if (gen !== stateGeneration) {
                onComplete?.();
                return;
            }
            patchSettings({ lastSync: new Date().toISOString() });
            syncError = undefined;
            onComplete?.();
        }
        catch (err) {
            if (gen !== stateGeneration) {
                onComplete?.();
                return;
            }
            // IfAbsent: never clobber a newer delete/deleteDir intent recorded while
            // this push was in flight (same rationale as githubSync).
            (0, syncState_1.journalRecordIfAbsent)(getState(), relPath, 'upsert', new Date().toISOString());
            (0, syncState_1.journalFail)(getState(), relPath, 'upsert');
            persistState();
            syncError = err instanceof Error ? err.message : String(err);
            console.error('[CloudSync] push failed:', redactError(err));
            onComplete?.(syncError);
        }
        finally {
            pendingMutations--;
        }
    }, PUSH_DEBOUNCE_MS);
    pushTimers.set(relPath, timer);
}
/**
 * Pushes a set of files NOW (awaited, no debounce, content read from disk).
 * Same contract as githubSync.pushPathsNow: used by bulk imports / agentic
 * writes, does NOT bump lastSync. While the push gate is closed nothing is
 * sent but the paths are JOURNALED (same reason as schedulePush: the first
 * pull must see them as pending local edits); the drain uploads them later.
 */
async function pushPathsNow(notesDir, relPaths) {
    const s = cloudSettings ?? loadCloudSyncSettings();
    if (!s.enabled || !(0, cloudConfig_1.isCloudConfigured)())
        return { pushed: 0, errors: [] };
    relPaths = relPaths.filter((relPath) => !(0, localOnlyNotes_1.isLocalOnlySyncPath)(notesDir, relPath)); // never synced (localOnlyNotes.ts)
    ensureStateOwner();
    if (cloudOriginBlocked())
        return { pushed: 0, errors: [] }; // origin choice pending: not even journaled
    if ((0, cloudSyncLogic_1.planLocalPush)({ enabled: s.enabled, configured: true, initialPullStatus }) === 'journal') {
        let journaled = false;
        const nowIso = new Date().toISOString();
        for (const relPath of relPaths)
            journaled = (0, syncState_1.journalRecord)(getState(), relPath, 'upsert', nowIso) || journaled;
        if (journaled)
            persistState();
        return { pushed: 0, errors: [] };
    }
    let pushed = 0;
    const errors = [];
    let stateChanged = false;
    const gen = stateGeneration;
    for (const relPath of relPaths)
        resurrectWholeNote(relPath);
    for (const relPath of relPaths) {
        if (gen !== stateGeneration)
            break; // account switched: the rest belongs to nobody now
        const existing = pushTimers.get(relPath);
        if (existing) {
            clearTimeout(existing);
            pushTimers.delete(relPath);
        }
        // Journaled BEFORE the request (like an armed timer): a stale rejection
        // only flags an existing entry, so a pull that reconciles this path while
        // the upload is in flight (completing the op) leaves nothing behind.
        if ((0, syncState_1.journalRecord)(getState(), relPath, 'upsert', new Date().toISOString()))
            stateChanged = true;
        pendingMutations++;
        try {
            const content = fs_1.default.readFileSync(path_1.default.join(notesDir, relPath), 'utf-8');
            const outcome = await pushSingleFile(relPath, content, isForcedUpload(relPath));
            if (gen !== stateGeneration)
                break;
            if (outcome === 'stale') {
                // Not an error: the server's newer version reaches disk with the next pull.
                if ((0, syncState_1.journalMarkStale)(getState(), relPath))
                    stateChanged = true;
            }
            else if (outcome === 'superseded' || outcome === 'held') {
                // Changed on disk meanwhile (a pull merged it, a save): its op stays for that version.
                // (Held: the drain sends it once the deletions it waits for are done.)
            }
            else {
                pushed++;
                if ((0, syncState_1.journalComplete)(getState(), relPath, 'upsert'))
                    stateChanged = true;
                await deletePlainSections(relPath);
                if (gen !== stateGeneration)
                    break;
            }
        }
        catch (err) {
            if (gen !== stateGeneration)
                break;
            errors.push(relPath);
            (0, syncState_1.journalRecordIfAbsent)(getState(), relPath, 'upsert', new Date().toISOString());
            (0, syncState_1.journalFail)(getState(), relPath, 'upsert');
            stateChanged = true;
            syncError = err instanceof Error ? err.message : String(err);
            console.error('[CloudSync] pushPathsNow failed:', redactError(err));
        }
        finally {
            pendingMutations--;
        }
    }
    if (gen !== stateGeneration)
        return { pushed, errors };
    if (stateChanged)
        persistState();
    if (pushed > 0 && errors.length === 0)
        syncError = undefined;
    return { pushed, errors };
}
/**
 * Lands one file's pending upload NOW before a version-history snapshot
 * (cloudVersions.snapshotSectionVersion) and says where it stands with the
 * server — decisions in cloudSyncLogic.planSnapshotFlush. Reuses pushPathsNow
 * (journal, stale flag, the normal CONDITIONAL upload — forced only when the
 * journal op already was) — no second upload path. An upload already in flight
 * for the path is awaited first (bounded).
 */
async function flushPathForSnapshot(notesDir, relPath, opts = {}) {
    const s = cloudSettings ?? loadCloudSyncSettings();
    return (0, cloudSyncLogic_1.planSnapshotFlush)({
        ...opts,
        enabled: s.enabled && (0, cloudConfig_1.isCloudConfigured)(),
        localOnly: (0, localOnlyNotes_1.isLocalOnlySyncPath)(notesDir, relPath),
        gateOpen: () => {
            ensureStateOwner();
            if (cloudOriginBlocked())
                return false; // origin choice pending → 'gated', nothing uploaded
            return (0, cloudSyncLogic_1.planLocalPush)({ enabled: true, configured: true, initialPullStatus }) === 'push';
        },
        inFlight: () => inFlightUploads.has(relPath),
        timerArmed: () => pushTimers.has(relPath),
        journalOp: () => getState().ops[relPath],
        push: () => pushPathsNow(notesDir, [relPath]),
        entitlementBlocked: () => entitlementBlocked,
    });
}
// ── Delete (tombstones) ───────────────────────────────────────────────────────
/**
 * Tombstones a single remote file ('<dir>/<file>.md') — dropped sections.
 * `contents`: what the disk held of it (relPath → text) when it was deleted.
 */
async function scheduleDelete(relPath, contents) {
    const s = cloudSettings ?? loadCloudSyncSettings();
    if (!s.enabled || !(0, cloudConfig_1.isCloudConfigured)())
        return;
    if ((0, localOnlyNotes_1.isLocalOnlySyncPath)(notesDirPath, relPath))
        return; // never synced: nothing remote to tombstone
    ensureStateOwner();
    // Origin choice pending: the signed-in account is not this dir's remote yet —
    // nothing is tombstoned there (nor journaled: the resolution resets the journal).
    if (cloudOriginBlocked())
        return;
    const existing = pushTimers.get(relPath);
    if (existing) {
        clearTimeout(existing);
        pushTimers.delete(relPath);
    }
    if ((0, syncState_1.journalRecord)(getState(), relPath, 'delete', new Date().toISOString(), { disk: deletedHashes(contents) }))
        persistState();
    // The note has just been encrypted: its sections — and its agent.md — go once the
    // encrypted note.md is up (the drain) — if the server's note wins instead, they
    // must still be there.
    if (isEncryptedOnDisk(relPath))
        return;
    await runScheduledDelete(relPath);
}
/**
 * A file of a note whose password was taken off here — the note.md on disk is a
 * plain one, its base (what the server has) an encrypted one — waits for that
 * plain note.md to go up ('held'): reaching the server before it, next to the
 * encrypted note.md, the device that encrypted would take it for a section it
 * never held and keep it apart (recoverSectionOfEncryptedNote) — a note taken out
 * of its password, left empty. The mirror of an encryption's order (note.md
 * first, its deletions after). Base text unknown: not held. Mirror of githubSync's.
 */
function awaitsDecryptedAnchor(relPath) {
    const dir = (0, cloudSyncLogic_1.noteDirOf)(relPath);
    if (dir === null)
        return false;
    const anchorRel = `${dir}/${noteFormat_1.NOTE_MD}`;
    const base = (0, syncState_1.getCloudBase)(getState(), anchorRel);
    if (!base)
        return false;
    let local;
    try {
        local = fs_1.default.readFileSync(path_1.default.join(requireNotesDir(), anchorRel), 'utf-8');
    }
    catch {
        return false;
    }
    if (/^encryption:/m.test(local) || (0, cloudSyncLogic_1.hashForBase)(anchorRel, local) === base.hash)
        return false;
    const text = readBaseContent(base.hash);
    const held = text !== null && /^encryption:/m.test(text);
    if (held)
        heldForDecryptedAnchor.add(relPath);
    return held;
}
// Files held for the plain note.md of their note to go up first (awaitsDecryptedAnchor): sent as soon as it is.
const heldForDecryptedAnchor = new Set();
/** The uploads a decryption held for the plain note.md that just went up (awaitsDecryptedAnchor), still journaled. */
async function sendHeldFiles(anchorRel) {
    const gen = stateGeneration;
    const prefix = `${(0, cloudSyncLogic_1.noteDirOf)(anchorRel)}/`;
    const held = [...heldForDecryptedAnchor].filter((key) => key.startsWith(prefix));
    for (const key of held)
        heldForDecryptedAnchor.delete(key);
    const ops = getState().ops;
    for (const rel of held.filter((key) => ops[key]?.op === 'upsert' && !ops[key]?.stale && !pushTimers.has(key))) {
        let content;
        try {
            content = fs_1.default.readFileSync(path_1.default.join(requireNotesDir(), rel), 'utf-8');
        }
        catch {
            continue;
        }
        try {
            const outcome = await pushSingleFile(rel, content, isForcedUpload(rel));
            if (gen !== stateGeneration)
                return;
            if (outcome === 'uploaded' && (0, syncState_1.journalComplete)(getState(), rel, 'upsert'))
                persistState();
            else if (outcome === 'stale' && (0, syncState_1.journalMarkStale)(getState(), rel))
                persistState();
        }
        catch {
            if (gen !== stateGeneration)
                return; // (any other failure: the op stays for the drain)
        }
    }
}
/**
 * An own note.md is up. The files of its note a decryption held for it
 * (awaitsDecryptedAnchor) go now, not at the next cycle; and if it is an
 * encrypted one, the plain sections its encryption is waiting to delete
 * (scheduleDelete) too.
 */
async function deletePlainSections(anchorRel) {
    if (!(0, cloudSyncLogic_1.isAnchorPath)(anchorRel))
        return;
    if (!isEncryptedOnDisk(anchorRel)) {
        await sendHeldFiles(anchorRel);
        return;
    }
    const prefix = `${(0, cloudSyncLogic_1.noteDirOf)(anchorRel)}/`;
    for (const [key, op] of Object.entries(getState().ops)) {
        if (op.op === 'delete' && key.startsWith(prefix) && !(0, syncState_1.sectionDeleteWaitsForAnchor)(getState(), key))
            await runScheduledDelete(key);
    }
}
/** Runs the journaled `delete` of one file now. */
async function runScheduledDelete(relPath) {
    const gen = stateGeneration;
    pendingMutations++;
    try {
        const outcome = await removeRemoteNoteFile(relPath, gen, getState().ops[relPath]?.disk);
        if (gen !== stateGeneration)
            return;
        if (outcome === 'changed')
            await remoteEditBeatsDelete(relPath, gen);
        else if ((0, syncState_1.journalComplete)(getState(), relPath, 'delete'))
            persistState();
    }
    catch (err) {
        if (gen !== stateGeneration)
            return;
        (0, syncState_1.journalFail)(getState(), relPath, 'delete');
        persistState();
        syncError = `Failed to delete ${relPath} on NoteFlow Cloud: ${String(err)}`;
        console.error('[CloudSync] delete failed:', redactError(err));
    }
    finally {
        pendingMutations--;
    }
}
/**
 * Tombstones every remote row under '<dir>/' — note deletion. `contents`: what
 * the disk held of the folder (relPath → text) when it was deleted.
 */
async function scheduleDeleteDir(dir, contents) {
    const s = cloudSettings ?? loadCloudSyncSettings();
    if (!s.enabled || !(0, cloudConfig_1.isCloudConfigured)())
        return;
    // Never synced: nothing remote to tombstone. The folder is usually gone by
    // now — isLocalOnlyDir answers from its memory of local-only folders.
    if (notesDirPath && (0, localOnlyNotes_1.isLocalOnlyDir)(notesDirPath, dir))
        return;
    ensureStateOwner();
    if (cloudOriginBlocked())
        return; // origin choice pending (see scheduleDelete)
    for (const key of [...pushTimers.keys()]) {
        if (key.startsWith(`${dir}/`)) {
            clearTimeout(pushTimers.get(key));
            pushTimers.delete(key);
        }
    }
    if ((0, syncState_1.journalRecord)(getState(), dir, 'deleteDir', new Date().toISOString(), { disk: deletedHashes(contents) }))
        persistState();
    const gen = stateGeneration;
    pendingMutations++;
    try {
        const outcome = await deleteRemoteDirNow(dir, getState().ops[dir]?.disk);
        if (gen === stateGeneration)
            settleDeleteDir(dir, outcome, gen);
    }
    catch (err) {
        if (gen !== stateGeneration)
            return;
        (0, syncState_1.journalFail)(getState(), dir, 'deleteDir');
        persistState();
        syncError = `Failed to delete note folder "${dir}" on NoteFlow Cloud: ${String(err)}`;
        console.error('[CloudSync] delete dir failed:', redactError(err));
    }
    finally {
        pendingMutations--;
    }
}
/**
 * Deletes every remote row of a note folder — or none: when any of them holds
 * a version this disk never had, the remote edit beats the local deletion and
 * nothing is deleted ('changed'; every row is asked for again, the next pull
 * brings the note back). All rows are checked before the first one is deleted,
 * and each delete is conditional on the seq that was checked. A row another
 * device writes between the check and its delete, with note.md already deleted,
 * stays alive and is touched (touchRow): every device that has the note sees an
 * edit made after the deletion and brings the note back whole. So is one found
 * when a deletion cut half way (note.md already a tombstone) is resumed.
 */
async function deleteRemoteDirNow(dir, disk) {
    let outcome = 'deleted';
    await trackActivity(async () => {
        const dek = requireDek();
        const prefix = `${dir}/`;
        // Uploads of this folder queued or on the wire first: one landing after the
        // listing would leave part of the note on the server.
        await Promise.all([...uploadQueues].filter(([rel]) => rel.startsWith(prefix)).map(([, settled]) => settled));
        const targets = (await listRemotePaths(dek)).filter((r) => r.relPath.startsWith(prefix));
        const checked = [];
        const held = []; // path keys of what this disk never had
        // The text of each section about to be deleted, in case it has to go back
        // (undoDirDelete): known before anything is deleted, or nothing is (I5).
        const texts = new Map();
        for (const t of targets) {
            const base = (0, syncState_1.getCloudBase)(getState(), t.relPath);
            if (base && t.seq === base.seq) {
                checked.push({ ...t, seq: base.seq });
                const kept = (0, cloudSyncLogic_1.isAnchorPath)(t.relPath) ? null : readBaseContent(base.hash);
                if (kept !== null) {
                    texts.set(t.relPath, kept);
                    continue;
                }
                if ((0, cloudSyncLogic_1.isAnchorPath)(t.relPath))
                    continue;
            }
            const row = await readLiveRow(dek, t.pathKey);
            if (row === null) {
                if (base && t.seq === base.seq)
                    checked.pop(); // deleted meanwhile
                continue;
            }
            if (!(0, cloudSyncLogic_1.isAnchorPath)(t.relPath)) {
                if (row.content === null)
                    throw new Error(`${t.relPath} can't be read now: the deletion of its note waits`);
                texts.set(t.relPath, row.content);
            }
            if (base && t.seq === base.seq)
                continue; // (checked above; only its text was missing)
            if (row.seq === null || !(0, cloudSyncLogic_1.deletableRow)(row, base, disk?.[t.relPath], ownVersionHashes(t.relPath)))
                held.push(t.pathKey);
            else
                checked.push({ ...t, seq: row.seq });
        }
        if (held.length > 0) {
            if (!targets.some((t) => (0, cloudSyncLogic_1.isAnchorPath)(t.relPath)))
                for (const key of held)
                    await touchRow(key);
            outcome = 'changed';
            await requestRows(targets.map((x) => x.relPath));
            return 0;
        }
        noteKeyCache.delete(dir);
        // note.md first: if it changed since the check, nothing has been deleted yet.
        checked.sort((x, y) => Number((0, cloudSyncLogic_1.isAnchorPath)(y.relPath)) - Number((0, cloudSyncLogic_1.isAnchorPath)(x.relPath)));
        let deleted = 0;
        const gone = [];
        for (const t of checked) {
            const res = await deleteRowIfHeldHere(dek, t.relPath, t.pathKey, t.seq, disk?.[t.relPath]);
            if (res === 'deleted') {
                deleted++;
                gone.push(t.relPath);
            }
            else if (deleted === 0) {
                outcome = 'changed';
                await requestRows(targets.map((x) => x.relPath));
                return 0;
            }
            else {
                console.warn('[CloudSync] a file of a deleted note changed on the server meanwhile — left there, the note comes back');
                await touchRow(t.pathKey);
            }
        }
        // note.md put back by another device while the rest went (a restore of the
        // whole note): what this deletion removed goes back — the very versions it
        // deleted (their text was read before) — each only over its own tombstone:
        // a version written there since stays. Half a note would be worse.
        const anchorTarget = targets.find((t) => (0, cloudSyncLogic_1.isAnchorPath)(t.relPath));
        const sections = gone.filter((rel) => !(0, cloudSyncLogic_1.isAnchorPath)(rel));
        if (anchorTarget && sections.length > 0 && (await readLiveRow(dek, anchorTarget.pathKey)) !== null) {
            console.warn('[CloudSync] a deleted note was put back on the server meanwhile — the deletion is undone');
            for (const rel of sections) {
                const t = targets.find((x) => x.relPath === rel);
                const text = texts.get(rel);
                try {
                    const row = (await fetchRowsByPathKeys([t.pathKey]))[0];
                    const tombstone = row && row.deleted ? (0, cloudSyncLogic_1.parseRowSeq)(row.seq) : null;
                    if (text !== undefined && tombstone !== null)
                        await uploadFileRowNow(rel, text, false, stateGeneration, tombstone);
                }
                catch (err) {
                    console.warn('[CloudSync] a file of a note whose deletion was undone could not be put back:', redactError(err));
                }
            }
            outcome = 'changed';
            await requestRows(targets.map((x) => x.relPath));
        }
        return deleted;
    });
    return outcome;
}
/** The section files of `dir` this disk wrote back over a deletion (BaseState.revived). */
function revivedUnder(dir) {
    return new Set(Object.keys(revivedMarksUnder(dir)));
}
function revivedMarksUnder(dir) {
    const prefix = `${dir}/`;
    return Object.fromEntries(Object.entries(baseView()?.store.read().revived ?? {}).filter(([rel]) => rel.startsWith(prefix)));
}
/** The pull's decision on the refused section deletions (stale): see its caller. True when the journal changed. */
async function settleStaleDeletes(notesDir, dek, gen) {
    let changed = false;
    const alive = [];
    for (const [key, op] of Object.entries(getState().ops)) {
        if (op.op !== 'delete' || !op.stale)
            continue;
        const dir = (0, cloudSyncLogic_1.noteDirOf)(key);
        const decided = dir === null || fs_1.default.existsSync(path_1.default.join(notesDir, key)) || !fs_1.default.existsSync(path_1.default.join(notesDir, dir, noteFormat_1.NOTE_MD));
        let gone = false;
        if (!decided) {
            try {
                gone = (await readLiveRow(dek, await (0, cloudCrypto_1.derivePathKeyHmac)(dek, key))) === null;
            }
            catch {
                continue; // can't be told now: the next pull
            }
            assertGeneration(gen);
            if (!gone)
                alive.push(key);
        }
        if (!decided && !gone)
            continue;
        if (gone && (0, syncState_1.setCloudBase)(getState(), key, null))
            changed = true;
        if ((0, syncState_1.journalComplete)(getState(), key, 'delete'))
            changed = true;
    }
    if (alive.length > 0)
        await requestRows(alive);
    return changed;
}
/** A deleteDir finished: applied (its bases are moot), or beaten by a remote edit (the note comes back with the next pull). */
function settleDeleteDir(dir, outcome, gen) {
    const done = (0, syncState_1.journalComplete)(getState(), dir, 'deleteDir');
    if ((0, syncState_1.dropCloudBasesUnder)(getState(), dir) || done)
        persistState();
    if (outcome === 'deleted')
        return;
    console.warn('[CloudSync] note deletion not applied: the note changed on the server since the last sync — it comes back with the next pull');
    notifyStaleUpload(gen);
}
// ── Pull (incremental by server-assigned seq) ─────────────────────────────────
/**
 * Rows changed since the watermark, in seq order. KEYSET pagination
 * (`seq=gt.<last>&order=seq.asc&limit=N` until a short page), not offsets: an
 * offset window shifts when rows are written mid-pull (an upsert moves a row
 * to the end), which could skip rows; a keyset on a server-assigned seq can't.
 * The mode (incremental / one-time full reconcile / first sync) comes from
 * planPullQuery.
 */
async function fetchChangedRows(s, bootstrapBases) {
    const plan = (0, cloudSyncLogic_1.planPullQuery)(s, { bootstrapBases });
    return (0, cloudSyncLogic_1.collectSeqPages)(async (after) => {
        const res = await (0, cloudKeys_1.supabaseRest)(`/rest/v1/files?select=${cloudSyncLogic_1.CLOUD_PULL_COLUMNS}&order=seq.asc&seq=gt.${after}&limit=${cloudSyncLogic_1.CLOUD_PAGE_SIZE}` +
            // First reconcile: tombstones are irrelevant (nothing local to delete
            // safely — lastSync is null) and would only cost bandwidth.
            (plan.includeDeleted ? '' : '&deleted=eq.false'));
        if (res.status >= 400)
            throw new Error(`Cloud pull failed (HTTP ${res.status})`);
        return Array.isArray(res.json) ? res.json : [];
    }, plan.afterSeq, cloudSyncLogic_1.CLOUD_PAGE_SIZE, 'Cloud pull failed');
}
/** Fetches + decrypts the remote anchor row of a dir (or null). */
async function fetchRemoteAnchor(dek, dir) {
    const pathKey = await (0, cloudCrypto_1.derivePathKeyHmac)(dek, `${dir}/${noteFormat_1.NOTE_MD}`);
    const res = await (0, cloudKeys_1.supabaseRest)(`/rest/v1/files?select=${cloudSyncLogic_1.CLOUD_PULL_COLUMNS}&path_key=eq.${encodeURIComponent(pathKey)}`);
    if (res.status >= 400 || !Array.isArray(res.json) || res.json.length === 0)
        return null;
    try {
        const row = res.json[0];
        return { ...(await (0, cloudSyncLogic_1.decryptFileRow)(dek, row)), pathKey, seq: (0, cloudSyncLogic_1.parseRowSeq)(row.seq) };
    }
    catch {
        return null;
    }
}
/**
 * A failure that must abort the WHOLE pull (no pullSeq/lastSync persisted)
 * instead of being recorded as a per-folder error: the per-folder catch
 * re-throws it. The pull is idempotent, so the next one retries from the same
 * watermark — advancing it would lose that remote version on this device.
 */
class PullAbortError extends Error {
}
/**
 * Re-fetches the rows of the pull retry set by path_key (`path_key=in.(…)`, in
 * chunks of PULL_RETRY_CHUNK) with the same columns as the main fetch. Rows
 * the server no longer has are simply absent (they leave the set). A failed
 * request aborts the pull like PullAbortError: nothing is persisted, so the
 * retry set is not lost.
 */
async function fetchRowsByPathKeys(pathKeys) {
    const rows = [];
    for (let i = 0; i < pathKeys.length; i += cloudSyncLogic_1.PULL_RETRY_CHUNK) {
        const chunk = pathKeys.slice(i, i + cloudSyncLogic_1.PULL_RETRY_CHUNK);
        const filter = `path_key=in.(${chunk.map((k) => `"${k}"`).join(',')})`;
        const res = await (0, cloudKeys_1.supabaseRest)(`/rest/v1/files?select=${cloudSyncLogic_1.CLOUD_PULL_COLUMNS}&${filter}`);
        if (res.status >= 400)
            throw new PullAbortError(`Cloud retry fetch failed (HTTP ${res.status})`);
        if (Array.isArray(res.json))
            rows.push(...res.json);
    }
    return rows;
}
/**
 * Fetches + decrypts specific remote rows by relPath in ONE request
 * (`path_key=in.(…)`). Used for the sections an applied anchor lists that did
 * not travel in its batch (uploaded earlier → below the seq watermark). Rows
 * the server doesn't have yet are simply absent (they'll arrive later with a
 * higher seq). Undecryptable rows are reported in `errors` and their path_key
 * in `undecryptable` (→ pull retry set); ones whose decrypted path isn't the
 * one requested / isn't safe are reported and skipped (permanent). A failed
 * REQUEST (HTTP/network) throws PullAbortError.
 */
async function fetchRemoteRows(dek, relPaths) {
    if (relPaths.length === 0)
        return { entries: [], errors: [], undecryptable: [] };
    const byKey = new Map();
    for (const rel of relPaths)
        byKey.set(await (0, cloudCrypto_1.derivePathKeyHmac)(dek, rel), rel);
    const filter = `path_key=in.(${[...byKey.keys()].map((k) => `"${k}"`).join(',')})`;
    let res;
    try {
        res = await (0, cloudKeys_1.supabaseRest)(`/rest/v1/files?select=${cloudSyncLogic_1.CLOUD_PULL_COLUMNS}&${filter}`);
    }
    catch (err) {
        throw new PullAbortError(`Cloud section fetch failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (res.status >= 400)
        throw new PullAbortError(`Cloud section fetch failed (HTTP ${res.status})`);
    const entries = [];
    const errors = [];
    const undecryptable = [];
    for (const row of (Array.isArray(res.json) ? res.json : [])) {
        const expected = byKey.get(row.path_key);
        try {
            const entry = await (0, cloudSyncLogic_1.decryptFileRow)(dek, row);
            if (entry.relPath !== expected || !(0, cloudSyncLogic_1.isSafeCloudRelPath)(entry.relPath)) {
                errors.push(`unexpected remote section skipped: ${entry.relPath}`);
                continue;
            }
            entries.push({ ...entry, pathKey: row.path_key, seq: (0, cloudSyncLogic_1.parseRowSeq)(row.seq) });
        }
        catch (err) {
            errors.push(`row ${row.path_key}: ${String(err)}`);
            undecryptable.push(row.path_key);
        }
    }
    return { entries, errors, undecryptable };
}
/**
 * Writes (or, for a tombstone, removes) one remote section file. Returns
 * whether the disk changed — identical content is left alone, so this
 * device's own rows coming back in its next pull are no-ops.
 */
function applyRemoteSectionFile(notesDir, entry) {
    const localFile = path_1.default.join(notesDir, entry.relPath);
    if (entry.deleted) {
        try {
            fs_1.default.unlinkSync(localFile);
            return true;
        }
        catch {
            return false; // already gone
        }
    }
    try {
        if (fs_1.default.readFileSync(localFile, 'utf-8') === entry.content)
            return false;
    }
    catch { /* missing locally — write it */ }
    fs_1.default.writeFileSync(localFile, entry.content, 'utf-8');
    return true;
}
/**
 * applyRemoteSectionFile in a folder without a base, except over a text nobody has
 * sent: an agent.md without a base, or a section the CLI has pending. Merged with
 * the row — and added to `unsent`, to go up again — or, over a deletion, left as it is.
 */
function applyRowKeepingUnsent(notesDir, entry, cliPending, unsent) {
    const { relPath } = entry;
    let local = null;
    try {
        local = fs_1.default.readFileSync(path_1.default.join(notesDir, relPath), 'utf-8');
    }
    catch { /* not here */ }
    if (local === null || local === entry.content || (0, syncState_1.getCloudBase)(getState(), relPath))
        return applyRemoteSectionFile(notesDir, entry);
    const agent = (0, agentTasks_1.isAgentFilePath)(relPath);
    if (!agent && !cliPending.has(relPath))
        return applyRemoteSectionFile(notesDir, entry);
    if (entry.deleted) {
        unsent.set(relPath, { content: local, force: true });
        return false;
    }
    const merged = (agent ? (0, sectionMerge_1.mergeAgentDoc)(null, local, entry.content) : (0, sectionMerge_1.mergeSectionText)(null, local, entry.content, conflictMarkerLabels())).content;
    if (merged !== entry.content)
        unsent.set(relPath, { content: merged, force: false });
    if (merged === local)
        return false;
    fs_1.default.writeFileSync(path_1.default.join(notesDir, relPath), merged, 'utf-8');
    return true;
}
function uploadUnsent(unsent) {
    for (const [rel, { content, force }] of unsent)
        schedulePushUnguarded(rel, content, undefined, undefined, force ? { force } : undefined);
}
/**
 * The pull reconciled `relPath` to the server's content (wrote it, or found
 * the disk identical): a pending upload of it is moot — completed — and an
 * armed debounce timer is cancelled (its captured content was just replaced
 * or matched; letting it fire would upload the losing version). Returns
 * whether the journal changed (the caller persists).
 */
function settlePathUpload(relPath) {
    const timer = pushTimers.get(relPath);
    if (timer) {
        clearTimeout(timer);
        pushTimers.delete(relPath);
    }
    return (0, syncState_1.journalComplete)(getState(), relPath, 'upsert');
}
/** settlePathUpload for every pending upload / armed timer under '<dir>/' (the folder was applied wholesale). */
function settleDirUploads(dir) {
    const prefix = `${dir}/`;
    let changed = false;
    for (const key of [...pushTimers.keys()]) {
        if (key.startsWith(prefix))
            changed = settlePathUpload(key) || changed;
    }
    for (const [key, entry] of Object.entries(getState().ops)) {
        if (entry.op === 'upsert' && key.startsWith(prefix))
            changed = settlePathUpload(key) || changed;
    }
    return changed;
}
/**
 * Before the pull overwrites (newer remote anchor, wholesale) or deletes
 * (anchor tombstone over a known-lost version) the local note folder '<dir>':
 * when a pending upsert under it (stale or not, not copied yet) holds local
 * content that differs from what the server version will leave
 * (planConflictCopy — `server`: relPath → content after the apply, null /
 * absent = deleted or unknown), the WHOLE local folder is kept as a conflict
 * copy — a new note folder with a new id, same group/folder/sections, title
 * '<title> (conflict copy <date>)' — so the offline edit is never lost
 * silently. The copy is uploaded through the normal path
 * (schedulePushUnguarded: conditional, journaled, fresh note key — unguarded
 * because the first pull of a boot runs with the push gate still closed, like
 * flushPendingLocalChanges) and recorded in the session notice. The pending
 * ops are then flagged `conflictCopied` (persisted) so a retry of a half-failed
 * apply does not copy them again. THROWS when the copy can't be written (the
 * caller's per-folder catch puts the folder in the retry set): the folder must
 * NOT be overwritten/deleted in this pull. Returns the copy's absolute dir path
 * (for updatedFiles) and its file count, or null when no copy was needed.
 * `onlyPaths` restricts the candidates to the files about to be overwritten
 * (per-section apply); the copy still carries the whole folder and the whole
 * folder is flagged, so a later wholesale apply makes no second copy.
 */
function preserveConflictCopy(notesDir, dir, server, onlyPaths) {
    const state = getState();
    // `onlyPaths`: just the files the caller is about to overwrite (per-section
    // apply) — other pending files of the folder are not being touched.
    // agent.md alone never asks for a conflict copy (the user does not see that
    // file; the state of each task lives on its line and the blocks follow it).
    const candidates = (0, syncState_1.conflictCopyCandidates)(state, dir).filter((p) => !(0, agentTasks_1.isAgentFilePath)(p) && (!onlyPaths || onlyPaths.has(p)));
    if (candidates.length === 0)
        return null;
    const local = {};
    for (const rel of candidates) {
        try {
            local[rel] = fs_1.default.readFileSync(path_1.default.join(notesDir, rel), 'utf-8');
        }
        catch {
            local[rel] = null; // gone — nothing of it to keep
        }
    }
    if (!(0, cloudSyncLogic_1.planConflictCopy)(candidates, local, server))
        return null;
    // The copy carries the WHOLE local folder (every section), not only the
    // pending files: it must open as the complete local version of the note.
    return writeAndQueueConflictCopy(notesDir, dir);
}
/**
 * Writes the conflict copy of the local folder '<dir>' — whole, or only the
 * sections `onlySections` (filenames; three-way pull) — flags the pending ops
 * it preserves as `conflictCopied` (the whole folder's, or just those
 * sections'), queues its upload and records the session notice. Disk side
 * shared with the GitHub pull (conflictCopy.ts); THROWS if the copy can't be
 * written — the caller must then leave the folder untouched.
 */
function writeAndQueueConflictCopy(notesDir, dir, onlySections) {
    const state = getState();
    const now = new Date();
    const copy = (0, conflictCopy_1.writeConflictCopy)(notesDir, dir, conflictCopyLabel(), now, onlySections);
    const flagged = onlySections
        ? (0, syncState_1.journalMarkConflictCopied)(state, onlySections.map((f) => `${dir}/${f}`))
        : (0, syncState_1.journalMarkDirConflictCopied)(state, dir);
    if (flagged)
        persistState();
    for (const [name, content] of Object.entries(copy.files)) {
        schedulePushUnguarded(`${copy.dir}/${name}`, content);
    }
    conflictCopies = (0, conflictCopy_1.appendConflictCopyNotice)(conflictCopies, copy.title, now.toISOString());
    return { dirPath: copy.dirPath, files: Object.keys(copy.files).length };
}
/**
 * The disk now holds this remote row's content (written, or found identical):
 * it becomes the file's base (SyncState.bases). An applied tombstone drops it.
 * Returns whether the journal state changed (the caller persists).
 */
function recordPulledBase(entry) {
    if (entry.deleted)
        return (0, syncState_1.setCloudBase)(getState(), entry.relPath, null);
    if (entry.seq === null)
        return false;
    storeBaseContent(entry.relPath, entry.content);
    return (0, syncState_1.setCloudBase)(getState(), entry.relPath, { seq: entry.seq, hash: (0, cloudSyncLogic_1.hashForBase)(entry.relPath, entry.content) });
}
/** Every '.md' of a local note folder: '<dir>/<file>.md' → content. */
function readLocalNoteFiles(dirPath, dir) {
    const files = {};
    for (const f of fs_1.default.readdirSync(dirPath)) {
        if (f.endsWith('.md'))
            files[`${dir}/${f}`] = fs_1.default.readFileSync(path_1.default.join(dirPath, f), 'utf-8');
    }
    return files;
}
/**
 * A local note folder is kept although its note was deleted on the server: its
 * files' bases become the rows' tombstones (seq, TOMBSTONE_BASE_HASH), so that
 * an upload of them is made on top of the deletion instead of being rejected
 * for ever against the version before it. Rows that did not travel in this
 * batch are fetched. Returns whether the state changed.
 */
async function adoptTombstoneBases(notesDir, dir, group, dek, gen, fetchedForDir) {
    const local = Object.keys(readLocalNoteFiles(path_1.default.join(notesDir, dir), dir));
    const inGroup = new Set(group.map((e) => e.relPath));
    const fetched = await fetchRemoteRows(dek, local.filter((rel) => !inGroup.has(rel)));
    assertGeneration(gen);
    fetchedForDir.push(...fetched.entries);
    let changed = false;
    const rows = new Map([...fetched.entries, ...group].map((e) => [e.relPath, e]));
    for (const rel of local) {
        const row = rows.get(rel);
        if (row && !row.deleted)
            continue; // alive there: its base still says what this device knows of it
        // No row at all (never uploaded): seq 0 — written only while there is none.
        // Without a base the server would compare dates with the note.md tombstone,
        // and reject it for ever.
        const base = { seq: row?.seq ?? 0, hash: cloudSyncLogic_1.TOMBSTONE_BASE_HASH };
        if ((0, syncState_1.setCloudBase)(getState(), rel, base))
            changed = true;
    }
    return changed;
}
/**
 * The live rows of a note folder whose note.md is a tombstone, written AFTER it
 * (a higher seq): an edit that crossed the deletion. The rest of the live ones
 * are a deletion under way (note.md goes first) — their own tombstones follow.
 */
async function liveRowsAfter(notesDir, dir, group, tombstone, dek, gen, fetchedForDir) {
    if (tombstone.seq === null)
        return [];
    const inGroup = new Set(group.map((e) => e.relPath));
    const local = Object.keys(readLocalNoteFiles(path_1.default.join(notesDir, dir), dir));
    const fetched = await fetchRemoteRows(dek, local.filter((rel) => !inGroup.has(rel)));
    assertGeneration(gen);
    fetchedForDir.push(...fetched.entries);
    return [...group, ...fetched.entries].filter((e) => !e.deleted && e.seq !== null && e.seq > tombstone.seq);
}
/** Uploads every file of a kept folder whose row is a tombstone (or absent): the note comes back whole, not by halves. */
function uploadDirOverTombstones(notesDir, dir) {
    let local;
    try {
        local = readLocalNoteFiles(path_1.default.join(notesDir, dir), dir);
    }
    catch {
        return;
    }
    const order = Object.entries(local).sort(([a], [b]) => Number((0, cloudSyncLogic_1.isAnchorPath)(a)) - Number((0, cloudSyncLogic_1.isAnchorPath)(b)));
    for (const [rel, content] of order) {
        const base = (0, syncState_1.getCloudBase)(getState(), rel);
        if (pushTimers.has(rel) || (base && base.hash !== cloudSyncLogic_1.TOMBSTONE_BASE_HASH))
            continue;
        schedulePushUnguarded(rel, content);
    }
}
/** A file kept over its tombstone is about to go up: so must the rest of its note. */
function resurrectWholeNote(relPath) {
    const dir = (0, cloudSyncLogic_1.noteDirOf)(relPath);
    if (dir === null || !notesDirPath || (0, syncState_1.getCloudBase)(getState(), relPath)?.hash !== cloudSyncLogic_1.TOMBSTONE_BASE_HASH)
        return;
    uploadDirOverTombstones(notesDirPath, dir);
}
/**
 * Three-way reconcile of a local note folder whose anchor has a known base
 * (see planThreeWayDir): fetches the sections the remote anchor lists that
 * are not in this batch and are missing on disk (or pending here without a
 * base) — BEFORE writing anything, a failed request aborts the pull
 * (PullAbortError) — and then executes the plan SYNCHRONOUSLY (no upload,
 * timer or save can interleave): conflict copy first (it reads the local
 * disk; throws → retry set, nothing written), pending uploads about to be
 * settled flagged stale + timers cancelled (a half-failed apply never drains
 * them), removes, writes (sections, then note.md), bases, settles and the
 * re-uploads of whatever ends different from the server. Returns the files
 * changed on disk, the copy made (if any), the note's title when a section
 * was merged WITH conflict blocks (null otherwise) and whether the journal
 * changed; null = another process of this computer is writing the note (nothing
 * done: the next pull).
 */
async function reconcileDirThreeWay(notesDir, dir, group, anchor, dek, gen, sink, bootstrap) {
    const state = getState();
    const inGroup = new Set(group.map((e) => e.relPath));
    // Encrypted here while note.md changed there. Over a plain base the encryption
    // wins (planThreeWayDir, encryptsOver): its deletions stay. Otherwise (a base it
    // can't read, or one encrypted that was decrypted there) the server's note wins
    // whole (the local one becomes a copy), so the files the encryption was going to
    // delete there — its sections, agent.md — are part of it again.
    if (anchor && !anchor.deleted && !/^encryption:/m.test(anchor.content) && isEncryptedOnDisk(anchor.relPath)) {
        const base = (0, syncState_1.getCloudBase)(state, anchor.relPath);
        if (base && anchor.seq !== null && anchor.seq > base.seq && (0, cloudSyncLogic_1.hashForBase)(anchor.relPath, anchor.content) !== base.hash) {
            const baseText = readBaseContent(base.hash);
            let localAnchor = null;
            try {
                localAnchor = fs_1.default.readFileSync(path_1.default.join(notesDir, anchor.relPath), 'utf-8');
            }
            catch { /* unreadable: the remote wins below */ }
            const encryptionWins = baseText !== null && !/^encryption:/m.test(baseText) && localAnchor !== null &&
                (0, cloudSyncLogic_1.hashForBase)(anchor.relPath, localAnchor) !== base.hash;
            if (!encryptionWins) {
                for (const [key, op] of Object.entries(state.ops)) {
                    if (op.op === 'delete' && key.startsWith(`${dir}/`))
                        (0, syncState_1.journalComplete)(state, key, 'delete');
                }
            }
        }
    }
    const toFetch = anchor
        ? (0, cloudSyncLogic_1.listAnchorSectionFiles)(anchor.content)
            .map((f) => `${dir}/${f}`)
            .filter((rel) => !inGroup.has(rel) &&
            !(0, syncState_1.shouldPullSkipFile)(state, rel) &&
            (!fs_1.default.existsSync(path_1.default.join(notesDir, rel)) || ((0, syncState_1.hasPendingUpsert)(state, rel) && !(0, syncState_1.getCloudBase)(state, rel))))
        : [];
    const fetched = await fetchRemoteRows(dek, toFetch);
    assertGeneration(gen);
    sink.fetchedForDir.push(...fetched.entries);
    for (const key of fetched.undecryptable)
        sink.decryptFailures.add(key);
    sink.errors.push(...fetched.errors.map((e) => `${dir}: ${e}`));
    // Synchronous from here to the end, under the note's lock (I3 of baseStore.ts).
    const lock = (0, diskBases_1.takeNoteLock)(dir);
    if (!lock)
        return null;
    try {
        lockedState();
        if (!basesFresh())
            return null; // (as a busy lock: the next pull)
        return applyRowsThreeWay(notesDir, dir, [...group, ...fetched.entries], bootstrap);
    }
    finally {
        lock.release();
    }
}
/** The synchronous half of reconcileDirThreeWay: what is on disk now, its bases, the plan and its writes. */
function applyRowsThreeWay(notesDir, dir, rows, bootstrap) {
    const state = lockedState();
    const localDirPath = path_1.default.join(notesDir, dir);
    const prefix = `${dir}/`;
    const pendingUpserts = new Set();
    const staleUpserts = new Set();
    const copiedUpserts = new Set();
    const pendingDeletes = new Set();
    for (const [key, op] of Object.entries(state.ops)) {
        if (!key.startsWith(prefix))
            continue;
        if (op.op === 'upsert') {
            pendingUpserts.add(key);
            if (op.stale)
                staleUpserts.add(key);
            if (op.conflictCopied)
                copiedUpserts.add(key);
        }
        else if (op.op === 'delete' && !op.stale) {
            // (A stale one was refused: the remote edit beats it, the row applies.)
            pendingDeletes.add(key);
        }
    }
    const local = readLocalNoteFiles(localDirPath, dir);
    const remote = rows.map((e) => ({
        relPath: e.relPath,
        seq: e.seq,
        content: e.deleted ? null : e.content,
        updatedAtMs: e.updatedAtMs,
    }));
    let stateChanged = false;
    let bases = state.bases;
    if (bootstrap) {
        // Bootstrap pull: bases for the files that have none yet — real ones for
        // rows this device had already seen (persisted), assumed ones for the
        // remote changes it had not (planner only). See synthesizeBootstrapBases.
        const synth = (0, cloudSyncLogic_1.synthesizeBootstrapBases)({
            dir,
            local,
            remote,
            bases: state.bases,
            pendingUpserts,
            seenSeq: bootstrap.seenSeq,
            notSeen: new Set(rows.filter((e) => bootstrap.retryKeys.has(e.pathKey)).map((e) => e.relPath)),
            lastSyncMs: bootstrap.lastSyncMs,
        });
        for (const [rel, base] of Object.entries(synth.seen)) {
            const row = remote.find((r) => r.relPath === rel && r.content !== null && (0, cloudSyncLogic_1.hashForBase)(rel, r.content) === base.hash);
            if (row?.content != null)
                storeBaseContent(rel, row.content);
            if ((0, syncState_1.setCloudBase)(state, rel, base))
                stateChanged = true;
        }
        bases = { ...synth.assumed, ...state.bases };
    }
    // Rows that are versions THIS disk sent (on the wire, or not confirmed).
    const ownEchoes = (0, cloudSyncLogic_1.ownEchoHashes)(remote, local, sentUploads, unconfirmedVersions());
    const plan = (0, cloudSyncLogic_1.planThreeWayDir)({
        dir,
        local,
        remote,
        bases,
        pendingUpserts,
        staleUpserts,
        copiedUpserts,
        pendingDeletes,
        inFlightHashes: ownEchoes,
        baseContent: (_rel, hash) => readBaseContent(hash),
        conflictLabels: conflictMarkerLabels(),
        keepUnknown: true,
        revived: revivedUnder(dir),
        encryptionWins: true,
        nowIso: new Date().toISOString(),
    });
    // Plain sections next to the note encrypted here that it does not hold: their
    // deletion, which this disk never held a version of — refused, they are kept
    // apart unencrypted (remoteEditBeatsDelete → recoverSectionOfEncryptedNote),
    // after the encrypted note.md if it is still going up (sectionDeleteWaitsForAnchor).
    // The ones the plain note.md there lists (it goes up over that one: encryptsOver)
    // are kept apart now, with their names, while that note.md still lists them
    // (readStraysOfEncryption says why).
    const anchorThere = remote.find((r) => r.relPath === `${dir}/${noteFormat_1.NOTE_MD}`)?.content;
    if (plan.strays.length > 0 && typeof anchorThere === 'string' && !/^encryption:/m.test(anchorThere)) {
        keepStraysApart(`${dir}/${noteFormat_1.NOTE_MD}`, straysListedBy(`${dir}/${noteFormat_1.NOTE_MD}`, anchorThere, remote.filter((r) => plan.strays.includes(r.relPath))));
    }
    let straysJournaled = false;
    for (const rel of plan.strays) {
        if (!state.ops[rel])
            straysJournaled = (0, syncState_1.journalRecord)(state, rel, 'delete', new Date().toISOString()) || straysJournaled;
    }
    if (straysJournaled)
        persistState();
    // agent.md is not a section: a copy note of only that file would have no
    // sections. Only reached when its line merge FAILS — the local agent.md is
    // then replaced by the server's, with no copy (accepted: the state of each
    // task lives on its line, and the blocks are rebuilt from the lines).
    const copySections = (0, agentTasks_1.userFacingSectionFiles)(plan.copySections);
    let copy = null;
    if (plan.copyWhole)
        copy = writeAndQueueConflictCopy(notesDir, dir);
    else if (copySections.length > 0)
        copy = writeAndQueueConflictCopy(notesDir, dir, copySections);
    let journalChanged = false;
    for (const rel of plan.settle) {
        const timer = pushTimers.get(rel);
        if (timer) {
            clearTimeout(timer);
            pushTimers.delete(rel);
        }
        if ((0, syncState_1.journalMarkStale)(state, rel))
            journalChanged = true;
    }
    if (journalChanged)
        persistState();
    let changed = 0;
    const finalContent = { ...local };
    for (const rel of plan.removes) {
        try {
            fs_1.default.unlinkSync(path_1.default.join(notesDir, rel));
            changed++;
        }
        catch { /* already gone */ }
        delete finalContent[rel];
    }
    for (const w of plan.writes) {
        fs_1.default.writeFileSync(path_1.default.join(notesDir, w.relPath), w.content, 'utf-8');
        finalContent[w.relPath] = w.content;
        changed++;
    }
    for (const [rel, content] of Object.entries(plan.baseContents))
        storeBaseContent(rel, content);
    // Own rows the planner adopted as the base (its echo rule), local text kept.
    const adoptedEchoes = [];
    for (const [rel, base] of Object.entries(plan.bases)) {
        if (base && ownEchoes.get(rel) === base.hash && !plan.settle.includes(rel) && !plan.upload.includes(rel))
            adoptedEchoes.push(rel);
        if ((0, syncState_1.setCloudBase)(state, rel, base))
            stateChanged = true;
    }
    // Written back over a deletion (kept over a tombstone): its proof until a note.md lists it.
    const anchorRow = rows.find((e) => e.relPath === `${dir}/${noteFormat_1.NOTE_MD}` && !e.deleted);
    const anchorBase = (0, syncState_1.getCloudBase)(state, `${dir}/${noteFormat_1.NOTE_MD}`);
    const revived = (0, cloudSyncLogic_1.revivedChanges)({
        dir,
        revived: revivedMarksUnder(dir),
        kept: Object.entries(plan.bases).filter(([, b]) => b?.hash === cloudSyncLogic_1.TOMBSTONE_BASE_HASH).map(([rel]) => rel),
        remoteAnchor: anchorRow ? anchorRow.content : null,
        anchorBase: anchorBase ? String(anchorBase.seq) : null,
        onDisk: (rel) => finalContent[rel] !== undefined,
    });
    saveBases((s) => {
        let moved = false;
        for (const rel of revived.mark)
            moved = (0, baseStore_1.markRevived)(s, rel, { at: Date.now(), anchor: String(anchorBase?.seq) }) || moved;
        for (const rel of revived.clear)
            moved = (0, baseStore_1.clearRevived)(s, rel) || moved;
        return moved;
    }); // with the disk, under the lock
    for (const rel of plan.settle) {
        if (settlePathUpload(rel))
            stateChanged = true;
    }
    // Deletions refused there (stale): the rows they could not remove were applied just now.
    for (const e of rows) {
        const op = state.ops[e.relPath];
        if (op?.op === 'delete' && op.stale && (0, syncState_1.journalComplete)(state, e.relPath, 'delete'))
            stateChanged = true;
    }
    for (const rel of plan.upload) {
        const content = finalContent[rel];
        if (content === undefined)
            continue;
        schedulePushUnguarded(rel, content, undefined, undefined, plan.force.includes(rel) ? { force: true } : undefined);
    }
    // An own row became the base while ANOTHER version of the file is on the
    // wire: that upload carries the previous base seq and will be rejected as
    // stale, and nothing else would send it again (the planner leaves a pending
    // op to its upload, the drain skips stale ops, no new row is coming). The
    // local text goes up again on top of the adopted seq; the armed timer owns
    // the op, so the late rejection does not flag it.
    for (const rel of adoptedEchoes) {
        const content = finalContent[rel];
        const echo = ownEchoes.get(rel);
        if (content === undefined || (0, cloudSyncLogic_1.hashForBase)(rel, content) === echo)
            continue;
        if ((sentUploads.get(rel) ?? []).some((v) => v.hash !== echo))
            schedulePushUnguarded(rel, content);
    }
    const anchorContent = finalContent[`${dir}/${noteFormat_1.NOTE_MD}`];
    // Not announced for agent.md alone: the user never sees that file, and its
    // reader resolves the ⚠️ marks of a header by itself (parseAgentDoc).
    const conflictMergeTitle = (0, agentTasks_1.userFacingSectionFiles)(plan.conflictMarkerSections).length > 0 && anchorContent !== undefined
        ? (0, cloudSyncLogic_1.anchorTitle)(anchorContent)
        : null;
    return { changed, copy, conflictMergeTitle, stateChanged };
}
/**
 * Incremental pull: fetches rows with seq > pullSeq (or a full reconcile, see
 * planPullQuery) plus the rows of the retry set (applies that failed in
 * earlier pulls), decrypts them, groups by note folder and applies the SAME
 * conflict rule as the GitHub pull (newer remote anchor wins wholesale;
 * tombstones delete locally only when local updated <= lastSync) plus the
 * loose-section rule (shouldApplyRemoteSection). Runs BEFORE the journal
 * drain (main.ts): whatever it reconciles settles the matching pending
 * uploads, and an unsynced local metadata edit is merged/kept, not clobbered.
 * Returns the githubSync.pullNotes result shape.
 */
// Pulls running right now (planLiveCatchUp waits for them: the files a pull
// writes reach the notes watcher as external changes, and their bases land
// with the pull).
let pullsInFlight = 0;
// One pull at a time: the one asked for while another runs waits for it (and
// whoever else asks meanwhile shares it).
let runningPull = null;
let queuedPull = null;
async function pullNotes(notesDir) {
    pullsInFlight++;
    try {
        if (!runningPull)
            return await (runningPull = startPull(notesDir));
        queuedPull ?? (queuedPull = runningPull.catch(() => undefined).then(() => {
            queuedPull = null;
            return (runningPull = startPull(notesDir));
        }));
        return await queuedPull;
    }
    finally {
        pullsInFlight--;
    }
}
function startPull(notesDir) {
    const run = pullNotesNow(notesDir).finally(() => {
        if (runningPull === run)
            runningPull = null;
    });
    return run;
}
async function pullNotesNow(notesDir) {
    const empty = {
        pulled: 0,
        deleted: 0,
        errors: [],
        updatedFiles: [],
        hadDeletions: false,
        hadMetadataChanges: false,
    };
    if (!(cloudSettings ?? loadCloudSyncSettings()).enabled || !(0, cloudConfig_1.isCloudConfigured)())
        return empty;
    getState(); // first: what it finds decides `basesBootstrapped` below
    // Another account's watermark/journal must never drive this pull.
    ensureStateOwner();
    // The notes dir belongs to another account (or settings.json is unreadable):
    // no pull until the user chooses. `incomplete` keeps the temporary-note
    // expiry from treating this as a clean pull; initialPullStatus stays pending.
    if (refreshCloudOriginGate() !== 'clear' || ownerMismatch())
        return { ...empty, incomplete: true };
    // Read AFTER the gate: an adoption with a reset ("changed-empty") just dropped
    // the previous account's watermark / lastSync.
    const s = cloudSettings ?? loadCloudSyncSettings();
    // Re-checked after every await: a pull that started under another account
    // must persist nothing (watermark, retry set, journal, 'ok', catch-up).
    const gen = stateGeneration;
    const rawDek = cloudKeys.getDek();
    if (!rawDek) {
        syncError = LOCKED_ERROR;
        if (initialPullStatus === 'pending')
            setInitialPullStatus('failed');
        syncHistory.record(0, false);
        return { ...empty, errors: [LOCKED_ERROR] };
    }
    const dek = adoptDek(rawDek);
    let pulled = 0;
    let deleted = 0;
    // Files this pull changed on disk (written or removed) — for the activity history.
    let filesDown = 0;
    const errors = [];
    const updatedFiles = [];
    let hadMetadataChanges = false;
    const previousLastSync = s.lastSync;
    // First pull of this device (or of this account on it — an account switch
    // drops lastSync): local root metadata is backed up / merged, not clobbered.
    const firstPull = !previousLastSync;
    const lastSyncMs = s.lastSync ? Date.parse(s.lastSync) : null;
    const state = getState();
    let stateChanged = false;
    // Retry set (failed applies of earlier pulls) and this pull's failures.
    const prevRetry = (0, cloudSyncLogic_1.parsePullRetry)(s.pullRetry);
    const applyFailures = new Map();
    const decryptFailures = new Set();
    let backupDir = null;
    let backedUp = 0;
    let mergedMetadata = 0;
    let conflictCopiesMade = 0;
    let conflictMergesMade = 0;
    let basesSavedAt = 0;
    // One-time bases bootstrap (a device that synced with a build without
    // bases): everything is re-read and every local folder reconciled
    // three-way with synthesized bases — see needsBasesBootstrap.
    lockedState(); // the bases as they are now (and what an earlier version left)
    const bootstrap = (0, cloudSyncLogic_1.needsBasesBootstrap)(s, { basesLost: basesLost(s, notesDir) });
    const bootstrapCtx = bootstrap
        ? {
            seenSeq: typeof s.pullSeq === 'number' && Number.isSafeInteger(s.pullSeq) && s.pullSeq >= 0 ? s.pullSeq : null,
            retryKeys: new Set(Object.keys(prevRetry)),
            lastSyncMs: lastSyncMs !== null && Number.isFinite(lastSyncMs) ? lastSyncMs : null,
        }
        : null;
    // Folders whose bootstrap reconcile failed in an earlier pull: they get the
    // same context until they reconcile (their assumed bases were never saved).
    const pendingBootstrap = (0, cloudSyncLogic_1.parseBootstrapPending)(s.basesBootstrapPending);
    const pendingBootstrapCtx = pendingBootstrap
        ? {
            seenSeq: pendingBootstrap.seenSeq,
            retryKeys: new Set(pendingBootstrap.retryKeys),
            lastSyncMs: pendingBootstrap.lastSyncMs,
        }
        : null;
    // Rows this pull read but the next one must read again (path_key → relPath).
    const pullAgain = new Map();
    // Root metadata rows deferred while the store is rebuilt, with how many pulls so far.
    const deferredRows = new Map();
    const bootstrapFailed = new Set();
    const bootstrapDone = new Set();
    const noteConflictCopy = (copy) => {
        if (!copy)
            return;
        conflictCopiesMade++;
        updatedFiles.push(copy.dirPath); // renderer + AI index pick the new note up
        filesDown += copy.files;
        pulled++;
    };
    try {
        const mainRows = await fetchChangedRows(s, bootstrap);
        // Root metadata this disk holds without a base (an install from before they
        // had one, bases lost…): its row is read whatever its seq, so that the file
        // is reconciled — and gets its base — now, never sent blind over it.
        const unbased = new Map(); // path_key → relPath
        for (const rel of cloudSyncLogic_1.CLOUD_METADATA_FILENAMES) {
            if (!(0, syncState_1.getCloudBase)(state, rel) && fs_1.default.existsSync(path_1.default.join(notesDir, rel)))
                unbased.set(await (0, cloudCrypto_1.derivePathKeyHmac)(dek, rel), rel);
        }
        // Rows that failed to apply earlier sit below the watermark now: they ride
        // along with this batch (the main fetch wins on duplicates).
        const rows = (0, cloudSyncLogic_1.mergeRetryRows)(mainRows, await fetchRowsByPathKeys([...Object.keys(prevRetry), ...unbased.keys()]));
        // Of those, the ones the server does not have at all: new files, they go up as such.
        const absentRoot = new Set([...unbased].filter(([key]) => !rows.some((r) => r.path_key === key)).map(([, rel]) => rel));
        assertGeneration(gen);
        const entries = [];
        for (const row of rows) {
            try {
                const entry = await (0, cloudSyncLogic_1.decryptFileRow)(dek, row);
                if (!(0, cloudSyncLogic_1.isSafeCloudRelPath)(entry.relPath)) {
                    // Permanent — never retried.
                    errors.push(`unsafe remote path skipped: ${entry.relPath}`);
                    continue;
                }
                entries.push({ ...entry, pathKey: row.path_key, seq: (0, cloudSyncLogic_1.parseRowSeq)(row.seq) });
                // Seed the per-folder key cache so pushes reuse the same note key.
                noteKeyCache.set((0, cloudSyncLogic_1.noteDirOf)(entry.relPath) ?? entry.relPath, entry.noteKey);
            }
            catch (err) {
                decryptFailures.add(row.path_key);
                errors.push(`row ${row.path_key}: ${String(err)}`);
            }
        }
        const { dirs, rootFiles } = (0, cloudSyncLogic_1.groupEntriesByDir)(entries);
        // Folders `noteflow delete` removed here and has not deleted on the server yet: not brought back.
        const cliDeleting = (0, diskBases_1.cliPendingDirDeletes)({ backend: 'cloud', userId: account.getUserId() ?? null });
        let folders = 0;
        for (const [dir, group] of dirs) {
            // The pull runs in the main process: the window and its IPC get their turn now and then.
            if (++folders % PULL_YIELD_EVERY === 0)
                await yieldToEvents();
            // Rows fetched for this folder outside the batch (its anchor, listed
            // sections) — retried together with the group if the folder fails.
            const fetchedForDir = [];
            // Bootstrap context of this folder: the bootstrap pull itself, or a
            // folder whose bootstrap reconcile failed before.
            const dirCtx = bootstrapCtx ?? (pendingBootstrap?.dirs.includes(dir) ? pendingBootstrapCtx : null);
            let dirFailed = false;
            try {
                assertGeneration(gen);
                // Journal guard: a pending remote deleteDir means this dir was deleted
                // locally — applying remote rows would resurrect the note. So does one
                // of `noteflow delete` (the CLI's journal): it resumes it, not undone here.
                if ((0, syncState_1.shouldPullSkipDir)(state, dir))
                    continue;
                // (Only while the server still holds exactly what it is deleting: rows of it
                // written since — an edit beats the deletion — bring the note back here.)
                const deleting = cliDeleting.get(dir);
                if (deleting && !fs_1.default.existsSync(path_1.default.join(notesDir, dir)) &&
                    (0, diskBases_1.cliDeletionStands)(deleting, new Map(group.filter((e) => !e.deleted).map((e) => [e.relPath, e.seq ?? -1]))))
                    continue;
                // A pending delete of agent.md never hides a row its (conditional)
                // delete could not remove: the op is dropped and the row applies below
                // like any other — a remote edit beats a local deletion.
                const agentRel = `${dir}/${agentTasks_1.AGENT_MD}`;
                if ((0, syncState_1.shouldPullSkipFile)(state, agentRel)) {
                    const agentRow = group.find((e) => e.relPath === agentRel);
                    if (agentRow && (0, cloudSyncLogic_1.agentDeleteYieldsToRow)((0, syncState_1.getCloudBase)(state, agentRel), agentRow)) {
                        if ((0, syncState_1.journalComplete)(state, agentRel, 'delete'))
                            stateChanged = true;
                    }
                }
                const localDirPath = path_1.default.join(notesDir, dir);
                const localAnchorPath = path_1.default.join(localDirPath, noteFormat_1.NOTE_MD);
                const localAnchorContent = fs_1.default.existsSync(localAnchorPath)
                    ? fs_1.default.readFileSync(localAnchorPath, 'utf-8')
                    : null;
                const localExists = localAnchorContent !== null;
                const localUpdatedMs = localAnchorContent !== null
                    ? (0, cloudSyncLogic_1.parseUpdatedTimestamp)((0, cloudSyncLogic_1.extractUpdatedTimestamp)(localAnchorContent))
                    : null;
                // The anchor decides.
                let anchor = group.find((e) => (0, cloudSyncLogic_1.isAnchorPath)(e.relPath)) ?? null;
                if (anchor?.deleted) {
                    if (!localExists) {
                        // Gone here too: its bases are moot (keeps the state file bounded).
                        if ((0, syncState_1.dropCloudBasesUnder)(state, dir))
                            stateChanged = true;
                        continue;
                    }
                    // Journal guard (same as the GitHub pull's deletion rule): a pending
                    // upsert under '<dir>/' is a local edit that hasn't reached the server
                    // (failed push, or still inside the 5 s debounce — it is journaled
                    // when the timer is armed). `updated <= lastSync` can't see it: a push
                    // of ANOTHER note moves lastSync past this note's `updated`. Deleting
                    // here would rm the edit and the drain would then discard its upsert.
                    // The local note wins and is RESURRECTED on purpose: the whole folder
                    // is re-uploaded, FORCED (the tombstone is newer than the local edit
                    // by design, so a conditional upload would be rejected), so every row
                    // loses its tombstone (re-pushing only the pending file would leave
                    // the other sections tombstoned → other devices would get an anchor
                    // without its sections). Not when EVERY pending upsert is stale AND
                    // the local note is not newer than the deletion (planAnchorTombstone
                    // → 'lost'): the server already rejected that version against a newer
                    // one, which is now deleted — LWW deletes it. A local `updated` newer
                    // than the deletion is an unjournaled edit (Cloud disabled, CLI): kept.
                    // (A tombstone's updated_at is the deletion time.)
                    const tombstoneAction = (0, syncState_1.planAnchorTombstone)(state, dir, localUpdatedMs, anchor.updatedAtMs);
                    // An edit of some section that crossed the deletion (written there
                    // after note.md's tombstone): the note comes back whole — what was
                    // deleted goes up again from here, what was edited there comes in with
                    // the next pull.
                    const crossed = await liveRowsAfter(notesDir, dir, group, anchor, dek, gen, fetchedForDir);
                    // Nothing journaled, but some file is not what the server knew (or
                    // nothing says it was): an edit made outside the app's view. It beats
                    // the deletion: the folder goes up again, whole, on top of its tombstones.
                    const dirBases = () => JSON.stringify(Object.entries(getState().bases).filter(([rel]) => rel.startsWith(`${dir}/`)));
                    const decidedOn = JSON.stringify(readLocalNoteFiles(localDirPath, dir)) + dirBases();
                    const dirState = (0, cloudSyncLogic_1.tombstonedDirState)(getState().bases, readLocalNoteFiles(localDirPath, dir));
                    // So does a version the server refused ('lost': its uploads stale) that is not
                    // what the server knew: whoever deleted the note never saw it — an edit beats a
                    // deletion, the note comes back in its place (as on GitHub), not as a copy.
                    if (crossed.length > 0 || (tombstoneAction !== 'keep' && dirState !== 'at-base')) {
                        if (await adoptTombstoneBases(notesDir, dir, group, dek, gen, fetchedForDir))
                            stateChanged = true;
                        uploadDirOverTombstones(notesDir, dir);
                        for (const e of crossed)
                            pullAgain.set(e.pathKey, e.relPath);
                        if (crossed.length > 0)
                            notifyStaleUpload(gen);
                        continue;
                    }
                    if (tombstoneAction === 'keep') {
                        requeueDirForUpload(notesDir, dir);
                        continue;
                    }
                    // Deleted there and nothing of it is only here — whatever the dates say
                    // (a clock ahead) — or a version the server already had ('lost' at its bases:
                    // whoever deleted the note had it in front).
                    // Under the note's lock, on what was decided on: another process of this
                    // computer that wrote it since keeps it (I3) — the next pull decides again.
                    const lock = (0, diskBases_1.takeNoteLock)(dir);
                    lockedState();
                    if (!lock || !basesFresh() || JSON.stringify(readLocalNoteFiles(localDirPath, dir)) + dirBases() !== decidedOn) {
                        lock?.release();
                        for (const e of group)
                            pullAgain.set(e.pathKey, e.relPath);
                        continue;
                    }
                    try {
                        // ('lost' only gets here with every file at its base: nothing to copy.)
                        fs_1.default.rmSync(localDirPath, { recursive: true, force: true });
                        deleted++;
                        filesDown++;
                        if (tombstoneAction === 'lost' && settleDirUploads(dir))
                            stateChanged = true;
                        if ((0, syncState_1.dropCloudBasesUnder)(getState(), dir)) {
                            stateChanged = true;
                            saveBases();
                        }
                    }
                    finally {
                        lock.release();
                    }
                    continue;
                }
                if (!anchor && !localExists) {
                    // Only section rows of a note this device doesn't have: fetch its
                    // anchor. Absent (never fully uploaded — the origin's journal will
                    // finish it) or deleted → nothing to write.
                    anchor = await fetchRemoteAnchor(dek, dir);
                    assertGeneration(gen);
                    if (!anchor || anchor.deleted)
                        continue;
                    fetchedForDir.push(anchor);
                }
                let changed = 0;
                if (localExists && (dirCtx !== null || (0, syncState_1.getCloudBase)(state, `${dir}/${noteFormat_1.NOTE_MD}`))) {
                    // THREE-WAY (the anchor has a known base — migration 0014): every
                    // remote row is decided against its file's base and the local file,
                    // not by the anchor's `updated:` (planThreeWayDir). Replaces both
                    // branches below for this folder: an offline edit of one section
                    // and a remote edit of others now MERGE (each side keeps what it
                    // changed) instead of the newer folder clobbering the other; a
                    // section both sides changed differently → the remote goes into the
                    // note and the local version into a copy holding only those sections.
                    const result = await reconcileDirThreeWay(notesDir, dir, group, anchor, dek, gen, { fetchedForDir, decryptFailures, errors }, dirCtx);
                    if (result === null) {
                        for (const e of [...group, ...fetchedForDir])
                            pullAgain.set(e.pathKey, e.relPath);
                        continue;
                    }
                    noteConflictCopy(result.copy);
                    if (result.conflictMergeTitle !== null) {
                        // Both versions of a conflicting section are in the note, between
                        // ⚠️ markers: tell the user where to look (sync card notice).
                        conflictMerges = (0, conflictCopy_1.appendConflictCopyNotice)(conflictMerges, result.conflictMergeTitle, new Date().toISOString());
                        conflictMergesMade++;
                    }
                    if (result.stateChanged)
                        stateChanged = true;
                    changed = result.changed;
                    if (changed === 0)
                        continue;
                }
                else if (anchor && (!localExists || (0, cloudSyncLogic_1.shouldApplyRemoteDir)(anchor.updatedAtMs, localUpdatedMs))) {
                    // Newer remote anchor (or a note new to this device): wholesale.
                    // Sections the anchor lists that are NOT in this batch and NOT on
                    // disk were uploaded earlier (below the watermark — e.g. they landed
                    // in a previous pull before their anchor existed remotely and were
                    // skipped). Fetch them BEFORE writing anything: an anchor on disk
                    // without its section files would make the editor recreate them
                    // empty and push those blanks over the real ones on the next save.
                    // Listed sections already on disk are not fetched (the renderer only
                    // uploads the sections that changed, so this would re-download
                    // unchanged ones on almost every applied edit): they are up to date,
                    // or their own newer row arrives with a higher seq (loose-section
                    // rule) — EXCEPT those with a pending upload (stale or not): the local
                    // folder lost (LWW), so their on-disk content is the losing edit and
                    // must be replaced by the server's. Accepted edge: a stale local
                    // section without a pending upload in a conflict where the local
                    // folder was strictly newer — LWW, as before.
                    const inGroup = new Set(group.map((e) => e.relPath));
                    const toFetch = (0, cloudSyncLogic_1.listAnchorSectionFiles)(anchor.content)
                        .map((f) => `${dir}/${f}`)
                        .filter((rel) => !inGroup.has(rel) &&
                        !(0, syncState_1.shouldPullSkipFile)(state, rel) &&
                        ((0, syncState_1.hasPendingUpsert)(state, rel) || !fs_1.default.existsSync(path_1.default.join(notesDir, rel))));
                    const localRead = localExists ? JSON.stringify(readLocalNoteFiles(localDirPath, dir)) : null;
                    const fetched = await fetchRemoteRows(dek, toFetch);
                    assertGeneration(gen);
                    fetchedForDir.push(...fetched.entries);
                    for (const key of fetched.undecryptable)
                        decryptFailures.add(key);
                    errors.push(...fetched.errors.map((e) => `${dir}: ${e}`));
                    // Written here during the request (the CLI of this computer, a save): decided
                    // on what is no longer there — nothing is written, the next pull decides again.
                    // (A folder new here needs no lock: nothing of another process is in it, and
                    // one that appears meanwhile fails the check below. A first pull of thousands.)
                    const lock = localRead === null ? { release: () => { } } : (0, diskBases_1.takeNoteLock)(dir);
                    lockedState();
                    const changedHere = () => {
                        const now = fs_1.default.existsSync(localAnchorPath) ? JSON.stringify(readLocalNoteFiles(localDirPath, dir)) : null;
                        return now !== localRead || ((0, syncState_1.getCloudBase)(getState(), `${dir}/${noteFormat_1.NOTE_MD}`)?.seq ?? -1) > (anchorSeq ?? Infinity);
                    };
                    const anchorSeq = anchor.seq;
                    if (!lock || !basesFresh() || changedHere()) {
                        lock?.release();
                        for (const e of [...group, ...fetchedForDir])
                            pullAgain.set(e.pathKey, e.relPath);
                        continue;
                    }
                    try {
                        // BEFORE anything is overwritten: a pending local edit that differs
                        // from the version about to be applied is kept as a conflict copy
                        // (LWW would otherwise drop it silently, here and everywhere). The
                        // server side = the remote anchor + every row of the group + the
                        // listed sections just fetched (pending ones included — see
                        // toFetch); tombstoned or absent → deleted. A failed copy throws →
                        // retry set, the folder is not touched in this pull.
                        if (localExists) {
                            const server = { [anchor.relPath]: anchor.content };
                            for (const e of [...group, ...fetched.entries]) {
                                if (!(0, cloudSyncLogic_1.isAnchorPath)(e.relPath))
                                    server[e.relPath] = e.deleted ? null : e.content;
                            }
                            noteConflictCopy(preserveConflictCopy(notesDir, dir, server));
                        }
                        // BEFORE the first write: every pending upload under the folder is
                        // the losing version — flag it stale and cancel its timer. If the
                        // apply fails halfway, a live section upsert would otherwise be
                        // drained with the losing content but the `updated` of the remote
                        // anchor just written (a tie the server accepts) and clobber the
                        // server's newer section; stale ops are skipped by the drain and
                        // the retry of this folder (pull retry set) resolves them.
                        for (const key of [...pushTimers.keys()]) {
                            if (!key.startsWith(`${dir}/`))
                                continue;
                            clearTimeout(pushTimers.get(key));
                            pushTimers.delete(key);
                        }
                        if ((0, syncState_1.journalMarkDirStale)(state, dir))
                            persistState();
                        fs_1.default.mkdirSync(localDirPath, { recursive: true });
                        fs_1.default.writeFileSync(localAnchorPath, anchor.content, 'utf-8');
                        changed++;
                        const cliHas = (0, diskBases_1.cliCloudPending)(account.getUserId() ?? null);
                        const unsent = new Map();
                        // Every row written (or found identical) becomes its file's base:
                        // the next pull of this folder goes three-way.
                        if (recordPulledBase(anchor))
                            stateChanged = true;
                        for (const entry of group) {
                            if ((0, cloudSyncLogic_1.isAnchorPath)(entry.relPath))
                                continue;
                            // Journal guard: don't resurrect a section whose remote delete is pending.
                            if ((0, syncState_1.shouldPullSkipFile)(state, entry.relPath))
                                continue;
                            if (applyRowKeepingUnsent(notesDir, entry, cliHas, unsent))
                                changed++;
                            if (recordPulledBase(entry))
                                stateChanged = true;
                        }
                        // Listed sections the server doesn't have yet stay as they are: their
                        // upload is still pending on the origin and will arrive later (higher
                        // seq) through the loose-section rule. A listed-but-tombstoned row is
                        // inconsistent — left alone too.
                        for (const entry of fetched.entries) {
                            if (entry.deleted)
                                continue;
                            if (applyRowKeepingUnsent(notesDir, entry, cliHas, unsent))
                                changed++;
                            if (recordPulledBase(entry))
                                stateChanged = true;
                        }
                        // Applied in full: the pending uploads flagged above are moot.
                        if (settleDirUploads(dir))
                            stateChanged = true;
                        // At once; of files this disk had none of (a first pull of thousands), now and then.
                        if (localRead !== null || Date.now() - basesSavedAt >= 250) {
                            saveBases();
                            basesSavedAt = Date.now();
                        }
                        uploadUnsent(unsent);
                    }
                    finally {
                        lock.release();
                    }
                }
                else {
                    // Anchor not applied (absent from this batch, or not newer) and the
                    // folder exists locally: sections apply ONE BY ONE. With a seq
                    // cursor, an anchor and its sections can land in different pulls
                    // (separate uploads); dropping the group here would lose the
                    // section content for good (shouldApplyRemoteSection).
                    //
                    // A remote section written over a file that still has a pending
                    // local upsert (a newer remote version whose anchor hasn't arrived)
                    // would drop that edit — settlePathUpload completes it below. Keep
                    // the local folder as a conflict copy first, judged ONLY on the files
                    // about to be overwritten (identical content = this device's own
                    // upload coming back → no copy). Throws → retry set, nothing written.
                    const lock = (0, diskBases_1.takeNoteLock)(dir);
                    lockedState();
                    if (!lock || !basesFresh()) {
                        lock?.release();
                        for (const e of group)
                            pullAgain.set(e.pathKey, e.relPath);
                        continue;
                    }
                    try {
                        const overwrites = group.filter((e) => !(0, cloudSyncLogic_1.isAnchorPath)(e.relPath) &&
                            !e.deleted &&
                            !(0, syncState_1.shouldPullSkipFile)(state, e.relPath) &&
                            (0, syncState_1.hasPendingUpsert)(state, e.relPath) &&
                            (0, cloudSyncLogic_1.shouldApplyRemoteSection)(e.updatedAtMs, localUpdatedMs));
                        if (localExists && overwrites.length > 0) {
                            const server = {};
                            for (const e of overwrites)
                                server[e.relPath] = e.content;
                            noteConflictCopy(preserveConflictCopy(notesDir, dir, server, new Set(Object.keys(server))));
                        }
                        const cliHas = (0, diskBases_1.cliCloudPending)(account.getUserId() ?? null);
                        const unsent = new Map();
                        for (const entry of group) {
                            if ((0, cloudSyncLogic_1.isAnchorPath)(entry.relPath))
                                continue;
                            if ((0, syncState_1.shouldPullSkipFile)(state, entry.relPath))
                                continue;
                            // A section tombstone must not remove an unpushed edit of that file
                            // (its updated_at is the deletion time, so the rule below would let
                            // it through): the pending upsert re-uploads it and wins, on purpose
                            // — FORCED when the tombstone is newer than the local version (a
                            // conditional upload would be rejected and the edit stranded).
                            if (entry.deleted && (0, syncState_1.hasPendingUpsert)(state, entry.relPath)) {
                                if ((0, cloudSyncLogic_1.shouldApplyRemoteSection)(entry.updatedAtMs, localUpdatedMs) &&
                                    (0, syncState_1.journalRecord)(state, entry.relPath, 'upsert', new Date().toISOString(), { force: true })) {
                                    stateChanged = true;
                                }
                                continue;
                            }
                            if (!(0, cloudSyncLogic_1.shouldApplyRemoteSection)(entry.updatedAtMs, localUpdatedMs))
                                continue;
                            if (applyRowKeepingUnsent(notesDir, entry, cliHas, unsent))
                                changed++;
                            // The disk now holds the server's version of this section (its base).
                            if (recordPulledBase(entry))
                                stateChanged = true;
                            if (!entry.deleted && settlePathUpload(entry.relPath))
                                stateChanged = true;
                        }
                        saveBases();
                        uploadUnsent(unsent);
                    }
                    finally {
                        lock.release();
                    }
                    // A remote anchor identical to the local one (typically this device's
                    // own upload coming back): its pending upload, if any, is satisfied,
                    // and it becomes the anchor's base (the folder goes three-way).
                    if (anchor && localAnchorContent === anchor.content) {
                        if (settlePathUpload(anchor.relPath))
                            stateChanged = true;
                        if (recordPulledBase(anchor))
                            stateChanged = true;
                    }
                    if (changed === 0)
                        continue; // local is newer, or already identical
                }
                filesDown += changed;
                updatedFiles.push(localDirPath);
                pulled++;
            }
            catch (err) {
                dirFailed = true;
                // Abort the pull: watermark stays put (an account switch persists nothing at all).
                if (err instanceof PullAbortError || err instanceof AccountSwitchedError)
                    throw err;
                errors.push(`${dir}: ${String(err)}`);
                // Retry the WHOLE folder next pull: every row of its group plus the
                // rows fetched for it (they sit below the watermark).
                for (const e of [...group, ...fetchedForDir])
                    applyFailures.set(e.pathKey, e.relPath);
            }
            finally {
                if (dirCtx)
                    (dirFailed ? bootstrapFailed : bootstrapDone).add(dir);
            }
        }
        // Counts only — titles/dirs never reach the console.
        if (conflictCopiesMade > 0) {
            console.log(`[CloudSync] ${conflictCopiesMade} local version(s) kept as conflict copies`);
        }
        if (conflictMergesMade > 0) {
            console.log(`[CloudSync] ${conflictMergesMade} note(s) merged with conflict markers`);
        }
        // No await from here to the watermark write: one check covers the rest.
        assertGeneration(gen);
        // Root metadata JSONs (groups.json…): three-way against the file's base, as
        // on GitHub (planCloudMetadataRow) — an edit here and one there are both kept,
        // an entry removed on one side stays removed; what the disk then holds that
        // the row lacks goes up over it. Planned and applied under the file's lock (I3).
        for (const entry of rootFiles) {
            try {
                if (entry.deleted)
                    continue; // metadata is never deleted by the app
                if (!isRootMetadata(entry.relPath))
                    continue;
                const rel = entry.relPath;
                const lock = (0, diskBases_1.takeNoteLock)(rel);
                if (!lock) {
                    pullAgain.set(entry.pathKey, rel); // another process of this computer is writing it
                    continue;
                }
                let onDisk;
                let push = false;
                try {
                    lockedState(); // the base as it is now
                    const metadataPath = path_1.default.join(notesDir, rel);
                    const localContent = fs_1.default.existsSync(metadataPath) ? fs_1.default.readFileSync(metadataPath, 'utf-8') : null;
                    const base = (0, syncState_1.getCloudBase)(state, rel) ?? null;
                    const own = localContent !== null && (0, cloudSyncLogic_1.ownEchoHashes)([{ relPath: rel, seq: entry.seq, content: entry.content, updatedAtMs: entry.updatedAtMs }], { [rel]: localContent }, sentUploads, unconfirmedVersions()).has(rel);
                    const decision = (0, githubMetadata_1.planCloudMetadataRow)(rel, localContent, entry, {
                        base,
                        baseContent: base ? readBaseContent(base.hash) : null,
                        // Never an "unsynced local edit" on the first pull (metadataPendingForPull).
                        pending: (0, cloudSyncLogic_1.metadataPendingForPull)((0, syncState_1.hasPendingUpsert)(state, rel), firstPull),
                        own,
                        // Read from the store's copy: a base without its text can't tell an edit here (I5).
                        restored: baseView()?.store.read().restored === true,
                        deferrals: prevRetry[entry.pathKey]?.attempts ?? 0,
                    });
                    if (decision.action === 'skip')
                        continue;
                    if (decision.action === 'defer') {
                        // Once the bases are rebuilt — at most METADATA_DEFER_PULLS pulls (its attempts in the retry set).
                        deferredRows.set(entry.pathKey, { relPath: rel, attempts: (prevRetry[entry.pathKey]?.attempts ?? 0) + 1 });
                        continue;
                    }
                    onDisk = localContent;
                    // Never inside the notes dir — it syncs.
                    const backupTo = (name, text) => {
                        backupDir ?? (backupDir = path_1.default.join(electron_1.app.getPath('userData'), 'cloud-metadata-backups', new Date().toISOString().replace(/:/g, '-')));
                        fs_1.default.mkdirSync(backupDir, { recursive: true });
                        fs_1.default.writeFileSync(path_1.default.join(backupDir, name), text, 'utf-8');
                        backedUp++;
                    };
                    // The local edit won a clash (or no base text to merge with): what the other device wrote stays recoverable.
                    if ('backupRemote' in decision && decision.backupRemote) {
                        backupTo(remoteBackupName(rel), entry.content);
                        if (decision.action === 'write' && !decision.backup && localContent !== null)
                            backupTo(rel, localContent);
                        console.warn(`[CloudSync] ${rel}: no base to merge with — both versions kept in ${backupDir}`);
                    }
                    if (decision.action === 'write') {
                        if (decision.backup && localContent !== null)
                            backupTo(rel, localContent);
                        (0, settingsFile_1.writeFileAtomicSync)(metadataPath, decision.content);
                        onDisk = decision.content;
                        hadMetadataChanges = true;
                        filesDown++;
                        if (decision.merged)
                            mergedMetadata++;
                    }
                    push = decision.push;
                    // The disk descends from this row now: its base (I1).
                    if (entry.seq !== null) {
                        storeBaseContent(rel, entry.content);
                        if ((0, syncState_1.setCloudBase)(state, rel, { seq: entry.seq, hash: (0, cloudSyncLogic_1.hashForBase)(rel, entry.content) }))
                            stateChanged = true;
                    }
                }
                finally {
                    lock.release();
                }
                if (push && onDisk !== null)
                    schedulePushUnguarded(rel, onDisk); // over the row just read
                else if (settlePathUpload(rel))
                    stateChanged = true;
            }
            catch (err) {
                errors.push(`${entry.relPath}: ${String(err)}`);
                applyFailures.set(entry.pathKey, entry.relPath);
            }
        }
        // A root metadata JSON another process changed here (the CLI without network,
        // an editor) goes up like a live catch-up: what differs from its base, over
        // that base; one the server does not have at all, as a new file.
        const deferred = new Set([...deferredRows.values()].map((r) => r.relPath));
        for (const rel of cloudSyncLogic_1.CLOUD_METADATA_FILENAMES) {
            // (Deferred: whether it differs from its base because of an edit here can't be told yet.)
            if (pushTimers.has(rel) || (0, syncState_1.hasPendingUpsert)(state, rel) || deferred.has(rel))
                continue;
            let content;
            try {
                content = fs_1.default.readFileSync(path_1.default.join(notesDir, rel), 'utf-8');
            }
            catch {
                continue;
            }
            const base = (0, syncState_1.getCloudBase)(state, rel);
            if (base ? (0, cloudSyncLogic_1.hashForBase)(rel, content) !== base.hash : absentRoot.has(rel))
                schedulePushUnguarded(rel, content);
        }
        if (backedUp > 0 || mergedMetadata > 0) {
            console.log(`[CloudSync] metadata: ${backedUp} file(s) backed up, ${mergedMetadata} merged`);
        }
        // Deletions refused there (stale) are decided by every pull, never left
        // behind (remoteEditBeatsDelete): the file back here, or its note gone
        // (deleted there meanwhile, applied) → done; else it is read now: deleted
        // there since → done; alive → asked for again (the next pull brings it).
        if (await settleStaleDeletes(notesDir, dek, gen))
            stateChanged = true;
        // Settled uploads first: a crash before the watermark write only re-applies.
        if (stateChanged)
            persistState();
        stateChanged = false;
        const failures = { apply: applyFailures, decrypt: decryptFailures };
        // Rows asked for while this pull ran (requestRows) were not in its batch.
        const requested = Object.entries((0, cloudSyncLogic_1.parsePullRetry)((cloudSettings ?? s).pullRetry)).filter(([k]) => !prevRetry[k]);
        const again = [...pullAgain].map(([k, relPath]) => [k, { relPath, attempts: 0 }]);
        const pullRetry = { ...Object.fromEntries(requested), ...Object.fromEntries(again), ...Object.fromEntries(deferredRows), ...(0, cloudSyncLogic_1.nextPullRetry)(prevRetry, failures) };
        const dropped = (0, cloudSyncLogic_1.countDroppedRetries)(failures, pullRetry);
        if (dropped > 0)
            console.warn(`[CloudSync] gave up retrying ${dropped} remote row(s) after repeated failures`);
        patchSettings({
            lastSync: new Date().toISOString(),
            // Max seq of the MAIN fetch. Rows that failed to apply/decrypt are kept
            // alive by the retry set below (same write), not by holding the
            // watermark; unsafe-path rows are permanent and simply left behind. The
            // legacy updated_at cursor goes away.
            pullSeq: (0, cloudSyncLogic_1.nextPullSeq)(s.pullSeq, mainRows),
            pullCursor: undefined,
            pullRetry: Object.keys(pullRetry).length > 0 ? pullRetry : undefined,
            // Bootstrap done (or never needed: a first sync / a device with bases).
            basesBootstrapped: true,
            // A folder that failed its bootstrap reconcile keeps the context for its retry.
            basesBootstrapPending: (0, cloudSyncLogic_1.nextBootstrapPending)(pendingBootstrap, {
                started: bootstrapCtx
                    ? { seenSeq: bootstrapCtx.seenSeq, lastSyncMs: bootstrapCtx.lastSyncMs, retryKeys: [...bootstrapCtx.retryKeys] }
                    : null,
                failed: bootstrapFailed,
                done: bootstrapDone,
            }) ?? undefined,
        });
        if (bootstrap) {
            if (bootstrapFailed.size === 0 && baseView()?.store.read().restored)
                saveBases((st) => delete st.restored);
            lostBasesRebuilt = true;
            console.log('[CloudSync] bases bootstrap pull done');
        }
        // Base contents no base references any more (replaced, dropped).
        pruneBaseContents();
        // Errors stay visible (a later successful push clears syncError, but the
        // status still reports a non-empty retry set — see getCloudSyncStatus).
        syncError = errors.length > 0
            ? `Some remote changes could not be applied (${errors.length}): ${errors[0]}`
            : undefined;
        // 'ok' even with apply errors: otherwise pushes would stay gated forever
        // (the retry set covers what failed).
        const wasNotOk = initialPullStatus !== 'ok';
        if (wasNotOk) {
            setInitialPullStatus('ok');
            flushPendingLocalChanges(notesDir, previousLastSync);
        }
    }
    catch (err) {
        if (err instanceof AccountSwitchedError) {
            // Started under the previous account: nothing is persisted and the new
            // account's status (reset to 'pending') is left alone.
            errors.push(err.message);
            syncHistory.record(filesDown, false);
            return { pulled, deleted, errors, updatedFiles, hadDeletions: deleted > 0, hadMetadataChanges };
        }
        // Signed out ≠ offline ≠ keychain locked: a session that merely can't
        // reach the server must never read as "sign in".
        const msg = (0, cloudAccessErrors_1.cloudAccessErrorMessage)(err, {
            notSignedIn: NOT_SIGNED_IN_ERROR,
            unreachable: cloudAccessErrors_1.CLOUD_UNREACHABLE_ERROR,
            locked: cloudAccessErrors_1.CLOUD_SESSION_LOCKED_ERROR,
        }) ?? (err instanceof Error ? err.message : String(err));
        syncError = msg;
        errors.push(msg);
        if (initialPullStatus === 'pending')
            setInitialPullStatus('failed');
    }
    // Uploads settled before an abort were reconciled on disk all the same.
    if (stateChanged)
        persistState();
    // Uploads (incl. the catch-up queued above) are counted as they land, by
    // trackActivity; this entry is the download side of the pull.
    syncHistory.record(filesDown, errors.length === 0);
    return {
        pulled,
        deleted,
        errors,
        updatedFiles,
        hadDeletions: deleted > 0,
        hadMetadataChanges,
    };
}
/**
 * Called when the initial pull transitions to 'ok'. Re-queues pushes for any
 * note whose anchor is newer than the previous lastSync (edits made while the
 * gate was closed / while Cloud was disabled) — same on-disk detection as
 * githubSync. On the very first sync (no previous lastSync) this uploads the
 * ENTIRE local corpus (root metadata files: the pull's own catch-up). Note rows are
 * conditional: a local copy older than the server's version (or than its
 * tombstone) is rejected as stale instead of overwriting it. A file with a
 * known base (SyncState.bases) is queued only when its content differs from
 * that base, whatever the folder's `updated` says (filesNeedingCatchUp).
 */
function flushPendingLocalChanges(notesDir, previousLastSync) {
    const lastSyncMs = previousLastSync ? Date.parse(previousLastSync) : null;
    const bases = getState().bases;
    // A file kept over a deletion goes up from here only if no journal (this
    // app's, or the CLI's) still has its upload: the journal was lost.
    let cliHas = null;
    const journaled = (rel) => {
        if (getState().ops[rel]?.op === 'upsert')
            return true;
        cliHas ?? (cliHas = (0, diskBases_1.cliCloudPending)(account.getUserId() ?? null));
        return cliHas.has(rel);
    };
    for (const dir of (0, noteFormat_1.listNoteDirs)(notesDir)) {
        const dirPath = path_1.default.join(notesDir, dir);
        try {
            const anchor = fs_1.default.readFileSync(path_1.default.join(dirPath, noteFormat_1.NOTE_MD), 'utf-8');
            if ((0, localOnlyNotes_1.isLocalOnlyNoteMd)(anchor))
                continue; // never goes up (localOnlyNotes.ts)
            const updatedMs = (0, cloudSyncLogic_1.parseUpdatedTimestamp)((0, cloudSyncLogic_1.extractUpdatedTimestamp)(anchor));
            // Historical folder gate, for files without a known base.
            const dirGate = updatedMs !== null && (lastSyncMs === null || updatedMs > lastSyncMs);
            const files = [];
            for (const f of fs_1.default.readdirSync(dirPath)) {
                if (!f.endsWith('.md'))
                    continue;
                try {
                    files.push({ relPath: `${dir}/${f}`, content: fs_1.default.readFileSync(path_1.default.join(dirPath, f), 'utf-8') });
                }
                catch { /* unreadable file — skip */ }
            }
            // Files with a known base go up only when they differ from it: re-queuing
            // the whole folder used to upload untouched sections over newer remote
            // versions (filesNeedingCatchUp).
            const queue = new Set((0, cloudSyncLogic_1.filesNeedingCatchUp)(files, bases, dirGate, journaled));
            for (const f of files) {
                if (queue.has(f.relPath))
                    schedulePushUnguarded(f.relPath, f.content);
            }
        }
        catch { /* unreadable dir — skip */ }
    }
    // (Root metadata JSONs: the pull uploads what differs from their bases, or
    // what the server lacks — see its catch-up after the metadata rows.)
}
/**
 * Live catch-up (see liveCatchUpLogic.ts): the files of note folder `dir` that
 * another process changed on disk (`changed`, notes-dir-relative) and that the
 * server may lack — a file with a base only when it differs from it. The
 * caller uploads them with the GUARDED schedulePush (journal, push gate,
 * conditional upload): nothing here bypasses it. 'retry' while a pull runs
 * (the files it writes look external to the watcher and get their bases when
 * it lands); 'skip' when Cloud is off, the origin choice is pending, or the
 * note is gone / local-only.
 */
function planLiveCatchUp(notesDir, dir, changed) {
    const s = cloudSettings ?? loadCloudSyncSettings();
    if (!s.enabled || !(0, cloudConfig_1.isCloudConfigured)())
        return { kind: 'skip' };
    if (pullsInFlight > 0)
        return { kind: 'retry' };
    // Bases of another account must not decide anything (schedulePush resets too).
    ensureStateOwner();
    if (cloudOriginBlocked())
        return { kind: 'skip' };
    const dirPath = path_1.default.join(notesDir, dir);
    let anchor;
    try {
        anchor = fs_1.default.readFileSync(path_1.default.join(dirPath, noteFormat_1.NOTE_MD), 'utf-8');
    }
    catch {
        return { kind: 'skip' }; // not a note folder (any more)
    }
    if ((0, localOnlyNotes_1.isLocalOnlyNoteMd)(anchor))
        return { kind: 'skip' }; // never goes up (localOnlyNotes.ts)
    const files = [];
    for (const relPath of changed) {
        if (!relPath.startsWith(`${dir}/`))
            continue;
        try {
            files.push({ relPath, content: fs_1.default.readFileSync(path_1.default.join(notesDir, relPath), 'utf-8') });
        }
        catch { /* deleted since, or unreadable — nothing to upload */ }
    }
    const bases = getState().bases;
    const picked = new Set((0, liveCatchUpLogic_1.selectLiveCatchUpFiles)(files, changed, (relPath, content) => {
        const base = bases[relPath];
        return base ? (0, cloudSyncLogic_1.hashForBase)(relPath, content) === base.hash : null;
    }));
    // A command of the CLI has them on their way right now: after it.
    const sending = (0, diskBases_1.cliSending)(dir);
    if ([...picked].some((relPath) => sending.has(relPath.slice(dir.length + 1))))
        return { kind: 'retry' };
    return { kind: 'push', files: files.filter((f) => picked.has(f.relPath)) };
}
/**
 * Re-uploads EVERY '.md' of a local note folder (debounced + journaled, like
 * flushPendingLocalChanges) — used when the pull keeps a note whose anchor
 * arrived as a tombstone because a local edit of it is still pending. The
 * uploads are FORCED (plain upsert, no version check): the tombstone is newer
 * than the local edit by design, and a conditional upload would be rejected —
 * the resurrection would silently fail. Files with a live debounce timer are
 * left to it (same content source: disk), but their op is flagged forced.
 */
function requeueDirForUpload(notesDir, dir) {
    const dirPath = path_1.default.join(notesDir, dir);
    let files;
    try {
        files = fs_1.default.readdirSync(dirPath);
    }
    catch {
        return; // unreadable dir — its pending upserts still stand in the journal
    }
    const now = new Date().toISOString();
    for (const f of files) {
        if (!f.endsWith('.md'))
            continue;
        const relPath = `${dir}/${f}`;
        if (pushTimers.has(relPath)) {
            if ((0, syncState_1.journalRecord)(getState(), relPath, 'upsert', now, { force: true }))
                persistState();
            continue;
        }
        try {
            schedulePushUnguarded(relPath, fs_1.default.readFileSync(path_1.default.join(dirPath, f), 'utf-8'), undefined, undefined, {
                force: true,
            });
        }
        catch { /* unreadable file — skip */ }
    }
}
// The CLI's leftovers this app took over — or found on the server already — in this
// session: relPath → that text.
const cliLeftoversTaken = new Map();
/**
 * Journals as uploads of this app what a command of the CLI of this computer
 * could not upload to Cloud (cliCloud.pendingUpserts of this account: cut off
 * by the network, killed) — see cliLeftoversToTakeOver. The drain sends them
 * like the app's own: conditioned to the shared base, resolved by the pull if
 * the server moved. A note.md whose base hash says nothing changed may still
 * differ in its `updated` stamps (the hash leaves them out), and the ones the
 * command wrote would otherwise never go up: its row says whether it does —
 * read once per text and session, never uploaded when it already holds that
 * very text (the CLI's journal may list it for good: an agent that is done runs
 * no command any more, and every start of the app would put up one version
 * more). Not known now (offline) → the next cycle. Returns whether the journal
 * changed.
 */
async function takeOverCliLeftovers(notesDir) {
    const pending = (0, diskBases_1.cliCloudPending)(account.getUserId() ?? null);
    if (pending.size === 0)
        return false;
    const state = getState();
    const picked = (0, liveCatchUpLogic_1.cliLeftoversToTakeOver)(pending, {
        sending: (dir) => (0, diskBases_1.cliSending)(dir).size > 0,
        skip: (relPath, dir) => state.ops[relPath] !== undefined || state.ops[dir] !== undefined || pushTimers.has(relPath) || (0, localOnlyNotes_1.isLocalOnlySyncPath)(notesDir, relPath),
        read: (relPath) => {
            try {
                return fs_1.default.readFileSync(path_1.default.join(notesDir, relPath), 'utf-8');
            }
            catch {
                return null;
            }
        },
        matchesBase: (relPath, content) => {
            if ((0, cloudSyncLogic_1.isAnchorPath)(relPath))
                return false;
            const base = state.bases[relPath];
            return base ? (0, cloudSyncLogic_1.hashForBase)(relPath, content) === base.hash : null;
        },
        taken: cliLeftoversTaken,
    });
    const gen = stateGeneration;
    const dek = cloudKeys.getDek();
    let changed = false;
    let taken = 0;
    for (const f of picked) {
        const base = state.bases[f.relPath];
        if ((0, cloudSyncLogic_1.isAnchorPath)(f.relPath) && base && (0, cloudSyncLogic_1.hashForBase)(f.relPath, f.content) === base.hash) {
            if (!dek)
                continue;
            let there;
            try {
                there = await readLiveRow(dek, await (0, cloudCrypto_1.derivePathKeyHmac)(dek, f.relPath));
            }
            catch {
                continue; // can't be told now: the next cycle
            }
            if (gen !== stateGeneration)
                return changed;
            if (there?.content === f.content) {
                cliLeftoversTaken.set(f.relPath, f.content); // up already: nothing to send
                continue;
            }
        }
        cliLeftoversTaken.set(f.relPath, f.content);
        taken++;
        if ((0, syncState_1.journalRecord)(state, f.relPath, 'upsert', new Date().toISOString()))
            changed = true;
    }
    if (taken > 0)
        console.log(`[CloudSync] uploading ${taken} file(s) a noteflow command could not upload`);
    return changed;
}
// ── Journal retry (durability for failed remote mutations) ───────────────────
/**
 * Drains the journal of pending remote mutations (offline edits, failed
 * tombstones, pushes deferred while the keys were locked). Same contract as
 * githubSync.retrySyncJournal: upserts re-read the CURRENT disk content,
 * deletes always re-run, nothing is dropped on failure, lastSync is NOT
 * bumped. Upserts flagged `stale` are skipped (the server holds a newer
 * version — re-sending would be rejected again; the pull resolves them) and
 * `force` ones are uploaded unconditionally. Runs AFTER the pull in the sync
 * cycle (main.ts). Skips silently while the keys are locked or (for writes)
 * while an RLS 403 said the subscription lapsed and the local entitlement
 * agrees.
 */
async function retrySyncJournal(notesDir) {
    const s = cloudSettings ?? loadCloudSyncSettings();
    if (!s.enabled || !(0, cloudConfig_1.isCloudConfigured)())
        return;
    ensureStateOwner();
    // Re-evaluated (not cached), like the pull: the journal never drains into an
    // account the notes dir does not belong to.
    if (refreshCloudOriginGate() !== 'clear' || ownerMismatch())
        return;
    if (initialPullStatus !== 'ok')
        return;
    if (retryInFlight)
        return;
    if (!cloudKeys.getDek())
        return; // locked — ops stay journaled until unlock
    // What a command of the CLI could not upload goes with this drain (takeOverCliLeftovers).
    // (Under retryInFlight: it may read a row first.)
    retryInFlight = true;
    let took = false;
    try {
        took = await takeOverCliLeftovers(notesDir);
    }
    finally {
        retryInFlight = false;
    }
    if (took)
        persistState();
    const state = getState();
    const entries = Object.entries(state.ops).sort((a, b) => a[1].queuedAt.localeCompare(b[1].queuedAt));
    if (entries.length === 0)
        return;
    // Entitlement pause: a previous RLS 403 + no local cloud entitlement means
    // every write would 403 again — skip this tick instead of retry-looping.
    // (Physical deletes WOULD be allowed by RLS, but deleteRowAt prefers
    // tombstones when entitled; keeping the whole drain paused is simpler and
    // the ops are not lost.) The pull that ran before this drain cleared
    // syncError, so put the subscription error back: with changes still waiting
    // to go up, the status (and a manual "Sync now") must not read as all good.
    if (entitlementBlocked && !account.getAccountStatus().entitlements.cloud) {
        syncError = SUBSCRIPTION_ERROR;
        return;
    }
    // An account switch mid-drain stops it: the remaining ops belonged to the
    // previous account and its journal is gone.
    const gen = stateGeneration;
    retryInFlight = true;
    try {
        for (const [key, entry] of entries) {
            if (gen !== stateGeneration)
                break;
            if (state.ops[key] !== entry)
                continue; // completed or replaced meanwhile
            if (entry.op === 'upsert' && pushTimers.has(key))
                continue; // live timer will handle it
            const action = (0, syncState_1.resolveRetryAction)(entry.op, fs_1.default.existsSync(path_1.default.join(notesDir, key)));
            if (action === 'discard') {
                if ((0, syncState_1.journalComplete)(state, key, entry.op))
                    persistState();
                continue;
            }
            if (entry.stale)
                continue; // resolved by the pull
            // Sections of a note just encrypted: after its note.md (see scheduleDelete).
            if (entry.op === 'delete' && (0, syncState_1.sectionDeleteWaitsForAnchor)(state, key) && isEncryptedOnDisk(key))
                continue;
            pendingMutations++;
            try {
                if (action === 'upsert') {
                    const content = fs_1.default.readFileSync(path_1.default.join(notesDir, key), 'utf-8');
                    const outcome = await pushSingleFile(key, content, entry.force === true);
                    if (gen !== stateGeneration)
                        break;
                    // Race guard (see githubSync): a fresh debounce timer armed while this
                    // retry was in flight owns the entry now — leave it alive.
                    if (pushTimers.has(key))
                        continue;
                    if (outcome === 'stale') {
                        if ((0, syncState_1.journalMarkStale)(state, key))
                            persistState();
                        continue;
                    }
                    if (outcome === 'superseded' || outcome === 'held')
                        continue; // edited during the drain (or held): the next one
                }
                else if (action === 'delete') {
                    const outcome = await removeRemoteNoteFile(key, gen, entry.disk);
                    if (gen !== stateGeneration)
                        break;
                    if (outcome === 'changed') {
                        await remoteEditBeatsDelete(key, gen);
                        continue;
                    }
                }
                else {
                    const outcome = await deleteRemoteDirNow(key, entry.disk);
                    if (gen !== stateGeneration)
                        break;
                    settleDeleteDir(key, outcome, gen);
                }
                if (gen !== stateGeneration)
                    break;
                if ((0, syncState_1.journalComplete)(state, key, entry.op))
                    persistState();
                if (action === 'upsert')
                    await deletePlainSections(key);
                if (gen !== stateGeneration)
                    break;
                syncError = undefined;
            }
            catch (err) {
                if (gen !== stateGeneration)
                    break;
                (0, syncState_1.journalFail)(state, key, entry.op);
                persistState();
                // UI-facing (never logged): the path helps the user find the note.
                syncError = `Cloud sync retry (${entry.op} ${key}) failed: ${String(err)}`;
                console.error(`[CloudSync] journal retry failed (${entry.op}):`, redactError(err));
            }
            finally {
                pendingMutations--;
            }
        }
    }
    finally {
        retryInFlight = false;
    }
}
