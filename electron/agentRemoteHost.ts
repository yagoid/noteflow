// Agent tasks — "Run on another computer", the HOST's round: look at the
// agent.md of every note for requests meant for this computer, refuse the ones
// that cannot run (writing the code in the block) and launch the others —
// `noteflow run <ids> --unattended …` in a terminal, with no dialog (nobody is
// at the keyboard) — and the REQUESTER's side of this app (requestRemoteRun:
// sign a request for a paired computer). The rules are agentRemote.ts (pure);
// the disk, the lock, the settings and the launch are INJECTED (main.ts
// supplies the real ones; tests/electron/agentRemote.test.ts an in-memory
// disk and tests/cli/agentRemote.test.ts a temp notes dir, the launch faked).
// Main never touches note.md or a section here: only agent.md, under the CLI's
// lock of the note folder. Docs: .agents/context/patterns.md "Tareas con
// agentes: ejecutar desde otro dispositivo".

import * as agentRemote from './agentRemote'
import { agentFolderOf } from './agentRun'
import { agentTaskLines as agentTaskLinesOf, parseAgentDoc, sanitizeAgentTaskSettings, type AgentBlock, type AgentTaskSettings } from './agentTasks'

/** What preparing a launch found out: go (and `start` it), or why not. */
export type AgentRemotePrepared =
  | { ok: true; start(): Promise<boolean> }
  | { ok: false; code: 'node_not_found' | 'agent_not_found' | 'launch_failed' }

export interface AgentRemoteHostDeps {
  hostname: string
  /** settings.json → agentTasks, read NOW. */
  readAgentTasks(): unknown
  /** Read-modify-write of that object with a fresh read. */
  updateAgentTasks(change: (stored: unknown) => Record<string, unknown>): void
  /** Can this build open a terminal with the CLI? (Not the Microsoft Store one.) */
  terminalAvailable: boolean
  /** The note folders that have an agent.md. */
  agentNoteDirs(): string[]
  readAgentText(dir: string): string | null
  /** The note as on disk; null when unreadable. */
  readNote(dir: string): { id: string; title: string; encrypted: boolean; sections: ReadonlyArray<{ name?: string | null; content?: string | null }> } | null
  isLinkedNote(noteId: string): boolean
  isDirectory(folder: string): boolean
  /** Runs `work` (read → change → write agent.md) under the note folder's lock. */
  withLock<T>(dir: string, work: () => T): Promise<T>
  /** Leaves agent.md holding `blocks` and carries it to the sync (agentTasksFile.writeAgentFile). */
  writeBlocks(dir: string, blocks: readonly AgentBlock[]): void
  /** Everything about a launch that can be known before anything is written: Node, the script, a dry run with the ids. */
  prepare(input: { noteId: string; dir: string; folder: string; args: string[] }): Promise<AgentRemotePrepared>
  now(): number
}

export interface AgentRemoteRoundResult {
  launched: Array<{ dir: string; noteId: string; ids: string[]; args: string[] }>
  rejected: Array<{ dir: string; id: string; code: agentRemote.AgentRemoteRejectCode }>
}

/** Writes the host's verdicts on some blocks of a note, under its lock, on what agent.md holds NOW. */
async function writeVerdicts(
  deps: AgentRemoteHostDeps,
  dir: string,
  hostId: string,
  changes: ReadonlyArray<{ id: string; sig: string | null; rejected: agentRemote.AgentRemoteRejectCode | null }>,
): Promise<string[]> {
  if (changes.length === 0) return []
  return deps.withLock(dir, () => {
    const text = deps.readAgentText(dir)
    if (text === null) return []
    const blocks = parseAgentDoc(text)
    const before = new Map(blocks.map((b) => [b.id, `${b.meta.runOn}|${b.meta.runSig ?? ''}`]))
    const res = agentRemote.applyRemoteVerdicts(blocks, hostId, changes, new Date(deps.now()).toISOString())
    if (res.changed > 0) deps.writeBlocks(dir, res.blocks)
    // The ids whose request was the one judged (and is now gone).
    return changes.filter((c) => before.get(c.id) === `${hostId}|${c.sig ?? ''}`).map((c) => c.id)
  })
}

/**
 * One round of the host. Nothing at all with the host switched off
 * (`remote.enabled`), without a host id, or in a build that cannot open a
 * terminal with the CLI: no request is refused then, it just waits. Otherwise,
 * per note with requests for this host:
 *   1. agentRemote.judgeRemoteRequests → the refusals are written (code +
 *      date, request removed; the task stays queued);
 *   2. the accepted ones — in the order of their lines, one `noteflow run` per
 *      note — are prepared (Node, the script, a dry run of that very run):
 *      a failure refuses them all with its code;
 *   3. their signatures are remembered as run (`consumed`), the requests are
 *      removed from agent.md, and the terminal opens. One that does not open
 *      is refused as `launch_failed`.
 */
export async function runRemoteRound(deps: AgentRemoteHostDeps): Promise<AgentRemoteRoundResult> {
  const result: AgentRemoteRoundResult = { launched: [], rejected: [] }
  const stored = deps.readAgentTasks()
  const remote = agentRemote.sanitizeAgentRemote(stored, deps.hostname)
  if (!remote.enabled || !remote.hostId || !deps.terminalAvailable) return result
  const settings: AgentTaskSettings = sanitizeAgentTaskSettings(stored)
  // The agent chosen for remote runs or, with 'same', that of "Run with" — a desktop app → its agent's
  // CLI (nobody would press the app's button); a custom link → none. Its --agent, model and effort come
  // from the same choice (agentRemoteRunArgs), and so does the dry run of `prepare` (it runs those very arguments).
  const agentSupported = agentRemote.agentRemoteRunner(settings, remote).supported
  const nowMs = deps.now()

  for (const dir of deps.agentNoteDirs()) {
    const text = deps.readAgentText(dir)
    if (text === null || !text.includes(`runOn: ${remote.hostId}`)) continue
    const blocks = parseAgentDoc(text)
    if (!blocks.some((b) => b.meta.runOn === remote.hostId)) continue
    const note = deps.readNote(dir)
    if (!note) continue
    const verdicts = agentRemote.judgeRemoteRequests(
      { dir, noteId: note.id, title: note.title, encrypted: note.encrypted, linked: deps.isLinkedNote(note.id), sections: note.sections, blocks },
      {
        remote,
        featureOn: settings.enabled,
        folderOk: (noteId) => {
          const folder = agentFolderOf(stored, noteId)
          return folder !== '' && deps.isDirectory(folder)
        },
        agentSupported,
        nowMs,
      },
    )
    const refuse = async (items: ReadonlyArray<{ id: string; sig: string | null }>, code: agentRemote.AgentRemoteRejectCode) => {
      const done = await writeVerdicts(deps, dir, remote.hostId, items.map((v) => ({ id: v.id, sig: v.sig, rejected: code })))
      for (const id of done) result.rejected.push({ dir, id, code })
    }
    for (const v of verdicts) if (v.kind === 'reject') await refuse([v], v.code)

    const accepted = agentRemote.acceptedInLineOrder(verdicts)
    if (accepted.length === 0) continue
    const ids = accepted.map((a) => a.id)
    // The digest verified for each: the run checks it again when it claims the task (--expect).
    const digests = Object.fromEntries(accepted.map((a) => [a.id, a.digest]))
    const folder = agentFolderOf(stored, note.id)
    const args = agentRemote.agentRemoteRunArgs({ ids, digests, settings, remote })
    const prepared = await deps.prepare({ noteId: note.id, dir, folder, args })
    if (!prepared.ok) {
      await refuse(accepted, prepared.code)
      continue
    }
    // Remembered as run BEFORE the request goes: a sync that brings it back never runs it twice.
    deps.updateAgentTasks((now) => agentRemote.withAgentRemoteConsumed(now, accepted.map((a) => a.sig), deps.hostname))
    const cleared = await writeVerdicts(deps, dir, remote.hostId, accepted.map((a) => ({ id: a.id, sig: a.sig, rejected: null })))
    const go = accepted.filter((a) => cleared.includes(a.id))
    if (go.length === 0) continue
    const goIds = go.map((a) => a.id)
    let goArgs = args
    let launch: AgentRemotePrepared = prepared
    if (goIds.length !== ids.length) {
      // A request changed while this one was judged (it waits for the next round): the run without it.
      goArgs = agentRemote.agentRemoteRunArgs({ ids: goIds, digests, settings, remote })
      launch = await deps.prepare({ noteId: note.id, dir, folder, args: goArgs })
    }
    const started = launch.ok ? await launch.start() : false
    if (started) {
      result.launched.push({ dir, noteId: note.id, ids: goIds, args: goArgs })
    } else {
      // The request is gone already: the refusal is written on its own.
      const at = new Date(deps.now()).toISOString()
      await deps.withLock(dir, () => {
        const now = deps.readAgentText(dir)
        if (now === null) return
        const fresh = parseAgentDoc(now)
        let changed = false
        for (const b of fresh) {
          if (!goIds.includes(b.id) || b.meta.runOn) continue
          agentRemote.clearAgentRequest(b.meta, { code: 'launch_failed', at, by: remote.hostId })
          changed = true
        }
        if (changed) deps.writeBlocks(dir, fresh)
      })
      for (const id of goIds) result.rejected.push({ dir, id, code: 'launch_failed' })
    }
  }
  return result
}

// ── The requester's side: this app asks another computer to run tasks ────────

export type AgentRemoteRequestCode = 'invalid_request' | 'disabled' | 'not_paired' | 'own_computer' | 'task_not_found' | 'not_queued' | 'busy' | 'failed'

export interface AgentRemoteRequestDeps {
  /** settings.json, read NOW (agentTasks and remoteHosts). */
  readSettings(): Record<string, unknown>
  /** The note folder of note `noteId`, null when there is none. */
  noteDirOf(noteId: string): string | null
  readNote(dir: string): { id: string; title: string; encrypted: boolean; sections: ReadonlyArray<{ name?: string | null; content?: string | null }> } | null
  isLinkedNote(noteId: string): boolean
  readAgentText(dir: string): string | null
  withLock<T>(dir: string, work: () => T): Promise<T>
  writeBlocks(dir: string, blocks: readonly AgentBlock[]): void
  now(): number
}

/** The payload of 'agent-remote:request', validated — null when it is not one. */
export function parseAgentRemoteRequest(raw: unknown): { noteId: string; ids: string[]; hostId: string } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (typeof r.noteId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(r.noteId)) return null
  if (typeof r.hostId !== 'string' || !agentRemote.AGENT_REMOTE_HOST_ID_RE.test(r.hostId)) return null
  if (!Array.isArray(r.ids) || r.ids.length === 0 || r.ids.length > 100) return null
  const ids: string[] = []
  for (const id of r.ids) {
    if (typeof id !== 'string' || !/^[a-z0-9]{5}$/.test(id)) return null
    if (!ids.includes(id)) ids.push(id)
  }
  return { noteId: r.noteId, ids, hostId: r.hostId }
}

/**
 * 'agent-remote:request': signs a request for tasks `ids` of note `noteId` on
 * host `hostId` and writes it in agent.md — what `noteflow task request` does.
 * The page sends ids and names a paired host; the secret and the signature
 * never leave main. The tasks must be on disk already queued and unchecked
 * (the page queued them in the editor and waited for the write: main never
 * writes a section); a task without a block gets one (title, section, state).
 * The feature must be on and the note neither encrypted nor linked. Never this
 * computer's own host id ('own_computer'): asking itself would launch an agent
 * here that nobody approved.
 */
export async function requestRemoteRun(deps: AgentRemoteRequestDeps, raw: unknown): Promise<{ ok: true; host: string } | { ok: false; code: AgentRemoteRequestCode }> {
  const req = parseAgentRemoteRequest(raw)
  if (!req) return { ok: false, code: 'invalid_request' }
  const settings = deps.readSettings()
  if (!sanitizeAgentTaskSettings(settings.agentTasks).enabled || deps.isLinkedNote(req.noteId)) return { ok: false, code: 'disabled' }
  const host = agentRemote.sanitizeRemoteHosts(settings.remoteHosts).find((h) => h.hostId === req.hostId)
  if (!host) return { ok: false, code: 'not_paired' }
  const own = agentRemote.sanitizeAgentRemote(settings.agentTasks, '').hostId
  if (own && host.hostId === own) return { ok: false, code: 'own_computer' }
  const dir = deps.noteDirOf(req.noteId)
  if (!dir) return { ok: false, code: 'task_not_found' }
  try {
    return await deps.withLock(dir, () => {
      const note = deps.readNote(dir)
      // The folder found by its name must be the note asked for (its frontmatter's id is what is signed).
      if (!note || note.id !== req.noteId) return { ok: false as const, code: 'task_not_found' as const }
      if (note.encrypted) return { ok: false as const, code: 'disabled' as const }
      const lines = new Map<string, { content: string; index: number; state: string; checked: boolean; text: string; section: string }>()
      for (const s of note.sections) {
        const content = String(s.content ?? '')
        for (const t of content.includes('🤖') ? agentTaskLinesOf(content) : []) {
          if (t.marker && !lines.has(t.marker.id)) lines.set(t.marker.id, { content, index: t.index, state: t.marker.state, checked: t.checked, text: t.text, section: String(s.name ?? '') })
        }
      }
      for (const id of req.ids) {
        const line = lines.get(id)
        if (!line) return { ok: false as const, code: 'task_not_found' as const }
        if (line.state !== 'queued' || line.checked) return { ok: false as const, code: 'not_queued' as const }
      }
      const nowIso = new Date(deps.now()).toISOString()
      const text = deps.readAgentText(dir)
      const blocks = text === null ? [] : parseAgentDoc(text)
      for (const id of req.ids) {
        const line = lines.get(id) as NonNullable<ReturnType<typeof lines.get>>
        let block = blocks.find((b) => b.id === id)
        if (!block) {
          block = { id, meta: { title: line.text, section: line.section, state: 'queued', createdAt: nowIso }, body: '' }
          blocks.push(block)
        }
        agentRemote.setAgentRequest(block.meta, agentRemote.signAgentRequest({
          host, noteId: note.id, noteTitle: note.title, sectionName: line.section, taskId: id, content: line.content, index: line.index, runAt: nowIso,
        }))
      }
      deps.writeBlocks(dir, blocks)
      return { ok: true as const, host: host.name }
    })
  } catch (err) {
    return { ok: false, code: err instanceof Error && /being written by another process/.test(err.message) ? 'busy' : 'failed' }
  }
}

// ── What lets other devices launch agents here: confirmed by main ────────────
//
// The page can ask for these (Settings is a page) but cannot make them happen
// alone: switching the host on, letting agents run commands without asking
// ('all') and creating a pairing code (before any secret is made) each need the
// user's answer in a window of MAIN, outside the page (`confirm`: main's
// confirmInAppWindow, confirmWindow.ts — its own sandboxed window, whose answer
// main only takes from that window; Cancel has the focus, Escape cancels). Cancel
// changes nothing. A page that could do them alone could pair this computer with
// itself and run an agent here with nobody's say.
//
// A new host starts with 'all' (agentRemote.sanitizeAgentRemote), so switching it
// on with 'all' asks ONE question that says both things ('enableAll'): switching
// on never skips the warning of 'all'.

export type AgentRemoteConfirmKind = 'enable' | 'enableAll' | 'all' | 'pair'

export interface AgentRemoteSettingsDeps {
  hostname: string
  readAgentTasks(): unknown
  updateAgentTasks(change: (stored: unknown) => Record<string, unknown>): void
  /** 10 hex for a new host id. */
  newHostId(): string
  /** Main's "are you sure?" → the user's answer. */
  confirm(kind: AgentRemoteConfirmKind): Promise<boolean>
}

/**
 * 'agent-remote:set': `enabled` / `name` / `permissions` / `agent`; switching on and
 * choosing 'all' ask first — once: switching on with 'all' (already kept, or in the same
 * patch) is one 'enableAll' question. The agent asks nothing: it is one of the terminal
 * agents "Run with" can choose already (agentRemote.AGENT_REMOTE_AGENTS), never a command or a link.
 */
export async function setAgentRemoteHost(deps: AgentRemoteSettingsDeps, patch: unknown): Promise<{ canceled: boolean }> {
  const p = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch as Record<string, unknown> : {}
  const now = agentRemote.sanitizeAgentRemote(deps.readAgentTasks(), deps.hostname)
  const permissions = p.permissions === 'edits' || p.permissions === 'all' ? p.permissions : now.permissions
  if (p.enabled === true && !now.enabled) {
    if (!(await deps.confirm(permissions === 'all' ? 'enableAll' : 'enable'))) return { canceled: true }
  } else if (permissions === 'all' && now.permissions !== 'all' && !(await deps.confirm('all'))) {
    return { canceled: true }
  }
  deps.updateAgentTasks((stored) => agentRemote.patchAgentRemote(agentRemote.ensureAgentRemoteHost(stored, deps.hostname, deps.newHostId).next, p, deps.hostname))
  return { canceled: false }
}

/** 'agent-remote:pair': asks first; then a new pair (its secret from `random`) and its code, answered once. */
export async function pairAgentRemoteDevice(
  deps: AgentRemoteSettingsDeps,
  label: unknown,
  random: { pairId(): string; secret(): string; nowIso(): string },
): Promise<{ code: string } | { canceled: true }> {
  if (!(await deps.confirm('pair'))) return { canceled: true }
  let code = ''
  deps.updateAgentTasks((stored) => {
    const res = agentRemote.addAgentRemotePair(agentRemote.ensureAgentRemoteHost(stored, deps.hostname, deps.newHostId).next, {
      label: typeof label === 'string' ? label : '', pairId: random.pairId(), secret: random.secret(), nowIso: random.nowIso(), hostname: deps.hostname,
    })
    code = res.code
    return res.next
  })
  return { code }
}
