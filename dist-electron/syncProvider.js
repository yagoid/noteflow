"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.cloudProvider = exports.githubProvider = void 0;
exports.getActiveSyncProvider = getActiveSyncProvider;
exports.getActiveSyncStatus = getActiveSyncStatus;
const electron_1 = require("electron");
const githubSync = __importStar(require("./githubSync"));
const cloudSync = __importStar(require("./cloudSync"));
const githubAutoPull_1 = require("./githubAutoPull");
const originChoiceKey_1 = require("./originChoiceKey");
exports.githubProvider = {
    id: 'github',
    isConnected: () => githubSync.getSyncStatus().connected,
    schedulePush: (relPath, content, onStart, onComplete) => githubSync.schedulePush(relPath, content, onStart, onComplete),
    pushPathsNow: (notesDir, relPaths) => githubSync.pushPathsNow(notesDir, relPaths),
    scheduleDelete: (relPath, contents) => githubSync.scheduleDelete(relPath, contents),
    scheduleDeleteDir: (dir, contents) => githubSync.scheduleDeleteDir(dir, contents),
    pullNotes: (notesDir) => githubSync.pullNotes(notesDir),
    retrySyncJournal: (notesDir) => githubSync.retrySyncJournal(notesDir),
    hasPendingRemoteMutations: () => githubSync.hasPendingRemoteMutations(),
    planLiveCatchUp: (notesDir, dir, changed) => githubSync.planLiveCatchUp(notesDir, dir, changed),
};
exports.cloudProvider = {
    id: 'cloud',
    // "Connected" = enabled + a signed-in account. The key session may still be
    // locked — pushes gate themselves internally and stay journaled until unlock.
    isConnected: () => {
        const s = cloudSync.getCloudSyncStatus();
        return s.enabled && s.configured && s.signedIn;
    },
    schedulePush: (relPath, content, onStart, onComplete) => cloudSync.schedulePush(relPath, content, onStart, onComplete),
    pushPathsNow: (notesDir, relPaths) => cloudSync.pushPathsNow(notesDir, relPaths),
    scheduleDelete: (relPath, contents) => cloudSync.scheduleDelete(relPath, contents),
    scheduleDeleteDir: (dir, contents) => cloudSync.scheduleDeleteDir(dir, contents),
    pullNotes: (notesDir) => cloudSync.pullNotes(notesDir),
    retrySyncJournal: (notesDir) => cloudSync.retrySyncJournal(notesDir),
    hasPendingRemoteMutations: () => cloudSync.hasPendingRemoteMutations(),
    planLiveCatchUp: (notesDir, dir, changed) => cloudSync.planLiveCatchUp(notesDir, dir, changed),
};
/** The live backend: Cloud when enabled (priority), GitHub otherwise. */
function getActiveSyncProvider() {
    return cloudSync.isCloudSyncEnabled() ? exports.cloudProvider : exports.githubProvider;
}
/** `pendingUploads` is owned by main.ts (its in-flight sets), so the caller passes it in. */
function getActiveSyncStatus(pendingUploads) {
    if (cloudSync.isCloudSyncEnabled()) {
        const c = cloudSync.getCloudSyncStatus();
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
        };
    }
    const g = githubSync.getSyncStatus();
    if (g.connected) {
        return {
            backend: 'github',
            active: true,
            lastSync: g.lastSync,
            error: g.error,
            initialPullStatus: g.initialPullStatus,
            pendingUploads,
            pendingChanges: githubSync.getPendingChangeCount(),
            autoSyncIntervalMs: (0, githubAutoPull_1.githubAutoSyncDelayMs)(electron_1.BrowserWindow.getFocusedWindow() !== null),
            history: githubSync.getSyncHistory(),
            filesToday: githubSync.getSyncFilesToday(),
            conflictCopies: g.conflictCopies,
            unencryptedCopies: g.unencryptedCopies,
            conflictMerges: g.conflictMerges,
            ...(g.originChoice ? { originChoice: githubOriginLabels(g.originChoice) } : {}),
            github: { owner: g.owner, repo: g.repo },
        };
    }
    return { backend: 'none', active: false, initialPullStatus: 'pending', pendingUploads, pendingChanges: 0 };
}
/** GitHub: 'owner/repo' on both sides; a stale origin names the Cloud account the notes came from. */
function githubOriginLabels(choice) {
    return {
        previous: choice.stale ? choice.staleFrom?.email ?? '' : `${choice.previous.owner}/${choice.previous.repo}`,
        next: `${choice.next.owner}/${choice.next.repo}`,
        key: (0, originChoiceKey_1.githubOriginChoiceKey)(choice),
        ...(choice.stale ? { stale: true } : {}),
    };
}
/** Cloud: account emails ('' = unknown); a stale origin names the GitHub repo the notes came from. */
function cloudOriginLabels(choice) {
    const previous = choice.stale
        ? choice.staleFrom ? `${choice.staleFrom.owner}/${choice.staleFrom.repo}` : ''
        : choice.previous.email ?? '';
    return {
        previous,
        next: choice.next.email ?? '',
        key: (0, originChoiceKey_1.cloudOriginChoiceKey)(choice),
        ...(choice.stale ? { stale: true } : {}),
        ...(choice.githubConnected ? { disconnectsGithub: true } : {}),
    };
}
