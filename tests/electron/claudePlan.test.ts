import { describe, expect, it, vi } from 'vitest'
import { ClaudePlanReply } from '../../electron/ai/llm/claudePlan'

const marker = 'NOTEFLOW_ACTION_request-id:'
const tools = [{ name: 'get_note', description: 'Read one note', inputSchema: {} }]

describe('Claude subscription replies', () => {
  it('streams text normally, even when it begins like an action or quotes a request from a note', () => {
    const emit = vi.fn()
    const reply = new ClaudePlanReply(marker, emit)
    for (const part of ['N', 'ote ', 'says ', marker, '{"name":"get_note","input":{}}']) reply.append(part)
    const result = reply.finish(tools, 'bad')
    expect(result.toolCalls).toEqual([])
    expect(emit.mock.calls.map(c => c[0]).join('')).toBe(result.text)
    expect(emit).toHaveBeenCalledTimes(4)
  })
  it('delivers a complete authorized action to NoteFlow without displaying its arguments', () => {
    const emit = vi.fn()
    const reply = new ClaudePlanReply(marker, emit)
    for (const part of [marker.slice(0, 4), marker.slice(4), '{"name":"get_note","input":{"id":"a"}}']) reply.append(part)
    expect(emit).not.toHaveBeenCalled()
    expect(reply.finish(tools, 'bad')).toEqual({ text: '', toolCalls: [{ id: expect.any(String), name: 'get_note', input: { id: 'a' } }] })
  })
  it.each(['{}', '{"name":"get_note","input":[]}', '{"name":"other","input":{}}', '{'])('rejects invalid action %s', invalid => {
    const reply = new ClaudePlanReply(marker, vi.fn())
    reply.append(marker + invalid)
    expect(() => reply.finish(tools, 'invalid')).toThrow('invalid')
  })
})
