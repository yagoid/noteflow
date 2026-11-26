"use strict";
// The bases of a notes dir, shared by every process of this computer — the app,
// each command of the CLI, a development build: one store per (notes dir,
// backend, repo or account), under the CLI's settings dir:
//
//   sync-bases/<key>/state.json     what this DISK descends from (+ .bak)
//   sync-bases/<key>/content/<hash> the texts behind those bases
//
// `files[rel]` = the version of the remote the file on this disk descends from.
// It is a fact of the disk, not of each of them. Rules:
//   I1  a base moves only once the disk holds that version (or a descendant);
//   I2  file by file, as each upload is confirmed;
//   I3  plan (disk + base) and apply (disk, then base) happen under the note's
//       lock (agentLock.ts), never across a request;
//   I4  a base that moved after a listing was read is not used with it.
// `sent[rel]` = versions this disk held that are, or may be, on the remote
// without their answer having been seen: found there, they are its own.
//
// Pure logic over an injected IO, no imports: scripts/gen-cli-section-merge.cjs
// writes this module into cli/noteflow.js, so both sides read and write one format.
//
// The state files of earlier versions (sync-state.json, cli-github-state.json,
// cloud-sync-state.json, cli-cloud-state.json) are still written, each by its
// process, with `sharedBases: true`: an earlier version finds its state there,
// and its own write drops that mark, so what it did is imported (importLegacy).
Object.defineProperty(exports, "__esModule", { value: true });
exports.BaseStoreUnavailableError = exports.BaseStoreBusyError = void 0;
exports.parseFileBase = parseFileBase;
exports.sameFileBase = sameFileBase;
exports.emptyBaseState = emptyBaseState;
exports.parseBaseState = parseBaseState;
exports.markRevived = markRevived;
exports.clearRevived = clearRevived;
exports.baseStoreKeyText = baseStoreKeyText;
exports.applyBaseMoves = applyBaseMoves;
exports.addSent = addSent;
exports.dropSent = dropSent;
exports.importLegacy = importLegacy;
exports.openBaseStore = openBaseStore;
exports.forgetStoresOfDir = forgetStoresOfDir;
const SENT_PER_FILE = 16;
const REVIVED_TTL_MS = 30 * 24 * 3600000;
const SENT_TTL_MS = 7 * 24 * 3600000;
const CONTENT_GRACE_MS = 10 * 60000;
const BAK_INTERVAL_MS = 60000;
const CONTENT_NAME_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
function parseFileBase(backend, v) {
    if (!isRecord(v))
        return null;
    if (backend === 'github')
        return typeof v.sha === 'string' && v.sha ? { sha: v.sha } : null;
    const { seq, hash } = v;
    return typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 0 && typeof hash === 'string' ? { seq, hash } : null;
}
function sameFileBase(a, b) {
    if (!a || !b)
        return !a && !b;
    if ('sha' in a)
        return 'sha' in b && a.sha === b.sha;
    return 'seq' in b && a.seq === b.seq && a.hash === b.hash;
}
function emptyBaseState(id) {
    return {
        version: 1, backend: id.backend, notesDir: id.notesDir, remote: id.remote,
        ...(id.repoId !== undefined ? { repoId: id.repoId } : {}), files: {}, sent: {}, legacy: {},
    };
}
function cloneState(state) {
    return {
        ...state, files: { ...state.files }, legacy: { ...state.legacy },
        sent: Object.fromEntries(Object.entries(state.sent).map(([rel, list]) => [rel, [...list]])),
        ...(state.revived ? { revived: { ...state.revived } } : {}),
    };
}
function parseBases(backend, v) {
    const out = {};
    if (!isRecord(v))
        return out;
    for (const [rel, raw] of Object.entries(v)) {
        const base = parseFileBase(backend, raw);
        if (base)
            out[rel] = base;
    }
    return out;
}
/** The state in `raw`, or null when it can't be used (not JSON, another shape, another backend). */
function parseBaseState(raw, id) {
    if (raw === null)
        return null;
    let data;
    try {
        data = JSON.parse(raw);
    }
    catch {
        return null;
    }
    if (!isRecord(data) || data.version !== 1 || data.backend !== id.backend || !isRecord(data.files))
        return null;
    const state = emptyBaseState(id);
    if (id.repoId === undefined && typeof data.repoId === 'number')
        state.repoId = data.repoId;
    state.files = parseBases(id.backend, data.files);
    if (isRecord(data.sent)) {
        for (const [rel, list] of Object.entries(data.sent)) {
            if (!Array.isArray(list))
                continue;
            const good = [];
            for (const s of list) {
                if (!isRecord(s) || typeof s.hash !== 'string' || typeof s.at !== 'number')
                    continue;
                good.push({ hash: s.hash, at: s.at, ...(typeof s.stamp === 'number' ? { stamp: s.stamp } : {}) });
            }
            if (good.length > 0)
                state.sent[rel] = good;
        }
    }
    if (isRecord(data.legacy)) {
        for (const [key, v] of Object.entries(data.legacy)) {
            if (!isRecord(v) || typeof v.sig !== 'string')
                continue;
            state.legacy[key] = { sig: v.sig, ...(isRecord(v.entries) ? { entries: parseBases(id.backend, v.entries) } : {}) };
        }
    }
    if (data.restored === true)
        state.restored = true;
    if (isRecord(data.revived)) {
        const now = Date.now();
        for (const [rel, mark] of Object.entries(data.revived)) {
            if (!isRecord(mark) || typeof mark.at !== 'number' || typeof mark.anchor !== 'string' || now - mark.at >= REVIVED_TTL_MS)
                continue;
            (state.revived ?? (state.revived = {}))[rel] = { at: mark.at, anchor: mark.anchor };
        }
    }
    return state;
}
/** A section file this disk wrote back over a deletion (see BaseState.revived). Returns whether the state changed. */
function markRevived(state, rel, mark) {
    const now = state.revived?.[rel];
    if (now !== undefined && now.anchor === mark.anchor)
        return false;
    (state.revived ?? (state.revived = {}))[rel] = mark;
    return true;
}
/** Its proof is not needed any more: a later note.md that lists it was reconciled, or the file is gone. Returns whether the state changed. */
function clearRevived(state, rel) {
    if (state.revived?.[rel] === undefined)
        return false;
    delete state.revived[rel];
    if (Object.keys(state.revived).length === 0)
        delete state.revived;
    return true;
}
/** What names the store of `id`: hashed into its folder. `caseInsensitive`: the filesystem's (win32, darwin). */
function baseStoreKeyText(id, caseInsensitive) {
    const dir = caseInsensitive ? id.notesDir.toLowerCase() : id.notesDir;
    const remote = id.backend === 'github' ? id.remote.toLowerCase() : id.remote;
    return JSON.stringify([dir, id.backend, remote]);
}
/** What was sent up to this version is settled; a version that is not one of them settles all. */
function settleSent(state, rel, base) {
    const list = state.sent[rel];
    if (!list)
        return;
    const i = base ? list.map((s) => s.hash).lastIndexOf('sha' in base ? base.sha : base.hash) : -1;
    const left = i < 0 ? [] : list.slice(i + 1);
    if (left.length > 0)
        state.sent[rel] = left;
    else
        delete state.sent[rel];
}
/**
 * Applies `moves` in place; returns whether anything changed. One whose base
 * another process moved meanwhile (none of `from`) is left: what that process
 * recorded came after what this one saw. Cloud's seq says it by itself.
 */
function applyBaseMoves(state, moves) {
    let changed = false;
    for (const [rel, { from, to }] of moves) {
        const now = state.files[rel] ?? null;
        if (sameFileBase(now, to)) {
            if (state.sent[rel]) {
                settleSent(state, rel, to);
                changed = true;
            }
            continue;
        }
        const newer = now !== null && to !== null && 'seq' in now && 'seq' in to && to.seq > now.seq;
        if (!newer && !from.some((f) => sameFileBase(f, now)))
            continue;
        if (to === null)
            delete state.files[rel];
        else
            state.files[rel] = to;
        settleSent(state, rel, to);
        changed = true;
    }
    return changed;
}
/** Before a version of `rel` this disk holds is sent. Returns whether the state changed. */
function addSent(state, rel, version) {
    const list = (state.sent[rel] ?? []).filter((s) => version.at - s.at < SENT_TTL_MS);
    if (list.some((s) => s.hash === version.hash && s.stamp === version.stamp))
        return false;
    state.sent[rel] = [...list, version].slice(-SENT_PER_FILE);
    return true;
}
/** The remote refused it, or it certainly never got there. */
function dropSent(state, rel, hash, stamp) {
    const list = state.sent[rel];
    if (!list)
        return false;
    const left = list.filter((s) => s.hash !== hash || (stamp !== undefined && s.stamp !== stamp));
    if (left.length === list.length)
        return false;
    if (left.length > 0)
        state.sent[rel] = left;
    else
        delete state.sent[rel];
    return true;
}
/**
 * Takes the bases of state files of earlier versions, in place. Of each file
 * whose entry is new there (of an untrusted source — a copy this version wrote —
 * only one the disk is exactly): the only base known; of several, the one this disk
 * is exactly (`isLocal`); else the older one on Cloud (a smaller seq: at worst
 * a merge), none on GitHub (a blob sha says nothing of order).
 */
function importLegacy(state, sources, isLocal) {
    const found = new Map();
    for (const { id, sig, entries, keep, trusted = true } of sources) {
        const seen = state.legacy[id]?.entries;
        for (const [rel, base] of Object.entries(entries ?? {})) {
            if (seen && sameFileBase(seen[rel], base))
                continue;
            if (!trusted && !isLocal(rel, base))
                continue;
            const list = found.get(rel) ?? [];
            if (!list.some((b) => sameFileBase(b, base)))
                list.push(base);
            found.set(rel, list);
        }
        // (An entry an earlier version dropped is not followed: a base it had is still one this disk held.)
        if (sig === '')
            delete state.legacy[id];
        else
            state.legacy[id] = { sig, ...(keep && entries ? { entries } : {}) };
    }
    const pick = (from) => {
        if (from.length === 1)
            return from[0];
        if (state.backend === 'github')
            return null;
        return from.reduce((a, b) => (b.seq < a.seq ? b : a));
    };
    for (const [rel, list] of found) {
        const known = state.files[rel];
        const all = known && !list.some((b) => sameFileBase(b, known)) ? [...list, known] : list;
        const exact = all.length > 1 ? all.filter((b) => isLocal(rel, b)) : all;
        const next = pick(exact.length > 0 ? exact : all);
        if (next)
            state.files[rel] = next;
        else
            delete state.files[rel];
    }
}
/** The lock of the store could not be had: nothing was written (the caller keeps its changes and tries again later). */
class BaseStoreBusyError extends Error {
    constructor() {
        super('the shared base state is busy');
        this.name = 'BaseStoreBusyError';
    }
}
exports.BaseStoreBusyError = BaseStoreBusyError;
/** The state file is there and can't be read now (Windows, while another process replaces it): nothing is decided from it. */
class BaseStoreUnavailableError extends Error {
    constructor(detail) {
        super(`the shared base state can't be read now (${detail})`);
        this.name = 'BaseStoreUnavailableError';
    }
}
exports.BaseStoreUnavailableError = BaseStoreUnavailableError;
/** The legacy state files are looked at again at most this often (only earlier versions write them). */
const LEGACY_CHECK_MS = 2000;
function openBaseStore(io, opts) {
    const { id } = opts;
    const join = (...parts) => parts.join(io.sep);
    const key = io.sha256(baseStoreKeyText(id, io.caseInsensitive)).slice(0, 32);
    const dir = join(opts.root, key);
    const file = join(dir, 'state.json');
    // Cloud: the texts stay where this process kept them before (an earlier version
    // merges with them); the folder of the other process is read too. GitHub: in the store.
    const contentDir = opts.contentDirs?.[0] ?? join(dir, 'content');
    const lockName = `:sync-bases-${key}`;
    let cached = null;
    let legacyOk = null; // the signatures of the legacy files already looked at
    let legacyAt = -Infinity;
    let lastBak = 0;
    let contentDirMade = false; // (the folder of the texts, made by this process)
    let stale = false; // the last read could not read the file
    /** null = not there; throws BaseStoreUnavailableError when it is there and can't be read. */
    const textOf = (f) => {
        try {
            return io.readText(f);
        }
        catch (e) {
            throw new BaseStoreUnavailableError(String(e));
        }
    };
    const maybeText = (f) => {
        try {
            return io.readText(f);
        }
        catch {
            return null;
        }
    };
    /**
     * From disk. `missing`: neither it nor a usable copy; `corrupt`: it was read and is
     * not a state (only then is its copy used and it kept aside). Throws
     * BaseStoreUnavailableError when it can't be read now.
     */
    const load = () => {
        const sig = io.signature(file);
        if (cached && sig !== '' && cached.sig === sig) {
            cached.at = io.now();
            return { state: cached.state, missing: false, corrupt: false, copy: false };
        }
        const raw = sig === '' ? null : textOf(file);
        const main = parseBaseState(raw, id);
        if (main) {
            cached = { sig, state: main, at: io.now() };
            return { state: main, missing: false, corrupt: false, copy: false };
        }
        cached = null;
        const corrupt = raw !== null;
        const copy = parseBaseState(maybeText(`${file}.bak`), id);
        if (!copy)
            return { state: emptyBaseState(id), missing: true, corrupt, copy: false };
        io.warn('[sync] the shared base state is missing or unreadable: using its copy');
        copy.restored = true;
        return { state: copy, missing: false, corrupt, copy: true };
    };
    /** Only under the lock. */
    const save = (state, corrupt, fresh = false) => {
        io.mkdirp(dir);
        const json = JSON.stringify(state);
        const now = io.now();
        if (corrupt) {
            // Kept aside, never overwritten.
            try {
                io.rename(file, `${file}.corrupt-${now}`);
            }
            catch { /* replaced below */ }
        }
        if (fresh)
            io.writeAtomic(`${file}.bak`, json);
        io.writeAtomic(file, json);
        cached = { sig: io.signature(file), state, at: now };
        if (!fresh && now >= lastBak && now - lastBak < BAK_INTERVAL_MS)
            return;
        lastBak = now;
        if (fresh)
            return;
        try {
            io.writeAtomic(`${file}.bak`, json);
        }
        catch { /* the main file is what counts */ }
    };
    /** The bases of another name of the same repo (renamed, transferred), when its id says so. */
    const renamed = () => {
        if (id.backend !== 'github' || id.repoId === undefined)
            return null;
        const ofDir = (notesDir) => baseStoreKeyText({ ...id, notesDir, remote: '' }, io.caseInsensitive);
        for (const name of io.list(opts.root)) {
            if (name === key)
                continue;
            const raw = maybeText(join(opts.root, name, 'state.json'));
            const other = parseBaseState(raw, { ...id, repoId: undefined });
            if (!other || other.repoId !== id.repoId)
                continue;
            const saved = JSON.parse(raw);
            if (typeof saved.notesDir === 'string' && ofDir(saved.notesDir) === ofDir(id.notesDir))
                return { ...other, repoId: id.repoId };
        }
        return null;
    };
    /** The state with what earlier versions left since it was last looked at; null = nothing to take. */
    const imported = (loaded, sources) => {
        const known = loaded.state.legacy;
        const wanted = sources.filter((s) => s.sig !== '' && (loaded.missing || known[s.id]?.sig !== s.sig));
        if (wanted.length === 0 && !loaded.missing)
            return null;
        const take = [];
        for (const s of wanted) {
            const got = s.read();
            if (got === null)
                continue; // unreadable now, or of another remote: looked at again when it changes
            // Written by this version: nothing new in it, unless there is nothing else (the store was lost).
            if (got.shared && !loaded.missing && !known[s.id])
                continue;
            take.push({
                id: s.id, sig: got.shared ? '' : s.sig, keep: !got.shared,
                entries: got.shared && !loaded.missing ? null : got.entries,
                // A copy this version wrote may be behind the store that was lost: only what the disk is exactly.
                trusted: !got.shared,
            });
        }
        const from = loaded.missing ? renamed() : null;
        if (take.length === 0 && !from)
            return null;
        const state = cloneState(from ?? loaded.state);
        importLegacy(state, take, opts.isLocal);
        return state;
    };
    const read = (maxAgeMs = 0) => {
        const now = io.now();
        if (cached && maxAgeMs > 0 && now >= cached.at && now - cached.at <= maxAgeMs)
            return cached.state;
        let loaded;
        try {
            loaded = load();
            stale = false;
        }
        catch (e) {
            stale = true;
            if (cached)
                return cached.state;
            throw e;
        }
        // (Only earlier versions write those: for a recent-enough reading, looked at now and then.)
        if (maxAgeMs > 0 && !loaded.copy && !loaded.missing && legacyOk !== null && now >= legacyAt && now - legacyAt < LEGACY_CHECK_MS)
            return loaded.state;
        legacyAt = now;
        const sources = opts.legacy();
        const sigs = JSON.stringify(sources.map((s) => [s.id, s.sig]));
        if (!loaded.copy && legacyOk === sigs)
            return loaded.state;
        if (!loaded.missing && !loaded.copy && imported(loaded, sources) === null) {
            legacyOk = sigs;
            return loaded.state;
        }
        // Saved only under the lock; without it what was found is used, and looked at again next time.
        return io.withLock(lockName, (held) => {
            const again = held ? load() : loaded;
            const next = imported(again, sources) ?? (again.copy ? cloneState(again.state) : null);
            if (next === null) {
                if (held)
                    legacyOk = sigs; // (nothing anywhere: nothing to save until there is a base)
                return again.state;
            }
            if (!held)
                return next;
            try {
                save(next, again.corrupt);
                legacyOk = sigs;
            }
            catch (e) {
                io.warn(`[sync] could not write the shared base state: ${String(e)}`);
            }
            return next;
        });
    };
    const update = (change) => {
        read();
        return io.withLock(lockName, (held) => {
            // Never written without the lock: what another process saved with it would be lost.
            if (!held)
                throw new BaseStoreBusyError();
            const loaded = load();
            const state = cloneState(loaded.state);
            if (!change(state))
                return loaded.state;
            save(state, loaded.corrupt);
            return state;
        });
    };
    const textDirs = () => [contentDir, ...(opts.contentDirs?.slice(1) ?? [])];
    return {
        key,
        id,
        read,
        get stale() {
            return stale;
        },
        update,
        reset: () => {
            const state = emptyBaseState(id);
            // What the state files of earlier versions say now is of before this reset.
            for (const s of opts.legacy())
                if (s.sig !== '')
                    state.legacy[s.id] = { sig: s.sig };
            io.withLock(lockName, (held) => {
                if (!held)
                    throw new BaseStoreBusyError();
                save(state, false, true);
                if (!opts.contentDirs) {
                    io.remove(contentDir);
                    contentDirMade = false;
                }
            });
            legacyOk = null;
        },
        putContent: (content) => {
            const target = join(contentDir, id.backend === 'github' ? io.gitBlobSha(content) : io.sha256(content));
            try {
                // Referenced again from now: young again for the prune's grace period.
                if (io.signature(target) !== '') {
                    io.touch(target);
                    return;
                }
                try {
                    if (!contentDirMade)
                        io.mkdirp(contentDir);
                    contentDirMade = true;
                    io.writeAtomic(target, content);
                }
                catch {
                    io.mkdirp(contentDir); // (removed meanwhile: made again, once)
                    io.writeAtomic(target, content);
                }
            }
            catch { /* only a text to merge with is lost */ }
        },
        getContent: (hash) => {
            if (!CONTENT_NAME_RE.test(hash))
                return null;
            for (const where of textDirs()) {
                const content = maybeText(join(where, hash));
                if (content !== null && (id.backend === 'github' ? io.gitBlobSha(content) : io.sha256(content)) === hash)
                    return content;
            }
            return null;
        },
        hasContent: (hash) => CONTENT_NAME_RE.test(hash) && textDirs().some((where) => io.signature(join(where, hash)) !== ''),
        pruneContent: (keep) => {
            // No base known is far more likely a state that could not be read.
            if (keep.size === 0)
                return 0;
            const now = io.now();
            let removed = 0;
            for (const name of io.list(contentDir)) {
                if (keep.has(name))
                    continue;
                try {
                    if (now - io.mtimeMs(join(contentDir, name)) < CONTENT_GRACE_MS)
                        continue;
                    io.remove(join(contentDir, name));
                    removed++;
                }
                catch { /* gone meanwhile */ }
            }
            return removed;
        },
    };
}
/** Removes every store of this notes dir and backend, whatever its remote, except `keep` (a key): its notes belong to another one now. */
function forgetStoresOfDir(io, root, backend, notesDir, keep) {
    const norm = (dir) => (io.caseInsensitive ? dir.toLowerCase() : dir);
    for (const name of io.list(root)) {
        if (name === keep)
            continue;
        let data = null;
        try {
            data = JSON.parse(io.readText([root, name, 'state.json'].join(io.sep)) ?? 'null');
        }
        catch {
            continue;
        }
        if (isRecord(data) && data.backend === backend && typeof data.notesDir === 'string' && norm(data.notesDir) === norm(notesDir)) {
            io.remove([root, name].join(io.sep));
        }
    }
}
