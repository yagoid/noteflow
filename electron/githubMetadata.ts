// Pull decision for one root metadata JSON (groups.json, folders.json,
// templates.json…), GitHub's and — through planCloudMetadataRow — NoteFlow
// Cloud's: the same rules on both backends. Pure — no Electron, no IO — so it is
// unit tested (tests/electron/githubMetadata.test.ts) and mirrored by the CLI's
// planGithubMetadataPull / planCloudMetadataRow (cli/noteflow.js).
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

import { hashForBase, isMergeableMetadata, planMetadataPull } from './cloudSyncLogic'
import { mergeMetadata } from './metadataMerge'

export type GithubMetadataPullDecision =
  | { action: 'keep'; push: boolean }
  | { action: 'write'; content: string; backup: boolean; merged: boolean; push: boolean }

/** Does this text hold what the file is: an array of entries with an id, or a map? */
export function readableMetadata(relPath: string, content: string | null): boolean {
  if (content === null) return false
  let data: unknown
  try {
    data = JSON.parse(content)
  } catch {
    return false
  }
  const isMap = (v: unknown) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
  return isMergeableMetadata(relPath)
    ? Array.isArray(data) && data.every((x) => isMap(x) && typeof (x as { id?: unknown }).id === 'string')
    : isMap(data)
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
export function planGithubMetadataPull(
  relPath: string,
  localContent: string | null,
  remoteContent: string,
  opts: { reconciled: boolean; edited?: boolean; base?: string | null },
): GithubMetadataPullDecision {
  if (localContent === remoteContent) return { action: 'keep', push: false }
  const localOk = readableMetadata(relPath, localContent)
  // A remote that can't be read (emptied, cut, another shape) never replaces a
  // local file that can: the local one goes up.
  if (localOk && !readableMetadata(relPath, remoteContent)) return { action: 'keep', push: true }
  if (opts.reconciled) {
    if (opts.edited && localOk) {
      // The text of the base known: both edits merged against it. Unknown (gone,
      // never kept, or a base that may be older than this disk): what both say,
      // united — and where both changed the same entry or key the local edit wins:
      // it is the one not sent yet, the remote one is only known to be different.
      const known = typeof opts.base === 'string' && readableMetadata(relPath, opts.base)
      const empty = isMergeableMetadata(relPath) ? '[]' : '{}'
      const merged = known
        ? mergeMetadata(opts.base as string, localContent as string, remoteContent)
        : mergeMetadata(empty, remoteContent, localContent as string)
      if (merged !== null) {
        return merged === localContent
          ? { action: 'keep', push: true }
          : { action: 'write', content: merged, backup: true, merged: merged !== remoteContent, push: merged !== remoteContent }
      }
    }
    // Only the remote changed, or the local one can't be read: the remote wins.
    return { action: 'write', content: remoteContent, backup: opts.edited === true && localContent !== null, merged: false, push: false }
  }
  const decision = planMetadataPull(relPath, localContent, remoteContent, { pendingUpsert: false, firstPull: true })
  if (decision.action === 'keep') {
    // Identical, or the local file already contains every remote entry (the
    // union is the local file): the remote is the one missing entries.
    return { action: 'keep', push: localContent !== null }
  }
  return { ...decision, push: decision.content !== remoteContent }
}

export type CloudMetadataRowDecision = { action: 'skip' } | { action: 'adopt'; push: boolean } | GithubMetadataPullDecision

/**
 * NoteFlow Cloud: what the pull (or a command of the CLI) does with the row of a
 * root metadata file, against the file's base (the shared base store:
 * `{ seq, hash }` of the version this disk descends from, and its text):
 *   - `skip`  the row is not newer than the base: the disk already descends from it
 *             (an own upload read again) — what differs here goes up with that base;
 *   - `adopt` the row is what the disk holds, or a version this disk sent: it becomes
 *             the base, the disk stays (`push`: it holds more, a later save);
 *   - otherwise planGithubMetadataPull, as on GitHub: with a base, both edits merged
 *             against it — its text unknown or not trusted (`baseContent` null: read
 *             from the copy of the store), both united with the local edit winning
 *             where they clash; without one, the first-reconcile rule (backup + union
 *             by id), unless an upload of the file is pending here (an edit made
 *             before this disk had bases): then united, the local edit winning too.
 * After anything but `skip` the row is the file's base (the disk descends from it).
 * Mirror: planCloudMetadataRow in cli/noteflow.js.
 */
export function planCloudMetadataRow(
  relPath: string,
  localContent: string | null,
  row: { seq: number | null; content: string },
  opts: { base: { seq: number; hash: string } | null; baseContent: string | null; pending: boolean; own: boolean },
): CloudMetadataRowDecision {
  const { base } = opts
  const write = { action: 'write' as const, content: row.content, backup: false, merged: false, push: false }
  if (base && row.seq !== null && row.seq <= base.seq) return localContent === null && row.seq === base.seq ? write : { action: 'skip' }
  if (localContent === row.content) return { action: 'adopt', push: false }
  if (opts.own) return localContent === null ? write : { action: 'adopt', push: true }
  if (!base && !opts.pending) return planGithubMetadataPull(relPath, localContent, row.content, { reconciled: false })
  const edited = base ? localContent !== null && hashForBase(relPath, localContent) !== base.hash : true
  return planGithubMetadataPull(relPath, localContent, row.content, { reconciled: true, edited, base: base ? opts.baseContent : null })
}
