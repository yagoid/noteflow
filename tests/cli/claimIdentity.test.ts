// Who a claim is (second review of P3, S3): a claim of an agent task is told by its block —
// its own token (`claim`) and its machine —, never by the bytes of its line nor by its
// startedAt alone (two machines' clocks may give the same one, or one may be ahead); and a
// claim is judged on the remote as it is, whatever its base says (claimRefusedThere).
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js')
const ROBOT = '\u{1F916}'

const block = (id: string, meta: Record<string, string>) =>
  [`<!-- task:${id} -->`, ...Object.entries(meta).map(([k, v]) => `${k}: ${v}`), '---', `<!-- /task:${id} -->`, ''].join('\n')
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString()
const mine = { title: 'item k1', state: 'running', startedAt: iso(0), lastSignal: iso(0), machine: 'pc-a', claim: 'aaaaaa111111' }
const theirs = { title: 'item k1', state: 'running', startedAt: iso(30_000), lastSignal: iso(30_000), machine: 'pc-b', claim: 'bbbbbb222222' }

/** A claim of aaaaa (its line `from` → running in s1.md) over `before`, with `there` as the remote has it. */
const claimOver = (before: string, from = 'queued') => ({
  files: { 'agent.md': { before, written: block('aaaaa', mine) } },
  lines: [{ file: 's1.md', from: `- [ ] item k1 ${ROBOT}aaaaa:${from}`, to: `- [ ] item k1 ${ROBOT}aaaaa:running` }],
})
const remote = (line: string, agent: string) => ({ files: { 'note.md': { text: '' }, 's1.md': { text: `${line}\n` }, 'agent.md': { text: agent } } })

describe('claimIdOf: a claim is its token and its machine', () => {
  it('two claims with the same startedAt are two claims', () => {
    expect(cli.claimIdOf({ meta: { ...mine } })).not.toBe(cli.claimIdOf({ meta: { ...mine, claim: 'cccccc333333', machine: 'pc-b' } }))
    expect(cli.claimIdOf({ meta: { ...mine } })).not.toBe(cli.claimIdOf({ meta: { ...mine, machine: 'pc-b' } }))
  })
  it('a token another client left behind (it claimed the task again, rewriting startedAt and machine) is not that claim\'s', () => {
    const a = { startedAt: '2026-11-20T10:00:00.000Z', machine: 'pc-a' }
    const token = cli.agentClaimToken('0a1b2c3d', a.startedAt, a.machine)
    expect(cli.claimIdOf({ meta: { ...a, claim: token } })).toBe(`${token}@pc-a`)
    // An older CLI on pc-b claims it again: its startedAt and machine, A's token kept — B's claim, told as an older one's.
    const mixed = { startedAt: '2026-11-20T10:05:00.000Z', machine: 'pc-b', claim: token }
    expect(cli.claimIdOf({ meta: mixed })).toBe('2026-11-20T10:05:00.000Z@pc-b')
    expect(cli.claimIdOf({ meta: { ...a, machine: 'pc-b', claim: token } })).toBe(`${a.startedAt}@pc-b`)
    // (A token of before the check — no dot — is taken as it is.)
    expect(cli.claimIdOf({ meta: { ...a, claim: 'aaaaaa111111' } })).toBe('aaaaaa111111@pc-a')
  })
  it('a block of an older CLI (no token) is told by its startedAt and its machine; no startedAt, nobody\'s', () => {
    expect(cli.claimIdOf({ meta: { startedAt: '2026-11-20T10:00:00.000Z', machine: 'pc-a' } })).toBe('2026-11-20T10:00:00.000Z@pc-a')
    expect(cli.claimIdOf({ meta: { state: 'running' } })).toBeUndefined()
    expect(cli.claimIdOf(undefined)).toBeUndefined()
  })
})

describe('claimRefusedThere: a claim is judged on the remote as it is', () => {
  const queued = `- [ ] item k1 ${ROBOT}aaaaa:queued`
  const running = `- [ ] item k1 ${ROBOT}aaaaa:running`
  const before = block('aaaaa', { title: 'item k1', state: 'queued' })

  it('another machine\'s live claim there, that this command never read, refuses it (whatever the base says)', () => {
    expect(cli.claimRefusedThere(claimOver(before), remote(running, block('aaaaa', theirs)), 'GitHub')).toMatch(/already running on pc-b/)
  })
  it('a block this command read is no reason — but its line live there, and not when it read it, is (an older CLI: line first)', () => {
    expect(cli.claimRefusedThere(claimOver(block('aaaaa', theirs), 'failed'), remote(running, block('aaaaa', theirs)), 'GitHub')).toMatch(/started meanwhile/)
    expect(cli.claimRefusedThere(claimOver(block('aaaaa', theirs)), remote(queued, block('aaaaa', theirs)), 'GitHub')).toBeNull()
  })
  it('its own claim there is not a reason', () => {
    expect(cli.claimRefusedThere(claimOver(before), remote(running, block('aaaaa', mine)), 'GitHub')).toBeNull()
  })
  it('the block of another claim on its way (its line still queued, a signal just now) refuses it; an old one does not', () => {
    expect(cli.claimRefusedThere(claimOver(before), remote(queued, block('aaaaa', theirs)), 'GitHub')).toMatch(/pc-b/)
    const old = { ...theirs, startedAt: iso(cli.CLAIM_IN_FLIGHT_MS + 60_000), lastSignal: iso(cli.CLAIM_IN_FLIGHT_MS + 60_000) }
    expect(cli.claimRefusedThere(claimOver(before), remote(queued, block('aaaaa', old)), 'GitHub')).toBeNull()
  })
  it('a task nobody holds there is free', () => {
    expect(cli.claimRefusedThere(claimOver(before), remote(queued, before), 'GitHub')).toBeNull()
    expect(cli.claimRefusedThere(claimOver(before), remote(queued, ''), 'GitHub')).toBeNull()
  })
})
