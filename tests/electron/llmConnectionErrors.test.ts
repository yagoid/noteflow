// "Couldn't connect" of an LLM server (electron/ai/llm/connectionErrors.ts): Node's bare
// `fetch failed` (Ollama closed, wrong address, offline) becomes a message naming the address,
// in the app language; every other error passes through untouched.
import { describe, it, expect } from 'vitest'
import { friendlyConnectionError, isLocalAddress, isUnreachableError } from '../../electron/ai/llm/connectionErrors'
import { getMessages } from '../../electron/i18n'

const messages = (lang: 'en' | 'es') => {
  const m = getMessages(lang)
  return { llmConnection: m.llmConnection, managedOffline: m.chatErrors.managedOffline }
}
const ollama = { presetId: 'ollama', impl: 'openai' as const, baseUrl: 'http://localhost:11434/v1' }

describe('LLM connection errors', () => {
  it('recognises the network failures, not the HTTP ones', () => {
    for (const raw of ['fetch failed', 'TypeError: fetch failed', 'connect ECONNREFUSED 127.0.0.1:11434', 'getaddrinfo ENOTFOUND api.x', 'read ECONNRESET', 'Connection error.', 'Request timed out.']) {
      expect(isUnreachableError(raw), raw).toBe(true)
    }
    for (const raw of ['HTTP 401 Unauthorized', 'HTTP 404 Not Found — model not found', 'fetch failed to parse body']) {
      expect(isUnreachableError(raw), raw).toBe(false)
    }
  })

  it('leaves alone a server that answered, even when its error names a network code', () => {
    for (const raw of [
      'HTTP 500 Internal Server Error — {"error":"litellm.APIConnectionError: connect ECONNREFUSED 127.0.0.1:8000"}',
      'Stream error — ETIMEDOUT — {"code":"ETIMEDOUT","message":"upstream timed out"}',
      '502 {"type":"error","error":{"message":"read ECONNRESET"}}',
    ]) {
      expect(isUnreachableError(raw), raw).toBe(false)
      expect(friendlyConnectionError(raw, { presetId: 'custom', impl: 'openai', baseUrl: 'http://localhost:4000/v1' }, messages('es'))).toBe(raw)
      expect(friendlyConnectionError(raw, { presetId: 'noteflow', impl: 'openai', baseUrl: 'https://x' }, messages('es'))).toBe(raw)
    }
  })

  it('tells the addresses of this computer and the local network from the rest', () => {
    for (const url of ['http://localhost:11434/v1', 'http://127.0.0.1:1234/v1', 'http://[::1]:8080', 'http://192.168.1.20:11434', 'http://pc.local:11434', 'http://ollama:11434/v1', 'http://[fe80::1]:11434', 'http://[fd12:3456::1]:8080']) {
      expect(isLocalAddress(url), url).toBe(true)
    }
    for (const url of ['https://api.openai.com/v1', 'https://openrouter.ai/api/v1', 'http://[2001:db8::1]:8080', 'http://8.8.8.8/v1', 'not a url']) {
      expect(isLocalAddress(url), url).toBe(false)
    }
  })

  it('rewords Ollama without a server in the app language, naming its address', () => {
    const es = friendlyConnectionError('fetch failed', ollama, messages('es'))
    expect(es).toContain('No se pudo conectar con http://localhost:11434/v1')
    expect(es).toContain('ollama serve')
    expect(friendlyConnectionError('fetch failed', ollama, messages('en'))).toContain("Couldn't connect to http://localhost:11434/v1")
  })

  it('uses the remote wording for a hosted provider, and the default Anthropic address', () => {
    const openai = friendlyConnectionError('fetch failed', { presetId: 'openai', impl: 'openai', baseUrl: 'https://api.openai.com/v1' }, messages('en'))
    expect(openai).toBe(getMessages('en').llmConnection.remote.replace('{url}', 'https://api.openai.com/v1'))
    expect(friendlyConnectionError('Connection error.', { presetId: 'anthropic', impl: 'anthropic', baseUrl: '' }, messages('en')))
      .toContain('https://api.anthropic.com')
  })

  it('NoteFlow AI gets its own offline message; subscriptions and other errors stay as they are', () => {
    expect(friendlyConnectionError('fetch failed', { presetId: 'noteflow', impl: 'openai', baseUrl: 'https://x' }, messages('es')))
      .toBe(getMessages('es').chatErrors.managedOffline)
    expect(friendlyConnectionError('fetch failed', { presetId: 'chatgpt', impl: 'chatgpt', baseUrl: '' }, messages('es'))).toBe('fetch failed')
    expect(friendlyConnectionError('HTTP 401 Unauthorized', ollama, messages('es'))).toBe('HTTP 401 Unauthorized')
  })
})
