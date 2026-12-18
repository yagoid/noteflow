import { describe, it, expect } from 'vitest'
import { byoPresetFor, fitsSource, initialSource, modelDisplayName, modelOptions } from '../../src/lib/llmSources'
import type { LlmConfigPublic, LlmPreset } from '../../src/types'

const preset = (id: string, needsKey: boolean, extra: Partial<LlmPreset> = {}): LlmPreset => ({
  id, label: id, impl: 'openai', baseUrl: '', needsKey, editableBaseUrl: true, suggestedModels: [], ...extra,
})
const presets: LlmPreset[] = [
  preset('anthropic', true, { impl: 'anthropic' }),
  preset('deepseek', true, { suggestedModels: ['deepseek-chat'] }),
  preset('ollama', false),
  preset('custom', false),
  preset('chatgpt', false, { impl: 'chatgpt' }),
  preset('claude-plan', false, { impl: 'claude-plan' }),
  preset('copilot', false, { impl: 'copilot' }),
]
const cfg = (active: string, configured: boolean, extra: Partial<LlmConfigPublic> = {}): LlmConfigPublic => ({
  active, model: 'm', baseUrl: '', hasKey: false, configured, capabilities: { images: false, pdf: false }, ...extra,
})

describe('initialSource', () => {
  it('waits for the config', () => {
    expect(initialSource(null, presets)).toBeUndefined()
  })

  it('unfolds the source in use', () => {
    expect(initialSource(cfg('deepseek', true), presets)).toBe('key')
    expect(initialSource(cfg('ollama', true), presets)).toBe('local')
    expect(initialSource(cfg('chatgpt', true), presets)).toBe('subscription')
  })

  it('opens on "Your subscription" (the easy way in) when nothing usable is configured', () => {
    expect(initialSource(cfg('anthropic', false), presets)).toBe('subscription')
    expect(initialSource(cfg('ollama', false), presets)).toBe('subscription')
  })

  it('unfolds "Off" while the assistant is turned off', () => {
    expect(initialSource(cfg('deepseek', true, { disabled: true }), presets)).toBe('off')
    expect(initialSource(cfg('anthropic', false, { disabled: true }), presets)).toBe('off')
  })
})

describe('byoPresetFor', () => {
  it('keeps subscriptions separate from local and key presets, including disconnected accounts', () => {
    for (const p of presets.slice(-3)) {
      expect(fitsSource(p, 'local')).toBe(false)
      expect(fitsSource(p, 'key')).toBe(false)
      expect(fitsSource(p, 'subscription')).toBe(true)
      expect(initialSource(cfg(p.id, false), presets)).toBe('subscription')
      expect(byoPresetFor('subscription', cfg(p.id, false), presets)).toBe(p.id)
    }
  })

  it('prefers the active provider when it belongs to the source', () => {
    expect(byoPresetFor('key', cfg('deepseek', true), presets)).toBe('deepseek')
    expect(byoPresetFor('local', cfg('custom', true), presets)).toBe('custom')
  })

  it("else the source's default", () => {
    expect(byoPresetFor('local', cfg('deepseek', true), presets)).toBe('ollama')
    expect(byoPresetFor('subscription', cfg('deepseek', true), presets)).toBe('chatgpt')
    expect(byoPresetFor('key', null, presets)).toBe('anthropic')
  })
})

describe('modelOptions', () => {
  it('merges suggestions, listed models and the stored one, deduplicated', () => {
    expect(modelOptions(presets[1], ['deepseek-chat', 'deepseek-reasoner'], 'my-model')).toEqual([
      'deepseek-chat', 'deepseek-reasoner', 'my-model',
    ])
    expect(modelOptions(presets[2], [], '')).toEqual([])
  })
})

describe('modelDisplayName', () => {
  it('drops the provider prefix', () => {
    expect(modelDisplayName('x-ai/grok-4.5')).toBe('grok-4.5')
    expect(modelDisplayName('gpt-4o')).toBe('gpt-4o')
  })
})
