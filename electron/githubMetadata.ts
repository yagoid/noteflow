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

/**
 * `backupRemote`: the local edit won a clash with the remote version (no base
 * text to tell who changed what): that remote version is kept in the metadata
 * backups too, so what the other device wrote can be recovered.
 */
export type GithubMetadataPullDecision =
  | { action: 'keep'; push: boolean; backupRemote?: true }
  | { action: 'write'; content: string; backup: boolean; merged: boolean; push: boolean; backupRemote?: true }

/**
 * Do both texts hold `{ id }` entries in common in another order? Their place is
 * the array's when they carry no `order` field (templates.json, snippets.json):
 * a union keeps one side's order, so a reorder of the other is lost unless it is copied.
 */
function reordered(local: string, remote: string): boolean {
  const ids = (text: string): string[] => {
    try {
      const v: unknown = JSON.parse(text)
      return Array.isArray(v) ? v.map((x) => (x as { id?: unknown } | null)?.id).filter((id): id is string => typeof id === 'string') : []
    } catch {
      return []
    }
  }
  const [l, r] = [ids(local), ids(remote)]
  const common = l.filter((id) => r.includes(id))
  return common.join('\u0000') !== r.filter((id) => common.includes(id)).join('\u0000')
}

/** A JSON value with its map keys sorted and its `{ id }` entries by id: two texts that say the same compare equal. */
function canonical(text: string | null): string {
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      const items = v.map(norm)
      const byId = items.every((x) => typeof x === 'object' && x !== null && typeof (x as { id?: unknown }).id === 'string')
      return byId ? [...items].sort((a, b) => ((a as { id: string }).id < (b as { id: string }).id ? -1 : 1)) : items
    }
    if (typeof v === 'object' && v !== null) {
      return Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])]))
    }
    return v
  }
  try {
    return JSON.stringify(norm(JSON.parse(text ?? 'null')))
  } catch {
    return ''
  }
}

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
        // A clash the local edit won: the union the other way round says something else.
        const clash = !known && (canonical(mergeMetadata(empty, localContent as string, remoteContent)) !== canonical(merged) ||
          reordered(localContent as string, remoteContent))
        const keepRemote = clash ? { backupRemote: true as const } : {}
        return merged === localContent
          ? { action: 'keep', push: true, ...keepRemote }
          : { action: 'write', content: merged, backup: true, merged: merged !== remoteContent, push: merged !== remoteContent, ...keepRemote }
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

/** Pulls a root metadata JSON is deferred at most while the store, read from its copy, is rebuilt (then: the no-base rule). */
export const METADATA_DEFER_PULLS = 3

export type CloudMetadataRowDecision = { action: 'skip' } | { action: 'defer' } | { action: 'adopt'; push: boolean } | GithubMetadataPullDecision

/**
 * NoteFlow Cloud: what the pull (or a command of the CLI) does with the row of a
 * root metadata file, against the file's base (the shared base store:
 * `{ seq, hash }` of the version this disk descends from, and its text):
 *   - `skip`  the row is not newer than the base: the disk already descends from it
 *             (an own upload read again) — what differs here goes up with that base;
 *   - `adopt` the row is what the disk holds, or a version this disk sent: it becomes
 *             the base, the disk stays (`push`: it holds more, a later save);
 *   - otherwise planGithubMetadataPull, as on GitHub: with a base, both edits merged
 *             against its text — also a base read from the copy of the store
 *             (`restored`): older than the disk, it never authorizes a removal or
 *             an overwrite of what the other side changed after it;
 *   - the base's text unknown and the file differing from it (I5): with an upload
 *             of it pending here, both united with the local edit winning where they
 *             clash (and the remote version backed up); with the store restored,
 *             `defer` (the next pull, once rebuilt); else the no-base rule;
 *   - no base: the first-reconcile rule (backup + union by id), unless an upload of
 *             the file is pending here (an edit made before this disk had bases):
 *             then united, the local edit winning where they clash.
 * After anything but `skip` the row is the file's base (the disk descends from it).
 * Mirror: planCloudMetadataRow in cli/noteflow.js.
 */
export function planCloudMetadataRow(
  relPath: string,
  localContent: string | null,
  row: { seq: number | null; content: string },
  opts: {
    base: { seq: number; hash: string } | null
    baseContent: string | null
    pending: boolean
    own: boolean
    restored?: boolean
    /** How many pulls this row was already deferred (its attempts in the pull retry set). */
    deferrals?: number
  },
): CloudMetadataRowDecision {
  const { base } = opts
  const write = { action: 'write' as const, content: row.content, backup: false, merged: false, push: false }
  if (base && row.seq !== null && row.seq <= base.seq) return localContent === null && row.seq === base.seq ? write : { action: 'skip' }
  if (localContent === row.content) return { action: 'adopt', push: false }
  if (opts.own) return localContent === null ? write : { action: 'adopt', push: true }
  if (!base && !opts.pending) return planGithubMetadataPull(relPath, localContent, row.content, { reconciled: false })
  if (!base) return planGithubMetadataPull(relPath, localContent, row.content, { reconciled: true, edited: true, base: null })
  const edited = localContent !== null && hashForBase(relPath, localContent) !== base.hash
  if (edited && !readableMetadata(relPath, opts.baseContent) && !opts.pending) {
    // Edited here, or only older than the disk? Without its text it can't be told:
    // deferred a few pulls while the store is rebuilt, then the no-base rule —
    // with both versions in the backups.
    if (opts.restored && (opts.deferrals ?? 0) < METADATA_DEFER_PULLS) return { action: 'defer' }
    return { ...planGithubMetadataPull(relPath, localContent, row.content, { reconciled: false }), backupRemote: true }
  }
  return planGithubMetadataPull(relPath, localContent, row.content, { reconciled: true, edited, base: opts.baseContent })
}
