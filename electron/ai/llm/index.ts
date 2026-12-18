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
import { getMessages, type Lang, type LlmConnectionMessages } from '../../i18n'
import { friendlyConnectionError } from './connectionErrors'

export type {
  LlmConfigStored, LlmConfigPublic, ResolvedLlmConfig, LlmProvider, ChatMessage,
  ToolSchema, ToolCall, ToolResult, AgentMessage, AgentTurnResult, Attachment, ProviderCapabilities,
} from './types'
export { isSubscription, PRESETS } from './presets'
export type { LlmPreset } from './presets'
export { encryptSecret, decryptSecret } from './secret'

export const DEFAULT_LLM_CONFIG: LlmConfigStored = { active: 'anthropic', byPreset: {} }

/** Preset of the retired NoteFlow AI plan (managed LLM). It may still be stored in
 *  settings.aiLlm of a former subscriber: withoutRetiredPresets migrates it on read. */
const RETIRED_MANAGED_PRESET = 'noteflow'

/**
 * settings.aiLlm without what the retired managed plan left behind: an `active` that is
 * still `noteflow` goes back to the provider the user had before it (lastByoProvider, if
 * it is still a known preset) or to the default, and the plan's own leftovers
 * (lastByoProvider, byPreset.noteflow) are dropped. Every other preset's key, model and
 * URL is kept as it is, and so is `disabled`. Returns the SAME object when there is
 * nothing to migrate, so the caller can tell whether to persist.
 */
export function withoutRetiredPresets(cfg: LlmConfigStored): LlmConfigStored {
  const leftover = cfg.active === RETIRED_MANAGED_PRESET || cfg.lastByoProvider !== undefined ||
    Object.prototype.hasOwnProperty.call(cfg.byPreset ?? {}, RETIRED_MANAGED_PRESET)
  if (!leftover) return cfg
  const last = cfg.lastByoProvider
  const fallback = last && ALL_PRESETS.some((p) => p.id === last) ? last : DEFAULT_LLM_CONFIG.active
  const byPreset = { ...(cfg.byPreset ?? {}) }
  delete byPreset[RETIRED_MANAGED_PRESET]
  const out: LlmConfigStored = {
    ...cfg,
    active: cfg.active === RETIRED_MANAGED_PRESET ? fallback : cfg.active,
    byPreset,
  }
  delete out.lastByoProvider
  return out
}

/**
 * Turns the assistant off or back on. Everything else is kept as it is — the active provider
 * and each preset's key/model/URL — so turning it back on restores the assistant exactly as
 * it was. `false` drops the field instead of storing it.
 */
export function withAssistantDisabled(cfg: LlmConfigStored, disabled: boolean): LlmConfigStored {
  const out: LlmConfigStored = { ...cfg }
  if (disabled) out.disabled = true
  else delete out.disabled
  return out
}

function effectiveModel(cfg: LlmConfigStored): string {
  const preset = presetOf(cfg.active)
  const ps = cfg.byPreset[preset.id] ?? {}
  // The model is free-form (the user may type any id their provider serves): the stored
  // value is honoured as-is, else the preset's first suggestion.
  return ps.model?.trim() || preset.suggestedModels[0] || ''
}

/**
 * Whether a custom base URL may be stored/used for `presetId`. Presets with
 * `editableBaseUrl: false` are pinned to their built-in endpoint (Anthropic's SDK and the
 * subscription providers, which never talk to a user-supplied host).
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
  messages: { llmConnection: LlmConnectionMessages },
): string {
  const preset = presetOf(cfg.active)
  return friendlyConnectionError(raw, { presetId: preset.id, impl: preset.impl, baseUrl: effectiveBaseUrl(cfg) }, messages)
}

/** Decrypt the active preset's key and fill defaults — in-memory only, never persisted. */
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

/** Native attachment support per preset (the app never extracts text itself). */
export function providerCapabilities(preset: LlmPreset): ProviderCapabilities {
  // PDF is only reliable on Anthropic (native document blocks). Images (vision) are model-dependent,
  // so each preset declares a default via `images`: text-only providers (DeepSeek, MiniMax, Moonshot's
  // suggested models) set it to false; vision-capable/flexible ones default to true.
  return { images: preset.images ?? true, pdf: preset.impl === 'anthropic' }
}

/** Renderer-safe projection of the ACTIVE preset: no key, plus a `configured` flag the UI gates on. */
export function toPublic(cfg: LlmConfigStored): LlmConfigPublic {
  const preset = presetOf(cfg.active)
  const ps = cfg.byPreset[preset.id] ?? {}
  const model = effectiveModel(cfg)
  const hasKey = !!ps.encryptedApiKey
  const subscriptionLinked = preset.id === 'chatgpt' ? hasChatGptSession()
    : preset.id === 'copilot' ? hasCopilotSession() : Boolean(ps.claudeAccount)
  let configured = (!preset.needsKey || hasKey) && !!model
  if (isSubscription(preset.id)) configured = configured && subscriptionLinked
  return {
    active: preset.id,
    model,
    baseUrl: effectiveBaseUrl(cfg),
    hasKey,
    configured,
    ...(isSubscription(preset.id) ? { subscriptionLinked, subscriptionRevision: subscriptionSessions.revision(preset.id) } : {}),
    capabilities: providerCapabilities(preset),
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
 *  preset's own view (`active` = that preset's id) WITHOUT `disabled`, which only describes
 *  the active configuration. */
export function toPublicFor(cfg: LlmConfigStored, presetId: string): LlmConfigPublic {
  if (presetId === cfg.active) return toPublic(cfg)
  const view = toPublic(asActivePreset(cfg, presetId))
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
 * config. Never touches `active`. A base URL is only stored for presets that allow editing
 * it (acceptsBaseUrl).
 */
export function withPresetFields(cfg: LlmConfigStored, presetId: string, patch: LlmFieldPatch): LlmConfigStored {
  const ps = { ...(cfg.byPreset[presetId] ?? {}) }
  if (patch.model !== undefined) ps.model = patch.model
  if (patch.baseUrl !== undefined) {
    if (acceptsBaseUrl(presetId)) ps.baseUrl = patch.baseUrl
    else console.warn(`[LLM] ignored a baseUrl for preset "${presetId}" (its endpoint is fixed)`)
  }
  if (patch.clearKey) ps.encryptedApiKey = undefined
  else if (!isSubscription(presetId) && typeof patch.apiKey === 'string' && patch.apiKey.length > 0) ps.encryptedApiKey = encryptSecret(patch.apiKey)
  return { ...cfg, byPreset: { ...cfg.byPreset, [presetId]: ps } }
}

/** User-facing reason why toPublic().configured is false. */
export function notConfiguredMessage(cfg: LlmConfigStored, lang: Lang = 'en'): string {
  if (isSubscription(cfg.active)) return getMessages(lang).subscription.connect
  return 'No LLM provider configured'
}

export function getProvider(resolved: ResolvedLlmConfig, lang: Lang = 'en'): LlmProvider {
  if (resolved.impl === 'chatgpt') return new ChatGptProvider(resolved.model, lang)
  if (resolved.impl === 'claude-plan') return new ClaudePlanProvider(resolved.model, lang, resolved.claudeAccount)
  if (resolved.impl === 'copilot') return new CopilotProvider(resolved.model, lang)
  if (resolved.impl === 'anthropic') return new AnthropicProvider(resolved)
  return new OpenAiCompatibleProvider(resolved)
}
