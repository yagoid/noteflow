// "Run on another computer" in the renderer: this computer as a HOST (its
// switch, name, permissions and paired devices — no secret ever reaches here)
// and as a REQUESTER (the computers it may ask: remoteHosts, without their
// secrets). Loaded on demand, kept fresh with 'agent-remote:changed'. The
// pairing code of a new device is returned by `pair` once and never kept.
import { create } from 'zustand'
import type { AgentRemoteAgent, AgentRemoteHostView, AgentRemoteInfo, AgentRemoteRequestCode } from '../types'

interface AgentRemoteState {
  loaded: boolean
  info: AgentRemoteInfo | null
  hosts: AgentRemoteHostView[]
  ensureLoaded: () => Promise<void>
  reload: () => Promise<void>
  setHost: (patch: { enabled?: boolean; name?: string; permissions?: 'edits' | 'all'; agent?: AgentRemoteAgent }) => Promise<void>
  /** A new pair for a device: its code (shown once), null when the user said no in main's dialog. */
  pair: (label: string) => Promise<string | null>
  unpair: (pairId: string) => Promise<void>
  /** Pairs with a host from its code: null when done, else why not. */
  addHost: (code: string) => Promise<'invalid_code' | 'own_computer' | null>
  removeHost: (hostId: string) => Promise<void>
  request: (noteId: string, ids: readonly string[], hostId: string) => Promise<{ ok: true; host: string } | { ok: false; code: AgentRemoteRequestCode }>
}

let loading: Promise<void> | null = null
let listening = false

export const useAgentRemoteStore = create<AgentRemoteState>((set, get) => ({
  loaded: false,
  info: null,
  hosts: [],

  ensureLoaded: () => {
    if (!listening) {
      listening = true
      window.noteflow.onAgentRemoteChanged(() => { void get().reload() })
    }
    if (get().loaded) return Promise.resolve()
    return (loading ??= get().reload().finally(() => { loading = null }))
  },

  reload: async () => {
    try {
      const [info, hosts] = await Promise.all([window.noteflow.agentRemoteGet(), window.noteflow.agentRemoteHosts()])
      // What did not change keeps its reference: nobody re-renders for it (every queue bar and report reads these).
      const now = get()
      const sameInfo = JSON.stringify(now.info) === JSON.stringify(info)
      const sameHosts = JSON.stringify(now.hosts) === JSON.stringify(hosts)
      if (now.loaded && sameInfo && sameHosts) return
      set({ info: sameInfo ? now.info : info, hosts: sameHosts ? now.hosts : hosts, loaded: true })
    } catch (err) {
      console.error('Failed to read the run-on-another-computer settings:', err)
      set({ loaded: true })
    }
  },

  setHost: async (patch) => {
    set({ info: await window.noteflow.agentRemoteSet(patch) })
  },

  pair: async (label) => {
    const res = await window.noteflow.agentRemotePair(label)
    if (!('code' in res)) return null
    void get().reload()
    return res.code
  },

  unpair: async (pairId) => {
    await window.noteflow.agentRemoteUnpair(pairId)
    await get().reload()
  },

  addHost: async (code) => {
    const res = await window.noteflow.agentRemoteAddHost(code)
    if (!res.ok) return res.code
    await get().reload()
    return null
  },

  removeHost: async (hostId) => {
    await window.noteflow.agentRemoteRemoveHost(hostId)
    await get().reload()
  },

  request: (noteId, ids, hostId) => window.noteflow.agentRemoteRequest({ noteId, ids: [...ids], hostId }),
}))

/** hostId → name of every host this computer knows: its own and the paired ones (for the reports). */
export function agentRemoteNames(state: Pick<AgentRemoteState, 'info' | 'hosts'>): Record<string, string> {
  const names: Record<string, string> = { ...(state.info?.hosts ?? {}) }
  for (const h of state.hosts) names[h.hostId] = h.name
  return names
}
