// Agent tasks — "Run on another computer". PURE logic only (no fs, no spawn,
// no electron): the pairing between a HOST (a computer with NoteFlow open that
// runs agents) and a REQUESTER (the CLI of another computer, this app on a
// laptop, the phone later), the signed run request that travels in agent.md,
// and every check the host makes before it launches `noteflow run` with nobody
// at the keyboard. The disk and the launch live in agentRemoteHost.ts and
// agentRunIo.ts; everything here is covered by tests/electron/agentRemote.test.ts.
//
// The model:
//   - The host keeps, in settings.json (local, NEVER synced) → agentTasks.remote:
//     { enabled, hostId (10 hex, made once), name, permissions: 'edits' | 'all'
//       ('all' for a new host: agentRemotePermissionsOf), agent: 'same' (the agent
//       of "Run with", the default) | 'claude' | 'codex' | 'gemini' | 'opencode',
//       pairs: [{ id (8 hex), label, secret (64 hex), createdAt }], consumed: [sig…] }.
//     `pairs`, `hostId` and `consumed` are written by main alone: no IPC of the
//     page can write them (patchAgentTaskSettings never copies `remote`), and
//     what the page reads (agentRemoteView) carries no secret.
//   - Pairing makes ONE pair per device and shows its code once:
//     nfrun1.<hostId>.<pairId>.<secretHex>.<base64url(name, UTF-8)>
//   - A requester keeps settings.json → remoteHosts: [{ hostId, name, pairId,
//     secret, pairedAt }] (written by the CLI's `devices pair` and by the app's
//     "Add a computer"; the same key on both).
//   - A request is four keys of the task's block in agent.md (out of
//     AGENT_META_KEYS, like `run`): runOn (hostId), runVia (pairId), runAt (ISO)
//     and runSig = HMAC-SHA256(key = the pair's secret as 32 BYTES, hex-decoded)
//     over the UTF-8 text
//         noteflow-run-request/1 \n hostId \n pairId \n noteId \n taskId \n runAt \n digest
//     where digest = sha256hex(agentRequestBody): the note's title, the
//     section's name and the task's text (agentRequestText: its text, its
//     continuation lines and the lines indented under it) — everything of the
//     note an unattended run puts in its prompt. Someone who can write the repo
//     but has no secret cannot make one, nor change any of that after it was
//     signed: the host checks the signature, and passes the digest to the run
//     (`--expect`), which checks it again under the lock when it claims the task.
//   - A host that cannot run one writes runRejected (a code) + runRejectedAt +
//     runRejectedBy and removes the request; the task stays queued.
// Mirrors: cli/noteflow.js has the same request / code functions (parity tested
// in tests/cli/agentRemote.test.ts). Docs: `.agents/context/agent-tasks/remote.md` and, for the keys,
// `.agents/context/agent-tasks/format.md` § "Petición de «Run en otro equipo»".

import { createHash, createHmac, timingSafeEqual } from 'crypto'
import {
  AGENT_ID_RE,
  agentInKanbanBoard,
  agentRunEffort,
  agentRunModel,
  agentTaskContinues,
  agentTaskLines,
  agentTaskText,
  sanitizeAgentTaskSettings,
  type AgentBlock,
  type AgentRunPreset,
  type AgentTaskSettings,
} from './agentTasks'

// ── Formats ──────────────────────────────────────────────────────────────────

export const AGENT_REMOTE_CODE_PREFIX = 'nfrun1'
export const AGENT_REQUEST_SIGNING_TAG = 'noteflow-run-request/1'
export const AGENT_REMOTE_HOST_ID_RE = /^[a-f0-9]{10}$/
export const AGENT_REMOTE_PAIR_ID_RE = /^[a-f0-9]{8}$/
export const AGENT_REMOTE_SECRET_RE = /^[a-f0-9]{64}$/
export const AGENT_REMOTE_SIG_RE = /^[a-f0-9]{64}$/
/** The longest name of a host, and of a paired device's label (characters). */
export const AGENT_REMOTE_NAME_MAX = 40
/** Signatures already run, remembered (the oldest go first). */
export const AGENT_REMOTE_CONSUMED_MAX = 500
/** Devices paired with one host. */
export const AGENT_REMOTE_PAIRS_MAX = 20
/** A request older than this is not run. */
export const AGENT_REQUEST_MAX_AGE_MS = 24 * 60 * 60_000
/** …nor one dated further than this in the future (clocks drift). */
export const AGENT_REQUEST_MAX_FUTURE_MS = 5 * 60_000

/** The keys of a pending request in a task's block. */
export const AGENT_REQUEST_KEYS = ['runOn', 'runVia', 'runAt', 'runSig'] as const
/** The keys of a host's refusal: its code, when, and which host (its id). */
export const AGENT_REJECT_KEYS = ['runRejected', 'runRejectedAt', 'runRejectedBy'] as const

export type AgentRemotePermissions = 'edits' | 'all'

/**
 * The agent remote requests run with (agentTasks.remote.agent): 'same' — the agent of
 * "Run with" (agentRemoteAgentOf) — or a terminal agent that can run with nobody at the
 * keyboard. Never a custom command or link, nor a desktop app (its CLI is what runs).
 */
export type AgentRemoteAgent = 'same' | 'claude' | 'codex' | 'gemini' | 'opencode'
export const AGENT_REMOTE_AGENTS: readonly AgentRemoteAgent[] = ['same', 'claude', 'codex', 'gemini', 'opencode']

/** A kept agent choice: one of AGENT_REMOTE_AGENTS, else 'same'. */
export function agentRemoteAgentChoice(value: unknown): AgentRemoteAgent {
  return AGENT_REMOTE_AGENTS.find((a) => a === value) ?? 'same'
}

export type AgentRemoteRejectCode =
  | 'bad_signature'
  | 'unknown_device'
  | 'expired'
  | 'replayed'
  | 'not_queued'
  | 'encrypted'
  | 'linked'
  | 'no_folder'
  | 'unattended_unsupported'
  | 'node_not_found'
  | 'agent_not_found'
  | 'launch_failed'
  | 'disabled'

export const AGENT_REMOTE_REJECT_CODES: readonly AgentRemoteRejectCode[] = [
  'bad_signature', 'unknown_device', 'expired', 'replayed', 'not_queued', 'encrypted', 'linked', 'no_folder',
  'unattended_unsupported', 'node_not_found', 'agent_not_found', 'launch_failed', 'disabled',
]

export interface AgentRemotePair {
  id: string
  label: string
  secret: string
  createdAt: string
}

/** settings.json → agentTasks.remote, as kept. `hostId` is '' until one is made (ensureAgentRemoteHost). */
export interface AgentRemoteSettings {
  enabled: boolean
  hostId: string
  name: string
  permissions: AgentRemotePermissions
  /** What requests run with: 'same' = the agent of "Run with". */
  agent: AgentRemoteAgent
  pairs: AgentRemotePair[]
  consumed: string[]
}

/** What the page may read of it: no secret, no list of consumed signatures. */
export interface AgentRemoteView {
  enabled: boolean
  hostId: string
  name: string
  permissions: AgentRemotePermissions
  agent: AgentRemoteAgent
  pairs: Array<{ id: string; label: string; createdAt: string }>
  /** What requests run with here, from `agent` ("Run with" for 'same') and `permissions` (agentRemoteRunner). */
  runner: AgentRemoteRunner
  /** The agent 'same' stands for — that of "Run with" (agentRemoteAgentOf; null for a custom link) —, to name it in the choice. */
  runWith: AgentRunPreset | null
}

/** settings.json → remoteHosts: the computers this one may ask to run tasks. */
export interface AgentRemoteHost {
  hostId: string
  name: string
  pairId: string
  secret: string
  pairedAt: string
}

/** What the page may read of a remoteHosts entry. */
export interface AgentRemoteHostView {
  hostId: string
  name: string
  pairedAt: string
}

function plainObject(value: unknown): Record<string, unknown> {
  return (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>
}

/** A name as kept: one line, no control characters, trimmed, at most AGENT_REMOTE_NAME_MAX characters. */
export function agentRemoteName(value: unknown): string {
  if (typeof value !== 'string') return ''
  const one = value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim()
  return Array.from(one).slice(0, AGENT_REMOTE_NAME_MAX).join('').trim()
}

function isoOrEmpty(value: unknown): string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : ''
}

/**
 * The permissions of a kept host: what is kept, when it is one; else 'all' — what a NEW
 * host starts with (switching it on asks with the warning of 'all': 'enableAll' in
 * agentRemoteHost.ts) — except for a host that is already ON without a valid value, which
 * stays 'edits' (what it ran with before 'all' became the default: never widened silently).
 * Every host written by main keeps its value explicitly (withRemote writes them all), so
 * the hosts kept with 'edits' when that was the default keep it.
 */
function agentRemotePermissionsOf(r: Record<string, unknown>): AgentRemotePermissions {
  if (r.permissions === 'all' || r.permissions === 'edits') return r.permissions
  return r.enabled === true ? 'edits' : 'all'
}

/** settings.json → agentTasks (`storedAgentTasks`) → its `remote`, read tolerantly. `hostname`: the default name. */
export function sanitizeAgentRemote(storedAgentTasks: unknown, hostname: string): AgentRemoteSettings {
  const r = plainObject(plainObject(storedAgentTasks).remote)
  const pairs: AgentRemotePair[] = []
  for (const raw of Array.isArray(r.pairs) ? r.pairs : []) {
    const p = plainObject(raw)
    if (typeof p.id !== 'string' || !AGENT_REMOTE_PAIR_ID_RE.test(p.id)) continue
    if (typeof p.secret !== 'string' || !AGENT_REMOTE_SECRET_RE.test(p.secret)) continue
    if (pairs.some((q) => q.id === p.id)) continue
    pairs.push({ id: p.id, label: agentRemoteName(p.label), secret: p.secret, createdAt: isoOrEmpty(p.createdAt) })
  }
  const consumed = (Array.isArray(r.consumed) ? r.consumed : []).filter((s): s is string => typeof s === 'string' && AGENT_REMOTE_SIG_RE.test(s))
  return {
    enabled: r.enabled === true,
    hostId: typeof r.hostId === 'string' && AGENT_REMOTE_HOST_ID_RE.test(r.hostId) ? r.hostId : '',
    name: agentRemoteName(r.name) || agentRemoteName(hostname) || 'NoteFlow',
    permissions: agentRemotePermissionsOf(r),
    agent: agentRemoteAgentChoice(r.agent),
    pairs: pairs.slice(-AGENT_REMOTE_PAIRS_MAX),
    consumed: consumed.slice(-AGENT_REMOTE_CONSUMED_MAX),
  }
}

/** The page's view of it (agent-remote:get): ids, labels and dates of the pairs — never a secret — and what requests run with. */
export function agentRemoteView(storedAgentTasks: unknown, hostname: string): AgentRemoteView {
  const r = sanitizeAgentRemote(storedAgentTasks, hostname)
  const settings = sanitizeAgentTaskSettings(storedAgentTasks)
  return {
    enabled: r.enabled, hostId: r.hostId, name: r.name, permissions: r.permissions, agent: r.agent,
    pairs: r.pairs.map(({ id, label, createdAt }) => ({ id, label, createdAt })),
    runner: agentRemoteRunner(settings, r),
    runWith: agentRemoteAgentOf(settings, 'same'),
  }
}

/** The stored `agentTasks` with `remote` replaced by `remote` (every other key kept). */
function withRemote(storedAgentTasks: unknown, remote: AgentRemoteSettings): Record<string, unknown> {
  const base = plainObject(storedAgentTasks)
  return { ...base, remote: { ...plainObject(base.remote), ...remote } }
}

/** The stored `agentTasks` with a host id made (once) — `{ next, changed }`; `newHostId` gives 10 hex. */
export function ensureAgentRemoteHost(storedAgentTasks: unknown, hostname: string, newHostId: () => string): { next: Record<string, unknown>; changed: boolean } {
  const r = sanitizeAgentRemote(storedAgentTasks, hostname)
  if (r.hostId) return { next: plainObject(storedAgentTasks), changed: false }
  const hostId = newHostId()
  if (!AGENT_REMOTE_HOST_ID_RE.test(hostId)) throw new Error('Invalid host id')
  return { next: withRemote(storedAgentTasks, { ...r, hostId }), changed: true }
}

/**
 * 'agent-remote:set': only `enabled`, `name`, `permissions` and `agent` of `patch`
 * (sanitized; an empty name goes back to the computer's; an agent out of
 * AGENT_REMOTE_AGENTS changes nothing). The pairs, the host id and the consumed
 * signatures are never taken from it.
 */
export function patchAgentRemote(storedAgentTasks: unknown, patch: unknown, hostname: string): Record<string, unknown> {
  const p = plainObject(patch)
  const r = sanitizeAgentRemote(storedAgentTasks, hostname)
  const next = { ...r }
  if (typeof p.enabled === 'boolean') next.enabled = p.enabled
  if (typeof p.name === 'string') next.name = agentRemoteName(p.name) || agentRemoteName(hostname) || 'NoteFlow'
  if (p.permissions === 'edits' || p.permissions === 'all') next.permissions = p.permissions
  if (AGENT_REMOTE_AGENTS.some((a) => a === p.agent)) next.agent = agentRemoteAgentChoice(p.agent)
  return withRemote(storedAgentTasks, next)
}

/** base64url of `text` (UTF-8), no padding. */
function toBase64Url(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url')
}

/** The pairing code of a pair: nfrun1.<hostId>.<pairId>.<secretHex>.<base64url(name)>. */
export function agentPairingCode(hostId: string, pairId: string, secret: string, name: string): string {
  return [AGENT_REMOTE_CODE_PREFIX, hostId, pairId, secret, toBase64Url(name)].join('.')
}

/**
 * A pairing code read back → { hostId, pairId, secret, name }, or null when it
 * is not one: exactly five parts, the prefix, the three hex fields, and a
 * name that is canonical base64url (no padding) of valid UTF-8 and is a name
 * once cleaned (one line, ≤ 40). Blanks around the code are ignored.
 */
export function parseAgentPairingCode(code: unknown): { hostId: string; pairId: string; secret: string; name: string } | null {
  if (typeof code !== 'string') return null
  const text = code.trim()
  if (text.length > 400) return null
  const parts = text.split('.')
  if (parts.length !== 5 || parts[0] !== AGENT_REMOTE_CODE_PREFIX) return null
  const [, hostId, pairId, secret, encoded] = parts
  if (!AGENT_REMOTE_HOST_ID_RE.test(hostId) || !AGENT_REMOTE_PAIR_ID_RE.test(pairId) || !AGENT_REMOTE_SECRET_RE.test(secret)) return null
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null
  const bytes = Buffer.from(encoded, 'base64url')
  if (bytes.toString('base64url') !== encoded) return null
  let decoded: string
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
  const name = agentRemoteName(decoded)
  return name ? { hostId, pairId, secret, name } : null
}

/**
 * 'agent-remote:pair': a new pair for a device called `label` → the stored
 * `agentTasks` with it, and its code (shown once). `pairId` (8 hex) and
 * `secret` (64 hex) come from the caller's crypto. With AGENT_REMOTE_PAIRS_MAX
 * pairs already the oldest goes.
 */
export function addAgentRemotePair(
  storedAgentTasks: unknown,
  input: { label: string; pairId: string; secret: string; nowIso: string; hostname: string },
): { next: Record<string, unknown>; code: string; pair: AgentRemotePair } {
  if (!AGENT_REMOTE_PAIR_ID_RE.test(input.pairId) || !AGENT_REMOTE_SECRET_RE.test(input.secret)) throw new Error('Invalid pair')
  const r = sanitizeAgentRemote(storedAgentTasks, input.hostname)
  if (!r.hostId) throw new Error('No host id yet')
  const pair: AgentRemotePair = { id: input.pairId, label: agentRemoteName(input.label) || 'Device', secret: input.secret, createdAt: input.nowIso }
  const pairs = [...r.pairs.filter((p) => p.id !== pair.id), pair].slice(-AGENT_REMOTE_PAIRS_MAX)
  return { next: withRemote(storedAgentTasks, { ...r, pairs }), code: agentPairingCode(r.hostId, pair.id, pair.secret, r.name), pair }
}

/** 'agent-remote:unpair': the stored `agentTasks` without that pair (its requests are no longer run). */
export function removeAgentRemotePair(storedAgentTasks: unknown, pairId: unknown, hostname: string): { next: Record<string, unknown>; removed: boolean } {
  const r = sanitizeAgentRemote(storedAgentTasks, hostname)
  const pairs = r.pairs.filter((p) => p.id !== pairId)
  if (pairs.length === r.pairs.length) return { next: plainObject(storedAgentTasks), removed: false }
  return { next: withRemote(storedAgentTasks, { ...r, pairs }), removed: true }
}

/** The stored `agentTasks` with signature `sig` remembered as run (FIFO, AGENT_REMOTE_CONSUMED_MAX). */
export function withAgentRemoteConsumed(storedAgentTasks: unknown, sigs: readonly string[], hostname: string): Record<string, unknown> {
  const r = sanitizeAgentRemote(storedAgentTasks, hostname)
  const consumed = [...r.consumed.filter((s) => !sigs.includes(s)), ...sigs].slice(-AGENT_REMOTE_CONSUMED_MAX)
  return withRemote(storedAgentTasks, { ...r, consumed })
}

// ── The requester's side: settings.json → remoteHosts ────────────────────────

/** settings.json → remoteHosts, read tolerantly (only well-formed entries, one per host id). */
export function sanitizeRemoteHosts(raw: unknown): AgentRemoteHost[] {
  const hosts: AgentRemoteHost[] = []
  for (const entry of Array.isArray(raw) ? raw : []) {
    const h = plainObject(entry)
    if (typeof h.hostId !== 'string' || !AGENT_REMOTE_HOST_ID_RE.test(h.hostId)) continue
    if (typeof h.pairId !== 'string' || !AGENT_REMOTE_PAIR_ID_RE.test(h.pairId)) continue
    if (typeof h.secret !== 'string' || !AGENT_REMOTE_SECRET_RE.test(h.secret)) continue
    if (hosts.some((x) => x.hostId === h.hostId)) continue
    hosts.push({ hostId: h.hostId, name: agentRemoteName(h.name) || h.hostId, pairId: h.pairId, secret: h.secret, pairedAt: isoOrEmpty(h.pairedAt) })
  }
  return hosts
}

/** What the page may read of remoteHosts: no pair id, no secret. */
export function remoteHostsView(raw: unknown): AgentRemoteHostView[] {
  return sanitizeRemoteHosts(raw).map(({ hostId, name, pairedAt }) => ({ hostId, name, pairedAt }))
}

/**
 * remoteHosts after pairing with `code` → { hosts, host } or null for a code
 * that is not one. Pairing again with the same host replaces its entry. The
 * raw array keeps every entry this does not touch as it was (a newer client's
 * fields included).
 */
export function addRemoteHost(
  raw: unknown,
  code: unknown,
  nowIso: string,
  ownHostId = '',
): { ok: true; hosts: unknown[]; host: AgentRemoteHost } | { ok: false; code: 'invalid_code' | 'own_computer' } {
  const parsed = parseAgentPairingCode(code)
  if (!parsed) return { ok: false, code: 'invalid_code' }
  // This computer's own code: asking itself would launch an agent here with nobody's approval.
  if (ownHostId && parsed.hostId === ownHostId) return { ok: false, code: 'own_computer' }
  const host: AgentRemoteHost = { hostId: parsed.hostId, name: parsed.name, pairId: parsed.pairId, secret: parsed.secret, pairedAt: nowIso }
  const kept = (Array.isArray(raw) ? raw : []).filter((e) => plainObject(e).hostId !== host.hostId)
  return { ok: true, hosts: [...kept, host], host }
}

/** remoteHosts without host `hostId` → { hosts, removed }. */
export function removeRemoteHost(raw: unknown, hostId: unknown): { hosts: unknown[]; removed: boolean } {
  const list = Array.isArray(raw) ? raw : []
  const hosts = list.filter((e) => plainObject(e).hostId !== hostId)
  return { hosts, removed: hosts.length !== list.length }
}

// ── The request: the brief, its digest, the signature ────────────────────────

/** How many lines right below line `index` (a task) continue its text — the CLI's agentTaskMoreCount. */
function agentTaskMoreCount(lines: string[], index: number): number {
  const width = (s: string) => (/^[ \t]*/.exec(s) as RegExpExecArray)[0].length
  const own = width(String(lines[index] || '').replace(/^\uFEFF/, ''))
  const board = agentInKanbanBoard(lines, index)
  let n = 0
  while (index + 1 + n < lines.length) {
    const next = lines[index + 1 + n].replace(/\r$/, '')
    if ((board && width(next) > own) || !agentTaskContinues(next)) break
    n++
  }
  return n
}

/**
 * The lines that belong to the task at line `index` of `content` — everything
 * indented deeper right below it, blank lines in between included, verbatim
 * (no CR). Mirror of the CLI's agentTaskChildren: what `task start` prints as
 * the task's "Details".
 */
export function agentTaskChildren(content: string, index: number): string[] {
  const lines = String(content || '').split('\n').map((l) => l.replace(/\r$/, ''))
  const width = (s: string) => (/^[ \t]*/.exec(s) as RegExpExecArray)[0].length
  const own = width(String(lines[index] || '').replace(/^\uFEFF/, ''))
  const children: string[] = []
  for (let i = index + 1 + agentTaskMoreCount(lines, index); i < lines.length; i++) {
    const lazy = children.length > 0 && children[children.length - 1].trim() !== '' && agentTaskContinues(lines[i])
    if (lines[i].trim() && width(lines[i]) <= own && !lazy) break
    children.push(lines[i])
  }
  while (children.length && !children[children.length - 1].trim()) children.pop()
  return children
}

/**
 * The task's own text a request signs: its first line as text (agentTaskText:
 * no marker, no 📅/⏰/🔺), each continuation line as text, then the lines
 * indented under it verbatim — joined with \n. The task is the one whose FIRST
 * line is line `index` of `content` (a section's markdown). Changing the state
 * on the line changes nothing here; changing its text, or what hangs under it, does.
 */
export function agentRequestText(content: string, index: number): string {
  const task = agentTaskLines(content).find((t) => t.index === index)
  if (!task) return ''
  return [agentTaskText(task.body), ...task.more, ...agentTaskChildren(content, index)].join('\n')
}

/** A title / section name as it is signed: one line, blanks collapsed, trimmed. */
function agentRequestOneLine(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * EVERYTHING of the note an unattended run puts in its prompt for this task —
 * the note's title, the section's name and the task's text (agentRequestText) —
 * as one text: `<title>\n<section>\n<task text>` (title and section on one line
 * each, so the parts can't be told apart differently). What is signed (its sha256)
 * and what the run checks again (`--expect`).
 */
export function agentRequestBody(noteTitle: unknown, sectionName: unknown, content: string, index: number): string {
  return `${agentRequestOneLine(noteTitle)}\n${agentRequestOneLine(sectionName)}\n${agentRequestText(content, index)}`
}

/** sha256 hex of agentRequestBody (UTF-8). */
export function agentRequestDigest(body: string): string {
  return createHash('sha256').update(body, 'utf8').digest('hex')
}

export interface AgentRequestFields {
  hostId: string
  pairId: string
  noteId: string
  taskId: string
  runAt: string
  digest: string
}

/** The exact text that is signed (LF between the fields, no trailing newline). */
export function agentRequestSigningText(f: AgentRequestFields): string {
  return [AGENT_REQUEST_SIGNING_TAG, f.hostId, f.pairId, f.noteId, f.taskId, f.runAt, f.digest].join('\n')
}

/** HMAC-SHA256 (key: the 64-hex secret as 32 bytes) of agentRequestSigningText, hex. */
export function agentRequestSignature(secret: string, f: AgentRequestFields): string {
  if (!AGENT_REMOTE_SECRET_RE.test(secret)) throw new Error('Invalid secret')
  return createHmac('sha256', Buffer.from(secret, 'hex')).update(agentRequestSigningText(f), 'utf8').digest('hex')
}

/** Does `sig` sign these fields with `secret`? Constant time. */
export function agentRequestSignatureValid(secret: string, f: AgentRequestFields, sig: unknown): boolean {
  if (typeof sig !== 'string' || !AGENT_REMOTE_SIG_RE.test(sig)) return false
  const want = Buffer.from(agentRequestSignature(secret, f), 'hex')
  const got = Buffer.from(sig, 'hex')
  return want.length === got.length && timingSafeEqual(want, got)
}

/** A block's meta with a request set (an earlier refusal and an agent's acceptance cleared). Mutates and returns `meta`. */
export function setAgentRequest(meta: Record<string, string>, req: { hostId: string; pairId: string; runAt: string; sig: string }): Record<string, string> {
  for (const key of AGENT_REJECT_KEYS) delete meta[key]
  delete meta.accepted
  meta.runOn = req.hostId
  meta.runVia = req.pairId
  meta.runAt = req.runAt
  meta.runSig = req.sig
  return meta
}

/** A block's meta with the request removed (and, with `rejected`, the refusal written). Mutates and returns `meta`. */
export function clearAgentRequest(meta: Record<string, string>, rejected?: { code: AgentRemoteRejectCode; at: string; by: string }): Record<string, string> {
  for (const key of AGENT_REQUEST_KEYS) delete meta[key]
  for (const key of AGENT_REJECT_KEYS) delete meta[key]
  if (rejected) {
    meta.runRejected = rejected.code
    meta.runRejectedAt = rejected.at
    meta.runRejectedBy = rejected.by
  }
  return meta
}

/** Signs a request for task `taskId` of a note, from the section that holds it → the four keys' values. */
export function signAgentRequest(input: {
  host: Pick<AgentRemoteHost, 'hostId' | 'pairId' | 'secret'>
  noteId: string
  noteTitle: string
  sectionName: string
  taskId: string
  content: string
  index: number
  runAt: string
}): { hostId: string; pairId: string; runAt: string; sig: string } {
  const digest = agentRequestDigest(agentRequestBody(input.noteTitle, input.sectionName, input.content, input.index))
  const sig = agentRequestSignature(input.host.secret, {
    hostId: input.host.hostId, pairId: input.host.pairId, noteId: input.noteId, taskId: input.taskId, runAt: input.runAt, digest,
  })
  return { hostId: input.host.hostId, pairId: input.host.pairId, runAt: input.runAt, sig }
}

// ── Unattended agents ────────────────────────────────────────────────────────

/**
 * Can `agent` run with nobody at the keyboard with these permissions? Every
 * preset has a non-interactive mode (cli/noteflow.js AGENT_RUN_UNATTENDED);
 * OpenCode only with 'all' (what its `run` does without --auto when a
 * permission is "ask" is unknown — it may wait forever). A custom command never.
 */
export function agentUnattendedSupported(agent: AgentRunPreset, permissions: AgentRemotePermissions): boolean {
  if (agent === 'claude' || agent === 'gemini' || agent === 'codex') return true
  if (agent === 'opencode') return permissions === 'all'
  return false
}

/**
 * The agent a host runs requests with. Its `choice` (agentTasks.remote.agent)
 * decides alone unless it is 'same' — then the agent of "Run with" (settings.json →
 * agentTasks.launch / agent): a desktop app can never be opened for a run
 * nobody is at (nobody would press its button), so the host runs THAT app's
 * agent's CLI in a terminal — Claude Desktop → claude, the Codex app → codex,
 * the OpenCode app → opencode. 'terminal' → the terminal agent chosen
 * (`agent`). A custom link → null: there is no CLI behind it. `agent` alone
 * is NOT the answer: it keeps the last terminal agent chosen, unseen, while an
 * app is the choice.
 */
export function agentRemoteAgentOf(settings: Pick<AgentTaskSettings, 'launch' | 'agent'>, choice: AgentRemoteAgent): AgentRunPreset | null {
  if (choice !== 'same') return choice
  switch (settings.launch) {
    case 'terminal': return settings.agent
    case 'claude-desktop': return 'claude'
    case 'codex-app': return 'codex'
    case 'opencode-app': return 'opencode'
    default: return null
  }
}

/** Why a host cannot run requests with its agent: "Run with" a custom link or a custom command (only with 'same'), or OpenCode without 'all'. */
export type AgentRemoteRunnerIssue = 'custom_url' | 'custom_command' | 'needs_all'

/**
 * What a host runs requests with — shown in Settings (agent-remote:get) and the
 * very thing the host's round decides with, from its `remote` agent choice and
 * permissions: `agent` (agentRemoteAgentOf; null for 'same' with a custom link),
 * whether it is the agent of a desktop app chosen in "Run with" (`fromApp`: only
 * with 'same'; that app's agent's CLI runs instead), and whether that agent can
 * run with nobody at the keyboard with these permissions
 * (agentUnattendedSupported) — `issue` says why not.
 */
export interface AgentRemoteRunner {
  agent: AgentRunPreset | null
  fromApp: boolean
  supported: boolean
  issue: AgentRemoteRunnerIssue | null
}

export function agentRemoteRunner(
  settings: Pick<AgentTaskSettings, 'launch' | 'agent'>,
  remote: Pick<AgentRemoteSettings, 'agent' | 'permissions'>,
): AgentRemoteRunner {
  const agent = agentRemoteAgentOf(settings, remote.agent)
  const fromApp = remote.agent === 'same' && settings.launch !== 'terminal'
  if (agent === null) return { agent, fromApp, supported: false, issue: 'custom_url' }
  if (agentUnattendedSupported(agent, remote.permissions)) return { agent, fromApp, supported: true, issue: null }
  return { agent, fromApp, supported: false, issue: agent === 'opencode' ? 'needs_all' : 'custom_command' }
}

/**
 * The arguments of the unattended `noteflow run` a host launches:
 *   run <ids> --unattended --permissions <p> --expect <id>=<digest>… --on-finish <s> [--parallel] [--model m] [--effort e] --agent <preset>
 * `--expect`: the digest (agentRequestDigest) the host verified for each task —
 * the CLI checks it again, under the note's lock, when it claims the task (and
 * each `task start` of the run does): a task changed since is not run. The
 * agent is agentRemoteAgentOf (the host's choice; with 'same', "Run with" — a
 * desktop app → its agent's CLI), with the model / effort the settings keep for
 * THAT agent, as "Run" in a terminal would pass them. Only called for an agent
 * the host accepted (never a custom link).
 */
export function agentRemoteRunArgs(input: {
  ids: readonly string[]
  digests: Readonly<Record<string, string>>
  settings: AgentTaskSettings
  remote: Pick<AgentRemoteSettings, 'agent' | 'permissions'>
}): string[] {
  const agent = agentRemoteAgentOf(input.settings, input.remote.agent)
  if (agent === null) throw new Error('A custom link cannot run unattended')
  const s = { ...input.settings, launch: 'terminal' as const, agent }
  const model = agentRunModel(s)
  const effort = agentRunEffort(s)
  return [
    'run', ...input.ids,
    '--unattended', '--permissions', input.remote.permissions,
    ...input.ids.flatMap((id) => ['--expect', `${id}=${input.digests[id] ?? ''}`]),
    '--on-finish', s.onFinish,
    ...(s.batchMode === 'parallel' && input.ids.length > 1 ? ['--parallel'] : []),
    ...(model ? ['--model', model] : []),
    ...(effort ? ['--effort', effort] : []),
    '--agent', s.agent,
  ]
}

// ── The host's checks ────────────────────────────────────────────────────────

/** One note folder with an agent.md, as the host reads it. */
export interface AgentRemoteNoteInput {
  dir: string
  /** The note's id (its frontmatter's). */
  noteId: string
  /** The note's title (it is signed: it goes into the prompt). */
  title: string
  encrypted: boolean
  linked: boolean
  sections: ReadonlyArray<{ name?: string | null; content?: string | null }>
  blocks: readonly AgentBlock[]
}

export interface AgentRemoteJudgeContext {
  remote: AgentRemoteSettings
  /** The agent-tasks feature is on (settings.json agentTasks.enabled). */
  featureOn: boolean
  /** The note has a project folder here and it exists. */
  folderOk(noteId: string): boolean
  /** agentRemoteRunner(settings, remote).supported: the agent the host would run (its choice, or "Run with" — a desktop app → its agent's CLI) can run unattended. */
  agentSupported: boolean
  nowMs: number
}

export type AgentRemoteVerdict =
  | { id: string; kind: 'reject'; code: AgentRemoteRejectCode; sig: string | null }
  | { id: string; kind: 'accept'; sig: string; digest: string; line: number }
  /** Too early to tell (agentRemoteMayArriveLate): nothing is written, the next round looks again. */
  | { id: string; kind: 'wait'; code: AgentRemoteRejectCode }

/**
 * How long a fresh request may wait for its task line: agent.md and the
 * section that re-queued the task are separate files, and a sync may bring the
 * first one before the other. Until then `not_queued` and `bad_signature` are
 * not written — the next round looks again.
 */
export const AGENT_REQUEST_ARRIVAL_GRACE_MS = 10 * 60_000

/** Is the request (`runAt`) young enough for its task line to be still on its way? */
function mayArriveLate(runAt: string, nowMs: number): boolean {
  const at = Date.parse(runAt)
  return Number.isFinite(at) && nowMs - at < AGENT_REQUEST_ARRIVAL_GRACE_MS && at - nowMs <= AGENT_REQUEST_MAX_FUTURE_MS
}

/**
 * The requests of one note meant for THIS host (`runOn` = its id) → a verdict
 * each, in this order of checks (the first that fails is the code):
 *   unknown_device (runVia is no pair here) · encrypted / linked (the note's
 *   lines cannot be read or run) · not_queued (no task line carries the id) ·
 *   bad_signature · expired (> 24 h old, > 5 min ahead, or unreadable) ·
 *   replayed (already run) · disabled (the agent-tasks feature is off here) ·
 *   not_queued (the line is not queued, or its box is checked) · no_folder ·
 *   unattended_unsupported.
 * A request younger than AGENT_REQUEST_ARRIVAL_GRACE_MS whose code would be
 * not_queued or bad_signature WAITS instead (its section may not have arrived
 * yet). Blocks for another host, or without runOn, get none. Accepted ones
 * carry the digest that was verified (for `--expect`) and the index of their
 * line in the note (sections in order) to keep that order.
 */
export function judgeRemoteRequests(note: AgentRemoteNoteInput, ctx: AgentRemoteJudgeContext): AgentRemoteVerdict[] {
  const verdicts: AgentRemoteVerdict[] = []
  if (!ctx.remote.hostId) return verdicts
  // The first task line of each id, in section order, with its place in the note.
  const lines = new Map<string, { content: string; section: string; index: number; state: string; checked: boolean; order: number }>()
  let order = 0
  for (const section of note.encrypted ? [] : note.sections) {
    const content = String(section.content ?? '')
    for (const t of content.includes('🤖') ? agentTaskLines(content) : []) {
      order++
      if (t.marker && !lines.has(t.marker.id)) {
        lines.set(t.marker.id, { content, section: String(section.name ?? ''), index: t.index, state: t.marker.state, checked: t.checked, order })
      }
    }
  }
  for (const b of note.blocks) {
    if (b.meta.runOn !== ctx.remote.hostId || !AGENT_ID_RE.test(b.id)) continue
    const sig = typeof b.meta.runSig === 'string' && b.meta.runSig !== '' ? b.meta.runSig : null
    const runAt = String(b.meta.runAt ?? '')
    const reject = (code: AgentRemoteRejectCode) => {
      if ((code === 'not_queued' || code === 'bad_signature') && mayArriveLate(runAt, ctx.nowMs)) verdicts.push({ id: b.id, kind: 'wait', code })
      else verdicts.push({ id: b.id, kind: 'reject', code, sig })
    }
    const pair = ctx.remote.pairs.find((p) => p.id === b.meta.runVia)
    if (!pair) { reject('unknown_device'); continue }
    if (note.encrypted) { reject('encrypted'); continue }
    if (note.linked) { reject('linked'); continue }
    const line = lines.get(b.id)
    if (!line) { reject('not_queued'); continue }
    const digest = agentRequestDigest(agentRequestBody(note.title, line.section, line.content, line.index))
    const fields = { hostId: ctx.remote.hostId, pairId: pair.id, noteId: note.noteId, taskId: b.id, runAt, digest }
    if (!sig || !agentRequestSignatureValid(pair.secret, fields, sig)) { reject('bad_signature'); continue }
    const at = Date.parse(runAt)
    if (!Number.isFinite(at) || ctx.nowMs - at > AGENT_REQUEST_MAX_AGE_MS || at - ctx.nowMs > AGENT_REQUEST_MAX_FUTURE_MS) { reject('expired'); continue }
    if (ctx.remote.consumed.includes(sig)) { reject('replayed'); continue }
    if (!ctx.featureOn) { reject('disabled'); continue }
    if (line.state !== 'queued' || line.checked) { reject('not_queued'); continue }
    if (!ctx.folderOk(note.noteId)) { reject('no_folder'); continue }
    if (!ctx.agentSupported) { reject('unattended_unsupported'); continue }
    verdicts.push({ id: b.id, kind: 'accept', sig, digest, line: line.order })
  }
  return verdicts
}

/** The accepted requests of a note, in the order of their lines → their ids. */
export function acceptedInLineOrder(verdicts: readonly AgentRemoteVerdict[]): Array<{ id: string; sig: string; digest: string }> {
  return verdicts
    .filter((v): v is Extract<AgentRemoteVerdict, { kind: 'accept' }> => v.kind === 'accept')
    .sort((a, b) => a.line - b.line)
    .map(({ id, sig, digest }) => ({ id, sig, digest }))
}

/**
 * agent.md's blocks after the host's verdict on some of them: each `change`
 * applies only while the block still holds the request that was judged (same
 * runOn and runSig — a newer request that landed meanwhile is left for the
 * next round). `rejected` writes the refusal; null just removes the request.
 * Returns the blocks and how many changed.
 */
export function applyRemoteVerdicts(
  blocks: AgentBlock[],
  hostId: string,
  changes: ReadonlyArray<{ id: string; sig: string | null; rejected: AgentRemoteRejectCode | null }>,
  nowIso: string,
): { blocks: AgentBlock[]; changed: number } {
  let changed = 0
  for (const c of changes) {
    const b = blocks.find((x) => x.id === c.id)
    if (!b || b.meta.runOn !== hostId || (b.meta.runSig || null) !== c.sig) continue
    clearAgentRequest(b.meta, c.rejected ? { code: c.rejected, at: nowIso, by: hostId } : undefined)
    changed++
  }
  return { blocks, changed }
}

/** Is the host on? (Its loop only looks with this, and GitHub's unfocused cadence follows it.) */
export function agentRemoteHostActive(storedAgentTasks: unknown, hostname: string): boolean {
  return sanitizeAgentRemote(storedAgentTasks, hostname).enabled && sanitizeAgentTaskSettings(storedAgentTasks).enabled
}
