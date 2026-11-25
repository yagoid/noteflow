"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cliGithubBaseSha = cliGithubBaseSha;
exports.cliGithubShas = cliGithubShas;
exports.cliCloudPending = cliCloudPending;
exports.cliCloudBaseHashes = cliCloudBaseHashes;
// The CLI's bases (cli-github-state.json, cli-cloud-state.json) — READ ONLY. The
// CLI of this machine syncs the same notes dir with its own bases, so the app
// may not know yet what it uploaded:
//   - a file it created and uploaded has no base in the app until the app's next
//     pull: for such a file, and only for one the app has no base for, the CLI's
//     stands in — a version this same disk held (cliGithubBaseSha);
//   - a file that is exactly the CLI's base is something the remote knew: it
//     holds no unsynced edit that would beat a deletion made elsewhere.
// The CLI does the same with the app's (githubBaseOf, cloudBasesOf in cli/noteflow.js).
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const syncOrigin_1 = require("./syncOrigin");
/** A state file of the CLI (its settings dir: the app's own userData on Windows), or null. */
function readCliState(userData, file) {
    const dir = process.platform === 'win32'
        ? userData
        : path_1.default.join(process.env.XDG_CONFIG_HOME || path_1.default.join(os_1.default.homedir(), '.config'), 'noteflow');
    try {
        const data = JSON.parse(fs_1.default.readFileSync(path_1.default.join(dir, file), 'utf-8'));
        return typeof data === 'object' && data !== null && !Array.isArray(data) ? data : null;
    }
    catch {
        return null;
    }
}
/**
 * The CLI's GitHub base of `relPath` in this repo, or undefined. With
 * `notesDir`: only when its bases are known to be of that dir (NOTEFLOW_NOTES_DIR;
 * a CLI from before the field says nothing).
 */
function cliGithubBaseSha(userData, remote, relPath) {
    return cliGithubShas(userData, remote)[relPath];
}
/** All the CLI's GitHub bases (see cliGithubBaseSha; {} = none known). */
function cliGithubShas(userData, remote) {
    const data = readCliState(userData, 'cli-github-state.json');
    if (!data || data.owner !== remote.owner || data.repo !== remote.repo)
        return {};
    if (remote.notesDir !== undefined && (typeof data.notesDir !== 'string' || !(0, syncOrigin_1.sameNotesDir)(data.notesDir, remote.notesDir)))
        return {};
    const shas = data.shas;
    if (typeof shas !== 'object' || shas === null)
        return {};
    return Object.fromEntries(Object.entries(shas).filter((e) => typeof e[1] === 'string'));
}
/** The files the CLI has not been able to upload to Cloud yet, for this account (cliCloud.pendingUpserts in its settings.json). */
function cliCloudPending(userData, userId) {
    const c = readCliState(userData, 'settings.json')?.cliCloud;
    if (!c || !userId || c.userId !== userId || !Array.isArray(c.pendingUpserts))
        return new Set();
    return new Set(c.pendingUpserts.filter((rel) => typeof rel === 'string'));
}
/** The content hash (hashForBase) of the CLI's Cloud base of each file, for this account ({} = none known). */
function cliCloudBaseHashes(userData, userId) {
    const data = readCliState(userData, 'cli-cloud-state.json');
    const bases = data && userId && data.userId === userId ? data.bases : null;
    if (typeof bases !== 'object' || bases === null)
        return {};
    const out = {};
    for (const [rel, base] of Object.entries(bases)) {
        if (typeof base?.hash === 'string')
            out[rel] = base.hash;
    }
    return out;
}
