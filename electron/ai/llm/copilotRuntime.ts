import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { CopilotClient, CopilotClientOptions, CreateSessionOptions } from '@microsoft/copilot-sdk'
import type { Lang } from '../../i18n'
import { copilotMessages } from './copilotMessages'
import type { AgentTurnOptions, AgentTurnResult, ToolSchema } from './types'

// electron-builder unpacks the platform payload. A child process cannot execute an
// app.asar virtual path, so select its physical sibling in the packaged app.
export function copilotRuntimePath(sdkEntry: string): string | undefined {
  const marker = path.sep + 'app.asar' + path.sep
  const index = sdkEntry.lastIndexOf(marker)
  if (index < 0) return undefined // Let the SDK select and validate its development runtime.
  const platform = process.platform + '-' + process.arch
  return path.join(sdkEntry.slice(0, index), 'app.asar.unpacked', 'node_modules', '@microsoft',
    'copilot-sdk-' + platform, 'prebuilds', platform, process.platform === 'win32' ? 'copilot-runtime.exe' : 'copilot-runtime')
}

export function copilotClientOptions(token: string, dir: string): CopilotClientOptions {
  // The SDK starts an isolated worker with the explicit OAuth grant. Do not inherit
  // GH_TOKEN, NODE_OPTIONS, custom provider URLs, plugins or tracing exporters.
  const env: Record<string, string> = {}
  for (const key of ['SystemRoot', 'WINDIR', 'PATH', 'LANG', 'LC_ALL', 'TMP', 'TEMP', 'TMPDIR']) {
    if (process.env[key]) env[key] = process.env[key]!
  }
  env.HOME = dir
  env.USERPROFILE = dir
  env.XDG_CONFIG_HOME = dir
  env.APPDATA = dir
  env.LOCALAPPDATA = dir
  return {
    mode: 'empty',
    runtime: { kind: 'spawned-stdio', path: copilotRuntimePath(require.resolve('@microsoft/copilot-sdk')),
      baseDirectory: dir, workingDirectory: dir, env },
    github: { token, useLoggedInUser: false },
    observability: { logLevel: 'none' },
  }
}

async function withClient<T>(token: string, lang: Lang, signal: AbortSignal | undefined,
  run: (client: CopilotClient, directory: string) => Promise<T>): Promise<T> {
  signal?.throwIfAborted()
  const messages = copilotMessages(lang)
  const directory = await mkdtemp(path.join(tmpdir(), 'noteflow-copilot-'))
  let client: CopilotClient | undefined
  let started = false
  const timeout = AbortSignal.timeout(180_000)
  const lifetime = signal ? AbortSignal.any([signal, timeout]) : timeout
  const stop = () => { void client?.forceStop().catch(() => {}) }
  lifetime.addEventListener('abort', stop, { once: true })
  try {
    const sdk = await import('@microsoft/copilot-sdk')
    client = new sdk.CopilotClient(copilotClientOptions(token, directory))
    lifetime.throwIfAborted()
    await client.start()
    lifetime.throwIfAborted()
    started = true
    const result = await run(client, directory)
    lifetime.throwIfAborted()
    return result
  } catch (error) {
    signal?.throwIfAborted()
    // Raw SDK startup/request diagnostics may include request bodies or environment
    // values. Only translated, credential-free messages cross the IPC boundary.
    if (timeout.aborted) throw new Error(messages.timeout)
    if (!started) throw new Error(messages.runtime)
    const detail = error instanceof Error ? error.message : ''
    if (/\b401\b|unauthenticated|bad credentials/i.test(detail)) throw new Error(messages.unauthorized)
    if (/\b429\b|quota.exceeded|rate.limit/i.test(detail)) throw new Error(messages.quota)
    throw new Error(messages.request)
  } finally {
    lifetime.removeEventListener('abort', stop)
    await client?.forceStop().catch(() => {})
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  }
}

export async function listCopilotModels(token: string, lang: Lang, signal?: AbortSignal): Promise<string[]> {
  const models = await withClient(token, lang, signal, async client => (await client.listModels())
    .filter(model => model.policy?.state !== 'disabled').map(model => model.id))
  if (!models.length) throw new Error(copilotMessages(lang).models)
  return [...new Set(['auto', ...models])]
}

export function copilotSessionOptions(model: string, system: string | undefined,
  schemas: ToolSchema[], directory: string): CreateSessionOptions {
  return {
    clientName: 'NoteFlow', model, workingDirectory: directory, configDirectory: directory,
    systemMessage: { mode: 'replace', content: (system ? system + '\n\n' : '') +
      'The input is the ordered JSON transcript from NoteFlow with user, assistant, and tool roles. Continue it as the assistant.' },
    tools: {
      // Runtime executors stay disabled. External declarations have no handler. NoteFlow
      // captures the requested calls and runs them under its normal confirmation rules.
      availableTools: schemas.map(tool => 'custom:' + tool.name),
      excludedTools: ['builtin:*', 'mcp:*'],
      definitions: schemas.map(tool => ({
        name: tool.name, description: tool.description, parameters: tool.inputSchema, defer: 'never',
      })),
    },
    permissions: { onRequest: () => ({ kind: 'reject' }) },
    enableConfigDiscovery: false,
    hooks: { enableHostHooks: false, enableRepositoryHooks: false },
    extensions: { enabled: false },
    state: { infiniteSessions: { enabled: false } },
    events: { streaming: true, includeSubAgentStreamingEvents: false },
  }
}

export function runCopilotTurn(token: string, lang: Lang, model: string, opts: AgentTurnOptions,
  onDelta: (delta: string) => void): Promise<AgentTurnResult> {
  if (opts.messages.some(m => m.role === 'user' && m.attachments?.length)) {
    throw new Error(copilotMessages(lang).attachment)
  }
  const schemas = opts.tools ?? []
  return withClient(token, lang, opts.signal, async (client, directory) => {
    const session = await client.createSession(copilotSessionOptions(model, opts.system, schemas, directory))
    opts.signal?.throwIfAborted()
    let text = ''
    let finishToolTurn!: (turn: AgentTurnResult) => void
    const toolTurn = new Promise<AgentTurnResult>(resolve => { finishToolTurn = resolve })
    session.on('assistant.message_delta', event => {
      if (event.agentId || opts.signal?.aborted) return
      text += event.data.deltaContent
      onDelta(event.data.deltaContent)
    })
    session.on('assistant.message', event => {
      if (event.agentId || !event.data.toolRequests?.length) return
      const toolCalls = event.data.toolRequests.flatMap(call => {
        const args = call.arguments ?? {}
        if (!schemas.some(s => s.name === call.name) || typeof args !== 'object' || Array.isArray(args)) return []
        return [{ id: call.toolCallId, name: call.name, input: args as Record<string, unknown> }]
      })
      if (!text && event.data.content) { text = event.data.content; onDelta(text) }
      finishToolTurn({ text, toolCalls })
    })
    // The engine waits for external tool results. Stopping this one-shot runtime
    // hands control back to NoteFlow, including its confirmation and deletion UI.
    const completed = session.sendAndWait(JSON.stringify(opts.messages), 180_000).then(event => {
      if (!text && event?.data.content) { text = event.data.content; onDelta(text) }
      return { text, toolCalls: [] }
    })
    return Promise.race([toolTurn, completed])
  })
}
