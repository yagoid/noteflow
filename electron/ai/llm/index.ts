// LLM provider factory + config resolution. main.ts owns persistence (settings.aiLlm);
// this module turns a stored config into a runnable provider and a renderer-safe public view.
// Each preset keeps its own baseUrl/model/key, so switching providers never mixes credentials.
import type { LlmConfigStored, LlmConfigPublic, ResolvedLlmConfig, LlmProvider, ProviderCapabilities } from './types'
import { isSubscription, presetOf, PRESETS as ALL_PRESETS, type LlmPreset } from './presets'
import { ChatGptProvider, hasChatGptSession } from './chatgpt'
import { ClaudePlanProvider } from './claudePlan'
import { subscriptionSessions } from './subscriptionSessions'
import { CopilotProvider, hasCopilotSession } from './copilot'
import { decryptSecret, encryptSecret } from './secret'
import { AnthropicProvider } from './anthropic'
import { OpenAiCompatibleProvider } from './openaiCompatible'
// No import cycle: account.ts only pulls ./secret and leaf modules (cloudConfig, entitlements*,
// settingsFile), never this module.
import { getAccessTokenResult, getAccountStatus, invalidateAccessToken } from '../../account'
import { isManagedAiUsable } from '../../entitlementsRetry'
import { getMessages, type ChatErrorMessages, type Lang, type LlmConnectionMessages } from '../../i18n'
import { managedTokenFailureMessage } from './managedErrors'
import { friendlyConnectionError } from './connectionErrors'
import { MANAGED_PRESET_ID, sanitizeManagedCatalog, withManagedCatalog, type ManagedCatalog } from './managedCatalog'

export type {
  LlmConfigStored, LlmConfigPublic, ResolvedLlmConfig, LlmProvider, ChatMessage,
  ToolSchema, ToolCall, ToolResult, AgentMessage, AgentTurnResult, Attachment, ProviderCapabilities,
} from './types'
export { isSubscription, PRESETS } from './presets'
export type { LlmPreset } from './presets'
export { encryptSecret, decryptSecret } from './secret'
export {
  sanitizeManagedCatalog, parseStoredManagedCatalog, toStoredManagedCatalog, sameManagedCatalog,
  setCachedManagedCatalog, getCachedManagedCatalog, effectiveManagedCatalog,
} from './managedCatalog'
export type { ManagedCatalog, StoredManagedCatalog } from './managedCatalog'

export const DEFAULT_LLM_CONFIG: LlmConfigStored = { active: 'anthropic', byPreset: {} }

/**
 * Switches the active preset, remembering the BYO provider being left behind
 * whenever the managed `noteflow` plan takes over. That memory (lastByoProvider)
 * is what a sign-out reverts to — the managed plan stops working without a
 * session, and silently dropping the user on the generic default would lose the
 * provider they had configured.
 */
export function withActiveProvider(cfg: LlmConfigStored, next: string): LlmConfigStored {
  const out: LlmConfigStored = { ...cfg, active: next }
  if (next === 'noteflow' && cfg.active !== 'noteflow') out.lastByoProvider = cfg.active
  return out
}

/**
 * Turns the assistant off or back on. Everything else is kept as it is — the active provider,
 * each preset's key/model/URL, lastByoProvider — so turning it back on restores the assistant
 * exactly as it was. `false` drops the field instead of storing it.
 */
export function withAssistantDisabled(cfg: LlmConfigStored, disabled: boolean): LlmConfigStored {
  const out: LlmConfigStored = { ...cfg }
  if (disabled) out.disabled = true
  else delete out.disabled
  return out
}

/** Provider to fall back to when `noteflow` stops being usable: the last BYO one
 *  the user had active (if it is still a known preset), else the default. */
export function byoFallbackProvider(cfg: LlmConfigStored): string {
  const last = cfg.lastByoProvider
  if (last && last !== 'noteflow' && ALL_PRESETS.some((p) => p.id === last)) return last
  return DEFAULT_LLM_CONFIG.active
}

/**
 * presetOf + the managed plan's EFFECTIVE catalog (cached from the proxy, else the
 * backup constants — see ./managedCatalog.ts) swapped into the `noteflow` preset.
 * Use it wherever the catalog matters, never the bare static preset.
 */
function livePreset(id: string): LlmPreset {
  return withManagedCatalog(presetOf(id))
}

/** Every preset as the renderer must see it (ai:llm-presets): the managed one
 *  carries the effective catalog, so models added server-side show up. */
export function listPresets(): LlmPreset[] {
  return ALL_PRESETS.map(withManagedCatalog)
}

function effectiveModel(cfg: LlmConfigStored): string {
  const preset = livePreset(cfg.active)
  const ps = cfg.byPreset[preset.id] ?? {}
  const stored = ps.model?.trim() || ''
  // Presets with `modelMeta` (today only the managed `noteflow` plan) serve a CURATED
  // catalog that rotates: the proxy rejects anything outside it, so a model the user
  // picked months ago can silently become invalid and break every request. Fall back to
  // the first suggested model in that case — IN MEMORY only: settings.json keeps the
  // stored id, so a catalog that brings the model back makes it effective again. Everywhere else the model is free-form (the
  // user may type any id their provider serves), so the stored value is honoured as-is.
  if (preset.modelMeta && stored && !preset.suggestedModels.includes(stored)) {
    return preset.suggestedModels[0] || stored
  }
  return stored || preset.suggestedModels[0] || ''
}
/**
 * Whether `model` may be PERSISTED for `presetId`. Presets with a curated catalog
 * (`modelMeta` — today only the managed plan) accept nothing outside it: storing another
 * id would leave settings.json holding a model the proxy rejects while effectiveModel
 * resolves the requests to a different one — stored and used must never diverge. BYO
 * presets accept anything (the user knows what their provider serves).
 * Compares the TRIMMED id, exactly like effectiveModel does, so both guards agree on
 * what belongs to the catalog (a padded id must not be accepted here and rewritten there).
 */
export function acceptsModel(presetId: string, model: string): boolean {
  const preset = livePreset(presetId)
  return !preset.modelMeta || preset.suggestedModels.includes(model.trim())
}

/**
 * Whether a custom base URL may be stored/used for `presetId`. Presets with
 * `editableBaseUrl: false` are pinned to their built-in endpoint — above all the
 * managed `noteflow` one, whose credential is the user's Supabase access token:
 * honouring a stored URL there would hand that token to an arbitrary host.
 */
export function acceptsBaseUrl(presetId: string): boolean {
  return presetOf(presetId).editableBaseUrl
}

/** The endpoint requests actually go to. A non-editable preset ALWAYS resolves to its own
 *  baseUrl, whatever settings.json says (it may have been written by an older build or by hand). */
function effectiveBaseUrl(cfg: LlmConfigStored): string {
  const preset = presetOf(cfg.active)
  if (!preset.editableBaseUrl) return preset.baseUrl
  const ps = cfg.byPreset[preset.id] ?? {}
  return ps.baseUrl?.trim() || preset.baseUrl
}

/** `raw` (an error of a request to `cfg`'s active provider) reworded when its server couldn't be
 *  reached — instead of Node's bare `fetch failed` (see connectionErrors.ts). */
export function connectionErrorMessage(
  cfg: LlmConfigStored,
  raw: string,
  messages: { llmConnection: LlmConnectionMessages; managedOffline: string },
): string {
  const preset = presetOf(cfg.active)
  return friendlyConnectionError(raw, { presetId: preset.id, impl: preset.impl, baseUrl: effectiveBaseUrl(cfg) }, messages)
}

/** Decrypt the active preset's key and fill defaults — in-memory only, never persisted.
 *  NOTE: for the managed `noteflow` preset this leaves apiKey empty — use
 *  resolveConfigAsync wherever a provider is about to make real requests. */
export function resolveConfig(cfg: LlmConfigStored): ResolvedLlmConfig {
  const preset = presetOf(cfg.active)
  const ps = cfg.byPreset[preset.id] ?? {}
  return {
    impl: preset.impl,
    ...(preset.id === 'claude-plan' ? { claudeAccount: ps.claudeAccount } : {}),
    model: effectiveModel(cfg),
    baseUrl: effectiveBaseUrl(cfg),
    apiKey: !isSubscription(preset.id) && ps.encryptedApiKey ? decryptSecret(ps.encryptedApiKey) : '',
  }
}

/**
 * Like resolveConfig, but for the managed `noteflow` preset the credential is a
 * FRESH Supabase access token of the NoteFlow account session (GoTrue tokens
 * expire in ~1h, so it must be minted per request — never stored like an API
 * key). Throws a user-facing error saying WHY there is no token: no session,
 * no connection, the system keychain is locked, or the account service failed.
 * `messages` = the main-process strings in the app language (main.ts passes
 * mainMessages().chatErrors; English when omitted).
 */
export async function resolveConfigAsync(
  cfg: LlmConfigStored,
  messages: ChatErrorMessages = getMessages('en').chatErrors
): Promise<ResolvedLlmConfig> {
  const resolved = resolveConfig(cfg)
  if (presetOf(cfg.active).id !== 'noteflow') return resolved
  const result = await getAccessTokenResult()
  if (!result.ok) throw new Error(managedTokenFailureMessage(result.reason, messages))
  return { ...resolved, apiKey: result.token }
}

/**
 * Downloads the managed plan's catalog from the proxy's GET /models, with a fresh
 * account access token (same credential as resolveConfigAsync). Throws a user-facing
 * error when there is no token or the request fails; resolves NULL when the proxy
 * answered but the body is not a usable catalog (corrupt, empty, or an older proxy
 * that only lists ids) — the caller keeps the catalog it has. Never touches any state:
 * caching it is main's job.
 */
export async function fetchManagedCatalog(
  messages: ChatErrorMessages = getMessages('en').chatErrors
): Promise<ManagedCatalog | null> {
  const result = await getAccessTokenResult()
  if (!result.ok) throw new Error(managedTokenFailureMessage(result.reason, messages))
  const res = await fetch(`${presetOf(MANAGED_PRESET_ID).baseUrl}/models`, {
    headers: { authorization: `Bearer ${result.token}` },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    // The proxy rejected the session token: drop it so the next request mints a fresh one
    // (same as the entitlements fetch and the chat's 401 path).
    if (res.status === 401) invalidateAccessToken(result.token)
    throw new Error(`HTTP ${res.status} ${res.statusText}`)
  }
  return sanitizeManagedCatalog(await res.json().catch(() => null))
}

/** Native attachment support per preset (the app never extracts text itself).
 *  Pass the LIVE preset (as toPublic does) so the managed plan's flag is per model
 *  of the effective catalog. */
export function providerCapabilities(preset: LlmPreset, activeModel?: string): ProviderCapabilities {
  // PDF is only reliable on Anthropic (native document blocks). Images (vision) are model-dependent,
  // so each preset declares a default via `images`: text-only providers (DeepSeek, MiniMax, Moonshot's
  // suggested models) set it to false; vision-capable/flexible ones default to true.
  // The managed `noteflow` preset mixes vision and text-only models in one catalog, so its vision
  // flag is PER MODEL (preset.modelMeta): the active model decides. Unknown/empty model → default true.
  let images = preset.images ?? true
  if (preset.modelMeta && activeModel) {
    images = preset.modelMeta[activeModel]?.images ?? images
  }
  return { images, pdf: preset.impl === 'anthropic' }
}

/** Renderer-safe projection of the ACTIVE preset: no key, plus a `configured` flag the UI gates on. */
export function toPublic(cfg: LlmConfigStored): LlmConfigPublic {
  const preset = livePreset(cfg.active)
  const ps = cfg.byPreset[preset.id] ?? {}
  const model = effectiveModel(cfg)
  const hasKey = !!ps.encryptedApiKey
  const subscriptionLinked = preset.id === 'chatgpt' ? hasChatGptSession()
    : preset.id === 'copilot' ? hasCopilotSession() : Boolean(ps.claudeAccount)
  let configured = (!preset.needsKey || hasKey) && !!model
  if (isSubscription(preset.id)) configured = configured && subscriptionLinked
  if (preset.id === 'noteflow') {
    // The managed plan needs a signed-in account AND an active 'ai' (or
    // 'bundle') subscription — otherwise the proxy answers 401/403. Entitlements
    // that were never fetched (offline boot, keychain locked…) are UNKNOWN, not
    // false: let the request through and let the proxy judge (403 if not entitled).
    configured = configured && isManagedAiUsable(getAccountStatus())
  }
  return {
    active: preset.id,
    model,
    baseUrl: effectiveBaseUrl(cfg),
    hasKey,
    configured,
    ...(isSubscription(preset.id) ? { subscriptionLinked, subscriptionRevision: subscriptionSessions.revision(preset.id) } : {}),
    capabilities: providerCapabilities(preset, model),
    ...(cfg.lastByoProvider && byoFallbackProvider(cfg) === cfg.lastByoProvider
      ? { lastByoProvider: cfg.lastByoProvider }
      : {}),
    ...(cfg.disabled ? { disabled: true } : {}),
  }
}

// ── Editing a preset that is NOT the active one ──────────────────────────────
// Settings → AI shows every source's fields (key, URL, model, test) before the user
// activates it. The store is already per preset (cfg.byPreset[id]), so the IPC handlers
// take an optional `preset` id and work on THAT preset's own state — never on `active`.

/** Whether a renderer-supplied id names a known preset. Unknown ids are rejected, not
 *  mapped through presetOf's Anthropic fallback (that would edit the wrong provider). */
export function isKnownPreset(id: unknown): id is string {
  return typeof id === 'string' && ALL_PRESETS.some((p) => p.id === id)
}

/** The config seen as if `presetId` were active — an in-memory copy for resolving/listing/
 *  testing that preset. Never persist it: it would switch the provider in use. */
export function asActivePreset(cfg: LlmConfigStored, presetId: string): LlmConfigStored {
  return { ...cfg, active: presetId }
}

/** toPublic for any preset. For the active one it IS toPublic; for another one it is that
 *  preset's own view (`active` = that preset's id) WITHOUT lastByoProvider and `disabled`,
 *  which only describe the active configuration. */
export function toPublicFor(cfg: LlmConfigStored, presetId: string): LlmConfigPublic {
  if (presetId === cfg.active) return toPublic(cfg)
  const view = toPublic(asActivePreset(cfg, presetId))
  delete view.lastByoProvider
  delete view.disabled
  return view
}

/** Field edits of ai:llm-set-config (everything but the provider switch). */
export interface LlmFieldPatch {
  model?: string
  baseUrl?: string
  apiKey?: string
  clearKey?: boolean
}

/**
 * Applies field edits to ONE preset's own state (byPreset[presetId]) and returns the new
 * config. Never touches `active` nor `lastByoProvider`. The guards are those of `presetId`:
 * a model outside a curated catalog is dropped (acceptsModel — stored and used must never
 * diverge) and a base URL is only stored for presets that allow editing it (acceptsBaseUrl —
 * a stored URL on the managed preset could send the account token to another host).
 */
export function withPresetFields(cfg: LlmConfigStored, presetId: string, patch: LlmFieldPatch): LlmConfigStored {
  const ps = { ...(cfg.byPreset[presetId] ?? {}) }
  if (patch.model !== undefined && acceptsModel(presetId, patch.model)) ps.model = patch.model
  if (patch.baseUrl !== undefined) {
    if (acceptsBaseUrl(presetId)) ps.baseUrl = patch.baseUrl
    else console.warn(`[LLM] ignored a baseUrl for preset "${presetId}" (its endpoint is fixed)`)
  }
  if (patch.clearKey) ps.encryptedApiKey = undefined
  else if (!isSubscription(presetId) && typeof patch.apiKey === 'string' && patch.apiKey.length > 0) ps.encryptedApiKey = encryptSecret(patch.apiKey)
  return { ...cfg, byPreset: { ...cfg.byPreset, [presetId]: ps } }
}

/** User-facing reason why toPublic().configured is false — tailored for the managed preset. */
export function notConfiguredMessage(cfg: LlmConfigStored, lang: Lang = 'en'): string {
  if (isSubscription(cfg.active)) return getMessages(lang).subscription.connect
  if (presetOf(cfg.active).id === 'noteflow') {
    const status = getAccountStatus()
    if (!status.signedIn) return 'NoteFlow AI needs your NoteFlow account — sign in from Settings → Account.'
    // Unknown entitlements never land here (isManagedAiUsable lets them through).
    if (!isManagedAiUsable(status)) return 'NoteFlow AI requires an active subscription — manage your plan in Settings → Account.'
  }
  return 'No LLM provider configured'
}

export function getProvider(resolved: ResolvedLlmConfig, lang: Lang = 'en'): LlmProvider {
  if (resolved.impl === 'chatgpt') return new ChatGptProvider(resolved.model, lang)
  if (resolved.impl === 'claude-plan') return new ClaudePlanProvider(resolved.model, lang, resolved.claudeAccount)
  if (resolved.impl === 'copilot') return new CopilotProvider(resolved.model, lang)
  if (resolved.impl === 'anthropic') return new AnthropicProvider(resolved)
  return new OpenAiCompatibleProvider(resolved)
}
