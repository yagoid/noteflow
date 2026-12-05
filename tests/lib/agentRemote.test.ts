// "Run on another computer" in the renderer (src/lib/agentRemote.ts): what a
// block says of a request, the host names, and that every refusal code has its
// words in both languages.
import { describe, it, expect } from 'vitest'
import { AGENT_REMOTE_REJECT_CODES, agentRemoteBoxOpensReport, agentRemoteChipAction, agentRemoteHostName, agentRemoteRunPlan, agentRemoteSentPending, agentRemoteStatus } from '../../src/lib/agentRemote'
import { agentRemoteAllRequested } from '../../src/components/Editor/useAgentTask'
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

describe('agentRemoteRunPlan: what "Run on <computer>" of several queued tasks sends', () => {
  const metas: Record<string, Record<string, string>> = {
    a: { runOn: 'a1b2c3d4e5' },
    b: { runRejected: 'no_folder', runRejectedBy: 'a1b2c3d4e5' },
    c: {},
  }
  const metaOf = (id: string) => metas[id]

  it('leaves out the ones with a pending request; a refused one (or none) is sent again, in the order given', () => {
    expect(agentRemoteRunPlan(['c', 'a', 'b', 'd'], metaOf, names)).toEqual({ runnable: ['c', 'b', 'd'], requested: 1, requestedHost: 'Office' })
  })

  it('the ones just sent from here count as requested until agent.md says so', () => {
    const sent = new Map([['c', 'Laptop'], ['d', 'Laptop']])
    expect(agentRemoteRunPlan(['c', 'd'], metaOf, names, sent)).toEqual({ runnable: [], requested: 2, requestedHost: 'Laptop' })
    // Asked of two computers: no single host to name.
    expect(agentRemoteRunPlan(['a', 'c'], metaOf, names, sent)).toEqual({ runnable: [], requested: 2, requestedHost: null })
  })

  it('agent.md wins over what was just sent: a refusal read makes it runnable only once it is no longer in `sent`', () => {
    expect(agentRemoteRunPlan(['a'], metaOf, names, new Map([['a', 'Laptop']]))).toMatchObject({ runnable: [], requestedHost: 'Office' })
    expect(agentRemoteRunPlan([], metaOf, names)).toEqual({ runnable: [], requested: 0, requestedHost: null })
  })
})

describe('agentRemoteSentPending: the "just sent" ids, forgotten once agent.md shows them or they leave the queue', () => {
  it('keeps the ones still queued without a pending request read; drops the rest', () => {
    const sent = new Map([['a', 'Office'], ['b', 'Office'], ['c', 'Office'], ['gone', 'Office']])
    const metaOf = (id: string) => ({ a: { runOn: 'a1b2c3d4e5' }, b: { runRejected: 'expired' } } as Record<string, Record<string, string>>)[id]
    expect([...agentRemoteSentPending(sent, ['a', 'b', 'c'], metaOf, names)]).toEqual([['b', 'Office'], ['c', 'Office']])
  })

  it('returns the same map when nothing is dropped (no re-render)', () => {
    const sent = new Map([['c', 'Office']])
    expect(agentRemoteSentPending(sent, ['c'], () => undefined, names)).toBe(sent)
  })
})

describe('agentRemoteAllRequested: the words once every queued task is requested', () => {
  const en = getMessages('en')
  const es = getMessages('es')

  it('null while something can still be sent, or nothing is requested', () => {
    expect(agentRemoteAllRequested(en, { runnable: ['a'], requested: 1, requestedHost: 'Office' })).toBeNull()
    expect(agentRemoteAllRequested(en, { runnable: [], requested: 0, requestedHost: null })).toBeNull()
  })

  it('"Requested on <host>", or "Requested" when asked of several; in both languages', () => {
    expect(agentRemoteAllRequested(en, { runnable: [], requested: 2, requestedHost: 'Office' })).toEqual({
      text: 'Requested on Office',
      hint: 'The 2 queued tasks are already requested: they start when that computer syncs. To ask again for one, open it',
    })
    expect(agentRemoteAllRequested(en, { runnable: [], requested: 2, requestedHost: null })?.text).toBe('Requested')
    expect(agentRemoteAllRequested(es, { runnable: [], requested: 1, requestedHost: 'Oficina' })?.text).toBe('Pedida a Oficina')
    expect(agentRemoteAllRequested(es, { runnable: [], requested: 3, requestedHost: 'Oficina' })?.text).toBe('Pedidas a Oficina')
  })
})
