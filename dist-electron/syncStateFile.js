"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.STATE_BAK_INTERVAL_MS = void 0;
exports.stateBackupPath = stateBackupPath;
exports.readStateFile = readStateFile;
exports.writeStateFile = writeStateFile;
// Disk side of the sync state files of userData (sync-state.json,
// cloud-sync-state.json: pending mutations + bases). Losing one degrades every
// file to "base unknown", so:
//   - writes are atomic (writeFileAtomicSync: tmp + rename, retried on Windows);
//   - a `<file>.bak` copy of a recent state is kept next to it, and read when
//     the main file is missing, unreadable or not a JSON object. The copy is
//     INCOMPLETE: it is refreshed at most once per BAK_INTERVAL_MS (the state is
//     written several times per save), so it may lack the bases of what was
//     created or synced since. A base it has is still a version this disk held
//     (at worst an old one: the file goes through the merge); what it must not
//     do is authorize anything by itself — the reader is told (`fromCopy`):
//     pending deletions are not taken from it (they may have been carried out
//     and undone elsewhere since: journalDropDeletes), and NoteFlow Cloud
//     rebuilds the bases it lacks by content (the bases bootstrap).
const fs_1 = __importDefault(require("fs"));
const settingsFile_1 = require("./settingsFile");
exports.STATE_BAK_INTERVAL_MS = 60000;
const READ_ATTEMPTS = 5;
const READ_RETRY_MS = 25;
const lastBackupAt = new Map();
function stateBackupPath(filePath) {
    return `${filePath}.bak`;
}
function isJsonObject(raw) {
    try {
        const data = JSON.parse(raw);
        return typeof data === 'object' && data !== null && !Array.isArray(data);
    }
    catch {
        return false;
    }
}
function pause(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
/** The file's text when it holds a JSON object. `missing` only for ENOENT; a read refused for a moment is retried. */
function readValid(filePath) {
    for (let attempt = 1;; attempt++) {
        try {
            const raw = fs_1.default.readFileSync(filePath, 'utf-8');
            return { raw: isJsonObject(raw) ? raw : null, missing: false };
        }
        catch (err) {
            if (err?.code === 'ENOENT')
                return { raw: null, missing: true };
            if (attempt >= READ_ATTEMPTS)
                return { raw: null, missing: false };
            pause(READ_RETRY_MS);
        }
    }
}
/** The text of a state file, or of its `.bak` copy (`fromCopy`) when the main one can't be used; null = neither. */
function readStateFile(filePath) {
    const main = readValid(filePath);
    if (main.raw !== null)
        return { raw: main.raw, fromCopy: false };
    const backup = readValid(stateBackupPath(filePath));
    if (backup.raw === null)
        return { raw: null, fromCopy: false };
    console.warn(`[sync] state file ${main.missing ? 'missing' : 'unreadable'} — using its copy`);
    return { raw: backup.raw, fromCopy: true };
}
/**
 * Writes a state file (and, now and then, its copy — best effort). Throws when
 * the main write fails. `fresh`: the state was reset on purpose — the copy of
 * the previous one must not come back, so it is refreshed right away, first.
 */
function writeStateFile(filePath, content, opts = {}) {
    const now = Date.now();
    const last = lastBackupAt.get(filePath);
    if (opts.fresh)
        (0, settingsFile_1.writeFileAtomicSync)(stateBackupPath(filePath), content);
    (0, settingsFile_1.writeFileAtomicSync)(filePath, content);
    if (opts.fresh) {
        lastBackupAt.set(filePath, now);
        return;
    }
    if (last !== undefined && now >= last && now - last < exports.STATE_BAK_INTERVAL_MS)
        return;
    try {
        (0, settingsFile_1.writeFileAtomicSync)(stateBackupPath(filePath), content);
        lastBackupAt.set(filePath, now);
    }
    catch {
        /* retried with the next write; the main file is what counts */
    }
}
