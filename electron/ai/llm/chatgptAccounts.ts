import { app, safeStorage, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Lang } from '../../i18n'
import { authorizeChatGpt, renewChatGptTokens, revokeChatGptTokens, type ChatGptTokens } from './chatgptOAuth'
import { ChatGptHttpError, chatGptMessages } from './chatgptMessages'

interface Account { id: string; email: string; subject: string; secret?: string; enabled: boolean }
interface Accounts { hostId: string; active?: string; accounts: Account[] }
const registryPath = () => path.join(app.getPath('userData'), 'chatgpt-accounts.json')

function readAccounts(lang: Lang): Accounts {
  try {
    const accounts = JSON.parse(fs.readFileSync(registryPath(), 'utf8')) as Accounts
    if (!accounts.hostId || !Array.isArray(accounts.accounts)) throw new Error()
    return accounts
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { hostId: 'urn:uuid:' + randomUUID(), accounts: [] }
    throw new Error(chatGptMessages(lang).store)
  }
}

function saveAccounts(registry: Accounts) {
  const file = registryPath()
  const temporary = file + '.' + randomUUID()
  try {
    fs.writeFileSync(temporary, JSON.stringify(registry), { mode: 0o600, flag: 'wx' })
    fs.renameSync(temporary, file)
  } finally { fs.rmSync(temporary, { force: true }) }
}

function requireKeychain(lang: Lang) {
  if (!safeStorage.isEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
    throw new Error(chatGptMessages(lang).keyring)
  }
}

function seal(tokens: ChatGptTokens, lang: Lang) {
  requireKeychain(lang)
  return safeStorage.encryptString(JSON.stringify(tokens)).toString('base64')
}

function unseal(account: Account, lang: Lang): ChatGptTokens {
  requireKeychain(lang)
  if (!account.secret) throw new Error(chatGptMessages(lang).signIn)
  try { return JSON.parse(safeStorage.decryptString(Buffer.from(account.secret, 'base64'))) }
  catch { throw new Error(chatGptMessages(lang).keyring) }
}

export function listChatGptAccounts() {
  const registry = readAccounts('en')
  return registry.accounts.map(a => ({
    id: a.id, label: (a.email || 'ChatGPT') + ' · ' + a.id.slice(-8),
    active: a.id === registry.active, connected: Boolean(a.secret && a.enabled),
  }))
}

export function hasChatGptSession() {
  try { return listChatGptAccounts().some(a => a.active && a.connected) } catch { return false }
}

let changing: 'signIn' | 'signOut' | null = null
let generation = new AbortController()
const renewing = new Map<string, Promise<string>>()
const unusableRefreshCodes = new Set([
  'invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
  'refresh_token_invalidated', 'refresh_token_reused',
])

function invalidateRequests() {
  generation.abort()
  generation = new AbortController()
}

export async function signInChatGpt(lang: Lang = 'en', registrationId?: string | null) {
  if (changing) throw new Error(chatGptMessages(lang).busy)
  changing = 'signIn'
  try {
    requireKeychain(lang)
    const registry = readAccounts(lang)
    const id = registrationId === undefined ? registry.active : registrationId
    const previous = registry.accounts.find(a => a.id === id)
    if (id && !previous) throw new Error(chatGptMessages(lang).identity)
    saveAccounts(registry) // The host ID must survive a declined/interrupted first registration.
    const hint = previous && { ...previous, idToken: previous.secret ? unseal(previous, lang).idToken : undefined,
      plan: previous.secret ? previous.enabled : undefined }
    const result = await authorizeChatGpt(registry.hostId, hint, url => shell.openExternal(url), lang)
    // Merge with a refresh of the current/other accounts while the browser was open.
    const current = readAccounts(lang)
    const matching = current.accounts.find(a => a.id === result.id)
    if (matching && matching.subject !== result.subject) throw new Error(chatGptMessages(lang).identity)
    const account: Account = { id: result.id, subject: result.subject, email: result.email,
      enabled: result.tokens.plan, secret: seal(result.tokens, lang) }
    current.accounts = [...current.accounts.filter(a => a.id !== account.id), account]
    // A denied plan cannot supersede the user's previously working account.
    if (account.enabled || !current.active) current.active = account.id
    saveAccounts(current)
    if (current.active === account.id) invalidateRequests()
    if (!account.enabled) throw new Error(chatGptMessages(lang).denied)
  } finally { changing = null }
}

export async function signOutChatGpt(lang: Lang = 'en') {
  if (changing) throw new Error(chatGptMessages(lang).busy)
  changing = 'signOut'
  try {
    invalidateRequests()
    const id = readAccounts(lang).active
    if (!id) return
    // A refresh already sent to OpenAI may have rotated the credential. Revoke its replacement.
    await renewing.get(id)?.catch(() => undefined)
    const registry = readAccounts(lang)
    const account = registry.accounts.find(a => a.id === id)
    if (!account?.secret) return
    let confirmed = false
    try { confirmed = await revokeChatGptTokens(id, unseal(account, lang).refresh) }
    catch { /* A locked keychain also prevents remote revocation. Still sign out locally. */ }
    finally {
      delete account.secret
      account.enabled = false
      saveAccounts(registry)
      invalidateRequests()
    }
    if (!confirmed) throw new Error(chatGptMessages(lang).remoteLogout)
  } finally { changing = null }
}

async function renew(account: Account, tokens: ChatGptTokens, lang: Lang) {
  // Only update the exact token set we started with: reauthorization can finish while this is in flight.
  const update = (replacement?: ChatGptTokens) => {
    const registry = readAccounts(lang)
    const current = registry.accounts.find(a => a.id === account.id)
    if (!current || current.secret !== account.secret) throw new Error(chatGptMessages(lang).signIn)
    current.secret = replacement ? seal(replacement, lang) : undefined
    current.enabled = replacement?.plan ?? false
    saveAccounts(registry)
  }
  try {
    const next = await renewChatGptTokens(account.id, tokens, lang)
    update(next)
    if (!next.plan) throw new Error(chatGptMessages(lang).denied)
    return next.access
  } catch (e) {
    if (e instanceof ChatGptHttpError && unusableRefreshCodes.has(e.code)) {
      update()
      throw new Error(chatGptMessages(lang).signIn)
    }
    throw e
  }
}

// Each provider binds its entire agent loop to one account generation. Switching accounts
// or signing out also cancels already-open streams, including their pending tool actions.
export function chatGptAccountSignal() { return generation.signal }

export async function getChatGptAccess(lang: Lang, session: AbortSignal) {
  session.throwIfAborted()
  const registry = readAccounts(lang)
  const account = registry.accounts.find(a => a.id === registry.active)
  if (!account?.secret || !account.enabled || changing === 'signOut') throw new Error(chatGptMessages(lang).signIn)
  const tokens = unseal(account, lang)
  if (tokens.expiresAt > Date.now() + 60000) return tokens.access
  let inFlight = renewing.get(account.id)
  if (!inFlight) {
    inFlight = renew(account, tokens, lang).finally(() => renewing.delete(account.id))
    renewing.set(account.id, inFlight)
  }
  const access = await inFlight
  session.throwIfAborted()
  return access
}
