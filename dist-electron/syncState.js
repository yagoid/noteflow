"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.emptySyncState = emptySyncState;
exports.parseSyncState = parseSyncState;
exports.serializeSyncState = serializeSyncState;
exports.journalRecord = journalRecord;
exports.journalRecordIfAbsent = journalRecordIfAbsent;
exports.journalMarkStale = journalMarkStale;
exports.journalMarkDirStale = journalMarkDirStale;
exports.journalMarkDirConflictCopied = journalMarkDirConflictCopied;
exports.conflictCopyCandidates = conflictCopyCandidates;
exports.planAnchorTombstone = planAnchorTombstone;
exports.journalComplete = journalComplete;
exports.journalDropDeletes = journalDropDeletes;
exports.hasCachedShaUnder = hasCachedShaUnder;
exports.journalFail = journalFail;
exports.resolveRetryAction = resolveRetryAction;
exports.countPendingChanges = countPendingChanges;
exports.shouldPullSkipDir = shouldPullSkipDir;
exports.shouldPullSkipFile = shouldPullSkipFile;
exports.shouldDeletionRuleSkipDir = shouldDeletionRuleSkipDir;
exports.hasPendingUpsert = hasPendingUpsert;
exports.shouldRunDeletionRule = shouldRunDeletionRule;
exports.getCloudBase = getCloudBase;
exports.setCloudBase = setCloudBase;
exports.dropCloudBasesUnder = dropCloudBasesUnder;
exports.journalMarkConflictCopied = journalMarkConflictCopied;
exports.getCachedSha = getCachedSha;
exports.setCachedSha = setCachedSha;
exports.planRemoteDirDelete = planRemoteDirDelete;
exports.shouldRefreshSections = shouldRefreshSections;
exports.planSectionRefresh = planSectionRefresh;
exports.planEmptyFileRepair = planEmptyFileRepair;
exports.shouldHoldBackEmptyUpload = shouldHoldBackEmptyUpload;
exports.pruneShas = pruneShas;
exports.isGitHubEmptyRepoError = isGitHubEmptyRepoError;
exports.isNoteFilePath = isNoteFilePath;
exports.isUnknownBaseConflict = isUnknownBaseConflict;
exports.isThreeWayConflict = isThreeWayConflict;
exports.planConditionalUpsert = planConditionalUpsert;
exports.planConditionalDelete = planConditionalDelete;
exports.remoteDirChangesSinceBase = remoteDirChangesSinceBase;
exports.localDirIsAtBase = localDirIsAtBase;
exports.hasStaleOpUnder = hasStaleOpUnder;
exports.planGithubDirConflict = planGithubDirConflict;
exports.sectionDeleteWaitsForAnchor = sectionDeleteWaitsForAnchor;
exports.journalCompleteDir = journalCompleteDir;
exports.journalClearStale = journalClearStale;
exports.dropCachedShasUnder = dropCachedShasUnder;
// Pure state logic for GitHub sync durability: a persistent journal of pending
// remote mutations (so pushes/deletes that fail are retried instead of lost) and
// a cache of already-reconciled blob SHAs (so pullNotes can skip unchanged note
// dirs / metadata files without a per-file GET, and the BASE of the conditional
// push's three-way check — see "GitHub conditional push" below). Lives in electron/ but imports
// nothing from Electron — githubSync.ts injects the file IO — following the same
// pure-module pattern as electron/entitlements.ts. Persisted by githubSync.ts as
// `sync-state.json` in userData (LOCAL device state — never in the notes dir, it
// must not sync). Covered by tests/electron/syncState.test.ts.
const githubContents_1 = require("./githubContents");
const agentTasks_1 = require("./agentTasks");
const OP_TYPES = ['upsert', 'delete', 'deleteDir'];
function emptySyncState() {
    return { version: 1, ops: {}, shas: {}, bases: {} };
}
/**
 * Tolerant deserialization: a missing, corrupt or wrong-shaped file degrades to
 * an empty state (sync must never be blocked by local state damage). Unknown or
 * malformed entries are dropped individually.
 */
function parseSyncState(raw) {
    const state = emptySyncState();
    if (!raw)
        return state;
    let data;
    try {
        data = JSON.parse(raw);
    }
    catch {
        return state;
    }
    if (typeof data !== 'object' || data === null)
        return state;
    const obj = data;
    if (typeof obj.ops === 'object' && obj.ops !== null) {
        for (const [key, value] of Object.entries(obj.ops)) {
            if (typeof value !== 'object' || value === null)
                continue;
            const entry = value;
            if (!OP_TYPES.includes(entry.op))
                continue;
            const op = {
                op: entry.op,
                queuedAt: typeof entry.queuedAt === 'string' ? entry.queuedAt : new Date(0).toISOString(),
                attempts: typeof entry.attempts === 'number' && Number.isFinite(entry.attempts) ? entry.attempts : 0,
            };
            // Op flags: kept only in their exact `true` form. `stale` exists on
            // upserts (both backends) and on GitHub's section deletes.
            if ((op.op === 'upsert' || op.op === 'delete') && entry.stale === true)
                op.stale = true;
            if (op.op === 'upsert' && entry.force === true)
                op.force = true;
            if (op.op === 'upsert' && entry.conflictCopied === true)
                op.conflictCopied = true;
            if (op.op === 'delete' && typeof entry.recovered === 'string')
                op.recovered = entry.recovered;
            if (op.op !== 'upsert' && typeof entry.disk === 'object' && entry.disk !== null && !Array.isArray(entry.disk)) {
                const disk = Object.entries(entry.disk).filter((e) => typeof e[1] === 'string');
                if (disk.length > 0)
                    op.disk = Object.fromEntries(disk);
            }
            state.ops[key] = op;
        }
    }
    if (typeof obj.shas === 'object' && obj.shas !== null) {
        for (const [key, value] of Object.entries(obj.shas)) {
            if (typeof value === 'string')
                state.shas[key] = value;
        }
    }
    if (typeof obj.bases === 'object' && obj.bases !== null && !Array.isArray(obj.bases)) {
        for (const [key, value] of Object.entries(obj.bases)) {
            if (typeof value !== 'object' || value === null)
                continue;
            const { seq, hash } = value;
            if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0 || typeof hash !== 'string')
                continue;
            state.bases[key] = { seq, hash };
        }
    }
    if (obj.emptyFileRepairDone === true)
        state.emptyFileRepairDone = true;
    const remote = obj.githubRemote;
    if (typeof remote === 'object' && remote !== null && !Array.isArray(remote)) {
        const { owner, repo, repoId } = remote;
        if (typeof owner === 'string' && owner && typeof repo === 'string' && repo) {
            state.githubRemote = {
                ...(typeof repoId === 'number' && Number.isFinite(repoId) ? { repoId } : {}),
                owner,
                repo,
            };
        }
    }
    return state;
}
/** `shared`: the bases are a copy of the shared store's (baseStore.ts): nothing new in them. */
function serializeSyncState(state, shared = false) {
    // `bases` is Cloud-only: omitted while empty, so GitHub's sync-state.json keeps its shape.
    const bases = state.bases ?? {};
    return JSON.stringify({
        version: 1,
        ops: state.ops,
        shas: state.shas,
        ...(Object.keys(bases).length > 0 ? { bases } : {}),
        ...(state.emptyFileRepairDone === true ? { emptyFileRepairDone: true } : {}),
        ...(state.githubRemote ? { githubRemote: state.githubRemote } : {}),
        ...(shared ? { sharedBases: true } : {}),
    });
}
// ── Journal transitions ───────────────────────────────────────────────────────
// All mutators return true when the state actually changed (caller persists only then).
/**
 * Records a pending remote mutation. Re-recording the SAME op for a key keeps
 * queuedAt/attempts (e.g. a debounce timer being re-armed while typing); for an
 * upsert it also clears `stale` (a new local edit — its upload deserves a new
 * conditional attempt) and `conflictCopied` (the new content was never copied)
 * and adds `force` when asked, but never drops an
 * existing `force`. A DIFFERENT op replaces the entry (e.g. a delete
 * supersedes a pending upsert of the same file). Recording a 'deleteDir' also
 * drops every file-level op under '<dir>/' — those files are going away with
 * the dir, and keeping their upserts would both block the pull deletion rule
 * and make the retry re-push files of a deleted note.
 */
function journalRecord(state, key, op, nowIso, opts) {
    let changed = false;
    if (op === 'deleteDir') {
        const prefix = `${key}/`;
        for (const k of Object.keys(state.ops)) {
            if (k.startsWith(prefix)) {
                delete state.ops[k];
                changed = true;
            }
        }
    }
    const force = op === 'upsert' && opts?.force === true;
    const disk = op !== 'upsert' && opts?.disk && Object.keys(opts.disk).length > 0 ? opts.disk : undefined;
    const existing = state.ops[key];
    if (existing && existing.op === op) {
        if (disk && JSON.stringify(existing.disk) !== JSON.stringify(disk)) {
            existing.disk = disk;
            changed = true;
        }
        if (existing.stale) {
            delete existing.stale;
            changed = true;
        }
        if (existing.conflictCopied) {
            delete existing.conflictCopied;
            changed = true;
        }
        if (force && !existing.force) {
            existing.force = true;
            changed = true;
        }
        return changed;
    }
    state.ops[key] = { op, queuedAt: nowIso, attempts: 0, ...(force ? { force: true } : {}), ...(disk ? { disk } : {}) };
    return true;
}
/**
 * Records an op only when the key has NO entry at all. This is the safe form
 * for failure paths (the push catch blocks re-journal their upsert in case a
 * racing retry completed the entry under them): plain journalRecord would
 * REPLACE a newer 'delete'/'deleteDir' intent recorded for the same key while
 * the push was in flight — and if that delete then also fails (correlated
 * outage), its journalFail is an op-mismatch no-op, the journal is left as
 * 'upsert' for a file that no longer exists locally, and the next retry
 * DISCARDS it: the remote delete is silently lost and the section resurrects
 * on the next pull. Semantics: entry absent → re-created; entry present (same
 * or different op) → untouched (a same-op entry gets its attempts++ via
 * journalFail; a newer delete intent wins — the failed upsert is irrelevant,
 * the file is going away).
 */
function journalRecordIfAbsent(state, key, op, nowIso, opts) {
    if (state.ops[key])
        return false;
    return journalRecord(state, key, op, nowIso, opts);
}
/**
 * Flags a pending op as `stale` (its conditional mutation was rejected — the
 * remote holds a version this device never saw). Only an EXISTING entry of
 * exactly `op` is flagged, never re-created: if the pull already reconciled the
 * path (and completed the op) while the mutation was in flight, there is
 * nothing left to keep — re-creating it would leave a phantom pending edit that
 * guards the note against remote deletions forever. NoteFlow Cloud only ever
 * flags upserts (the default); GitHub also flags section deletes.
 */
function journalMarkStale(state, key, op = 'upsert') {
    const entry = state.ops[key];
    if (!entry || entry.op !== op || entry.stale)
        return false;
    entry.stale = true;
    return true;
}
/**
 * NoteFlow Cloud: flags EVERY pending upsert under '<dir>/' as stale — the
 * pull is about to apply a strictly newer remote version of the folder
 * wholesale (the local version lost, LWW). Done BEFORE the first disk write:
 * if the apply fails halfway, a still-live upsert of a section would be
 * drained with the content of the losing version but the `updated` of the
 * remote anchor just written (a tie the server accepts) and clobber the
 * server's newer section. Stale ops are skipped by the drain and resolved by
 * the retry of the failed apply. Forced ops are flagged too (their
 * resurrection lost against a newer remote version).
 */
function journalMarkDirStale(state, dir) {
    const prefix = `${dir}/`;
    let changed = false;
    for (const [key, entry] of Object.entries(state.ops)) {
        if (entry.op === 'upsert' && key.startsWith(prefix) && !entry.stale) {
            entry.stale = true;
            changed = true;
        }
    }
    return changed;
}
/**
 * Both backends: flags EVERY pending upsert under '<dir>/' as
 * `conflictCopied` — the pull has just written a conflict copy holding their
 * local content (see SyncJournalOp.conflictCopied). Persisted right after the
 * copy is written and BEFORE the folder is overwritten/deleted.
 */
function journalMarkDirConflictCopied(state, dir) {
    const prefix = `${dir}/`;
    let changed = false;
    for (const [key, entry] of Object.entries(state.ops)) {
        if (entry.op === 'upsert' && key.startsWith(prefix) && !entry.conflictCopied) {
            entry.conflictCopied = true;
            changed = true;
        }
    }
    return changed;
}
/**
 * NoteFlow Cloud pull: the pending upserts under '<dir>/' (stale or not) whose
 * local content has NOT been preserved as a conflict copy yet — the candidates
 * planConflictCopy (cloudSyncLogic.ts) compares against the server's version.
 */
function conflictCopyCandidates(state, dir) {
    const prefix = `${dir}/`;
    const out = [];
    for (const [key, entry] of Object.entries(state.ops)) {
        if (entry.op === 'upsert' && key.startsWith(prefix) && !entry.conflictCopied)
            out.push(key);
    }
    return out;
}
function planAnchorTombstone(state, dir, localUpdatedMs, tombstoneUpdatedMs) {
    const prefix = `${dir}/`;
    let pending = 0;
    let stale = 0;
    for (const [key, entry] of Object.entries(state.ops)) {
        if (entry.op !== 'upsert' || !key.startsWith(prefix))
            continue;
        pending++;
        if (entry.stale)
            stale++;
    }
    if (pending === 0)
        return 'none';
    if (stale < pending)
        return 'keep';
    return localUpdatedMs !== null && localUpdatedMs <= tombstoneUpdatedMs ? 'lost' : 'keep';
}
/**
 * Removes a journal entry after the mutation landed remotely. Only removes when
 * the current entry matches `op` — a stale completion (e.g. an in-flight delete
 * finishing after the file was re-created and re-queued as upsert) must not
 * clear the newer intent.
 */
function journalComplete(state, key, op) {
    const entry = state.ops[key];
    if (!entry || entry.op !== op)
        return false;
    delete state.ops[key];
    return true;
}
/**
 * Drops every pending deletion (section and note): the journal was read from
 * the copy of the state file, which may hold deletions carried out long ago —
 * running one again would delete what came back since. A deletion lost this way
 * only means the note or section comes back: the bases of what it would have
 * deleted go too, or the pull would take it for already reconciled and never
 * download it. `keep`: section deletions to keep all the same — the plain
 * sections of a note that is encrypted here must not stay up.
 */
function journalDropDeletes(state, keep = () => false) {
    let changed = false;
    for (const [key, entry] of Object.entries(state.ops)) {
        if (entry.op === 'upsert' || (entry.op === 'delete' && keep(key)))
            continue;
        delete state.ops[key];
        for (const known of [state.shas, state.bases ?? {}]) {
            for (const rel of Object.keys(known))
                if (rel === key || rel.startsWith(`${key}/`))
                    delete known[rel];
        }
        changed = true;
    }
    return changed;
}
/** Does this device know any version of this note folder that the remote held? */
function hasCachedShaUnder(state, dir) {
    const prefix = `${dir}/`;
    return Object.keys(state.shas).some((key) => key.startsWith(prefix));
}
/** Marks a failed attempt. The entry stays — nothing is ever dropped on failure. */
function journalFail(state, key, op) {
    const entry = state.ops[key];
    if (!entry || entry.op !== op)
        return false;
    entry.attempts++;
    return true;
}
/**
 * Decides what the journal drain should do with an entry. An upsert whose local
 * file no longer exists is discarded — there is nothing left to push, and the
 * actual removal is covered by its own delete/deleteDir entry. Deletes are
 * always executed regardless of local state.
 */
function resolveRetryAction(op, localFileExists) {
    if (op === 'upsert' && !localFileExists)
        return 'discard';
    return op;
}
/**
 * Local changes the remote does not have yet: the journal entries (uploads and
 * deletions — failed, `stale` or in flight) EXCEPT those still inside the push
 * debounce (`isScheduled`: a live push timer for the key — an upsert is
 * journaled when its timer is armed, and counting it would flash "not
 * uploaded" after every save). Feeds the `pendingChanges` of the sync status,
 * so the UI never reads "synced" while the journal still holds work (e.g.
 * pushes that failed offline, which a later successful pull doesn't clear).
 */
function countPendingChanges(state, isScheduled = () => false) {
    let count = 0;
    for (const key of Object.keys(state.ops))
        if (!isScheduled(key))
            count++;
    return count;
}
// ── Pull decisions ────────────────────────────────────────────────────────────
/**
 * Should pullNotes skip this REMOTE dir entirely? True while its remote
 * deleteDir hasn't landed — pulling it would resurrect a locally-deleted note.
 */
function shouldPullSkipDir(state, dir) {
    return state.ops[dir]?.op === 'deleteDir';
}
/**
 * Should pullNotes skip writing this REMOTE file? True while its remote delete
 * hasn't landed — writing it would resurrect a locally-deleted section. Not
 * for a delete held back (stale): the remote edit beat it, the file comes back.
 */
function shouldPullSkipFile(state, relPath) {
    const op = state.ops[relPath];
    return op?.op === 'delete' && !op.stale;
}
/**
 * Should the pull's local-deletion rule keep this LOCAL dir even though the
 * remote doesn't have it? True while any file under '<dir>/' has a pending
 * upsert — its push never landed, so the remote absence doesn't mean "deleted
 * remotely" and removing the dir locally would be data loss. The journal entry
 * exists from the moment the debounce timer is ARMED, so this also covers the
 * 5 s debounce window. The Cloud pull applies the same guard to an anchor
 * tombstone (remote deletion of the whole note).
 */
function shouldDeletionRuleSkipDir(state, dir) {
    const prefix = `${dir}/`;
    for (const [key, entry] of Object.entries(state.ops)) {
        if (entry.op === 'upsert' && key.startsWith(prefix))
            return true;
    }
    return false;
}
/**
 * Is there a pending (not yet landed) upsert of exactly this file? A remote
 * deletion of it must not be applied locally meanwhile: that would remove the
 * unpushed edit from disk, and the journal drain would then DISCARD the upsert
 * (resolveRetryAction: local file gone) — the edit lost for good. Used by the
 * Cloud pull for loose-section tombstones (the dir-level counterpart is
 * shouldDeletionRuleSkipDir) and by the GitHub pull's section refresh.
 */
function hasPendingUpsert(state, relPath) {
    return state.ops[relPath]?.op === 'upsert';
}
/**
 * Should the pull run its local-deletion rule at all ("dir absent from remote +
 * older than lastSync ⇒ it was deleted remotely")? The rule is only sound while
 * `lastSync` really means "the remote knew everything on disk at that instant":
 * - `lastSyncTime === null`: never synced — nothing can be assumed deleted.
 * - `!remoteIsV2`: format v1↔v2 transition guard, the pull is additive only.
 * - `cloudEnabled`: NoteFlow Cloud is the active provider, so GitHub Sync is
 *   PAUSED (no pushes are routed to it) and its `lastSync` no longer tracks what
 *   the repo actually holds — notes arriving via Cloud never reach it while
 *   looking "older than lastSync". While paused GitHub is a write-only mirror:
 *   it may never delete anything locally. This is the bug that made a user lose
 *   42 notes on a manual pull from Settings → Sync → GitHub.
 * - `needsFullReconcile`: one-shot flag set when Cloud takes over, consumed by
 *   the first successful GitHub pull. It governs the FULL upload catch-up (and
 *   also blocks deletion, for the window where it outlives `cloudEnabled` — e.g.
 *   Cloud disabled again before that first pull, with `lastSync` still stale).
 * - `treeTruncated`: GitHub cut the recursive tree listing short (very large
 *   repo). "Absent from the listing" then doesn't mean "absent from the remote",
 *   so the rule would delete local notes that still exist remotely.
 */
function shouldRunDeletionRule(lastSyncTime, needsFullReconcile, cloudEnabled, remoteIsV2, treeTruncated) {
    if (needsFullReconcile || cloudEnabled || treeTruncated)
        return false;
    // An unparseable lastSync (NaN) must not authorize deletions either: every
    // `updated > lastSync` comparison would be false and the rule would delete
    // every dir missing from the remote.
    if (lastSyncTime === null || !Number.isFinite(lastSyncTime))
        return false;
    return remoteIsV2;
}
// ── NoteFlow Cloud bases (three-way reconcile, migration 0014) ────────────────
/** Base of a note file (see SyncState.bases), or undefined when unknown. */
function getCloudBase(state, relPath) {
    return state.bases?.[relPath];
}
/** Sets (or, with null, drops) the base of a note file. Returns whether the state changed. */
function setCloudBase(state, relPath, base) {
    state.bases ?? (state.bases = {});
    const prev = state.bases[relPath];
    if (base === null) {
        if (!prev)
            return false;
        delete state.bases[relPath];
        return true;
    }
    if (prev && prev.seq === base.seq && prev.hash === base.hash)
        return false;
    state.bases[relPath] = { seq: base.seq, hash: base.hash };
    return true;
}
/** Drops the bases of every file under '<dir>/' (the folder is gone locally). */
function dropCloudBasesUnder(state, dir) {
    const prefix = `${dir}/`;
    let changed = false;
    for (const key of Object.keys(state.bases ?? {})) {
        if (key.startsWith(prefix)) {
            delete state.bases[key];
            changed = true;
        }
    }
    return changed;
}
/**
 * Flags the pending upserts of exactly these paths as `conflictCopied` — the
 * Cloud three-way pull copied only the CONFLICTING sections of a folder (see
 * planThreeWayDir), so only their ops are deduped; journalMarkDirConflictCopied
 * flags the whole folder (whole-folder copies).
 */
function journalMarkConflictCopied(state, relPaths) {
    let changed = false;
    for (const key of relPaths) {
        const entry = state.ops[key];
        if (entry?.op === 'upsert' && !entry.conflictCopied) {
            entry.conflictCopied = true;
            changed = true;
        }
    }
    return changed;
}
// ── Reconciled-SHA cache ──────────────────────────────────────────────────────
function getCachedSha(state, relPath) {
    return state.shas[relPath];
}
function setCachedSha(state, relPath, sha) {
    if (state.shas[relPath] === sha)
        return false;
    state.shas[relPath] = sha;
    return true;
}
/**
 * Blobs to delete for a remote note folder ('<dir>' → every blob under
 * '<dir>/'). THROWS when the tree listing came back truncated (GitHub caps
 * recursive listings of very large repos): files of the folder may be missing
 * from it, and deleting only the listed ones would let the caller complete the
 * journal entry while the rest of the note stays on the remote. Throwing
 * BEFORE deleting anything keeps the 'deleteDir' journaled (retried) and the
 * remote note whole — never half-deleted.
 */
function planRemoteDirDelete(blobs, truncated, dir) {
    if (truncated) {
        throw new Error(`the remote file listing is truncated (repository too large) — cannot safely delete "${dir}"`);
    }
    return blobs.filter((b) => b.path.startsWith(`${dir}/`));
}
/**
 * May the GitHub pull REFRESH sections of the same version (download a section
 * blob over the local file)? Not while GitHub is a stale mirror by design:
 *   - `cloudEnabled`: NoteFlow Cloud is the active provider and GitHub only
 *     gets the pull's upload catch-up, which filters by the anchor's `updated`.
 *     A note can reach GitHub as "anchor t2 + old section X" while Cloud
 *     already brought X' to disk with the same t2 — refreshing would write X
 *     over X', and the catch-up (compared against the tree just read) would
 *     then drop the X' upload: X' lost.
 *   - `needsFullReconcile`: the first pull after Cloud is switched off; the
 *     repo is still that stale mirror until its full catch-up lands.
 * Read `cloudEnabled` fail-closed (isCloudSyncEnabledFailClosed), like the
 * deletion rule. When false the pull keeps the historical skip.
 */
function shouldRefreshSections(needsFullReconcile, cloudEnabled) {
    return !needsFullReconcile && !cloudEnabled;
}
/**
 * GitHub pull, per note folder: which SECTION blobs of the tree are not
 * reconciled yet. The anchor sha alone can't tell: the push uploads note.md and
 * the sections in SEPARATE commits, so a pull landing in between applies the
 * new anchor with the old sections and caches the anchor sha — from then on the
 * folder would be skipped forever and the new sections never downloaded.
 * Per section:
 *   - pending remote delete (shouldPullSkipFile) or pending upsert of the local
 *     file (unpushed edit) → ignored: its own journal op will change the remote;
 *   - tree sha == cached (reconciled) sha → nothing to do;
 *   - tree sha == sha of the LOCAL file → `adopt` (cache it, zero requests —
 *     covers this device's own pushes and caches written by older builds);
 *   - refresh not allowed (stale mirror, see shouldRefreshSections) or not
 *     listed by the local anchor → ignored (historical skip, NOT cached) —
 *     EXCEPT agent.md, the folder's reserved agent-task file: no anchor ever
 *     lists it, and it is refreshed like a listed section;
 *   - otherwise → `changed` (the caller decides with the anchors' `updated`).
 * `localSha` returns the git blob sha of the local file, or null if missing /
 * unreadable; it is only called for blobs that are not cached, so the steady
 * state costs no disk reads.
 */
function planSectionRefresh(state, sections, localSha, opts) {
    const plan = { adopt: [], changed: [] };
    for (const blob of sections) {
        if (shouldPullSkipFile(state, blob.path) || hasPendingUpsert(state, blob.path))
            continue;
        if (state.shas[blob.path] === blob.sha)
            continue;
        if (localSha(blob.path) === blob.sha)
            plan.adopt.push(blob);
        else if (opts.refreshAllowed && ((0, agentTasks_1.isAgentFilePath)(blob.path) || opts.isListedLocally(blob.path)))
            plan.changed.push(blob);
    }
    return plan;
}
// ── One-time repair of files emptied by the 1 MB Contents API bug ─────────────
// Builds before the fix decoded the Contents API answer of a file over 1 MB
// (`content: ""`, `encoding: "none"`) as '' — the pull wrote the file EMPTY
// and cached its real, non-empty sha as the base, so the next local save of
// the folder uploaded the empty version (base == remote → 'put') and every
// device lost the content (sections embed images as base64 data URIs). Such a
// device holds a 0-byte local file whose base is a non-empty blob.
/**
 * Remote files (tree blobs: note files and root metadata) to re-download once:
 * the local file exists with 0 bytes, the blob this device reconciled (its
 * base) is NOT the empty blob, and the remote blob is not empty either (the
 * remote is the version to restore — if it moved since the base, the remote
 * one). Unknown base → never (the buggy pull always cached one). Skipped:
 * pending remote deletions of the file or its folder. A pending upsert does
 * NOT exclude it: the buggy pull could journal the empty content itself — a
 * section legitimately cleared here but not uploaded yet comes back once,
 * which beats losing its images. [] once `emptyFileRepairDone`.
 */
function planEmptyFileRepair(state, blobs, localSize) {
    if (state.emptyFileRepairDone === true)
        return [];
    const out = [];
    for (const b of blobs) {
        if (b.sha === githubContents_1.EMPTY_BLOB_SHA)
            continue;
        const base = state.shas[b.path];
        if (base === undefined || base === githubContents_1.EMPTY_BLOB_SHA)
            continue;
        const slash = b.path.indexOf('/');
        if (slash > 0 && shouldPullSkipDir(state, b.path.slice(0, slash)))
            continue;
        if (shouldPullSkipFile(state, b.path))
            continue;
        if (localSize(b.path) !== 0)
            continue;
        out.push(b);
    }
    return out;
}
/**
 * Safety net of the push while the repair is pending (`emptyFileRepairDone`
 * unset): hold back a conditional upload of EMPTY content over a non-empty
 * remote file that is still this device's base — exactly what a device
 * poisoned by the old pull would send (the three-way check alone answers
 * 'put'). The caller treats it like a remote change (op stale, pull
 * requested), and that pull's repair restores the file. Inactive once the
 * repair has run.
 */
function shouldHoldBackEmptyUpload(state, base, remote, content) {
    return (state.emptyFileRepairDone !== true &&
        content === '' &&
        remote !== null &&
        remote !== githubContents_1.EMPTY_BLOB_SHA &&
        base === remote);
}
/**
 * Drops cached SHAs for paths no longer present in the remote tree (keeps the
 * file bounded), except those `keep` says are still needed: the bases of a
 * folder that is still on disk are what tells a deletion made elsewhere from a
 * note the remote never had (localDirIsAtBase).
 */
function pruneShas(state, presentPaths, keep = () => false) {
    let changed = false;
    for (const key of Object.keys(state.shas)) {
        if (!presentPaths.has(key) && !keep(key)) {
            delete state.shas[key];
            changed = true;
        }
    }
    return changed;
}
/**
 * Is this GitHub API error answer the "repository has no commits yet" case?
 * Connecting to an existing but EMPTY repo is legitimate: the Git Trees API
 * (the pull's listing) replies HTTP 409 "Git Repository is empty." and the
 * Contents API 404 "This repository is empty." — there is simply nothing to
 * list, so the pull must treat it as an empty remote, not a failure (it used to
 * leave initialPullStatus 'failed' and the error visible until a manual sync).
 * Safe for the deletion rule: an empty listing has no v2 marker, so
 * shouldRunDeletionRule never deletes anything from it. Both the status and
 * GitHub's message must match — any other 409/404 stays an error.
 */
function isGitHubEmptyRepoError(status, message) {
    return (status === 409 || status === 404) && /repository is empty/i.test(message);
}
// ── GitHub conditional push (three-way check per file) ────────────────────────
// The Contents API's `sha` is only a concurrency token: a PUT/DELETE carrying
// the CURRENT sha always lands, so a push queued (or drained from the journal)
// after another device updated the same file used to overwrite that update
// everywhere, with no copy and no notice (QA B3). The fix is a three-way
// comparison per note file, with the reconciled-SHA cache as the BASE:
//   B = `state.shas[p]` — the blob this device last reconciled (pulled,
//       adopted, or pushed itself). undefined = unknown;
//   R = the blob currently on GitHub (Contents API GET sha, or the tree sha
//       in the pull). null = absent;
//   L = git blob sha of the local content. null = absent.
// "The remote moved since this device saw it" = B defined && R !== B.
// An unknown base (B undefined: cache lost, pre-upgrade files, first connect)
// with a different remote version is a conflict too: nothing says this disk
// ever held that version, so it is never overwritten nor deleted — the pull
// resolves the folder (resolveRemoteDirConflict).
// Only note files ('<dir>/<file>.md') are conditional, and only while GitHub
// is the active provider (NoteFlow Cloud off, read fail-closed): root metadata
// JSONs, the README, the format marker and the Cloud-mode mirror stay
// unconditional.
/** Note files ('<dir>/<file>.md') are the only conditional remote paths. */
function isNoteFilePath(relPath) {
    return /^[^/]+\/[^/]+\.md$/.test(relPath);
}
/** Both sides hold the file, differently, and no base says which one moved. */
function isUnknownBaseConflict(s) {
    return s.base === undefined && s.remote !== null && s.local !== null && s.local !== s.remote;
}
/**
 * Has BOTH sides changed this file since the base, to different contents?
 * B defined && R !== B && L !== B && L !== R. Unknown base → never.
 */
function isThreeWayConflict(s) {
    return s.base !== undefined && s.remote !== s.base && s.local !== s.base && s.local !== s.remote;
}
function planConditionalUpsert(base, remote, local) {
    if (remote !== null && remote === local)
        return 'identical';
    if (remote === null || remote === base)
        return 'put';
    return 'conflict';
}
function planConditionalDelete(base, remote, disk) {
    if (remote === null)
        return 'gone';
    if (remote === base || (disk !== undefined && remote === disk))
        return 'delete';
    return 'conflict';
}
/**
 * Removal of a whole note folder (deleteDir): the blobs of the folder that
 * this device can't account for — neither their base nor what the disk held
 * when the folder was deleted (`disk`, SyncJournalOp.disk). Non-empty → the
 * caller must NOT delete anything — the
 * remote edit beats the local deletion: the 'deleteDir' op is completed, the
 * cached bases under the folder dropped, and the next pull downloads the
 * remote note again. `ignore` = paths this device itself mutated after the
 * tree listing was taken (their tree sha is older than the cached base).
 */
function remoteDirChangesSinceBase(state, blobs, ignore, disk = {}) {
    const changed = [];
    for (const b of blobs) {
        if (ignore?.(b.path) || !isNoteFilePath(b.path))
            continue;
        if (state.shas[b.path] !== b.sha && disk[b.path] !== b.sha)
            changed.push(b.path);
    }
    return changed;
}
/**
 * The pull's local-deletion rule, for a local folder the remote lacks: was
 * every one of its files exactly what the remote knew (its base)? Then its
 * absence means it was deleted there. A file that differs from its base, or
 * has none, holds something the remote may never have had: the folder stays
 * and goes up again. A folder with no base at all (created here and never
 * uploaded, or the state was lost) is therefore always kept: in the second
 * case a note deleted on another device meanwhile comes back once.
 * `localShas`: every note file of the folder → blob sha (null = unreadable).
 */
function localDirIsAtBase(state, localShas) {
    const files = Object.entries(localShas);
    return files.length > 0 && files.every(([rel, sha]) => sha !== null && state.shas[rel] === sha);
}
/** Is any op under '<dir>/' flagged stale (a rejected conditional mutation)? */
function hasStaleOpUnder(state, dir) {
    const prefix = `${dir}/`;
    for (const [key, entry] of Object.entries(state.ops)) {
        if (entry.stale && key.startsWith(prefix))
            return true;
    }
    return false;
}
/**
 * GitHub pull, per remote note folder (only while GitHub is the active
 * provider): the folder takes the CONFLICT PATH when an op under it is stale
 * (the push/delete already found the remote moved) OR any of its files — tree
 * ∪ cached ∪ local — is a three-way conflict (isThreeWayConflict). The latter
 * needs no journal: it also catches edits the app never journaled (the CLI
 * with the app closed) and the "local strictly newer" case, where the
 * historical rule kept the local folder and the next push overwrote the
 * remote edit — OR a file differs on both sides with an unknown base
 * (isUnknownBaseConflict), OR some file moved there while another one changed
 * here. With nothing changed here it may still be a FAST-FORWARD (see
 * GithubDirConflictPlan.fastForward), applied through the same path with no
 * copy. `paths` carries every file of the folder with its three shas.
 */
function planGithubDirConflict(state, dir, paths) {
    if (!hasStaleOpUnder(state, dir) && !paths.some((p) => isThreeWayConflict(p) || isUnknownBaseConflict(p))) {
        // Fast-forward (QA B3 review): the remote moved for some file whose base is
        // known, and nothing local diverges from its base. The historical rule
        // would keep the local folder when the remote `updated:` is not newer,
        // cache the remote sha as reconciled, and the next local edit would PUT
        // over the remote change. A file that never existed locally and has no
        // base (a section added remotely) does not block it.
        const moved = paths.some((p) => p.base !== undefined && p.remote !== p.base && p.local !== p.remote);
        const clean = paths.every((p) => p.local === p.remote || (p.base !== undefined && p.local === p.base) || (p.base === undefined && p.local === null));
        // Moved there and changed here in DIFFERENT files: merged file by file too. (The
        // historical rule takes the folder of the newer note.md whole.)
        if (!moved || clean)
            return { conflict: false, fastForward: moved, copyCandidates: [] };
    }
    const prefix = `${dir}/`;
    // Dedupe of a retried, half-failed apply: skip the copy only while EVERY
    // pending upsert under the folder was already copied. A pending upsert
    // without the flag is an edit made after that copy — it must get one too
    // (a second, overlapping copy is acceptable; a lost edit is not).
    let flagged = 0;
    let unflagged = 0;
    for (const [key, entry] of Object.entries(state.ops)) {
        if (entry.op !== 'upsert' || !key.startsWith(prefix))
            continue;
        if (entry.conflictCopied === true)
            flagged++;
        else
            unflagged++;
    }
    if (flagged > 0 && unflagged === 0)
        return { conflict: true, fastForward: false, copyCandidates: [] };
    const copyCandidates = paths
        .filter((p) => p.local !== null && p.local !== p.base)
        .map((p) => p.path);
    return { conflict: true, fastForward: false, copyCandidates };
}
/**
 * Of a note ENCRYPTED here (the callers check that): the journal drain must not
 * run the `delete` of a plain section ('<dir>/<file>.md') while its folder's
 * note.md has an `upsert` journaled (pending or stale) — if the remote's
 * note wins instead of the encrypted one, its sections must still be there.
 * The anchor's completion (or the pull that resolves the folder,
 * journalCompleteDir) frees it. Any other section deletion goes the other way
 * round: the file first, the note.md that drops it after (sectionDeletesAwaited).
 */
function sectionDeleteWaitsForAnchor(state, key) {
    if (!isNoteFilePath(key) || key.endsWith('/note.md'))
        return false;
    const anchor = state.ops[`${key.slice(0, key.indexOf('/'))}/note.md`];
    return anchor !== undefined && anchor.op === 'upsert';
}
/**
 * Completes EVERY op under '<dir>/' (upserts and deletes, stale or not): the
 * pull has just left the folder exactly as the remote holds it, so no pending
 * local mutation of it may land afterwards. The folder's own 'deleteDir' key
 * ('<dir>', no slash) is never touched.
 */
function journalCompleteDir(state, dir) {
    const prefix = `${dir}/`;
    let changed = false;
    for (const key of Object.keys(state.ops)) {
        if (key.startsWith(prefix)) {
            delete state.ops[key];
            changed = true;
        }
    }
    return changed;
}
/**
 * Clears `stale` from an op whose path no longer exists on the remote at all
 * (complete tree listing): there is nothing left to conflict with, so the
 * drain may run it again — an upsert re-creates the file (a local edit beats a
 * remote deletion), a delete finds it already gone.
 */
function journalClearStale(state, key) {
    const entry = state.ops[key];
    if (!entry || !entry.stale)
        return false;
    delete entry.stale;
    return true;
}
/** Drops the cached (base) shas of every file under '<dir>/'. */
function dropCachedShasUnder(state, dir) {
    const prefix = `${dir}/`;
    let changed = false;
    for (const key of Object.keys(state.shas)) {
        if (key.startsWith(prefix)) {
            delete state.shas[key];
            changed = true;
        }
    }
    return changed;
}
