"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RemoteChangedError = void 0;
exports.getSyncHistory = getSyncHistory;
exports.getSyncFilesToday = getSyncFilesToday;
exports.hasPendingRemoteMutations = hasPendingRemoteMutations;
exports.getPendingChangeCount = getPendingChangeCount;
exports.loadSyncSettings = loadSyncSettings;
exports.getSyncStatus = getSyncStatus;
exports.getConnectionForCli = getConnectionForCli;
exports.setNotesDir = setNotesDir;
exports.setConflictCopyLabel = setConflictCopyLabel;
exports.setUnencryptedCopyLabel = setUnencryptedCopyLabel;
exports.setConflictMarkerLabels = setConflictMarkerLabels;
exports.dismissConflictCopies = dismissConflictCopies;
exports.onRemoteConflict = onRemoteConflict;
exports.markNeedsFullReconcile = markNeedsFullReconcile;
exports.setInitialPullStatus = setInitialPullStatus;
exports.onStatusChanged = onStatusChanged;
exports.refreshOriginGate = refreshOriginGate;
exports.isOriginGateBlocked = isOriginGateBlocked;
exports.getOriginChoice = getOriginChoice;
exports.getStoredOriginIdentity = getStoredOriginIdentity;
exports.resolveOriginChoice = resolveOriginChoice;
exports.initiateDeviceFlow = initiateDeviceFlow;
exports.cancelDeviceFlow = cancelDeviceFlow;
exports.disconnectGitHub = disconnectGitHub;
exports.pullNotes = pullNotes;
exports.autoPullNotes = autoPullNotes;
exports.pushAllNotes = pushAllNotes;
exports.mirrorToGitHub = mirrorToGitHub;
exports.pushPathsNow = pushPathsNow;
exports.schedulePush = schedulePush;
exports.planLiveCatchUp = planLiveCatchUp;
exports.scheduleDelete = scheduleDelete;
exports.scheduleDeleteDir = scheduleDeleteDir;
exports.retrySyncJournal = retrySyncJournal;
exports.migrateRemoteToV2IfNeeded = migrateRemoteToV2IfNeeded;
const electron_1 = require("electron");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const https_1 = __importDefault(require("https"));
const githubClientId_1 = require("./githubClientId");
const settingsFile_1 = require("./settingsFile");
const syncStateFile_1 = require("./syncStateFile");
const diskBases_1 = require("./diskBases");
const baseStore_1 = require("./baseStore");
const noteFormat_1 = require("./noteFormat");
const localOnlyNotes_1 = require("./localOnlyNotes");
const agentTasks_1 = require("./agentTasks");
const syncState_1 = require("./syncState");
const mirrorPlan_1 = require("./mirrorPlan");
const liveCatchUpLogic_1 = require("./liveCatchUpLogic");
const githubContents_1 = require("./githubContents");
const cloudSyncLogic_1 = require("./cloudSyncLogic");
const githubMerge_1 = require("./githubMerge");
const githubMetadata_1 = require("./githubMetadata");
const githubAutoPull_1 = require("./githubAutoPull");
const conflictCopy_1 = require("./conflictCopy");
const syncHistory_1 = require("./syncHistory");
const syncOrigin_1 = require("./syncOrigin");
// ── Constants ─────────────────────────────────────────────────────────────────
const README_CONTENT = `# Your notes are synced with GitHub

Your NoteFlow notes are automatically backed up to a **private GitHub repository** — only you can access them.

## Your privacy is protected

This repository is **private**. As long as it stays that way, nobody else can see or access your notes.

## How sync works

- Every time you create, edit, or delete a note in NoteFlow, changes are pushed here automatically.
- When you open NoteFlow, it pulls any remote changes so your notes stay in sync across devices.
- You can also trigger a manual sync from the GitHub panel in the app.

---

You are reading this note inside NoteFlow. It lives in your GitHub repository as \`README.md\` and will stay in sync like any other note.
`;
// Root-level JSON files that sync alongside the note folders.
// folders.json / note-order.json were historically pushed but never pulled —
// fixed here as part of the v2 format work.
const METADATA_FILENAMES = ['groups.json', 'folders.json', 'section-colors.json', 'note-order.json', 'templates.json', 'snippets.json', 'ui-settings.json'];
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
/** Saves the live sync settings — not when only `lastSync` moved a little since the saved ones (onlyLastSyncMoved). */
function saveSyncSettings() {
    const settings = readSettings();
    if (!syncSettings || (0, settingsFile_1.onlyLastSyncMoved)(settings.githubSync, syncSettings))
        return;
    settings.githubSync = syncSettings;
    writeSettings(settings);
}
/**
 * Is NoteFlow Cloud the active sync provider? Read FLAT from settings.json —
 * importing cloudSync.ts here would be a cycle (it imports this module).
 *
 * Deliberately NOT using readSettings(): that one swallows every failure into
 * `{}`, which for this guard means "Cloud is off" → the pull would delete local
 * notes because settings.json happened to be unreadable. This one is
 * **fail-closed**: an unreadable/corrupt file answers "assume Cloud is on" (no
 * deletions). A missing `cloudSync` section — the normal GitHub-only user — is
 * NOT a failure and answers false, so the deletion rule keeps working for them.
 */
function isCloudSyncEnabledFailClosed() {
    let raw;
    try {
        raw = fs_1.default.readFileSync(getSettingsPath(), 'utf-8');
    }
    catch {
        // Missing file: GitHub can't be connected either (the token lives there), so
        // pullNotes returns early — answering true here costs nothing.
        return true;
    }
    try {
        const parsed = JSON.parse(raw);
        return parsed.cloudSync?.enabled === true;
    }
    catch {
        return true; // corrupt JSON — can't prove Cloud is off, so don't delete
    }
}
// ── Token encryption ──────────────────────────────────────────────────────────
// Prefix to distinguish safeStorage-encrypted tokens from plain base64 fallback.
// Without this, if safeStorage availability changes between encryption and
// decryption (common on Linux where keyring availability can vary), the wrong
// method would be used, causing "Ciphertext does not appear to be encrypted".
const SAFE_STORAGE_PREFIX = 'safe:';
function encryptToken(token) {
    if (electron_1.safeStorage.isEncryptionAvailable()) {
        return SAFE_STORAGE_PREFIX + electron_1.safeStorage.encryptString(token).toString('base64');
    }
    // Fallback: base64 only (less secure, but avoids blocking the feature)
    return Buffer.from(token).toString('base64');
}
function decryptToken(encrypted) {
    if (encrypted.startsWith(SAFE_STORAGE_PREFIX)) {
        return electron_1.safeStorage.decryptString(Buffer.from(encrypted.slice(SAFE_STORAGE_PREFIX.length), 'base64'));
    }
    // Legacy token (no prefix): could be safeStorage-encrypted or plain base64.
    // Try safeStorage first; if it fails, fall back to plain base64.
    if (electron_1.safeStorage.isEncryptionAvailable()) {
        try {
            return electron_1.safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
        }
        catch {
            // Not a safeStorage ciphertext — treat as plain base64 fallback
        }
    }
    return Buffer.from(encrypted, 'base64').toString('utf-8');
}
// ── GitHub REST API (raw https, no external deps) ─────────────────────────────
/** An error answer of the GitHub API: GitHub's own `message` plus the HTTP status. */
class GitHubApiError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}
/**
 * A conditional mutation was NOT sent: the remote file (or, for a deleteDir,
 * a file of the folder) changed since this device last reconciled it
 * (planConditionalUpsert / planConditionalDelete / remoteDirChangesSinceBase).
 * Not a failure to report: the callers flag the op `stale` (no syncError) and
 * ask for a pull, which applies the remote version and keeps the local one as
 * a conflict copy when it differs. A caller that does not know this type
 * treats it as a plain failure — the op stays journaled (fail-safe).
 */
class RemoteChangedError extends Error {
    constructor(relPath) {
        super(`"${relPath}" changed on GitHub since this device last synced it`);
        this.relPath = relPath;
        this.name = 'RemoteChangedError';
    }
}
exports.RemoteChangedError = RemoteChangedError;
async function githubRequest(token, method, endpoint, body) {
    return (await githubRequestWithMeta(token, method, endpoint, { body })).json;
}
// GitHub's clock relative to this one (from the Date header of every answer):
// commit dates are compared in GitHub's time.
let serverClockOffsetMs = 0;
function noteServerDate(header) {
    const at = Date.parse(header ?? '');
    if (Number.isFinite(at))
        serverClockOffsetMs = at - Date.now();
}
function serverNow() {
    return Date.now() + serverClockOffsetMs;
}
/**
 * githubRequest plus the HTTP status and the ETag, with optional extra headers
 * (the auto-sync head check sends `If-None-Match`). A 304 resolves with
 * `json: null` — it only happens when such a conditional header was sent.
 */
async function githubRequestWithMeta(token, method, endpoint, opts = {}) {
    return new Promise((resolve, reject) => {
        const payload = opts.body ? JSON.stringify(opts.body) : undefined;
        const req = https_1.default.request({
            hostname: 'api.github.com',
            path: endpoint,
            method,
            headers: {
                ...opts.headers,
                Authorization: `Bearer ${token}`,
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                'User-Agent': 'NoteFlow-App',
                ...(payload
                    ? {
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(payload),
                    }
                    : {}),
            },
        }, (res) => {
            let raw = '';
            // Connection cut halfway through the answer: 'end' never comes, and
            // without this the request (and the mutation queue) never settles.
            res.on('error', reject);
            res.on('data', (chunk) => (raw += chunk));
            res.on('end', () => {
                const status = res.statusCode ?? 0;
                noteServerDate(res.headers?.date);
                // Optional chaining: the test doubles of https.request answer without headers.
                const etagHeader = res.headers?.etag;
                const etag = typeof etagHeader === 'string' && etagHeader ? etagHeader : undefined;
                if (status === 204 || status === 304)
                    return resolve({ status, ...(etag ? { etag } : {}), json: null });
                try {
                    const json = JSON.parse(raw);
                    if (status >= 400) {
                        reject(new GitHubApiError(json.message ?? `HTTP ${res.statusCode}`, status));
                    }
                    else {
                        resolve({ status, ...(etag ? { etag } : {}), json });
                    }
                }
                catch {
                    reject(new GitHubApiError(`HTTP ${res.statusCode}: unparseable response`, status));
                }
            });
        });
        req.on('error', reject);
        // Idle timeout scaled with the body sent (a multi-MB PUT is written at once,
        // then GitHub takes a while to commit it) — see githubRequestTimeoutMs.
        req.setTimeout((0, githubContents_1.githubRequestTimeoutMs)(payload ? Buffer.byteLength(payload) : 0), () => {
            req.destroy();
            reject(new Error('GitHub API request timed out'));
        });
        if (payload)
            req.write(payload);
        req.end();
    });
}
// Auth requests go to github.com (not api.github.com) with form-encoded body
async function githubAuthPost(path, params) {
    return new Promise((resolve, reject) => {
        const payload = new URLSearchParams(params).toString();
        const req = https_1.default.request({
            hostname: 'github.com',
            path,
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(payload),
                'User-Agent': 'NoteFlow-App',
            },
        }, (res) => {
            let raw = '';
            res.on('data', (chunk) => (raw += chunk));
            res.on('end', () => {
                try {
                    resolve(JSON.parse(raw));
                }
                catch {
                    reject(new Error(`Auth request failed: ${raw}`));
                }
            });
        });
        req.on('error', reject);
        req.setTimeout(15000, () => { req.destroy(); reject(new Error('Auth request timed out')); });
        req.write(payload);
        req.end();
    });
}
// ── GitHub API operations ─────────────────────────────────────────────────────
async function validateToken(token) {
    const user = (await githubRequest(token, 'GET', '/user'));
    return user.login;
}
/** Returns GitHub's numeric id of the repo (undefined if the answer lacks it). */
async function ensureRepo(token, owner, repo) {
    try {
        const info = (await githubRequest(token, 'GET', `/repos/${owner}/${repo}`));
        return rememberRepoInfo(owner, repo, info).id;
    }
    catch {
        const created = (await githubRequest(token, 'POST', '/user/repos', {
            name: repo,
            private: true,
            description: 'NoteFlow notes — auto-synced',
            auto_init: true,
        }));
        const id = rememberRepoInfo(owner, repo, created ?? {}).id;
        // Brief pause for GitHub to initialize the repo
        await new Promise((r) => setTimeout(r, 1500));
        // Replace default README with informative content
        await upsertRemoteFile(token, owner, repo, 'README.md', README_CONTENT);
        return id;
    }
}
// Remote paths are notes-dir-relative with forward slashes ('<dir>/<file>.md'
// for note files, bare filenames for root metadata). The Contents API accepts
// slash paths verbatim — but each SEGMENT must be URL-encoded individually
// (encoding the whole path would escape the separators).
function encodeRemotePath(relPath) {
    return relPath.split('/').map(encodeURIComponent).join('/');
}
// GET /repos/{owner}/{repo} answer (default branch + numeric id), cached per
// repo — keyed, so a connection switched behind the app's back (the CLI shares
// settings.json on Windows) never uses another repo's branch. Reset on disconnect.
let cachedRepoInfo = null;
const repoCacheKey = (owner, repo) => `${owner}/${repo}`.toLowerCase();
function rememberRepoInfo(owner, repo, info) {
    cachedRepoInfo = {
        key: repoCacheKey(owner, repo),
        branch: info.default_branch || 'main',
        ...(typeof info.id === 'number' && Number.isFinite(info.id) ? { id: info.id } : {}),
    };
    return cachedRepoInfo;
}
async function getRepoInfo(token, owner, repo) {
    if (cachedRepoInfo && cachedRepoInfo.key === repoCacheKey(owner, repo))
        return cachedRepoInfo;
    const info = (await githubRequest(token, 'GET', `/repos/${owner}/${repo}`));
    return rememberRepoInfo(owner, repo, info ?? {});
}
async function getDefaultBranch(token, owner, repo) {
    return (await getRepoInfo(token, owner, repo)).branch;
}
/**
 * Recursive listing of every blob in the repo via the Git Trees API — the
 * Contents API only lists one directory level, the tree call returns the whole
 * folder-per-note layout in a single request.
 *
 * Do NOT catch here — let network/API errors propagate to the caller (pullNotes).
 * Returning [] on error would make the deletion logic treat all local notes as
 * "remotely deleted" and wipe them from disk when there is no internet connection.
 * The ONLY exception is a repo with no commits yet (isGitHubEmptyRepoError): that
 * is a genuinely empty remote, answered as an empty, complete listing.
 */
async function listRemoteTree(token, owner, repo) {
    return (await fetchRemoteTree(token, owner, repo)).blobs;
}
/** listRemoteTree plus whether GitHub truncated the listing (pullNotes needs to know). */
async function fetchRemoteTree(token, owner, repo) {
    const branch = await getDefaultBranch(token, owner, repo);
    let res;
    try {
        res = (await githubRequest(token, 'GET', `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`));
    }
    catch (err) {
        // Existing EMPTY repo (409 "Git Repository is empty."): nothing remote yet —
        // the pull succeeds with no files and the catch-up uploads the local notes.
        if (err instanceof GitHubApiError && (0, syncState_1.isGitHubEmptyRepoError)(err.status, err.message)) {
            return { blobs: [], truncated: false };
        }
        throw err;
    }
    const truncated = res?.truncated === true;
    if (truncated)
        console.warn('[GitHubSync] tree listing truncated — repo unusually large');
    const blobs = (res?.tree ?? [])
        .filter((t) => t.type === 'blob')
        .map(({ path: p, sha }) => ({ path: p, sha }));
    return { blobs, truncated };
}
/**
 * Commit the branch head points at — the auto-sync's cheap "did anything
 * change?" probe (githubAutoPull.ts). With the ETag of a previous answer
 * GitHub replies 304 when the ref did not move, which does not count against
 * the rate limit. Never throws: a network error, a missing branch (404) or an
 * empty repo (409) is `error`, and the caller runs the normal pull, which
 * handles each case as it always did.
 */
async function fetchRemoteHead(token, owner, repo, branch, etag) {
    try {
        const res = await githubRequestWithMeta(token, 'GET', `/repos/${owner}/${repo}/git/ref/heads/${encodeRemotePath(branch)}`, etag ? { headers: { 'If-None-Match': etag } } : {});
        if (res.status === 304)
            return { status: 304 };
        const sha = res.json?.object?.sha;
        return {
            status: 200,
            ...(typeof sha === 'string' && sha ? { sha } : {}),
            ...(res.etag ? { etag: res.etag } : {}),
        };
    }
    catch {
        return { status: 'error' };
    }
}
/** Git blob sha of a local file (notes-dir-relative), or null if it can't be read. */
function localBlobSha(notesDir, relPath) {
    try {
        return (0, mirrorPlan_1.gitBlobSha)(fs_1.default.readFileSync(path_1.default.join(notesDir, relPath), 'utf-8'));
    }
    catch {
        return null;
    }
}
/** Groups tree blobs into note directories: dir → set of .md filenames inside it. */
function groupRemoteNoteDirs(blobs) {
    const dirs = new Map();
    for (const b of blobs) {
        const i = b.path.indexOf('/');
        if (i <= 0)
            continue;
        const rest = b.path.slice(i + 1);
        if (rest.includes('/') || !rest.endsWith('.md'))
            continue; // deeper nesting / non-md: not ours
        const dir = b.path.slice(0, i);
        let set = dirs.get(dir);
        if (!set) {
            set = new Set();
            dirs.set(dir, set);
        }
        set.add(rest);
    }
    // Only dirs anchored by a note.md are notes
    for (const [dir, files] of dirs) {
        if (!files.has(noteFormat_1.NOTE_MD))
            dirs.delete(dir);
    }
    return dirs;
}
function rootFlatNoteBlobs(blobs) {
    return blobs.filter((b) => !b.path.includes('/') && b.path.endsWith('.md') && b.path !== 'README.md');
}
/**
 * A git blob by its sha (`GET /repos/{o}/{r}/git/blobs/{sha}`, up to 100 MB):
 * immutable and always available, so the base of a file (the blob this device
 * last reconciled) needs no local store — and the source of the bytes of a
 * file the Contents API does not inline (getRemoteFile). Bytes that do not hash
 * to `sha` (decodeGitBlob) count as 'failed'.
 * ⚠️ Mirror of readRemoteBlob in cli/noteflow.js.
 */
async function readRemoteBlob(token, owner, repo, sha) {
    if (!/^[0-9a-f]{40}$/.test(sha))
        return { kind: 'missing' };
    try {
        const blob = (await githubRequest(token, 'GET', `/repos/${owner}/${repo}/git/blobs/${sha}`));
        const content = (0, githubContents_1.decodeGitBlob)(blob, sha);
        return content === null ? { kind: 'failed' } : { kind: 'ok', content };
    }
    catch (err) {
        return err instanceof GitHubApiError && err.status === 404 ? { kind: 'missing' } : { kind: 'failed' };
    }
}
/** Content of a git blob, null when it can't be had. */
async function getRemoteBlobContent(token, owner, repo, sha) {
    const blob = await readRemoteBlob(token, owner, repo, sha);
    return blob.kind === 'ok' ? blob.content : null;
}
/** A file of a listing read as that listing has it: its blob by sha (getRemoteFile's shape), or null. */
async function getRemoteBlobAt(token, owner, repo, sha) {
    const content = await getRemoteBlobContent(token, owner, repo, sha);
    return content === null ? null : { content, sha };
}
/**
 * Note folders whose last pulls were deferred in a row because a file changed on
 * GitHub between the listing and its reading (resolveRemoteDirConflict), and how
 * many times. From MIXED_READ_DEFERRALS on, the folder is read by the listed shas.
 */
const mixedReadDeferrals = new Map();
const MIXED_READ_DEFERRALS = 3;
/**
 * FULL text of a remote file + its blob sha, or null when it can't be had (the
 * GET failed — swallowed here —, the path is gone or is not a file, or the
 * bytes could not be fetched/verified). The Contents API inlines a file only
 * up to 1 MB (above it answers `content: ""`, `encoding: "none"` with the real
 * sha and size — see decodeContentsApiFile); then the bytes come from the Git
 * Blobs API by that sha, verified against it. ⚠️ FAIL-CLOSED: never '' or
 * partial text for a non-empty remote file — every caller treats null as "not
 * reconciled" and writes nothing. A genuinely empty file (`size: 0`) is ''.
 * ⚠️ Mirror of getRemoteFile in cli/noteflow.js.
 */
async function getRemoteFile(token, owner, repo, relPath) {
    try {
        const file = (await githubRequest(token, 'GET', `/repos/${owner}/${repo}/contents/${encodeRemotePath(relPath)}`));
        if (!file || typeof file.sha !== 'string')
            return null;
        const inline = (0, githubContents_1.decodeContentsApiFile)(file);
        if (inline !== null)
            return { content: inline, sha: file.sha };
        const content = await getRemoteBlobContent(token, owner, repo, file.sha);
        return content === null ? null : { content, sha: file.sha };
    }
    catch {
        return null;
    }
}
// Serialized entry points — every push/delete goes through one of these two, so
// wrapping them here serializes the whole module's remote writes (see enqueueMutation).
// Being the single funnel, they are also where the activity history counts
// uploads: 1 per PUT/DELETE that actually reached GitHub (identical-content skips,
// superseded uploads and already-gone deletes count 0), and a failed mutation
// records ok=false. A conditional mutation held back because the remote moved
// (RemoteChangedError) is not a failure: it records nothing.
function upsertRemoteFile(token, owner, repo, relPath, content, opts = {}) {
    return enqueueMutation(() => upsertRemoteFileNow(token, owner, repo, relPath, content, opts)).then((outcome) => {
        if (outcome === 'written')
            syncHistory.record(1, true);
        return outcome;
    }, (err) => {
        if (!(err instanceof RemoteChangedError))
            syncHistory.record(0, false);
        throw err;
    });
}
function removeRemoteFile(token, owner, repo, relPath, opts = {}) {
    return enqueueMutation(() => removeRemoteFileNow(token, owner, repo, relPath, opts)).then((removed) => { if (removed)
        syncHistory.record(1, true); }, (err) => {
        if (!(err instanceof RemoteChangedError))
            syncHistory.record(0, false);
        throw err;
    });
}
function isConflictError(msg) {
    return msg.includes('is at') || msg.includes('conflict') || msg.includes('422') || msg.includes('409');
}
function isNotFoundError(msg) {
    return msg.includes('Not Found') || msg.includes('404');
}
/**
 * Does this mutation go through the three-way check? Note files and root
 * metadata, never forced, and only while GitHub is the ACTIVE provider: with NoteFlow Cloud on
 * (read fail-closed — unreadable settings answer "Cloud on") GitHub is a
 * write-only mirror of Cloud's truth, and its uploads stay unconditional.
 * Evaluated when the queued mutation RUNS, not when it was scheduled.
 */
function isConditionalMutation(relPath, opts) {
    const checked = (0, syncState_1.isNoteFilePath)(relPath) || METADATA_FILENAMES.includes(relPath);
    return opts.force !== true && checked && !isCloudSyncEnabledFailClosed();
}
/** Does GitHub still have the note.md of the note `relPath` (just found absent) belongs to? Throws when it can't be told. */
async function remoteNoteExists(token, owner, repo, relPath) {
    const anchorRel = `${relPath.slice(0, relPath.indexOf('/'))}/${noteFormat_1.NOTE_MD}`;
    if (relPath === anchorRel)
        return false;
    return remoteAnchorExists(token, owner, repo, relPath.slice(0, relPath.indexOf('/')));
}
/** Does GitHub have the note.md of note folder `dir` right now (not as a listing says)? Throws when it can't be told. */
async function remoteAnchorExists(token, owner, repo, dir) {
    const anchorRel = `${dir}/${noteFormat_1.NOTE_MD}`;
    try {
        await githubRequest(token, 'GET', `/repos/${owner}/${repo}/contents/${encodeRemotePath(anchorRel)}`);
        return true;
    }
    catch (err) {
        if (err instanceof GitHubApiError && err.status === 404)
            return false;
        throw err;
    }
}
async function upsertRemoteFileNow(token, owner, repo, relPath, content, opts = {}, attempt = 0) {
    const conditional = isConditionalMutation(relPath, opts);
    // Disk-still-current check: a debounced/queued upload carries the content
    // captured when it was scheduled. If the file on disk is no longer exactly
    // that (or is gone), something newer replaced it — a later local save arms
    // its own push, a pull's resolution of the folder wrote the remote version —
    // so sending this one would at best be a wasted commit and at worst revert
    // the remote. No PUT, no journal change, no error.
    const superseded = () => {
        if (!conditional || !opts.notesDir)
            return false;
        try {
            return fs_1.default.readFileSync(path_1.default.join(opts.notesDir, relPath), 'utf-8') !== content;
        }
        catch {
            return true;
        }
    };
    if (superseded())
        return 'superseded';
    if (conditional && opts.notesDir && (0, cloudSyncLogic_1.isAnchorPath)(relPath) && anchorAwaitsSectionDeletes(opts.notesDir, relPath, content))
        return 'held';
    if (conditional && opts.notesDir && !(0, cloudSyncLogic_1.isAnchorPath)(relPath) && (await awaitsDecryptedAnchor(token, owner, repo, opts.notesDir, relPath)))
        return 'held';
    if (conditional && opts.notesDir && (0, cloudSyncLogic_1.isAnchorPath)(relPath) && (await dropsSectionBackThere(token, owner, repo, relPath, content)))
        throw new RemoteChangedError(relPath);
    let sha;
    let remoteText = null;
    const hadBase = conditional && (0, syncState_1.getCachedSha)(getState(), relPath) !== undefined;
    try {
        const existing = (await githubRequest(token, 'GET', `/repos/${owner}/${repo}/contents/${encodeRemotePath(relPath)}`));
        // Anything that isn't a plain file (a directory answers with an array) has no
        // usable sha — fall through and let the PUT decide, never skip on ambiguity.
        if (typeof existing.sha === 'string') {
            sha = existing.sha;
            remoteText = (0, githubContents_1.decodeContentsApiFile)(existing);
        }
    }
    catch (err) {
        // File doesn't exist yet — will be created. (Any GET failure lands here: a
        // PUT without `sha` can only CREATE — GitHub rejects it when the file
        // exists, and the retry below re-reads it.)
        // …but one this device had synced is gone: deleted there since. Held back,
        // the pull decides: as synced here, the deletion stands; changed here, the
        // edit beats it — a section listed again with its note.md (the folder's
        // merge), or, its whole note deleted (note.md too), the WHOLE note back
        // (restoreRemoteDir): one file of it alone would be taken, by the next
        // pull, for a note whose other sections were deleted.
        const gone = err instanceof GitHubApiError && err.status === 404;
        if (hadBase && !gone)
            throw err;
        if (hadBase && (0, syncState_1.isNoteFilePath)(relPath))
            throw new RemoteChangedError(relPath);
    }
    // ⚠️ A PUT only happens when the content actually differs. The Contents API's
    // `sha` IS the git blob sha, so the GET we already need for the concurrency
    // token also answers "would this change anything?" for free. GitHub accepts an
    // identical PUT and commits it anyway (a commit whose tree equals its parent's):
    // saving one note re-queues its whole dir, so a note with 8 sections produced 8
    // empty commits — ~24% of the user's repo history. Callers that count this as
    // `pushed` and clear the journal stay correct: the remote already holds exactly
    // this content, so the intent IS satisfied.
    const localSha = (0, mirrorPlan_1.gitBlobSha)(content);
    if (sha !== undefined && sha === localSha) {
        recordPushedBase(relPath, localSha, content);
        return 'identical';
    }
    // ⚠️ Three-way check (QA B3): the `sha` above is only the Contents API's
    // concurrency token — a PUT carrying it always lands, even over a version
    // another device uploaded after this device last saw the file. The base is
    // the blob this device last reconciled (sha cache); if the remote moved away
    // from it, the PUT is held back and the pull resolves the folder.
    if (conditional && sha !== undefined)
        await adoptSentVersion(token, owner, repo, relPath, sha);
    let putting = content;
    let holds = true;
    let strays = [];
    if (conditional && (0, syncState_1.planConditionalUpsert)((0, syncState_1.getCachedSha)(lockedState(), relPath), sha ?? null, localSha) === 'conflict') {
        const settled = sha !== undefined && remoteText !== null && opts.notesDir && (0, cloudSyncLogic_1.isAnchorPath)(relPath)
            ? await settleRefusedAnchor(token, owner, repo, relPath, content, remoteText)
            : null;
        if (superseded())
            return 'superseded';
        if (!settled)
            throw new RemoteChangedError(relPath);
        if (settled.kind === 'done') {
            if (settled.holds) {
                recordPushedBase(relPath, sha, remoteText ?? undefined);
                writeSettledAnchor(opts.notesDir, relPath, content, settled.content);
            }
            return 'identical';
        }
        putting = settled.content;
        holds = settled.holds;
        // An encryption going up over a plain note.md there: what that one lists and this disk never held.
        if (opts.notesDir && /^encryption:/m.test(putting) && !/^encryption:/m.test(remoteText)) {
            strays = await readStraysOfEncryption(token, owner, repo, opts.notesDir, relPath, remoteText);
        }
    }
    // Until the one-time repair of files emptied by the 1 MB Contents API bug
    // has run (planEmptyFileRepair, in the pull): never send EMPTY content over
    // a non-empty remote that is still the base — what a device poisoned by the
    // old pull would upload. Held back like a remote change: the pull it
    // requests restores the file.
    if (conditional && (0, syncState_1.shouldHoldBackEmptyUpload)(getState(), (0, syncState_1.getCachedSha)(getState(), relPath), sha ?? null, content)) {
        throw new RemoteChangedError(relPath);
    }
    // …nor by what happened during the requests above: a pull (of this process or
    // of the CLI) that wrote another device's version meanwhile also moved the base
    // — disk first — so the check would pass.
    if (superseded())
        return 'superseded';
    // note.md carries the title; section files fall back to '<dir>/<file>' label
    const titleMatch = content.match(/^title:\s*['"]?(.+?)['"]?\s*$/m);
    const label = titleMatch ? titleMatch[1].trim() : relPath.replace(/\.md$/, '');
    // Until its answer is seen, what this disk holds and may be there is remembered
    // (a settled note.md needs no memory of it: read again, only stamps differ).
    const remembered = conditional && putting === content;
    if (remembered)
        rememberSent(relPath, localSha);
    try {
        await githubRequest(token, 'PUT', `/repos/${owner}/${repo}/contents/${encodeRemotePath(relPath)}`, {
            message: sha ? `update: ${label}` : `add: ${label}`,
            content: Buffer.from(putting).toString('base64'),
            ...(sha ? { sha } : {}),
        });
    }
    catch (err) {
        // SHA conflict: another push updated the file between our GET and PUT.
        // Re-fetch the current SHA and retry (re-evaluating the three-way check):
        // once, a note.md — which every save of every device rewrites — a few times.
        const msg = err instanceof Error ? err.message : String(err);
        // A 4xx is a definite refusal; no answer, a 5xx or an unreadable one may have been committed.
        if (remembered && err instanceof GitHubApiError && err.status >= 400 && err.status < 500)
            forgetSent(relPath, localSha);
        if (attempt < ((0, cloudSyncLogic_1.isAnchorPath)(relPath) ? 3 : 1) && isConflictError(msg)) {
            return upsertRemoteFileNow(token, owner, repo, relPath, content, opts, attempt + 1);
        }
        if (putting !== content && isConflictError(msg))
            throw new RemoteChangedError(relPath); // it keeps moving: the pull
        throw err;
    }
    if (holds)
        recordPushedBase(relPath, (0, mirrorPlan_1.gitBlobSha)(putting), putting);
    else
        noteOwnRemoteMutation(relPath); // the base stays: the pull still has to bring what changed there
    if (strays.length > 0 && opts.notesDir)
        keepStraysApart(opts.notesDir, relPath, strays);
    // An own note.md landed: from now on one that drops a section it lists goes up over an older base.
    if ((0, cloudSyncLogic_1.isAnchorPath)(relPath))
        settleRevivedByUpload(relPath, putting, (0, mirrorPlan_1.gitBlobSha)(putting));
    if (conditional)
        rememberReplacedSha(relPath, sha ?? null);
    if (holds)
        writeSettledAnchor(opts.notesDir, relPath, content, putting);
    return 'written';
}
/**
 * Does this note.md drop (from the version this disk comes from) a section
 * whose file is on GitHub again — its deletion, confirmed here before, was
 * beaten by an edit written over it since? Then it does not go up: held back,
 * the pull brings that file and lists it again. The note.md of this disk was
 * decided before that edit. (A section this disk deletes is gone from GitHub
 * by now: anchorAwaitsSectionDeletes made sure.) Throws when it can't be told.
 */
async function dropsSectionBackThere(token, owner, repo, anchorRel, content) {
    const sha = (0, syncState_1.getCachedSha)(getState(), anchorRel);
    if (sha === undefined || /^encryption:/m.test(content))
        return false;
    const listed = (0, cloudSyncLogic_1.listAnchorSectionFiles)(content);
    if (listed.length === 0)
        return false;
    const base = await readBase(token, owner, repo, sha);
    if (base.kind !== 'ok' || /^encryption:/m.test(base.content))
        return false;
    const dir = anchorRel.slice(0, anchorRel.indexOf('/'));
    for (const f of (0, cloudSyncLogic_1.listAnchorSectionFiles)(base.content)) {
        const rel = `${dir}/${f}`;
        if (listed.includes(f) || (0, agentTasks_1.isAgentFilePath)(rel) || (0, syncState_1.getCachedSha)(getState(), rel) !== undefined)
            continue;
        try {
            await githubRequest(token, 'GET', `/repos/${owner}/${repo}/contents/${encodeRemotePath(rel)}`);
            return true;
        }
        catch (err) {
            if (!(err instanceof GitHubApiError && err.status === 404))
                throw err;
        }
    }
    return false;
}
/**
 * Does this note.md wait for the deletion of sections it no longer lists
 * (sectionDeletesAwaited: their file still has a base here and is gone from
 * the disk)? Those with no delete journaled get one, conditioned to their base
 * (a deletion nothing journaled: another process of this computer, a journal
 * lost): the drain runs them, and this note.md goes up once none is left. A
 * deletion refused there (the section was edited) keeps it waiting until the
 * pull that brings the section back lists it again.
 */
function anchorAwaitsSectionDeletes(notesDir, anchorRel, content) {
    const dir = anchorRel.slice(0, anchorRel.indexOf('/'));
    const state = lockedState();
    const awaited = (0, cloudSyncLogic_1.sectionDeletesAwaited)(dir, content, Object.keys(state.shas), (rel) => fs_1.default.existsSync(path_1.default.join(notesDir, rel)));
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
 * A note.md that GitHub holds in another version than this device's base. When
 * only `updated` stamps are at stake (planRefusedAnchorUpload) there is nothing
 * to reconcile. Null = a real conflict, for the pull.
 */
async function settleRefusedAnchor(token, owner, repo, relPath, local, remote) {
    const nowIso = new Date().toISOString();
    const base = (0, syncState_1.getCachedSha)(getState(), relPath);
    const blob = base !== undefined ? await readBase(token, owner, repo, base) : null;
    // It drops a section this disk deleted, and GitHub's note.md moved meanwhile: merged, never "only stamps".
    const dir = relPath.slice(0, relPath.indexOf('/'));
    if (blob?.kind === 'ok' && (0, cloudSyncLogic_1.ownSectionDeletions)(dir, blob.content, local, (rel) => (0, syncState_1.getCachedSha)(getState(), rel) !== undefined).length > 0)
        return null;
    let settled = (0, cloudSyncLogic_1.planRefusedAnchorUpload)({ local, remote, baseHash: null, nowIso });
    if (settled.kind === 'conflict' && blob?.kind === 'ok') {
        settled = (0, cloudSyncLogic_1.planRefusedAnchorUpload)({ local, remote, baseHash: (0, cloudSyncLogic_1.hashForBase)(relPath, blob.content), baseContent: blob.content, nowIso });
    }
    return settled.kind === 'conflict' ? null : settled;
}
/** The settled note.md on disk, unless something newer took the place of the uploaded one meanwhile. Synchronous. */
function writeSettledAnchor(notesDir, relPath, uploaded, settled) {
    if (!notesDir || settled === uploaded)
        return;
    try {
        const file = path_1.default.join(notesDir, relPath);
        if (fs_1.default.readFileSync(file, 'utf-8') === uploaded)
            fs_1.default.writeFileSync(file, settled, 'utf-8');
    }
    catch { /* gone or unreadable: the next pull reconciles it */ }
}
async function removeRemoteFileNow(token, owner, repo, relPath, opts = {}, _retrying = false) {
    // Resolves true when a DELETE landed, false when the file was already gone.
    let sha;
    try {
        const existing = (await githubRequest(token, 'GET', `/repos/${owner}/${repo}/contents/${encodeRemotePath(relPath)}`));
        sha = existing.sha;
    }
    catch (err) {
        // GET failed: a real 404 means it's already gone (success); anything else is a
        // transient error we must surface so the delete isn't silently dropped.
        const msg = err instanceof Error ? err.message : String(err);
        if (isNotFoundError(msg)) {
            forgetRemoteBase(relPath);
            return false;
        }
        throw err;
    }
    if (isConditionalMutation(relPath, opts) && typeof sha === 'string')
        await adoptSentVersion(token, owner, repo, relPath, sha);
    // On this disk again (another process of this computer took the remote's version): not deleted any more.
    if (isConditionalMutation(relPath, opts) && notesDirPath && (0, syncState_1.isNoteFilePath)(relPath) && fs_1.default.existsSync(path_1.default.join(notesDirPath, relPath))) {
        throw new RemoteChangedError(relPath);
    }
    // Three-way check (see upsertRemoteFileNow): deleting a file another device
    // changed since this device last saw it would erase that change everywhere.
    if (isConditionalMutation(relPath, opts) &&
        (0, syncState_1.planConditionalDelete)((0, syncState_1.getCachedSha)(getState(), relPath), typeof sha === 'string' ? sha : null, opts.diskSha) === 'conflict') {
        throw new RemoteChangedError(relPath);
    }
    try {
        await githubRequest(token, 'DELETE', `/repos/${owner}/${repo}/contents/${encodeRemotePath(relPath)}`, { message: `delete: ${relPath}`, sha });
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        // SHA moved under us (another commit landed first) — re-fetch and retry once.
        if (!_retrying && isConflictError(msg)) {
            return removeRemoteFileNow(token, owner, repo, relPath, opts, true);
        }
        if (isNotFoundError(msg)) {
            forgetRemoteBase(relPath);
            return false; // already deleted — fine
        }
        throw err;
    }
    forgetRemoteBase(relPath);
    return true;
}
// ── Module state ──────────────────────────────────────────────────────────────
let syncSettings = null;
let syncError;
let initialPullStatus = 'pending';
// Fired every time initialPullStatus changes so main.ts can broadcast to renderers.
let statusListener = null;
// Pending push timers per filename (debounce)
const pushTimers = new Map();
// The notes dir (main.ts sets it at boot via setNotesDir; every entry point that
// receives it refreshes it). Needed by the debounced push's disk-still-current
// check — schedulePush itself only gets a relative path.
let notesDirPath = null;
// Conflict copies made by this session's pulls (see ConflictCopiesNotice) and
// the localized label of their titles — injected by main.ts (the engine can't
// import main), English until then. Same notice as NoteFlow Cloud's.
let conflictCopies;
let conflictCopyLabel = () => 'conflict copy';
// The same for recoverSectionOfEncryptedNote (the copy is NOT encrypted).
let unencryptedCopies;
let unencryptedCopyLabel = () => 'unencrypted copy';
// Notes merged with conflict blocks this session, and the localized marker
// lines of those blocks (injected by main.ts, same as Cloud's).
let conflictMerges;
let conflictMarkerLabels = () => cloudSyncLogic_1.DEFAULT_SECTION_CONFLICT_LABELS;
// Fired when a conditional push/delete was held back because the remote moved
// (RemoteChangedError): main.ts runs a GitHub pull soon, which resolves it.
let remoteConflictListener = null;
// ── Own remote mutations vs the pull's tree listing ───────────────────────────
// The pull lists the tree ONCE and then works for a while (GETs per folder).
// A push of this device landing in between updates the cached base to the
// content it uploaded, while the listing still shows the previous blob: if the
// pull then cached the listed (older) sha, or compared against it, the next
// push would see "remote != base" and report a spurious conflict. Every remote
// mutation of this device bumps a sequence number per path and per note
// folder; the pull (and deleteRemoteDirNow) captures the sequence before its
// listing and ignores what was mutated after it.
let mutationSeq = 0;
const lastMutationByPath = new Map();
const lastMutationByDir = new Map();
function noteOwnRemoteMutation(relPath) {
    mutationSeq++;
    lastMutationByPath.set(relPath, mutationSeq);
    const slash = relPath.indexOf('/');
    if (slash > 0)
        lastMutationByDir.set(relPath.slice(0, slash), mutationSeq);
}
// Sequence numbers captured by listings still in use (pulls, deleteDirs). Map
// entries at or below the oldest of them (or below the current sequence when
// none is live) can never answer "mutated since" again — pruned on release.
const liveListings = [];
function beginListing() {
    liveListings.push(mutationSeq);
    return mutationSeq;
}
function endListing(seq) {
    const i = liveListings.indexOf(seq);
    if (i >= 0)
        liveListings.splice(i, 1);
    const floor = liveListings.length > 0 ? Math.min(...liveListings) : mutationSeq;
    for (const [k, v] of lastMutationByPath)
        if (v <= floor)
            lastMutationByPath.delete(k);
    for (const [k, v] of lastMutationByDir)
        if (v <= floor)
            lastMutationByDir.delete(k);
}
function mutatedSince(relPath, seq) {
    return (lastMutationByPath.get(relPath) ?? 0) > seq;
}
function dirMutatedSince(dir, seq) {
    return (lastMutationByDir.get(dir) ?? 0) > seq;
}
// ── Versions this disk sent (BaseState.sent) ──────────────────────────────────
// A PUT whose answer never arrived (reset, timeout, 5xx, unreadable) may have been
// committed; so may one of a process that died, of this app or of the CLI. Found on
// GitHub, such a version is this disk's own: the base, without a merge.
function rememberSent(relPath, sha) {
    saveBases((s) => (0, baseStore_1.addSent)(s, relPath, { hash: sha, at: serverNow() }));
}
function forgetSent(relPath, sha) {
    saveBases((s) => (0, baseStore_1.dropSent)(s, relPath, sha));
}
/** Server dates have 1 s, and the clock offset carries the latency of an answer. */
const SENT_COMMIT_SKEW_MS = 3000;
/** A commit may land after its request was given up. */
const SENT_COMMIT_MAX_MS = 120000;
/**
 * If GitHub holds (`remoteSha`) a version this disk sent and has since gone beyond,
 * it is the base — as the CLI (adoptGithubSent). With the disk back at its base
 * (sent, then undone here) the same bytes may be another device's change: the CLI
 * takes the remote's then; the app asks for the date of the newest commit of the
 * path, and adopts only one of when they were sent (one request, only then; it
 * throws when it fails). `sent`: the store's, as read for a whole pull.
 */
async function adoptSentVersion(token, owner, repo, relPath, remoteSha, sent = sentVersions()) {
    const sentAs = () => (sent[relPath] ?? []).find((v) => v.hash === remoteSha);
    const version = sentAs();
    if (!version || !notesDirPath)
        return false;
    const base = (0, syncState_1.getCachedSha)(getState(), relPath);
    const local = localBlobSha(notesDirPath, relPath);
    if (remoteSha === base || local === remoteSha)
        return false;
    if (local === (base ?? null)) {
        const commits = (await githubRequest(token, 'GET', `/repos/${owner}/${repo}/commits?path=${encodeURIComponent(relPath)}&per_page=1`));
        const at = Date.parse(commits?.[0]?.commit?.committer?.date ?? '');
        if (!(at >= version.at - SENT_COMMIT_SKEW_MS && at <= version.at + SENT_COMMIT_MAX_MS))
            return false;
        // The state may have moved during the request.
        if ((0, syncState_1.getCachedSha)(lockedState(), relPath) !== base || localBlobSha(notesDirPath, relPath) !== local)
            return false;
    }
    recordPushedBase(relPath, remoteSha);
    return true;
}
/** The versions this disk sent and nobody confirmed (BaseState.sent), as recently read. */
function sentVersions() {
    try {
        return baseView()?.store.read(RECENT_READ_MS).sent ?? {};
    }
    catch {
        return {};
    }
}
/** The text of a base: kept here, or asked to GitHub by its sha (readRemoteBlob). */
async function readBase(token, owner, repo, sha) {
    const content = baseView()?.store.getContent(sha) ?? null;
    return content !== null ? { kind: 'ok', content } : readRemoteBlob(token, owner, repo, sha);
}
const KEPT_TEXT_MAX = 2 * 1024 * 1024;
/** Keeps the text of a version of a note file that is, or becomes, its base (not a huge one: GitHub has it). */
function keepBaseText(relPath, text) {
    // Not of a file this disk had no base of yet (a first pull of thousands): GitHub still has its blob.
    if (!(0, syncState_1.isNoteFilePath)(relPath) || text.length > KEPT_TEXT_MAX || (0, syncState_1.getCachedSha)(getState(), relPath) === undefined)
        return;
    baseView()?.store.putContent(text);
}
// What each own PUT of the last minute replaced at its path (null = it created
// the file). GitHub's reads may lag a few seconds behind a write: a pull that
// still saw that took it for a change of another device and wrote the previous
// version over the one just uploaded (or deleted a note just created). Every PUT
// keeps its own entry: a second one must not hide that the file is new.
const REPLACED_SHA_TTL_MS = 60000;
const replacedShas = new Map();
function rememberReplacedSha(relPath, sha) {
    const now = Date.now();
    const alive = (r) => now - r.at <= REPLACED_SHA_TTL_MS;
    for (const [k, list] of replacedShas)
        if (!list.some(alive))
            replacedShas.delete(k);
    replacedShas.set(relPath, [...(replacedShas.get(relPath) ?? []).filter(alive), { sha, at: now }]);
}
/** Is this (null = absent) something this device's own PUTs replaced within the lag window? */
function maybeLaggingRead(relPath, sha) {
    const now = Date.now();
    return (0, syncState_1.getCachedSha)(getState(), relPath) !== (sha ?? undefined) &&
        (replacedShas.get(relPath) ?? []).some((r) => r.sha === sha && now - r.at <= REPLACED_SHA_TTL_MS);
}
/** Files this device has just created on GitHub, which a lagging listing may lack. */
function recentlyCreated(dir) {
    return [...replacedShas.keys()].filter((p) => (dir === undefined || p.startsWith(`${dir}/`)) && maybeLaggingRead(p, null));
}
/** The notes dir changed remote (or was disconnected): what was sent to the previous one means nothing. */
function forgetOwnVersions() {
    replacedShas.clear();
}
/**
 * After a PUT landed (or found the remote already identical): the remote holds
 * exactly `sha`, which becomes this device's base for the path — the next
 * conditional push compares against it (see planConditionalUpsert). Cached for
 * every path (metadata too: the pull then skips it without a GET).
 */
function recordPushedBase(relPath, sha, text) {
    noteOwnRemoteMutation(relPath);
    if (text !== undefined)
        keepBaseText(relPath, text);
    if ((0, syncState_1.setCachedSha)(getState(), relPath, sha))
        persistState();
    else if (baseView()?.store.read().sent[relPath])
        saveBases((s) => (0, baseStore_1.dropSent)(s, relPath, sha));
}
/** After a DELETE landed (or found the file gone): there is no base any more. */
function forgetRemoteBase(relPath) {
    noteOwnRemoteMutation(relPath);
    replacedShas.delete(relPath);
    const state = getState();
    if (state.shas[relPath] !== undefined) {
        delete state.shas[relPath];
        persistState();
    }
}
/**
 * A conditional push/delete of `relPath` was held back (RemoteChangedError):
 * the op stays journaled flagged `stale` — still a local change the remote
 * lacks (the deletion guards keep seeing it), but the drain skips it — and a
 * pull is requested, whose conflict path merges the folder (a conflict copy
 * only when it can't be merged). Not an error: no syncError.
 */
function holdBackForRemoteChange(relPath, op) {
    const state = getState();
    // IfAbsent: same reasoning as the push catch blocks — never replace a newer
    // intent recorded for the key while the mutation was in flight.
    (0, syncState_1.journalRecordIfAbsent)(state, relPath, op, new Date().toISOString());
    (0, syncState_1.journalMarkStale)(state, relPath, op);
    // A section that must come back: the note.md waiting to go up no longer lists
    // it, so it waits for the pull too (which lists the section again).
    if (op === 'delete' && !(0, agentTasks_1.isAgentFilePath)(relPath)) {
        const anchorRel = `${relPath.slice(0, relPath.indexOf('/'))}/${noteFormat_1.NOTE_MD}`;
        const timer = pushTimers.get(anchorRel);
        if (timer)
            clearTimeout(timer);
        pushTimers.delete(anchorRel);
        (0, syncState_1.journalMarkStale)(state, anchorRel);
    }
    persistState();
    console.warn(`[GitHubSync] ${op} held back: the file changed on GitHub since the last sync — a pull will resolve it`);
    remoteConflictListener?.();
}
// Session-only activity history for the titlebar sync card (see syncHistory.ts).
const syncHistory = (0, syncHistory_1.createSyncHistory)();
/** This session's sync activity (oldest first) — exposed via getActiveSyncStatus. */
function getSyncHistory() {
    return syncHistory.list();
}
/** Files moved today (local day) this session — the sync card's "X files today". */
function getSyncFilesToday() {
    return syncHistory.filesToday();
}
// ── Durable sync state (journal + reconciled-SHA cache) ───────────────────────
// Persisted in userData/sync-state.json — LOCAL device state, deliberately kept
// out of the notes dir so it never syncs. The journal records every pending
// remote mutation so a failed push/delete survives restarts and gets retried
// (retrySyncJournal); the SHA cache lets pullNotes skip unchanged dirs/files
// without a per-file GET. All transition logic is pure in syncState.ts.
let syncState = null;
function getSyncStatePath() {
    return path_1.default.join(electron_1.app.getPath('userData'), 'sync-state.json');
}
function getState() {
    if (!syncState) {
        // Missing or unusable (main file and its copy) → no journal; the bases are the store's.
        const { raw, fromCopy } = (0, syncStateFile_1.readStateFile)(getSyncStatePath());
        syncState = (0, syncState_1.parseSyncState)(raw);
        const view = baseView();
        if (view)
            syncState.shas = view.pull(syncState.shas);
        const dir = notesDirPath;
        // (Their bases go with them, in the store too: those files are not on this disk.)
        if (fromCopy && (0, syncState_1.journalDropDeletes)(syncState, (rel) => dir !== null && isEncryptedNoteDir(dir, rel)))
            saveBases();
        return syncState;
    }
    const view = baseView();
    if (view)
        syncState.shas = view.pull(syncState.shas, RECENT_READ_MS);
    return syncState;
}
function runUnlocked(_dir, work) {
    return { value: work() };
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
    const view = baseView();
    if (view)
        state.shas = view.pull(state.shas);
    return state;
}
// The bases (SyncState.shas) are the shared store's of this notes dir and repo
// (baseStore.ts): read again whenever another process moved one. sync-state.json
// keeps the journal, and a copy of them for an earlier version.
let view = null;
let ownStateSig = '';
function baseView() {
    const s = syncSettings;
    if (!s?.owner || !s.repo || !notesDirPath)
        return null;
    const name = JSON.stringify([s.owner, s.repo, s.repoId ?? null, notesDirPath]);
    if (view?.name === name)
        return view.bases;
    const remote = { ...(typeof s.repoId === 'number' ? { repoId: s.repoId } : {}), owner: s.owner, repo: s.repo };
    const store = (0, diskBases_1.openAppBaseStore)({
        backend: 'github', notesDir: notesDirPath, defaultDir: (0, syncOrigin_1.defaultNotesDir)(), remote: `${s.owner}/${s.repo}`,
        ...(typeof s.repoId === 'number' ? { repoId: s.repoId } : {}),
        userData: electron_1.app.getPath('userData'),
        ownBases: (data) => {
            const stamp = (0, syncState_1.parseSyncState)(JSON.stringify({ ...data, ops: {}, shas: {}, bases: {} })).githubRemote;
            return stamp && !(0, syncOrigin_1.sameIdentity)({ kind: 'github', ...stamp }, { kind: 'github', ...remote }) ? null : (0, diskBases_1.shaBases)(data.shas);
        },
        ownSig: () => ownStateSig,
    });
    view = { name, bases: new diskBases_1.BaseView(store, (sha) => ({ sha }), (base) => base.sha) };
    return view.bases;
}
/**
 * Saves the bases this process moved (each one only while no other process moved it)
 * and `also` (the sent versions). The lock busy: nothing written, tried again in a
 * moment (the bases this process moved stay in its view meanwhile — at worst behind
 * the disk: a merge, never an overwrite).
 */
function saveBases(also) {
    const bases = baseView();
    if (!bases)
        return true;
    const state = getState();
    try {
        state.shas = bases.push(state.shas, also);
        return true;
    }
    catch (err) {
        // (`also` waits in the view: the retry takes it.)
        if (err instanceof baseStore_1.BaseStoreBusyError) {
            basesRetry ?? (basesRetry = setTimeout(() => {
                basesRetry = null;
                saveBases();
            }, BASES_RETRY_MS));
        }
        else
            console.error('[GitHubSync] failed to save the shared bases:', String(err));
        return false;
    }
}
const BASES_RETRY_MS = 300;
let basesRetry = null;
/** Were the bases read from the copy of the store (the state file unusable)? */
function basesRestored() {
    try {
        return baseView()?.store.read(RECENT_READ_MS).restored === true;
    }
    catch {
        return false;
    }
}
/** The live connection as the repo a sync-state.json belongs to (null when not connected). */
function liveStateRemote() {
    const s = syncSettings;
    if (!s?.owner || !s.repo)
        return null;
    return { ...(typeof s.repoId === 'number' ? { repoId: s.repoId } : {}), owner: s.owner, repo: s.repo };
}
/**
 * The stamp brought up to date with the live connection when both are the
 * same repo (sameIdentity): live owner/repo, live repoId (a known one is never
 * dropped). Another repo, or nothing to change → null.
 */
function refreshedStamp(stamp, live) {
    if (!(0, syncOrigin_1.sameIdentity)({ kind: 'github', ...stamp }, { kind: 'github', ...live }))
        return null;
    const repoId = live.repoId ?? stamp.repoId;
    const next = { ...(repoId !== undefined ? { repoId } : {}), owner: live.owner, repo: live.repo };
    return next.repoId === stamp.repoId && next.owner === stamp.owner && next.repo === stamp.repo ? null : next;
}
function persistState() {
    const state = getState();
    // A state without the stamp (an earlier build's, or emptied while
    // disconnected) belongs to the live connection — see SyncState.githubRemote.
    // A stamp of the SAME repo (sameIdentity) is brought up to date — a repoId
    // it lacked, or the new owner/repo of a rename/transfer (same repoId) — so a
    // later rename can't make a legitimate journal look like another repo's. A
    // stamp of another repo is never relabelled: ensureStateOfConnection
    // discards that state.
    const remote = liveStateRemote();
    if (remote)
        state.githubRemote = state.githubRemote ? refreshedStamp(state.githubRemote, remote) ?? state.githubRemote : remote;
    const shared = saveBases() && baseView() !== null;
    try {
        (0, syncStateFile_1.writeStateFile)(getSyncStatePath(), (0, syncState_1.serializeSyncState)(state, shared));
        ownStateSig = shared ? diskBases_1.baseStoreIo.signature(getSyncStatePath()) : '';
    }
    catch (err) {
        // Never let state persistence block sync itself.
        console.error('[GitHubSync] failed to persist sync-state.json:', String(err));
    }
}
// ── Remote-mutation serialization ──────────────────────────────────────────────
// The GitHub Contents API commits one change at a time per branch: every PUT/DELETE
// moves the branch HEAD, so a concurrent write holding a now-stale file SHA gets a
// 409/422 conflict. Firing many writes at once (e.g. a batch delete, or saving a
// multi-section note) used to race and silently drop some — the next pull then
// "restored" the lost remote change locally. We funnel ALL remote mutations through
// this single promise chain so they run strictly one-at-a-time. `pendingMutations`
// also lets the auto-sync pull stand down while writes are still draining, closing
// the window where a pull could re-add a note whose remote delete hasn't landed yet.
let mutationChain = Promise.resolve();
let pendingMutations = 0;
function enqueueMutation(task) {
    pendingMutations++;
    const run = mutationChain.then(task, task);
    // Keep the chain alive regardless of individual task outcomes.
    mutationChain = run.then(() => { pendingMutations--; }, () => { pendingMutations--; });
    return run;
}
/** True while remote writes/deletes are queued or in flight (auto-sync defers). */
function hasPendingRemoteMutations() {
    return pendingMutations > 0;
}
/**
 * Local changes GitHub does not have yet (entries of sync-state.json's journal
 * minus the files still inside the push debounce, countPendingChanges) — the
 * titlebar shows "not uploaded yet" while > 0.
 */
function getPendingChangeCount() {
    return (0, syncState_1.countPendingChanges)(getState(), (key) => pushTimers.has(key));
}
let deviceFlow = null;
// ── Public API ────────────────────────────────────────────────────────────────
function loadSyncSettings() {
    const settings = readSettings();
    syncSettings = settings.githubSync ?? { enabled: false };
    // The connection may have changed since the last run (the CLI shares this
    // settings.json on Windows and can point githubSync at another repo).
    refreshOriginGate();
    return syncSettings;
}
function getSyncStatus() {
    const s = syncSettings ?? loadSyncSettings();
    return {
        enabled: s.enabled,
        connected: !!(s.encryptedToken && s.owner && s.repo),
        owner: s.owner,
        repo: s.repo,
        lastSync: s.lastSync,
        error: syncError,
        initialPullStatus,
        conflictCopies,
        unencryptedCopies,
        conflictMerges,
        ...(originGate?.state === 'ask' && originGate.choice ? { originChoice: originGate.choice } : {}),
    };
}
/**
 * The connected repo and its PLAINTEXT token, for Settings → Sync → "Connect
 * the CLI too" (electron/cliConnect.ts) only — after the user confirmed handing
 * it to the CLI. Never sent to the renderer. Null when not connected or the
 * token can't be decrypted.
 */
function getConnectionForCli() {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.encryptedToken || !s.owner || !s.repo)
        return null;
    try {
        const token = decryptToken(s.encryptedToken);
        return token ? { owner: s.owner, repo: s.repo, token } : null;
    }
    catch {
        return null;
    }
}
/** Boot hook (main.ts): the notes dir, for the debounced push's disk-still-current check. */
function setNotesDir(notesDir) {
    notesDirPath = notesDir;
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
/**
 * Called whenever a conditional push/delete was held back because the remote
 * file changed since this device last saw it — main.ts answers with a pull
 * (whose conflict path resolves the folder).
 */
function onRemoteConflict(cb) {
    remoteConflictListener = cb;
}
/**
 * Marks GitHub Sync as needing a full reconcile on its next pull. Called when
 * NoteFlow Cloud takes over (`enableCloudSync`): from that moment GitHub is
 * paused and its `lastSync` stays frozen while notes keep being created/pulled
 * by Cloud, so `lastSync` no longer means "the remote knew everything on disk"
 * and the pull's local-deletion rule would wipe live notes. The next successful
 * pull skips that rule, re-uploads every note dir and clears the flag.
 *
 * Writes BOTH the in-memory cache and settings.json in one go: every push does
 * `settings.githubSync = syncSettings`, so a plain read/write from outside this
 * module would be clobbered by the next push.
 * No-op when there is no connected repo (nothing to reconcile).
 */
function markNeedsFullReconcile() {
    invalidateSeenHead();
    const s = syncSettings ?? loadSyncSettings();
    if (!s.encryptedToken || !s.owner || !s.repo)
        return;
    if (s.needsFullReconcile)
        return;
    syncSettings = { ...s, needsFullReconcile: true };
    const settings = readSettings();
    settings.githubSync = syncSettings;
    writeSettings(settings);
}
function setInitialPullStatus(status) {
    if (initialPullStatus === status)
        return;
    initialPullStatus = status;
    statusListener?.();
}
function onStatusChanged(cb) {
    statusListener = cb;
}
// null = not evaluated yet (evaluated lazily by the first check).
let originGate = null;
function sameGate(a, b) {
    if (!a || !b)
        return a === b;
    if (a.state !== b.state)
        return false;
    const ca = a.choice;
    const cb = b.choice;
    if (!ca || !cb)
        return ca === cb;
    return (ca.previous.owner === cb.previous.owner && ca.previous.repo === cb.previous.repo &&
        ca.next.owner === cb.next.owner && ca.next.repo === cb.next.repo &&
        ca.stale === cb.stale && ca.staleFrom?.email === cb.staleFrom?.email);
}
/**
 * The notes dir this process syncs and the default one: a stored origin only
 * counts for its own dir (syncOrigin.ts, `notesDir`). main.ts sets the notes
 * dir before anything syncs; until then the default is assumed.
 */
function notesDirContext() {
    const def = (0, syncOrigin_1.defaultNotesDir)();
    return { current: notesDirPath ?? def, default: def };
}
/** The connected repo as an origin identity — recorded for the current notes dir when adopted. */
function currentGithubIdentity(s) {
    if (!s.owner || !s.repo)
        return null;
    return {
        kind: 'github',
        owner: s.owner,
        repo: s.repo,
        ...(typeof s.repoId === 'number' ? { repoId: s.repoId } : {}),
        notesDir: (0, syncOrigin_1.normalizeNotesDir)(notesDirContext().current),
    };
}
/**
 * Records the connected repo as this dir's GitHub origin. With `resetRemote`
 * (the identity changed) everything that describes the previous remote goes
 * too: the journal and SHA cache (sync-state.json: pending deletes for repo A
 * must never run against B, A's blob shas are no base for B), pending push
 * timers, the conflict notices, `lastSync` (with it the pull's deletion rule
 * could delete local notes absent from the new repo) and
 * `remoteFormatMigratedAt`.
 *
 * Strict, so the disk can never hold "origin = B" next to the previous
 * remote's state (the next run would see the same identity and keep it):
 * 1. sync-state.json is rewritten empty and the write must succeed (unlike
 *    persistState, which swallows errors);
 * 2. ONE read-modify-write of settings.json drops lastSync /
 *    remoteFormatMigratedAt from the githubSync READ FROM THE FILE and sets
 *    syncOrigin.github — no intermediate state, every other key (token,
 *    other backends, the CLI's) kept. With `markCloudStale` ("use only the
 *    notes from <repo>" just replaced the notes on disk) the same write also
 *    marks syncOrigin.cloud stale: the notes no longer come from that account.
 * Memory is updated only after both landed. Any failure (unreadable or
 * unwritable file) → false, and the callers keep the gate closed.
 */
function adoptGithubOrigin(id, resetRemote, opts = {}) {
    const settingsPath = getSettingsPath();
    if ((0, syncOrigin_1.readSettingsStrict)(settingsPath) === null) {
        console.error('[GitHubSync] could not record the notes dir origin (settings.json unreadable)');
        return false;
    }
    if (resetRemote && !resetStateStrict(stateRemoteOf(id), { bases: true })) {
        console.error('[GitHubSync] could not reset sync-state.json — the notes dir origin is not changed');
        return false;
    }
    try {
        const settings = (0, syncOrigin_1.readSettingsStrict)(settingsPath);
        if (settings === null)
            throw new Error('settings.json became unreadable');
        if (resetRemote && settings.githubSync && typeof settings.githubSync === 'object') {
            const fileSync = { ...settings.githubSync };
            delete fileSync.lastSync;
            delete fileSync.remoteFormatMigratedAt;
            settings.githubSync = fileSync;
        }
        const adopted = (0, syncOrigin_1.withSyncOrigin)(settings, id);
        const dirs = notesDirContext();
        writeSettings(opts.markCloudStale ? (0, syncOrigin_1.withOriginMarkedStale)((0, syncOrigin_1.withSeededOrigin)(adopted, 'cloud', dirs), 'cloud', dirs) : adopted);
    }
    catch (err) {
        console.error('[GitHubSync] could not record the notes dir origin (settings.json unwritable):', String(err));
        return false;
    }
    if (resetRemote && syncSettings) {
        const next = { ...syncSettings };
        delete next.lastSync;
        delete next.remoteFormatMigratedAt;
        syncSettings = next;
    }
    // No reset: a state without the stamp belongs to this repo — record it now (and
    // bring a stamp of this same repo up to date: repoId, renamed owner/repo).
    if (!resetRemote) {
        const stamp = getState().githubRemote;
        const live = liveStateRemote();
        if (!stamp || (live && refreshedStamp(stamp, live)))
            persistState();
    }
    return true;
}
function stateRemoteOf(id) {
    return { ...(typeof id.repoId === 'number' ? { repoId: id.repoId } : {}), owner: id.owner, repo: id.repo };
}
/**
 * Rewrites sync-state.json empty (journal, shas) stamped with `remote` — a
 * write that must succeed (unlike persistState, which swallows errors) — and
 * only then drops the in-memory state, armed push timers and conflict notices.
 * `bases`: so is the shared store of `remote`, and any other of this dir goes
 * (not when another process switched the connection: it did).
 */
function resetStateStrict(remote, opts) {
    const empty = { ...(0, syncState_1.emptySyncState)(), ...(remote ? { githubRemote: remote } : {}) };
    try {
        (0, syncStateFile_1.writeStateFile)(getSyncStatePath(), (0, syncState_1.serializeSyncState)(empty), { fresh: true });
        if (opts.bases && remote && notesDirPath) {
            const store = (0, diskBases_1.openAppBaseStore)({
                backend: 'github', notesDir: notesDirPath, defaultDir: (0, syncOrigin_1.defaultNotesDir)(), remote: `${remote.owner}/${remote.repo}`,
                ...(remote.repoId !== undefined ? { repoId: remote.repoId } : {}),
                userData: electron_1.app.getPath('userData'), ownBases: () => null, ownSig: () => '',
            });
            store.reset();
            (0, diskBases_1.forgetAppStores)('github', notesDirPath, store.key);
        }
    }
    catch (err) {
        console.error('[GitHubSync] could not reset sync-state.json:', String(err));
        return false;
    }
    syncState = empty;
    view = null;
    ownStateSig = '';
    forgetOwnVersions();
    pushTimers.forEach((t) => clearTimeout(t));
    pushTimers.clear();
    conflictCopies = undefined;
    unencryptedCopies = undefined;
    conflictMerges = undefined;
    invalidateSeenHead();
    return true;
}
/**
 * The journal and sha cache must describe the CONNECTED repo. The CLI shares
 * settings.json on Windows and can switch both the connection and the origin
 * behind the app (`noteflow origin merge` / `login --merge`) without passing
 * through adoptGithubOrigin: the gate then sees "same identity" while
 * sync-state.json still holds the previous repo's pending uploads / deletes
 * and shas. A state stamped with another repo (SyncState.githubRemote) is
 * discarded, strict and in adoptGithubOrigin's order:
 * 1. sync-state.json rewritten empty — still stamped with the OLD repo, so a
 *    failure further down is redone on the next check;
 * 2. ONE read-modify-write of settings.json drops lastSync /
 *    remoteFormatMigratedAt from the githubSync READ FROM THE FILE (with the
 *    old repo's lastSync the pull's deletion rule could delete local notes);
 * 3. memory: syncSettings reloaded from disk, and the state stamped with the
 *    live repo.
 * An unstamped state (an earlier build's) belongs to the live connection.
 * false = could not discard → the gate stays 'unreadable'.
 */
function ensureStateOfConnection(identity) {
    const stamp = getState().githubRemote;
    if (!stamp || (0, syncOrigin_1.sameIdentity)({ kind: 'github', ...stamp }, identity))
        return true;
    console.warn('[GitHubSync] sync-state.json belonged to another repo (switched behind the app) — discarding it');
    const settingsPath = getSettingsPath();
    if ((0, syncOrigin_1.readSettingsStrict)(settingsPath) === null)
        return false;
    if (!resetStateStrict(stamp, { bases: false }))
        return false;
    let fresh;
    try {
        const settings = (0, syncOrigin_1.readSettingsStrict)(settingsPath);
        if (settings === null)
            throw new Error('settings.json became unreadable');
        if (settings.githubSync && typeof settings.githubSync === 'object') {
            const fileSync = { ...settings.githubSync };
            delete fileSync.lastSync;
            delete fileSync.remoteFormatMigratedAt;
            settings.githubSync = fileSync;
        }
        writeSettings(settings);
        fresh = settings;
    }
    catch (err) {
        console.error('[GitHubSync] could not drop the previous repo lastSync (settings.json unwritable):', String(err));
        return false;
    }
    syncSettings = fresh.githubSync ?? { enabled: false };
    getState().githubRemote = stateRemoteOf(identity);
    persistState();
    return true;
}
/**
 * Device Flow completed while NoteFlow Cloud owns the notes dir: the gate never
 * asks then (GitHub is a write-only mirror), but the user explicitly connected
 * THIS repo, so it becomes the GitHub origin — clearing a `stale` mark left by
 * Cloud's "use only the notes from …", and resetting the previous remote's
 * state when the stored repo was another one or stale (its journal / shas /
 * lastSync describe a remote these notes no longer match). Only here, never on
 * a plain refresh: Cloud being on must not rewrite the GitHub origin by itself.
 * Best effort: a failed write leaves the old record (the gate stays clear while
 * Cloud is on, and asks again once Cloud is off).
 */
function adoptConnectedRepoUnderCloud() {
    const s = syncSettings;
    const identity = s?.enabled && s.encryptedToken ? currentGithubIdentity(s) : null;
    if (!identity)
        return;
    const parsed = (0, syncOrigin_1.readSettingsStrict)(getSettingsPath());
    if (parsed === null || parsed.cloudSync?.enabled !== true)
        return;
    const stored = (0, syncOrigin_1.getStoredIdentity)(parsed, 'github');
    // Another notes dir's record is neither used nor rewritten; outside the
    // default dir no record is started (syncOrigin.ts, `notesDir`).
    if ((0, syncOrigin_1.originScope)(stored, notesDirContext()) === 'foreign')
        return;
    const reset = !!stored && (stored.stale === true || !(0, syncOrigin_1.sameIdentity)(stored, identity));
    if (!adoptGithubOrigin(identity, reset)) {
        console.error('[GitHubSync] could not record the connected repo as the notes dir origin (NoteFlow Cloud enabled)');
    }
}
/** Records the repo's numeric id in the connection settings when it was missing or changed. */
function recordRepoId(owner, repo, id) {
    const s = syncSettings;
    if (!s || s.repoId === id)
        return;
    if (!s.owner || !s.repo || repoCacheKey(s.owner, s.repo) !== repoCacheKey(owner, repo))
        return;
    syncSettings = { ...s, repoId: id };
    const settings = readSettings();
    settings.githubSync = syncSettings;
    writeSettings(settings);
}
/**
 * Recomputes the origin gate (see above) and returns its state. `proceed`
 * decisions that adopt the identity write it right away — before anything is
 * pulled — so a crash mid-sync can't later look like an identity change:
 * no stored origin (first connection, or an install from before this
 * feature) and "another remote but no synced notes on disk" (which also
 * resets the previous remote's state). With NoteFlow Cloud enabled GitHub is a
 * write-only mirror and the dir belongs to the Cloud account: never asks and
 * never touches syncOrigin.github. Fail-closed: an unreadable settings.json,
 * or an adoption that could not be written, blocks ('unreadable' — retried on
 * the next evaluation); a notes dir that can't be listed counts as "has notes".
 */
function refreshOriginGate() {
    const s = syncSettings ?? loadSyncSettings();
    let next;
    const identity = s.enabled && s.encryptedToken ? currentGithubIdentity(s) : null;
    if (!identity) {
        next = { state: 'clear' }; // not connected: nothing would sync anyway
    }
    else if (!ensureStateOfConnection(identity)) {
        next = { state: 'unreadable' }; // another repo's journal / lastSync could not be discarded
    }
    else {
        const parsed = (0, syncOrigin_1.readSettingsStrict)(getSettingsPath());
        if (parsed === null) {
            next = { state: 'unreadable' };
        }
        else if (parsed.cloudSync?.enabled === true) {
            next = { state: 'clear' };
        }
        else {
            const decision = (0, syncOrigin_1.decideOrigin)({
                stored: (0, syncOrigin_1.getStoredIdentity)(parsed, 'github'),
                next: identity,
                hasLocalNotes: () => (0, syncOrigin_1.hasSyncedLocalNotes)(notesDirPath),
                dirs: notesDirContext(),
            });
            if (decision.action === 'ask') {
                const prev = decision.previous.kind === 'github' ? decision.previous : null;
                // Stale: the notes on disk came from NoteFlow Cloud (its "use only the
                // notes from …") — the dialog names that account, not the old repo.
                const cloudOrigin = decision.stale ? (0, syncOrigin_1.getStoredIdentity)(parsed, 'cloud') : undefined;
                const cloudEmail = cloudOrigin?.kind === 'cloud' ? cloudOrigin.email : undefined;
                next = {
                    state: 'ask',
                    choice: {
                        previous: { owner: prev?.owner ?? '', repo: prev?.repo ?? '' },
                        next: { owner: identity.owner, repo: identity.repo },
                        ...(decision.stale ? { stale: true, staleFrom: cloudEmail ? { email: cloudEmail } : {} } : {}),
                    },
                };
            }
            else if (decision.adopt &&
                !adoptGithubOrigin(identity, decision.reason === 'changed-empty' || decision.reason === 'stale-empty')) {
                // Fail-closed: an origin that could not be recorded must not open the
                // gate — for 'changed-empty' the next run would see "another remote,
                // now with notes" (or sync with the previous remote's state); for
                // 'no-origin' nothing would remember which remote these notes are from.
                next = { state: 'unreadable' };
            }
            else {
                next = { state: 'clear' };
            }
        }
    }
    const prev = originGate;
    originGate = next;
    if (next.state !== 'clear' && (!prev || prev.state === 'clear')) {
        // Becoming blocked: nothing armed may fire, and the push gate closes until
        // a pull succeeds after the resolution (its catch-up re-queues the edits).
        pushTimers.forEach((t) => clearTimeout(t));
        pushTimers.clear();
        setInitialPullStatus('pending');
    }
    if (!sameGate(prev, next))
        statusListener?.();
    return next.state;
}
/** Cached gate check for the hot paths (evaluated once if never computed). */
function originGateBlocked() {
    if (!originGate)
        refreshOriginGate();
    return originGate.state !== 'clear';
}
/** True while nothing may sync with GitHub (origin choice pending, or settings.json unreadable). */
function isOriginGateBlocked() {
    return originGateBlocked();
}
/** The pending origin choice (previous origin → connected repo), or null. */
function getOriginChoice() {
    if (!originGate)
        refreshOriginGate();
    return originGate?.state === 'ask' && originGate.choice ? originGate.choice : null;
}
/** The stored GitHub origin of the notes dir (label and manifest of the archive), or null. */
function getStoredOriginIdentity() {
    const parsed = (0, syncOrigin_1.readSettingsStrict)(getSettingsPath());
    return parsed ? (0, syncOrigin_1.getStoredIdentity)(parsed, 'github') ?? null : null;
}
/**
 * The user chose for a pending origin: 'merge' (today's connect: pull, then
 * upload every local note) or 'replace' (main.ts already moved the local notes
 * to the archive: pull only). Adopts the connected repo as the origin, resets
 * the previous remote's state, opens the gate and runs the pull. Fails without
 * touching anything when the gate is not pending.
 */
async function resolveOriginChoice(choice, notesDir) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return { ok: false, error: 'not-connected' };
    notesDirPath = notesDir;
    // The CACHED state, not a re-derived one: after 'replace' archived the local
    // notes, re-deriving would find no notes and adopt the repo on its own
    // ("changed-empty", which also resets the per-remote state). That outcome is
    // accepted below too (the origin already is the connected repo) — e.g. a
    // tick that re-derived the gate between the archive and this call.
    if (!originGate)
        refreshOriginGate();
    if (originGate?.state === 'unreadable')
        return { ok: false, error: 'settings-unreadable' };
    const parsed = (0, syncOrigin_1.readSettingsStrict)(getSettingsPath());
    if (parsed === null)
        return { ok: false, error: 'settings-unreadable' };
    const stored = (0, syncOrigin_1.getStoredIdentity)(parsed, 'github');
    const connectedIdentity = currentGithubIdentity(s);
    // A stale record of the same repo is NOT adopted (the notes on disk came
    // from Cloud): it must be adopted — with the reset — or the gate stays 'ask'.
    // Another notes dir's record never resolves anything here (foreign-dir: no choice for this dir).
    const ownRecord = (0, syncOrigin_1.originScope)(stored, notesDirContext()) === 'own';
    const alreadyAdopted = !!stored && ownRecord && !stored.stale && !!connectedIdentity && (0, syncOrigin_1.sameIdentity)(stored, connectedIdentity);
    if (originGate?.state !== 'ask' && !alreadyAdopted)
        return { ok: false, error: 'not-pending' };
    if (!alreadyAdopted) {
        const owner = s.owner;
        const repo = s.repo;
        // The numeric id makes the stored origin survive renames; best effort.
        try {
            const info = await getRepoInfo(decryptToken(s.encryptedToken), owner, repo);
            if (info.id !== undefined)
                recordRepoId(owner, repo, info.id);
        }
        catch { /* offline: stored by name, backfilled by a later pull */ }
        const identity = currentGithubIdentity(syncSettings ?? s);
        // 'replace': the notes on disk now come from this repo only — whatever
        // NoteFlow Cloud account they came from is no longer their origin.
        if (!identity || !adoptGithubOrigin(identity, true, { markCloudStale: choice === 'replace' })) {
            return { ok: false, error: 'settings-unwritable' };
        }
    }
    else if (choice === 'replace' && !(0, syncOrigin_1.markSyncOriginStaleFile)(getSettingsPath(), 'cloud', notesDirContext())) {
        // Adopted on its own meanwhile (the archive left no notes: 'changed-empty'),
        // but the Cloud origin must still stop claiming these notes.
        return { ok: false, error: 'settings-unwritable' };
    }
    refreshOriginGate(); // same identity now → clear (emits the status change)
    const pull = await pullNotes(notesDir);
    if (choice === 'merge') {
        // As the Device Flow does: every local note goes up, in the background.
        pushAllNotes(notesDir).catch((err) => {
            console.error('[GitHubSync] pushAll after the origin choice failed:', String(err));
        });
    }
    return { ok: true, pull };
}
async function initiateDeviceFlow(repo, notesDir, onComplete) {
    // Cancel any existing flow
    cancelDeviceFlow();
    try {
        const data = await githubAuthPost('/login/device/code', {
            client_id: githubClientId_1.GITHUB_CLIENT_ID,
            scope: 'repo',
        });
        if (data.error) {
            return { ok: false, error: data.error_description ?? data.error };
        }
        deviceFlow = {
            deviceCode: data.device_code,
            userCode: data.user_code,
            verificationUri: data.verification_uri,
            expiresAt: Date.now() + parseInt(data.expires_in) * 1000,
            interval: parseInt(data.interval) || 5,
            pendingRepo: repo,
        };
        // Start polling in background
        schedulePoll(notesDir, onComplete);
        return {
            ok: true,
            userCode: data.user_code,
            verificationUri: data.verification_uri,
        };
    }
    catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return { ok: false, error };
    }
}
function schedulePoll(notesDir, onComplete) {
    if (!deviceFlow)
        return;
    const intervalMs = deviceFlow.interval * 1000;
    deviceFlow.pollTimer = setTimeout(async () => {
        if (!deviceFlow)
            return;
        if (Date.now() > deviceFlow.expiresAt) {
            deviceFlow = null;
            onComplete({ ok: false, error: 'Authorization code expired. Please try again.' });
            return;
        }
        try {
            const data = await githubAuthPost('/login/oauth/access_token', {
                client_id: githubClientId_1.GITHUB_CLIENT_ID,
                device_code: deviceFlow.deviceCode,
                grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            });
            if (data.access_token) {
                // Auth complete — finalize connection
                const token = data.access_token;
                const repo = deviceFlow.pendingRepo;
                deviceFlow = null;
                try {
                    const owner = await validateToken(token);
                    const repoId = await ensureRepo(token, owner, repo);
                    const connected = {
                        enabled: true,
                        encryptedToken: encryptToken(token),
                        owner,
                        repo,
                        ...(repoId !== undefined ? { repoId } : {}),
                    };
                    // Saved first: a write that throws (settings.json unreadable, EPERM…)
                    // must not leave the app "connected" in memory only.
                    const settings = readSettings();
                    settings.githubSync = connected;
                    writeSettings(settings);
                    syncSettings = connected;
                    syncError = undefined;
                    // Another remote than the one this notes dir came from, with notes on
                    // disk: connected, but nothing is pulled or pushed until the user
                    // chooses (the gate stays blocked across restarts too).
                    notesDirPath = notesDir;
                    adoptConnectedRepoUnderCloud();
                    if (refreshOriginGate() !== 'clear') {
                        onComplete({ ok: true, owner, repo, pendingOriginChoice: true });
                        return;
                    }
                    await pullNotes(notesDir);
                    onComplete({ ok: true, owner, repo });
                    // Push local notes in the background; must not block the "connected"
                    // signal to the UI (pushAllNotes does one network request per file).
                    pushAllNotes(notesDir).catch((err) => {
                        console.error('[GitHubSync] initial pushAll failed:', String(err));
                    });
                }
                catch (err) {
                    const error = err instanceof Error ? err.message : String(err);
                    syncError = error;
                    onComplete({ ok: false, error });
                }
            }
            else if (data.error === 'authorization_pending') {
                // Still waiting — keep polling
                schedulePoll(notesDir, onComplete);
            }
            else if (data.error === 'slow_down') {
                // Increase interval as requested
                deviceFlow.interval += 5;
                schedulePoll(notesDir, onComplete);
            }
            else {
                // access_denied or other terminal error
                const error = data.error_description ?? data.error ?? 'Authorization failed';
                deviceFlow = null;
                onComplete({ ok: false, error });
            }
        }
        catch (err) {
            // Network error — retry
            schedulePoll(notesDir, onComplete);
        }
    }, intervalMs);
}
function cancelDeviceFlow() {
    if (deviceFlow?.pollTimer)
        clearTimeout(deviceFlow.pollTimer);
    deviceFlow = null;
}
function disconnectGitHub() {
    // Cancel any pending pushes
    pushTimers.forEach((t) => clearTimeout(t));
    pushTimers.clear();
    syncSettings = { enabled: false };
    syncError = undefined;
    conflictCopies = undefined; // the notice belongs to the repo we disconnect from
    unencryptedCopies = undefined;
    conflictMerges = undefined;
    cachedRepoInfo = null;
    invalidateSeenHead();
    // Drop the journal + SHA cache — they describe the repo we just disconnected from.
    syncState = (0, syncState_1.emptySyncState)();
    view = null;
    ownStateSig = '';
    forgetOwnVersions();
    try {
        (0, syncStateFile_1.writeStateFile)(getSyncStatePath(), (0, syncState_1.serializeSyncState)(syncState), { fresh: true });
        if (notesDirPath)
            (0, diskBases_1.forgetAppStores)('github', notesDirPath);
    }
    catch (err) {
        console.error('[GitHubSync] failed to persist sync-state.json:', String(err));
    }
    setInitialPullStatus('pending');
    // settings.syncOrigin is deliberately KEPT: the notes on disk still came from
    // that repo, and reconnecting to another one must ask (syncOrigin.ts).
    const settings = readSettings();
    delete settings.githubSync;
    writeSettings(settings);
    refreshOriginGate(); // not connected → clear (emits if it was pending)
}
/** Groups notes-dir-relative paths by their note folder ('<dir>/<file>' → '<dir>'). */
function groupPathsByDir(paths) {
    const byDir = new Map();
    for (const p of paths) {
        const slash = p.indexOf('/');
        if (slash <= 0)
            continue;
        const dir = p.slice(0, slash);
        let list = byDir.get(dir);
        if (!list) {
            list = [];
            byDir.set(dir, list);
        }
        list.push(p);
    }
    return byDir;
}
/**
 * Every file of a note folder — `knownPaths` (listed remotely / cached as a
 * base) plus the '.md' files on disk — with its three shas: cached base,
 * remote (`remoteShaOf`) and local (null = absent / unreadable).
 */
function dirThreeWayShas(notesDir, dir, remoteShaOf, knownPaths, state) {
    const all = new Set(knownPaths);
    try {
        for (const f of fs_1.default.readdirSync(path_1.default.join(notesDir, dir))) {
            if (f.endsWith('.md'))
                all.add(`${dir}/${f}`);
        }
    }
    catch { /* folder gone locally */ }
    return [...all].map((p) => ({ path: p, base: (0, syncState_1.getCachedSha)(state, p), remote: remoteShaOf(p), local: localBlobSha(notesDir, p) }));
}
function readListingBases() {
    const own = { ...getState().shas };
    return {
        baseOf: (rel) => own[rel],
        movedFile: (rel) => own[rel] !== getState().shas[rel],
        movedUnder: (dir) => {
            const prefix = `${dir}/`;
            const { shas } = getState();
            return [...new Set([...Object.keys(own), ...Object.keys(shas)])].some((p) => p.startsWith(prefix) && own[p] !== shas[p]);
        },
        moved: (rel) => {
            const sha = getState().shas[rel];
            if (sha === undefined)
                delete own[rel];
            else
                own[rel] = sha;
        },
    };
}
/**
 * No unsynced edit of this note folder is known: its note.md is not newer than
 * the last sync (or there never was one). Used only for files with an unknown
 * base, together with their content being one GitHub once held.
 */
function localDirUntouchedSinceSync(notesDir, dir) {
    const lastSync = syncSettings?.lastSync ? Date.parse(syncSettings.lastSync) : null;
    if (lastSync === null)
        return true;
    try {
        const updated = parseUpdatedTimestamp(extractUpdatedTimestamp(fs_1.default.readFileSync(path_1.default.join(notesDir, dir, noteFormat_1.NOTE_MD), 'utf-8')));
        return updated !== null && updated <= lastSync;
    }
    catch {
        return false;
    }
}
/**
 * Conflict path of the GitHub pull for the note folder '<dir>' (see
 * planGithubDirConflict). A CONFLICT is merged file by file
 * (mergeGithubConflictDir → planGithubDirMerge, the same planner and merges
 * as the Cloud pull): sections both sides changed are merged item by item in
 * the note (both versions between ⚠️ markers where the same item was written
 * differently), note.md field by field with mergeAnchors, and whatever ends
 * different from GitHub goes up through the normal conditional push. Only
 * when it can't be merged (encrypted / unreadable anchor, missing anchor,
 * merge failure) the historical path below runs: the REMOTE version wins the
 * folder, and the local version is kept as a conflict copy when it differs —
 * the GitHub counterpart of the Cloud pull's copies (same helpers, same
 * notice). Also the path of a
 * FAST-FORWARD (only the remote moved — mirrored with no copy, whatever the
 * `updated:` timestamps say):
 *   0. Own remote mutations queued/in flight → deferred (they would land
 *      between the GETs and the writes).
 *   1. GET the remote anchor + every remote section — any failure → deferred.
 *      So is a lagging read of what an own PUT replaced (maybeLaggingRead), and a
 *      version this disk sent whose author can't be told now; one that is its own
 *      (BaseState.sent) is adopted as the base (adoptSentVersion).
 *      And a base of a file both sides changed whose blob can't be read now:
 *      merging without it would bring deleted lines back for good. Only a blob
 *      GitHub does not have (404) counts as an unknown base (two-way union).
 *      A file with no base at all: the remote version is taken when nothing
 *      says it was edited here (no pending upload, note.md not newer than the
 *      last sync) AND its local content is one GitHub once held; else it is
 *      merged two-way, which keeps both.
 *   2. From here on SYNCHRONOUS (no save, timer or queued mutation can
 *      interleave): re-check (mutations, own pushes since the listing, Cloud
 *      switched on mid-pull → deferred), re-read the local folder and re-plan
 *      (neither conflict nor fast-forward any more → deferred); the copy
 *      candidates are the local files changed since their base (or with an
 *      unknown base), none only while EVERY pending upsert under the folder is
 *      already `conflictCopied`; planConflictCopy against the remote contents (anchor
 *      without `updated:`). If needed: write the copy (throws → the caller's
 *      per-folder catch, the folder is left untouched), flag the ops
 *      `conflictCopied`, upload the copy through the normal path
 *      (schedulePushUnguarded — the first pull of a boot runs with the push
 *      gate closed) and record the notice.
 *   3. Write the remote folder wholesale (anchor first), delete the local
 *      sections the remote lacks, cache every remote blob as the new base.
 *   4. Settle: cancel the push timers under the folder and complete EVERY op
 *      under it (upserts/deletes, stale or not).
 */
async function resolveRemoteDirConflict(token, owner, repo, notesDir, dir, remoteFiles, treeSeq, needsFullReconcile, listing, listedSha) {
    const deferred = { status: 'deferred', filesWritten: 0 };
    if (hasPendingRemoteMutations())
        return deferred;
    const remote = new Map();
    // After MIXED_READ_DEFERRALS pulls in a row deferred for that (agents writing the
    // note every few seconds, a slow network), the files are read as the listing has
    // them — each blob by its sha: one version of the note, maybe a little older than
    // GitHub's now, which the conditional uploads that follow are judged against.
    const byListing = (mixedReadDeferrals.get(dir) ?? 0) >= MIXED_READ_DEFERRALS;
    for (const f of remoteFiles) {
        const rel = `${dir}/${f}`;
        const listed = listedSha(rel);
        // null = the GET failed (getRemoteFile swallows it) or the file vanished
        // since the listing — either way this pass can't mirror the folder.
        const file = byListing && listed !== undefined ? await getRemoteBlobAt(token, owner, repo, listed) : await getRemoteFile(token, owner, repo, rel);
        if (!file)
            return deferred;
        // Read one by one: a file written there between two reads (a command of the
        // CLI, another device) is not the version the listing has, and the folder
        // would mix two versions of the note — an agent.md newer than the line of
        // its task, whose state step 3b would then write into the block. The next
        // pull lists it again.
        if (listed !== undefined && file.sha !== listed) {
            mixedReadDeferrals.set(dir, (mixedReadDeferrals.get(dir) ?? 0) + 1);
            return deferred;
        }
        remote.set(rel, file);
    }
    mixedReadDeferrals.delete(dir);
    // A lagging read of what this device's own PUT has just replaced is not a change
    // of another device: the next pull decides. An own upload whose answer was lost
    // is its base (below).
    for (const [rel, file] of remote)
        if (maybeLaggingRead(rel, file.sha))
            return deferred;
    // Contents of the bases of the files both sides changed (the three-way merge),
    // by blob sha: a base that moves while this one waits is not mistaken for it.
    const baseContents = new Map();
    const missingBases = new Set();
    // Files without a base taken as unchanged here: path → the local blob they had.
    const untouched = new Map();
    {
        const sent = sentVersions();
        for (const [rel, file] of remote) {
            if (!sent[rel] || listing.movedFile(rel))
                continue;
            try {
                if (await adoptSentVersion(token, owner, repo, rel, file.sha, sent))
                    listing.moved(rel);
            }
            catch {
                return deferred; // who wrote it can not be told now: the next pull
            }
        }
        const state = getState();
        const cachedUnder = Object.keys(state.shas).filter((p) => p.startsWith(`${dir}/`));
        const pre = dirThreeWayShas(notesDir, dir, (rel) => remote.get(rel)?.sha ?? null, [...remote.keys(), ...cachedUnder], state);
        const mayBeUntouched = pre.some(syncState_1.isUnknownBaseConflict) && localDirUntouchedSinceSync(notesDir, dir);
        for (const p of pre) {
            if (p.local === null || p.remote === null)
                continue;
            const unknown = (0, syncState_1.isUnknownBaseConflict)(p);
            if (unknown ? !mayBeUntouched || (0, syncState_1.hasPendingUpsert)(state, p.path) : !(0, syncState_1.isThreeWayConflict)(p))
                continue;
            const sha = unknown ? p.local : p.base;
            // (Of an unknown base: was this text ever GITHUB's? Only it can say.)
            const blob = unknown ? await readRemoteBlob(token, owner, repo, sha) : await readBase(token, owner, repo, sha);
            if (blob.kind === 'failed')
                return deferred;
            if (unknown) {
                if (blob.kind === 'ok')
                    untouched.set(p.path, p.local);
            }
            else if (blob.kind === 'ok')
                baseContents.set(sha, blob.content);
            else
                missingBases.add(sha);
        }
    }
    // ── Synchronous from here on, under the note's lock (I3 of baseStore.ts). ──
    // Busy: another process is writing the note; the next pull decides.
    const res = (0, diskBases_1.withNoteLockNow)(dir, () => applyRemoteDir(notesDir, dir, remote, baseContents, missingBases, untouched, treeSeq, needsFullReconcile, listing));
    return res ? res.value : deferred;
}
/**
 * Does GitHub's note.md of `dir` leave out a section the local one lists, whose
 * file is on this disk and on GitHub in a version that is not its base here
 * (edited there since: proof that an edit beat the deletion)? An unchanged one
 * is a deletion on its way (note.md first, the file after): not this case.
 */
function dropsLiveSection(notesDir, dir, remote) {
    const remoteAnchor = remote.get(`${dir}/${noteFormat_1.NOTE_MD}`)?.content;
    let localAnchor;
    try {
        localAnchor = fs_1.default.readFileSync(path_1.default.join(notesDir, dir, noteFormat_1.NOTE_MD), 'utf-8');
    }
    catch {
        return false;
    }
    if (remoteAnchor === undefined || /^encryption:/m.test(remoteAnchor) || /^encryption:/m.test(localAnchor))
        return false;
    const listedThere = (0, cloudSyncLogic_1.listAnchorSectionFiles)(remoteAnchor);
    if (listedThere.length === 0)
        return false; // unreadable: not guessed
    const state = getState();
    const revived = revivedUnder(dir);
    return (0, cloudSyncLogic_1.listAnchorSectionFiles)(localAnchor).some((f) => {
        const rel = `${dir}/${f}`;
        const there = remote.get(rel);
        const base = (0, syncState_1.getCachedSha)(state, rel);
        const proof = revived.has(rel) || (base !== undefined && there !== undefined && there.sha !== base);
        return !listedThere.includes(f) && !(0, agentTasks_1.isAgentFilePath)(rel) && there !== undefined && proof && fs_1.default.existsSync(path_1.default.join(notesDir, dir, f));
    });
}
/**
 * Step 3b of the folder merge (agentStatesOfLines, cloudSyncLogic.ts) for a folder
 * the pull wrote as GitHub has it, without merging: agent.md with the state of
 * each task's line, as the Cloud pull leaves every folder (all of them go
 * through planThreeWayDir). A writer without that step (an older phone, an edit
 * on github.com) leaves a block that says otherwise than its line, and nothing
 * else would ever align them. The rule of agentDocWithLineStates stands: an
 * agent.md with ⚠️ marks or twin blocks is not rewritten. What it changes goes up
 * over the version just pulled (its base). Call it under the note's lock, after
 * the writes. Returns whether agent.md was rewritten.
 */
function alignPulledAgentDoc(notesDir, dir) {
    const dirPath = path_1.default.join(notesDir, dir);
    const agentRel = `${dir}/${agentTasks_1.AGENT_MD}`;
    let doc;
    let anchor;
    let files;
    try {
        doc = fs_1.default.readFileSync(path_1.default.join(dirPath, agentTasks_1.AGENT_MD), 'utf-8');
        anchor = fs_1.default.readFileSync(path_1.default.join(dirPath, noteFormat_1.NOTE_MD), 'utf-8');
        files = fs_1.default.readdirSync(dirPath).filter((f) => f.endsWith('.md') && f !== noteFormat_1.NOTE_MD && f !== agentTasks_1.AGENT_MD);
    }
    catch {
        return false; // no agent.md (or no note) here: nothing to align
    }
    if (/^encryption:/m.test(anchor))
        return false;
    const listed = (0, cloudSyncLogic_1.listAnchorSectionFiles)(anchor);
    const order = [...listed.filter((f) => files.includes(f)), ...files.filter((f) => !listed.includes(f)).sort()];
    const sections = order.map((f) => {
        try {
            return fs_1.default.readFileSync(path_1.default.join(dirPath, f), 'utf-8');
        }
        catch {
            return null;
        }
    });
    const next = (0, agentTasks_1.agentDocWithLineStates)(doc, sections);
    if (next === doc)
        return false;
    fs_1.default.writeFileSync(path_1.default.join(dirPath, agentTasks_1.AGENT_MD), next, 'utf-8');
    schedulePushUnguarded(agentRel, next);
    return true;
}
/** The section files of `dir` this disk wrote back over a deletion (BaseState.revived). */
function revivedUnder(dir) {
    return new Set(Object.keys(revivedMarksUnder(dir)));
}
function revivedMarksUnder(dir) {
    const prefix = `${dir}/`;
    return Object.fromEntries(Object.entries(baseView()?.store.read().revived ?? {}).filter(([rel]) => rel.startsWith(prefix)));
}
/** An own note.md landed on GitHub: the revived marks it settles go (revivedSettledBy). */
function settleRevivedByUpload(anchorRel, content, sha) {
    const dir = anchorRel.slice(0, anchorRel.indexOf('/'));
    const done = (0, cloudSyncLogic_1.revivedSettledBy)(dir, content, sha, revivedMarksUnder(dir));
    if (done.length > 0)
        saveBases((s) => done.map((rel) => (0, baseStore_1.clearRevived)(s, rel)).some(Boolean));
}
/** BaseState.revived after `dir` was reconciled (revivedChanges): `kept` written back over a deletion; `remoteAnchor` GitHub's note.md. */
function settleRevived(notesDir, dir, kept, remoteAnchor) {
    const anchorBase = (0, syncState_1.getCachedSha)(getState(), `${dir}/${noteFormat_1.NOTE_MD}`) ?? null;
    const r = (0, cloudSyncLogic_1.revivedChanges)({
        dir, revived: revivedMarksUnder(dir), kept, remoteAnchor, anchorBase, onDisk: (rel) => fs_1.default.existsSync(path_1.default.join(notesDir, rel)),
    });
    if (r.mark.length + r.clear.length === 0)
        return;
    saveBases((s) => {
        let moved = false;
        for (const rel of r.mark)
            moved = (0, baseStore_1.markRevived)(s, rel, { at: Date.now(), anchor: anchorBase }) || moved;
        for (const rel of r.clear)
            moved = (0, baseStore_1.clearRevived)(s, rel) || moved;
        return moved;
    });
}
/** The synchronous half of resolveRemoteDirConflict. */
function applyRemoteDir(notesDir, dir, remote, baseContents, missingBases, untouched, treeSeq, needsFullReconcile, listing) {
    const deferred = { status: 'deferred', filesWritten: 0 };
    lockedState();
    if (!basesFresh() ||
        hasPendingRemoteMutations() ||
        dirMutatedSince(dir, treeSeq) ||
        listing.movedUnder(dir) ||
        !(0, syncState_1.shouldRefreshSections)(needsFullReconcile, isCloudSyncEnabledFailClosed())) {
        return deferred;
    }
    const state = getState();
    const prefix = `${dir}/`;
    const cachedUnder = Object.keys(state.shas).filter((p) => p.startsWith(prefix));
    const paths = dirThreeWayShas(notesDir, dir, (rel) => remote.get(rel)?.sha ?? null, [...remote.keys(), ...cachedUnder], state)
        .map((p) => ((0, syncState_1.isUnknownBaseConflict)(p) && untouched.get(p.path) === p.local && !(0, syncState_1.hasPendingUpsert)(state, p.path)
        ? { ...p, base: untouched.get(p.path) }
        : p));
    // Edited (or its base moved, another pull) during the requests: the base it needs was not read.
    if (paths.some((p) => (0, syncState_1.isThreeWayConflict)(p) && p.local !== null && p.remote !== null &&
        !baseContents.has(p.base) && !missingBases.has(p.base))) {
        return deferred;
    }
    // Re-plan on the fresh local read: if the folder is neither a conflict nor a
    // fast-forward any more (e.g. local now equals remote), nothing to apply.
    let plan = (0, syncState_1.planGithubDirConflict)(state, dir, paths);
    if (!plan.conflict && !plan.fastForward) {
        if (!paths.some((p) => p.base !== undefined && p.remote !== p.base && p.local !== p.remote))
            return deferred;
        // Files taken as untouched next to one GitHub lacks (a section created
        // here): the folder can't just be mirrored.
        plan = { conflict: true, fastForward: false, copyCandidates: paths.filter((p) => p.local !== null && p.local !== p.base).map((p) => p.path) };
    }
    // Nor is GitHub's note.md taken whole when it drops a section listed here
    // whose file is still there: an edit beat that deletion (keepAliveSections) — merged.
    if (plan.fastForward && dropsLiveSection(notesDir, dir, remote))
        plan = { conflict: true, fastForward: false, copyCandidates: [] };
    if (plan.conflict) {
        const merged = mergeGithubConflictDir(notesDir, dir, paths, remote, baseContents);
        if (merged) {
            for (const rel of new Set([...remote.keys(), ...cachedUnder]))
                listing.moved(rel);
            return merged;
        }
        // Not mergeable → the historical path: remote folder + conflict copy.
    }
    let copy;
    // agent.md alone never asks for a conflict copy: the user does not see that
    // file, and the state of each task lives on its line (the blocks follow it).
    const candidates = plan.copyCandidates.filter((p) => !(0, agentTasks_1.isAgentFilePath)(p));
    if (candidates.length > 0) {
        const local = {};
        for (const rel of candidates) {
            try {
                local[rel] = fs_1.default.readFileSync(path_1.default.join(notesDir, rel), 'utf-8');
            }
            catch {
                local[rel] = null;
            }
        }
        const server = {};
        for (const [rel, file] of remote)
            server[rel] = file.content;
        if ((0, cloudSyncLogic_1.planConflictCopy)(candidates, local, server)) {
            const now = new Date();
            copy = (0, conflictCopy_1.writeConflictCopy)(notesDir, dir, conflictCopyLabel(), now);
            if ((0, syncState_1.journalMarkDirConflictCopied)(state, dir))
                persistState();
            for (const [name, content] of Object.entries(copy.files)) {
                schedulePushUnguarded(`${copy.dir}/${name}`, content);
            }
            conflictCopies = (0, conflictCopy_1.appendConflictCopyNotice)(conflictCopies, copy.title, now.toISOString());
        }
    }
    // Mirror the remote folder (note.md first, like every folder write).
    const localDirPath = path_1.default.join(notesDir, dir);
    fs_1.default.mkdirSync(localDirPath, { recursive: true });
    const anchorRel = `${dir}/${noteFormat_1.NOTE_MD}`;
    const order = [...remote.keys()].sort((a, b) => (a === anchorRel ? -1 : b === anchorRel ? 1 : 0));
    let filesWritten = 0;
    for (const rel of order) {
        const file = remote.get(rel);
        const target = path_1.default.join(notesDir, rel);
        let current = null;
        try {
            current = fs_1.default.readFileSync(target, 'utf-8');
        }
        catch { /* absent locally */ }
        if (current !== file.content) {
            fs_1.default.writeFileSync(target, file.content, 'utf-8');
            filesWritten++;
        }
    }
    // agent.md GitHub lacks stays unless it was DELETED there (it had a base and
    // has not changed here since): written here and not uploaded yet, a pull
    // must not take its reports. It goes up again below.
    let keptAgentFile = null;
    for (const lf of fs_1.default.readdirSync(localDirPath)) {
        if (!lf.endsWith('.md') || lf === noteFormat_1.NOTE_MD || remote.has(`${dir}/${lf}`))
            continue;
        if (lf === agentTasks_1.AGENT_MD && !(0, agentTasks_1.agentFileDeletedRemotely)((0, syncState_1.getCachedSha)(state, `${dir}/${lf}`), localBlobSha(notesDir, `${dir}/${lf}`))) {
            keptAgentFile = `${dir}/${lf}`;
            continue;
        }
        try {
            fs_1.default.unlinkSync(path_1.default.join(localDirPath, lf));
            filesWritten++;
        }
        catch { /* ignore */ }
    }
    // The remote blobs are now this device's bases; sections the remote lacks have none.
    for (const [rel, file] of remote) {
        keepBaseText(rel, file.content);
        (0, syncState_1.setCachedSha)(state, rel, file.sha);
    }
    for (const rel of cachedUnder)
        if (!remote.has(rel))
            delete state.shas[rel];
    // Settle: nothing pending under the folder may land after this.
    for (const key of [...pushTimers.keys()]) {
        if (key.startsWith(prefix)) {
            clearTimeout(pushTimers.get(key));
            pushTimers.delete(key);
        }
    }
    (0, syncState_1.journalCompleteDir)(state, dir);
    persistState();
    settleRevived(notesDir, dir, [], remote.get(anchorRel)?.content ?? null);
    for (const rel of new Set([...remote.keys(), ...cachedUnder]))
        listing.moved(rel);
    if (alignPulledAgentDoc(notesDir, dir))
        filesWritten++;
    if (keptAgentFile !== null) {
        // Its op (if any) was just completed with the rest of the folder's.
        try {
            schedulePushUnguarded(keptAgentFile, fs_1.default.readFileSync(path_1.default.join(notesDir, keptAgentFile), 'utf-8'));
        }
        catch { /* unreadable: its next local write uploads it */ }
    }
    return { status: 'resolved', filesWritten, copy };
}
/**
 * The merge of a conflicting folder (synchronous part of
 * resolveRemoteDirConflict, see planGithubDirMerge), or null when it can't be
 * merged — nothing was touched then. Executes: local writes (sections, then
 * note.md) and removes, the remote blobs as the new bases, every op under the folder
 * completed and timers cancelled, then the re-uploads of whatever ends
 * different from GitHub (normal conditional push on top of the remote sha)
 * and a journaled delete for a remote file the merge dropped here.
 */
function mergeGithubConflictDir(notesDir, dir, paths, remote, baseContents) {
    const state = getState();
    const prefix = `${dir}/`;
    // A file that exists but can't be read (EBUSY from OneDrive / an antivirus…)
    // must not pass for "deleted here" — the merge would unlist it and journal a
    // remote delete. Not merged then: the historical path (conflict copy).
    let unreadable = false;
    const files = paths.map((p) => {
        let local = null;
        try {
            local = fs_1.default.readFileSync(path_1.default.join(notesDir, p.path), 'utf-8');
        }
        catch (err) {
            if (err?.code !== 'ENOENT')
                unreadable = true;
        }
        return {
            path: p.path,
            base: p.base,
            remote: remote.get(p.path) ?? null,
            local,
            localSha: local === null ? null : (0, mirrorPlan_1.gitBlobSha)(local),
            baseContent: (p.base !== undefined ? baseContents.get(p.base) : undefined) ?? null,
        };
    });
    if (unreadable)
        return null;
    let merge;
    try {
        merge = (0, githubMerge_1.planGithubDirMerge)({ dir, files, labels: conflictMarkerLabels(), nowIso: new Date().toISOString(), revived: revivedUnder(dir) });
    }
    catch (err) {
        console.warn('[GitHubSync] merge of a conflicting note failed — keeping a conflict copy instead:', String(err));
        return null;
    }
    if (!merge)
        return null;
    let filesWritten = 0;
    for (const rel of merge.removes) {
        try {
            fs_1.default.unlinkSync(path_1.default.join(notesDir, rel));
            filesWritten++;
        }
        catch { /* already gone */ }
    }
    for (const w of merge.writes) {
        fs_1.default.writeFileSync(path_1.default.join(notesDir, w.relPath), w.content, 'utf-8');
        filesWritten++;
    }
    // The remote blobs are the bases now (the merged files go up on top of them).
    const cachedUnder = Object.keys(state.shas).filter((p) => p.startsWith(prefix));
    for (const [rel, file] of remote) {
        keepBaseText(rel, file.content);
        (0, syncState_1.setCachedSha)(state, rel, file.sha);
    }
    for (const rel of cachedUnder)
        if (!remote.has(rel))
            delete state.shas[rel];
    for (const key of [...pushTimers.keys()]) {
        if (key.startsWith(prefix)) {
            clearTimeout(pushTimers.get(key));
            pushTimers.delete(key);
        }
    }
    (0, syncState_1.journalCompleteDir)(state, dir);
    // A remote file the merge left deleted here (a local deletion over an
    // unchanged remote file): the drain deletes it (conditional on the new base).
    const nowIso = new Date().toISOString();
    for (const rel of remote.keys()) {
        if (!(rel in merge.final))
            (0, syncState_1.journalRecord)(state, rel, 'delete', nowIso);
    }
    persistState();
    settleRevived(notesDir, dir, merge.revived, remote.get(`${prefix}${noteFormat_1.NOTE_MD}`)?.content ?? null);
    // Sections first, note.md last: the anchor never lists a file GitHub lacks.
    const anchorRel = `${prefix}${noteFormat_1.NOTE_MD}`;
    const ups = Object.entries(merge.final).filter(([rel, content]) => remote.get(rel)?.content !== content);
    ups.sort(([a], [b]) => (a === anchorRel ? 1 : b === anchorRel ? -1 : 0));
    for (const [rel, content] of ups)
        schedulePushUnguarded(rel, content);
    const anchorContent = merge.final[anchorRel];
    // Not announced for agent.md alone: the user never sees that file, and its
    // reader resolves the ⚠️ marks of a header by itself (parseAgentDoc).
    const conflictMergeTitle = (0, agentTasks_1.userFacingSectionFiles)(merge.conflictMarkerSections).length > 0 && anchorContent !== undefined
        ? (0, cloudSyncLogic_1.anchorTitle)(anchorContent)
        : undefined;
    if (conflictMergeTitle !== undefined) {
        conflictMerges = (0, conflictCopy_1.appendConflictCopyNotice)(conflictMerges, conflictMergeTitle, new Date().toISOString());
    }
    return { status: 'resolved', filesWritten, conflictMergeTitle };
}
// Folders GitHub holds in part (files but no note.md) as the last pulls saw
// them: dir → what was left and since when it has not changed.
const partialDirsSeen = new Map();
const PARTIAL_DIR_WAIT_MS = 60000;
/**
 * Uploads a note folder GitHub lacks (in full, or except `present`): sections
 * first, note.md last. The bases of those files are of a note that was deleted
 * there: dropped, they are new files again (a version another device puts back
 * meanwhile is merged, never overwritten).
 */
function restoreRemoteDir(notesDir, dir, present = new Set()) {
    const state = getState();
    let rels;
    try {
        rels = fs_1.default.readdirSync(path_1.default.join(notesDir, dir)).filter((f) => f.endsWith('.md')).map((f) => `${dir}/${f}`);
    }
    catch {
        return;
    }
    rels = rels.filter((rel) => !present.has(rel));
    if (rels.every((rel) => pushTimers.has(rel) && (0, syncState_1.getCachedSha)(state, rel) === undefined))
        return; // already on its way
    const anchorRel = `${dir}/${noteFormat_1.NOTE_MD}`;
    rels.sort((a, b) => Number(a === anchorRel) - Number(b === anchorRel));
    for (const rel of rels) {
        let content;
        try {
            content = fs_1.default.readFileSync(path_1.default.join(notesDir, rel), 'utf-8');
        }
        catch {
            continue; // unreadable now: the next pull schedules it again
        }
        delete state.shas[rel];
        schedulePushUnguarded(rel, content);
    }
    persistState();
}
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
// Branch head the last complete AUTO pull reconciled (githubAutoPull.ts). In
// memory only: after a restart the first tick pulls in full. `seenHeadEpoch`
// moves on every invalidation, so a pull that was running meanwhile does not
// confirm a head for a state that no longer exists.
let seenHead = null;
let seenHeadEpoch = 0;
/**
 * Forgets the confirmed head: the next auto tick pulls in full. Called when the
 * local sync state stops describing what that pull reconciled — disconnect,
 * journal/sha cache reset, a full reconcile requested. Another repo or branch
 * needs no call (the key differs).
 */
function invalidateSeenHead() {
    seenHead = null;
    seenHeadEpoch++;
}
/**
 * The auto-sync tick's pull (main.ts startAutoSync). Reads the branch head
 * first — with the ETag of the last answer while a complete pull is recent —
 * and only pulls when it moved, or when a full pull is due anyway
 * (planAutoPull). The head read BEFORE the pull is confirmed only if that pull
 * finished complete (headToConfirm); our own pushes are never confirmed, so a
 * commit from another device between them can't be hidden. Manual pulls and
 * every other caller keep using pullNotes directly.
 */
async function autoPullNotes(notesDir) {
    if (pullsInFlight > 0)
        return { kind: 'busy' };
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo) {
        return { kind: 'pulled', result: await pullNotes(notesDir) };
    }
    let token;
    let branch;
    try {
        token = decryptToken(s.encryptedToken);
        branch = await getDefaultBranch(token, s.owner, s.repo);
    }
    catch {
        // Same failure the pull meets (and reports) right away.
        return { kind: 'pulled', result: await pullNotes(notesDir) };
    }
    const key = (0, githubAutoPull_1.remoteHeadKey)(s.owner, s.repo, branch);
    const epoch = seenHeadEpoch;
    const seen = seenHead;
    const plan = (0, githubAutoPull_1.planAutoPull)({
        seen,
        key,
        now: Date.now(),
        mustReconcile: s.needsFullReconcile === true || initialPullStatus !== 'ok',
    });
    const head = await fetchRemoteHead(token, s.owner, s.repo, branch, plan.kind === 'check' ? plan.etag : undefined);
    if (plan.kind === 'check' && seen && !(0, githubAutoPull_1.headChanged)(seen, head)) {
        // Same commit with a fresh ETag (a 200): keep it for the next 304.
        if (head.status === 200 && head.etag && seenHead === seen && seenHeadEpoch === epoch) {
            seenHead = { ...seen, etag: head.etag };
        }
        return { kind: 'unchanged' };
    }
    if (pullsInFlight > 0)
        return { kind: 'busy' };
    const result = await pullNotes(notesDir);
    const confirmed = (0, githubAutoPull_1.headToConfirm)(head, result);
    if (seenHeadEpoch === epoch) {
        seenHead = confirmed ? { key, ...confirmed, pulledAt: Date.now() } : null;
    }
    return { kind: 'pulled', result };
}
async function pullNotesNow(notesDir) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo) {
        return { pulled: 0, deleted: 0, errors: [], updatedFiles: [], hadDeletions: false, hadMetadataChanges: false };
    }
    let token;
    try {
        token = decryptToken(s.encryptedToken);
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const userFacingError = `Failed to decrypt GitHub token. Please reconnect GitHub sync. (${msg})`;
        syncError = userFacingError;
        if (initialPullStatus === 'pending')
            setInitialPullStatus('failed');
        syncHistory.record(0, false);
        return {
            pulled: 0,
            deleted: 0,
            errors: [userFacingError],
            updatedFiles: [],
            hadDeletions: false,
            hadMetadataChanges: false,
        };
    }
    notesDirPath = notesDir;
    // The repo's numeric id first (the same GET the tree listing needs for the
    // default branch — cached, so no extra request): the origin gate compares by
    // id, which survives a renamed repo. Offline it fails here and the gate
    // compares by name; the listing below then fails the same way.
    let repoInfoError;
    try {
        const info = await getRepoInfo(token, s.owner, s.repo);
        if (info.id !== undefined)
            recordRepoId(s.owner, s.repo, info.id);
    }
    catch (err) {
        repoInfoError = err;
    }
    // The notes dir belongs to another remote (or settings.json is unreadable):
    // no pull until the user chooses. `incomplete` keeps the temporary-note
    // expiry from treating this as a clean pull; initialPullStatus stays pending.
    if (refreshOriginGate() !== 'clear') {
        return { pulled: 0, deleted: 0, errors: [], updatedFiles: [], hadDeletions: false, hadMetadataChanges: false, incomplete: true };
    }
    // Re-read AFTER the gate: if it just adopted another remote ("changed-empty")
    // it reset lastSync / needsFullReconcile — the snapshot `s` still holds the
    // previous remote's lastSync, which would arm the deletion rule against it.
    const live = syncSettings ?? s;
    let pulled = 0;
    let deleted = 0;
    // Files this pull changed on disk (written or removed) — for the activity history.
    let filesDown = 0;
    const errors = [];
    const updatedFiles = [];
    let hadMetadataChanges = false;
    // Set when this pass silently skipped something it should have reconciled (see
    // SyncPullResult.incomplete). Deliberately NOT an `errors` entry: those are shown
    // verbatim in Settings → Sync, and a transient GET failure isn't user-actionable.
    let incomplete = false;
    const previousLastSync = live.lastSync;
    // Read the one-shot reconcile flag BEFORE the pull touches the settings: this
    // pull must not trust `lastSync` (GitHub was paused while Cloud was on).
    const needsFullReconcile = live.needsFullReconcile === true;
    const state = getState();
    let stateChanged = false;
    notesDirPath = notesDir;
    // Own pushes that land after the tree listing below must not be compared with
    // (nor cached as) the listed blobs, which are older — see noteOwnRemoteMutation.
    lockedState(); // the bases as they are now, before the listing (and what an earlier version left)
    const treeSeq = beginListing();
    const listing = readListingBases();
    const cachePulled = (relPath, sha) => {
        if (mutatedSince(relPath, treeSeq) || listing.movedFile(relPath))
            return;
        if ((0, syncState_1.setCachedSha)(state, relPath, sha))
            stateChanged = true;
        listing.moved(relPath);
    };
    let conflictCopiesMade = 0;
    let conflictMergesMade = 0;
    let basesSavedAt = 0;
    try {
        if (repoInfoError !== undefined)
            throw repoInfoError;
        const { blobs, truncated } = await fetchRemoteTree(token, s.owner, s.repo);
        // A truncated listing may be missing note folders entirely.
        if (truncated)
            incomplete = true;
        const treeShaByPath = new Map(blobs.map((b) => [b.path, b.sha]));
        const remoteNoteDirs = groupRemoteNoteDirs(blobs);
        // Note files of folders GitHub holds WITHOUT a note.md: a deletion under way
        // on another device, or what is left of one that crossed an edit.
        const partialRemoteDirs = new Map();
        for (const b of blobs) {
            if (!(0, syncState_1.isNoteFilePath)(b.path))
                continue;
            const dir = b.path.slice(0, b.path.indexOf('/'));
            if (!remoteNoteDirs.has(dir))
                partialRemoteDirs.set(dir, [...(partialRemoteDirs.get(dir) ?? []), b.path]);
        }
        const remoteHasMarker = blobs.some((b) => b.path === noteFormat_1.FORMAT_MARKER_FILE);
        const remoteHasFlatNotes = rootFlatNoteBlobs(blobs).length > 0;
        // Transition guard: while the remote is still (partly) on format v1 — flat
        // .md files present and no v2 marker — the pull is ADDITIVE ONLY. The
        // deletion rule below would otherwise wipe freshly-migrated local folders
        // that the remote simply doesn't have yet.
        const remoteIsV2 = remoteHasMarker && !remoteHasFlatNotes;
        // Same-version section refresh (planSectionRefresh) only while GitHub is NOT
        // a stale mirror (Cloud on / full reconcile pending) — shouldRefreshSections.
        // Re-checked right before any refresh write, as late as possible.
        const sectionRefreshAllowed = (0, syncState_1.shouldRefreshSections)(needsFullReconcile, isCloudSyncEnabledFailClosed());
        // Conflict path (three-way check per file — planGithubDirConflict): only
        // while GitHub is the ACTIVE provider, i.e. exactly when the section refresh
        // is allowed. As a stale mirror of NoteFlow Cloud (or with a full reconcile
        // pending) the pull keeps its historical behaviour — no conflict copies.
        const conflictsAllowed = sectionRefreshAllowed;
        const cachedPathsByDir = conflictsAllowed ? groupPathsByDir(Object.keys(state.shas)) : new Map();
        // Caches a remote blob the historical rule did NOT apply (local kept).
        // While GitHub is active, never when the local file is not that blob: it
        // would mark a remote version this disk never held as reconciled and the
        // next local edit would PUT over it. Left uncached, that edit's push is
        // held back and the pull resolves the folder.
        const cacheKeptLocal = (relPath, sha) => {
            if (conflictsAllowed && (0, syncState_1.getCachedSha)(state, relPath) !== sha && localBlobSha(notesDir, relPath) !== sha)
                return;
            cachePulled(relPath, sha);
        };
        // ⚠️ One-time repair (planEmptyFileRepair): files a build before the 1 MB
        // Contents API fix wrote EMPTY while caching their real sha. Re-downloaded
        // whatever the journal says (their pending upsert — possibly the empty
        // content the old pull queued — is dropped), BEFORE the folder loop so the
        // conflict path sees them reconciled. Only while GitHub is the active
        // provider (same gate as the section refresh). The flag is set only when
        // the listing was complete and every candidate was restored; until then
        // the push holds back empty uploads over non-empty remotes
        // (shouldHoldBackEmptyUpload) and the next pull tries again.
        if (conflictsAllowed && !state.emptyFileRepairDone) {
            const syncedBlobs = blobs.filter((b) => {
                const slash = b.path.indexOf('/');
                if (slash < 0)
                    return METADATA_FILENAMES.includes(b.path);
                return (0, syncState_1.isNoteFilePath)(b.path) && remoteNoteDirs.has(b.path.slice(0, slash));
            });
            const localSize = (rel) => {
                try {
                    const st = fs_1.default.statSync(path_1.default.join(notesDir, rel));
                    return st.isFile() ? st.size : null;
                }
                catch {
                    return null;
                }
            };
            let repairComplete = !truncated;
            for (const blob of (0, syncState_1.planEmptyFileRepair)(state, syncedBlobs, localSize)) {
                const file = mutatedSince(blob.path, treeSeq) ? null : await getRemoteFile(token, s.owner, s.repo, blob.path);
                // null, or the remote moved since the listing: retried on the next pull.
                if (!file || file.sha !== blob.sha) {
                    repairComplete = false;
                    incomplete = true;
                    continue;
                }
                // Synchronous from here: a save that landed during the GET wins.
                if (localSize(blob.path) !== 0 || !(0, syncState_1.shouldRefreshSections)(needsFullReconcile, isCloudSyncEnabledFailClosed())) {
                    repairComplete = false;
                    continue;
                }
                fs_1.default.writeFileSync(path_1.default.join(notesDir, blob.path), file.content, 'utf-8');
                filesDown++;
                cachePulled(blob.path, blob.sha);
                if ((0, syncState_1.journalComplete)(state, blob.path, 'upsert'))
                    stateChanged = true;
                const slash = blob.path.indexOf('/');
                if (slash < 0) {
                    hadMetadataChanges = true;
                }
                else {
                    const dirPath = path_1.default.join(notesDir, blob.path.slice(0, slash));
                    if (!updatedFiles.includes(dirPath)) {
                        updatedFiles.push(dirPath);
                        pulled++;
                    }
                }
                console.warn(`[GitHubSync] restored ${blob.path}: it had been emptied by an earlier sync`);
            }
            if (repairComplete) {
                state.emptyFileRepairDone = true;
                stateChanged = true;
            }
        }
        // Pull each remote note directory: by file against the bases (conflict path
        // below); without a base of its note.md, the note dir is the unit: note.md's
        // `updated:` decides, and a newer remote wins WHOLESALE (all its section
        // files mirrored, stale local sections removed).
        const sent = sentVersions(); // (read once: a version sent since only waits for the next pull)
        // Folders `noteflow delete` removed here and has not deleted on GitHub yet: not brought back.
        const cliDeleting = (0, diskBases_1.cliPendingDirDeletes)({ backend: 'github', owner: s.owner, repo: s.repo, notesDir });
        // Folders with something journaled here (an encryption not up yet has its note.md and deletions there).
        const journaledDirs = new Set(Object.keys(state.ops).filter((k) => k.includes('/')).map((k) => k.slice(0, k.indexOf('/'))));
        let folders = 0;
        for (const [dir, allRemoteFilesInDir] of remoteNoteDirs) {
            // The pull runs in the main process: the window and its IPC get their turn now and then.
            if (++folders % PULL_YIELD_EVERY === 0)
                await yieldToEvents();
            try {
                // Journal guard: a pending remote deleteDir means this dir was deleted
                // locally but the remote delete hasn't landed — pulling it would
                // resurrect the note.
                if ((0, syncState_1.shouldPullSkipDir)(state, dir))
                    continue;
                const deleting = cliDeleting.get(dir);
                if (deleting && !fs_1.default.existsSync(path_1.default.join(notesDir, dir)) &&
                    (0, diskBases_1.cliDeletionStands)(deleting, new Map([...allRemoteFilesInDir].map((f) => [`${dir}/${f}`, treeShaByPath.get(`${dir}/${f}`) ?? '']))))
                    continue;
                const anchorRel = `${dir}/${noteFormat_1.NOTE_MD}`;
                const anchorTreeSha = treeShaByPath.get(anchorRel);
                // (Only for a folder that moved there or has something journaled here: the steady state reads nothing.)
                const encryptionMayCross = journaledDirs.has(dir) ||
                    [...allRemoteFilesInDir].some((f) => (0, syncState_1.getCachedSha)(state, `${dir}/${f}`) !== treeShaByPath.get(`${dir}/${f}`));
                const localAnchorSha = encryptionMayCross ? localBlobSha(notesDir, anchorRel) : null;
                // Encrypted here and not up yet (of a plain base), GitHub's note.md being a
                // plain one — its base, or one that moved since: the encryption wins. Its
                // upload goes on top of that version (settleAnchorUpload) and its section
                // deletions, conditioned to what it encrypted, keep apart unencrypted an
                // edit made there. The folder is not resolved now (that would turn it
                // remote and put the encryption in a copy, for a section changed there):
                // the upload is armed again for the drain.
                if (anchorTreeSha && localAnchorSha !== null && localAnchorSha !== anchorTreeSha && isEncryptedNoteDir(notesDir, anchorRel)) {
                    const base = (0, syncState_1.getCachedSha)(state, anchorRel);
                    if (base !== undefined && base !== localAnchorSha && !dirMutatedSince(dir, treeSeq)) {
                        const baseBlob = await readBase(token, s.owner, s.repo, base);
                        const remoteAnchor = baseBlob.kind !== 'ok' || /^encryption:/m.test(baseBlob.content) ? null
                            : base === anchorTreeSha ? { content: baseBlob.content }
                                : await getRemoteFile(token, s.owner, s.repo, anchorRel);
                        let localAnchor = null;
                        try {
                            localAnchor = fs_1.default.readFileSync(path_1.default.join(notesDir, anchorRel), 'utf-8');
                        }
                        catch { /* unreadable: resolved below */ }
                        // (Only when that upload will go up — the same decision it takes then.)
                        const goesUp = remoteAnchor !== null && baseBlob.kind === 'ok' && localAnchor !== null && (0, cloudSyncLogic_1.planRefusedAnchorUpload)({
                            local: localAnchor, remote: remoteAnchor.content, baseHash: (0, cloudSyncLogic_1.hashForBase)(anchorRel, baseBlob.content), baseContent: baseBlob.content, nowIso: new Date().toISOString(),
                        }).kind === 'upload';
                        if (goesUp) {
                            const op = state.ops[anchorRel];
                            if ((!op || op.op !== 'upsert' || op.stale) && (0, syncState_1.journalRecord)(state, anchorRel, 'upsert', new Date().toISOString()))
                                stateChanged = true;
                            incomplete = true;
                            continue;
                        }
                    }
                }
                // Encrypted here and, the same, on GitHub: a plain section file next to it
                // that this disk never held (not here, no base, no deletion journaled) is
                // not part of what was encrypted here — a section created, or written back
                // over a deletion, on another device. Its deletion is journaled: refused
                // (this disk never held it), the drain keeps it apart, unencrypted
                // (recoverSectionOfEncryptedNote).
                if (anchorTreeSha && localAnchorSha !== null && localAnchorSha === anchorTreeSha && isEncryptedNoteDir(notesDir, anchorRel)) {
                    for (const f of allRemoteFilesInDir) {
                        const rel = `${dir}/${f}`;
                        if (rel === anchorRel || (0, agentTasks_1.isAgentFilePath)(rel) || state.ops[rel] || (0, syncState_1.getCachedSha)(state, rel) !== undefined)
                            continue;
                        if (fs_1.default.existsSync(path_1.default.join(notesDir, rel)))
                            continue;
                        if ((0, syncState_1.journalRecord)(state, rel, 'delete', new Date().toISOString()))
                            stateChanged = true;
                    }
                }
                // Encrypted here and, the same, on GitHub: the plain sections still to
                // be deleted there are the journal's (recoverSectionOfEncryptedNote),
                // never brought back next to the ciphertext.
                const leftToDelete = new Set([...allRemoteFilesInDir].map((f) => `${dir}/${f}`).filter((rel) => {
                    const op = rel === anchorRel ? undefined : state.ops[rel];
                    return op?.op === 'delete' && !op.stale && isEncryptedNoteDir(notesDir, rel) && localBlobSha(notesDir, anchorRel) === anchorTreeSha;
                }));
                const remoteFilesInDir = new Set([...allRemoteFilesInDir].filter((f) => !leftToDelete.has(`${dir}/${f}`)));
                const localDirPath = path_1.default.join(notesDir, dir);
                const localAnchorPath = path_1.default.join(localDirPath, noteFormat_1.NOTE_MD);
                const sectionBlobs = [];
                for (const f of remoteFilesInDir) {
                    if (f === noteFormat_1.NOTE_MD)
                        continue;
                    const sha = treeShaByPath.get(`${dir}/${f}`);
                    if (sha)
                        sectionBlobs.push({ path: `${dir}/${f}`, sha });
                }
                // Section files the LOCAL anchor lists (read lazily: only when a section
                // blob is not cached yet) — unlisted remote sections are never refreshed.
                let listedLocally = null;
                const isListedLocally = (rel) => {
                    if (!listedLocally) {
                        try {
                            const files = (0, cloudSyncLogic_1.listAnchorSectionFiles)(fs_1.default.readFileSync(localAnchorPath, 'utf-8'));
                            listedLocally = new Set(files.map((f) => `${dir}/${f}`));
                        }
                        catch {
                            listedLocally = new Set();
                        }
                    }
                    return listedLocally.has(rel);
                };
                // Section blobs not reconciled yet (planSectionRefresh). The ones the
                // local file already matches are cached right away, without a request.
                const planSections = () => {
                    const plan = (0, syncState_1.planSectionRefresh)(state, sectionBlobs, (rel) => localBlobSha(notesDir, rel), {
                        refreshAllowed: sectionRefreshAllowed,
                        isListedLocally,
                    });
                    for (const blob of plan.adopt)
                        cachePulled(blob.path, blob.sha);
                    return plan.changed;
                };
                // ⚠️ Conflict path (QA B3): some file of this folder changed BOTH here
                // and on GitHub since this device last reconciled it (three-way check
                // against the cached base), or a push/delete of it was already held
                // back (stale op). The historical rule below ("local strictly newer →
                // keep local") would let the next push overwrite the remote edit.
                // Evaluated only when a listed blob differs from its cached base (or a
                // cached one vanished) or a stale op exists — no disk reads in the
                // steady state — and only for a folder that still exists locally (no
                // local version = nothing to keep, the historical flow handles it).
                // Skipped for a folder this device mutated after the listing: its tree
                // shas are older than its cached bases (the push side guards it).
                if (conflictsAllowed && anchorTreeSha && !dirMutatedSince(dir, treeSeq)) {
                    const cachedPaths = (cachedPathsByDir.get(dir) ?? []).filter((p) => !leftToDelete.has(p));
                    // The listing still shows what this device's own PUT has just
                    // replaced (or lacks what it created): not a change made there.
                    if ([anchorRel, ...sectionBlobs.map((b) => b.path), ...cachedPaths].some((p) => maybeLaggingRead(p, treeShaByPath.get(p) ?? null))) {
                        incomplete = true;
                        continue;
                    }
                    // Only a file whose listed blob is not its base, and only when this disk sent something of it.
                    let undecided = false;
                    for (const p of [anchorRel, ...sectionBlobs.map((b) => b.path)]) {
                        const sha = treeShaByPath.get(p);
                        if (sha === undefined || !sent[p] || (0, syncState_1.getCachedSha)(state, p) === sha || listing.movedFile(p))
                            continue;
                        try {
                            if (await adoptSentVersion(token, s.owner, s.repo, p, sha, sent))
                                listing.moved(p);
                        }
                        catch {
                            undecided = true; // who wrote it can not be told now: the next pull
                        }
                    }
                    if (undecided) {
                        incomplete = true;
                        continue;
                    }
                    const treeMoved = (0, syncState_1.getCachedSha)(state, anchorRel) !== anchorTreeSha ||
                        sectionBlobs.some((b) => (0, syncState_1.getCachedSha)(state, b.path) !== b.sha) ||
                        cachedPaths.some((p) => !treeShaByPath.has(p));
                    // A base another process moved meanwhile: what was listed may be older than it.
                    if (treeMoved && listing.movedUnder(dir)) {
                        incomplete = true;
                        continue;
                    }
                    if ((treeMoved || (0, syncState_1.hasStaleOpUnder)(state, dir)) && fs_1.default.existsSync(localAnchorPath)) {
                        const paths = dirThreeWayShas(notesDir, dir, (rel) => treeShaByPath.get(rel) ?? null, [anchorRel, ...sectionBlobs.map((b) => b.path), ...cachedPaths], state);
                        // A file whose local content already IS the listed blob is
                        // reconciled whatever the cache said (e.g. an own push of an older
                        // build that never cached it): adopt it as the base, no request.
                        for (const p of paths) {
                            if (p.remote !== null && p.local === p.remote && p.base !== p.remote)
                                cachePulled(p.path, p.remote);
                        }
                        // Conflict, or FAST-FORWARD (only the remote moved, every local file
                        // still at its base): both mirror the remote folder through the
                        // same path — the fast-forward without a copy and whatever the
                        // `updated:` timestamps say (clock skew, a web-UI edit that kept
                        // `updated` would otherwise keep local, cache the remote sha and let
                        // the next local edit PUT over the remote change).
                        const dirPlan = (0, syncState_1.planGithubDirConflict)(state, dir, paths);
                        if (dirPlan.conflict || dirPlan.fastForward) {
                            const res = await resolveRemoteDirConflict(token, s.owner, s.repo, notesDir, dir, remoteFilesInDir, treeSeq, needsFullReconcile, listing, (rel) => treeShaByPath.get(rel));
                            if (res.status === 'deferred') {
                                // In-flight mutations or a failed GET: nothing was touched;
                                // the next pull retries (the stale ops keep the drain off it).
                                incomplete = true;
                                continue;
                            }
                            filesDown += res.filesWritten;
                            if (res.conflictMergeTitle !== undefined)
                                conflictMergesMade++;
                            if (res.copy) {
                                conflictCopiesMade++;
                                updatedFiles.push(res.copy.dirPath); // renderer + AI index pick the new note up
                                filesDown += Object.keys(res.copy.files).length;
                                pulled++;
                            }
                            updatedFiles.push(localDirPath);
                            pulled++;
                            continue;
                        }
                    }
                }
                // SHA cache: if the anchor blob is exactly the one we already
                // reconciled, the note didn't change remotely — skip the dir without
                // any GET... unless a SECTION blob changed: the push uploads note.md
                // and its sections in separate commits, so a pull in between applied
                // the new anchor with the old sections and cached the anchor sha.
                // Checking the section shas too costs no request in the steady state.
                let changedSections = null;
                if (anchorTreeSha && (0, syncState_1.getCachedSha)(state, anchorRel) === anchorTreeSha) {
                    // Gone locally: keep the historical skip (never resurrect it from here).
                    if (!fs_1.default.existsSync(localAnchorPath))
                        continue;
                    changedSections = planSections();
                    if (changedSections.length === 0)
                        continue;
                }
                const remoteAnchor = await getRemoteFile(token, s.owner, s.repo, anchorRel);
                if (!remoteAnchor) {
                    // The anchor IS in the tree, so null means the GET failed (getRemoteFile
                    // swallows network/403/5xx) — this folder was not reconciled.
                    incomplete = true;
                    continue;
                }
                const localExists = fs_1.default.existsSync(localAnchorPath);
                // The local anchor the decision below is based on (null = absent) —
                // re-checked right before a wholesale write.
                const localAnchorRaw = localExists ? fs_1.default.readFileSync(localAnchorPath, 'utf-8') : null;
                const localSectionShas = () => sectionBlobs.map((b) => localBlobSha(notesDir, b.path)).join(' ');
                const localSectionsRead = localSectionShas();
                const localUpdatedTs = localAnchorRaw !== null
                    ? parseUpdatedTimestamp(extractUpdatedTimestamp(localAnchorRaw))
                    : null;
                const remoteUpdatedTs = parseUpdatedTimestamp(extractUpdatedTimestamp(remoteAnchor.content));
                const remoteNotNewer = localUpdatedTs !== null && remoteUpdatedTs !== null && remoteUpdatedTs <= localUpdatedTs;
                // Anchor not applied: local is newer or equal (or the anchor was already
                // reconciled). Decision made, so remember this remote blob as reconciled
                // (skip it without a GET until it changes remotely again).
                if (changedSections !== null || (localExists && remoteNotNewer)) {
                    if (anchorTreeSha)
                        cacheKeptLocal(anchorRel, anchorTreeSha);
                    changedSections ?? (changedSections = planSections());
                    if (changedSections.length === 0)
                        continue;
                    if (localUpdatedTs !== null && localUpdatedTs === remoteUpdatedTs) {
                        // Late re-check: Cloud switched on mid-pull makes GitHub a stale
                        // mirror again (shouldRefreshSections) — historical skip, no cache.
                        if (!(0, syncState_1.shouldRefreshSections)(needsFullReconcile, isCloudSyncEnabledFailClosed()))
                            continue;
                        // SAME version on both sides (same `updated`): download only the
                        // sections whose blob changed — the loose-section rule of the Cloud
                        // pull (shouldApplyRemoteSection: section of this version >= local).
                        // Pending local upserts/deletes were already left out by the plan.
                        // Only over the version this disk last synced (or no file): what another
                        // process of this computer wrote — the CLI, before or during the GET —
                        // is never replaced by the version it was made from.
                        const replaceable = (rel) => {
                            const here = localBlobSha(notesDir, rel);
                            return here === null || here === listing.baseOf(rel);
                        };
                        let wrote = 0;
                        for (const blob of changedSections) {
                            const remoteSection = replaceable(blob.path) ? await getRemoteFile(token, s.owner, s.repo, blob.path) : null;
                            const written = remoteSection && (0, diskBases_1.withNoteLockNow)(dir, () => {
                                lockedState();
                                if (!basesFresh() || !replaceable(blob.path) || listing.movedFile(blob.path))
                                    return false;
                                fs_1.default.writeFileSync(path_1.default.join(notesDir, blob.path), remoteSection.content, 'utf-8');
                                keepBaseText(blob.path, remoteSection.content);
                                cachePulled(blob.path, remoteSection.sha);
                                saveBases();
                                return true;
                            });
                            if (!written || !written.value) {
                                incomplete = true; // not cached → retried on the next pull
                                continue;
                            }
                            filesDown++;
                            wrote++;
                        }
                        if (wrote > 0) {
                            // (Busy: another process is writing the note — whatever it writes keeps the two aligned.)
                            if ((0, diskBases_1.withNoteLockNow)(dir, () => alignPulledAgentDoc(notesDir, dir))?.value)
                                filesDown++;
                            updatedFiles.push(localDirPath);
                            pulled++;
                        }
                    }
                    else if (localUpdatedTs !== null && remoteUpdatedTs !== null && localUpdatedTs > remoteUpdatedTs) {
                        // Local strictly newer: respected (LWW per folder) — but NOT cached.
                        // Once this device's push lands both anchors are the same version
                        // again and the branch above brings in the sections it didn't touch
                        // (the push only uploads changed sections, so the remote keeps them).
                        // Costs one anchor GET per pull until then; never in a converged state.
                    }
                    else {
                        // Unknown timestamps, or a reconciled remote anchor that is newer
                        // than the local one: can't reason about it — keep the historical
                        // skip and remember the decision.
                        for (const blob of changedSections)
                            cacheKeptLocal(blob.path, blob.sha);
                    }
                    continue;
                }
                // Every section is fetched BEFORE anything is written: one that can't
                // be had (failed GET, bytes over 1 MB that the blob fallback could not
                // get — getRemoteFile is fail-closed) leaves the folder untouched and
                // unreconciled (anchor not cached → the next pull retries it whole),
                // and no local section is removed on the strength of a partial fetch.
                // It used to write the anchor and the rest, skip that section
                // silently and cache the anchor as reconciled.
                const remoteSections = [];
                let sectionsFetched = true;
                for (const f of remoteFilesInDir) {
                    if (f === noteFormat_1.NOTE_MD)
                        continue;
                    // Journal guard: don't resurrect a section whose remote delete is pending.
                    if ((0, syncState_1.shouldPullSkipFile)(state, `${dir}/${f}`))
                        continue;
                    const remoteSection = await getRemoteFile(token, s.owner, s.repo, `${dir}/${f}`);
                    if (!remoteSection) {
                        sectionsFetched = false;
                        break;
                    }
                    remoteSections.push([f, remoteSection]);
                }
                if (!sectionsFetched) {
                    incomplete = true;
                    continue;
                }
                // ── Synchronous from here on. ── The GETs above can take a while (blob
                // downloads of several MB): if this device pushed into the folder since
                // the listing, or the local anchor changed since the decision (a save
                // landed meanwhile), the decision is stale — write and cache nothing,
                // the next pull decides again.
                // (A folder new here needs no lock: nothing of another process is in it, and
                // one that appears meanwhile fails the check below. A first pull of thousands.)
                const landed = (localAnchorRaw === null ? runUnlocked : diskBases_1.withNoteLockNow)(dir, () => {
                    lockedState();
                    let localAnchorNow = null;
                    try {
                        localAnchorNow = fs_1.default.readFileSync(localAnchorPath, 'utf-8');
                    }
                    catch { /* absent */ }
                    if (!basesFresh() || dirMutatedSince(dir, treeSeq) || listing.movedUnder(dir) || localAnchorNow !== localAnchorRaw || localSectionShas() !== localSectionsRead) {
                        return false;
                    }
                    fs_1.default.mkdirSync(localDirPath, { recursive: true });
                    fs_1.default.writeFileSync(localAnchorPath, remoteAnchor.content, 'utf-8');
                    filesDown++;
                    keepBaseText(anchorRel, remoteAnchor.content);
                    for (const [f, remoteSection] of remoteSections) {
                        fs_1.default.writeFileSync(path_1.default.join(localDirPath, f), remoteSection.content, 'utf-8');
                        filesDown++;
                        keepBaseText(`${dir}/${f}`, remoteSection.content);
                        // Reconciled section blob (see planSectionRefresh).
                        cachePulled(`${dir}/${f}`, remoteSection.sha);
                    }
                    // Sections removed remotely → remove their local files
                    try {
                        for (const lf of fs_1.default.readdirSync(localDirPath)) {
                            if (!lf.endsWith('.md') || lf === noteFormat_1.NOTE_MD)
                                continue;
                            // agent.md GitHub lacks stays unless it was DELETED there (a base,
                            // unchanged here since) — see resolveRemoteDirConflict.
                            if (lf === agentTasks_1.AGENT_MD && !remoteFilesInDir.has(lf) &&
                                !(0, agentTasks_1.agentFileDeletedRemotely)((0, syncState_1.getCachedSha)(state, `${dir}/${lf}`), localBlobSha(notesDir, `${dir}/${lf}`)))
                                continue;
                            if (!remoteFilesInDir.has(lf)) {
                                try {
                                    fs_1.default.unlinkSync(path_1.default.join(localDirPath, lf));
                                    filesDown++;
                                }
                                catch { /* ignore */ }
                            }
                        }
                    }
                    catch { /* ignore */ }
                    if (alignPulledAgentDoc(notesDir, dir))
                        filesDown++;
                    if (anchorTreeSha)
                        cachePulled(anchorRel, anchorTreeSha);
                    // At once; of files this disk had none of (a first pull of thousands), now and then.
                    if (localAnchorRaw !== null || Date.now() - basesSavedAt >= 250) {
                        saveBases();
                        basesSavedAt = Date.now();
                    }
                    return true;
                });
                if (!landed || !landed.value) {
                    incomplete = true;
                    continue;
                }
                updatedFiles.push(localDirPath);
                pulled++;
            }
            catch (err) {
                errors.push(`${dir}: ${String(err)}`);
            }
        }
        // A stale op of a folder that no longer exists on GitHub at all (complete
        // listing) has nothing left to conflict with: clear the flag so the drain
        // runs it again — an upsert re-creates the note (a local edit beats a
        // remote deletion), a delete finds the file gone. Otherwise it would sit in
        // the journal forever: the drain skips stale ops and no pull resolves a
        // folder the remote lacks.
        if (conflictsAllowed && !truncated) {
            for (const [key, entry] of Object.entries(state.ops)) {
                if (!entry.stale)
                    continue;
                const slash = key.indexOf('/');
                if (slash > 0 && (remoteNoteDirs.has(key.slice(0, slash)) || partialRemoteDirs.has(key.slice(0, slash))))
                    continue;
                if ((0, syncState_1.journalClearStale)(state, key))
                    stateChanged = true;
            }
        }
        // Local note dirs that no longer exist on remote.
        // Deleted here only when every file of the folder is exactly its base — the
        // remote knew all of it and it was since deleted there (localDirIsAtBase).
        // A folder with anything else is kept and uploaded whole: created here and
        // not pushed yet, or edited (a local edit beats a remote deletion).
        // A folder of which GitHub still holds some file is not "absent": its note.md
        // goes first when a note is deleted, so a listing may fall in the middle —
        // nothing is done until what is left has stayed the same for a while
        // (PARTIAL_DIR_WAIT_MS): then it is an edit that crossed the deletion, and
        // the files GitHub lacks go up again.
        // The deletion itself is skipped entirely while the remote is pre-v2, a full
        // reconcile is pending, NoteFlow Cloud is the active provider, or the tree
        // listing came back truncated (a dir missing from it may still exist
        // remotely) — see shouldRunDeletionRule in syncState.ts.
        // `cloudEnabled` is read fail-closed and as late as possible, so Cloud being
        // switched on mid-pull still disarms the rule.
        const cloudEnabled = isCloudSyncEnabledFailClosed();
        const lastSyncTime = live.lastSync ? new Date(live.lastSync).getTime() : null;
        const runDeletionRule = (0, syncState_1.shouldRunDeletionRule)(lastSyncTime, needsFullReconcile, cloudEnabled, remoteIsV2, truncated);
        if (runDeletionRule || (conflictsAllowed && !cloudEnabled && !truncated)) {
            const absentDirs = new Set();
            for (const dir of (0, noteFormat_1.listNoteDirs)(notesDir)) {
                if (remoteNoteDirs.has(dir))
                    continue;
                absentDirs.add(dir);
                // Uploaded a moment ago: a lagging listing lacks it.
                if (recentlyCreated(dir).length > 0 || dirMutatedSince(dir, treeSeq)) {
                    incomplete = true;
                    continue;
                }
                const localDirPath = path_1.default.join(notesDir, dir);
                try {
                    const localContent = fs_1.default.readFileSync(path_1.default.join(localDirPath, noteFormat_1.NOTE_MD), 'utf-8');
                    // A local-only note is absent from the remote by design (localOnlyNotes.ts).
                    if ((0, localOnlyNotes_1.isLocalOnlyNoteMd)(localContent))
                        continue;
                    const partial = partialRemoteDirs.get(dir);
                    if (partial) {
                        incomplete = true;
                        const left = partial.map((p) => `${p} ${treeShaByPath.get(p)}`).sort().join('\n');
                        const seen = partialDirsSeen.get(dir);
                        if (seen?.left !== left)
                            partialDirsSeen.set(dir, { left, at: Date.now() });
                        else if (Date.now() - seen.at >= PARTIAL_DIR_WAIT_MS)
                            restoreRemoteDir(notesDir, dir, new Set(partial));
                        continue;
                    }
                    // An unsynced edit of a note GitHub knew: the whole folder goes up
                    // again. (A note it never had: its own uploads are on their way.)
                    if ((0, syncState_1.shouldDeletionRuleSkipDir)(state, dir)) {
                        if ((0, syncState_1.hasCachedShaUnder)(state, dir))
                            restoreRemoteDir(notesDir, dir);
                        continue;
                    }
                    if (!runDeletionRule)
                        continue;
                    const files = fs_1.default.readdirSync(localDirPath).filter((f) => f.endsWith('.md')).map((f) => `${dir}/${f}`);
                    const localShas = Object.fromEntries(files.map((rel) => [rel, localBlobSha(notesDir, rel)]));
                    // Sent or brought by another process since the listing: it says nothing of them.
                    if (listing.movedUnder(dir)) {
                        incomplete = true;
                        continue;
                    }
                    // (Bases read from the copy of the store say nothing of a deletion: the folder goes up again.)
                    if (!(0, syncState_1.localDirIsAtBase)(getState(), localShas) || basesRestored()) {
                        restoreRemoteDir(notesDir, dir);
                        continue;
                    }
                    // A listing may lag behind an upload of a moment ago (of another process
                    // of this computer too): GitHub is asked for its note.md itself.
                    if (await remoteAnchorExists(token, s.owner, s.repo, dir)) {
                        incomplete = true;
                        continue;
                    }
                    const gone = (0, diskBases_1.withNoteLockNow)(dir, () => {
                        lockedState();
                        if (!basesFresh() || listing.movedUnder(dir) || files.some((rel) => localBlobSha(notesDir, rel) !== localShas[rel]))
                            return false;
                        fs_1.default.rmSync(localDirPath, { recursive: true, force: true });
                        if ((0, syncState_1.dropCachedShasUnder)(state, dir)) {
                            for (const rel of files)
                                listing.moved(rel);
                            saveBases();
                            stateChanged = true;
                        }
                        return true;
                    });
                    if (!gone || !gone.value) {
                        incomplete = true;
                        continue;
                    }
                    deleted++;
                    filesDown++;
                }
                catch { /* ignore */ }
            }
            for (const dir of partialDirsSeen.keys())
                if (!absentDirs.has(dir) || !partialRemoteDirs.has(dir))
                    partialDirsSeen.delete(dir);
        }
        // Pull optional metadata JSON files used by non-note features. Remote wins
        // once this device has reconciled the file (cached sha) — both edits are
        // merged when it was also edited here since; a file it never
        // reconciled with this repo (first connect, lost sync-state.json) follows
        // Cloud's first-pull rule instead — backup + union by id, then upload the
        // result (planGithubMetadataPull).
        let metadataBackupDir = null;
        let backedUpMetadata = 0;
        let mergedMetadata = 0;
        for (const metadataFilename of METADATA_FILENAMES) {
            try {
                // The tree already tells us whether the file exists and its blob SHA —
                // only GET when it differs from the last reconciled one.
                const metadataTreeSha = treeShaByPath.get(metadataFilename);
                if (!metadataTreeSha)
                    continue; // not on remote
                const cachedMetadataSha = (0, syncState_1.getCachedSha)(state, metadataFilename);
                const metadataPath = path_1.default.join(notesDir, metadataFilename);
                // Reconciled and unchanged on GitHub → nothing to bring, unless the local
                // file is gone (the app never deletes these): then restore it below
                // (reconciled → the remote is written as is). Changed here by another
                // process (the CLI without network, an editor) and not on its way: it goes
                // up over that base — as the CLI's pull and NoteFlow Cloud's do.
                if (cachedMetadataSha === metadataTreeSha && fs_1.default.existsSync(metadataPath)) {
                    if (localBlobSha(notesDir, metadataFilename) !== cachedMetadataSha && !(0, syncState_1.hasPendingUpsert)(state, metadataFilename) && !pushTimers.has(metadataFilename)) {
                        schedulePushUnguarded(metadataFilename, fs_1.default.readFileSync(metadataPath, 'utf-8'));
                    }
                    continue;
                }
                const remoteMetadata = await getRemoteFile(token, s.owner, s.repo, metadataFilename);
                if (!remoteMetadata)
                    continue;
                // Edited here too since the base: the merge needs its content.
                const localSha = localBlobSha(notesDir, metadataFilename);
                const both = conflictsAllowed && cachedMetadataSha !== undefined && localSha !== null &&
                    localSha !== cachedMetadataSha && localSha !== remoteMetadata.sha && remoteMetadata.sha !== cachedMetadataSha;
                const base = both ? await readBase(token, s.owner, s.repo, cachedMetadataSha) : null;
                // An own push, or a save, since: the next pull decides on fresh data.
                if (base?.kind === 'failed' || mutatedSince(metadataFilename, treeSeq) || (both && localBlobSha(notesDir, metadataFilename) !== localSha)) {
                    incomplete = true;
                    continue;
                }
                const localContent = fs_1.default.existsSync(metadataPath)
                    ? fs_1.default.readFileSync(metadataPath, 'utf-8')
                    : null;
                const decision = (0, githubMetadata_1.planGithubMetadataPull)(metadataFilename, localContent, remoteMetadata.content, {
                    reconciled: cachedMetadataSha !== undefined,
                    edited: both,
                    base: base?.kind === 'ok' ? base.content : null,
                });
                if (decision.backupRemote) {
                    // The local edit won a clash (no base text): GitHub's version stays recoverable. Best effort.
                    metadataBackupDir ?? (metadataBackupDir = path_1.default.join(electron_1.app.getPath('userData'), 'github-metadata-backups', new Date().toISOString().replace(/:/g, '-')));
                    try {
                        fs_1.default.mkdirSync(metadataBackupDir, { recursive: true });
                        fs_1.default.writeFileSync(path_1.default.join(metadataBackupDir, metadataFilename.replace(/\.json$/, '.remote.json')), remoteMetadata.content, 'utf-8');
                        backedUpMetadata++;
                    }
                    catch (err) {
                        console.error(`[GitHubSync] backup of GitHub's ${metadataFilename} failed:`, String(err));
                    }
                }
                if (decision.action === 'write') {
                    if (decision.backup && localContent !== null) {
                        // Never inside the notes dir — it syncs.
                        metadataBackupDir ?? (metadataBackupDir = path_1.default.join(electron_1.app.getPath('userData'), 'github-metadata-backups', new Date().toISOString().replace(/:/g, '-')));
                        try {
                            fs_1.default.mkdirSync(metadataBackupDir, { recursive: true });
                            fs_1.default.writeFileSync(path_1.default.join(metadataBackupDir, metadataFilename), localContent, 'utf-8');
                        }
                        catch (err) {
                            // No backup → no overwrite: the local file stays as it was and,
                            // uncached, the next pull tries again.
                            console.error(`[GitHubSync] metadata backup failed, ${metadataFilename} left untouched:`, String(err));
                            continue;
                        }
                        backedUpMetadata++;
                    }
                    fs_1.default.writeFileSync(metadataPath, decision.content, 'utf-8');
                    hadMetadataChanges = true;
                    filesDown++;
                    if (decision.merged)
                        mergedMetadata++;
                }
                // The remote blob is reconciled either way: if the push below hasn't
                // landed by the next pull, that pull skips the file instead of merging
                // (and backing it up) again; the push then caches its own sha.
                cachePulled(metadataFilename, remoteMetadata.sha);
                if (decision.push) {
                    // Local entries the repo lacks: upload the file as it now is on disk
                    // (journaled — survives a restart; the gate is bypassed like the
                    // catch-up's, this IS the pull).
                    schedulePushUnguarded(metadataFilename, decision.action === 'write' ? decision.content : localContent);
                }
            }
            catch {
                // Optional metadata file is missing or unreadable remotely.
            }
        }
        if (backedUpMetadata > 0 || mergedMetadata > 0) {
            console.log(`[GitHubSync] metadata: ${backedUpMetadata} file(s) backed up, ${mergedMetadata} merged`);
        }
        // Keep the SHA cache bounded: drop entries for blobs gone from the tree —
        // except the paths this device itself pushed after the listing (their
        // cached base is newer than the listing, not gone).
        const keepShas = new Set(blobs.map((b) => b.path));
        for (const [p, seq] of lastMutationByPath)
            if (seq > treeSeq)
                keepShas.add(p);
        for (const p of recentlyCreated())
            keepShas.add(p);
        // …nor of a file that is still on disk (its folder was kept above, or put off
        // by this pull): without its base, what GitHub deleted would pass for new here
        // and go up again. Nor from an incomplete listing.
        const onDiskOnly = (p) => {
            const slash = p.indexOf('/');
            if (slash <= 0)
                return false;
            return fs_1.default.existsSync(path_1.default.join(notesDir, p)) ||
                (!remoteNoteDirs.has(p.slice(0, slash)) && fs_1.default.existsSync(path_1.default.join(notesDir, p.slice(0, slash), noteFormat_1.NOTE_MD)));
        };
        if (!truncated && (0, syncState_1.pruneShas)(state, keepShas, onDiskOnly))
            stateChanged = true;
        if (conflictCopiesMade > 0) {
            console.log(`[GitHubSync] ${conflictCopiesMade} local version(s) kept as conflict copies`);
        }
        if (conflictMergesMade > 0) {
            console.log(`[GitHubSync] ${conflictMergesMade} note(s) merged with conflict markers`);
        }
        // Rebase on the CURRENT in-memory settings, not on the snapshot taken before
        // the network round-trips: anything written meanwhile (remoteFormatMigratedAt,
        // markNeedsFullReconcile) must not be clobbered — same pattern as
        // persistMigratedAt. The one-shot reconcile flag is consumed on the success
        // path ONLY (a failed pull must keep it, the deletion rule is still unsafe),
        // and only if THIS pull honored it: set mid-pull ⇒ it survives to the next.
        const latest = syncSettings ?? s;
        syncSettings = {
            ...latest,
            lastSync: new Date().toISOString(),
            needsFullReconcile: needsFullReconcile ? false : latest.needsFullReconcile === true,
        };
        saveSyncSettings();
        syncError = undefined;
        const wasNotOk = initialPullStatus !== 'ok';
        if (wasNotOk)
            setInitialPullStatus('ok');
        // Upload catch-up, in a single call whichever conditions apply:
        // - full reconcile (first pull after Cloud took over): re-queues EVERY note
        //   dir (previousLastSync undefined) to put the stale repo back up to date.
        // - Cloud still enabled: GitHub gets no pushes while paused, so each pull
        //   uploads what landed via Cloud since the previous lastSync — that keeps
        //   lastSync trustworthy again for when Cloud is switched off.
        // - gate opening (pending/failed → ok): the historical case.
        // The tree fetched above is handed over so the catch-up can drop the files
        // the remote already holds byte-for-byte, without a single extra request.
        if (wasNotOk || needsFullReconcile || cloudEnabled) {
            const flushed = flushPendingLocalChanges(notesDir, needsFullReconcile ? undefined : previousLastSync, treeShaByPath);
            if (flushed)
                stateChanged = true;
        }
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        syncError = msg;
        errors.push(msg);
        if (initialPullStatus === 'pending')
            setInitialPullStatus('failed');
    }
    endListing(treeSeq);
    // A complete pull went through every folder with the bases the copy gave: whole again.
    if (errors.length === 0 && !incomplete && basesRestored())
        saveBases((st) => delete st.restored && true);
    if (stateChanged) {
        persistState();
        const bases = baseView();
        if (bases && errors.length === 0)
            bases.store.pruneContent(new Set(Object.values(getState().shas)));
    }
    // Uploads (incl. the catch-up queued above) are counted as they land, by the
    // mutation wrappers; this entry is the download side of the pull.
    syncHistory.record(filesDown, errors.length === 0);
    return {
        pulled,
        deleted,
        errors,
        updatedFiles,
        hadDeletions: deleted > 0,
        hadMetadataChanges,
        ...(incomplete ? { incomplete: true } : {}),
    };
}
/**
 * Every notes-dir-relative file that participates in sync: one entry per '.md'
 * inside each note folder plus the root metadata JSONs that exist on disk.
 * Throws if the notes dir can't be walked — callers decide what that means.
 */
function listLocalSyncPaths(notesDir) {
    const relPaths = [];
    for (const dir of (0, localOnlyNotes_1.listSyncedNoteDirs)(notesDir)) {
        for (const f of fs_1.default.readdirSync(path_1.default.join(notesDir, dir))) {
            if (f.endsWith('.md'))
                relPaths.push(`${dir}/${f}`);
        }
    }
    for (const filename of METADATA_FILENAMES) {
        if (fs_1.default.existsSync(path_1.default.join(notesDir, filename)))
            relPaths.push(filename);
    }
    return relPaths;
}
async function pushAllNotes(notesDir) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return { pushed: 0, errors: [] };
    notesDirPath = notesDir;
    if (refreshOriginGate() !== 'clear')
        return { pushed: 0, errors: [] }; // origin choice pending
    // Cancel any debounced pushes queued by flushPendingLocalChanges — pushAllNotes
    // does the same work synchronously, so leaving timers active would double-push
    // and produce duplicate commits.
    pushTimers.forEach((t) => clearTimeout(t));
    pushTimers.clear();
    let token;
    try {
        token = decryptToken(s.encryptedToken);
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const userFacingError = `Failed to decrypt GitHub token. Please reconnect GitHub sync. (${msg})`;
        syncError = userFacingError;
        return { pushed: 0, errors: [userFacingError] };
    }
    let pushed = 0;
    const errors = [];
    let relPaths;
    try {
        relPaths = listLocalSyncPaths(notesDir);
    }
    catch {
        return { pushed: 0, errors: [] };
    }
    notesDirPath = notesDir;
    let stateChanged = false;
    for (const relPath of relPaths) {
        try {
            const content = fs_1.default.readFileSync(path_1.default.join(notesDir, relPath), 'utf-8');
            const outcome = await upsertRemoteFile(token, s.owner, s.repo, relPath, content, { notesDir });
            // Superseded: the disk moved on while queued — its own push (or the
            // pull that wrote it) owns the path now; leave the journal alone.
            if (outcome === 'superseded')
                continue;
            if (outcome === 'held') { // the drain sends it after the deletions it waits for
                if ((0, syncState_1.journalRecordIfAbsent)(getState(), relPath, 'upsert', new Date().toISOString()))
                    stateChanged = true;
                continue;
            }
            pushed++;
            if ((0, syncState_1.journalComplete)(getState(), relPath, 'upsert'))
                stateChanged = true;
        }
        catch (err) {
            if (err instanceof RemoteChangedError) {
                holdBackForRemoteChange(relPath, 'upsert'); // not an error: a pull resolves it
                continue;
            }
            errors.push(relPath);
            // Journal the failed upsert so retrySyncJournal picks it up later.
            // IfAbsent: must not clobber a newer delete/deleteDir intent recorded for
            // this key while the push was in flight (see journalRecordIfAbsent).
            (0, syncState_1.journalRecordIfAbsent)(getState(), relPath, 'upsert', new Date().toISOString());
            (0, syncState_1.journalFail)(getState(), relPath, 'upsert');
            stateChanged = true;
            console.error(`[GitHubSync] pushAll failed for ${relPath}:`, String(err));
        }
    }
    if (stateChanged)
        persistState();
    return { pushed, errors };
}
let mirrorInFlight = false;
/**
 * Paths the MIRROR records in the reconciled-SHA cache for files it found
 * IDENTICAL on the remote (no request at all): note.md anchors + root
 * metadata. Identical sections are adopted on the next pull by comparing with
 * the local file (planSectionRefresh). Every file it actually UPLOADS is cached
 * by upsertRemoteFileNow itself (recordPushedBase), sections included.
 */
function isShaCachedPath(relPath) {
    return relPath.endsWith(`/${noteFormat_1.NOTE_MD}`) || METADATA_FILENAMES.includes(relPath);
}
/**
 * Makes the remote repo an EXACT copy of the notes dir: uploads every file that
 * is missing or differs, DELETES every remote path that no longer exists locally
 * (strict allowlist in mirrorPlan.ts — README, the format marker and any dotfile
 * are never touched; inside a folder, only REAL remote note folders anchored by
 * note.md) and re-asserts the v2 format marker. The deletion phase is skipped
 * WHOLESALE if any local file could not be read: an incomplete local snapshot
 * makes "missing locally" mean nothing.
 *
 * Exists because GitHub becomes a write-only mirror while NoteFlow Cloud owns
 * the sync loop: it never receives deletions, and notes arriving from another
 * device with an old `updated` are not picked up by the pull's flush, so the repo
 * silently rots. The action is only offered with Cloud enabled — the gate lives
 * in main.ts (`sync:mirror-to-github`), since importing cloudSync.ts here would
 * be a cycle.
 *
 * Every remote write/delete goes through upsertRemoteFile/removeRemoteFile (the
 * serialized mutation queue) and is journaled with the same keys as the regular
 * push/delete paths — a gone note folder as ONE 'deleteDir' on '<dir>', which is
 * the key the pull's guard honors (per-file 'delete' entries would NOT stop the
 * pull from rewriting the note.md anchor).
 * ⚠️ That journal does NOT mean automatic retry here: the mirror only runs with
 * Cloud enabled, and in that state nothing drains the GitHub journal (the
 * auto-sync tick returns early and retrySyncJournal is gated on
 * initialPullStatus === 'ok'). It is crash-safety + a guard for the manual pull;
 * the real recovery is running the mirror again, and `syncError` / the returned
 * `errors` are the only signal. If Cloud is later switched off, a journaled
 * 'deleteDir' is retried via deleteRemoteDirNow, which sweeps EVERY blob under
 * the folder — exactly like deleting a note normally does.
 * On a fully clean run `lastSync` is bumped and `needsFullReconcile` is
 * consumed: after an exact mirror the repo really does know everything on disk,
 * which is what those two flags mean. Any error leaves both untouched.
 *
 * Deliberately NOT gated on `initialPullStatus === 'ok'` like the push paths:
 * that gate exists so a stale local file can't overwrite a newer remote one, and
 * overwriting the remote with the local state is precisely what the user asked
 * for here (Cloud is the source of truth, GitHub is the mirror). It also could
 * never run otherwise — while Cloud is on, the GitHub auto-sync tick is skipped,
 * so the initial pull may never have happened.
 */
async function mirrorToGitHub(notesDir) {
    const idle = { pushed: 0, deleted: 0, skipped: 0, errors: [], warnings: [] };
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return { ok: false, ...idle, error: 'not-connected' };
    // Reentrancy guard: a double click must not run two passes (they would fight
    // over the same paths in the mutation queue).
    if (mirrorInFlight)
        return { ok: false, ...idle, error: 'in-progress' };
    // Never with Cloud enabled (the only case the mirror runs), but defence in depth.
    if (originGateBlocked())
        return { ok: false, ...idle, error: 'origin-choice-pending' };
    let token;
    try {
        token = decryptToken(s.encryptedToken);
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const userFacingError = `Failed to decrypt GitHub token. Please reconnect GitHub sync. (${msg})`;
        syncError = userFacingError;
        statusListener?.();
        return { ok: false, ...idle, errors: [userFacingError], error: 'token' };
    }
    const owner = s.owner;
    const repo = s.repo;
    // Taken BEFORE reading disk: on a clean run this becomes `lastSync`, so a note
    // written WHILE the mirror ran keeps `updated > lastSync` and is never exposed
    // to the pull's deletion rule (it just wasn't part of this snapshot).
    const startedAt = new Date().toISOString();
    const observedNeedsFullReconcile = s.needsFullReconcile === true;
    // Same reason as pushAllNotes: this uploads the current on-disk content
    // synchronously, so leaving debounced timers armed would double-push.
    pushTimers.forEach((t) => clearTimeout(t));
    pushTimers.clear();
    mirrorInFlight = true;
    let pushed = 0;
    let deleted = 0;
    let skipped = 0;
    const errors = [];
    const warnings = [];
    const state = getState();
    let stateChanged = false;
    try {
        // Prove the notes dir is readable BEFORE trusting an empty local set.
        // listNoteDirs swallows a failed readdir and returns [] (deliberately
        // tolerant — other callers rely on that), which here would be
        // indistinguishable from "the user deleted every note": the plan would
        // delete every note folder from the repo AND the run would look clean
        // (lastSync bumped, needsFullReconcile consumed). Throwing sends it to the
        // outer catch instead. An EMPTY but readable dir still works — mirroring an
        // empty local state does empty the repo's notes, which is the point of the
        // action and what the confirmation dialog warns about.
        fs_1.default.readdirSync(notesDir);
        const localFiles = [];
        // An unreadable local file makes the local snapshot INCOMPLETE, and every
        // deletion decision is "the remote has it, we don't". Uploading anyway is
        // harmless, but deleting would remove live data: an unreadable note.md
        // (EACCES, antivirus lock, file in use) would look exactly like a deleted
        // note and take its whole folder off the remote.
        let localReadFailed = false;
        for (const relPath of listLocalSyncPaths(notesDir)) {
            try {
                localFiles.push({
                    path: relPath,
                    sha: (0, mirrorPlan_1.gitBlobSha)(fs_1.default.readFileSync(path_1.default.join(notesDir, relPath), 'utf-8')),
                });
            }
            catch (err) {
                // Unreadable local file: report it and keep going, but the run is no
                // longer clean (lastSync stays put — the repo isn't an exact copy).
                errors.push(`${relPath}: ${String(err)}`);
                localReadFailed = true;
            }
        }
        const blobs = await listRemoteTree(token, owner, repo);
        const plan = (0, mirrorPlan_1.planMirror)(localFiles, blobs, METADATA_FILENAMES);
        skipped = plan.unchanged.length;
        const localShaByPath = new Map(localFiles.map((f) => [f.path, f.sha]));
        // Paths the remote will hold once this run finishes — used to prune the SHA cache.
        const remainingRemote = new Set(blobs.map((b) => b.path));
        // Identical anchors/metadata are reconciled by definition: caching their SHA
        // lets the next pull skip them without a GET, and (for the metadata JSONs)
        // is what stops a stale repo from overwriting local groups/folders/order.
        for (const relPath of plan.unchanged) {
            // Clear any journaled 'upsert' for this path: a debounced push may have
            // armed (and journaled) a timer we cancelled above, and the remote already
            // holds exactly this content, so the intent IS satisfied. Leaving it would
            // strand the entry forever — shouldDeletionRuleSkipDir would then disarm
            // the pull's local-deletion rule for that note dir indefinitely.
            if ((0, syncState_1.journalComplete)(state, relPath, 'upsert'))
                stateChanged = true;
            if (!isShaCachedPath(relPath))
                continue;
            if ((0, syncState_1.setCachedSha)(state, relPath, localShaByPath.get(relPath)))
                stateChanged = true;
        }
        for (const relPath of plan.toUpload) {
            try {
                const content = fs_1.default.readFileSync(path_1.default.join(notesDir, relPath), 'utf-8');
                // Forced: GitHub is the write-only mirror of Cloud here, never conditional.
                await upsertRemoteFile(token, owner, repo, relPath, content, { force: true });
                pushed++;
                remainingRemote.add(relPath);
                if ((0, syncState_1.journalComplete)(state, relPath, 'upsert'))
                    stateChanged = true;
                if (isShaCachedPath(relPath) && (0, syncState_1.setCachedSha)(state, relPath, (0, mirrorPlan_1.gitBlobSha)(content)))
                    stateChanged = true;
            }
            catch (err) {
                errors.push(`${relPath}: ${String(err)}`);
                // Journal the failed upsert so retrySyncJournal picks it up later.
                // IfAbsent: must not clobber a newer delete/deleteDir intent recorded for
                // this key while the push was in flight (see journalRecordIfAbsent).
                (0, syncState_1.journalRecordIfAbsent)(state, relPath, 'upsert', new Date().toISOString());
                (0, syncState_1.journalFail)(state, relPath, 'upsert');
                stateChanged = true;
                console.error(`[GitHubSync] mirror upload failed for ${relPath}:`, String(err));
            }
        }
        // Deletions only run on a COMPLETE local snapshot — see localReadFailed.
        if (localReadFailed) {
            // A CODE, not a sentence: this one is our own user-facing text, so the
            // renderer translates it (the raw strings in `errors` are GitHub's).
            warnings.push('deletions-skipped-unreadable');
            console.warn('[GitHubSync] mirror: skipping deletions, local snapshot incomplete');
        }
        else {
            for (const entry of plan.toDelete) {
                // Journal BEFORE attempting it: a lost remote delete makes the file
                // reappear on the next pull, so it must survive a crash/outage. A whole
                // note folder is ONE 'deleteDir' op keyed by '<dir>' (see MirrorDeletion):
                // that is the only key the pull's guard honors for the note.md anchor.
                // Note journalRecord('deleteDir') drops any file-level op under '<dir>/',
                // which is why the per-file entries of a gone folder are never recorded.
                // persistState() right here (like scheduleDelete/scheduleDeleteDir): the
                // finally-block flush is too late — a crash mid-folder would leave the
                // repo half-deleted with NO journal entry, and the next manual pull would
                // resurrect the note from the note.md still sitting on the remote.
                if ((0, syncState_1.journalRecord)(state, entry.key, entry.op, new Date().toISOString()))
                    persistState();
                let failed = false;
                for (const relPath of entry.paths) {
                    try {
                        await removeRemoteFile(token, owner, repo, relPath, { force: true });
                        deleted++;
                        remainingRemote.delete(relPath);
                    }
                    catch (err) {
                        // One blob failing must not abort the rest of the folder, but the
                        // entry stays journaled so the whole delete is retried as a unit.
                        failed = true;
                        errors.push(`${relPath}: ${String(err)}`);
                        syncError = `Failed to delete ${relPath} on GitHub: ${String(err)}`;
                        console.error('[GitHubSync] mirror delete failed:', String(err));
                    }
                }
                if (failed) {
                    (0, syncState_1.journalFail)(state, entry.key, entry.op);
                    stateChanged = true;
                }
                else if ((0, syncState_1.journalComplete)(state, entry.key, entry.op)) {
                    stateChanged = true;
                }
            }
        }
        // A mirror asserts "the remote is v2" — make sure the marker says so.
        if (!remainingRemote.has(noteFormat_1.FORMAT_MARKER_FILE)) {
            try {
                await upsertRemoteFile(token, owner, repo, noteFormat_1.FORMAT_MARKER_FILE, `${noteFormat_1.NOTE_FORMAT_VERSION}\n`);
                remainingRemote.add(noteFormat_1.FORMAT_MARKER_FILE);
            }
            catch (err) {
                errors.push(`${noteFormat_1.FORMAT_MARKER_FILE}: ${String(err)}`);
            }
        }
        if ((0, syncState_1.pruneShas)(state, remainingRemote))
            stateChanged = true;
        if (errors.length === 0) {
            // Rebase on the CURRENT settings, never on the `s` snapshot taken before
            // the network round-trips (same pattern as persistMigratedAt): anything
            // written meanwhile — remoteFormatMigratedAt, markNeedsFullReconcile —
            // must survive. The one-shot flag is only consumed if THIS run observed it.
            const latest = syncSettings ?? s;
            syncSettings = {
                ...latest,
                lastSync: startedAt,
                needsFullReconcile: observedNeedsFullReconcile ? false : latest.needsFullReconcile === true,
            };
            saveSyncSettings();
            syncError = undefined;
        }
    }
    catch (err) {
        // Tree listing / notes-dir walk failed — nothing was reconciled.
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(msg);
        syncError = msg;
        console.error('[GitHubSync] mirror failed:', msg);
    }
    finally {
        mirrorInFlight = false;
        if (stateChanged)
            persistState();
        statusListener?.();
    }
    return { ok: errors.length === 0, pushed, deleted, skipped, errors, warnings };
}
/**
 * Pushes a specific set of notes-dir-relative files NOW (awaited, no debounce),
 * reading their current content from disk. Used by bulk imports: the per-file
 * `schedulePush` path bumps `lastSync` to "now" on each completion, so while a
 * large batch drains, a racing auto-sync pull sees the not-yet-pushed notes as
 * `updated <= lastSync` and DELETES them. Landing them on the remote up front
 * makes them immune to that deletion (the pull keeps any dir present remotely).
 * Does NOT bump `lastSync` (the freshly-imported notes are newer than it, and
 * leaving it untouched avoids exposing OTHER pending local notes to deletion).
 * No-op while the push gate is closed — `flushPendingLocalChanges` will push
 * them after the first successful pull.
 */
async function pushPathsNow(notesDir, relPaths) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return { pushed: 0, errors: [] };
    if (initialPullStatus !== 'ok')
        return { pushed: 0, errors: [] };
    if (originGateBlocked())
        return { pushed: 0, errors: [] };
    let token;
    try {
        token = decryptToken(s.encryptedToken);
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        syncError = `Failed to decrypt GitHub token. Please reconnect GitHub sync. (${msg})`;
        return { pushed: 0, errors: [syncError] };
    }
    let pushed = 0;
    const errors = [];
    let stateChanged = false;
    notesDirPath = notesDir;
    for (const relPath of relPaths) {
        if ((0, localOnlyNotes_1.isLocalOnlySyncPath)(notesDir, relPath))
            continue; // never synced (localOnlyNotes.ts)
        // Supersede any debounced timer for this path — we're pushing it now.
        const existing = pushTimers.get(relPath);
        if (existing) {
            clearTimeout(existing);
            pushTimers.delete(relPath);
        }
        try {
            const content = fs_1.default.readFileSync(path_1.default.join(notesDir, relPath), 'utf-8');
            const outcome = await upsertRemoteFile(token, s.owner, s.repo, relPath, content, { notesDir });
            if (outcome === 'superseded')
                continue; // the disk moved on — its own push owns it
            if (outcome === 'held') { // the drain sends it after the deletions it waits for
                if ((0, syncState_1.journalRecordIfAbsent)(getState(), relPath, 'upsert', new Date().toISOString()))
                    stateChanged = true;
                continue;
            }
            pushed++;
            if ((0, syncState_1.journalComplete)(getState(), relPath, 'upsert'))
                stateChanged = true;
            await deletePlainSections(relPath);
        }
        catch (err) {
            if (err instanceof RemoteChangedError) {
                // Not a failure: the file changed on GitHub — a pull resolves it.
                holdBackForRemoteChange(relPath, 'upsert');
                continue;
            }
            errors.push(relPath);
            // Journal the failed upsert so retrySyncJournal picks it up later.
            // IfAbsent: must not clobber a newer delete/deleteDir intent recorded for
            // this key while the push was in flight (see journalRecordIfAbsent).
            (0, syncState_1.journalRecordIfAbsent)(getState(), relPath, 'upsert', new Date().toISOString());
            (0, syncState_1.journalFail)(getState(), relPath, 'upsert');
            stateChanged = true;
            console.error(`[GitHubSync] pushPathsNow failed for ${relPath}:`, String(err));
        }
    }
    if (stateChanged)
        persistState();
    if (pushed > 0)
        syncError = undefined;
    return { pushed, errors };
}
/**
 * Debounced single-file push. `relPath` is the notes-dir-relative remote path
 * ('<dir>/<file>.md' for note files, '<name>.json' for root metadata) and is
 * also the debounce key — two files of the same note debounce independently.
 */
function schedulePush(relPath, content, onStart, onComplete) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo) {
        onComplete?.();
        return;
    }
    // A local-only note (the first-run welcome note) never goes up — not even
    // journaled (localOnlyNotes.ts).
    if ((0, localOnlyNotes_1.isLocalOnlySyncPath)(notesDirPath, relPath)) {
        onComplete?.();
        return;
    }
    // Gate: defer pushes until the initial pull has succeeded — otherwise a stale
    // local file could overwrite a newer remote version (data loss). The on-disk
    // write already happened in the caller, so no data is lost by deferring.
    // Pending changes are flushed automatically when pullNotes transitions to 'ok'.
    if (initialPullStatus !== 'ok' || originGateBlocked()) {
        console.warn(`[GitHubSync] Push deferred for ${relPath}: initialPullStatus=${initialPullStatus}`);
        onComplete?.(`sync-gated:${initialPullStatus}`);
        return;
    }
    schedulePushUnguarded(relPath, content, onStart, onComplete);
}
function schedulePushUnguarded(relPath, content, onStart, onComplete) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo) {
        onComplete?.();
        return;
    }
    // Unguarded = past the initial-pull gate, never past the origin gate (it
    // only runs from a pull, which checked it — defence in depth).
    if (originGateBlocked()) {
        onComplete?.();
        return;
    }
    // Debounce: reset timer if already queued for this file.
    // Previous callbacks are intentionally discarded — the new call supersedes them.
    const existing = pushTimers.get(relPath);
    if (existing)
        clearTimeout(existing);
    // Journal the pending upsert at timer-arming time (not when it fires) so it
    // survives the app closing during the debounce window. Cleared on success;
    // kept on failure so retrySyncJournal re-pushes the on-disk content later.
    if ((0, syncState_1.journalRecord)(getState(), relPath, 'upsert', new Date().toISOString()))
        persistState();
    const timer = setTimeout(async () => {
        pushTimers.delete(relPath);
        onStart?.(); // timer fired → HTTP request is about to start
        try {
            const token = decryptToken(s.encryptedToken);
            const outcome = await upsertRemoteFile(token, s.owner, s.repo, relPath, content, {
                notesDir: notesDirPath ?? undefined,
            });
            if (outcome === 'superseded' || outcome === 'held') {
                // The file on disk is no longer this content: a newer save re-armed
                // its own timer, or a pull wrote the remote version. Nothing was sent;
                // the journal entry (if any) belongs to whoever replaced it. (Held:
                // the drain sends it once the deletions it waits for are done.)
                onComplete?.();
                return;
            }
            if ((0, syncState_1.journalComplete)(getState(), relPath, 'upsert'))
                persistState();
            await deletePlainSections(relPath);
            // Rebase on the CURRENT settings, never on the `s` captured when the timer
            // was armed: this closure can outlive it by minutes (5s debounce + the
            // serialized mutation queue), and spreading the stale snapshot would drop
            // whatever was written meanwhile — e.g. needsFullReconcile, silently
            // re-arming the deletion rule. Same pattern as persistMigratedAt.
            const latest = syncSettings ?? s;
            syncSettings = { ...latest, lastSync: new Date().toISOString() };
            saveSyncSettings();
            syncError = undefined;
            onComplete?.();
        }
        catch (err) {
            if (err instanceof RemoteChangedError) {
                // The file changed on GitHub since this device last saw it: nothing was
                // sent (no syncError, no lastSync bump) — the op stays journaled as
                // stale and the pull this requests resolves the folder.
                holdBackForRemoteChange(relPath, 'upsert');
                onComplete?.();
                return;
            }
            // Re-record before failing: the entry may have been completed by a racing
            // retrySyncJournal while this push was in flight — journalFail alone would
            // be a no-op then and the failed push would be silently lost (same pattern
            // as the pushPathsNow/pushAllNotes catch blocks). IfAbsent: must not
            // clobber a newer delete/deleteDir intent recorded for this key while the
            // push was in flight — e.g. scheduleDelete of this very section — or a
            // correlated delete failure would leave an 'upsert' entry for a locally
            // deleted file, which the retry then DISCARDS: remote delete lost.
            (0, syncState_1.journalRecordIfAbsent)(getState(), relPath, 'upsert', new Date().toISOString());
            (0, syncState_1.journalFail)(getState(), relPath, 'upsert');
            persistState();
            syncError = err instanceof Error ? err.message : String(err);
            console.error('[GitHubSync] push failed:', syncError);
            onComplete?.(syncError);
        }
    }, 5000); // 5s debounce — avoids spamming API while typing
    pushTimers.set(relPath, timer);
}
// Called when pullNotes transitions from pending/failed → ok (and on every pull
// while Cloud owns the writes, or when a full reconcile is pending). Scans the
// note directories and re-queues pushes for every file of any note whose note.md
// is newer than the previous lastSync (i.e. edits the push gate never saw).
// Survives restarts: detection is purely on-disk.
//
// The note.md timestamp can't tell WHICH section changed, so the dir-level gate
// selects the whole folder; `remoteShaByPath` (the tree the pull ALREADY fetched)
// then drops file by file whatever the remote holds byte-for-byte. Without it a
// title edit on a note with 8 sections queued 9 pushes, 8 of them no-ops.
// Returns true when the journal changed — the caller persists the state.
function flushPendingLocalChanges(notesDir, previousLastSync, remoteShaByPath) {
    const lastSyncMs = previousLastSync ? Date.parse(previousLastSync) : null;
    const state = getState();
    let stateChanged = false;
    for (const dir of (0, noteFormat_1.listNoteDirs)(notesDir)) {
        const dirPath = path_1.default.join(notesDir, dir);
        try {
            const anchor = fs_1.default.readFileSync(path_1.default.join(dirPath, noteFormat_1.NOTE_MD), 'utf-8');
            if ((0, localOnlyNotes_1.isLocalOnlyNoteMd)(anchor))
                continue; // never synced (localOnlyNotes.ts)
            const updatedMs = parseUpdatedTimestamp(extractUpdatedTimestamp(anchor));
            if (updatedMs === null)
                continue;
            if (lastSyncMs !== null && updatedMs <= lastSyncMs)
                continue;
            for (const f of fs_1.default.readdirSync(dirPath)) {
                if (!f.endsWith('.md'))
                    continue;
                const relPath = `${dir}/${f}`;
                try {
                    const content = fs_1.default.readFileSync(path_1.default.join(dirPath, f), 'utf-8');
                    if ((0, mirrorPlan_1.remoteHasContent)(remoteShaByPath, relPath, content)) {
                        // Same reasoning as the mirror's `unchanged` pass: the remote already
                        // has this content, so a journaled 'upsert' (a debounce timer armed
                        // before the app closed, or a push that failed) is satisfied. Leaving
                        // it stranded would disarm the pull's local-deletion rule for this dir
                        // forever (shouldDeletionRuleSkipDir).
                        if ((0, syncState_1.journalComplete)(state, relPath, 'upsert'))
                            stateChanged = true;
                        continue;
                    }
                    schedulePushUnguarded(relPath, content);
                }
                catch { /* unreadable file — skip */ }
            }
        }
        catch {
            // Unreadable dir — skip.
        }
    }
    return stateChanged;
}
/**
 * Live catch-up (see liveCatchUpLogic.ts): the files of note folder `dir` that
 * another process changed on disk (`changed`, notes-dir-relative) and the repo
 * may lack — a file with a cached sha (its base) only when its blob differs
 * from it. The caller uploads them with the GUARDED schedulePush (journal,
 * conditional three-way PUT, no PUT of an identical blob). 'retry' while a
 * pull runs or the first pull has not landed yet (githubLiveCatchUpGate);
 * 'skip' when GitHub is not the live backend (Cloud enabled: the paused
 * mirror catches up on its pulls), the origin choice is pending, the first
 * pull failed, or the note is gone / local-only.
 */
function planLiveCatchUp(notesDir, dir, changed) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return { kind: 'skip' };
    if (isCloudSyncEnabledFailClosed())
        return { kind: 'skip' };
    if (originGateBlocked())
        return { kind: 'skip' };
    if (pullsInFlight > 0)
        return { kind: 'retry' };
    const gate = (0, liveCatchUpLogic_1.githubLiveCatchUpGate)(initialPullStatus);
    if (gate !== 'open')
        return { kind: gate };
    const dirPath = path_1.default.join(notesDir, dir);
    let anchor;
    try {
        anchor = fs_1.default.readFileSync(path_1.default.join(dirPath, noteFormat_1.NOTE_MD), 'utf-8');
    }
    catch {
        return { kind: 'skip' }; // not a note folder (any more)
    }
    if ((0, localOnlyNotes_1.isLocalOnlyNoteMd)(anchor))
        return { kind: 'skip' }; // never synced (localOnlyNotes.ts)
    const files = [];
    for (const relPath of changed) {
        if (!relPath.startsWith(`${dir}/`))
            continue;
        try {
            files.push({ relPath, content: fs_1.default.readFileSync(path_1.default.join(notesDir, relPath), 'utf-8') });
        }
        catch { /* deleted since, or unreadable — nothing to upload */ }
    }
    const state = getState();
    const picked = new Set((0, liveCatchUpLogic_1.selectLiveCatchUpFiles)(files, changed, (relPath, content) => {
        const base = (0, syncState_1.getCachedSha)(state, relPath);
        return base === undefined ? null : (0, mirrorPlan_1.gitBlobSha)(content) === base;
    }));
    // A command of the CLI has them on their way right now: after it.
    const sending = (0, diskBases_1.cliSending)(dir);
    if ([...picked].some((relPath) => sending.has(relPath.slice(dir.length + 1))))
        return { kind: 'retry' };
    return { kind: 'push', files: files.filter((f) => picked.has(f.relPath)) };
}
/** Is the note this section belonged to encrypted on disk (its note.md holds everything now)? */
function isEncryptedNoteDir(notesDir, relPath) {
    return !(0, agentTasks_1.isAgentFilePath)(relPath) && noteDirEncryptedOnDisk(notesDir, relPath);
}
/** Is the note of this file (a section or agent.md) encrypted on disk? */
function noteDirEncryptedOnDisk(notesDir, relPath) {
    try {
        return /^encryption:/m.test(fs_1.default.readFileSync(path_1.default.join(notesDir, relPath.slice(0, relPath.indexOf('/')), noteFormat_1.NOTE_MD), 'utf-8'));
    }
    catch {
        return false;
    }
}
/** Blob shas of the note files a deletion removed from disk (SyncJournalOp.disk). */
function deletedShas(contents) {
    return contents && Object.fromEntries(Object.entries(contents).map(([rel, text]) => [rel, (0, mirrorPlan_1.gitBlobSha)(text)]));
}
/**
 * Removes a single remote file ('<dir>/<file>.md') — used for dropped sections.
 * `contents`: what the disk held of it (relPath → text) when it was deleted.
 */
async function scheduleDelete(relPath, contents) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return;
    if ((0, localOnlyNotes_1.isLocalOnlySyncPath)(notesDirPath, relPath))
        return; // never synced: nothing remote to delete
    // Origin choice pending: the connected repo is not this dir's remote yet —
    // nothing is deleted there (nor journaled: the resolution resets the journal).
    if (originGateBlocked())
        return;
    // Cancel any pending push for this file before deleting
    const existing = pushTimers.get(relPath);
    if (existing) {
        clearTimeout(existing);
        pushTimers.delete(relPath);
    }
    // Journal the delete before attempting it — a lost remote delete makes the
    // section resurrect on the next pull. Also supersedes any journaled upsert
    // for this path.
    if ((0, syncState_1.journalRecord)(getState(), relPath, 'delete', new Date().toISOString(), { disk: deletedShas(contents) }))
        persistState();
    // The note has just been encrypted: its sections — and its agent.md — go once
    // the encrypted note.md is up (the drain, sectionDeleteWaitsForAnchor) — if
    // GitHub's note wins instead, they must still be there.
    if (notesDirPath && noteDirEncryptedOnDisk(notesDirPath, relPath))
        return;
    await runScheduledDelete(relPath);
}
// Files held for the plain note.md of their note to go up first (awaitsDecryptedAnchor): sent as soon as it is.
const heldForDecryptedAnchor = new Set();
/** The uploads a decryption held for the plain note.md that just went up (awaitsDecryptedAnchor), still journaled. */
async function sendHeldFiles(anchorRel) {
    const notesDir = notesDirPath;
    const s = syncSettings ?? loadSyncSettings();
    if (!notesDir || !s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return;
    const prefix = anchorRel.slice(0, -noteFormat_1.NOTE_MD.length);
    const held = [...heldForDecryptedAnchor].filter((key) => key.startsWith(prefix));
    for (const key of held)
        heldForDecryptedAnchor.delete(key);
    const ops = getState().ops;
    const due = held.filter((key) => ops[key]?.op === 'upsert' && !ops[key]?.stale && !pushTimers.has(key));
    if (due.length === 0)
        return;
    let token;
    try {
        token = decryptToken(s.encryptedToken);
    }
    catch {
        return;
    }
    for (const rel of due) {
        let content;
        try {
            content = fs_1.default.readFileSync(path_1.default.join(notesDir, rel), 'utf-8');
        }
        catch {
            continue;
        }
        try {
            const outcome = await upsertRemoteFile(token, s.owner, s.repo, rel, content, { notesDir });
            if ((outcome === 'written' || outcome === 'identical') && (0, syncState_1.journalComplete)(getState(), rel, 'upsert'))
                persistState();
        }
        catch (err) {
            if (err instanceof RemoteChangedError)
                holdBackForRemoteChange(rel, 'upsert');
            // (Any other failure: the op stays for the drain.)
        }
    }
}
/**
 * A file of a note whose password was taken off here — the note.md on disk is a
 * plain one, its base (what GitHub has) an encrypted one — waits for that plain
 * note.md to go up ('held'): reaching GitHub before it, next to the encrypted
 * note.md, the device that encrypted would take it for a section it never held
 * and keep it apart (recoverSectionOfEncryptedNote) — a note taken out of its
 * password, left empty. The mirror of an encryption's order (note.md first, its
 * deletions after: sectionDeleteWaitsForAnchor). Base unreadable: not held.
 */
async function awaitsDecryptedAnchor(token, owner, repo, notesDir, relPath) {
    if (!(0, syncState_1.isNoteFilePath)(relPath))
        return false;
    const anchorRel = `${relPath.slice(0, relPath.indexOf('/'))}/${noteFormat_1.NOTE_MD}`;
    const base = (0, syncState_1.getCachedSha)(getState(), anchorRel);
    if (base === undefined)
        return false;
    let local;
    try {
        local = fs_1.default.readFileSync(path_1.default.join(notesDir, anchorRel), 'utf-8');
    }
    catch {
        return false;
    }
    if (/^encryption:/m.test(local) || (0, mirrorPlan_1.gitBlobSha)(local) === base)
        return false;
    const blob = await readBase(token, owner, repo, base);
    const held = blob.kind === 'ok' && /^encryption:/m.test(blob.content);
    if (held)
        heldForDecryptedAnchor.add(relPath);
    return held;
}
/**
 * An own note.md is up. The files of its note a decryption held for it
 * (awaitsDecryptedAnchor) go now, not at the next tick; and if it is an
 * encrypted one, the plain sections its encryption is waiting to delete
 * (scheduleDelete) too.
 */
async function deletePlainSections(anchorRel) {
    if (!anchorRel.endsWith(`/${noteFormat_1.NOTE_MD}`) || !notesDirPath)
        return;
    if (!isEncryptedNoteDir(notesDirPath, anchorRel)) {
        await sendHeldFiles(anchorRel);
        return;
    }
    const prefix = anchorRel.slice(0, -noteFormat_1.NOTE_MD.length);
    for (const [key, op] of Object.entries(getState().ops)) {
        if (op.op === 'delete' && !op.stale && key.startsWith(prefix) && !(0, syncState_1.sectionDeleteWaitsForAnchor)(getState(), key)) {
            await runScheduledDelete(key);
        }
    }
}
/**
 * A section of a note encrypted here was edited on another device, its note.md
 * on GitHub already being the encrypted one: no note lists that edit any more,
 * and it is in plain text. It is kept as a note of its own — NOT encrypted, and
 * said so (notice, title) — and the file deleted while it is still that version.
 * True = done (or its retry journaled); false = not this case, nothing was done.
 * Mirror of cloudSync's.
 */
async function recoverSectionOfEncryptedNote(token, owner, repo, relPath) {
    const notesDir = notesDirPath;
    if (!notesDir || !isEncryptedNoteDir(notesDir, relPath))
        return false;
    const anchorRel = `${relPath.slice(0, relPath.indexOf('/'))}/${noteFormat_1.NOTE_MD}`;
    // The file first, its note.md after: a section of a decryption only goes up after its
    // plain note.md (awaitsDecryptedAnchor), so a note.md still encrypted when read after
    // the file says that file is not one.
    const read = await getRemoteFile(token, owner, repo, relPath);
    const anchor = await getRemoteFile(token, owner, repo, anchorRel);
    if (anchor && !/^encryption:/m.test(anchor.content))
        return false; // the pull resolves the note
    if (!anchor && !(await remoteNoteExists(token, owner, repo, relPath)))
        return false;
    const file = anchor && read;
    if (!file)
        throw new Error(`could not be read on GitHub: ${relPath}`);
    const op = getState().ops[relPath];
    if (op?.recovered !== file.sha) {
        writeUnencryptedCopy(notesDir, anchorRel, file.content, undefined, () => {
            if (op?.op === 'delete')
                op.recovered = file.sha; // before anything else can fail: one copy of each version
        });
    }
    try {
        await removeRemoteFile(token, owner, repo, relPath, { diskSha: file.sha });
        (0, syncState_1.journalComplete)(getState(), relPath, 'delete');
    }
    catch (err) {
        if (!(err instanceof RemoteChangedError))
            throw err;
        (0, syncState_1.journalFail)(getState(), relPath, 'delete'); // written again meanwhile: the next drain keeps that version too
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
function writeUnencryptedCopy(notesDir, anchorRel, content, sectionName, written) {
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
/**
 * The note.md encrypted here is about to go up over GitHub's plain one
 * (`remoteAnchor`), which lists sections this disk never held (no file, no
 * base, nothing journaled): created on another device meanwhile. They are not
 * in the ciphertext (the structure gives way to the encryption), so they are
 * read NOW, while that plain note.md still lists them: once the encrypted one
 * is up, any device may take them for leftovers of the encryption and delete
 * them. Kept apart after the upload (keepStraysApart). A file not there (yet)
 * is left to the pull (its `strays`).
 */
async function readStraysOfEncryption(token, owner, repo, notesDir, anchorRel, remoteAnchor) {
    const dir = anchorRel.slice(0, anchorRel.indexOf('/'));
    const state = getState();
    const out = [];
    for (const { file, name } of (0, cloudSyncLogic_1.listAnchorSections)(remoteAnchor)) {
        const rel = `${dir}/${file}`;
        if ((0, agentTasks_1.isAgentFilePath)(rel) || state.ops[rel] || (0, syncState_1.getCachedSha)(state, rel) !== undefined || fs_1.default.existsSync(path_1.default.join(notesDir, rel)))
            continue;
        const read = await getRemoteFile(token, owner, repo, rel);
        if (read)
            out.push({ relPath: rel, name, content: read.content, sha: read.sha });
    }
    return out;
}
/**
 * The encryption is up: the sections readStraysOfEncryption read are kept as
 * notes of their own (with their names) and their deletion journaled, that
 * version recovered already — the drain deletes them, after this note.md
 * (deletePlainSections), through recoverSectionOfEncryptedNote: a version
 * written over them meanwhile gets its own copy.
 */
function keepStraysApart(notesDir, anchorRel, strays) {
    for (const stray of strays) {
        if (getState().ops[stray.relPath])
            continue;
        writeUnencryptedCopy(notesDir, anchorRel, stray.content, stray.name, () => {
            (0, syncState_1.journalRecord)(getState(), stray.relPath, 'delete', new Date().toISOString());
            const op = getState().ops[stray.relPath];
            if (op?.op === 'delete')
                op.recovered = stray.sha;
        });
    }
}
/**
 * The journaled `delete` of one file, now. A version of it this disk never held
 * is not deleted: held back (stale) — the pull this requests brings that version
 * back (an edit beats a deletion) — unless it has no note to go
 * back to (recoverSectionOfEncryptedNote). Throws on any other failure.
 */
async function deleteJournaledFile(token, owner, repo, relPath) {
    try {
        await removeRemoteFile(token, owner, repo, relPath, { diskSha: getState().ops[relPath]?.disk?.[relPath] });
        if ((0, syncState_1.journalComplete)(getState(), relPath, 'delete'))
            persistState();
    }
    catch (err) {
        if (!(err instanceof RemoteChangedError))
            throw err;
        if (await recoverSectionOfEncryptedNote(token, owner, repo, relPath))
            return;
        holdBackForRemoteChange(relPath, 'delete');
    }
}
/** Runs the journaled `delete` of one file now. */
async function runScheduledDelete(relPath) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return;
    try {
        const token = decryptToken(s.encryptedToken);
        await deleteJournaledFile(token, s.owner, s.repo, relPath);
    }
    catch (err) {
        (0, syncState_1.journalFail)(getState(), relPath, 'delete');
        persistState();
        syncError = `Failed to delete ${relPath} on GitHub: ${String(err)}`;
        console.error('[GitHubSync] delete failed:', String(err));
    }
}
/**
 * Deletes every remote blob under '<dir>/', note.md first: when that one fails,
 * nothing else is deleted (the call throws; the retry starts over). Past it,
 * one blob failure does not abort the rest, but the call THROWS if any blob
 * failed so callers journal it for retry (the retry deletes what is left). It also throws,
 * before deleting anything, when the tree listing came back truncated
 * (planRemoteDirDelete): files of the folder may be missing from it, and the
 * caller would complete the journal entry with part of the note still remote.
 * And — while GitHub is the active provider — it throws RemoteChangedError,
 * again before deleting anything, when a file of the folder is on GitHub a
 * version this disk may never have held: neither its base nor what the disk
 * held when the folder was deleted (remoteDirChangesSinceBase): the remote
 * edit beats the local deletion (see handleDeleteDirConflict). Not for an
 * orphan (isRemoteOrphan). A file another device writes between that check and
 * its delete is kept too, and what had been deleted of the note is put back
 * (its blobs are still there): half a note would be worse than either.
 */
async function deleteRemoteDirNow(token, owner, repo, dir) {
    // Uploads already queued or on the wire first: one of this very folder
    // landing after the listing would leave part of the note on GitHub.
    await enqueueMutation(async () => undefined);
    const listedAt = beginListing();
    let targets;
    const orphans = new Set();
    try {
        const { blobs, truncated } = await fetchRemoteTree(token, owner, repo);
        targets = (0, syncState_1.planRemoteDirDelete)(blobs, truncated, dir);
        if (!isCloudSyncEnabledFailClosed()) {
            const sent = sentVersions();
            for (const t of targets)
                if ((0, syncState_1.isNoteFilePath)(t.path) && sent[t.path])
                    await adoptSentVersion(token, owner, repo, t.path, t.sha, sent);
            // Files this device itself pushed after the listing are older in it than
            // their cached base — not a remote change.
            const changed = (0, syncState_1.remoteDirChangesSinceBase)(getState(), targets, (p) => mutatedSince(p, listedAt), getState().ops[dir]?.disk);
            for (const p of changed) {
                if (!(await isRemoteOrphan(token, owner, repo, dir, p)))
                    throw new RemoteChangedError(dir);
                orphans.add(p);
            }
        }
    }
    finally {
        endListing(listedAt);
    }
    let failures = 0;
    let lastError = '';
    const deleted = [];
    const disk = getState().ops[dir]?.disk;
    // note.md first: if it changed since the check, nothing has been deleted yet.
    const order = [...targets].sort((a, b) => Number(b.path.endsWith(`/${noteFormat_1.NOTE_MD}`)) - Number(a.path.endsWith(`/${noteFormat_1.NOTE_MD}`)));
    for (const b of order) {
        try {
            await removeRemoteFile(token, owner, repo, b.path, { diskSha: orphans.has(b.path) ? b.sha : disk?.[b.path] });
            deleted.push(b);
        }
        catch (err) {
            if (err instanceof RemoteChangedError) {
                await undoRemoteDirDelete(token, owner, repo, deleted);
                throw new RemoteChangedError(dir);
            }
            // note.md not deleted (or not known to be): nothing else goes — the retry
            // starts over, and an edit made there meanwhile keeps the note whole.
            if (b.path === `${dir}/${noteFormat_1.NOTE_MD}`)
                throw err;
            failures++;
            lastError = String(err);
            console.error(`[GitHubSync] delete dir blob failed for ${b.path}:`, String(err));
        }
    }
    if (failures > 0)
        throw new Error(`${failures} file(s) could not be deleted (${lastError})`);
    // note.md (deleted by this run or an earlier one) put back by another
    // device while the rest went — a restore of the whole note? The deletion is
    // undone, as above: half a note would be worse.
    const sections = deleted.filter((b) => b.path !== `${dir}/${noteFormat_1.NOTE_MD}`);
    if (sections.length > 0 && (await remoteAnchorExists(token, owner, repo, dir))) {
        await undoRemoteDirDelete(token, owner, repo, sections);
        throw new RemoteChangedError(dir);
    }
}
/** Puts back the files a folder deletion had already removed from GitHub (its blobs outlive them), note.md last. Best effort. */
async function undoRemoteDirDelete(token, owner, repo, deleted) {
    for (const b of [...deleted].reverse()) {
        try {
            const blob = await readRemoteBlob(token, owner, repo, b.sha);
            if (blob.kind === 'ok')
                await upsertRemoteFile(token, owner, repo, b.path, blob.content);
        }
        catch (err) {
            // Another device put its own there, or no network: the devices that have the note restore it (restoreRemoteDir).
            console.warn('[GitHubSync] a file of a note whose deletion was undone could not be put back:', String(err));
        }
    }
}
/** A remote file no note.md lists is an orphan once it is older than this (younger: its note.md may be on its way). */
const ORPHAN_MIN_AGE_MS = 10 * 60000;
/**
 * Is this remote section, which this device never saw, an orphan — the note.md
 * of its note does not list it and nobody has written it for a while? No device
 * shows it, so it does not keep a deleted note alive. Throws when it can't be told.
 */
async function isRemoteOrphan(token, owner, repo, dir, relPath) {
    const anchorRel = `${dir}/${noteFormat_1.NOTE_MD}`;
    if (relPath === anchorRel || (0, agentTasks_1.isAgentFilePath)(relPath) || (0, syncState_1.getCachedSha)(getState(), relPath) !== undefined)
        return false;
    const anchor = await getRemoteFile(token, owner, repo, anchorRel);
    if (!anchor || /^encryption:/m.test(anchor.content))
        return false;
    if ((0, cloudSyncLogic_1.listAnchorSectionFiles)(anchor.content).includes(relPath.slice(dir.length + 1)))
        return false;
    let commits;
    try {
        commits = (await githubRequest(token, 'GET', `/repos/${owner}/${repo}/commits?path=${encodeURIComponent(relPath)}&per_page=1`));
    }
    catch (err) {
        if (err instanceof GitHubApiError && err.status === 404)
            return false;
        throw err;
    }
    const at = Date.parse(commits?.[0]?.commit?.committer?.date ?? '');
    return Number.isFinite(at) && serverNow() - at >= ORPHAN_MIN_AGE_MS;
}
/**
 * A deleteDir found the note changed on GitHub since this device last saw it
 * (RemoteChangedError from deleteRemoteDirNow, nothing was deleted): the remote
 * edit beats the local deletion. The 'deleteDir' op is completed (it must not
 * be retried) and the cached bases under the folder dropped, so the next pull
 * — requested right away — downloads the remote note again as a folder this
 * device doesn't have. Logged only, no UI notice: the note simply comes back.
 */
function handleDeleteDirConflict(dir) {
    const state = getState();
    (0, syncState_1.journalComplete)(state, dir, 'deleteDir');
    (0, syncState_1.dropCachedShasUnder)(state, dir);
    persistState();
    console.warn('[GitHubSync] note deletion not applied on GitHub: the note changed there since the last sync — it will be downloaded again');
    remoteConflictListener?.();
}
/**
 * Removes a whole remote note directory (every blob under '<dir>/').
 * `contents`: what the disk held of it (relPath → text) when it was deleted.
 */
async function scheduleDeleteDir(dir, contents) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return;
    // Never synced: nothing remote to delete. The folder is usually gone by now —
    // isLocalOnlyDir answers from its memory of local-only folders.
    if (notesDirPath && (0, localOnlyNotes_1.isLocalOnlyDir)(notesDirPath, dir))
        return;
    if (originGateBlocked())
        return; // origin choice pending (see scheduleDelete)
    // Cancel any pending pushes for files inside this dir
    for (const key of [...pushTimers.keys()]) {
        if (key.startsWith(`${dir}/`)) {
            clearTimeout(pushTimers.get(key));
            pushTimers.delete(key);
        }
    }
    // Journal the dir delete before attempting it (also drops any file-level ops
    // under the dir — they are superseded). A lost remote delete makes the note
    // resurrect on the next pull, so failures keep the entry for retry.
    if ((0, syncState_1.journalRecord)(getState(), dir, 'deleteDir', new Date().toISOString(), { disk: deletedShas(contents) }))
        persistState();
    try {
        const token = decryptToken(s.encryptedToken);
        await deleteRemoteDirNow(token, s.owner, s.repo, dir);
        if ((0, syncState_1.journalComplete)(getState(), dir, 'deleteDir'))
            persistState();
    }
    catch (err) {
        if (err instanceof RemoteChangedError) {
            handleDeleteDirConflict(dir);
            return;
        }
        (0, syncState_1.journalFail)(getState(), dir, 'deleteDir');
        persistState();
        syncError = `Failed to delete note folder "${dir}" on GitHub: ${String(err)}`;
        console.error('[GitHubSync] delete dir failed:', String(err));
    }
}
// ── Journal retry (durability for failed remote mutations) ───────────────────
let retryInFlight = false;
/**
 * Drains the persistent journal of pending remote mutations, executing each op:
 * upserts re-read the CURRENT on-disk content (an upsert whose local file is
 * gone is discarded — its removal is covered by its own delete/deleteDir
 * entry); deletes/deleteDirs re-run the remote removal. Successful ops leave
 * the journal; failed ones stay (attempts++) for the next round — there is no
 * attempt cap that would silently drop a delete (a lost remote delete = a note
 * that resurrects). Called from main.ts on every auto-sync tick BEFORE
 * pullNotes, and once after the initial pull succeeds.
 *
 * Retried upserts do NOT bump `lastSync` — same rationale as pushPathsNow:
 * bumping it would expose OTHER still-pending local notes to the pull's
 * deletion rule.
 *
 * Gated on initialPullStatus === 'ok' like regular pushes: retrying before the
 * first successful pull could overwrite a newer remote version.
 *
 * `stale` ops are skipped: their conditional mutation was already held back
 * because the file changed on GitHub — re-sending would be held back again;
 * the pull resolves them. A conditional mutation held back NOW
 * (RemoteChangedError) flags its op stale and asks for a pull — no syncError.
 */
async function retrySyncJournal(notesDir) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return;
    notesDirPath = notesDir;
    // Re-evaluated (not cached): the tick drains BEFORE it pulls.
    if (refreshOriginGate() !== 'clear')
        return;
    if (initialPullStatus !== 'ok')
        return;
    if (retryInFlight)
        return;
    const state = getState();
    // What a command of the CLI could not upload goes with this drain (takeOverCliLeftovers).
    if (takeOverCliLeftovers(notesDir, s))
        persistState();
    const entries = Object.entries(state.ops)
        .sort((a, b) => a[1].queuedAt.localeCompare(b[1].queuedAt));
    if (entries.length === 0)
        return;
    retryInFlight = true;
    try {
        let token;
        try {
            token = decryptToken(s.encryptedToken);
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            syncError = `Failed to decrypt GitHub token. Please reconnect GitHub sync. (${msg})`;
            return;
        }
        const owner = s.owner;
        const repo = s.repo;
        notesDirPath = notesDir;
        for (const [key, entry] of entries) {
            // Completed or replaced meanwhile (e.g. a pull resolved the folder, or a
            // newer intent was recorded) — the snapshot entry is no longer the op.
            if (state.ops[key] !== entry)
                continue;
            // Held back by a conditional check — the pull resolves it.
            if (entry.stale)
                continue;
            // A live debounce timer for this path will push fresher content shortly —
            // let it handle the upsert instead of racing it here.
            if (entry.op === 'upsert' && pushTimers.has(key))
                continue;
            // The plain sections of a note encrypted here wait for its encrypted
            // note.md (pending, or held back): if GitHub's note wins instead, they
            // must still be there. Any other section goes first, and the note.md
            // that no longer lists it after (anchorAwaitsSectionDeletes).
            if (entry.op === 'delete' && (0, syncState_1.sectionDeleteWaitsForAnchor)(state, key) && noteDirEncryptedOnDisk(notesDir, key))
                continue;
            const action = (0, syncState_1.resolveRetryAction)(entry.op, fs_1.default.existsSync(path_1.default.join(notesDir, key)));
            if (action === 'discard') {
                if ((0, syncState_1.journalComplete)(state, key, entry.op))
                    persistState();
                continue;
            }
            try {
                if (action === 'upsert') {
                    const content = fs_1.default.readFileSync(path_1.default.join(notesDir, key), 'utf-8');
                    const outcome = await upsertRemoteFile(token, owner, repo, key, content, { notesDir });
                    // The disk moved on while queued: whatever replaced it owns the path
                    // now (its own timer, or the pull) — leave the entry to them.
                    if (outcome === 'superseded' || outcome === 'held')
                        continue;
                    // Race guard: if the user edited this file WHILE the retry push was in
                    // flight, schedulePushUnguarded armed a new debounce timer and its
                    // journalRecord was a same-op no-op (the entry we're retrying was kept).
                    // Completing it here would erase that NEWER intent — if the app closed
                    // during the debounce window, the fresh edit would be lost from the
                    // journal. Leave the entry alive; the pending timer will complete or
                    // fail it.
                    if (pushTimers.has(key))
                        continue;
                }
                else if (action === 'delete') {
                    await deleteJournaledFile(token, owner, repo, key);
                    continue;
                }
                else {
                    await deleteRemoteDirNow(token, owner, repo, key);
                }
                if ((0, syncState_1.journalComplete)(state, key, entry.op))
                    persistState();
                if (action === 'upsert')
                    await deletePlainSections(key);
            }
            catch (err) {
                if (err instanceof RemoteChangedError) {
                    if (entry.op === 'deleteDir')
                        handleDeleteDirConflict(key);
                    else
                        holdBackForRemoteChange(key, entry.op);
                    continue;
                }
                (0, syncState_1.journalFail)(state, key, entry.op);
                persistState();
                syncError = `Sync retry (${entry.op} ${key}) failed: ${String(err)}`;
                console.error(`[GitHubSync] journal retry failed for ${entry.op} ${key}:`, String(err));
            }
        }
    }
    finally {
        retryInFlight = false;
    }
}
// The CLI's leftovers this app took over in this session: relPath → the text journaled.
const cliLeftoversTaken = new Map();
/**
 * Journals as uploads of this app what a command of the CLI of this computer
 * could not upload to GitHub (its pendingUpserts: cut off by the network,
 * killed) — see cliLeftoversToTakeOver. The drain sends them like the app's
 * own: conditioned to the shared base, merged by the pull if GitHub moved.
 * Not while Cloud owns the sync. Returns whether the journal changed.
 */
function takeOverCliLeftovers(notesDir, s) {
    if (!s.owner || !s.repo || isCloudSyncEnabledFailClosed())
        return false;
    const pending = (0, diskBases_1.cliGithubPending)({ owner: s.owner, repo: s.repo, notesDir });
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
            const base = (0, syncState_1.getCachedSha)(state, relPath);
            return base === undefined ? null : (0, mirrorPlan_1.gitBlobSha)(content) === base;
        },
        taken: cliLeftoversTaken,
    });
    let changed = false;
    for (const f of picked) {
        cliLeftoversTaken.set(f.relPath, f.content);
        if ((0, syncState_1.journalRecord)(state, f.relPath, 'upsert', new Date().toISOString()))
            changed = true;
    }
    if (picked.length > 0)
        console.log(`[GitHubSync] uploading ${picked.length} file(s) a noteflow command could not upload`);
    return changed;
}
// ── One-time remote format migration (v1 flat files → v2 folders) ────────────
let remoteMigrationInFlight = false;
/**
 * Brings the remote repo to format v2: converts any remaining root-level flat
 * note files into folders, pushes every local note folder, deletes the old
 * flat files and finally uploads the `.noteflow-format` marker. Idempotent and
 * cheap once done (guarded by `remoteFormatMigratedAt` in settings).
 *
 * Sequencing safety: callers run this AFTER a successful pull (which is
 * additive-only while the remote is v1), and the marker is pushed LAST so
 * other v2 clients keep their deletion logic disabled until the conversion
 * has fully landed. Returns true when a migration actually ran.
 */
async function migrateRemoteToV2IfNeeded(notesDir) {
    const s = syncSettings ?? loadSyncSettings();
    if (!s.enabled || !s.encryptedToken || !s.owner || !s.repo)
        return false;
    if (s.remoteFormatMigratedAt)
        return false;
    if (initialPullStatus !== 'ok')
        return false;
    if (originGateBlocked())
        return false;
    if (remoteMigrationInFlight)
        return false;
    remoteMigrationInFlight = true;
    try {
        const token = decryptToken(s.encryptedToken);
        const blobs = await listRemoteTree(token, s.owner, s.repo);
        const hasMarker = blobs.some((b) => b.path === noteFormat_1.FORMAT_MARKER_FILE);
        const flatNotes = rootFlatNoteBlobs(blobs);
        if (hasMarker && flatNotes.length === 0) {
            // Remote already fully v2 (migrated by another device) — just record it.
            persistMigratedAt(s);
            return false;
        }
        console.log(`[GitHubSync] migrating remote to format v2 (${flatNotes.length} flat note(s))`);
        // 1) Convert remote flat notes locally first so nothing is lost: notes that
        //    only exist remotely (or are NEWER remotely — an old client pushed after
        //    our local migration) are written as local folders before deletion.
        //    A flat note that could not be read or converted is NOT deleted in
        //    step 3 (it would be lost: the local folder may lack it), and the
        //    migration is not recorded — see `unconverted` below.
        const unconverted = new Set();
        for (const blob of flatNotes) {
            try {
                const remote = await getRemoteFile(token, s.owner, s.repo, blob.path);
                if (!remote) {
                    unconverted.add(blob.path);
                    continue;
                }
                const dir = blob.path.replace(/\.md$/i, '');
                const localAnchorPath = path_1.default.join(notesDir, dir, noteFormat_1.NOTE_MD);
                if (fs_1.default.existsSync(localAnchorPath)) {
                    const localTs = parseUpdatedTimestamp(extractUpdatedTimestamp(fs_1.default.readFileSync(localAnchorPath, 'utf-8')));
                    const remoteTs = parseUpdatedTimestamp(extractUpdatedTimestamp(remote.content));
                    if (localTs !== null && remoteTs !== null && remoteTs <= localTs)
                        continue; // local folder is current
                }
                const note = (0, noteFormat_1.parseLegacyNoteRaw)(remote.content);
                const { files } = (0, noteFormat_1.serializeNoteFolder)(note, { preserveUpdated: true });
                fs_1.default.mkdirSync(path_1.default.join(notesDir, dir), { recursive: true });
                for (const [f, content] of Object.entries(files)) {
                    fs_1.default.writeFileSync(path_1.default.join(notesDir, dir, f), content, 'utf-8');
                }
            }
            catch (err) {
                unconverted.add(blob.path);
                console.error(`[GitHubSync] remote migration: failed to convert ${blob.path}:`, String(err));
            }
        }
        // 2) Push every local note folder + metadata
        await pushAllNotes(notesDir);
        // 3) Delete the old flat files from the remote — except the unconverted ones
        for (const blob of flatNotes) {
            if (unconverted.has(blob.path))
                continue;
            try {
                await removeRemoteFile(token, s.owner, s.repo, blob.path);
            }
            catch (err) {
                console.error(`[GitHubSync] remote migration: failed to delete ${blob.path}:`, String(err));
            }
        }
        // Some flat note could not be converted: no marker and no
        // `remoteFormatMigratedAt`, so the remote stays "not v2" (every pull stays
        // additive-only, other clients keep their deletion rule off) and the
        // migration runs again on the next trigger — boot, manual pull, connect;
        // never a loop (none of them is periodic). Converted notes are already
        // gone from the remote, so the retry only re-reads the failed ones.
        if (unconverted.size > 0) {
            console.warn(`[GitHubSync] remote migration incomplete: ${unconverted.size} flat note(s) could not be read — kept on GitHub, retried later`);
            return true;
        }
        // 4) Marker LAST — it flips other clients into full v2 behaviour
        await upsertRemoteFile(token, s.owner, s.repo, noteFormat_1.FORMAT_MARKER_FILE, `${noteFormat_1.NOTE_FORMAT_VERSION}\n`);
        persistMigratedAt(s);
        console.log('[GitHubSync] remote format migration complete');
        return true;
    }
    finally {
        remoteMigrationInFlight = false;
    }
}
function persistMigratedAt(s) {
    // Re-read the live settings — a debounced push may have bumped lastSync
    // while the migration was running.
    const latest = syncSettings ?? s;
    syncSettings = { ...latest, remoteFormatMigratedAt: new Date().toISOString() };
    const settings = readSettings();
    settings.githubSync = syncSettings;
    writeSettings(settings);
}
// ── Helpers ───────────────────────────────────────────────────────────────────
function extractUpdatedTimestamp(content) {
    const match = content.match(/^updated:\s*['"]?([^'"\n]+)['"]?\s*$/m);
    return match ? match[1].trim() : null;
}
function parseUpdatedTimestamp(value) {
    if (!value)
        return null;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
}
