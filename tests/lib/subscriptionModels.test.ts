import { afterEach, expect, it, vi } from 'vitest'
import { useAiChatStore } from '../../src/stores/aiChatStore'
import type { LlmConfigPublic } from '../../src/types'

afterEach(() => { vi.unstubAllGlobals(); useAiChatStore.setState(useAiChatStore.getInitialState()) })

it('replaces the catalog when another window changes accounts and ignores a late previous catalog', async () => {
  const first: LlmConfigPublic = {
    active: 'chatgpt', model: 'first', baseUrl: '', hasKey: false, configured: true,
    subscriptionRevision: 1, subscriptionLinked: true, capabilities: { images: false, pdf: false },
  }
  useAiChatStore.setState({ llmConfig: first, configLoaded: true, models: ['first'] })
  let finishOld!: (value: { ok: boolean; models: string[] }) => void
  const aiLlmListModels = vi.fn()
    .mockReturnValueOnce(new Promise(resolve => { finishOld = resolve }))
    .mockResolvedValueOnce({ ok: true, models: ['second'] })
  vi.stubGlobal('window', { noteflow: {
    aiLlmPresets: async () => [], aiLlmGetConfig: async () => ({ ...first, model: 'second', subscriptionRevision: 2 }),
    aiLlmListModels,
  } })
  const old = useAiChatStore.getState().refreshModels()
  await useAiChatStore.getState().loadConfig()
  await vi.waitFor(() => expect(useAiChatStore.getState().models).toEqual(['second']))
  finishOld({ ok: true, models: ['first'] })
  await old
  expect(useAiChatStore.getState().models).toEqual(['second'])
})
