// "Run on another computer" — the renderer's pure rules: what a task's block
// says of a request (pending, or refused by the host), the names of the hosts,
// and which message goes with each code. The signature, the pairs and their
// secrets live in main alone (electron/agentRemote.ts); the page never sees one.
// Docs: .agents/context/patterns.md "Tareas con agentes: ejecutar desde otro dispositivo".

/** The refusal codes a host writes in `runRejected` (electron/agentRemote.ts AgentRemoteRejectCode). */
export const AGENT_REMOTE_REJECT_CODES = [
  'bad_signature', 'unknown_device', 'expired', 'replayed', 'not_queued', 'encrypted', 'linked', 'no_folder',
  'unattended_unsupported', 'node_not_found', 'agent_not_found', 'launch_failed', 'disabled',
] as const
export type AgentRemoteRejectCode = (typeof AGENT_REMOTE_REJECT_CODES)[number]

export type AgentRemoteStatus =
  | { kind: 'requested'; host: string; at: number | null }
  | { kind: 'rejected'; host: string; code: AgentRemoteRejectCode | 'unknown'; at: number | null }

/** A host's name: from the names this computer knows (its own, the paired ones), else its id, short. */
export function agentRemoteHostName(hostId: string | null | undefined, names: Readonly<Record<string, string>>): string {
  const id = String(hostId ?? '').trim()
  if (id && Object.prototype.hasOwnProperty.call(names, id) && names[id]) return names[id]
  return id ? id.slice(0, 6) : '?'
}

/**
 * What a block says of a request to run its task on another computer — while
 * the task waits in the queue only (`queued`: afterwards it is old news):
 * pending (`runOn`), or refused (`runRejected`, with `runRejectedBy`). A code
 * this version does not know reads 'unknown'.
 */
export function agentRemoteStatus(
  meta: Readonly<Record<string, string>> | null | undefined,
  queued: boolean,
  names: Readonly<Record<string, string>>,
): AgentRemoteStatus | null {
  if (!meta || !queued) return null
  const at = (value: string | undefined) => {
    const ms = Date.parse(value || '')
    return Number.isFinite(ms) ? ms : null
  }
  if (meta.runOn) return { kind: 'requested', host: agentRemoteHostName(meta.runOn, names), at: at(meta.runAt) }
  if (meta.runRejected) {
    const known = (AGENT_REMOTE_REJECT_CODES as readonly string[]).includes(meta.runRejected)
    return { kind: 'rejected', host: agentRemoteHostName(meta.runRejectedBy, names), code: known ? meta.runRejected as AgentRemoteRejectCode : 'unknown', at: at(meta.runRejectedAt) }
  }
  return null
}

/**
 * What a click on the chip of a task does once it has a request to another
 * computer (agentRemoteStatus, queued only): the report instead of taking it
 * out of the queue — the chip now says what became of the request, and the
 * report says it in full (and still offers to take it out of the queue).
 * Without one, the chip's own action (agentChipAction).
 */
export function agentRemoteChipAction<A extends string>(action: A, remote: AgentRemoteStatus | null): A | 'report' {
  return remote && action === 'unqueue' ? 'report' : action
}

/**
 * Does the task's unticked box open the report for its request? Only once a
 * computer refused it: then the box is drawn in the warning tone of a failed
 * task, like its chip, and both open the report with the reason. A pending
 * request keeps the plain queued box.
 */
export function agentRemoteBoxOpensReport(remote: AgentRemoteStatus | null, checked: boolean): boolean {
  return !checked && remote?.kind === 'rejected'
}
