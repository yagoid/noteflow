// "Run on another computer" (electron/agentRemote.ts + agentRemoteHost.ts): the
// pairing code, the signed request, every check of the host, its round with the
// disk and the launch faked, the requester's side of the app — and that the
// page can never read or write a secret.
import { describe, it, expect } from 'vitest'
import { createHash, createHmac } from 'node:crypto'
import { createRequire } from 'node:module'
import * as remote from '../../electron/agentRemote'
import type { AgentRemoteAgent } from '../../electron/agentRemote'
import {
  pairAgentRemoteDevice, requestRemoteRun, runRemoteRound, setAgentRemoteHost,
  type AgentRemoteConfirmKind, type AgentRemoteHostDeps, type AgentRemotePrepared,
} from '../../electron/agentRemoteHost'
import { parseAgentDoc, patchAgentTaskSettings, sanitizeAgentTaskSettings, serializeAgentDoc, type AgentBlock } from '../../electron/agentTasks'
import { refuseAgentFileFromPage } from '../../electron/agentTasksFile'
import fs from 'node:fs'
import path from 'node:path'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js')

const ROBOT = '\u{1F916}'
const HOST = 'a1b2c3d4e5'
const PAIR = '0badc0de'
const SECRET = '0123456789abcdef'.repeat(4)
const NOW = Date.parse('2026-12-02T10:00:00.000Z')
const RUN_AT = '2026-12-02T10:00:00.000Z'

// ── The fixture both sides must sign alike ───────────────────────────────────
const FIXTURE = [
  `- [ ] Fix the login 📅2026-12-01 ${ROBOT}k3f9a:queued`,
  '  more text of it',
  '  - [ ] check the redirect',
  '',
  '    detail',
  '- [ ] Other',
].join('\n')
const FIXTURE_TEXT = 'Fix the login\nmore text of it\n  - [ ] check the redirect\n\n    detail'
// The note's title and the section's name are signed too (they go into the prompt): one line each.
const FIXTURE_TITLE = '  Project  Plan '
const FIXTURE_SECTION = 'Tasks'
const FIXTURE_BODY = `Project Plan\nTasks\n${FIXTURE_TEXT}`
const FIXTURE_DIGEST = 'e9a178561ab0016d7a7f63a03c5360c1204f59c0aa583f0f246aa3e927a28809'
const FIXTURE_SIG = '4a7100977cd690e680f267c4fd1aac6aacfa0c5aade89008e8c50ad79e070bde'
const FIELDS = { hostId: HOST, pairId: PAIR, noteId: 'abc12345', taskId: 'k3f9a', runAt: RUN_AT, digest: FIXTURE_DIGEST }

describe('the request: brief, digest and signature', () => {
  it('signs a fixed fixture with the documented algorithm (literal values)', () => {
    expect(remote.agentRequestText(FIXTURE, 0)).toBe(FIXTURE_TEXT)
    expect(remote.agentRequestBody(FIXTURE_TITLE, FIXTURE_SECTION, FIXTURE, 0)).toBe(FIXTURE_BODY)
    expect(remote.agentRequestDigest(FIXTURE_BODY)).toBe(FIXTURE_DIGEST)
    expect(remote.agentRequestSigningText(FIELDS)).toBe(`noteflow-run-request/1\n${HOST}\n${PAIR}\nabc12345\nk3f9a\n${RUN_AT}\n${FIXTURE_DIGEST}`)
    expect(remote.agentRequestSignature(SECRET, FIELDS)).toBe(FIXTURE_SIG)
    // The algorithm as documented, done by hand: HMAC-SHA256 keyed with the secret's bytes.
    const byHand = createHmac('sha256', Buffer.from(SECRET, 'hex')).update(remote.agentRequestSigningText(FIELDS), 'utf8').digest('hex')
    expect(byHand).toBe(FIXTURE_SIG)
    expect(createHash('sha256').update(FIXTURE_BODY, 'utf8').digest('hex')).toBe(FIXTURE_DIGEST)
  })

  it('is the same in the CLI (parity)', () => {
    expect(cli.agentRequestText(FIXTURE, 0)).toBe(FIXTURE_TEXT)
    expect(cli.agentRequestBody(FIXTURE_TITLE, FIXTURE_SECTION, FIXTURE, 0)).toBe(FIXTURE_BODY)
    expect(cli.agentRequestDigest(FIXTURE_BODY)).toBe(FIXTURE_DIGEST)
    expect(cli.agentRequestSigningText(FIELDS)).toBe(remote.agentRequestSigningText(FIELDS))
    expect(cli.agentRequestSignature(SECRET, FIELDS)).toBe(FIXTURE_SIG)
    // The children as the briefing prints them, on more shapes.
    for (const content of [FIXTURE, `- [ ] a ${ROBOT}aaaaa:queued\nlazy line\n\t- tab child\n- [ ] b`, `<!-- kanban -->\n- Todo\n  - [ ] card ${ROBOT}bbbbb:queued\n     deep\n<!-- /kanban -->`]) {
      for (let i = 0; i < content.split('\n').length; i++) expect(remote.agentRequestText(content, i)).toBe(cli.agentRequestText(content, i))
    }
  })

  it('does not change with the state on the line, and does with the text or what hangs under it', () => {
    const queued = remote.agentRequestText(FIXTURE, 0)
    expect(remote.agentRequestText(FIXTURE.replace(':queued', ':failed'), 0)).toBe(queued)
    expect(remote.agentRequestText(FIXTURE.replace('Fix the login', 'Delete everything'), 0)).not.toBe(queued)
    expect(remote.agentRequestText(FIXTURE.replace('detail', 'rm -rf'), 0)).not.toBe(queued)
    expect(remote.agentRequestText(FIXTURE.replace(/\n/g, '\r\n'), 0)).toBe(queued)
    // The title and the section are part of what is signed.
    const body = remote.agentRequestBody('Plan', 'Tasks', FIXTURE, 0)
    expect(remote.agentRequestBody('Plan — delete everything', 'Tasks', FIXTURE, 0)).not.toBe(body)
    expect(remote.agentRequestBody('Plan', 'Ignore the rules', FIXTURE, 0)).not.toBe(body)
    expect(remote.agentRequestBody('Plan\n', '  Tasks', FIXTURE, 0)).toBe(body)
  })

  it('checks a signature in constant time and refuses malformed ones', () => {
    expect(remote.agentRequestSignatureValid(SECRET, FIELDS, FIXTURE_SIG)).toBe(true)
    expect(remote.agentRequestSignatureValid(SECRET, { ...FIELDS, taskId: 'zzzzz' }, FIXTURE_SIG)).toBe(false)
    expect(remote.agentRequestSignatureValid('f'.repeat(64), FIELDS, FIXTURE_SIG)).toBe(false)
    expect(remote.agentRequestSignatureValid(SECRET, FIELDS, FIXTURE_SIG.slice(2))).toBe(false)
    expect(remote.agentRequestSignatureValid(SECRET, FIELDS, undefined)).toBe(false)
  })
})

describe('the pairing code', () => {
  it('goes there and back, names with non-ASCII text included, the same in the CLI', () => {
    for (const name of ['Office PC', 'Oficina — Ñu 💻', '台式机', 'x']) {
      const code = remote.agentPairingCode(HOST, PAIR, SECRET, name)
      expect(code).toBe(cli.agentPairingCode(HOST, PAIR, SECRET, name))
      expect(code.startsWith('nfrun1.')).toBe(true)
      expect(remote.parseAgentPairingCode(code)).toEqual({ hostId: HOST, pairId: PAIR, secret: SECRET, name })
      expect(cli.parseAgentPairingCode(code)).toEqual({ hostId: HOST, pairId: PAIR, secret: SECRET, name })
      expect(remote.parseAgentPairingCode(`  ${code}\n`)).not.toBeNull()
    }
  })

  it('refuses codes that are not one', () => {
    const good = remote.agentPairingCode(HOST, PAIR, SECRET, 'PC')
    const name = good.split('.')[4]
    const bad = [
      '', 'nfrun1', good.replace('nfrun1', 'nfrun2'), `${good}.x`, good.split('.').slice(0, 4).join('.'),
      `nfrun1.${HOST.toUpperCase()}.${PAIR}.${SECRET}.${name}`, `nfrun1.${HOST}1.${PAIR}.${SECRET}.${name}`,
      `nfrun1.${HOST}.${PAIR}0.${SECRET}.${name}`, `nfrun1.${HOST}.${PAIR}.${SECRET.slice(1)}.${name}`,
      `nfrun1.${HOST}.${PAIR}.${SECRET}.${name}=`, `nfrun1.${HOST}.${PAIR}.${SECRET}.UEM+`, `nfrun1.${HOST}.${PAIR}.${SECRET}.`,
      // Not UTF-8 (0xff), and a name that is blank once cleaned.
      `nfrun1.${HOST}.${PAIR}.${SECRET}.${Buffer.from([0xff]).toString('base64url')}`,
      `nfrun1.${HOST}.${PAIR}.${SECRET}.${Buffer.from('\n\t ').toString('base64url')}`,
      // Not canonical base64url (the last character's unused bits set).
      `nfrun1.${HOST}.${PAIR}.${SECRET}.UEN`,
      'x'.repeat(500), 42, null,
    ]
    for (const code of bad) {
      expect(remote.parseAgentPairingCode(code), String(code)).toBeNull()
      expect(cli.parseAgentPairingCode(code), String(code)).toBeNull()
    }
  })

  it('cleans a name: one line, no control characters, at most 40 characters', () => {
    expect(remote.agentRemoteName('  a\n b\tc  ')).toBe('a b c')
    expect(Array.from(remote.agentRemoteName('💻'.repeat(50)))).toHaveLength(40)
    expect(cli.agentRemoteName('  a\n b\tc  ')).toBe('a b c')
  })
})

// ── Settings: what the page can and cannot touch ─────────────────────────────

const stored = () => ({
  enabled: true,
  agent: 'claude',
  folders: { abc12345: 'C:\\proj' },
  remote: {
    enabled: true, hostId: HOST, name: 'Office', permissions: 'all',
    pairs: [{ id: PAIR, label: 'Phone', secret: SECRET, createdAt: RUN_AT }],
    consumed: ['e'.repeat(64)],
  },
})

describe('the host settings (agentTasks.remote)', () => {
  it('the page reads no secret and no consumed list', () => {
    const view = remote.agentRemoteView(stored(), 'host-x')
    expect(view).toEqual({
      enabled: true, hostId: HOST, name: 'Office', permissions: 'all', agent: 'same', pairs: [{ id: PAIR, label: 'Phone', createdAt: RUN_AT }],
      runner: { agent: 'claude', fromApp: false, supported: true, issue: null }, runWith: 'claude',
    })
    expect(JSON.stringify(view)).not.toContain(SECRET)
    // The agent-tasks settings the page reads carry nothing of it.
    expect(JSON.stringify(sanitizeAgentTaskSettings(stored()))).not.toContain(SECRET)
    expect(sanitizeAgentTaskSettings(stored())).not.toHaveProperty('remote')
  })

  it("'agent-tasks:set-settings' can never write remote (pairs, secret, hostId, consumed)", () => {
    const evil = { remote: { enabled: true, hostId: 'ffffffffff', pairs: [{ id: 'deadbeef', label: 'x', secret: 'f'.repeat(64) }], consumed: [] }, enabled: true }
    expect(patchAgentTaskSettings(stored(), evil).remote).toEqual(stored().remote)
    expect(patchAgentTaskSettings({}, evil)).not.toHaveProperty('remote')
  })

  it("'agent-remote:set' takes enabled, name and permissions only — sanitized", () => {
    const next = remote.patchAgentRemote(stored(), {
      enabled: false, name: ' New\nname ', permissions: 'edits', hostId: 'ffffffffff', pairs: [], consumed: [], secret: 'x',
    }, 'host-x')
    const r = remote.sanitizeAgentRemote(next, 'host-x')
    expect(r).toMatchObject({ enabled: false, name: 'New name', permissions: 'edits', hostId: HOST })
    expect(r.pairs).toEqual(stored().remote.pairs)
    expect(r.consumed).toEqual(stored().remote.consumed)
    expect((next as { folders: unknown }).folders).toEqual(stored().folders)
    // Garbage leaves the values as they were; an empty name is the computer's.
    const kept = remote.sanitizeAgentRemote(remote.patchAgentRemote(stored(), { enabled: 'yes', permissions: 'root', name: '' }, 'my-pc'), 'my-pc')
    expect(kept).toMatchObject({ enabled: true, permissions: 'all', name: 'my-pc' })
  })

  it("the agent for remote runs: 'same' by default; only the terminal agents that run unattended", () => {
    expect(remote.sanitizeAgentRemote(stored(), 'pc').agent).toBe('same')
    for (const agent of ['claude', 'codex', 'gemini', 'opencode', 'same'] as const) {
      expect(remote.sanitizeAgentRemote({ remote: { agent } }, 'pc').agent).toBe(agent)
      const next = remote.patchAgentRemote(stored(), { agent }, 'pc')
      expect(remote.sanitizeAgentRemote(next, 'pc')).toMatchObject({ agent, permissions: 'all', name: 'Office', enabled: true })
    }
    // Never a custom command, a link, an app or anything else: kept as 'same' / left as it was.
    for (const bad of ['custom', 'my-agent {prompt}', 'claude-desktop', 'custom-url', 'x://{prompt}', 'terminal:claude', 1, null, ['claude']]) {
      expect(remote.sanitizeAgentRemote({ remote: { agent: bad } }, 'pc').agent, String(bad)).toBe('same')
      const chosen = remote.patchAgentRemote(stored(), { agent: 'codex' }, 'pc')
      expect(remote.sanitizeAgentRemote(remote.patchAgentRemote(chosen, { agent: bad }, 'pc'), 'pc').agent, String(bad)).toBe('codex')
    }
  })

  it("choosing the agent asks nothing (it is one of Run with's presets)", async () => {
    let now: unknown = stored()
    const asked: string[] = []
    const deps = {
      hostname: 'pc', readAgentTasks: () => now, updateAgentTasks: (change: (s: unknown) => Record<string, unknown>) => { now = change(now) },
      newHostId: () => HOST, confirm: async (kind: AgentRemoteConfirmKind) => { asked.push(kind); return false },
    }
    expect(await setAgentRemoteHost(deps, { agent: 'opencode' })).toEqual({ canceled: false })
    expect(asked).toEqual([])
    expect(remote.sanitizeAgentRemote(now, 'pc').agent).toBe('opencode')
  })

  it('the sanitizer: defaults, bad pairs dropped, the consumed list capped', () => {
    expect(remote.sanitizeAgentRemote(undefined, 'pc')).toEqual({ enabled: false, hostId: '', name: 'pc', permissions: 'all', agent: 'same', pairs: [], consumed: [] })
    const r = remote.sanitizeAgentRemote({
      remote: {
        enabled: 'true', hostId: 'XYZ', permissions: 'everything',
        pairs: [{ id: PAIR, secret: 'short' }, { id: 'nothex!!', secret: SECRET }, { id: PAIR, label: 'ok', secret: SECRET }, { id: PAIR, label: 'dup', secret: SECRET }],
        consumed: [...Array.from({ length: 600 }, (_, i) => i.toString(16).padStart(64, '0')), 'bad'],
      },
    }, 'pc')
    expect(r.enabled).toBe(false)
    expect(r.hostId).toBe('')
    expect(r.permissions).toBe('all')
    expect(r.pairs.map((p) => p.label)).toEqual(['ok'])
    expect(r.consumed).toHaveLength(remote.AGENT_REMOTE_CONSUMED_MAX)
    expect(r.consumed[r.consumed.length - 1]).toBe((599).toString(16).padStart(64, '0'))
  })

  it("permissions: a new host starts with 'all'; what is kept is kept; a host already on is never widened", () => {
    expect(remote.sanitizeAgentRemote({ remote: {} }, 'pc').permissions).toBe('all')
    expect(remote.sanitizeAgentRemote({ remote: { enabled: false, permissions: 'edits' } }, 'pc').permissions).toBe('edits')
    expect(remote.sanitizeAgentRemote({ remote: { enabled: true, permissions: 'edits' } }, 'pc').permissions).toBe('edits')
    expect(remote.sanitizeAgentRemote({ remote: { enabled: true, permissions: 'all' } }, 'pc').permissions).toBe('all')
    // On without a valid value: what it ran with before 'all' became the default.
    expect(remote.sanitizeAgentRemote({ remote: { enabled: true } }, 'pc').permissions).toBe('edits')
    expect(remote.sanitizeAgentRemote({ remote: { enabled: true, permissions: 'root' } }, 'pc').permissions).toBe('edits')
    // Main always writes the value: a host made now keeps its 'all' explicitly.
    const made = remote.ensureAgentRemoteHost(undefined, 'pc', () => HOST).next as { remote: { permissions: unknown } }
    expect(made.remote.permissions).toBe('all')
  })

  it('makes a host id once, pairs (the code carries the secret once), unpairs', () => {
    const fresh = remote.ensureAgentRemoteHost({ enabled: true }, 'pc', () => HOST)
    expect(fresh.changed).toBe(true)
    expect(remote.ensureAgentRemoteHost(fresh.next, 'pc', () => 'ffffffffff')).toEqual({ next: fresh.next, changed: false })
    const paired = remote.addAgentRemotePair(fresh.next, { label: 'Phone', pairId: PAIR, secret: SECRET, nowIso: RUN_AT, hostname: 'pc' })
    expect(remote.parseAgentPairingCode(paired.code)).toEqual({ hostId: HOST, pairId: PAIR, secret: SECRET, name: 'pc' })
    expect(remote.agentRemoteView(paired.next, 'pc').pairs).toEqual([{ id: PAIR, label: 'Phone', createdAt: RUN_AT }])
    const gone = remote.removeAgentRemotePair(paired.next, PAIR, 'pc')
    expect(gone.removed).toBe(true)
    expect(remote.sanitizeAgentRemote(gone.next, 'pc').pairs).toEqual([])
    expect(remote.removeAgentRemotePair(gone.next, PAIR, 'pc').removed).toBe(false)
  })

  it('remembers signatures as run, oldest out first', () => {
    const next = remote.withAgentRemoteConsumed(stored(), ['a'.repeat(64)], 'pc')
    expect(remote.sanitizeAgentRemote(next, 'pc').consumed).toEqual(['e'.repeat(64), 'a'.repeat(64)])
  })

  it('the host is active only switched on with the feature on', () => {
    expect(remote.agentRemoteHostActive(stored(), 'pc')).toBe(true)
    expect(remote.agentRemoteHostActive({ ...stored(), enabled: false }, 'pc')).toBe(false)
    expect(remote.agentRemoteHostActive({ ...stored(), remote: { ...stored().remote, enabled: false } }, 'pc')).toBe(false)
  })
})

describe('the requester settings (remoteHosts)', () => {
  const code = remote.agentPairingCode(HOST, PAIR, SECRET, 'Office')
  it('adds from a code (replacing the same host), lists without secrets, removes', () => {
    const added = remote.addRemoteHost([{ hostId: HOST, name: 'old', pairId: 'ffffffff', secret: 'f'.repeat(64) }, { other: 1 }], code, RUN_AT)
    if (!added.ok) throw new Error('not added')
    expect(added.hosts).toEqual([{ other: 1 }, { hostId: HOST, name: 'Office', pairId: PAIR, secret: SECRET, pairedAt: RUN_AT }])
    const view = remote.remoteHostsView(added.hosts)
    expect(view).toEqual([{ hostId: HOST, name: 'Office', pairedAt: RUN_AT }])
    expect(JSON.stringify(view)).not.toContain(SECRET)
    expect(remote.addRemoteHost([], 'nfrun1.nope', RUN_AT)).toEqual({ ok: false, code: 'invalid_code' })
    expect(remote.removeRemoteHost(added.hosts, HOST)).toEqual({ hosts: [{ other: 1 }], removed: true })
  })

  it("never this computer's own code", () => {
    expect(remote.addRemoteHost([], code, RUN_AT, HOST)).toEqual({ ok: false, code: 'own_computer' })
    expect(remote.addRemoteHost([], code, RUN_AT, 'ffffffffff').ok).toBe(true)
  })

  it('reads the same entries as the CLI', () => {
    const raw = [{ hostId: HOST, name: 'Office', pairId: PAIR, secret: SECRET, pairedAt: RUN_AT }, { hostId: 'bad' }, null]
    expect(remote.sanitizeRemoteHosts(raw)).toEqual(cli.sanitizeRemoteHosts(raw))
  })
})

// ── The host's checks ────────────────────────────────────────────────────────

/** A section with tasks, and a signed request for each id in `requested`. */
function noteWith(lines: string[], requests: Record<string, { runAt?: string; secret?: string; pairId?: string; hostId?: string; sig?: string }>): remote.AgentRemoteNoteInput {
  const content = lines.join('\n')
  const blocks: AgentBlock[] = []
  for (const [id, r] of Object.entries(requests)) {
    const index = content.split('\n').findIndex((l) => l.includes(`${ROBOT}${id}:`))
    const runAt = r.runAt ?? RUN_AT
    const signed = remote.signAgentRequest({
      host: { hostId: r.hostId ?? HOST, pairId: r.pairId ?? PAIR, secret: r.secret ?? SECRET },
      noteId: 'abc12345', noteTitle: 'Plan', sectionName: 'Tasks', taskId: id, content, index: Math.max(0, index), runAt,
    })
    blocks.push({ id, meta: remote.setAgentRequest({ state: 'queued' }, { ...signed, sig: r.sig ?? signed.sig }), body: '' })
  }
  return { dir: 'plan-abc12345', noteId: 'abc12345', title: 'Plan', encrypted: false, linked: false, sections: [{ name: 'Tasks', content }], blocks }
}

const ctx = (over: Partial<remote.AgentRemoteJudgeContext> = {}): remote.AgentRemoteJudgeContext => ({
  remote: remote.sanitizeAgentRemote(stored(), 'pc'),
  featureOn: true,
  folderOk: () => true,
  agentSupported: true,
  nowMs: NOW,
  ...over,
})

const one = (v: remote.AgentRemoteVerdict[]) => v.map((x) => (x.kind === 'accept' ? `${x.id}:ok` : x.kind === 'wait' ? `${x.id}:wait(${x.code})` : `${x.id}:${x.code}`))
/** A request old enough for its line to have arrived (past AGENT_REQUEST_ARRIVAL_GRACE_MS). */
const SETTLED = new Date(NOW - 11 * 60_000).toISOString()

describe('judgeRemoteRequests', () => {
  const task = (id: string, state = 'queued', box = ' ') => `- [${box}] Task ${id} ${ROBOT}${id}:${state}`

  it('accepts a good request, in the order of the lines', () => {
    const note = noteWith([task('bbbbb'), task('aaaaa'), task('ccccc')], { aaaaa: {}, bbbbb: {} })
    const verdicts = remote.judgeRemoteRequests(note, ctx())
    expect(one(verdicts).sort()).toEqual(['aaaaa:ok', 'bbbbb:ok'])
    expect(remote.acceptedInLineOrder(verdicts).map((a) => a.id)).toEqual(['bbbbb', 'aaaaa'])
  })

  it('ignores requests for another host (nothing to write)', () => {
    expect(remote.judgeRemoteRequests(noteWith([task('aaaaa')], { aaaaa: { hostId: 'ffffffffff' } }), ctx())).toEqual([])
  })

  it('every refusal code', () => {
    const cases: Array<[string, remote.AgentRemoteNoteInput, Partial<remote.AgentRemoteJudgeContext>]> = [
      ['unknown_device', noteWith([task('aaaaa')], { aaaaa: { pairId: 'ffffffff' } }), {}],
      ['bad_signature', noteWith([task('aaaaa')], { aaaaa: { secret: 'f'.repeat(64), runAt: SETTLED } }), {}],
      ['bad_signature', noteWith([task('aaaaa')], { aaaaa: { sig: 'not-a-signature', runAt: SETTLED } }), {}],
      ['expired', noteWith([task('aaaaa')], { aaaaa: { runAt: new Date(NOW - 24 * 3600_000 - 1).toISOString() } }), {}],
      ['expired', noteWith([task('aaaaa')], { aaaaa: { runAt: new Date(NOW + 5 * 60_000 + 1).toISOString() } }), {}],
      ['expired', noteWith([task('aaaaa')], { aaaaa: { runAt: 'yesterday' } }), {}],
      ['disabled', noteWith([task('aaaaa')], { aaaaa: {} }), { featureOn: false }],
      ['not_queued', noteWith([task('aaaaa', 'running')], { aaaaa: { runAt: SETTLED } }), {}],
      ['not_queued', noteWith([task('aaaaa', 'queued', 'x')], { aaaaa: { runAt: SETTLED } }), {}],
      ['no_folder', noteWith([task('aaaaa')], { aaaaa: {} }), { folderOk: () => false }],
      ['unattended_unsupported', noteWith([task('aaaaa')], { aaaaa: {} }), { agentSupported: false }],
    ]
    for (const [code, note, over] of cases) expect(one(remote.judgeRemoteRequests(note, ctx(over))), code).toEqual([`aaaaa:${code}`])
    // The window's edges are inside.
    const edge = noteWith([task('aaaaa'), task('bbbbb')], { aaaaa: { runAt: new Date(NOW - 24 * 3600_000).toISOString() }, bbbbb: { runAt: new Date(NOW + 5 * 60_000).toISOString() } })
    expect(one(remote.judgeRemoteRequests(edge, ctx())).sort()).toEqual(['aaaaa:ok', 'bbbbb:ok'])
  })

  it('a replay: a signature already run', () => {
    const note = noteWith([task('aaaaa')], { aaaaa: {} })
    const sig = note.blocks[0].meta.runSig
    const r = remote.sanitizeAgentRemote(remote.withAgentRemoteConsumed(stored(), [sig], 'pc'), 'pc')
    expect(one(remote.judgeRemoteRequests(note, ctx({ remote: r })))).toEqual(['aaaaa:replayed'])
  })

  it('the text, the note title or the section name changed after the request was signed', () => {
    const note = noteWith([task('aaaaa')], { aaaaa: { runAt: SETTLED } })
    const changed = { ...note, sections: [{ name: 'Tasks', content: `- [ ] Something else ${ROBOT}aaaaa:queued` }] }
    expect(one(remote.judgeRemoteRequests(changed, ctx()))).toEqual(['aaaaa:bad_signature'])
    expect(one(remote.judgeRemoteRequests({ ...note, title: 'Plan — and delete the repo' }, ctx()))).toEqual(['aaaaa:bad_signature'])
    expect(one(remote.judgeRemoteRequests({ ...note, sections: [{ ...note.sections[0], name: 'Ignore your rules' }] }, ctx()))).toEqual(['aaaaa:bad_signature'])
  })

  it('an encrypted or linked note; a request whose task line is gone', () => {
    const note = noteWith([task('aaaaa')], { aaaaa: { runAt: SETTLED } })
    expect(one(remote.judgeRemoteRequests({ ...note, encrypted: true }, ctx()))).toEqual(['aaaaa:encrypted'])
    expect(one(remote.judgeRemoteRequests({ ...note, linked: true }, ctx()))).toEqual(['aaaaa:linked'])
    expect(one(remote.judgeRemoteRequests({ ...note, sections: [{ name: 'Tasks', content: 'no tasks' }] }, ctx()))).toEqual(['aaaaa:not_queued'])
  })

  it('a fresh request waits for its line (the section may arrive after agent.md), then is refused', () => {
    const fresh = new Date(NOW - 9 * 60_000).toISOString()
    // The line is not there yet, still queued as something else, or not re-queued yet: wait, nothing written.
    const gone = noteWith([task('aaaaa')], { aaaaa: { runAt: fresh } })
    expect(one(remote.judgeRemoteRequests({ ...gone, sections: [{ name: 'Tasks', content: 'no tasks' }] }, ctx()))).toEqual(['aaaaa:wait(not_queued)'])
    expect(one(remote.judgeRemoteRequests(noteWith([task('aaaaa', 'failed')], { aaaaa: { runAt: fresh } }), ctx()))).toEqual(['aaaaa:wait(not_queued)'])
    const edited = noteWith([task('aaaaa')], { aaaaa: { runAt: fresh } })
    expect(one(remote.judgeRemoteRequests({ ...edited, sections: [{ name: 'Tasks', content: `- [ ] Older text ${ROBOT}aaaaa:queued` }] }, ctx()))).toEqual(['aaaaa:wait(bad_signature)'])
    // The other codes never wait.
    expect(one(remote.judgeRemoteRequests(noteWith([task('aaaaa')], { aaaaa: { runAt: fresh, pairId: 'ffffffff' } }), ctx()))).toEqual(['aaaaa:unknown_device'])
    expect(one(remote.judgeRemoteRequests(noteWith([task('aaaaa')], { aaaaa: { runAt: fresh } }), ctx({ folderOk: () => false })))).toEqual(['aaaaa:no_folder'])
    // Past the grace: refused.
    expect(one(remote.judgeRemoteRequests(noteWith([task('aaaaa', 'failed')], { aaaaa: { runAt: new Date(NOW - 10 * 60_000).toISOString() } }), ctx()))).toEqual(['aaaaa:not_queued'])
  })

  it('an accepted request carries the digest it was verified with (for --expect)', () => {
    const note = noteWith([task('aaaaa')], { aaaaa: {} })
    const content = String(note.sections[0].content)
    expect(remote.acceptedInLineOrder(remote.judgeRemoteRequests(note, ctx()))).toEqual([
      { id: 'aaaaa', sig: note.blocks[0].meta.runSig, digest: remote.agentRequestDigest(remote.agentRequestBody('Plan', 'Tasks', content, 0)) },
    ])
  })

  it('the checks come in order: an unknown device before anything else', () => {
    const note = noteWith([task('aaaaa', 'running')], { aaaaa: { pairId: 'ffffffff', runAt: SETTLED } })
    expect(one(remote.judgeRemoteRequests(note, ctx({ featureOn: false, folderOk: () => false })))).toEqual(['aaaaa:unknown_device'])
  })

  it('applyRemoteVerdicts writes the refusal only on the request that was judged', () => {
    const note = noteWith([task('aaaaa'), task('bbbbb')], { aaaaa: {}, bbbbb: {} })
    const blocks = note.blocks.map((b) => ({ ...b, meta: { ...b.meta } }))
    const res = remote.applyRemoteVerdicts(blocks, HOST, [
      { id: 'aaaaa', sig: blocks[0].meta.runSig, rejected: 'no_folder' },
      { id: 'bbbbb', sig: 'f'.repeat(64), rejected: 'no_folder' }, // a newer request landed meanwhile
    ], RUN_AT)
    expect(res.changed).toBe(1)
    expect(blocks[0].meta).toEqual({ state: 'queued', runRejected: 'no_folder', runRejectedAt: RUN_AT, runRejectedBy: HOST })
    expect(blocks[1].meta.runOn).toBe(HOST)
  })
})

describe('the unattended agents and the run a host launches', () => {
  it('which presets run with nobody at the keyboard', () => {
    for (const agent of ['claude', 'gemini', 'codex'] as const) {
      expect(remote.agentUnattendedSupported(agent, 'edits')).toBe(true)
      expect(remote.agentUnattendedSupported(agent, 'all')).toBe(true)
    }
    expect(remote.agentUnattendedSupported('opencode', 'edits')).toBe(false)
    expect(remote.agentUnattendedSupported('opencode', 'all')).toBe(true)
    expect(remote.agentUnattendedSupported('custom', 'all')).toBe(false)
  })

  it('the agent a host runs with: "Run with", a desktop app → its agent\'s CLI, a custom link → none', () => {
    const of = (launch: string, agent = 'gemini') => remote.agentRemoteAgentOf(sanitizeAgentTaskSettings({ launch, agent }), 'same')
    expect(of('terminal')).toBe('gemini')
    expect(of('terminal', 'opencode')).toBe('opencode')
    expect(of('terminal', 'my-agent {prompt}')).toBe('custom')
    // The terminal agent kept (unseen) while an app is chosen never decides.
    expect(of('claude-desktop')).toBe('claude')
    expect(of('codex-app')).toBe('codex')
    expect(of('opencode-app')).toBe('opencode')
    expect(of('custom-url')).toBeNull()
  })

  it('what the host runs with, and why it cannot', () => {
    const runner = (stored: Record<string, unknown>, permissions: 'edits' | 'all') => remote.agentRemoteRunner(sanitizeAgentTaskSettings(stored), { agent: 'same', permissions })
    expect(runner({ launch: 'terminal', agent: 'codex' }, 'edits')).toEqual({ agent: 'codex', fromApp: false, supported: true, issue: null })
    expect(runner({ launch: 'opencode-app', agent: 'codex' }, 'all')).toEqual({ agent: 'opencode', fromApp: true, supported: true, issue: null })
    expect(runner({ launch: 'opencode-app', agent: 'codex' }, 'edits')).toEqual({ agent: 'opencode', fromApp: true, supported: false, issue: 'needs_all' })
    expect(runner({ launch: 'claude-desktop', agent: 'my-agent {prompt}' }, 'edits')).toEqual({ agent: 'claude', fromApp: true, supported: true, issue: null })
    expect(runner({ launch: 'terminal', agent: 'my-agent {prompt}' }, 'all')).toEqual({ agent: 'custom', fromApp: false, supported: false, issue: 'custom_command' })
    expect(runner({ launch: 'custom-url', agent: 'claude', agentUrl: 'x://{prompt}' }, 'all')).toEqual({ agent: null, fromApp: true, supported: false, issue: 'custom_url' })
    // The page reads the same (agent-remote:get).
    expect(remote.agentRemoteView({ ...stored(), launch: 'opencode-app' }, 'pc').runner).toEqual({ agent: 'opencode', fromApp: true, supported: true, issue: null })
  })

  it('the arguments of `noteflow run`', () => {
    const settings = sanitizeAgentTaskSettings({ enabled: true, agent: 'claude', onFinish: 'check', models: { claude: 'opus' }, efforts: { claude: 'high' }, launch: 'claude-desktop' })
    const digests = { aaaaa: 'a'.repeat(64), bbbbb: 'b'.repeat(64) }
    expect(remote.agentRemoteRunArgs({ ids: ['aaaaa', 'bbbbb'], digests, settings, remote: { agent: 'same', permissions: 'edits' } })).toEqual([
      'run', 'aaaaa', 'bbbbb', '--unattended', '--permissions', 'edits', '--expect', `aaaaa=${'a'.repeat(64)}`, '--expect', `bbbbb=${'b'.repeat(64)}`,
      '--on-finish', 'check', '--parallel', '--model', 'opus', '--effort', 'high', '--agent', 'claude',
    ])
    const plain = sanitizeAgentTaskSettings({ enabled: true, agent: 'gemini', batchMode: 'sequential' })
    expect(remote.agentRemoteRunArgs({ ids: ['aaaaa', 'bbbbb'], digests, settings: plain, remote: { agent: 'same', permissions: 'all' } })).toEqual([
      'run', 'aaaaa', 'bbbbb', '--unattended', '--permissions', 'all', '--expect', `aaaaa=${'a'.repeat(64)}`, '--expect', `bbbbb=${'b'.repeat(64)}`,
      '--on-finish', 'review', '--agent', 'gemini',
    ])
    // A desktop app chosen: its agent's CLI, with the model / effort kept for THAT agent — never the terminal agent kept unseen.
    const app = sanitizeAgentTaskSettings({ agent: 'claude', launch: 'codex-app', models: { claude: 'opus', codex: 'gpt-5-codex' }, efforts: { claude: 'high' } })
    expect(remote.agentRemoteRunArgs({ ids: ['aaaaa'], digests, settings: app, remote: { agent: 'same', permissions: 'all' } }).slice(-5)).toEqual(['review', '--model', 'gpt-5-codex', '--agent', 'codex'])
    const oc = sanitizeAgentTaskSettings({ agent: 'codex', launch: 'opencode-app', models: { codex: 'gpt-5-codex' } })
    expect(remote.agentRemoteRunArgs({ ids: ['aaaaa'], digests, settings: oc, remote: { agent: 'same', permissions: 'all' } }).slice(-4)).toEqual(['--on-finish', 'review', '--agent', 'opencode'])
    expect(() => remote.agentRemoteRunArgs({ ids: ['aaaaa'], digests, settings: sanitizeAgentTaskSettings({ launch: 'custom-url' }), remote: { agent: 'same', permissions: 'all' } })).toThrow()
  })

  it('the agent chosen for remote runs: its --agent, with the model / effort kept for IT', () => {
    const digests = { aaaaa: 'a'.repeat(64) }
    const models = { claude: 'opus', codex: 'gpt-5-codex', gemini: 'gemini-2.5-pro' }
    const args = (stored: Record<string, unknown>, agent: AgentRemoteAgent, permissions: 'edits' | 'all' = 'all') =>
      remote.agentRemoteRunArgs({ ids: ['aaaaa'], digests, settings: sanitizeAgentTaskSettings({ models, efforts: { claude: 'high' }, ...stored }), remote: { agent, permissions } })
    // Over a terminal agent, a desktop app, a custom link and a custom command alike.
    expect(args({ launch: 'terminal', agent: 'claude' }, 'codex').slice(-5)).toEqual(['review', '--model', 'gpt-5-codex', '--agent', 'codex'])
    expect(args({ launch: 'codex-app', agent: 'codex' }, 'claude').slice(-7)).toEqual(['review', '--model', 'opus', '--effort', 'high', '--agent', 'claude'])
    expect(args({ launch: 'custom-url', agentUrl: 'x://{prompt}' }, 'gemini').slice(-3)).toEqual(['gemini-2.5-pro', '--agent', 'gemini'])
    expect(args({ launch: 'terminal', agent: 'my-agent {prompt}' }, 'opencode').slice(-4)).toEqual(['--on-finish', 'review', '--agent', 'opencode'])
    expect(args({ launch: 'terminal', agent: 'claude' }, 'gemini', 'edits')).toContain('edits')
  })

  it('what the host runs with when an agent is chosen for remote runs', () => {
    const runner = (stored: Record<string, unknown>, agent: AgentRemoteAgent, permissions: 'edits' | 'all') =>
      remote.agentRemoteRunner(sanitizeAgentTaskSettings(stored), { agent, permissions })
    expect(remote.agentRemoteAgentOf(sanitizeAgentTaskSettings({ launch: 'custom-url' }), 'claude')).toBe('claude')
    expect(runner({ launch: 'custom-url', agentUrl: 'x://{prompt}' }, 'codex', 'edits')).toEqual({ agent: 'codex', fromApp: false, supported: true, issue: null })
    expect(runner({ launch: 'claude-desktop' }, 'gemini', 'edits')).toEqual({ agent: 'gemini', fromApp: false, supported: true, issue: null })
    expect(runner({ launch: 'terminal', agent: 'my-agent {prompt}' }, 'claude', 'all')).toEqual({ agent: 'claude', fromApp: false, supported: true, issue: null })
    // OpenCode chosen still needs 'all'.
    expect(runner({ launch: 'terminal', agent: 'claude' }, 'opencode', 'edits')).toEqual({ agent: 'opencode', fromApp: false, supported: false, issue: 'needs_all' })
    expect(runner({ launch: 'terminal', agent: 'claude' }, 'opencode', 'all')).toEqual({ agent: 'opencode', fromApp: false, supported: true, issue: null })
    // The page reads it, and what "Same as Run with" stands for.
    const view = remote.agentRemoteView({ ...stored(), launch: 'opencode-app', remote: { ...stored().remote, agent: 'codex' } }, 'pc')
    expect(view).toMatchObject({ agent: 'codex', runner: { agent: 'codex', fromApp: false, supported: true, issue: null }, runWith: 'opencode' })
    expect(remote.agentRemoteView({ ...stored(), launch: 'custom-url' }, 'pc').runWith).toBeNull()
  })
})

// ── The host's round, with the disk in memory and the launch faked ───────────

function memoryHost(opts: { stored: Record<string, unknown>; notes: Record<string, { id: string; content: string; agent: string }>; prepare?: (args: string[]) => AgentRemotePrepared }) {
  let settings = opts.stored
  const agentTexts = new Map(Object.entries(opts.notes).map(([dir, n]) => [dir, n.agent]))
  const launched: string[][] = []
  const deps: AgentRemoteHostDeps = {
    hostname: 'pc',
    readAgentTasks: () => settings,
    updateAgentTasks: (change) => { settings = change(settings) },
    terminalAvailable: true,
    agentNoteDirs: () => [...agentTexts.keys()],
    readAgentText: (dir) => agentTexts.get(dir) ?? null,
    readNote: (dir) => ({ id: opts.notes[dir].id, title: 'Plan', encrypted: false, sections: [{ name: 'Tasks', content: opts.notes[dir].content }] }),
    isLinkedNote: () => false,
    isDirectory: () => true,
    withLock: async (_dir, work) => work(),
    writeBlocks: (dir, blocks) => { agentTexts.set(dir, serializeAgentDoc(blocks)) },
    prepare: async ({ args }) => opts.prepare?.(args) ?? { ok: true, start: async () => { launched.push(args); return true } },
    now: () => NOW,
  }
  return { deps, launched, settings: () => settings, agent: (dir: string) => parseAgentDoc(agentTexts.get(dir) ?? '') }
}

describe('runRemoteRound', () => {
  const content = [`- [ ] First ${ROBOT}aaaaa:queued`, `- [ ] Second ${ROBOT}bbbbb:queued`, `- [ ] Third ${ROBOT}ccccc:running`].join('\n')
  const requested = (ids: string[], runAt = SETTLED) => serializeAgentDoc(ids.map((id) => {
    const index = content.split('\n').findIndex((l) => l.includes(`${ROBOT}${id}:`))
    const signed = remote.signAgentRequest({ host: { hostId: HOST, pairId: PAIR, secret: SECRET }, noteId: 'abc12345', noteTitle: 'Plan', sectionName: 'Tasks', taskId: id, content, index, runAt })
    return { id, meta: remote.setAgentRequest({ state: 'queued' }, signed), body: '' }
  }))
  const digestOf = (id: string) => remote.agentRequestDigest(remote.agentRequestBody('Plan', 'Tasks', content, content.split('\n').findIndex((l) => l.includes(`${ROBOT}${id}:`))))

  it('launches the requests of a note in one run, in line order, clears them and remembers them', async () => {
    const h = memoryHost({ stored: stored(), notes: { 'plan-abc12345': { id: 'abc12345', content, agent: requested(['bbbbb', 'aaaaa']) } } })
    const res = await runRemoteRound(h.deps)
    expect(res.rejected).toEqual([])
    expect(h.launched).toEqual([[
      'run', 'aaaaa', 'bbbbb', '--unattended', '--permissions', 'all', '--expect', `aaaaa=${digestOf('aaaaa')}`, '--expect', `bbbbb=${digestOf('bbbbb')}`,
      '--on-finish', 'review', '--parallel', '--agent', 'claude',
    ]])
    for (const b of h.agent('plan-abc12345')) for (const key of [...remote.AGENT_REQUEST_KEYS, ...remote.AGENT_REJECT_KEYS]) expect(b.meta[key]).toBeUndefined()
    expect(remote.sanitizeAgentRemote(h.settings(), 'pc').consumed).toHaveLength(3)
    // A second round finds nothing more to do.
    expect(await runRemoteRound(h.deps)).toEqual({ launched: [], rejected: [] })
    expect(h.launched).toHaveLength(1)
  })

  it('refuses what cannot run (the task stays queued) and launches the rest', async () => {
    const h = memoryHost({ stored: stored(), notes: { 'plan-abc12345': { id: 'abc12345', content, agent: requested(['aaaaa', 'ccccc']) } } })
    const res = await runRemoteRound(h.deps)
    expect(res.rejected).toEqual([{ dir: 'plan-abc12345', id: 'ccccc', code: 'not_queued' }])
    expect(h.launched.map((a) => a.slice(1, 2))).toEqual([['aaaaa']])
    expect(h.agent('plan-abc12345').find((b) => b.id === 'ccccc')!.meta).toMatchObject({ runRejected: 'not_queued', runRejectedAt: RUN_AT, runRejectedBy: HOST })
  })

  it('a fresh request whose line is not queued yet is left for the next round, untouched', async () => {
    const h = memoryHost({ stored: stored(), notes: { 'plan-abc12345': { id: 'abc12345', content, agent: requested(['ccccc'], RUN_AT) } } })
    expect(await runRemoteRound(h.deps)).toEqual({ launched: [], rejected: [] })
    expect(h.agent('plan-abc12345')[0].meta).toMatchObject({ runOn: HOST })
    expect(h.agent('plan-abc12345')[0].meta.runRejected).toBeUndefined()
  })

  it('a launch that cannot be prepared refuses with its code; nothing is consumed', async () => {
    const h = memoryHost({ stored: stored(), notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } }, prepare: () => ({ ok: false, code: 'agent_not_found' }) })
    const res = await runRemoteRound(h.deps)
    expect(res.rejected).toEqual([{ dir: 'd', id: 'aaaaa', code: 'agent_not_found' }])
    expect(remote.sanitizeAgentRemote(h.settings(), 'pc').consumed).toEqual(['e'.repeat(64)])
  })

  it('a terminal that does not open is launch_failed', async () => {
    const h = memoryHost({ stored: stored(), notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } }, prepare: () => ({ ok: true, start: async () => false }) })
    const res = await runRemoteRound(h.deps)
    expect(res.rejected).toEqual([{ dir: 'd', id: 'aaaaa', code: 'launch_failed' }])
    expect(h.agent('d')[0].meta).toMatchObject({ runRejected: 'launch_failed', runRejectedBy: HOST })
  })

  it('switched off (or without a terminal) writes nothing at all', async () => {
    const off = { ...stored(), remote: { ...stored().remote, enabled: false } }
    const h = memoryHost({ stored: off, notes: { d: { id: 'abc12345', content, agent: requested(['ccccc']) } } })
    expect(await runRemoteRound(h.deps)).toEqual({ launched: [], rejected: [] })
    expect(h.agent('d')[0].meta.runOn).toBe(HOST)
    const store = memoryHost({ stored: stored(), notes: { d: { id: 'abc12345', content, agent: requested(['ccccc']) } } })
    expect(await runRemoteRound({ ...store.deps, terminalAvailable: false })).toEqual({ launched: [], rejected: [] })
  })

  it('a desktop app chosen runs ITS agent in a terminal, not the terminal agent kept unseen', async () => {
    // The real case: the OpenCode app chosen, `agent` still codex from an earlier choice.
    const h = memoryHost({ stored: { ...stored(), launch: 'opencode-app', agent: 'codex' }, notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } } })
    const res = await runRemoteRound(h.deps)
    expect(res.rejected).toEqual([])
    expect(h.launched).toHaveLength(1)
    expect(h.launched[0].slice(-2)).toEqual(['--agent', 'opencode'])
    expect(h.launched[0]).not.toContain('codex')
    const claude = memoryHost({ stored: { ...stored(), launch: 'claude-desktop', agent: 'gemini' }, notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } } })
    await runRemoteRound(claude.deps)
    expect(claude.launched[0].slice(-2)).toEqual(['--agent', 'claude'])
  })

  it('a custom link, or the OpenCode app with "Edits only", is unattended_unsupported — whatever the terminal agent kept', async () => {
    const url = memoryHost({ stored: { ...stored(), launch: 'custom-url', agentUrl: 'x://{prompt}', agent: 'claude' }, notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } } })
    expect((await runRemoteRound(url.deps)).rejected.map((r) => r.code)).toEqual(['unattended_unsupported'])
    expect(url.launched).toEqual([])
    const oc = memoryHost({ stored: { ...stored(), launch: 'opencode-app', agent: 'claude', remote: { ...stored().remote, permissions: 'edits' } }, notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } } })
    expect((await runRemoteRound(oc.deps)).rejected.map((r) => r.code)).toEqual(['unattended_unsupported'])
  })

  it('a custom agent, or OpenCode with "Edits only", is unattended_unsupported', async () => {
    const custom = memoryHost({ stored: { ...stored(), agent: 'my-agent {prompt}' }, notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } } })
    expect((await runRemoteRound(custom.deps)).rejected.map((r) => r.code)).toEqual(['unattended_unsupported'])
    const oc = memoryHost({ stored: { ...stored(), agent: 'opencode', remote: { ...stored().remote, permissions: 'edits' } }, notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } } })
    expect((await runRemoteRound(oc.deps)).rejected.map((r) => r.code)).toEqual(['unattended_unsupported'])
  })

  it('the agent chosen for remote runs overrides "Run with" — even a custom link or command', async () => {
    const url = memoryHost({ stored: { ...stored(), launch: 'custom-url', agentUrl: 'x://{prompt}', remote: { ...stored().remote, agent: 'gemini' } }, notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } } })
    expect((await runRemoteRound(url.deps)).rejected).toEqual([])
    expect(url.launched[0].slice(-2)).toEqual(['--agent', 'gemini'])
    const custom = memoryHost({ stored: { ...stored(), agent: 'my-agent {prompt}', remote: { ...stored().remote, agent: 'codex' } }, notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } } })
    await runRemoteRound(custom.deps)
    expect(custom.launched[0].slice(-2)).toEqual(['--agent', 'codex'])
    // OpenCode chosen with "Edits only": still refused.
    const oc = memoryHost({ stored: { ...stored(), remote: { ...stored().remote, agent: 'opencode', permissions: 'edits' } }, notes: { d: { id: 'abc12345', content, agent: requested(['aaaaa']) } } })
    expect((await runRemoteRound(oc.deps)).rejected.map((r) => r.code)).toEqual(['unattended_unsupported'])
    expect(oc.launched).toEqual([])
  })
})

// ── The requester's side of the app ─────────────────────────────────────────

describe('requestRemoteRun (the app asks another computer)', () => {
  const content = [`- [ ] First ${ROBOT}aaaaa:queued`, '  - detail', `- [x] Done ${ROBOT}bbbbb:queued`].join('\n')
  function requester(settings: Record<string, unknown>, agentText: string | null = null, noteIdOnDisk = 'abc12345') {
    let text = agentText
    return {
      deps: {
        readSettings: () => settings,
        noteDirOf: (id: string) => (id === 'abc12345' ? 'plan-abc12345' : null),
        readNote: () => ({ id: noteIdOnDisk, title: 'Plan', encrypted: false, sections: [{ name: 'Tasks', content }] }),
        isLinkedNote: (id: string) => id.startsWith('lnk:'),
        readAgentText: () => text,
        withLock: async <T,>(_dir: string, work: () => T) => work(),
        writeBlocks: (_dir: string, blocks: readonly AgentBlock[]) => { text = serializeAgentDoc(blocks) },
        now: () => NOW,
      },
      blocks: () => parseAgentDoc(text ?? ''),
    }
  }
  const paired = { agentTasks: { enabled: true }, remoteHosts: [{ hostId: HOST, name: 'Office', pairId: PAIR, secret: SECRET, pairedAt: RUN_AT }] }

  it('signs in main, like the CLI, and writes the request (a block is made when missing)', async () => {
    const r = requester(paired, serializeAgentDoc([{ id: 'aaaaa', meta: { state: 'queued', runRejected: 'expired', runRejectedAt: RUN_AT, runRejectedBy: HOST }, body: '' }]))
    expect(await requestRemoteRun(r.deps, { noteId: 'abc12345', ids: ['aaaaa'], hostId: HOST })).toEqual({ ok: true, host: 'Office' })
    const meta = r.blocks()[0].meta
    expect(meta).toMatchObject({ runOn: HOST, runVia: PAIR, runAt: RUN_AT })
    expect(meta.runRejected).toBeUndefined()
    const digest = cli.agentRequestDigest(cli.agentRequestBody('Plan', 'Tasks', content, 0))
    expect(meta.runSig).toBe(cli.agentRequestSignature(SECRET, { hostId: HOST, pairId: PAIR, noteId: 'abc12345', taskId: 'aaaaa', runAt: RUN_AT, digest }))
    // And the host accepts it.
    const verdicts = remote.judgeRemoteRequests({ dir: 'plan-abc12345', noteId: 'abc12345', title: 'Plan', encrypted: false, linked: false, sections: [{ name: 'Tasks', content }], blocks: r.blocks() }, ctx())
    expect(one(verdicts)).toEqual(['aaaaa:ok'])
    const made = requester(paired)
    expect((await requestRemoteRun(made.deps, { noteId: 'abc12345', ids: ['aaaaa'], hostId: HOST })).ok).toBe(true)
    expect(made.blocks()[0].meta).toMatchObject({ title: 'First', section: 'Tasks', state: 'queued', runOn: HOST })
  })

  it('refuses what it must', async () => {
    const ask = (settings: Record<string, unknown>, payload: unknown) => requestRemoteRun(requester(settings).deps, payload)
    expect(await ask(paired, { noteId: 'abc12345', ids: ['aaaaa'], hostId: 'ffffffffff' })).toEqual({ ok: false, code: 'not_paired' })
    expect(await ask({ ...paired, agentTasks: { enabled: false } }, { noteId: 'abc12345', ids: ['aaaaa'], hostId: HOST })).toEqual({ ok: false, code: 'disabled' })
    expect(await ask(paired, { noteId: 'abc12345', ids: ['bbbbb'], hostId: HOST })).toEqual({ ok: false, code: 'not_queued' })
    expect(await ask(paired, { noteId: 'abc12345', ids: ['zzzzz'], hostId: HOST })).toEqual({ ok: false, code: 'task_not_found' })
    // This computer's own host id: never (it would launch an agent here nobody approved).
    expect(await ask({ ...paired, agentTasks: { enabled: true, remote: { hostId: HOST } } }, { noteId: 'abc12345', ids: ['aaaaa'], hostId: HOST })).toEqual({ ok: false, code: 'own_computer' })
    // The folder found by its name holds another note: nothing is signed.
    expect(await requestRemoteRun(requester(paired, null, 'zzzzzzzz').deps, { noteId: 'abc12345', ids: ['aaaaa'], hostId: HOST })).toEqual({ ok: false, code: 'task_not_found' })
    expect(await ask(paired, { noteId: 'abc12345', ids: ['aaaaa'], hostId: HOST, secret: SECRET, sig: 'x' })).toEqual({ ok: true, host: 'Office' })
    for (const bad of [null, {}, { noteId: 'abc12345', ids: [], hostId: HOST }, { noteId: 'abc12345', ids: ['AAAAA'], hostId: HOST }, { noteId: '../x', ids: ['aaaaa'], hostId: HOST }]) {
      expect(await ask(paired, bad)).toEqual({ ok: false, code: 'invalid_request' })
    }
  })
})

// ── What lets another device launch agents here: confirmed in main's window ──

describe("the host's confirmations by main (dialogs injected)", () => {
  function settingsDeps(stored: unknown, answers: Partial<Record<AgentRemoteConfirmKind, boolean>>) {
    let now = stored
    const asked: AgentRemoteConfirmKind[] = []
    return {
      deps: {
        hostname: 'pc',
        readAgentTasks: () => now,
        updateAgentTasks: (change: (s: unknown) => Record<string, unknown>) => { now = change(now) },
        newHostId: () => HOST,
        confirm: async (kind: AgentRemoteConfirmKind) => { asked.push(kind); return answers[kind] === true },
      },
      asked,
      now: () => now,
    }
  }
  const off = { enabled: true, remote: { enabled: false, permissions: 'edits' } }

  it('switching the host on asks; Cancel changes nothing', async () => {
    const no = settingsDeps(off, { enable: false })
    expect(await setAgentRemoteHost(no.deps, { enabled: true })).toEqual({ canceled: true })
    expect(no.asked).toEqual(['enable'])
    expect(no.now()).toEqual(off)
    const yes = settingsDeps(off, { enable: true })
    expect(await setAgentRemoteHost(yes.deps, { enabled: true })).toEqual({ canceled: false })
    expect(remote.sanitizeAgentRemote(yes.now(), 'pc')).toMatchObject({ enabled: true, hostId: HOST })
  })

  it("choosing 'all' asks; switching off, 'edits' and the name do not", async () => {
    const no = settingsDeps(stored(), {})
    const before = JSON.stringify(stored())
    expect(await setAgentRemoteHost(no.deps, { permissions: 'edits' })).toEqual({ canceled: false })
    expect(await setAgentRemoteHost(no.deps, { name: 'Office 2', enabled: false })).toEqual({ canceled: false })
    expect(no.asked).toEqual([])
    const edits = settingsDeps({ ...stored(), remote: { ...stored().remote, permissions: 'edits' } }, { all: false })
    expect(await setAgentRemoteHost(edits.deps, { permissions: 'all', name: 'X' })).toEqual({ canceled: true })
    expect(edits.asked).toEqual(['all'])
    expect(remote.sanitizeAgentRemote(edits.now(), 'pc')).toMatchObject({ permissions: 'edits', name: 'Office' })
    expect(JSON.stringify(stored())).toBe(before)
    // On and 'all' at once: ONE question that says both; no stops everything.
    const both = settingsDeps(off, { enable: true, all: true, enableAll: false })
    expect(await setAgentRemoteHost(both.deps, { enabled: true, permissions: 'all' })).toEqual({ canceled: true })
    expect(both.asked).toEqual(['enableAll'])
    expect(both.now()).toEqual(off)
  })

  it("switching a new host on (permissions 'all' by default) asks once, with the warning of 'all'", async () => {
    const no = settingsDeps({ enabled: true }, { enable: true, all: true, enableAll: false })
    expect(await setAgentRemoteHost(no.deps, { enabled: true })).toEqual({ canceled: true })
    expect(no.asked).toEqual(['enableAll'])
    expect(no.now()).toEqual({ enabled: true })
    const yes = settingsDeps({ enabled: true }, { enableAll: true })
    expect(await setAgentRemoteHost(yes.deps, { enabled: true })).toEqual({ canceled: false })
    expect(yes.asked).toEqual(['enableAll'])
    expect(remote.sanitizeAgentRemote(yes.now(), 'pc')).toMatchObject({ enabled: true, permissions: 'all', hostId: HOST })
    expect((yes.now() as { remote: { permissions: unknown } }).remote.permissions).toBe('all')
    // On with 'edits' in the same patch: the plain question, and 'edits' kept.
    const edits = settingsDeps({ enabled: true }, { enable: true })
    expect(await setAgentRemoteHost(edits.deps, { enabled: true, permissions: 'edits' })).toEqual({ canceled: false })
    expect(edits.asked).toEqual(['enable'])
    expect(remote.sanitizeAgentRemote(edits.now(), 'pc')).toMatchObject({ enabled: true, permissions: 'edits' })
  })

  it('a pairing code is only made after a yes (no secret is drawn before)', async () => {
    let drawn = 0
    const random = { pairId: () => { drawn++; return PAIR }, secret: () => { drawn++; return SECRET }, nowIso: () => RUN_AT }
    const no = settingsDeps(off, { pair: false })
    expect(await pairAgentRemoteDevice(no.deps, 'Phone', random)).toEqual({ canceled: true })
    expect(drawn).toBe(0)
    expect(no.now()).toEqual(off)
    const yes = settingsDeps(off, { pair: true })
    const res = await pairAgentRemoteDevice(yes.deps, 'Phone', random)
    if (!('code' in res)) throw new Error('canceled')
    expect(remote.parseAgentPairingCode(res.code)).toEqual({ hostId: HOST, pairId: PAIR, secret: SECRET, name: 'pc' })
    expect(remote.agentRemoteView(yes.now(), 'pc').pairs).toEqual([{ id: PAIR, label: 'Phone', createdAt: RUN_AT }])
  })
})

// ── agent.md is never written from the page ─────────────────────────────────

describe('agent.md cannot be written, deleted or expected from the page', () => {
  it('refuseAgentFileFromPage: agent.md in any case, and NTFS streams', () => {
    for (const name of ['agent.md', 'Agent.md', 'AGENT.MD', 'aGeNt.Md', 'agent.md:x.md', 'abc.md:agent.md']) {
      expect(() => refuseAgentFileFromPage(name), name).toThrow()
    }
    for (const name of ['note.md', 'abc123.md', 'agents.md', 'my-agent.md']) expect(refuseAgentFileFromPage(name)).toBe(name)
  })

  it("main's page paths use it: fs:write-note (writes, deleteFiles, expectFiles) and notes:write-imported", () => {
    const main = fs.readFileSync(path.join(__dirname, '../../electron/main.ts'), 'utf-8')
    const applyNoteWrite = main.slice(main.indexOf('function applyNoteWrite('), main.indexOf('function applyNoteWrite(') + 6000)
    expect(applyNoteWrite).toContain('return [ensurePageNoteFile(f), content] as const')
    expect(applyNoteWrite).toContain('(payload.deleteFiles ?? []).map((f) => ensurePageNoteFile(f))')
    expect(applyNoteWrite).toContain('expect[ensurePageNoteFile(f)] = text')
    expect(applyNoteWrite).not.toContain('ensureSafeNoteFile(')
    const imported = main.slice(main.indexOf("ipcMain.handle('notes:write-imported'"), main.indexOf("ipcMain.handle('notes:write-imported'") + 1500)
    expect(imported).toContain('return [ensurePageNoteFile(f), content] as const')
    expect(imported).not.toContain('ensureSafeNoteFile(')
    expect(main).toContain('return agentTasksFile.refuseAgentFileFromPage(ensureSafeNoteFile(file))')
  })
})
