"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BaseView = exports.baseStoreIo = void 0;
exports.nodeAgentLockEnv = nodeAgentLockEnv;
exports.withNoteLockNow = withNoteLockNow;
exports.takeNoteLock = takeNoteLock;
exports.syncBasesRoot = syncBasesRoot;
exports.storeNotesDir = storeNotesDir;
exports.shaBases = shaBases;
exports.cloudBases = cloudBases;
exports.openAppBaseStore = openAppBaseStore;
exports.forgetAppStores = forgetAppStores;
exports.cliCloudPending = cliCloudPending;
exports.cliGithubPending = cliGithubPending;
exports.cliPendingDirDeletes = cliPendingDirDeletes;
exports.cliDeletionStands = cliDeletionStands;
exports.cliSending = cliSending;
// The app's side of the base store (baseStore.ts): the disk, the locks of the
// CLI's settings dir, and the copy of the bases each sync engine works with
// (BaseView). The CLI's counterpart is in cli/noteflow.js ("Shared bases").
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const crypto_1 = require("crypto");
const agentLock_1 = require("./agentLock");
const cliConnectLogic_1 = require("./cliConnectLogic");
const settingsFile_1 = require("./settingsFile");
const mirrorPlan_1 = require("./mirrorPlan");
const cloudSyncLogic_1 = require("./cloudSyncLogic");
const syncOrigin_1 = require("./syncOrigin");
const baseStore_1 = require("./baseStore");
/**
 * How long the main process may wait for the lock of the store (held for
 * milliseconds; a dead holder's is taken over at once). Busy after it: nothing is
 * written, the caller keeps its changes and tries again a moment later.
 */
const STORE_LOCK_WAIT_MS = 60;
/** At most this many writes of the sent versions wait for the lock (the oldest go first). */
const MAX_QUEUED_ALSO = 500;
const STORE_LOCK_RETRY_MS = 5;
function pause(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
// Lock folders already there (made once per process: a lock is taken per note on every pull).
const lockDirsMade = new Set();
function nodeAgentLockEnv() {
    return {
        io: {
            mkdirp: (dir) => {
                if (lockDirsMade.has(dir) && fs_1.default.existsSync(dir))
                    return;
                fs_1.default.mkdirSync(dir, { recursive: true });
                lockDirsMade.add(dir);
            },
            createExclusive: (file, text) => { fs_1.default.writeFileSync(file, text, { encoding: 'utf-8', flag: 'wx' }); },
            readText: (file) => fs_1.default.readFileSync(file, 'utf-8'),
            mtimeMs: (file) => fs_1.default.statSync(file).mtimeMs,
            unlink: (file) => { fs_1.default.unlinkSync(file); },
        },
        lockDir: (0, agentLock_1.agentLockDirFor)(process.platform, process.env, os_1.default.homedir()),
        pid: process.pid,
        host: os_1.default.hostname(),
        now: () => Date.now(),
        newToken: () => (0, crypto_1.randomBytes)(8).toString('hex'),
        pidAlive: (pid) => {
            try {
                process.kill(pid, 0);
                return true;
            }
            catch (err) {
                return err?.code === 'EPERM';
            }
        },
    };
}
/**
 * Runs `work` holding the lock of a note folder, without waiting for it: a pull
 * plans and applies a folder under it. Null = busy (another process of this
 * computer is writing that note): the folder is left for the next cycle. With no
 * folder for the locks nobody holds any: it runs.
 */
function withNoteLockNow(dirname, work) {
    const lock = takeNoteLock(dirname);
    if (!lock)
        return null;
    try {
        return { value: work() };
    }
    finally {
        lock.release();
    }
}
/** withNoteLockNow for a block that is not one function (synchronous all the same: nothing awaited before release). */
function takeNoteLock(dirname) {
    const env = nodeAgentLockEnv();
    let attempt = (0, agentLock_1.tryAgentLock)(env, dirname);
    if (attempt.status === 'busy' && attempt.clearedStale)
        attempt = (0, agentLock_1.tryAgentLock)(env, dirname);
    if (attempt.status === 'busy')
        return null;
    if (attempt.status === 'unavailable')
        return { release: () => { } };
    const { lock } = attempt;
    return { release: () => (0, agentLock_1.releaseAgentLock)(env, lock) };
}
function withStoreLock(name, fn) {
    const env = nodeAgentLockEnv();
    const asked = Number(process.env.NOTEFLOW_STATE_LOCK_WAIT_MS); // test hook, the CLI's
    let sleeps = Math.ceil((asked > 0 ? asked : STORE_LOCK_WAIT_MS) / STORE_LOCK_RETRY_MS);
    for (;;) {
        const attempt = (0, agentLock_1.tryAgentLock)(env, name);
        if (attempt.status === 'taken') {
            try {
                return fn(true);
            }
            finally {
                (0, agentLock_1.releaseAgentLock)(env, attempt.lock);
            }
        }
        if (attempt.status === 'unavailable' || sleeps-- <= 0)
            return fn(false);
        if (!attempt.clearedStale)
            pause(STORE_LOCK_RETRY_MS);
    }
}
exports.baseStoreIo = {
    readText: (file) => {
        for (let attempt = 1;; attempt++) {
            try {
                return fs_1.default.readFileSync(file, 'utf-8');
            }
            catch (err) {
                if (err?.code === 'ENOENT')
                    return null;
                if (attempt >= 5)
                    throw err;
                pause(STORE_LOCK_RETRY_MS); // Windows, while another process replaces it
            }
        }
    },
    writeAtomic: (file, text) => {
        // A file not there yet (the text of a base, mostly: many in a first pull) has
        // nothing to resolve nor to keep: written aside and put in place.
        if (fs_1.default.existsSync(file))
            return (0, settingsFile_1.writeFileAtomicSync)(file, text);
        const tmp = path_1.default.join(path_1.default.dirname(file), `.${path_1.default.basename(file)}.${process.pid}.${(0, crypto_1.randomBytes)(4).toString('hex')}.tmp`);
        try {
            fs_1.default.writeFileSync(tmp, text, { encoding: 'utf-8', mode: 0o600, flag: 'wx' });
            fs_1.default.renameSync(tmp, file);
        }
        catch (err) {
            try {
                fs_1.default.unlinkSync(tmp);
            }
            catch { /* never made */ }
            throw err;
        }
    },
    signature: (file) => {
        try {
            const st = fs_1.default.statSync(file);
            return `${st.mtimeMs}:${st.size}:${st.ino}`;
        }
        catch {
            return '';
        }
    },
    mtimeMs: (file) => fs_1.default.statSync(file).mtimeMs,
    touch: (file) => {
        const now = new Date();
        fs_1.default.utimesSync(file, now, now);
    },
    mkdirp: (dir) => { fs_1.default.mkdirSync(dir, { recursive: true, mode: 0o700 }); },
    rename: (from, to) => { fs_1.default.renameSync(from, to); },
    remove: (target) => {
        try {
            fs_1.default.rmSync(target, { recursive: true, force: true });
        }
        catch { /* in use: tried again next time */ }
    },
    list: (dir) => {
        try {
            return fs_1.default.readdirSync(dir);
        }
        catch {
            return [];
        }
    },
    withLock: withStoreLock,
    sha256: (text) => (0, crypto_1.createHash)('sha256').update(text, 'utf8').digest('hex'),
    gitBlobSha: mirrorPlan_1.gitBlobSha,
    now: () => Date.now(),
    warn: (text) => console.warn(text),
    caseInsensitive: process.platform === 'win32' || process.platform === 'darwin',
    sep: path_1.default.sep,
};
function cliSettingsDir() {
    return path_1.default.dirname((0, cliConnectLogic_1.cliSettingsPath)(process.platform, process.env, os_1.default.homedir()));
}
function syncBasesRoot() {
    return path_1.default.join(cliSettingsDir(), 'sync-bases');
}
const realDirs = new Map();
/**
 * The notes dir as the stores name it: the real one (links, drive letters and short
 * names resolved) — of a dir not created yet, its nearest existing parent's, plus
 * the rest as written, so that the name does not change once it exists. The CLI
 * does the same.
 */
function storeNotesDir(notesDir) {
    const known = realDirs.get(notesDir);
    if (known)
        return known;
    const full = (0, syncOrigin_1.normalizeNotesDir)(notesDir);
    const rest = [];
    for (let at = full;; at = path_1.default.dirname(at)) {
        try {
            const real = (0, syncOrigin_1.normalizeNotesDir)(path_1.default.join(fs_1.default.realpathSync.native(at), ...rest));
            if (rest.length === 0)
                realDirs.set(notesDir, real);
            return real;
        }
        catch {
            if (path_1.default.dirname(at) === at)
                return full;
            rest.unshift(path_1.default.basename(at));
        }
    }
}
/**
 * A state file of an earlier version as a source of bases. `ownSig`: its signature
 * as this process last wrote it (nothing new in it). `here` false = maybe of other
 * notes: only the bases this disk is exactly are taken.
 */
function legacySource(file, ownSig, isLocal, parse) {
    const sig = exports.baseStoreIo.signature(file);
    return {
        id: file,
        sig: sig === ownSig ? '' : sig,
        read: () => {
            try {
                const data = JSON.parse(exports.baseStoreIo.readText(file) ?? 'null');
                if (typeof data !== 'object' || data === null || Array.isArray(data))
                    return null;
                const obj = data;
                const got = parse(obj);
                if (!got)
                    return null;
                const entries = got.here ? got.bases : Object.fromEntries(Object.entries(got.bases).filter(([rel, base]) => isLocal(rel, base)));
                return { entries, shared: obj.sharedBases === true };
            }
            catch {
                return null;
            }
        },
    };
}
/** `shas` of a GitHub state file, as bases. */
function shaBases(v) {
    const out = {};
    if (typeof v !== 'object' || v === null || Array.isArray(v))
        return out;
    for (const [rel, sha] of Object.entries(v))
        if (typeof sha === 'string' && sha)
            out[rel] = { sha };
    return out;
}
/** `bases` of a Cloud state file. */
function cloudBases(v) {
    const out = {};
    if (typeof v !== 'object' || v === null || Array.isArray(v))
        return out;
    for (const [rel, raw] of Object.entries(v)) {
        const base = (0, baseStore_1.parseFileBase)('cloud', raw);
        if (base)
            out[rel] = base;
    }
    return out;
}
/** Was this state file of the CLI written for these notes? One from before it said so: for the default dir. */
function ofThisDir(data, notesDir, defaultDir) {
    if (typeof data.notesDir === 'string')
        return (0, syncOrigin_1.sameNotesDir)(data.notesDir, notesDir);
    return data.notesDir === undefined && (0, syncOrigin_1.sameNotesDir)(notesDir, defaultDir);
}
function openAppBaseStore(o) {
    const ownFile = path_1.default.join(o.userData, o.backend === 'github' ? 'sync-state.json' : 'cloud-sync-state.json');
    const cliFile = path_1.default.join(cliSettingsDir(), o.backend === 'github' ? 'cli-github-state.json' : 'cli-cloud-state.json');
    const ofCli = (data) => {
        const here = ofThisDir(data, o.notesDir, o.defaultDir);
        if (o.backend === 'cloud')
            return data.userId === o.remote ? { here, bases: cloudBases(data.bases) } : null;
        return `${String(data.owner)}/${String(data.repo)}`.toLowerCase() === o.remote.toLowerCase() ? { here, bases: shaBases(data.shas) } : null;
    };
    const ofApp = (data) => {
        const bases = o.ownBases(data);
        return bases && { here: true, bases };
    };
    const isLocal = (rel, base) => {
        try {
            const text = fs_1.default.readFileSync(path_1.default.join(o.notesDir, rel), 'utf-8');
            return 'sha' in base ? (0, mirrorPlan_1.gitBlobSha)(text) === base.sha : (0, cloudSyncLogic_1.hashForBase)(rel, text) === base.hash;
        }
        catch {
            return false;
        }
    };
    return (0, baseStore_1.openBaseStore)(exports.baseStoreIo, {
        root: syncBasesRoot(),
        id: {
            backend: o.backend, notesDir: storeNotesDir(o.notesDir), remote: o.remote, ...(o.repoId !== undefined ? { repoId: o.repoId } : {}),
        },
        legacy: () => [legacySource(ownFile, o.ownSig(), isLocal, ofApp), legacySource(cliFile, '', isLocal, ofCli)],
        isLocal,
        ...(o.backend === 'cloud'
            ? { contentDirs: [path_1.default.join(o.userData, 'cloud-base-content'), path_1.default.join(cliSettingsDir(), 'cli-cloud-base-content')] }
            : {}),
    });
}
/** Every store of this notes dir and backend but `keep`'s: they no longer describe these notes. */
function forgetAppStores(backend, notesDir, keep) {
    (0, baseStore_1.forgetStoresOfDir)(exports.baseStoreIo, syncBasesRoot(), backend, storeNotesDir(notesDir), keep);
}
/**
 * The bases an engine works with: a plain record it reads and edits, kept equal
 * to the store. `pull` brings what other processes moved (its own unsaved edits
 * stay on top); `push` saves its edits, each one only while nobody moved that
 * base meanwhile.
 */
class BaseView {
    constructor(store, toBase, ofBase) {
        this.store = store;
        this.toBase = toBase;
        this.ofBase = ofBase;
        this.seen = {};
        this.from = null;
        /** What else went with a push that could not be saved (the sent versions): it goes with the next one, in order. */
        this.queued = [];
    }
    moves(current) {
        const out = [];
        for (const rel of Object.keys(current)) {
            const to = this.toBase(current[rel]);
            if (!(0, baseStore_1.sameFileBase)(this.seen[rel], to))
                out.push([rel, { from: [this.seen[rel] ?? null], to }]);
        }
        for (const rel of Object.keys(this.seen))
            if (current[rel] === undefined)
                out.push([rel, { from: [this.seen[rel]], to: null }]);
        return out;
    }
    taken(state, files = state.files) {
        this.from = state;
        this.seen = state.files;
        const out = {};
        for (const rel of Object.keys(files))
            out[rel] = this.ofBase(files[rel]);
        return out;
    }
    /** The last pull could not read the store (what the view has is of before): nothing destructive is decided on it. */
    get stale() {
        return this.store.stale;
    }
    /**
     * `maxAgeMs`: a reading this recent is good enough — never inside a note's lock.
     * The store unreadable for a moment: what this view has (and `stale`).
     */
    pull(current, maxAgeMs = 0) {
        let state;
        try {
            state = this.store.read(maxAgeMs);
        }
        catch (err) {
            if (err instanceof baseStore_1.BaseStoreUnavailableError)
                return current;
            throw err;
        }
        if (state === this.from)
            return current;
        const moves = this.from ? this.moves(current) : [];
        const next = { ...state, files: { ...state.files }, sent: {} };
        (0, baseStore_1.applyBaseMoves)(next, moves);
        return this.taken(state, next.files);
    }
    /**
     * `also`: what else goes in the same write (the sent versions). Throws when it can't
     * be saved — BaseStoreBusyError without the lock: the edits stay here, and `also`
     * goes with the next push (the changes of the sent versions are idempotent).
     */
    push(current, also) {
        if (also)
            this.queued = [...this.queued, also].slice(-MAX_QUEUED_ALSO);
        const mine = this.from ? current : this.pull(current);
        const moves = this.moves(mine);
        const extra = this.queued;
        if (moves.length === 0 && extra.length === 0)
            return mine;
        const next = this.taken(this.store.update((s) => {
            const moved = (0, baseStore_1.applyBaseMoves)(s, moves);
            let changed = false;
            for (const change of extra)
                changed = change(s) || changed;
            return changed || moved;
        }));
        this.queued = this.queued.slice(extra.length);
        return next;
    }
}
exports.BaseView = BaseView;
/** The note files the CLI has not been able to upload to Cloud yet, for this account (cliCloud.pendingUpserts in its settings.json). */
function cliCloudPending(userId) {
    try {
        const data = JSON.parse(fs_1.default.readFileSync(path_1.default.join(cliSettingsDir(), 'settings.json'), 'utf-8'));
        const c = data?.cliCloud;
        if (!c || !userId || c.userId !== userId || !Array.isArray(c.pendingUpserts))
            return new Set();
        return new Set(c.pendingUpserts.filter((rel) => typeof rel === 'string'));
    }
    catch {
        return new Set();
    }
}
/** Is the repo of a state file of the CLI the connected one? GitHub's owner/repo names ignore case (as the base store's key). */
function sameGithubRepo(data, remote) {
    return typeof data?.owner === 'string' && typeof data.repo === 'string' &&
        data.owner.toLowerCase() === remote.owner.toLowerCase() && data.repo.toLowerCase() === remote.repo.toLowerCase();
}
/**
 * The note files the CLI has not been able to upload to GitHub yet, for this repo and
 * notes dir (pendingUpserts of its cli-github-state.json; without its notes dir, none).
 * Best effort: unreadable → none.
 */
function cliGithubPending(remote) {
    try {
        const data = JSON.parse(fs_1.default.readFileSync(path_1.default.join(cliSettingsDir(), 'cli-github-state.json'), 'utf-8'));
        if (!sameGithubRepo(data, remote) || !Array.isArray(data.pendingUpserts))
            return new Set();
        if (typeof data.notesDir !== 'string' || storeNotesDir(data.notesDir) !== storeNotesDir(remote.notesDir))
            return new Set();
        return new Set(data.pendingUpserts.filter((rel) => typeof rel === 'string'));
    }
    catch {
        return new Set();
    }
}
/**
 * The note folders `noteflow delete` removed from this disk and has not deleted
 * on the remote yet (its `pendingDirDeletes`, written BEFORE the folder goes),
 * each with the versions it is deleting: settings.json's cliCloud for this
 * account (path → seq), or cli-github-state.json for this repo and notes dir
 * (path → blob sha; without its notes dir, none). The app does not download such
 * a folder again while the remote still holds exactly those versions — it would
 * undo that deletion before the CLI resumes it ('noteflow push' / 'pull') — see
 * cliDeletionStands. Best effort: unreadable → none.
 */
function cliPendingDirDeletes(remote) {
    const out = new Map();
    const versions = (v) => {
        const res = {};
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            for (const [rel, x] of Object.entries(v))
                if (typeof x === 'string' || typeof x === 'number')
                    res[rel] = x;
        }
        return res;
    };
    try {
        if (remote.backend === 'cloud') {
            const data = JSON.parse(fs_1.default.readFileSync(path_1.default.join(cliSettingsDir(), 'settings.json'), 'utf-8'));
            const c = data?.cliCloud;
            const all = c && remote.userId && c.userId === remote.userId ? c.pendingDirDeletes : null;
            if (all && typeof all === 'object') {
                for (const [dir, entry] of Object.entries(all))
                    out.set(dir, versions(entry?.rows));
            }
            return out;
        }
        const data = JSON.parse(fs_1.default.readFileSync(path_1.default.join(cliSettingsDir(), 'cli-github-state.json'), 'utf-8'));
        if (!sameGithubRepo(data, remote))
            return out;
        if (typeof data.notesDir !== 'string' || storeNotesDir(data.notesDir) !== storeNotesDir(remote.notesDir))
            return out;
        if (data.pendingDirDeletes && typeof data.pendingDirDeletes === 'object') {
            for (const [dir, left] of Object.entries(data.pendingDirDeletes))
                out.set(dir, versions(left));
        }
        return out;
    }
    catch {
        return out;
    }
}
/**
 * Does the deletion `noteflow delete` journaled for a folder (its versions,
 * cliPendingDirDeletes) still stand against what the remote holds of it now
 * (`there`: path → sha / seq, alive files only)? Not when anything there is
 * another version, or a file it did not delete: somebody wrote the note since
 * — that edit beats the deletion, the note comes back here (and the CLI drops
 * the entry when it resumes it).
 */
function cliDeletionStands(versions, there) {
    for (const [rel, v] of there)
        if (versions[rel] !== v)
            return false;
    return true;
}
/** What the CLI gave up sending is not waited for longer than this (SENDING_STALE_MS in cli/noteflow.js). */
const CLI_SENDING_STALE_MS = 5 * 60000;
/** The files of a note folder a command of the CLI is sending right now (the '<folder>.<token>.sending' marks next to the locks). */
function cliSending(dirname) {
    const out = new Set();
    const { lockDir, host, pidAlive } = nodeAgentLockEnv();
    const prefix = `${encodeURIComponent(dirname)}.`;
    for (const name of exports.baseStoreIo.list(lockDir)) {
        if (!name.startsWith(prefix) || !name.endsWith('.sending'))
            continue;
        try {
            const info = JSON.parse(fs_1.default.readFileSync(path_1.default.join(lockDir, name), 'utf-8'));
            const age = Date.now() - Date.parse(String(info.at));
            if (!(age >= -CLI_SENDING_STALE_MS && age <= CLI_SENDING_STALE_MS) || info.unsent === true || !Array.isArray(info.files))
                continue;
            if (info.host === host && Number.isInteger(info.pid) && !pidAlive(info.pid))
                continue;
            for (const f of info.files)
                if (typeof f === 'string')
                    out.add(f);
        }
        catch { /* gone meanwhile */ }
    }
    return out;
}
