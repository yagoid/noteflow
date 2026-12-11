import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateKeyPairSync, sign, createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const mocks = vi.hoisted(() => ({ dir: '', available: true, open: vi.fn(), server: undefined as EventEmitter | undefined }))
// Exercise the real callback handler in process. Regular unit tests need no network,
// browser, OS keychain or paid account.
vi.mock('node:http', () => ({
  createServer: () => {
    const server = Object.assign(new EventEmitter(), {
      listen: (port: number, host: string, ready: () => void) => {
        expect([port, host]).toEqual([0, '127.0.0.1'])
        ready()
      },
      address: () => ({ port: 43210 }), close: vi.fn(), closeAllConnections: vi.fn(),
    })
    mocks.server = server
    return server
  },
}))
vi.mock('electron', () => ({
  app: { getPath: () => mocks.dir },
  safeStorage: {
    isEncryptionAvailable: () => mocks.available, getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString(),
  },
  shell: { openExternal: mocks.open },
}))

import { cancelChatGptSignIn, ChatGptProvider, hasChatGptSession, listChatGptAccounts, signInChatGpt, signOutChatGpt } from '../../electron/ai/llm/chatgpt'

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
const clientId = 'oaiapp_testonly1'
const planScope = 'chatgpt.tokens.use.direct offline_access'
const endpoint = 'https://auth.openai.com/api/accounts/oauth/token'
const api = 'https://api.openai.com/v1'

function oidcId(nonce: string, claims: Record<string, unknown> = {}) {
  const enc = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const message = enc({ alg: 'RS256', kid: 'test' }) + '.' + enc({
    iss: 'https://auth.openai.com', aud: clientId, nonce, sub: 'synthetic', email: 'user@example.invalid',
    exp: Date.now() / 1000 + 300, ...claims,
  })
  return message + '.' + sign('sha256', Buffer.from(message), keys.privateKey).toString('base64url')
}

function callback(url: string) {
  const parsed = new URL(url)
  let status = 0
  mocks.server!.emit('request', { url: parsed.pathname + parsed.search, headers: { host: parsed.host }, method: 'GET' },
    { writeHead: (code: number) => { status = code; return { end() {} } } })
  return status
}

function mockOAuth(options: { claims?: Record<string, unknown>; scope?: string; expires?: number; wrongStateFirst?: boolean } = {}) {
  let auth: URL
  mocks.open.mockImplementation(async (href: string) => {
    auth = new URL(href)
    const redirect = new URL(auth.searchParams.get('redirect_uri')!)
    expect(redirect.hostname).toBe('127.0.0.1')
    redirect.search = new URLSearchParams({ state: auth.searchParams.get('state')!, code: 'fresh-code', client_id: clientId }).toString()
    if (options.wrongStateFirst) {
      const wrong = new URL(redirect)
      wrong.searchParams.set('state', 'wrong')
      expect(await callback(wrong.toString())).toBe(400)
    }
    expect(await callback(redirect.toString())).toBe(200)
  })
  const http = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    if (url === endpoint) {
      const body = init?.body as URLSearchParams
      expect(body.get('client_id')).toBe(clientId)
      expect(body.get('resource')).toBe(api)
      if (body.get('grant_type') === 'refresh_token') {
        expect(body.get('refresh_token')).toBe('synthetic-refresh')
        return Response.json({ token_type: 'Bearer', access_token: 'renewed-access', refresh_token: 'rotated-refresh', expires_in: 3600 })
      }
      expect(body.get('redirect_uri')).toBe(auth.searchParams.get('redirect_uri'))
      expect(createHash('sha256').update(body.get('code_verifier')!).digest('base64url')).toBe(auth.searchParams.get('code_challenge'))
      return Response.json({
        access_token: 'synthetic-access', refresh_token: 'synthetic-refresh', token_type: 'Bearer',
        scope: options.scope ?? planScope, expires_in: options.expires ?? 3600,
        id_token: oidcId(auth.searchParams.get('nonce')!, options.claims),
      })
    }
    if (url.endsWith('jwks.json')) return Response.json({ keys: [
      { ...keys.publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256' },
    ] })
    if (url.endsWith('/revoke')) return new Response(null, { status: 200 })
    if (url === api + '/models') return Response.json({ models: [
      { visibility: 'list', slug: 'preferred' }, { visibility: 'hide', slug: 'hidden' }, { visibility: 'list', slug: 'alternate' },
    ] })
    throw new Error('Unexpected mocked route ' + url)
  })
  vi.stubGlobal('fetch', http)
  return { http, auth: () => auth }
}

function sse(...events: unknown[]) {
  const data = events.map(e => 'data: ' + JSON.stringify(e) + '\r\n\r\n').join('')
  const bytes = new TextEncoder().encode(data)
  // Split inside UTF-8 characters and CRLF frame endings.
  return new Response(new ReadableStream({ start(c) {
    for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.slice(i, i + 3))
    c.close()
  } }))
}

beforeEach(() => {
  mocks.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-chatgpt-'))
  mocks.available = true
  mocks.open.mockReset()
})
afterEach(() => { vi.unstubAllGlobals(); fs.rmSync(mocks.dir, { recursive: true, force: true }) })

describe('ChatGPT plan connections', () => {
  it('uses a fresh loopback PKCE flow, keeps the registration after logout and reuses the same host', async () => {
    const { auth, http } = mockOAuth({ wrongStateFirst: true })
    await signInChatGpt()
    const first = auth()
    expect(first.searchParams.get('agent_name_hint')).toBe('NoteFlow')
    expect(first.searchParams.get('client_id')).toBe('dynamic_agent_client')
    expect(hasChatGptSession()).toBe(true)
    expect(JSON.stringify(listChatGptAccounts())).not.toContain('synthetic-access')
    expect(fs.readFileSync(path.join(mocks.dir, 'chatgpt-accounts.json'), 'utf8')).not.toContain('synthetic-refresh')
    const catalog = new ChatGptProvider('')
    expect(await catalog.listModels()).toEqual(['preferred', 'alternate'])
    await signOutChatGpt()
    expect(http.mock.calls.find(([u]) => u.endsWith('/revoke'))?.[1]?.body?.toString()).toContain('token=synthetic-refresh')
    expect(hasChatGptSession()).toBe(false)
    await expect(catalog.listModels()).rejects.toThrow()
    expect(listChatGptAccounts()[0]).toMatchObject({ active: true, connected: false, id: clientId })
    await signInChatGpt()
    expect(auth().searchParams.get('client_id')).toBe(clientId)
    expect(auth().searchParams.has('id_token_hint')).toBe(false)
    expect(auth().searchParams.get('ext_agent_host_id')).toBe(first.searchParams.get('ext_agent_host_id'))
    expect(auth().searchParams.get('state')).not.toBe(first.searchParams.get('state'))
  })

  it.each([{ nonce: 'another-attempt' }, { aud: 'other-app' }, { exp: 100 }, { iss: 'other' }])(
    'rejects identity claims from a different authorization: %o', async claims => {
      mockOAuth({ claims })
      await expect(signInChatGpt()).rejects.toThrow('verify')
      expect(hasChatGptSession()).toBe(false)
    })

  it('requires an unlocked keyring before opening the browser', async () => {
    mocks.available = false
    await expect(signInChatGpt()).rejects.toThrow('keychain')
    expect(mocks.open).not.toHaveBeenCalled()
  })

  it('keeps the active registration when the returning identity changes', async () => {
    mockOAuth()
    await signInChatGpt()
    const { auth } = mockOAuth({ claims: { sub: 'different-account' } })
    await expect(signInChatGpt()).rejects.toThrow('verify')
    expect(auth().searchParams.get('id_token_hint')).toBeTruthy()
    expect(listChatGptAccounts()).toHaveLength(1)
    expect(hasChatGptSession()).toBe(true)
  })

  it('cancels a sign-in still waiting for the browser and frees the account lock', async () => {
    expect(cancelChatGptSignIn()).toBe(false)
    mocks.open.mockResolvedValue(undefined)
    const pending = signInChatGpt()
    await vi.waitFor(() => expect(mocks.open).toHaveBeenCalled())
    expect(cancelChatGptSignIn()).toBe(true)
    expect(cancelChatGptSignIn()).toBe(false)
    await expect(pending).rejects.toThrow('cancelled')
    expect(hasChatGptSession()).toBe(false)
    mockOAuth()
    await signInChatGpt()
    expect(hasChatGptSession()).toBe(true)
    // Once the sign-in finished there is nothing left to cancel: main keeps the real outcome.
    expect(cancelChatGptSignIn()).toBe(false)
  })

  it('revokes the tokens instead of saving the account when cancelled after the callback', async () => {
    const { http } = mockOAuth()
    const exchange = http.getMockImplementation()!
    http.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === endpoint) cancelChatGptSignIn()
      return exchange(url, init)
    })
    await expect(signInChatGpt()).rejects.toThrow('cancelled')
    expect(hasChatGptSession()).toBe(false)
    expect(listChatGptAccounts()).toHaveLength(0)
    await vi.waitFor(() => expect(http.mock.calls.find(([u]) => u.endsWith('/revoke'))?.[1]?.body?.toString())
      .toContain('token=synthetic-refresh'))
  })

  it('keeps the saved connection and revokes nothing when a re-authorization is cancelled after the callback', async () => {
    mockOAuth()
    await signInChatGpt()
    const { http } = mockOAuth()
    const exchange = http.getMockImplementation()!
    http.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === endpoint) cancelChatGptSignIn()
      return exchange(url, init)
    })
    await expect(signInChatGpt()).rejects.toThrow('cancelled')
    expect(hasChatGptSession()).toBe(true)
    expect(http.mock.calls.some(([u]) => u.endsWith('/revoke'))).toBe(false)
  })

  it('still signs out locally when remote revocation cannot be confirmed', async () => {
    const { http } = mockOAuth()
    await signInChatGpt()
    http.mockResolvedValueOnce(new Response(null, { status: 400 }))
    await expect(signOutChatGpt()).rejects.toThrow('Signed out locally')
    expect(listChatGptAccounts()[0]).toMatchObject({ active: true, connected: false })
    expect(fs.readFileSync(path.join(mocks.dir, 'chatgpt-accounts.json'), 'utf8')).not.toContain('secret')
  })

  it('retains a valid identity without plan consent but cannot send inference', async () => {
    const { auth } = mockOAuth({ scope: 'openid email' })
    await expect(signInChatGpt()).rejects.toThrow('not granted')
    expect(hasChatGptSession()).toBe(false)
    await expect(new ChatGptProvider('x').listModels()).rejects.toThrow('Continue with')
    await expect(signInChatGpt()).rejects.toThrow('not granted')
    expect(auth().searchParams.get('prompt')).toBe('consent')
  })

  it('rotates once for concurrent requests and revokes the replacement on sign-out', async () => {
    const { http } = mockOAuth({ expires: 10 })
    await signInChatGpt()
    const provider = new ChatGptProvider('')
    await Promise.all([provider.listModels(), provider.test()])
    expect(http.mock.calls.filter(([url, opts]) => url === endpoint && (opts?.body as URLSearchParams).get('grant_type') === 'refresh_token')).toHaveLength(1)
    await signOutChatGpt()
    const revoke = http.mock.calls.find(([url]) => url.endsWith('/revoke'))!
    expect((revoke[1]?.body as URLSearchParams).get('token')).toBe('rotated-refresh')
  })

  it('preserves interrupted refresh credentials but removes a definitively invalid grant', async () => {
    const { http } = mockOAuth({ expires: 10 })
    await signInChatGpt()
    const provider = new ChatGptProvider('')
    http.mockResolvedValueOnce(Response.json({ error: 'temporarily_unavailable' }, { status: 503 }))
    await expect(provider.listModels()).rejects.toThrow('503')
    expect(hasChatGptSession()).toBe(true)
    http.mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 }))
    await expect(provider.listModels()).rejects.toThrow('Continue with')
    expect(hasChatGptSession()).toBe(false)
  })
})

describe('ChatGPT Responses stream', () => {
  it('streams text and replays encrypted reasoning and tool results with stateless follow-ups', async () => {
    const { http } = mockOAuth()
    await signInChatGpt()
    const provider = new ChatGptProvider('preferred')
    const reasoning = { type: 'reasoning', id: 'rs_test', summary: [], encrypted_content: 'encrypted-test' }
    const call = { type: 'function_call', namespace: 'noteflow', name: 'read', arguments: '{"id":"demo"}', call_id: 'call1' }
    const opts = { system: 'Use notes', messages: [{ role: 'user' as const, content: 'demo' }],
      tools: [{ name: 'read', description: 'Read one note', inputSchema: { type: 'object' } }] }
    http.mockResolvedValueOnce(sse({ type: 'response.output_text.delta', delta: '¡Sí!' },
      { type: 'response.completed', response: { output: [reasoning, { ...call, created_by: 'server' }] } }))
    const delta = vi.fn()
    const turn = await provider.streamTurn(opts, delta)
    expect(delta).toHaveBeenCalledWith('¡Sí!')
    expect(turn.toolCalls).toEqual([{ name: 'read', input: { id: 'demo' }, id: 'call1' }])
    http.mockResolvedValueOnce(sse({ type: 'response.completed', response: { output: [] } }))
    await provider.streamTurn({ ...opts, messages: [...opts.messages, { role: 'assistant', content: turn.text,
      reasoningDetails: turn.reasoningDetails, toolCalls: turn.toolCalls },
    { role: 'tool', results: [{ toolCallId: 'call1', content: 'local result' }] }] }, delta)
    const [url, init] = http.mock.calls.at(-1)!
    expect(url).toBe(api + '/responses')
    const body = JSON.parse(String(init?.body))
    expect(body).toMatchObject({ model: 'preferred', store: false, stream: true, instructions: 'Use notes',
      tools: [{ type: 'namespace', name: 'noteflow' }],
      input: [...opts.messages, reasoning, call, { type: 'function_call_output', call_id: 'call1', output: 'local result' }] })
    expect(body).not.toHaveProperty('max_output_tokens')
  })

  it('never dispatches actions from incomplete streams, invalid arguments or another namespace', async () => {
    const { http } = mockOAuth()
    await signInChatGpt()
    const provider = new ChatGptProvider('preferred')
    const opts = { messages: [], tools: [{ name: 'read', description: '', inputSchema: {} }] }
    http.mockResolvedValueOnce(sse({ type: 'response.output_text.delta', delta: 'partial' }))
    await expect(provider.streamTurn(opts, vi.fn())).rejects.toThrow('before completing')
    for (const [ns, args] of [['local', '{}'], ['noteflow', '{bad']]) {
      http.mockResolvedValueOnce(sse({ type: 'response.completed', response: { output: [
        { type: 'function_call', namespace: ns, name: 'read', call_id: 'c', arguments: args },
      ] } }))
      await expect(provider.streamTurn(opts, vi.fn())).rejects.toThrow('invalid note action')
    }
    http.mockResolvedValueOnce(sse({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }))
    await expect(provider.streamTurn(opts, vi.fn())).rejects.toThrow('Settings → Usage')
  })
})
