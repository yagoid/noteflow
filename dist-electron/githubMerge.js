"use strict";
// GitHub Sync: per-file MERGE of a note folder on the pull's conflict path
// (QA B3) — the GitHub counterpart of the Cloud three-way pull. Instead of the
// remote version winning the folder and the local one going to a conflict
// copy, each file is reconciled against its base (the git blob sha this device
// last reconciled, SyncState.shas): a section both sides changed is merged
// item by item (mergeSectionText — three-way with the base blob's content, kept
// in the base store or fetched by sha from GitHub, else two-way; the same item
// written differently on both sides keeps both versions between ⚠️ markers)
// and note.md field by field with mergeAnchors.
// Pure: it adapts the git-sha view to Cloud's planThreeWayDir (synthetic seqs:
// 1 = "still the base", 2 = "moved") so both backends share ONE planner.
Object.defineProperty(exports, "__esModule", { value: true });
exports.planGithubDirMerge = planGithubDirMerge;
const cloudSyncLogic_1 = require("./cloudSyncLogic");
const noteFormat_1 = require("./noteFormat");
const agentTasks_1 = require("./agentTasks");
/**
 * Local section files that are a remote section under another id: no base on
 * either side (the note was made apart on two devices — a v1 note each one
 * migrated), absent there, with the name AND the exact text of a section that
 * is absent here. Keeping both would show every section twice.
 */
function duplicateSections(files, localAnchor, remoteAnchor, prefix) {
    const names = (anchor) => new Map((0, cloudSyncLogic_1.listAnchorSections)(anchor).map((s) => [`${prefix}${s.file}`, s.name]));
    const localNames = names(localAnchor);
    const remoteNames = names(remoteAnchor);
    const theirs = files.filter((f) => f.base === undefined && f.local === null && f.remote !== null && remoteNames.has(f.path));
    const out = [];
    for (const f of files) {
        if (f.base !== undefined || f.remote !== null || f.local === null || !localNames.has(f.path))
            continue;
        const i = theirs.findIndex((t) => t.remote.content === f.local && remoteNames.get(t.path) === localNames.get(f.path));
        if (i < 0)
            continue;
        theirs.splice(i, 1);
        out.push(f.path);
    }
    return out;
}
/**
 * The merge plan of a conflicting GitHub note folder, or null when it can't
 * be merged — the anchor is missing on a side, encrypted or unreadable (both
 * changed), or a section is not mergeable: the caller then keeps the
 * historical path (remote folder wholesale + conflict copy of the local one).
 */
function planGithubDirMerge(o) {
    const anchorRel = `${o.dir}/${noteFormat_1.NOTE_MD}`;
    const prefix = `${o.dir}/`;
    // agent.md (the reserved agent-task file — not a section) deleted on GitHub
    // but changed here since its base: seen as NEW here (no base) — it stays and
    // goes up again (an edit beats a deletion, as for a section; agent.md is never
    // listed by note.md).
    const agentRel = `${prefix}${agentTasks_1.AGENT_MD}`;
    const files = o.files
        .filter((f) => f.path.startsWith(prefix) && f.path.endsWith('.md'))
        .map((f) => f.path === agentRel && f.base !== undefined && f.remote === null && f.local !== null && f.localSha !== f.base
        ? { ...f, base: undefined, baseContent: null }
        : f);
    const anchor = files.find((f) => f.path === anchorRel);
    if (!anchor || anchor.local === null || anchor.remote === null)
        return null;
    // (A section deleted on GitHub that this device edited since its base: the
    // edit beats the deletion — the planner keeps it, listed, and it goes up
    // again, as on NoteFlow Cloud.)
    const duplicates = anchor.base === undefined ? duplicateSections(files, anchor.local, anchor.remote.content, prefix) : [];
    const goneHere = new Set(duplicates);
    const local = {};
    const bases = {};
    const baseText = new Map();
    const remote = [];
    for (const f of files) {
        const localContent = goneHere.has(f.path) ? null : f.local;
        if (localContent !== null)
            local[f.path] = localContent;
        if (f.base !== undefined) {
            let hash = cloudSyncLogic_1.UNKNOWN_BASE_HASH;
            if (typeof f.baseContent === 'string') {
                hash = (0, cloudSyncLogic_1.hashForBase)(f.path, f.baseContent);
                baseText.set(f.path, f.baseContent);
            }
            else if (f.local !== null && f.localSha === f.base) {
                hash = (0, cloudSyncLogic_1.hashForBase)(f.path, f.local);
            }
            else if (f.remote !== null && f.remote.sha === f.base) {
                hash = (0, cloudSyncLogic_1.hashForBase)(f.path, f.remote.content);
            }
            bases[f.path] = { seq: 1, hash };
        }
        else {
            bases[f.path] = { seq: 1, hash: cloudSyncLogic_1.UNKNOWN_BASE_HASH };
        }
        if (f.remote !== null) {
            const atBase = f.base !== undefined && f.remote.sha === f.base;
            remote.push({ relPath: f.path, seq: atBase ? 1 : 2, content: f.remote.content, updatedAtMs: 0 });
        }
        else if (f.base !== undefined) {
            remote.push({ relPath: f.path, seq: 2, content: null, updatedAtMs: 0 }); // deleted on GitHub
        }
    }
    const plan = (0, cloudSyncLogic_1.planThreeWayDir)({
        dir: o.dir,
        local,
        remote,
        bases,
        pendingUpserts: new Set(),
        staleUpserts: new Set(),
        copiedUpserts: new Set(),
        pendingDeletes: new Set(),
        baseContent: (rel, hash) => {
            const text = baseText.get(rel);
            return text !== undefined && (0, cloudSyncLogic_1.hashForBase)(rel, text) === hash ? text : null;
        },
        conflictLabels: o.labels,
        // Its stamp differs from the base's: it has not been uploaded.
        keepLocalUpdated: anchor.base !== undefined && anchor.localSha !== anchor.base,
        revived: o.revived,
        nowIso: o.nowIso,
    });
    if (plan.copyWhole || plan.copySections.length > 0)
        return null;
    const final = {};
    for (const f of files)
        if (f.local !== null)
            final[f.path] = f.local;
    const removes = [...plan.removes, ...duplicates];
    for (const rel of removes)
        delete final[rel];
    for (const w of plan.writes)
        final[w.relPath] = w.content;
    // A section the local note.md lists whose file stays here must stay listed
    // (e.g. deleted on GitHub and edited here: the edit beats the deletion), or
    // the next folder write would delete it. Not one unchanged on both sides
    // that GitHub's note.md no longer lists: a deletion on its way (a client
    // that uploads note.md before deleting the file) — it goes with it.
    const unchanged = new Set(files.filter((f) => f.base !== undefined && f.localSha === f.base && f.remote?.sha === f.base && !o.revived?.has(f.path)).map((f) => f.path));
    let writes = plan.writes;
    const onDisk = new Set(Object.keys(final).filter((rel) => rel !== anchorRel && !unchanged.has(rel)).map((rel) => rel.slice(prefix.length)));
    if (onDisk.size > 0) {
        const relisted = (0, cloudSyncLogic_1.relistAnchorSections)(final[anchorRel], anchor.local, onDisk, o.nowIso);
        if (relisted === null)
            return null; // unreadable / encrypted: the conflict copy instead
        if (relisted !== final[anchorRel]) {
            final[anchorRel] = relisted;
            writes = [...writes.filter((w) => w.relPath !== anchorRel), ...(relisted !== anchor.local ? [{ relPath: anchorRel, content: relisted }] : [])];
        }
    }
    return {
        writes,
        removes,
        conflictMarkerSections: plan.conflictMarkerSections,
        final,
        revived: files.filter((f) => f.path !== anchorRel && f.base !== undefined && f.remote === null && f.local !== null && f.path in final).map((f) => f.path),
    };
}
