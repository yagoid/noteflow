// Pure helpers of Settings → AI's "Assistant" section (src/components/AiPanel/LlmConfigView.tsx).
// No React, no IPC — unit-tested in tests/lib/llmSources.test.ts.
import type { LlmConfigPublic, LlmPreset } from '../types'

/**
 * Where the assistant's model comes from: an external subscription (ChatGPT, Claude, Copilot),
 * your API key, or a local model. All of them are the user's own: NoteFlow sells no AI plan.
 */
export type LlmSource = 'subscription' | 'key' | 'local'
export type ByoSource = LlmSource
/** A row of the Assistant list: one of the sources, or "Off" (the assistant turned off). */
export type AssistantRow = LlmSource | 'off'

/** Provider preselected in each source when the active provider does not belong to it
 *  (main's presetOf() falls back to 'anthropic' for unknown ids too). */
export const DEFAULT_BYO_PRESET: Record<ByoSource, string> = { key: 'anthropic', local: 'ollama', subscription: 'chatgpt' }

function sourceOf(p: LlmPreset | undefined): LlmSource {
  if (p?.impl === 'chatgpt' || p?.impl === 'claude-plan' || p?.impl === 'copilot') return 'subscription'
  return p?.needsKey === false ? 'local' : 'key'
}

export const fitsSource = (p: LlmPreset | undefined, source: ByoSource): boolean => !!p && sourceOf(p) === source

export const sourceOfPreset = (id: string, presets: LlmPreset[]): LlmSource =>
  sourceOf(presets.find((p) => p.id === id))

/**
 * Row unfolded when the section opens: "Off" while the assistant is turned off, else the source in
 * use, or "Your subscription" when nothing usable is configured (a fresh install sits on Anthropic
 * without a key): signing in with an AI subscription the user already pays for is the easy way in.
 * `undefined` while the config has not landed yet (spinner — never a fallback, or the first paint
 * would unfold the wrong row).
 */
export function initialSource(cfg: LlmConfigPublic | null, presets: LlmPreset[]): AssistantRow | undefined {
  if (!cfg) return undefined
  if (cfg.disabled) return 'off'
  if (!cfg.configured) return 'subscription'
  return sourceOfPreset(cfg.active, presets)
}

/**
 * Provider a source points at: the active one if it belongs to that source, else the source's
 * default (ChatGPT for "Your subscription", Anthropic for "Your API key", Ollama for "Local model").
 */
export function byoPresetFor(source: ByoSource, cfg: LlmConfigPublic | null, presets: LlmPreset[]): string {
  if (cfg && fitsSource(presets.find((p) => p.id === cfg.active), source)) return cfg.active
  return DEFAULT_BYO_PRESET[source]
}

/** Display name of a model id: drops the "provider/" prefix (x-ai/grok-4.5 → grok-4.5). The
 *  stored/sent id keeps the full form — this is cosmetic. */
export function modelDisplayName(id: string): string {
  return id.includes('/') ? id.slice(id.indexOf('/') + 1) : id
}

/**
 * Options of a preset's model picker: the preset's suggestions, then the models the provider
 * listed, then the stored model (so a typed id stays visible), deduplicated.
 */
export function modelOptions(preset: LlmPreset, listed: string[], current: string): string[] {
  const set = new Set<string>([...preset.suggestedModels, ...listed])
  if (current) set.add(current)
  return [...set]
}
