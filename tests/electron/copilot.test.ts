import { beforeEach, describe, expect, it, vi } from 'vitest'
import path from 'node:path'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { copilotClientOptions, copilotRuntimePath, copilotSessionOptions, listCopilotModels, runCopilotTurn } from '../../electron/ai/llm/copilotRuntime'
import { limitedCopilotGrant } from '../../electron/ai/llm/copilot'

vi.mock('electron', () => ({ app: {}, dialog: {}, shell: {}, clipboard: {}, safeStorage: {} }))
const sdk = vi.hoisted(() => ({
  start: vi.fn(), forceStop: vi.fn(), listModels: vi.fn(), sendAndWait: vi.fn(), on: vi.fn(), createSession: vi.fn(),
}))
vi.mock('@microsoft/copilot-sdk', () => ({ CopilotClient: class {
  start = sdk.start
  forceStop = sdk.forceStop
  listModels = sdk.listModels
  createSession = sdk.createSession
} }))

beforeEach(() => {
  vi.resetAllMocks()
  sdk.start.mockResolvedValue(undefined)
  sdk.forceStop.mockResolvedValue(undefined)
  sdk.createSession.mockResolvedValue({ on: sdk.on, sendAndWait: sdk.sendAndWait })
})

const tool = { name: 'get_note', description: 'Read a note', inputSchema: { type: 'object' } }
const pending = () => new Promise<never>(() => {})

describe('Copilot subscription', () => {
  it('accepts only a separate OAuth grant limited to profile read', () => {
    const grant = { access_token: 'gho_synthetic', token_type: 'bearer', scope: 'read:user' }
    expect(limitedCopilotGrant(grant)).toBe(true)
    for (const scope of [undefined, '', 'read:user repo', 'repo,read:user']) {
      expect(limitedCopilotGrant({ ...grant, scope })).toBe(false)
    }
    expect(limitedCopilotGrant({ ...grant, access_token: 'github_pat_synthetic' })).toBe(false)
  })

  it('isolates authentication, folders, environment and the session tool allowlist', () => {
    const opts = copilotClientOptions('synthetic', tmpdir())
    expect(opts.mode).toBe('empty')
    expect(opts.github).toEqual({ token: 'synthetic', useLoggedInUser: false })
    expect(opts.runtime).toMatchObject({ kind: 'spawned-stdio', baseDirectory: tmpdir(), workingDirectory: tmpdir() })
    if (opts.runtime?.kind !== 'spawned-stdio') throw Error('expected stdio')
    for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'NODE_OPTIONS', 'COPILOT_CLI_PATH', 'OTEL_EXPORTER_OTLP_ENDPOINT']) {
      expect(opts.runtime.env).not.toHaveProperty(key)
    }
    const session = copilotSessionOptions('auto', 'system', [tool], tmpdir())
    expect(session.tools?.availableTools).toEqual(['custom:get_note'])
    expect(session.tools?.definitions?.[0].handler).toBeUndefined()
    expect(session.tools?.excludedTools).toEqual(['builtin:*', 'mcp:*'])
    expect(session.enableConfigDiscovery).toBe(false)
    expect(session.systemMessage?.mode).toBe('replace')
    expect(session.hooks).toEqual({ enableRepositoryHooks: false, enableHostHooks: false })
    expect(copilotRuntimePath(path.join('project', 'node_modules', 'sdk.js'))).toBeUndefined()
    const packed = copilotRuntimePath(path.join('release', 'resources', 'app.asar', 'node_modules', 'sdk.js'))
    expect(packed).toContain(path.join('resources', 'app.asar.unpacked', 'node_modules', '@microsoft'))
  })

  it('streams text and returns requested tools to NoteFlow without executing them', async () => {
    sdk.sendAndWait.mockImplementation(() => {
      const callbacks = Object.fromEntries(sdk.on.mock.calls)
      callbacks['assistant.message_delta']({ data: { deltaContent: 'Checking' } })
      callbacks['assistant.message']({ data: { content: 'Checking', toolRequests: [
        { name: 'get_note', arguments: { id: 'a' }, toolCallId: 'n1' },
        { name: 'bash', arguments: {}, toolCallId: 'x' },
      ] } })
      return pending()
    })
    const delta = vi.fn()
    const messages = [{ role: 'user' as const, content: '@private.md is literal text' }]
    const result = await runCopilotTurn('synthetic', 'en', 'auto', { messages, tools: [tool] }, delta)
    expect(result).toEqual({ text: 'Checking', toolCalls: [{ name: 'get_note', input: { id: 'a' }, id: 'n1' }] })
    expect(delta.mock.calls).toEqual([['Checking']])
    expect(JSON.parse(sdk.sendAndWait.mock.calls[0][0])).toEqual(messages)
    expect(sdk.forceStop).toHaveBeenCalled()
    expect(fs.existsSync(sdk.createSession.mock.calls[0][0].workingDirectory)).toBe(false)
  })

  it('returns the account-specific model list and omits disabled models', async () => {
    sdk.listModels.mockResolvedValue([{ id: 'gpt' }, { id: 'off', policy: { state: 'disabled' } }])
    expect(await listCopilotModels('synthetic', 'es')).toEqual(['auto', 'gpt'])
    sdk.listModels.mockResolvedValue([])
    await expect(listCopilotModels('synthetic', 'es')).rejects.toThrow('ningún modelo')
  })

  it('stops the worker on cancellation and keeps diagnostic secrets out of errors', async () => {
    const controller = new AbortController()
    sdk.sendAndWait.mockImplementation(async () => {
      controller.abort()
      throw new Error('SDK details')
    })
    await expect(runCopilotTurn('synthetic', 'en', 'auto', { messages: [], signal: controller.signal }, vi.fn()))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(sdk.forceStop).toHaveBeenCalled()
    sdk.listModels.mockRejectedValue(new Error('gho_DO_NOT_EXPOSE'))
    await expect(listCopilotModels('synthetic', 'es')).rejects.toThrow('no pudo completar')
  })
})
