import { describe, it, expect, vi } from 'vitest'

// electron/ai/llm pulls in electron (safeStorage) through its providers. None of it is
// touched by the pure helpers under test; the stub just lets the module load.
vi.mock('electron', () => ({
  app: { getPath: () => '.' },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s, 'utf-8'),
    decryptString: (b: Buffer) => b.toString('utf-8'),
  },
}))

const { withoutRetiredPresets, resolveConfig, acceptsBaseUrl, toPublic, isKnownPreset, DEFAULT_LLM_CONFIG } = await import(
  '../../electron/ai/llm'
)
const { PRESETS } = await import('../../electron/ai/llm/presets')
type LlmConfigStored = import('../../electron/ai/llm').LlmConfigStored

// The managed NoteFlow AI plan (preset `noteflow`) was retired. A former subscriber's
// settings.aiLlm still says `active: 'noteflow'`: it must land on a provider that exists,
// keeping every BYO key exactly as it was.
describe('withoutRetiredPresets — migration of the retired NoteFlow AI preset', () => {
  it('the preset no longer exists', () => {
    expect(PRESETS.some((p) => p.id === 'noteflow')).toBe(false)
    expect(isKnownPreset('noteflow')).toBe(false)
  })

  it('an active noteflow goes back to the BYO provider remembered in lastByoProvider', () => {
    const cfg: LlmConfigStored = {
      active: 'noteflow',
      lastByoProvider: 'deepseek',
      byPreset: {
        noteflow: { model: 'deepseek/deepseek-v4.1-flash-1017' },
        deepseek: { model: 'deepseek-chat', encryptedApiKey: 'enc-key' },
        ollama: { baseUrl: 'http://lan-box:11434/v1' },
      },
    }
    expect(withoutRetiredPresets(cfg)).toEqual({
      active: 'deepseek',
      byPreset: {
        deepseek: { model: 'deepseek-chat', encryptedApiKey: 'enc-key' },
        ollama: { baseUrl: 'http://lan-box:11434/v1' },
      },
    })
  })

  it('without a remembered provider it falls back to the default', () => {
    expect(withoutRetiredPresets({ active: 'noteflow', byPreset: {} })).toEqual({
      active: DEFAULT_LLM_CONFIG.active,
      byPreset: {},
    })
  })

  it('a remembered provider that does not exist (or is the retired one) also falls back to the default', () => {
    expect(withoutRetiredPresets({ active: 'noteflow', byPreset: {}, lastByoProvider: 'gone-provider' }).active).toBe(
      DEFAULT_LLM_CONFIG.active
    )
    expect(withoutRetiredPresets({ active: 'noteflow', byPreset: {}, lastByoProvider: 'noteflow' }).active).toBe(
      DEFAULT_LLM_CONFIG.active
    )
  })

  it('keeps `disabled` (the assistant stays off if the user turned it off)', () => {
    expect(withoutRetiredPresets({ active: 'noteflow', byPreset: {}, lastByoProvider: 'ollama', disabled: true })).toEqual({
      active: 'ollama',
      byPreset: {},
      disabled: true,
    })
  })

  it('on a BYO config only drops the leftovers of the plan', () => {
    const cfg: LlmConfigStored = {
      active: 'openai',
      lastByoProvider: 'ollama',
      byPreset: { openai: { model: 'gpt-4.1' }, noteflow: { model: 'x' } },
    }
    expect(withoutRetiredPresets(cfg)).toEqual({ active: 'openai', byPreset: { openai: { model: 'gpt-4.1' } } })
  })

  it('returns the same object when there is nothing to migrate (main persists only on a change)', () => {
    const cfg: LlmConfigStored = { active: 'ollama', byPreset: { ollama: { model: 'llama3.2:3b' } } }
    expect(withoutRetiredPresets(cfg)).toBe(cfg)
  })

  it('the migrated config resolves to a real, usable provider', () => {
    const migrated = withoutRetiredPresets({
      active: 'noteflow',
      lastByoProvider: 'ollama',
      byPreset: { ollama: { model: 'llama3.2:3b' } },
    })
    expect(resolveConfig(migrated)).toMatchObject({ impl: 'openai', model: 'llama3.2:3b', baseUrl: 'http://localhost:11434/v1' })
    expect(toPublic(migrated)).toMatchObject({ active: 'ollama', configured: true })
  })
})

describe('resolveConfig — model', () => {
  it('honours the stored model of any preset (any id the provider serves is valid)', () => {
    const byo: LlmConfigStored = { active: 'ollama', byPreset: { ollama: { model: 'llama3.2:3b' } } }
    expect(resolveConfig(byo).model).toBe('llama3.2:3b')
    const openai: LlmConfigStored = { active: 'openai', byPreset: { openai: { model: 'gpt-4.1' } } }
    expect(resolveConfig(openai).model).toBe('gpt-4.1')
  })

  it('uses the first suggested model when nothing is stored', () => {
    expect(resolveConfig({ active: 'anthropic', byPreset: {} }).model).toBe('claude-opus-4-8')
  })
})

describe('baseUrl lock for non-editable presets', () => {
  it('refuses to store a baseUrl for a pinned preset', () => {
    expect(acceptsBaseUrl('anthropic')).toBe(false)
    expect(acceptsBaseUrl('chatgpt')).toBe(false)
  })

  it('accepts one for the editable presets', () => {
    expect(acceptsBaseUrl('openai')).toBe(true)
    expect(acceptsBaseUrl('ollama')).toBe(true)
    expect(acceptsBaseUrl('custom')).toBe(true)
  })

  it('ignores a stored baseUrl for a pinned preset on read', () => {
    const cfg: LlmConfigStored = { active: 'anthropic', byPreset: { anthropic: { baseUrl: 'https://evil.example/v1' } } }
    expect(resolveConfig(cfg).baseUrl).toBe('')
    expect(toPublic(cfg).baseUrl).toBe('')
  })

  it('still honours it for an editable preset', () => {
    const cfg: LlmConfigStored = { active: 'ollama', byPreset: { ollama: { baseUrl: ' http://lan-box:11434/v1 ' } } }
    expect(resolveConfig(cfg).baseUrl).toBe('http://lan-box:11434/v1')
  })
})
