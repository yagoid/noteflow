import { describe, it, expect, vi } from 'vitest'

// electron/ai/llm pulls in electron (safeStorage) through its providers. The stub lets the module
// load; encryptSecret round-trips through it.
vi.mock('electron', () => ({
  app: { getPath: () => '.' },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s, 'utf-8'),
    decryptString: (b: Buffer) => b.toString('utf-8'),
  },
}))

const {
  isKnownPreset, asActivePreset, toPublicFor, toPublic, withPresetFields, resolveConfig, withAssistantDisabled,
} = await import(
  '../../electron/ai/llm'
)
type LlmConfigStored = import('../../electron/ai/llm').LlmConfigStored

// Settings → AI edits a source before activating it: ai:llm-* take an optional `preset`
// and work on THAT preset's own state, never on `active`.

const cfg: LlmConfigStored = {
  active: 'chatgpt',
  byPreset: { ollama: { model: 'llama3', baseUrl: 'http://box:11434/v1' } },
  disabled: true,
}

describe('isKnownPreset', () => {
  it('accepts the ids of the catalog', () => {
    expect(isKnownPreset('openai')).toBe(true)
    expect(isKnownPreset('chatgpt')).toBe(true)
  })

  it('rejects unknown ids and non-strings (never mapped to the Anthropic fallback)', () => {
    expect(isKnownPreset('gone-provider')).toBe(false)
    expect(isKnownPreset('noteflow')).toBe(false) // the retired NoteFlow AI plan
    expect(isKnownPreset(undefined)).toBe(false)
    expect(isKnownPreset(42)).toBe(false)
  })
})

describe('withPresetFields', () => {
  it('links the Claude subscription explicitly and never accepts a key or URL for it', () => {
    const base: LlmConfigStored = { active: 'claude-plan', byPreset: {} }
    expect(toPublic(base)).toMatchObject({ configured: false, subscriptionLinked: false, capabilities: { images: false, pdf: false } })
    const linked = { ...base, byPreset: { 'claude-plan': { claudeAccount: 'account-digest' } } }
    const edited = withPresetFields(linked, 'claude-plan', { apiKey: 'not-used', model: 'opus' })
    expect(toPublic(edited)).toMatchObject({ model: 'opus', configured: true, hasKey: false })
    expect(resolveConfig(edited)).toMatchObject({ impl: 'claude-plan', baseUrl: '', apiKey: '' })
  })
  it('edits only the given preset and never touches active nor disabled', () => {
    const next = withPresetFields(cfg, 'openai', { model: 'gpt-4o', apiKey: 'sk-test' })
    expect(next.active).toBe('chatgpt')
    expect(next.disabled).toBe(true)
    expect(next.byPreset.ollama).toEqual(cfg.byPreset.ollama)
    expect(next.byPreset.openai?.model).toBe('gpt-4o')
    expect(resolveConfig(asActivePreset(next, 'openai')).apiKey).toBe('sk-test')
    // The input is not mutated.
    expect(cfg.byPreset.openai).toBeUndefined()
  })

  it('applies the guards of THAT preset: no base URL on a pinned one', () => {
    const base: LlmConfigStored = { active: 'openai', byPreset: {} }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(withPresetFields(base, 'anthropic', { model: 'claude-x', baseUrl: 'https://evil.example' }).byPreset.anthropic).toEqual({ model: 'claude-x' })
    warn.mockRestore()
    expect(withPresetFields(base, 'ollama', { baseUrl: 'http://box:11434/v1' }).byPreset.ollama?.baseUrl).toBe('http://box:11434/v1')
  })

  it('clears a key', () => {
    const withKey = withPresetFields(cfg, 'deepseek', { apiKey: 'sk-1' })
    expect(withKey.byPreset.deepseek?.encryptedApiKey).toBeTruthy()
    expect(withPresetFields(withKey, 'deepseek', { clearKey: true }).byPreset.deepseek?.encryptedApiKey).toBeUndefined()
  })
})

describe('toPublicFor', () => {
  it('is toPublic for the active preset', () => {
    expect(toPublicFor(cfg, 'chatgpt')).toEqual(toPublic(cfg))
  })

  it("shows a non-active preset's own config, without the active-only `disabled`", () => {
    const view = toPublicFor(cfg, 'ollama')
    expect(view.active).toBe('ollama')
    expect(view.model).toBe('llama3')
    expect(view.baseUrl).toBe('http://box:11434/v1')
    expect(view.configured).toBe(true)
    expect(view.disabled).toBeUndefined()
  })

  it('reports a BYO preset without its key as not configured', () => {
    const view = toPublicFor(cfg, 'anthropic')
    expect(view.hasKey).toBe(false)
    expect(view.configured).toBe(false)
  })
})

// Settings → AI → "Off": the assistant is hidden without forgetting its configuration.
describe('withAssistantDisabled', () => {
  const byo: LlmConfigStored = { active: 'ollama', byPreset: { ollama: { model: 'llama3' } } }

  it('turns it off keeping the provider in use and every preset config', () => {
    const off = withAssistantDisabled(byo, true)
    expect(off).toEqual({ ...byo, disabled: true })
    expect(byo.disabled).toBeUndefined() // the input is not mutated
    expect(toPublic(off)).toMatchObject({ active: 'ollama', model: 'llama3', configured: true, disabled: true })
  })

  it('turns it back on dropping the field, so the stored config is the one from before', () => {
    expect(withAssistantDisabled(withAssistantDisabled(byo, true), false)).toEqual(byo)
    expect(toPublic(byo).disabled).toBeUndefined()
  })

  it('is only reported on the active view', () => {
    const off = withAssistantDisabled(byo, true)
    expect(toPublicFor(off, 'anthropic').disabled).toBeUndefined()
  })
})
