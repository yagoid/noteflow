"use strict";
// GitHub Sync: pull decision for one root metadata JSON (groups.json,
// folders.json, templates.json…). Pure — no Electron, no IO — so it is unit
// tested (tests/electron/githubMetadata.test.ts) and mirrored by the CLI's
// planGithubMetadataPull (cli/noteflow.js).
//
// Once this device has reconciled a file (its blob sha is in the SHA cache,
// SyncState.shas) a different remote copy wins, unless the file was edited here
// too since that blob: then both edits are merged against it (mergeMetadata) and
// the result goes up. The dangerous case is the FIRST reconcile: connecting to a repo that already holds its own
// groups/folders/templates (another device), or the first pull after
// sync-state.json was lost. Overwriting there silently dropped every local
// group/folder/template the repo didn't know (the notes kept dangling ids).
// So, with no base, the pull follows NoteFlow Cloud's first-pull rule — the
// SAME planMetadataPull, not a copy: local file backed up, id-keyed arrays
// merged (union by id, remote wins on a shared id), the other files take the
// remote. On top of that the GitHub pull must UPLOAD whatever ended on disk
// when it differs from the remote — Cloud's first-sync catch-up does that, the
// GitHub catch-up (flushPendingLocalChanges) only looks at note folders.
Object.defineProperty(exports, "__esModule", { value: true });
exports.readableMetadata = readableMetadata;
exports.planGithubMetadataPull = planGithubMetadataPull;
const cloudSyncLogic_1 = require("./cloudSyncLogic");
const metadataMerge_1 = require("./metadataMerge");
/** Does this text hold what the file is: an array of entries with an id, or a map? */
function readableMetadata(relPath, content) {
    if (content === null)
        return false;
    let data;
    try {
        data = JSON.parse(content);
    }
    catch {
        return false;
    }
    const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
    return (0, cloudSyncLogic_1.isMergeableMetadata)(relPath)
        ? Array.isArray(data) && data.every((x) => isMap(x) && typeof x.id === 'string')
        : isMap(data);
}
/**
 * @param reconciled whether this device has a cached (base) sha for the file —
 *   i.e. it already reconciled it with this repo. The caller only asks when the
 *   remote blob differs from that base.
 * @param opts.edited the file was also edited here since that base.
 * @param opts.base content of that base, when it could be read.
 * @returns `keep` (leave the local file) or `write` (replace it with `content`,
 *   backing up the local version first when `backup`); `push` = the content
 *   left on disk differs from the remote and must be uploaded.
 */
function planGithubMetadataPull(relPath, localContent, remoteContent, opts) {
    if (localContent === remoteContent)
        return { action: 'keep', push: false };
    const localOk = readableMetadata(relPath, localContent);
    // A remote that can't be read (emptied, cut, another shape) never replaces a
    // local file that can: the local one goes up.
    if (localOk && !readableMetadata(relPath, remoteContent))
        return { action: 'keep', push: true };
    if (opts.reconciled) {
        if (opts.edited && localOk) {
            // Without the content of the base: what both say, united.
            const base = typeof opts.base === 'string' && readableMetadata(relPath, opts.base) ? opts.base : (0, cloudSyncLogic_1.isMergeableMetadata)(relPath) ? '[]' : '{}';
            const merged = (0, metadataMerge_1.mergeMetadata)(base, localContent, remoteContent);
            if (merged !== null) {
                return merged === localContent
                    ? { action: 'keep', push: true }
                    : { action: 'write', content: merged, backup: true, merged: merged !== remoteContent, push: merged !== remoteContent };
            }
        }
        // Only the remote changed, or the local one can't be read: the remote wins.
        return { action: 'write', content: remoteContent, backup: opts.edited === true && localContent !== null, merged: false, push: false };
    }
    const decision = (0, cloudSyncLogic_1.planMetadataPull)(relPath, localContent, remoteContent, { pendingUpsert: false, firstPull: true });
    if (decision.action === 'keep') {
        // Identical, or the local file already contains every remote entry (the
        // union is the local file): the remote is the one missing entries.
        return { action: 'keep', push: localContent !== null };
    }
    return { ...decision, push: decision.content !== remoteContent };
}
