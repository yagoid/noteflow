// "Run on another computer" in the renderer (src/lib/agentRemote.ts): what a
// block says of a request, the host names, and that every refusal code has its
// words in both languages.
import { describe, it, expect } from 'vitest'
import { AGENT_REMOTE_REJECT_CODES, agentRemoteBoxOpensReport, agentRemoteChipAction, agentRemoteHostName, agentRemoteStatus } from '../../src/lib/agentRemote'
import { AGENT_REMOTE_REJECT_CODES as MAIN_CODES } from '../../electron/agentRemote'
import { getMessages } from '../../src/i18n'

const names = { a1b2c3d4e5: 'Office' }

describe('agentRemoteStatus', () => {
  it('a pending request, by the host name (or its short id)', () => {
    expect(agentRemoteStatus({ runOn: 'a1b2c3d4e5', runAt: '2026-12-02T10:00:00.000Z' }, true, names))
      .toEqual({ kind: 'requested', host: 'Office', at: Date.parse('2026-12-02T10:00:00.000Z') })
    expect(agentRemoteStatus({ runOn: 'ffffffffff' }, true, names)).toEqual({ kind: 'requested', host: 'ffffff', at: null })
  })

  it('a refusal, with its host and code; an unknown code reads unknown', () => {
    expect(agentRemoteStatus({ runRejected: 'no_folder', runRejectedBy: 'a1b2c3d4e5', runRejectedAt: 'x' }, true, names))
      .toEqual({ kind: 'rejected', host: 'Office', code: 'no_folder', at: null })
    expect(agentRemoteStatus({ runRejected: 'from_the_future' }, true, names)).toMatchObject({ code: 'unknown', host: '?' })
  })

  it('nothing once the task is no longer queued, or without a request', () => {
    expect(agentRemoteStatus({ runOn: 'a1b2c3d4e5' }, false, names)).toBeNull()
    expect(agentRemoteStatus({}, true, names)).toBeNull()
    expect(agentRemoteStatus(undefined, true, names)).toBeNull()
  })

  it('host names', () => {
    expect(agentRemoteHostName('a1b2c3d4e5', names)).toBe('Office')
    expect(agentRemoteHostName('', names)).toBe('?')
  })
})

describe('the refusal codes', () => {
  it('are the same as main writes, and each has its words in EN and ES', () => {
    expect([...AGENT_REMOTE_REJECT_CODES]).toEqual([...MAIN_CODES])
    for (const lang of ['en', 'es'] as const) {
      const reasons = getMessages(lang).editor.agentTask.remote.reasons as Record<string, string>
      for (const code of [...AGENT_REMOTE_REJECT_CODES, 'unknown']) expect(reasons[code], `${lang} ${code}`).toBeTruthy()
    }
  })
})

describe('a queued task with a request: what its chip and box do', () => {
  const requested = agentRemoteStatus({ runOn: 'a1b2c3d4e5' }, true, names)
  const rejected = agentRemoteStatus({ runRejected: 'no_folder', runRejectedBy: 'a1b2c3d4e5' }, true, names)

  it('the chip opens the report instead of taking the task out of the queue', () => {
    expect(agentRemoteChipAction('unqueue', requested)).toBe('report')
    expect(agentRemoteChipAction('unqueue', rejected)).toBe('report')
    expect(agentRemoteChipAction('unqueue', null)).toBe('unqueue')
    expect(agentRemoteChipAction('queue', null)).toBe('queue')
    expect(agentRemoteChipAction('report', null)).toBe('report')
  })

  it('the box opens the report (drawn like a failed one) only once refused, unticked', () => {
    expect(agentRemoteBoxOpensReport(rejected, false)).toBe(true)
    expect(agentRemoteBoxOpensReport(rejected, true)).toBe(false)
    expect(agentRemoteBoxOpensReport(requested, false)).toBe(false)
    expect(agentRemoteBoxOpensReport(null, false)).toBe(false)
  })

  it('a task no longer queued shows nothing of its request (the state SHOWN decides)', () => {
    expect(agentRemoteStatus({ runRejected: 'no_folder' }, false, names)).toBeNull()
  })

  it('both chips have words in EN and ES', () => {
    for (const lang of ['en', 'es'] as const) {
      const r = getMessages(lang).editor.agentTask.remote
      expect(r.chipRequested).toContain('{host}')
      expect(r.chipRejected).toContain('{host}')
    }
  })
})
