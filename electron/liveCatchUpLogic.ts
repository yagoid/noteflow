// Live catch-up of note files changed on disk by ANOTHER process while the app
// runs (the bundled CLI `noteflow`: an agent's `task start` writing the 🤖
// marker in a section, `task report` writing agent.md…). The notes watcher
// (startNotesWatcher in main.ts) only reloads the renderers; without this, an
// edit made by a CLI with no sync of its own only went up at the next app start
// (the post-pull catch-up, flushPendingLocalChanges). Pure rules here; the
// debounce/IO lives in main.ts and the backend reads in cloudSync.ts /
// githubSync.ts (planLiveCatchUp). See `.agents/context/sync/edge-cases.md` § "Catch-up en
// vivo de cambios externos".


/**
 * A backend's answer for one folder (planLiveCatchUp in cloudSync.ts /
 * githubSync.ts): upload these files (through the guarded schedulePush),
 * try again later (a pull is running), or nothing to do.
 */
export type LiveCatchUpPlan =
  | { kind: 'push'; files: Array<{ relPath: string; content: string }> }
  | { kind: 'retry' }
  | { kind: 'skip' }

/** How long the watcher waits after the last external change of a folder before catching it up. */
export const LIVE_CATCH_UP_DELAY_MS = 4_000

/**
 * How many times one folder's pass may be put off ('retry': a pull running,
 * the first pull not done yet, the app writing that folder) before its change
 * set is dropped — ~10 min at LIVE_CATCH_UP_DELAY_MS. A new external change of
 * the folder starts the count again.
 */
export const LIVE_CATCH_UP_MAX_RETRIES = 150

/** Whether a pass put off `retries` times (this one included) may still be re-armed. */
export function canRetryLiveCatchUp(retries: number): boolean {
  return retries <= LIVE_CATCH_UP_MAX_RETRIES
}

/**
 * GitHub's push gate for the live catch-up (Cloud needs none: its guarded
 * schedulePush JOURNALS while the gate is closed and the first pull's drain
 * uploads it). GitHub's gated schedulePush drops the push, and the catch-up of
 * the pull that opens the gate only takes a base-less file when note.md's
 * `updated` is newer than lastSync — an agent.md-only change would never go
 * up. So: first pull still running ('pending') → 'retry' (the pass waits for
 * it); 'failed' (offline, bad token… until the next pull, minutes away) →
 * 'skip' instead of polling; 'ok' → 'open'.
 */
export function githubLiveCatchUpGate(initialPullStatus: 'pending' | 'ok' | 'failed'): 'open' | 'retry' | 'skip' {
  if (initialPullStatus === 'ok') return 'open'
  return initialPullStatus === 'pending' ? 'retry' : 'skip'
}

/**
 * The note folder file an external change event points at, or null when the
 * event is not a candidate: `rel` is notes-dir-relative with forward slashes
 * ('<dir>' or '<dir>/<file>', as the watcher normalizes it). Only the `.md`
 * files directly inside a note folder count (note.md, sections, agent.md);
 * root files (metadata json, README…), the folder itself, temp files of
 * atomic writes and deeper paths are not.
 */
export function liveCatchUpTarget(rel: string): { dir: string; file: string } | null {
  const parts = rel.split('/')
  if (parts.length !== 2) return null
  const [dir, file] = parts
  // Note dirs never contain a dot (root files do).
  if (!dir || dir.includes('.') || dir.startsWith('.')) return null
  if (!file.endsWith('.md') || file.startsWith('.')) return null
  return { dir, file }
}

/**
 * Which files of ONE note folder the live catch-up uploads. Only the files the
 * watcher saw change outside the app (`changed`, notes-dir-relative paths) are
 * candidates — never the rest of the folder: a file this device did not touch
 * now may differ from its base for reasons the journal/pull already own (a
 * stale op, a pending merge), and a base-less untouched file could be an old
 * version of something newer remotely. Per candidate:
 *   - with a base (`matchesBase` true/false): goes up only when its content
 *     differs from it. An identical one is the echo of a pull, or the version
 *     this device already synced;
 *   - without a base (`matchesBase` null: a new section or a new agent.md the
 *     CLI just created, a note the CLI created): goes up, like the app's own
 *     save of a new file. NO folder gate (`updated` > lastSync, as the
 *     post-pull catch-up uses): writing agent.md does not touch note.md, and
 *     every push of this session moves lastSync — the gate would hold back
 *     exactly the files this exists for. The uploads stay conditional
 *     (Cloud: the server's updated_at rule without a base; GitHub: no PUT
 *     when the repo already holds the same blob).
 */
export function selectLiveCatchUpFiles(
  files: ReadonlyArray<{ relPath: string; content: string }>,
  changed: ReadonlySet<string>,
  matchesBase: (relPath: string, content: string) => boolean | null,
): string[] {
  const out: string[] = []
  for (const f of files) {
    if (!changed.has(f.relPath)) continue
    if (matchesBase(f.relPath, f.content) !== true) out.push(f.relPath)
  }
  return out
}

/**
 * The uploads the CLI of this computer left pending in its journal (a command cut
 * off by the network, or killed — its last report, say) that the app takes over in
 * its sync cycle: otherwise they wait for the next `noteflow` command, which an
 * agent that is done never runs. App and CLI share the bases, so the app sends them
 * the way it sends its own: conditionally, over that base (a remote that moved
 * meanwhile is merged by its pull, never overwritten). Of `pending`
 * (notes-dir-relative paths), the ones that:
 *   - are files of a note folder (liveCatchUpTarget): the root JSONs go up with the
 *     app's pull already;
 *   - belong to a note no command of the CLI is sending files of right now
 *     (`sending`): it is its turn, and it may still change them (a claim it takes back);
 *   - the app has no upload or deletion of its own pending for, and may sync at all
 *     (`skip`: its own journal sends those; a local-only note never goes up);
 *   - are on disk (`read`): a deletion the CLI left pending is its own to finish;
 *   - differ from their base (`matchesBase` false; null = no base: a new file) —
 *     one equal to it has nothing to send, the next command drops it from its journal;
 *   - and are not the very text the app already took over (`taken`): a Cloud note.md
 *     whose base cannot tell its `updated` stamps apart (`matchesBase` false for it
 *     always) would go up again on every cycle while the CLI's journal lists it.
 */
export function cliLeftoversToTakeOver(
  pending: Iterable<string>,
  io: {
    sending: (dir: string) => boolean
    skip: (relPath: string, dir: string) => boolean
    read: (relPath: string) => string | null
    matchesBase: (relPath: string, content: string) => boolean | null
    taken: ReadonlyMap<string, string>
  },
): Array<{ relPath: string; content: string }> {
  const out: Array<{ relPath: string; content: string }> = []
  for (const relPath of new Set(pending)) {
    const target = liveCatchUpTarget(relPath)
    if (!target || io.sending(target.dir) || io.skip(relPath, target.dir)) continue
    const content = io.read(relPath)
    if (content === null || io.taken.get(relPath) === content) continue
    if (io.matchesBase(relPath, content) === true) continue
    out.push({ relPath, content })
  }
  return out
}
