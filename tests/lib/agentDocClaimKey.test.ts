// The `claim` key of an agent.md block (the token of the claim that holds the task, CLI 2.27.0):
// the renderer does not know it and keeps it as it is whenever it rewrites the file (third review
// of P3, T4) — reading, writing, reconciling the states with the lines, tidying orphans.
import { describe, it, expect } from 'vitest'
import { agentDocWithLineStates, maintainAgentDoc, parseAgentDoc, planAgentFileWrite, serializeAgentDoc } from '../../src/lib/agentTasks'

const ROBOT = '\u{1F916}'
const DOC = [
  '<!-- task:k3f9a -->', 'title: Fix it', 'section: Tasks', 'state: running', 'startedAt: 2026-11-20T10:00:00.000Z',
  'lastSignal: 2026-11-20T10:00:00.000Z', 'machine: pc-a', 'claim: 0a1b2c3d.9f8e7d6c', '---', '<!-- /task:k3f9a -->', '',
].join('\n')

describe('the renderer keeps `claim`', () => {
  it('read and written again: the same text', () => {
    expect(parseAgentDoc(DOC)[0].meta.claim).toBe('0a1b2c3d.9f8e7d6c')
    expect(serializeAgentDoc(parseAgentDoc(DOC))).toBe(DOC)
  })
  it('its state given by its line, and its orphans tidied: the key is still there', () => {
    const waiting = agentDocWithLineStates(DOC, [`- [ ] Fix it ${ROBOT}k3f9a:waiting`])
    expect(parseAgentDoc(waiting)[0].meta).toMatchObject({ state: 'waiting', claim: '0a1b2c3d.9f8e7d6c' })
    const { blocks } = maintainAgentDoc(DOC, [{ content: `- [ ] Fix it ${ROBOT}k3f9a:running` }], null, Date.parse('2026-11-21T00:00:00.000Z'))
    const write = planAgentFileWrite(null, blocks)
    expect(write.kind === 'write' && parseAgentDoc(write.content)[0].meta.claim).toBe('0a1b2c3d.9f8e7d6c')
  })
})
