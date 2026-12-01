import { describe, expect, it } from 'vitest'
import { SubscriptionSessions } from '../../electron/ai/llm/subscriptionSessions'

describe('chat account boundaries', () => {
  it('cancels the awaiting confirmation or context build and blocks new turns until the account change finishes', async () => {
    const sessions = new SubscriptionSessions()
    const pending = sessions.signal('chatgpt', new AbortController().signal)!
    const confirmation = new Promise<boolean>(resolve => pending.addEventListener('abort', () => resolve(false)))
    expect(sessions.beginChange('chatgpt')).toBe(true)
    expect(await confirmation).toBe(false)
    expect(() => pending.throwIfAborted()).toThrow()
    expect(sessions.signal('chatgpt')?.aborted).toBe(true)
    expect(sessions.beginChange('chatgpt')).toBe(false)
    expect(sessions.signal('copilot')?.aborted).toBe(false)
    sessions.endChange('chatgpt')
    expect(sessions.signal('chatgpt')?.aborted).toBe(false)
    expect(pending.aborted).toBe(true)
  })
})
