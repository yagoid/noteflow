// The CLI's bases (cli-github-state.json, cli-cloud-state.json) — READ ONLY. The
// CLI of this machine syncs the same notes dir with its own bases, so the app
// may not know yet what it uploaded:
//   - a file it created and uploaded has no base in the app until the app's next
//     pull: for such a file, and only for one the app has no base for, the CLI's
//     stands in — a version this same disk held (cliGithubBaseSha);
//   - a file that is exactly the CLI's base is something the remote knew: it
//     holds no unsynced edit that would beat a deletion made elsewhere.
// The CLI does the same with the app's (githubBaseOf, cloudBasesOf in cli/noteflow.js).
import fs from 'fs'
import os from 'os'
import path from 'path'
import { sameNotesDir } from './syncOrigin'

/** A state file of the CLI (its settings dir: the app's own userData on Windows), or null. */
function readCliState(userData: string, file: string): Record<string, unknown> | null {
  const dir = process.platform === 'win32'
    ? userData
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'noteflow')
  try {
    const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8')) as unknown
    return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * The CLI's GitHub base of `relPath` in this repo, or undefined. With
 * `notesDir`: only when its bases are known to be of that dir (NOTEFLOW_NOTES_DIR;
 * a CLI from before the field says nothing).
 */
export function cliGithubBaseSha(
  userData: string,
  remote: { owner: string; repo: string; notesDir?: string },
  relPath: string,
): string | undefined {
  return cliGithubShas(userData, remote)[relPath]
}

/** All the CLI's GitHub bases (see cliGithubBaseSha; {} = none known). */
export function cliGithubShas(userData: string, remote: { owner: string; repo: string; notesDir?: string }): Record<string, string> {
  const data = readCliState(userData, 'cli-github-state.json')
  if (!data || data.owner !== remote.owner || data.repo !== remote.repo) return {}
  if (remote.notesDir !== undefined && (typeof data.notesDir !== 'string' || !sameNotesDir(data.notesDir, remote.notesDir))) return {}
  const shas = data.shas
  if (typeof shas !== 'object' || shas === null) return {}
  return Object.fromEntries(Object.entries(shas).filter((e): e is [string, string] => typeof e[1] === 'string'))
}

/** The files the CLI has not been able to upload to Cloud yet, for this account (cliCloud.pendingUpserts in its settings.json). */
export function cliCloudPending(userData: string, userId: string | null): Set<string> {
  const c = readCliState(userData, 'settings.json')?.cliCloud as { userId?: unknown; pendingUpserts?: unknown } | null | undefined
  if (!c || !userId || c.userId !== userId || !Array.isArray(c.pendingUpserts)) return new Set()
  return new Set(c.pendingUpserts.filter((rel): rel is string => typeof rel === 'string'))
}

/** The content hash (hashForBase) of the CLI's Cloud base of each file, for this account ({} = none known). */
export function cliCloudBaseHashes(userData: string, userId: string | null): Record<string, string> {
  const data = readCliState(userData, 'cli-cloud-state.json')
  const bases = data && userId && data.userId === userId ? data.bases : null
  if (typeof bases !== 'object' || bases === null) return {}
  const out: Record<string, string> = {}
  for (const [rel, base] of Object.entries(bases as Record<string, { hash?: unknown } | null>)) {
    if (typeof base?.hash === 'string') out[rel] = base.hash
  }
  return out
}
