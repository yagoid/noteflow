import { app, clipboard, dialog, safeStorage, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { GITHUB_CLIENT_ID } from '../../githubClientId'
import type { Lang } from '../../i18n'
import { copilotMessages } from './copilotMessages'
import { listCopilotModels, runCopilotTurn } from './copilotRuntime'
import type { AgentTurnOptions, ChatOptions, LlmProvider } from './types'

const sessionPath = () => path.join(app.getPath('userData'), 'copilot-session.enc')
let signingIn: AbortController | undefined
let connection = new AbortController()

function requireKeychain(lang: Lang) {
  if (!safeStorage.isEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
    throw new Error(copilotMessages(lang).keyring)
  }
}

export function hasCopilotSession(): boolean {
  return fs.existsSync(sessionPath())
}

function sessionToken(lang: Lang): string {
  if (!hasCopilotSession()) throw new Error(copilotMessages(lang).signIn)
  requireKeychain(lang)
  try { return safeStorage.decryptString(fs.readFileSync(sessionPath())) }
  catch { throw new Error(copilotMessages(lang).keyring) }
}

function saveToken(token: string, lang: Lang) {
  requireKeychain(lang)
  const file = sessionPath()
  const tempFile = file + '.' + randomUUID()
  try {
    fs.writeFileSync(tempFile, safeStorage.encryptString(token), { mode: 0o600, flag: 'wx' })
    fs.renameSync(tempFile, file)
  } finally { fs.rmSync(tempFile, { force: true }) }
}

interface DeviceResponse {
  error?: string; access_token?: string; scope?: string; token_type?: string
  verification_uri?: string; user_code?: string; device_code?: string
  expires_in?: number; interval?: number
}

async function deviceRequest(endpoint: string, body: Record<string, string>, signal: AbortSignal, lang: Lang): Promise<DeviceResponse> {
  try {
    const res = await fetch('https://github.com/login/' + endpoint, {
      method: 'POST', redirect: 'error', headers: { Accept: 'application/json' },
      body: new URLSearchParams({ client_id: GITHUB_CLIENT_ID, ...body }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    })
    if (res.ok) return await res.json() as DeviceResponse
  } catch { signal.throwIfAborted() }
  throw new Error(copilotMessages(lang).auth)
}

// Explicit scope is important: an omitted scope can reuse the application's previous
// grants. Check what GitHub actually issued before saving or giving anything to the SDK.
export function limitedCopilotGrant(result: DeviceResponse): boolean {
  return result.token_type?.toLowerCase() === 'bearer' && result.scope === 'read:user' &&
    typeof result.access_token === 'string' && result.access_token.startsWith('gho_')
}

export async function signInCopilot(lang: Lang = 'en'): Promise<void> {
  requireKeychain(lang)
  const m = copilotMessages(lang)
  if (signingIn) signingIn.abort(new Error(m.cancelled))
  const controller = new AbortController()
  signingIn = controller
  try {
    const device = await deviceRequest('device/code', { scope: 'read:user' }, controller.signal, lang)
    if (device.verification_uri !== 'https://github.com/login/device' || !device.device_code ||
        !device.user_code || !device.expires_in) throw new Error(m.auth)
    const expires = AbortSignal.timeout(Math.min(device.expires_in, 900) * 1000)
    const signal = AbortSignal.any([controller.signal, expires])
    const choice = await dialog.showMessageBox({
      type: 'info', title: m.title, message: m.code, detail: device.user_code,
      buttons: [m.open, m.cancel], defaultId: 0, cancelId: 1, signal,
    })
    if (choice.response !== 0 || signal.aborted) throw new Error(expires.aborted ? m.expired : m.cancelled)
    clipboard.writeText(device.user_code)
    await shell.openExternal('https://github.com/login/device')
    let interval = Math.max(5, device.interval ?? 5)
    try {
      for (;;) {
        await delay(interval * 1000, undefined, { signal })
        const result = await deviceRequest('oauth/access_token', {
          device_code: device.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        }, signal, lang)
        if (result.error === 'authorization_pending') continue
        if (result.error === 'slow_down') { interval += 5; continue }
        if (result.error === 'expired_token') throw new Error(m.expired)
        if (result.error === 'access_denied') throw new Error(m.cancelled)
        if (!result.access_token) throw new Error(m.auth)
        if (!limitedCopilotGrant(result)) throw new Error(m.scope)
        // Verify entitlement before replacing a working local connection.
        await listCopilotModels(result.access_token, lang, signal)
        signal.throwIfAborted()
        saveToken(result.access_token, lang)
        connection.abort()
        connection = new AbortController()
        return
      }
    } catch (error) {
      if (expires.aborted) throw new Error(m.expired)
      controller.signal.throwIfAborted()
      throw error
    }
  } finally { if (signingIn === controller) signingIn = undefined }
}

/** Settings → AI "Cancel" while GitHub waits for the device code (polling lasts up to 15 min).
 *  True when it aborted a sign-in, which then always rejects. */
export function cancelCopilotSignIn(lang: Lang = 'en'): boolean {
  if (!signingIn || signingIn.signal.aborted) return false
  signingIn.abort(new Error(copilotMessages(lang).cancelled))
  return true
}

export function signOutCopilot(): void {
  signingIn?.abort()
  fs.rmSync(sessionPath(), { force: true })
  connection.abort()
  connection = new AbortController()
}

export class CopilotProvider implements LlmProvider {
  constructor(private readonly model: string, private readonly lang: Lang = 'en') {}

  async chat(opts: ChatOptions, onDelta: (delta: string) => void): Promise<void> {
    if (opts.attachments?.length) throw new Error(copilotMessages(this.lang).attachment)
    const system = [opts.system, ...opts.messages.filter(m => m.role === 'system').map(m => m.content)]
      .filter(Boolean).join('\n\n')
    const messages = opts.messages.flatMap(m => m.role === 'system' ? [] : [{ role: m.role, content: m.content }])
    await this.streamTurn({ messages, system, signal: opts.signal, maxTokens: opts.maxTokens }, onDelta)
  }

  streamTurn(opts: AgentTurnOptions, onDelta: (delta: string) => void) {
    const signal = opts.signal ? AbortSignal.any([opts.signal, connection.signal]) : connection.signal
    return runCopilotTurn(sessionToken(this.lang), this.lang, this.model, { ...opts, signal }, onDelta)
  }

  listModels() { return listCopilotModels(sessionToken(this.lang), this.lang, connection.signal) }

  async test() {
    try { await this.listModels(); return { ok: true } }
    catch (e) { return { ok: false, error: e instanceof Error ? e.message : copilotMessages(this.lang).request } }
  }
}
